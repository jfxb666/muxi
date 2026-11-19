# -*- coding: utf-8 -*-
"""幕析 M1 产线总控:spec.json → 探测→OCR→合并→排条→校验→建稿→[模板]→快照 → result.json。

编排方案 A(单 Python 总控,见 docs/plans/2026-11-08-m1-design.md §1):
  probe    01_timeline.py   --dir --work --ffprobe          (子进程, sys.executable)
  ocr      02_ocr_dir.py    --dir --work [--crop] --fps 2   (子进程, 分片并行 N=min(cpu,4),单分片重试一次)
  merge    03_merge_ocr.py  --work                          (子进程)
  plan     auto_planner.build_plan(work_dir, spec)          (同进程, 延迟导入, T5 提供)
  validate 04_validate_plan.py --plan --offsets --subs --audio --src --ffmpeg ... --mode quality
           退出码非 0 → auto_planner.adjust_after_report(report, 轮次) 重排再验,最多 5 轮修正(共 6 次校验)
  draft    multitimeline_builder.py build --spec spec_draft.json --drafts-root ... (子进程, JY_SKILL_ROOT)
  verify   multitimeline_builder.py verify --spec ... --drafts-root ...       (子进程, JY_SKILL_ROOT)
  template template_extract.py --template --canvas --out --ffmpeg --ffprobe --report
           (子进程, 仅 spec.templateVideo 非空才跑;T20)
           report.ok=false → 失败;bandOk=false → 字幕带 y78–95% 硬约束,拒绝注入
           inject_overlay.py --draft --png --canvas --json-out
           (子进程;exit 2 = 草稿已变密文;注入在 snapshot 前做,保证明文快照含模板轨)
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
import threading
import traceback
from pathlib import Path

_SKILLS_DIR = Path(__file__).resolve().parent.parent
_MUXI_SCRIPTS = Path(__file__).resolve().parent
_DUANJU_SCRIPTS = _SKILLS_DIR / "duanju-cut-planning" / "scripts"
_JY_SKILL_ROOT = _SKILLS_DIR / "jianying-editor"
_BUILDER = _JY_SKILL_ROOT / "scripts" / "multitimeline_builder.py"
_TEMPLATE_EXTRACT = _MUXI_SCRIPTS / "template_extract.py"
_INJECT_OVERLAY = _MUXI_SCRIPTS / "inject_overlay.py"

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
    "crop": "",  # 空=按素材分辨率自动派生字幕带(02 的 derive_crop,1080x1920 校准);显式 w:h:x:y 原样下发,越界由 02 收敛
    "orientation": "follow",  # 输出画幅:follow=跟随素材;portrait/landscape/square=强制比例,不符时建稿层居中裁切
    "head_template": "",  # T4 片头模板视频(整段贴每条时间线最前);空=不使用
    "tail_template": "",  # T4 片尾模板视频(整段贴每条时间线最末);空=不使用
    "video_speed": "none",  # T6 轻随机变速:none=关;random=每条时间线 0.99~1.03 随机,只作用正文切段
    "renderMp4": False,  # MP4 直出(本轮新功能):false=只出剪映草稿;true=snapshot 后追加 ffmpeg 渲染
    "mp4OutDir": "",  # MP4 输出目录;空 = 由 run_steps 回落到草稿目录同级 mp4/
}
OCR_FPS = "2"
MAX_VALIDATE_ROUNDS = 13
STDERR_TAIL_LINES = 200

# 全管线累计进度权重(总和 100)。T20 新增 template 步、本轮新增 render 步(MP4 直出):
# 权重从大步匀出(ocr 44→40、validate 15→13、draft 14→12),render 得 8——
# 保证无模板/有模板、不开/开 MP4 各路径终值都恰为 100 且单调不减。
# 总权重 = 100,分两段对应两组界面阶段(PRD §9.2):
#   理解段 probe10/ocr80/merge10;出片段 plan21/validate28/draft26/verify2/template4/snapshot2/render17
# legacy 是平铺旧路径(不走 plan..snapshot),仍保留 3 个点占位,保证 render 收尾总进度到 100
WEIGHTS = {"probe": 10, "ocr": 80, "merge": 10, "plan": 21,
           "validate": 28, "draft": 26, "verify": 2, "template": 4, "snapshot": 2,
           "render": 17, "legacy": 3}
# 产线内部累计进度的终点(probe..render 权重合计)。legacy 是平铺旧路径的占位,不算进这条线。
TOTAL_WEIGHT = sum(WEIGHTS[k] for k in ("probe", "ocr", "merge", "plan", "validate",
                                        "draft", "verify", "template", "snapshot", "render"))
# 子任务区间起点(全局 0–100 的换算表)。产线自己只发「本子任务内 0–100」,
# 换算是 make_emit 的事;这里保留起点表供建稿/渲染里做跨步进度用。
_BASE = {}
_acc = 0
for _t in ["probe", "ocr", "merge", "plan", "validate", "draft", "verify", "template",
           "snapshot", "render", "legacy"]:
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


def read_json_dict(path):
    """读 JSON 文件为 dict;缺失/坏 JSON/非对象 → None(template 步报告读取用)。"""
    try:
        with open(path, encoding="utf-8-sig") as fp:
            data = json.load(fp)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def canvas_of(spec_draft_path):
    """从 spec_draft.json 读画布(builder/plan 步落盘 {canvas:{width,height}});缺/坏 → None。"""
    data = read_json_dict(spec_draft_path)
    if not data:
        return None
    canvas = data.get("canvas") or {}
    try:
        w, h = int(canvas["width"]), int(canvas["height"])
    except (KeyError, TypeError, ValueError):
        return None
    if w <= 0 or h <= 0:
        return None
    return w, h


def report_error_suffix(report_path):
    """报告 JSON 里有 error 字段就拼成「: <error>」后缀;拿不到 → 空串。"""
    rep = read_json_dict(report_path)
    if rep and rep.get("error"):
        return ": %s" % rep["error"]
    return ""


# 子任务 → 界面阶段名(PRD §9.1 契约)。legacy 是旧版平铺路径,归入 snapshot 段,
# 不能让界面冒出第十个阶段。
_STAGE_OF_TASK = {"probe": "probe", "ocr": "ocr", "merge": "merge",
                  "plan": "plan", "validate": "validate", "draft": "draft",
                  "verify": "verify", "template": "template",
                  "snapshot": "snapshot", "render": "render", "legacy": "snapshot"}
# 单元类型:这是按「集」推进的单元(第几集/共几集)
_EPISODE_TASKS = {"probe", "ocr", "merge"}


def _interpolate(owner, percent):
    """子任务内 percent(0–100)→ 全局 percent。owner 必须已收窄成真实区间名。"""
    base = _BASE[owner]
    weight = WEIGHTS[owner]
    ratio = min(1.0, max(0.0, float(percent) / 100.0))
    return int(round(base + weight * ratio))


def _stage_percent(owner, payload, state):
    """阶段内百分比(0-100)。

    逐集的阶段(probe/ocr)用「已完成集数 / 总集数」算,而不是信任子脚本各分片自己报的
    percent——分片并行时每片都是 1/1,直接拿来用会让进度条在 90% 一动不动。
    其余阶段仍用子脚本/产线自己给的 percent。
    """
    if owner not in _EPISODE_TASKS:
        return None
    phase = str(payload.get("phase") or "")
    if phase == "done":
        return 100
    total = int(payload.get("total") or 0)
    current = int(payload.get("current") or 0)
    file = str(payload.get("file") or "")
    if total <= 0 or current <= 0:
        return None
    seen = state["episodes"].setdefault(owner, set())
    # 同一批分片各自的 current 都是 1..N,总集数以最大值(即集合大小)为准
    if file:
        seen.add(file)
    done = max(current, len(seen))
    total = max(total, done)
    return min(100, 100 * done // total)


def make_emit(emit, task_id=""):
    """把裸 emit 包成「契约版」:每行补 stage/unit/taskId + 产线累计 percent。

    产线自己的 percent 只在当前子任务区间内有效(render 步甚至直接给 100),
    界面要的是一个一路往前走的数,所以这里按 WEIGHTS 区间换算一次。
    口径:识别段(probe/ocr/merge)自成 0-100,出片段接着 100 往上走到 TOTAL_WEIGHT——
    整条线单调不降;子脚本晚到的旧阶段进度(如 ocr 跑完后才补的 probe 行)
    只会把 stage 改成它的阶段,percent 绝不回落。
    """
    # task:当前主任务;stage:最近一次主任务对应的界面阶段;sealed:已写满的阶段
    # episodes:已报过逐集进度的集(同一集只报第一次,分片半程重试不重复计数)
    state = {"task": "", "stage": "", "sealed": set(), "episodes": {}, "stages": {}}
    stage_pct = state["stages"]
    floor = {"percent": 0}

    def owner_of(task):
        task = str(task or "")
        if not task:
            return ""
        if task == "legacy":          # 旧平铺路径排在 render 之后,对界面归 snapshot 段
            return "snapshot"
        return task if task in WEIGHTS else ""

    def emit_with_contract(payload):
        raw_task = str(payload.get("task") or "")
        owner = owner_of(raw_task)
        if owner:
            state["task"] = raw_task
            old_stage = state["stage"]
            state["stage"] = _STAGE_OF_TASK.get(raw_task, raw_task)
            if old_stage and old_stage != state["stage"]:
                # 阶段切换:把上一段的收尾百分比补到线的最前面,
                # 界面按「已完成阶段 + 当前阶段」两段画进度时不会出现断档。
                floor["percent"] = max(floor["percent"], _BASE[state["stage"]])
        stage = str(payload.get("stage") or state["stage"] or
                    _STAGE_OF_TASK.get(raw_task, raw_task or ""))
        unit = str(payload.get("unit") or
                   ("episode" if raw_task in _EPISODE_TASKS else "clip"))
        stage_percent = None
        if owner:
            stage_percent = _stage_percent(owner, payload, state)
            if stage_percent is None:
                stage_percent = max(0, min(100, int(payload.get("percent") or 0)))
            percent = _interpolate(owner, stage_percent)
            if owner in state["sealed"]:      # 已跑完的阶段:进度只进不退
                percent = max(percent, _BASE[owner] + WEIGHTS[owner])
            if str(payload.get("phase") or "") == "done":
                state["sealed"].add(owner)
        else:
            percent = int(payload.get("percent") or 0)
        percent = max(floor["percent"], percent)   # 整条线单调不降
        floor["percent"] = percent
        merged = dict(payload)
        merged.update({"task": raw_task, "stage": stage, "unit": unit,
                       "percent": percent})
        if stage_percent is not None:
            # percent 是整条线的进度;stagePercent 是本阶段自己的进度(面板「本阶段 x%」)
            merged["stagePercent"] = int(stage_percent)
        if task_id:
            merged["taskId"] = task_id
        emit(merged)

    return emit_with_contract


def _adopt_child(emit, task, env):
    """把子脚本发来的 PROGRESS 行改写成「父任务 + 子阶段」的进度。

    子脚本只知道自己在跑第几集(percent 是本子任务内的 0–100),
    taskId/全局 percent 统一由父进程的 make_emit 补,这里只负责口径一致。
    """
    def on_event(payload):
        if not isinstance(payload, dict):
            return
        merged = dict(payload)
        merged["task"] = task
        merged["stage"] = str(payload.get("stage") or task)
        raw_phase = str(payload.get("phase") or "running")
        merged["phase"] = "done" if raw_phase == "done" else "run"
        # 子脚本的收尾 told 完成的,父进程自己还会再发一条 done(带自己的 current/total),
        # 同阶段两条 done 会让界面上看到两次"完成",这里把子脚本的 done 降为 run。
        if merged["phase"] == "done":
            merged["phase"] = "run"
        emit(merged)

    return on_event


def _payload(task, phase, percent, current=0, total=0, file="", unit=""):
    payload = {"task": task, "phase": phase, "percent": percent,
               "current": current, "total": total, "file": file,
               "stage": _STAGE_OF_TASK.get(task, task),
               "unit": unit or ("episode" if task in _EPISODE_TASKS else "clip")}
    return payload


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
            # 跨盘符(C:↔E: 等)时 relpath 直接抛 ValueError——不同盘符必然
            # 不构成「包含」关系,守卫目的是防 workDir 吞掉关键目录,放行即可
            continue
        if not rel.startswith(".."):
            return "workDir(%s) 不能等于或包含 %s(%s)" % (resolved, key, target)
    return ""


# ---------------------------------------------------------------- 总编排

def run_steps(spec, runner, emit, plan_builder=None, fallback_result_dir=None,
              ocr_shards=None):
    """跑完整条产线并写 result.json,返回 result 字典。

    runner(argv, env=None) -> (code, stdout_text, stderr_text)
    emit(payload)          -> 收 PROGRESS(契约版:stage/unit/taskId/全局 percent)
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
    # U1 参数中心:Electron 侧把 projectConfig 随 spec.json 下发;workDir 每次运行都被
    # rmtree 重建,主进程无法提前落盘,必须在清空后从这里回写 <work>/project.json
    # 供 llm_hooks/combo_planner 读取。CLI 直跑无该字段时,脚本侧自带兜底默认。
    proj_cfg = spec.get("projectConfig")
    if isinstance(proj_cfg, dict) and proj_cfg:
        with open(work / "project.json", "w", encoding="utf-8") as fp:
            json.dump(proj_cfg, fp, ensure_ascii=False, indent=2)

    # 工程工作区播种(spec.projectWorkDir 由主进程注入,渲染层不可控):
    # 用户在阶段 2 确认过的识别结果/台词表/旁白随产线带入,
    # 使「阶段 3 预览看到的组合」与「实际生成的成片」同源。
    # 只从工程工作区单向拷入,产线不会写回该目录。
    seeded_points = False
    project_work = str(spec.get("projectWorkDir") or "").strip()
    if project_work:
        project_src = Path(project_work)
        if project_src.is_dir():
            for name in ("ai_highlight.json", "subs_abs.tsv", "ai_narration.json"):
                seed = project_src / name
                try:
                    if seed.exists() and seed.stat().st_size > 0:
                        shutil.copy2(seed, work / name)
                        if name == "ai_highlight.json":
                            seeded_points = True
                except OSError:
                    # 单个文件播种失败不阻断产线:下游会走重新识别/机制级兜底
                    pass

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
        emit(_payload(task, "error", 0))
        write_result(result_path.parent, result)
        return result

    try:
        # ---- probe ----
        emit(_payload("probe", "start", 0))
        probe_argv = [py, str(_DUANJU_SCRIPTS / "01_timeline.py"),
                      "--dir", material_dir, "--work", str(work),
                      "--ffprobe", resolve_ffprobe(spec)]
        code, out, err = runner(
            probe_argv, dict(env_base),
            on_event=_adopt_child(emit, "probe", dict(env_base)))
        if code != 0:
            raise StepFailure("probe", "步骤 probe 失败 (exit %d)" % code, err)
        emit(_payload("probe", "done", 100))

        # ---- ocr(分片并行,N=min(cpu,4) 且 ≤ 文件数;单分片失败串行重试一次)----
        emit(_payload("ocr", "start", 0))
        files = media_files(material_dir)
        total = len(files)
        ocr_base = [py, str(_DUANJU_SCRIPTS / "02_ocr_dir.py"),
                    "--dir", material_dir, "--work", str(work),
                    "--fps", OCR_FPS,
                    "--ffmpeg", str(spec["ffmpegPath"]),
                    "--ffprobe", resolve_ffprobe(spec)]
        if str(spec.get("crop") or "").strip():
            ocr_base += ["--crop", str(spec["crop"])]
        shards = (max(1, min(os.cpu_count() or 1, 4, total or 1))
                  if ocr_shards is None else max(1, int(ocr_shards)))

        def _shard_argv(idx):
            return ocr_base + (["--part", str(idx), "--parts", str(shards)]
                               if shards > 1 else [])

        if shards > 1:
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(max_workers=shards) as pool:
                outcomes = list(pool.map(
                    lambda i: runner(_shard_argv(i), dict(env_base),
                                     on_event=_adopt_child(emit, "ocr", dict(env_base))),
                    range(shards)))
            for idx, (code, _out, serr) in enumerate(outcomes):
                if code != 0:
                    code, _out, serr = runner(_shard_argv(idx), dict(env_base))
                    if code != 0:
                        raise StepFailure("ocr",
                                          "分片 %d 失败 (exit %d)" % (idx, code), serr)
        else:
            code, out, err = runner(_shard_argv(0), dict(env_base),
                                    on_event=_adopt_child(emit, "ocr", dict(env_base)))
            if code != 0:
                raise StepFailure("ocr", "步骤 ocr 失败 (exit %d)" % code, err)
        # 逐集进度由 02_ocr_dir.py 实时发出;这里只在没有任何逐集事件时补一条汇总,
        # 不重放整轮(重放会让界面在 90% 卡住后突然补满,PRD §8.2 观察到的现象)。
        # 子脚本一条逐集行都没发(例如帧全为空的极端情况)时补一条,避免这一步看起来卡在起点
        emit(_payload("ocr", "run", 100, current=total, total=total, unit="episode"))
        emit(_payload("ocr", "done", 100))

        # ---- merge ----
        emit(_payload("merge", "start", 0))
        merge_argv = [py, str(_DUANJU_SCRIPTS / "03_merge_ocr.py"), "--work", str(work)]
        code, out, err = runner(merge_argv, dict(env_base),
                                on_event=_adopt_child(emit, "merge", dict(env_base)))
        if code != 0:
            raise StepFailure("merge", "步骤 merge 失败 (exit %d)" % code, err)
        emit(_payload("merge", "done", 100))

        # ---- ai + combo(内容级语义选点；失败一律降级，不阻断机制级产线)----
        # 参数中心产物 project.json 随 spec.json 下发、启动时回写；CLI 直跑时脚本自带兜底默认。
        project_json = work / "project.json"
        combo_corrections = None
        try:
            # 已播种工程工作区识别结果时不重跑 llm_hooks:
            # write_outputs 会无条件覆写 ai_highlight.json,再跑等于把用户
            # 在阶段 2 确认过的点清掉。缺台词表等缺口由下游兜底并如实告警。
            if seeded_points:
                warnings.append("标记点沿用工程工作区已有识别结果，未重复调用模型")
            elif bool(spec.get("llmEnabled", True)):
                ai_argv = [py, str(_MUXI_SCRIPTS / "llm_hooks.py"),
                           "--work", str(work), "--config", str(project_json)]
                ai_code, _ai_out, ai_err = runner(ai_argv, dict(env_base))
                if ai_code != 0:
                    warnings.append("AI 语义分析未执行 (exit %d): %s"
                                    % (ai_code, tail_lines(ai_err, 120)))
            combo_argv = [py, str(_MUXI_SCRIPTS / "combo_planner.py"), "--plan",
                          "--work", str(work), "--config", str(project_json)]
            cb_code, _cb_out, cb_err = runner(combo_argv, dict(env_base))
            if cb_code != 0:
                warnings.append("组合器未执行 (exit %d): %s"
                                % (cb_code, tail_lines(cb_err, 120)))
            combo_file = work / "combo_plan.json"
            if combo_file.exists():
                with open(combo_file, encoding="utf-8") as fp:
                    combo = json.load(fp) or {}
                corr = combo.get("corrections") or {}
                if corr.get("start_fix"):
                    combo_corrections = corr
                    spec["timelineCount"] = int(combo.get("timelineCount") or spec.get("timelineCount", 20))
                    for w in combo.get("warnings") or []:
                        warnings.append("组合器: %s" % w)
                combo_file.unlink()

            # 阶段 3 勾选组合随 spec 下发:直接以其 start/end 构造修正,
            # 覆盖组合器重排结果,保证「预览勾了什么,产物就是什么」。
            # 04 音频终审仍会在其上做逐行复核/微调。
            spec_combos = spec.get("combos")
            if isinstance(spec_combos, list) and spec_combos:
                fix_start = {}
                fix_end = {}
                combo_order = []
                for row in spec_combos:
                    if not isinstance(row, dict):
                        continue
                    try:
                        no = int(row.get("no"))
                        start_ms = float(row.get("startMs"))
                        end_ms = float(row.get("endMs"))
                    except (TypeError, ValueError):
                        continue
                    if end_ms <= start_ms:
                        continue
                    fix_start[str(no)] = start_ms / 1000.0
                    fix_end[str(no)] = end_ms / 1000.0
                    combo_order.append(no)
                if fix_start:
                    combo_corrections = {"start_fix": fix_start, "end_fix": fix_end,
                                         "comboOrder": combo_order}
                    spec["timelineCount"] = len(fix_start)
        except Exception as exc:
            warnings.append("AI/组合步骤异常，已回退机制级排条: %s" % exc)

        # ---- plan(同进程,延迟导入 auto_planner,T5 并行开发)----
        emit(_payload("plan", "start", 0))
        try:
            if plan_builder is None:
                import auto_planner
                builder = auto_planner.build_plan
            else:
                builder = plan_builder
        except (ImportError, AttributeError):
            raise StepFailure("plan", "auto_planner 未实现", "")
        try:
            # 组合器给出起点/止点 hint 时注入 corrections（auto_planner 内部当作 hint 消费），
            # 04 音频终审仍会硬复核；没有组合结果时走原有机制级均匀铺条，零回归。
            if combo_corrections is not None:
                ret = builder(work, spec, corrections=combo_corrections)
            else:
                ret = builder(work, spec)
        except TypeError:
            # 注入的测试替身可能只接受 (work, spec)，退回两参调用
            ret = builder(work, spec)
        except Exception as exc:  # planner 内部异常也按 plan 步失败收口
            raise StepFailure("plan", "plan 失败: %s" % exc, "")
        if not (work / "plan.tsv").exists():
            raise StepFailure("plan", "plan 失败: build_plan 未写出 plan.tsv", "")
        if isinstance(ret, dict):
            warnings.extend(str(w) for w in (ret.get("warnings") or []))
        elif isinstance(ret, (list, tuple)):
            warnings.extend(str(w) for w in ret)
        emit(_payload("plan", "done", 100))

        # ---- validate(终审不信任自己,最多 3 轮)----
        emit(_payload("validate", "start", 0))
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
            percent = 100 * rnd // MAX_VALIDATE_ROUNDS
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
                    # 04 的精确修正优先，组合器的起点/止点 hint 作基线保留，
                    # 避免重排后回退成均匀铺条。
                    merged = dict(inst or {})
                    if combo_corrections:
                        for field in ("start_fix", "end_fix"):
                            base_map = dict(combo_corrections.get(field) or {})
                            base_map.update((inst or {}).get(field) or {})
                            if base_map:
                                merged[field] = base_map
                    if merged:
                        patched = False
                        patch_err = ""
                        if plan_builder is None:
                            # 顺剪模式:外科修补直改现有 plan,行边界不漂移;
                            # 修补不了(缺文件/无可用修正/行号越界)再回退整轮重排。
                            try:
                                patched = auto_planner.patch_plan(work, merged)
                            except Exception as exc:
                                patch_err = repr(exc)
                        try:
                            with open(os.path.join(work, "adjust_log.txt"), "a",
                                      encoding="utf-8") as _fp:
                                _fp.write("round %d patched=%s err=%s merged=%s report=%s"
                                          % (rnd, patched, patch_err,
                                             json.dumps(merged, ensure_ascii=False),
                                             (last_out or "")[:220].replace("\n", " | ")))
                                _fp.write("\n")
                        except Exception:
                            pass
                        if not patched:
                            if plan_builder is not None:
                                plan_builder(work, spec, corrections=merged)
                            else:
                                auto_planner.build_plan(work, spec, corrections=merged)
                except Exception:
                    pass
        if not passed:
            viol = [ln for ln in last_out.splitlines()
                    if ("❌" in ln or "违规" in ln or "  - " in ln)]
            detail = "\n".join(viol) if viol else tail_lines(last_out, 40)
            raise StepFailure("validate",
                              "校验 %d 轮未通过:\n%s" % (MAX_VALIDATE_ROUNDS, detail),
                              tail_lines(err, 200))
        emit(_payload("validate", "done", 100))

        # ---- draft / verify(JY_SKILL_ROOT 注入)----
        spec_draft = str(work / "spec_draft.json")
        for task, sub in (("draft", "build"), ("verify", "verify")):
            emit(_payload(task, "start", 0))
            argv = [py, str(_BUILDER), sub,
                    "--spec", spec_draft, "--drafts-root", str(draft_out)]
            if task == "draft":
                # 同名草稿已存在时 builder 默认 refuse(exit 2):产线本来就是重跑语义,
                # 旧草稿由 builder 自己改名 _bak_ 保留,这里显式要求重建。
                argv.append("--force")
            code, out, err = runner(argv, dict(jy_env))
            if code != 0:
                raise StepFailure(task, "步骤 %s 失败 (exit %d)" % (task, code), err)
            if task == "verify":
                warnings.extend(ln.strip() for ln in (out or "").splitlines()
                                if ("⚠" in ln or "警告" in ln))
            emit(_payload(task, "done", 100))

        # ---- template(T20,可选:spec.templateVideo 非空才做 提取→字幕带硬校验→注入)----
        # 注入排在 snapshot 前:明文快照里必须已含 Overlay 模板轨
        template_video = str(spec.get("templateVideo") or "").strip()
        if template_video:
            emit(_payload("template", "start", 0))
            canvas = canvas_of(spec_draft)
            if canvas is None:
                raise StepFailure("template",
                                  "spec_draft.json 缺有效 canvas(width/height),"
                                  "无法确定模板画布尺寸", "")
            cw, ch = canvas
            tpl_dir = work / "template"
            extract_report_path = tpl_dir / "report.json"
            inject_report_path = tpl_dir / "inject_report.json"

            # a) 提取(template_extract.py 黑盒子进程;exit 0 = 提取成功,含 bandOk=false)
            extract_argv = [py, str(_TEMPLATE_EXTRACT),
                            "--template", template_video,
                            "--canvas", "%dx%d" % (cw, ch),
                            "--out", str(tpl_dir),
                            "--ffmpeg", str(spec["ffmpegPath"]),
                            "--ffprobe", resolve_ffprobe(spec),
                            "--report", str(extract_report_path)]
            code, out, err = runner(extract_argv, dict(env_base))
            if code != 0:
                raise StepFailure("template",
                                  "模板提取失败 (exit %d)%s" % (code, report_error_suffix(extract_report_path)),
                                  err)
            emit(_payload("template", "run", 50))
            extract_report = read_json_dict(extract_report_path)
            if extract_report is None:
                raise StepFailure("template",
                                  "模板提取 report.json 缺失或不可读: %s" % extract_report_path, "")
            if not extract_report.get("ok"):
                raise StepFailure("template",
                                  str(extract_report.get("error") or "模板提取失败(ok=false)"), "")
            if extract_report.get("bandOk") is False:
                raise StepFailure("template",
                                  "模板元素侵入烧录字幕区 y78–95%%(硬约束),已拒绝注入:"
                                  "alphaBBox=%s canvas=%dx%d"
                                  % (extract_report.get("alphaBBox"), cw, ch), "")

            # b) 注入(inject_overlay.py 黑盒子进程;exit 2 = 草稿已变密文)
            inject_argv = [py, str(_INJECT_OVERLAY),
                           "--draft", str(draft_src),
                           "--png", str(extract_report.get("pngPath") or ""),
                           "--canvas", "%dx%d" % (cw, ch),
                           "--json-out", str(inject_report_path)]
            code, out, err = runner(inject_argv, dict(env_base))
            inject_report = read_json_dict(inject_report_path) or {}
            if code == 2:
                detail = str(inject_report.get("error") or "").strip()
                raise StepFailure("template",
                                  "草稿已变密文,无法注入" + (": %s" % detail if detail else ""),
                                  err)
            if code != 0:
                detail = (str(inject_report.get("error") or "").strip()
                          or tail_lines(out or err, 40))
                raise StepFailure("template", "模板注入失败 (exit %d): %s" % (code, detail), err)
            emit(_payload("template", "run", 100))

            route = str(extract_report.get("route") or "")
            n_timelines = len(inject_report.get("timelines") or [])
            warnings.append("模板已注入 %d 条时间线(route=%s)" % (n_timelines, route))
            emit(_payload("template", "done", 100))

        # ---- legacy 拆分(可选,8.9 等旧版剪映兼容:每条时间线 → 独立单草稿并注册)----
        # 拆分不修改多时间线草稿本体,快照语义不受影响
        if spec.get("legacySplit"):
            emit(_payload("legacy", "start", 0))
            legacy_argv = [py, str(Path(__file__).resolve().parent / "legacy_split.py"),
                           "--draft", str(draft_src), "--drafts-root", str(draft_out),
                           "--prefix", spec["draftName"], "--register",
                           "--report", str(work / "legacy_report.json")]
            code, out, err = runner(legacy_argv, dict(env_base))
            if code != 0:
                raise StepFailure("legacy", "步骤 legacy 失败 (exit %d)" % code, err)
            warnings.append("legacy 拆分:已按 8.9 经典布局生成 %s-01… 单草稿并注册索引" % spec["draftName"])
            emit(_payload("legacy", "done", 100))

        # ---- snapshot(整份明文快照 + 切点表)----
        emit(_payload("snapshot", "start", 0))
        if not draft_src.is_dir():
            raise StepFailure("snapshot", "草稿不存在: %s" % draft_src, "")
        snap = work / "snapshot"
        snap.mkdir(exist_ok=True)
        shutil.copytree(draft_src, snap / spec["draftName"])
        shutil.copy2(work / "plan.tsv", snap / "plan.tsv")
        # render 开启时后面还有 render 步,进度让位给 render;关闭时这里就是终点,直接到 100
        emit(_payload("snapshot", "done", 100))

        # ---- render(MP4 直出,本轮新功能;失败/缺 ffmpeg 一律降级为警告,不阻断草稿交付)----
        mp4_files = []
        if spec.get("renderMp4"):
            ffmpeg_exe = str(spec.get("ffmpegPath") or "").strip()
            if ffmpeg_exe in (".", "./", ".\\"):  # 占位路径视为未配置
                ffmpeg_exe = ""
            if not ffmpeg_exe:
                warnings.append("MP4 直出已开启但未配置 ffmpeg,已跳过渲染(草稿不受影响)")
                emit(_payload("render", "done", 100))
            else:
                emit(_payload("render", "start", 0))
                mp4_out = str(spec.get("mp4OutDir") or "").strip() or \
                    str(draft_out.parent / "mp4")
                render_argv = [py, str(_MUXI_SCRIPTS / "render_mp4.py"),
                               "--plan", str(work / "plan.tsv"),
                               "--offsets", str(work / "offsets.json"),
                               "--src", material_dir,
                               "--out", mp4_out,
                               "--draft-name", str(spec["draftName"]),
                               "--ffmpeg", ffmpeg_exe,
                               "--report", str(work / "render_report.json")]

                def render_on_event(p):
                    cur = int(p.get("current") or 0)
                    tot = max(int(p.get("total") or 0), 1)
                    percent = max(1, 100 * cur // tot)
                    emit(_payload("render", "run", percent, current=cur, total=tot))

                code, out, err = runner(render_argv, dict(env_base), on_event=render_on_event)
                render_report = read_json_dict(work / "render_report.json") or {}
                if code != 0:
                    detail = str(render_report.get("error") or "").strip() or tail_lines(err, 40)
                    warnings.append("MP4 渲染未完成(exit %d),草稿已正常产出: %s" % (code, detail))
                else:
                    mp4_files = [str(p) for p in (render_report.get("mp4Files") or [])]
                    warnings.append("MP4 直出:已渲染 %d 个 MP4(无字幕干净画面,字幕轨在草稿内)"
                                    % len(mp4_files))
                emit(_payload("render", "done", 100))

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
                  "mp4Files": mp4_files,
                  "warnings": warnings}
        write_result(result_path.parent, result)
        return result

    except StepFailure as sf:
        return fail(sf.task, sf.error, sf.stderr)


