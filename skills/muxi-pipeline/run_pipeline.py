# -*- coding: utf-8 -*-
"""幕析 M1 产线总控:spec.json → 探测→OCR→合并→排条→校验→建稿→快照 → result.json。

编排方案 A(单 Python 总控,见 docs/plans/2026-11-08-m1-design.md §1):
  probe    01_timeline.py   --dir --work --ffprobe          (子进程, sys.executable)
  ocr      02_ocr_dir.py    --dir --work --crop --fps 2     (子进程, 串行单进程)
  merge    03_merge_ocr.py  --work                          (子进程)
  plan     auto_planner.build_plan(work_dir, spec)          (同进程, 延迟导入, T5 提供)
  validate 04_validate_plan.py --plan --offsets --subs --audio --src --ffmpeg ... --mode quality
           退出码非 0 → auto_planner.adjust_after_report(report, 轮次) 重排再验,最多 3 轮
  draft    multitimeline_builder.py build --spec spec_draft.json --drafts-root ... (子进程, JY_SKILL_ROOT)
  verify   multitimeline_builder.py verify --spec ... --drafts-root ...       (子进程, JY_SKILL_ROOT)
  snapshot 复制 <draftOutputDir>/<draftName> → <workDir>/snapshot/<draftName> + plan.tsv(本进程 shutil)

约定:
  - 进度走 stdout 行: PROGRESS {"task","phase","percent","current","total","file"}(print + flush)
  - 结果写 <workDir>/result.json;exit 0/1
  - 测试可注入:run_steps(spec, runner, emit, plan_builder=None)
      runner(argv, env=None) -> (code, stdout_text, stderr_text)
      emit(payload) 收 PROGRESS 字典
"""
import argparse
import csv
import json
import os
import re
import shutil
import subprocess
import sys
import traceback
from pathlib import Path

_SKILLS_DIR = Path(__file__).resolve().parent.parent
_DUANJU_SCRIPTS = _SKILLS_DIR / "duanju-cut-planning" / "scripts"
_JY_SKILL_ROOT = _SKILLS_DIR / "jianying-editor"
_BUILDER = _JY_SKILL_ROOT / "scripts" / "multitimeline_builder.py"

# spec 必填字段(缺一即失败启动)
REQUIRED_FIELDS = ["jobId", "draftName", "materialDir", "endingDir", "draftOutputDir",
                   "workDir", "ffmpegPath"]
# spec 可选字段默认值
DEFAULTS = {
    "timelineCount": 20,
    "minTotal": 120,
    "maxTotal": 300,
    "maxOverlapPct": 65,
    "endPad": 0.35,
    "startLead": 0.04,
    "endingSegmentCount": 6,
    "crop": "1080:260:0:1200",
}
OCR_FPS = "2"
MAX_VALIDATE_ROUNDS = 3
STDERR_TAIL_LINES = 200

# 全管线累计进度权重(总和 100)
WEIGHTS = {"probe": 5, "ocr": 45, "merge": 5, "plan": 10,
           "validate": 15, "draft": 15, "verify": 3, "snapshot": 2}
_BASE = {}
_acc = 0
for _t in ["probe", "ocr", "merge", "plan", "validate", "draft", "verify", "snapshot"]:
    _BASE[_t] = _acc
    _acc += WEIGHTS[_t]

BASE_ENV_OVERRIDES = {
    "OMP_NUM_THREADS": "1",
    "KMP_DUPLICATE_LIB_OK": "TRUE",
    "PYTHONIOENCODING": "utf-8",
}


class StepFailure(Exception):
    """任一步失败:携带 task / 错误文本 / stderr 全文。"""

    def __init__(self, task, error, stderr=""):
        super().__init__(error)
        self.task = task
        self.error = error
        self.stderr = stderr


# ---------------------------------------------------------------- 工具函数

def tail_lines(text, n=STDERR_TAIL_LINES):
    if not text:
        return ""
    return "\n".join(text.splitlines()[-n:])


