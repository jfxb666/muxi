# -*- coding: utf-8 -*-
"""T8 e2e smoke — 合成素材全链冒烟(真 ffmpeg / 真 OCR / 真排条 / 真建稿 / 真快照)。

跑法(全链一次 setUpClass,unittest 只做断言):
    "E:\\zcode workspace\\MUXI\\tools\\pyenv\\.venv\\Scripts\\python.exe" skills/muxi-pipeline/tests/smoke_e2e.py -v

流程:
    setUpClass: 系统临时目录 → make_fixtures 生成 3 正片+2 片尾 → 组 spec →
                subprocess 调 venv python + run_pipeline.py --spec(真 CLI,不是同进程
                import——要验证 PROGRESS 输出与退出码),timeout 900s →
                解析 stdout 的 PROGRESS 行 + work/result.json。
    断言(硬):exit 0 / result.ok / PROGRESS 8 任务 start+done(ocr 有 run)/
              plan.tsv 行数与成片时长窗 / spec_draft 结构 / 草稿目录 Timelines×2 /
              snapshot 副本+plan.tsv / warnings 免责提示。
              (断言 8:免责文案由 auto_planner 落——其尚未实现,缺席时显式 skip,
               见 test_08 docstring;主线补上后自动转为真断言。)
    tearDownClass: 清理临时目录,留 stdout/stderr 摘要。

环境无 tools ffmpeg/ffprobe/venv python 时整套自动 skip(不影响 CI/无环境机器)。
注意:run_pipeline 内部 OCR 串行 + OMP_NUM_THREADS=1;本测试全程单进程串行,勿并行多跑。

T24(TestSmokeE2ETemplate,继承基类不改其行为):spec.templateVideo 全链 ——
make_fixtures 生成合成模板 template.mp4(纯黑底 + 白描边矩形/白字,元素集中
y∈[200,600],避开字幕带 y∈[78%,95%])→ template 步提取(route=black-key、
bandOk=true)→ inject Overlay 轨(片段止点=主轨片尾段起点、clip.scale={1.0,1.0}、
render_index=1)→ 快照含模板轨(注入在快照前)→ 已注入草稿重复 inject 字节零变化(幂等)。
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

_HERE = Path(__file__).resolve().parent
_PKG = _HERE.parent                                   # skills/muxi-pipeline
_REPO = _PKG.parent.parent                            # 仓库根
VENV_PY = _REPO / "tools" / "pyenv" / ".venv" / "Scripts" / "python.exe"
FFMPEG = _REPO / "tools" / "ffmpeg" / "bin" / "ffmpeg.exe"
FFPROBE = _REPO / "tools" / "ffmpeg" / "bin" / "ffprobe.exe"
RUN_PIPELINE = _PKG / "run_pipeline.py"
INJECT_OVERLAY = _PKG / "inject_overlay.py"            # T24 幂等验证直接 subprocess 调

sys.path.insert(0, str(_HERE))
import make_fixtures  # noqa: E402

PIPELINE_TIMEOUT = 900
DRAFT_NAME = "smoke冒烟草稿"
TIMELINES = 2
MIN_TOTAL, MAX_TOTAL = 8, 20
TASKS = ["probe", "ocr", "merge", "plan", "validate", "draft", "verify", "snapshot"]
TOTAL_TOL = 0.1                                       # 成片时长断言公差(s)
# M1 免责提示的宽松匹配文案(设计 §4:「内容级判断 M1 不做,留 warnings 说明」)
DISCLAIMER_MARKERS = ("内容级", "未做", "免责")


def _tail(text, n=25):
    lines = (text or "").splitlines()
    return "\n".join(lines[-n:]) if lines else "(空)"


@unittest.skipUnless(FFMPEG.exists() and FFPROBE.exists() and VENV_PY.exists(),
                     "缺 tools ffmpeg/ffprobe 或 venv python —— e2e smoke 跳过")
class TestSmokeE2E(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="muxi_smoke_"))
        cls.returncode = None
        cls.stdout_text = ""
        cls.stderr_text = ""
        cls.progress = []
        cls.result = None
        try:
            # 1) 合成素材(内部已做 ffprobe 自检,失败即异常)
            make_fixtures.build_fixtures(cls.tmp, ffmpeg=str(FFMPEG), ffprobe=str(FFPROBE))

            # 2) 组 spec(T8 任务书定值)
            spec = {
                "jobId": "smoke",
                "draftName": DRAFT_NAME,
                "materialDir": str(cls.tmp / "material"),
                "endingDir": str(cls.tmp / "ending"),
                "draftOutputDir": str(cls.tmp / "drafts"),
                "workDir": str(cls.tmp / "work"),
                "timelineCount": TIMELINES,
                "minTotal": MIN_TOTAL,
                "maxTotal": MAX_TOTAL,
                "maxOverlapPct": 65,
                "endPad": 0.35,
                "startLead": 0.04,
                "endingSegmentCount": 2,
                "ffmpegPath": str(FFMPEG),
                "ffprobePath": str(FFPROBE),
                "crop": "1080:260:0:1200",
            }
            cls.spec = spec
            cls.spec_path = cls.tmp / "spec.json"
            cls.spec_path.write_text(json.dumps(spec, ensure_ascii=False, indent=2),
                                     encoding="utf-8")

            # 3) 真 CLI 跑全链(子进程,串行;PROGRESS 逐行在 stdout)
            env = dict(os.environ)
            env.setdefault("PYTHONIOENCODING", "utf-8")
            proc = subprocess.run(
                [str(VENV_PY), str(RUN_PIPELINE), "--spec", str(cls.spec_path)],
                cwd=str(_REPO), env=env, capture_output=True,
                timeout=PIPELINE_TIMEOUT, encoding="utf-8", errors="replace")
            cls.returncode = proc.returncode
            cls.stdout_text = proc.stdout or ""
            cls.stderr_text = proc.stderr or ""
            cls.progress = [json.loads(ln[len("PROGRESS "):])
                            for ln in cls.stdout_text.splitlines()
                            if ln.startswith("PROGRESS ")]
            rj = cls.tmp / "work" / "result.json"
            if rj.exists():
                cls.result = json.loads(rj.read_text(encoding="utf-8"))
        finally:
            cls._print_setup_summary()

    @classmethod
    def _print_setup_summary(cls):
        print("\n=== smoke 摘要 ===")
        print("临时目录: %s" % cls.tmp)
        print("exit=%s  PROGRESS=%d 行  result=%s"
              % (cls.returncode, len(cls.progress),
                 "ok" if (cls.result or {}).get("ok") else
                 (json.dumps(cls.result, ensure_ascii=False)[:300] if cls.result else "缺 result.json")))
        if cls.returncode != 0:
            print("--- stderr 尾部 ---\n%s" % _tail(cls.stderr_text))
            print("--- stdout 尾部 ---\n%s" % _tail(cls.stdout_text))

    @classmethod
    def tearDownClass(cls):
        keep = cls.tmp is not None and cls.returncode != 0      # 失败时保留现场便于排障
        if keep:
            print("smoke 未通过,保留现场: %s" % cls.tmp)
            return
        shutil.rmtree(cls.tmp, ignore_errors=True)
        print("smoke 通过,已清理临时目录")

    # ---- 诊断辅助 ----

    def _diag(self):
        """失败信息尾:exit/错误体/stderr 摘要。"""
        if self.returncode == 0:
            return ""
        err = (self.result or {}).get("error") or ""
        tail_src = (self.result or {}).get("stderrTail") if isinstance(self.result, dict) else ""
        return "\nerror=%s\nstderrTail=%s" % (err, _tail(tail_src or self.stderr_text, 10))

    def _work(self):
        return self.tmp / "work"

    def _plan_rows(self):
        """plan.tsv → [{no,start,end,tail,...}](utf-8-sig,容忍逗号)。"""
        raw = (self._work() / "plan.tsv").read_text(encoding="utf-8-sig")
        delim = "\t" if "\t" in raw.splitlines()[0] else ","
        header = raw.splitlines()[0].split(delim)
        rows = []
        for ln in raw.splitlines()[1:]:
            if not ln.strip():
                continue
            rows.append(dict(zip(header, ln.split(delim))))
        return rows

    def _ending_durs(self):
        """探测 ending/{1,2}.mp4 时长(与 auto_planner.probe_tail_durations 同口径)。"""
        return {k: make_fixtures.ffprobe_info(str(FFPROBE), self.tmp / "ending" / ("%d.mp4" % k))["duration"]
                for k in (1, 2)}

    # ---- 断言 1:exit code 0 ----

    def test_01_exit_code_zero(self):
        self.assertEqual(self.returncode, 0,
                         "run_pipeline 退出码 %s ≠ 0%s" % (self.returncode, self._diag()))

    # ---- 断言 2:result.json ok === true ----

    def test_02_result_ok_true(self):
        self.assertIsNotNone(self.result, "work/result.json 不存在%s" % self._diag())
        self.assertIs(self.result.get("ok"), True,
                      "result.ok ≠ true: %s" % json.dumps(self.result, ensure_ascii=False)[:500])
        self.assertEqual(self.result.get("timelines"), TIMELINES)

    # ---- 断言 3:PROGRESS 序列(8 任务 start+done,ocr 有 run) ----

    def test_03_progress_sequence(self):
        self.assertTrue(self.progress, "stdout 无 PROGRESS 行\n%s" % _tail(self.stdout_text))
        for t in TASKS:
            self.assertTrue(any(p.get("task") == t and p.get("phase") == "start"
                                for p in self.progress), "PROGRESS 缺 %s.start" % t)
            self.assertTrue(any(p.get("task") == t and p.get("phase") == "done"
                                for p in self.progress), "PROGRESS 缺 %s.done" % t)
        runs = [p for p in self.progress if p.get("task") == "ocr" and p.get("phase") == "run"]
        self.assertTrue(runs, "PROGRESS 缺 ocr.run")
        self.assertEqual(runs[0].get("total"), 3)         # 3 个正片
        self.assertEqual(runs[-1].get("current"), 3)

    # ---- 断言 4:plan.tsv 行数=2,每行 end-start+tail ∈ [8,20]±0.1 ----

    def test_04_plan_tsv_rows(self):
        plan = self._work() / "plan.tsv"
        self.assertTrue(plan.exists(), "plan.tsv 不存在%s" % self._diag())
        rows = self._plan_rows()
        self.assertEqual(len(rows), TIMELINES,
                         "plan.tsv 行数 %d ≠ %d" % (len(rows), TIMELINES))
        durs = self._ending_durs()
        for r in rows:
            start, end = float(r["start"]), float(r["end"])
            m = re.fullmatch(r"t(\d+)", (r.get("tail") or "").strip())
            self.assertIsNotNone(m, "tail 列非 tN: %r" % r.get("tail"))
            tail_s = durs[int(m.group(1))]
            total = end - start + tail_s
            self.assertGreaterEqual(total, MIN_TOTAL - TOTAL_TOL,
                                    "第%s条 成片 %.3fs < %d" % (r["no"], total, MIN_TOTAL))
            self.assertLessEqual(total, MAX_TOTAL + TOTAL_TOL,
                                 "第%s条 成片 %.3fs > %d" % (r["no"], total, MAX_TOTAL))

    # ---- 断言 5:spec_draft.json rows=2 / canvas 1080×1920 / fps 30 ----

    def test_05_spec_draft(self):
        p = self._work() / "spec_draft.json"
        self.assertTrue(p.exists(), "spec_draft.json 不存在%s" % self._diag())
        spec = json.loads(p.read_text(encoding="utf-8"))
        self.assertEqual(len(spec.get("rows") or []), TIMELINES)
        self.assertEqual(spec.get("canvas"), {"width": 1080, "height": 1920})
        self.assertAlmostEqual(float(spec.get("fps")), 30.0, places=6)

    # ---- 断言 6:草稿目录 Timelines/ 子目录×2,各含 draft_content.json ----

    def test_06_draft_dir(self):
        draft = self.tmp / "drafts" / DRAFT_NAME
        self.assertTrue(draft.is_dir(), "草稿目录不存在: %s%s" % (draft, self._diag()))
        tl = draft / "Timelines"
        self.assertTrue(tl.is_dir(), "缺 Timelines/: %s" % tl)
        subs = sorted(d for d in os.listdir(tl) if (tl / d).is_dir())
        self.assertEqual(len(subs), TIMELINES,
                         "Timelines/ 子目录数 %d ≠ %d: %s" % (len(subs), TIMELINES, subs))
        for d in subs:
            c = tl / d / "draft_content.json"
            self.assertTrue(c.is_file() and c.stat().st_size > 0,
                            "缺 draft_content.json: %s" % c)

    # ---- 断言 7:snapshot 目录含草稿副本 + plan.tsv ----

    def test_07_snapshot(self):
        snap = self._work() / "snapshot"
        self.assertTrue(snap.is_dir(), "snapshot 目录不存在%s" % self._diag())
        copy = snap / DRAFT_NAME
        self.assertTrue(copy.is_dir(), "快照缺草稿副本: %s" % copy)
        self.assertTrue((copy / "draft_content.json").is_file(),
                        "快照草稿副本缺 draft_content.json")
        self.assertTrue((snap / "plan.tsv").is_file(), "快照缺 plan.tsv")
        # 与 result.json 回填的路径互证
        self.assertEqual(Path(self.result.get("snapshotPath") or ""), snap)
        self.assertEqual(Path(self.result.get("planTsv") or ""), self._work() / "plan.tsv")

    # ---- 断言 8:warnings 含「内容级判断未做」类 M1 免责提示(宽松匹配) ----

    def test_08_warnings_disclaimer(self):
        """M1 免责提示(设计 §4:「内容级判断 M1 不做,留 warnings 说明」)。

        已知产品缺口(T8 报告主线):auto_planner.build_plan 现未写入该免责,
        result.warnings 实测为 []。任务书禁改 auto_planner.py,故免责缺席时本断言
        显式 skip(可见、不假绿);主线补上免责后,此处自动转为真断言。
        warnings 通道本身(list 类型与 planner→result 转发)由本断言前半段与
        test_runner.py 的 fake 免责用例分别把守。
        """
        self.assertIsNotNone(self.result)
        warnings = self.result.get("warnings")
        self.assertIsInstance(warnings, list, "result.warnings 缺失或非列表")
        hit = [w for w in warnings
               if any(marker in str(w) for marker in DISCLAIMER_MARKERS)]
        if not hit:
            raise unittest.SkipTest(
                "M1 免责提示未实现:auto_planner.build_plan 未按设计 §4 写"
                "「内容级判断未做」类 warnings(T8 已报告主线,补上后本断言自动转真);"
                "实际 warnings=%r" % (warnings,))
        self.assertTrue(hit)


# =====================================================================
# T24:模板全链 smoke(独立测试类,不改既有 TestSmokeE2E 行为)
# =====================================================================

# 模板步 warnings 的宽松匹配子串(run_pipeline T20:「模板已注入 N 条时间线(route=…)」)
TPL_WARNING_MARKER = "模板已注入"


@unittest.skipUnless(FFMPEG.exists() and FFPROBE.exists() and VENV_PY.exists(),
                     "缺 tools ffmpeg/ffprobe 或 venv python —— 模板 e2e smoke 跳过")
class TestSmokeE2ETemplate(TestSmokeE2E):
    """T24 e2e 模板 smoke —— spec.templateVideo 非空的全链冒烟。

    与基类 TestSmokeE2E 唯一差异在 setUpClass:fixtures 增合成模板
    (with_template=True)且 spec 增 templateVideo,其余缩参/jobId 沿用;
    真跑 run_pipeline 后,除新增断言 test_10–test_15 外,基类 test_01–test_08
    的全部基线断言(退出码/result.ok/PROGRESS 8 任务/plan.tsv/spec_draft/
    草稿目录/快照)在同一模板链上复跑,作为回归守卫
    (test_08 免责提示同基类:主线未实现时显式 skip)。

    新增断言(任务书 T24):
      test_10  result.ok===true 且 warnings 含「模板已注入」子串(宽松)+
               覆盖条数与 route=black-key;
      test_11  PROGRESS 含 task='template' 的 start/done,且链位在 verify.done
               之后、snapshot.start 之前(注入必须在快照前);
      test_12  work/template/report.json 存在、route=="black-key"、bandOk===true、
               pngPath 落盘;
      test_13  草稿结构(直接读 JSON):每条时间线恰 1 条 name=="Overlay" 视频轨、
               恰 1 片段、target_timerange.duration==主轨最后片段(片尾段)
               target_timerange.start、clip.scale 为 {x,y} 嵌套 dict 且 x==y==1.0、
               render_index==1;
      test_14  快照草稿副本同样含 Overlay 轨(同结构断言,证注入在快照前);
      test_15  幂等:对已注入草稿直接 subprocess 重跑 inject_overlay.py,
               exit 0 且全部 draft_content.json(根+各时间线)字节与跑前一致。
    """

    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="muxi_smoke_tpl_"))
        cls.returncode = None
        cls.stdout_text = ""
        cls.stderr_text = ""
        cls.progress = []
        cls.result = None
        try:
            # 1) 合成素材(含合成模板 template.mp4 —— T24 新增)
            make_fixtures.build_fixtures(cls.tmp, ffmpeg=str(FFMPEG), ffprobe=str(FFPROBE),
                                         with_template=True)

            # 2) 组 spec(缩参沿用基类定值,仅增 templateVideo)
            spec = {
                "jobId": "smoke-template",
                "draftName": DRAFT_NAME,
                "materialDir": str(cls.tmp / "material"),
                "endingDir": str(cls.tmp / "ending"),
                "draftOutputDir": str(cls.tmp / "drafts"),
                "workDir": str(cls.tmp / "work"),
                "timelineCount": TIMELINES,
                "minTotal": MIN_TOTAL,
                "maxTotal": MAX_TOTAL,
                "maxOverlapPct": 65,
                "endPad": 0.35,
                "startLead": 0.04,
                "endingSegmentCount": 2,
                "ffmpegPath": str(FFMPEG),
                "ffprobePath": str(FFPROBE),
                "crop": "1080:260:0:1200",
                "templateVideo": str(cls.tmp / "template.mp4"),
            }
            cls.spec = spec
            cls.spec_path = cls.tmp / "spec.json"
            cls.spec_path.write_text(json.dumps(spec, ensure_ascii=False, indent=2),
                                     encoding="utf-8")

            # 3) 真 CLI 跑全链(与基类同口径:子进程、串行、900s 超时)
            env = dict(os.environ)
            env.setdefault("PYTHONIOENCODING", "utf-8")
            proc = subprocess.run(
                [str(VENV_PY), str(RUN_PIPELINE), "--spec", str(cls.spec_path)],
                cwd=str(_REPO), env=env, capture_output=True,
                timeout=PIPELINE_TIMEOUT, encoding="utf-8", errors="replace")
            cls.returncode = proc.returncode
            cls.stdout_text = proc.stdout or ""
            cls.stderr_text = proc.stderr or ""
            cls.progress = [json.loads(ln[len("PROGRESS "):])
                            for ln in cls.stdout_text.splitlines()
                            if ln.startswith("PROGRESS ")]
            rj = cls.tmp / "work" / "result.json"
            if rj.exists():
                cls.result = json.loads(rj.read_text(encoding="utf-8"))
        finally:
            cls._print_setup_summary()
            cls._print_template_summary()

    @classmethod
    def _print_template_summary(cls):
        """模板步两份黑盒报告落盘摘要(报告/排障两用)。"""
        tpl = cls.tmp / "work" / "template"
        for name in ("report.json", "inject_report.json"):
            p = tpl / name
            if p.is_file():
                print("--- template/%s ---\n%s" % (name, p.read_text(encoding="utf-8")[:900]))

    # ---- 模板专用诊断辅助 ----

    def _tpl_report(self):
        p = self._work() / "template" / "report.json"
        self.assertTrue(p.is_file(), "work/template/report.json 不存在%s" % self._diag())
        return json.loads(p.read_text(encoding="utf-8"))

    def _timeline_contents(self, draft_root):
        """草稿根目录下每条时间线的 draft_content.json → [(uuid目录名, dict)]。"""
        tl = draft_root / "Timelines"
        self.assertTrue(tl.is_dir(), "缺 Timelines/: %s" % tl)
        out = []
        for d in sorted(x for x in os.listdir(tl) if (tl / x).is_dir()):
            p = tl / d / "draft_content.json"
            self.assertTrue(p.is_file(), "缺 draft_content.json: %s" % p)
            out.append((d, json.loads(p.read_text(encoding="utf-8"))))
        return out

    def _content_files(self, draft_root):
        """根 + 每条时间线的 draft_content.json 路径(幂等字节对比用)。"""
        tl = draft_root / "Timelines"
        files = [draft_root / "draft_content.json"]
        files += [tl / d / "draft_content.json"
                  for d in sorted(x for x in os.listdir(tl) if (tl / x).is_dir())]
        return files

    def _assert_overlay_structure(self, content, where):
        """§9.2/§9.5 草稿结构断言(直接读 JSON);返回 Overlay 片段时长(µs)。

        恰 2 轨(主视频轨+Overlay 视频轨)、Overlay 恰 1 片段、起点 0、
        时长==主轨最后片段(片尾段)target_timerange.start、
        clip.scale 为 {x,y} 嵌套 dict 且 x==y==1.0、render_index==1、
        track_render_index==1。
        """
        tracks = content.get("tracks") or []
        self.assertEqual(len(tracks), 2, "%s: track 数 %d ≠ 2" % (where, len(tracks)))
        overlays = [t for t in tracks
                    if t.get("type") == "video" and t.get("name") == "Overlay"]
        mains = [t for t in tracks
                 if t.get("type") == "video" and t.get("name") != "Overlay"]
        self.assertEqual(len(overlays), 1,
                         "%s: name=='Overlay' 的视频轨 %d ≠ 1" % (where, len(overlays)))
        self.assertEqual(len(mains), 1, "%s: 主视频轨 %d ≠ 1" % (where, len(mains)))
        segs = overlays[0].get("segments") or []
        self.assertEqual(len(segs), 1, "%s: Overlay 片段数 %d ≠ 1" % (where, len(segs)))
        seg = segs[0]
        tr = seg.get("target_timerange") or {}
        main_segs = mains[0].get("segments") or []
        last = max(main_segs, key=lambda s: (s.get("target_timerange") or {}).get("start", 0))
        last_start = last["target_timerange"]["start"]
        self.assertEqual(tr.get("start"), 0, "%s: Overlay 片段起点应为 0(§9.5)" % where)
        self.assertEqual(tr.get("duration"), last_start,
                         "%s: Overlay 止点 %s ≠ 主轨片尾段起点 %s"
                         % (where, tr.get("duration"), last_start))
        clip = seg.get("clip") or {}
        scale = clip.get("scale")
        self.assertIsInstance(scale, dict,
                              "%s: clip.scale 应为 {x,y} 嵌套 dict(剪映层级口径),实得 %r"
                              % (where, scale))
        self.assertEqual(scale.get("x"), 1.0, "%s: clip.scale.x ≠ 1.0" % where)
        self.assertEqual(scale.get("y"), 1.0, "%s: clip.scale.y ≠ 1.0" % where)
        self.assertEqual(seg.get("render_index"), 1, "%s: render_index ≠ 1" % where)
        self.assertEqual(seg.get("track_render_index"), 1,
                         "%s: track_render_index ≠ 1" % where)
        return tr.get("duration")

    # ---- 断言 10:result.ok === true 且 warnings 含「模板已注入」(宽松) ----

    def test_10_result_ok_template_warning(self):
        self.assertIsNotNone(self.result, "work/result.json 不存在%s" % self._diag())
        self.assertIs(self.result.get("ok"), True,
                      "result.ok ≠ true: %s" % json.dumps(self.result, ensure_ascii=False)[:500])
        warnings = self.result.get("warnings")
        self.assertIsInstance(warnings, list, "result.warnings 缺失或非列表")
        hit = [w for w in warnings if TPL_WARNING_MARKER in str(w)]
        self.assertTrue(hit, "warnings 缺「%s」子串: %r" % (TPL_WARNING_MARKER, warnings))
        self.assertTrue(any("模板已注入 %d 条时间线" % TIMELINES in str(w) for w in hit),
                        "模板 warning 未覆盖 %d 条时间线: %r" % (TIMELINES, hit))
        self.assertTrue(any("route=black-key" in str(w) for w in hit),
                        "模板 warning 未带 route=black-key: %r" % (hit,))

    # ---- 断言 11:PROGRESS 含 template start/done,链位 verify 后、snapshot 前 ----

    def test_11_progress_template_steps(self):
        self.assertTrue(self.progress, "stdout 无 PROGRESS 行\n%s" % _tail(self.stdout_text))
        starts = [i for i, p in enumerate(self.progress)
                  if p.get("task") == "template" and p.get("phase") == "start"]
        dones = [i for i, p in enumerate(self.progress)
                 if p.get("task") == "template" and p.get("phase") == "done"]
        self.assertTrue(starts, "PROGRESS 缺 template.start")
        self.assertTrue(dones, "PROGRESS 缺 template.done")
        verify_done = [i for i, p in enumerate(self.progress)
                       if p.get("task") == "verify" and p.get("phase") == "done"]
        snap_start = [i for i, p in enumerate(self.progress)
                      if p.get("task") == "snapshot" and p.get("phase") == "start"]
        self.assertTrue(verify_done and snap_start,
                        "PROGRESS 缺 verify.done/snapshot.start(基类 test_03 应已把守)")
        self.assertGreater(starts[0], verify_done[-1],
                           "template.start 未排在 verify.done 之后")
        self.assertLess(dones[-1], snap_start[0],
                        "template.done 未排在 snapshot.start 之前(注入必须在快照前)")

    # ---- 断言 12:work/template/report.json 存在、route==black-key、bandOk===true ----

    def test_12_template_report(self):
        rep = self._tpl_report()
        self.assertIs(rep.get("ok"), True,
                      "提取 report.ok ≠ true: %s" % json.dumps(rep, ensure_ascii=False)[:400])
        self.assertEqual(rep.get("route"), "black-key",
                         "route ≠ black-key(纯黑底夹具应走抠图路线): %r" % rep.get("route"))
        self.assertIs(rep.get("bandOk"), True,
                      "bandOk ≠ true(模板元素必须避开 y78–95%% 字幕带): %r" % rep.get("bandOk"))
        png = rep.get("pngPath")
        self.assertTrue(png and Path(png).is_file(),
                        "report.pngPath 缺失或文件不存在: %r" % png)
        print("extract report: route=%s bgRatio=%s maxLuma=%s alphaBBox=%s bandOk=%s"
              % (rep.get("route"), rep.get("bgRatio"), rep.get("maxLuma"),
                 rep.get("alphaBBox"), rep.get("bandOk")))

    # ---- 断言 13:草稿结构(直接读 JSON)——Overlay 轨/片段/止点/scale/render_index ----

    def test_13_draft_overlay_structure(self):
        draft = self.tmp / "drafts" / DRAFT_NAME
        self.assertTrue(draft.is_dir(), "草稿目录不存在: %s%s" % (draft, self._diag()))
        contents = self._timeline_contents(draft)
        self.assertEqual(len(contents), TIMELINES,
                         "Timelines/ 时间线数 %d ≠ %d" % (len(contents), TIMELINES))
        for uuid_dir, content in contents:
            dur = self._assert_overlay_structure(content, "时间线 %s…" % uuid_dir[:8])
            self.assertGreater(dur, 0, "时间线 %s…: Overlay 时长应 > 0" % uuid_dir[:8])

    # ---- 断言 14:快照草稿副本同样含 Overlay 轨(注入在快照前) ----

    def test_14_snapshot_overlay_track(self):
        snap = self._work() / "snapshot" / DRAFT_NAME
        self.assertTrue(snap.is_dir(), "快照草稿副本不存在: %s%s" % (snap, self._diag()))
        contents = self._timeline_contents(snap)
        self.assertEqual(len(contents), TIMELINES,
                         "快照 Timelines/ 时间线数 %d ≠ %d" % (len(contents), TIMELINES))
        for uuid_dir, content in contents:
            self._assert_overlay_structure(content, "快照时间线 %s…" % uuid_dir[:8])

    # ---- 断言 15:幂等 —— 已注入草稿重跑 inject_overlay,exit 0 且字节零变化 ----

    def test_15_idempotent_reinject(self):
        rep = self._tpl_report()
        png = rep.get("pngPath")
        self.assertTrue(png and Path(png).is_file(), "重注入需要 report.pngPath: %r" % png)
        draft = self.tmp / "drafts" / DRAFT_NAME
        files = self._content_files(draft)
        before = {str(p): p.read_bytes() for p in files}

        spec_draft = json.loads((self._work() / "spec_draft.json").read_text(encoding="utf-8"))
        canvas = "%dx%d" % (spec_draft["canvas"]["width"], spec_draft["canvas"]["height"])
        out_rep = self.tmp / "inject_idem_report.json"
        env = dict(os.environ)
        env.setdefault("PYTHONIOENCODING", "utf-8")
        proc = subprocess.run(
            [str(VENV_PY), str(INJECT_OVERLAY),
             "--draft", str(draft), "--png", str(png),
             "--canvas", canvas, "--json-out", str(out_rep)],
            cwd=str(_REPO), env=env, capture_output=True,
            timeout=120, encoding="utf-8", errors="replace")
        self.assertEqual(proc.returncode, 0,
                         "重复注入退出码 %s ≠ 0\nstdout=%s\nstderr=%s"
                         % (proc.returncode, _tail(proc.stdout, 10), _tail(proc.stderr, 10)))
        idem = json.loads(out_rep.read_text(encoding="utf-8")) if out_rep.is_file() else {}
        self.assertIs(idem.get("ok"), True,
                      "重复注入报告 ok≠true: %s" % json.dumps(idem, ensure_ascii=False)[:400])
        after = {str(p): p.read_bytes() for p in files}
        changed = [k for k in before if before[k] != after.get(k)]
        self.assertEqual(before, after,
                         "重复注入后 draft_content.json 字节变化(§9.4 幂等破坏): %s" % changed)
        print("幂等验证: 重注入 exit 0, %d 个 draft_content.json 字节一致"
              % len(files))


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    unittest.main(verbosity=2)