# ---------------------------------------------------------------- CLI

def _stream_lines(stream, name, collect, on_line):
    """读一路子进程输出:全量收进 collect 列表,同时按行原样回调 on_line(stream, line)。

    stderr 每行补 "[stderr] " 前缀再交出去,否则和 stdout 混在一起分不清来源;
    收进 collect 的是**不带前缀**的原文,保住返回给上层的 stdout/stderr 语义不变。
    """
    for raw in iter(stream.readline, ""):
        collect.append(raw)
        if on_line is not None:
            on_line(name, ("[stderr] " if name == "stderr" else "") + raw)


def real_runner(argv, env=None, on_event=None, cwd=None, on_output=None):
    """真实现命令执行器:子进程输出流式读取(边跑边落日志),跑完再交给上层判断。

    - stdout/stderr 都以 utf-8 文本读(Windows 编码坑兜底),返回 (code, stdout, stderr)
    - on_event:逐行解析 stdout 的 PROGRESS JSON 并回调(渲染步进度透传)
    - on_output(stream, line):每一行**原始文本**实时回调,父进程靠它把子步骤的
      真实打印(含 traceback)写进 jobs/<id>.log —— 失败时日志里必须有现场

    用 Popen 而不是 subprocess.run(capture_output=True):后者要等子进程结束才有输出,
    30+ 集真跑时日志几十分钟一片空白,失败原因也只能从 result.json 里找。
    """
    if on_output is None:
        proc = subprocess.run(argv, env=env, cwd=cwd, capture_output=True,
                              encoding="utf-8", errors="replace")
        if on_event is not None:
            for line in (proc.stdout or "").splitlines():
                if line.startswith("PROGRESS "):
                    try:
                        payload = json.loads(line[len("PROGRESS "):])
                    except ValueError:
                        continue
                    if isinstance(payload, dict):
                        on_event(payload)
        return proc.returncode, proc.stdout or "", proc.stderr or ""

    out_lines, err_lines = [], []
    proc = subprocess.Popen(argv, env=env, cwd=cwd, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, encoding="utf-8", errors="replace",
                            bufsize=1)
    # stderr 放后台线程读:两个管道都在主线程顺序读会互相等死(管道缓冲区写满即阻塞)
    threads = []
    if proc.stderr is not None:
        th = threading.Thread(target=_stream_lines,
                              args=(proc.stderr, "stderr", err_lines, on_output),
                              daemon=True)
        th.start()
        threads.append(th)
    def on_stdout_line(_name, line):
        on_output("stdout", line)
        if on_event is not None and line.startswith("PROGRESS "):
            try:
                payload = json.loads(line[len("PROGRESS "):])
            except ValueError:
                return
            if isinstance(payload, dict):
                on_event(payload)

    if proc.stdout is not None:
        _stream_lines(proc.stdout, "stdout", out_lines, on_stdout_line)
    for th in threads:
        th.join(timeout=10)
    proc.wait()
    return proc.returncode, "".join(out_lines), "".join(err_lines)