def natural_key(name):
    return [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", name)]


def media_files(material_dir):
    """素材目录下的媒体文件(自然序);目录不可读返回空表。"""
    try:
        names = os.listdir(material_dir)
    except OSError:
        return []
    return sorted((n for n in names if n.lower().endswith((".mp4", ".mov", ".mkv"))),
                  key=natural_key)


def resolve_ffprobe(spec):
    """ffprobePath 优先;缺省取 ffmpegPath 同目录兄弟;再缺省 'ffprobe'。"""
    if spec.get("ffprobePath"):
        return spec["ffprobePath"]
    ff = spec.get("ffmpegPath") or ""
    if not ff:
        return "ffprobe"
    sib = "ffprobe.exe" if ff.lower().endswith(".exe") else "ffprobe"
    return str(Path(ff).parent / sib)


def _payload(task, phase, percent, current=0, total=0, file=""):
    return {"task": task, "phase": phase, "percent": percent,
            "current": current, "total": total, "file": file}


def write_result(result_dir, result):
    d = Path(result_dir)
    d.mkdir(parents=True, exist_ok=True)
    with open(d / "result.json", "w", encoding="utf-8") as fp:
        json.dump(result, fp, ensure_ascii=False, indent=2)
    return d / "result.json"


def read_plan_rows(plan_tsv):
    """读 plan.tsv(no/start/end/tail/title/open/endq),容忍 BOM/逗号,跳过残行。"""
    with open(plan_tsv, encoding="utf-8-sig") as fp:
        raw = fp.read()
    if not raw.strip():
        return []
    delim = "\t" if "\t" in raw.splitlines()[0] else ","
    rows = []
    for r in csv.DictReader(raw.splitlines(), delimiter=delim):
        try:
            rows.append({"no": (r.get("no") or "").strip(),
                         "start": float(r["start"]),
                         "end": float(r["end"])})
        except (TypeError, ValueError, KeyError):
            continue
    return rows


def _workdir_ok(spec):
    """workDir 会被整目录重建,必须挡住与关键目录重合/包含关键目录的配置。"""
    work = Path(spec["workDir"])
    try:
        resolved = work.resolve()
    except OSError:
        resolved = work.absolute()
    if str(resolved) == resolved.anchor:
        return "workDir 不能是盘符根目录: %s" % resolved
    for key in ("materialDir", "endingDir", "draftOutputDir"):
        target = Path(spec[key])
        try:
            rel = os.path.relpath(str(target.resolve()), str(resolved))
        except (OSError, ValueError):
            rel = os.path.relpath(str(target), str(resolved))
        if not rel.startswith(".."):
            return "workDir(%s) 不能等于或包含 %s(%s)" % (resolved, key, target)
    return ""


# ---------------------------------------------------------------- 总编排

def run_steps(spec, runner, emit, plan_builder=None, fallback_result_dir=None):
    """跑完整条产线并写 result.json,返回 result 字典。

    runner(argv, env=None) -> (code, stdout_text, stderr_text)
    emit(payload)          -> 收 PROGRESS
    plan_builder           -> plan 步替身(默认延迟 import auto_planner.build_plan)
    fallback_result_dir    -> spec 缺 workDir 时 result.json 的落盘目录
    """
    spec = dict(spec)
    for k, v in DEFAULTS.items():
        spec.setdefault(k, v)

    # ---- 启动参数校验(不依赖 Node,Python 侧再做一层)----
    missing = [f for f in REQUIRED_FIELDS if not str(spec.get(f) or "").strip()]
    if missing:
        result = {"ok": False, "error": "spec 缺字段 %s" % missing[0]}
        out_dir = spec.get("workDir") or fallback_result_dir or os.getcwd()
        write_result(out_dir, result)
        return result

    bad = _workdir_ok(spec)
    if bad:
        out_dir = spec.get("workDir") or fallback_result_dir or os.getcwd()
        result = {"ok": False, "error": bad}
        write_result(out_dir, result)
        return result

    work = Path(spec["workDir"])
    material_dir = spec["materialDir"]
    draft_out = Path(spec["draftOutputDir"])
    draft_src = draft_out / spec["draftName"]

    # ---- 幂等:workDir 整目录重建 ----
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    with open(work / "spec.json", "w", encoding="utf-8") as fp:
        json.dump(spec, fp, ensure_ascii=False, indent=2)

    result_path = work / "result.json"
    warnings = []
    env_base = dict(os.environ)
    env_base.update(BASE_ENV_OVERRIDES)
    jy_env = dict(env_base)
    jy_env["JY_SKILL_ROOT"] = str(_JY_SKILL_ROOT)

    py = sys.executable

    def fail(task, error, stderr=""):
        result = {"ok": False, "error": error, "failedStep": task,
                  "stderrTail": tail_lines(stderr)}
        emit(_payload(task, "error", _BASE[task]))
        write_result(result_path.parent, result)
        return result

    try:
        # ---- probe ----
        emit(_payload("probe", "start", _BASE["probe"]))
        probe_argv = [py, str(_DUANJU_SCRIPTS / "01_timeline.py"),
                      "--dir", material_dir, "--work", str(work),
                      "--ffprobe", resolve_ffprobe(spec)]
        code, out, err = runner(probe_argv, dict(env_base))
        if code != 0:
            raise StepFailure("probe", "步骤 probe 失败 (exit %d)" % code, err)
        emit(_payload("probe", "done", _BASE["ocr"]))

        # ---- ocr(串行单进程)----
        emit(_payload("ocr", "start", _BASE["ocr"]))
        files = media_files(material_dir)
        total = len(files)
        ocr_argv = [py, str(_DUANJU_SCRIPTS / "02_ocr_dir.py"),
                    "--dir", material_dir, "--work", str(work),
                    "--crop", str(spec["crop"]), "--fps", OCR_FPS,
                    "--ffmpeg", str(spec["ffmpegPath"])]
        code, out, err = runner(ocr_argv, dict(env_base))
        if code != 0:
            raise StepFailure("ocr", "步骤 ocr 失败 (exit %d)" % code, err)
        for i, name in enumerate(files, 1):
            percent = _BASE["ocr"] + (WEIGHTS["ocr"] * i) // max(total, 1)
            emit(_payload("ocr", "run", percent, current=i, total=total, file=name))
        emit(_payload("ocr", "done", _BASE["merge"]))

        # ---- merge ----
        emit(_payload("merge", "start", _BASE["merge"]))
        merge_argv = [py, str(_DUANJU_SCRIPTS / "03_merge_ocr.py"), "--work", str(work)]
        code, out, err = runner(merge_argv, dict(env_base))
        if code != 0:
            raise StepFailure("merge", "步骤 merge 失败 (exit %d)" % code, err)
        emit(_payload("merge", "done", _BASE["plan"]))

        # ---- plan(同进程,延迟导入 auto_planner,T5 并行开发)----
        emit(_payload("plan", "start", _BASE["plan"]))
        try:
            if plan_builder is None:
                import auto_planner
                builder = auto_planner.build_plan
            else:
                builder = plan_builder
        except (ImportError, AttributeError):
            raise StepFailure("plan", "auto_planner 未实现", "")
        try:
            ret = builder(work, spec)
        except Exception as exc:  # planner 内部异常也按 plan 步失败收口
            raise StepFailure("plan", "plan 失败: %s" % exc, "")
        if not (work / "plan.tsv").exists():
            raise StepFailure("plan", "plan 失败: build_plan 未写出 plan.tsv", "")
        if isinstance(ret, dict):
            warnings.extend(str(w) for w in (ret.get("warnings") or []))
        elif isinstance(ret, (list, tuple)):
            warnings.extend(str(w) for w in ret)
        emit(_payload("plan", "done", _BASE["validate"]))

        # ---- validate(终审不信任自己,最多 3 轮)----
        emit(_payload("validate", "start", _BASE["validate"]))
        v4_argv = [py, str(_DUANJU_SCRIPTS / "04_validate_plan.py"),
                   "--plan", str(work / "plan.tsv"),
                   "--offsets", str(work / "offsets.json"),
                   "--subs", str(work / "subs_abs.tsv"),
                   "--audio", "--src", material_dir,
                   "--ffmpeg", str(spec["ffmpegPath"]),
                   "--end-pad", str(spec["endPad"]),
                   "--start-lead", str(spec["startLead"]),
                   "--min-total", str(spec["minTotal"]),
                   "--max-total", str(spec["maxTotal"]),
                   "--max-overlap", str(spec["maxOverlapPct"]),
                   "--mode", "quality"]
        last_out = ""
        passed = False
        for rnd in range(1, MAX_VALIDATE_ROUNDS + 1):
            percent = _BASE["validate"] + (WEIGHTS["validate"] * rnd) // MAX_VALIDATE_ROUNDS
            emit(_payload("validate", "run", percent, current=rnd, total=MAX_VALIDATE_ROUNDS))
            code, out, err = runner(v4_argv, dict(env_base))
            if code == 0:
                passed = True
                break
            last_out = out or ""
            if rnd < MAX_VALIDATE_ROUNDS:
                try:
                    # 终审不信任自己:解析违规 → 修正指令 → 重建 plan.tsv 再验;
                    # auto_planner 缺席/异常时退化为原样重验(测试与降级场景)
                    import auto_planner
                    inst = auto_planner.adjust_after_report(last_out, rnd)
                    if inst:
                        if plan_builder is not None:
                            plan_builder(work, spec, corrections=inst)
                        else:
                            auto_planner.build_plan(work, spec, corrections=inst)
                except Exception:
                    pass
        if not passed:
            viol = [ln for ln in last_out.splitlines()
                    if ("❌" in ln or "违规" in ln or "  - " in ln)]
            detail = "\n".join(viol) if viol else tail_lines(last_out, 40)
            raise StepFailure("validate",
                              "校验 %d 轮未通过:\n%s" % (MAX_VALIDATE_ROUNDS, detail),
                              tail_lines(err, 200))
        emit(_payload("validate", "done", _BASE["draft"]))

        # ---- draft / verify(JY_SKILL_ROOT 注入)----
        spec_draft = str(work / "spec_draft.json")
        for task, sub in (("draft", "build"), ("verify", "verify")):
            emit(_payload(task, "start", _BASE[task]))
            argv = [py, str(_BUILDER), sub,
                    "--spec", spec_draft, "--drafts-root", str(draft_out)]
            code, out, err = runner(argv, dict(jy_env))
            if code != 0:
                raise StepFailure(task, "步骤 %s 失败 (exit %d)" % (task, code), err)
            if task == "verify":
                warnings.extend(ln.strip() for ln in (out or "").splitlines()
                                if ("⚠" in ln or "警告" in ln))
            emit(_payload(task, "done", _BASE[task] + WEIGHTS[task]))

        # ---- snapshot(整份明文快照 + 切点表)----
        emit(_payload("snapshot", "start", _BASE["snapshot"]))
        if not draft_src.is_dir():
            raise StepFailure("snapshot", "草稿不存在: %s" % draft_src, "")
        snap = work / "snapshot"
        snap.mkdir(exist_ok=True)
        shutil.copytree(draft_src, snap / spec["draftName"])
        shutil.copy2(work / "plan.tsv", snap / "plan.tsv")
        emit(_payload("snapshot", "done", 100))

        # ---- result(min/maxSeconds 从 plan.tsv 实算)----
        rows = read_plan_rows(work / "plan.tsv")
        durations = [r["end"] - r["start"] for r in rows]
        if not durations:
            raise StepFailure("snapshot", "plan 为空,无法统计时长", "")
        result = {"ok": True,
                  "draftPath": str(draft_src),
                  "snapshotPath": str(snap),
                  "planTsv": str(work / "plan.tsv"),
                  "timelines": len(rows),
                  "minSeconds": round(min(durations), 2),
                  "maxSeconds": round(max(durations), 2),
                  "maxOverlapPct": spec["maxOverlapPct"],
                  "warnings": warnings}
        write_result(result_path.parent, result)
        return result

    except StepFailure as sf:
        return fail(sf.task, sf.error, sf.stderr)


# ---------------------------------------------------------------- CLI

def real_runner(argv, env=None):
    """真实现命令执行器:子进程输出以 utf-8 文本捕获(Windows 编码坑兜底)。"""
    p = subprocess.run(argv, env=env, capture_output=True,
                       encoding="utf-8", errors="replace")
    return p.returncode, p.stdout or "", p.stderr or ""


def main(argv=None):
    try:  # Windows 控制台可能是 gbk,强制本进程 stdout 走 utf-8
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="幕析产线总控:--spec spec.json → 全链 → result.json")
    ap.add_argument("--spec", required=True, help="spec.json 路径")
    ap.add_argument("--work", default=None, help="覆盖 spec.workDir")
    args = ap.parse_args(argv)

    spec_path = Path(args.spec).resolve()
    try:
        with open(spec_path, encoding="utf-8-sig") as fp:
            spec = json.load(fp)
        if not isinstance(spec, dict):
            raise ValueError("spec 必须是 JSON 对象")
    except Exception as exc:
        result = {"ok": False, "error": "spec 读取失败: %s" % exc}
        write_result(spec_path.parent, result)
        print(json.dumps(result, ensure_ascii=False), flush=True)
        return 1

    if args.work:
        spec["workDir"] = args.work

    def emit(payload):
        print("PROGRESS " + json.dumps(payload, ensure_ascii=False), flush=True)

    try:
        result = run_steps(spec, real_runner, emit,
                           fallback_result_dir=str(spec_path.parent))
    except Exception as exc:  # 兜底:任何未预期异常也必须落 result.json
        result = {"ok": False, "error": "产线异常退出: %s" % exc,
                  "stderrTail": tail_lines(traceback.format_exc())}
        write_result(spec.get("workDir") or spec_path.parent, result)
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