def _utf8_stdio():
    """I0-C:Windows 上 stdout 可能是 cp936,一打印 emoji/箭头就整步崩;
    能重配就重配成 utf-8(errors=replace 兜底),重配不了就算了。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def main(argv=None):
    _utf8_stdio()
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

    # PRD I0-B:每行 PROGRESS 补 stage/unit/taskId 与全局 percent
    # (子任务区间起点 + 区间内比例 × 区间权重;render 步的 100 会被夹在该区间内)
    emit = make_emit(emit, task_id=str(spec.get("jobId") or ""))

    # PRD P0:子步骤(01/02/03/04…)的原始 stdout/stderr 逐行打回本进程 stdout/stderr,
    # 主进程 tee 进 userData/jobs/<id>.log —— 失败时日志里必须有那个 traceback,
    # 否则 30+ 集真跑只有一句 "步骤 ocr 失败 (exit 1)",照样定位不了。
    def log_runner(argv, env=None, on_event=None, cwd=None, on_output=None):
        def relay(stream, line):
            if stream == "stderr":
                sys.stderr.write(line)
                sys.stderr.flush()
            else:
                sys.stdout.write(line if line.endswith("\n") else line + "\n")
                sys.stdout.flush()
        return real_runner(argv, env, on_event, cwd, on_output or relay)

    try:
        result = run_steps(spec, log_runner, emit,
                           fallback_result_dir=str(spec_path.parent))
    except Exception as exc:  # 兜底:任何未预期异常也必须落 result.json
        result = {"ok": False, "error": "产线异常退出: %s" % exc,
                  "stderrTail": tail_lines(traceback.format_exc())}
        write_result(spec.get("workDir") or spec_path.parent, result)
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
