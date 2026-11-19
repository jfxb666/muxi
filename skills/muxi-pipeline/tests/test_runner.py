# -*- coding: utf-8 -*-
"""run_pipeline 总控编排测试(fake runner 注入,不真跑 ffmpeg)。

覆盖任务书 T4 测试点 a–h:
  a) 步骤顺序与 argv 关键参数
  b) PROGRESS 序列(start/done、ocr run+current/total、终值 100)
  c) probe 失败 → 短路 + result.json(ok=false/failedStep/stderrTail)
  d) validate 第一轮败第二轮成 → 04 调两次,成功
  e) validate 三轮全败 → ok=false,error 含违规行
  f) 成功路径:result.json 字段齐全(min/maxSeconds 由 plan.tsv 实算)
  g) spec 缺 materialDir → ok=false 且零 runner 调用
  h) env 注入断言(OMP/KMP/PYTHONIOENCODING;draft/verify 带 JY_SKILL_ROOT)
  i) T20 模板步:spec.templateVideo 非空 → verify 后 snapshot 前插 template 步
     (template_extract.py 提取 → report.bandOk=false 硬拒 → inject_overlay.py 注入),
     无 templateVideo 时零 template 调用、行为与现状完全一致
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import run_pipeline as rp  # noqa: E402

def default_behavior(script, argv, n):
    """默认全成功;verify 返回一条警告,验证 warnings 收集。"""
    if script == "multitimeline_builder.py" and len(argv) > 2 and argv[2] == "verify":
        return 0, "⚠ verify 警告: 快照明文可整份重建\n结论: 全部通过", ""
    return 0, "", ""


PLAN_TSV_3ROWS = (
    "no\tstart\tend\ttail\ttitle\topen\tendq\n"
    "1\t0.00\t150.00\t0.40\t句A\t句A\tq\n"
    "2\t140.00\t300.00\t0.40\t句B\t句B\tq\n"
    "3\t290.00\t440.00\t0.40\t句C\t句C\tq\n"
)


def fake_plan_builder(work_dir, spec, corrections=None):
    """plan 步替身:写出 3 行 plan.tsv + 建稿 spec,返回 planner 警告。

    签名与真 auto_planner.build_plan 一致:重试轮会带 corrections 重建。
    """
    w = Path(work_dir)
    (w / "plan.tsv").write_text(PLAN_TSV_3ROWS, encoding="utf-8")
    (w / "spec_draft.json").write_text("{}", encoding="utf-8")
    return ["planner 警告: 内容级判断未做"]


class FakeRunner:
    """可编程命令执行器替身:记录 (argv, env),按脚本名分发行为。"""

    def __init__(self, behavior=None, draft_name="测试草稿"):
        self.calls = []  # [(argv, env)]
        self.on_event_calls = []  # [(script, payload)] —— on_event 透传的 PROGRESS
        self._behavior = behavior or default_behavior
        self.draft_name = draft_name

    def __call__(self, argv, env=None, on_event=None):
        self.calls.append((list(argv), dict(env or {})))
        script = os.path.basename(argv[1]) if len(argv) > 1 else ""
        sub = argv[2] if (script == "multitimeline_builder.py" and len(argv) > 2) else ""
        code, out, err = self._behavior(script, argv, len(self.calls))
        if script == "multitimeline_builder.py" and sub == "build" and code == 0:
            # 模拟真 builder:在 --drafts-root 下建出草稿目录
            i = argv.index("--drafts-root")
            draft_dir = Path(argv[i + 1]) / self.draft_name
            draft_dir.mkdir(parents=True, exist_ok=True)
            (draft_dir / "draft_content.json").write_text("{}", encoding="utf-8")
        if on_event is not None:
            for line in (out or "").splitlines():
                if line.startswith("PROGRESS "):
                    try:
                        payload = json.loads(line[len("PROGRESS "):])
                    except ValueError:
                        continue
                    if isinstance(payload, dict):
                        self.on_event_calls.append((script, payload))
                        on_event(payload)
        return code, out, err

    def calls_of(self, script):
        return [c for c in self.calls if os.path.basename(c[0][1]) == script]

    def argvs_of(self, script):
        return [c[0] for c in self.calls_of(script)]


def make_spec(root, **over):
    material = root / "material"
    material.mkdir(exist_ok=True)
    for n in ("2.mp4", "3.mp4", "10.mp4"):
        (material / n).write_bytes(b"x")
    ending = root / "ending"
    ending.mkdir(exist_ok=True)
    drafts = root / "drafts"
    drafts.mkdir(exist_ok=True)
    spec = {
        "jobId": "j1",
        "draftName": "测试草稿",
        "materialDir": str(material),
        "endingDir": str(ending),
        "draftOutputDir": str(drafts),
        "workDir": str(root / "work"),
        "timelineCount": 3,
        "minTotal": 120,
        "maxTotal": 300,
        "maxOverlapPct": 65,
        "endPad": 0.35,
        "startLead": 0.04,
        "endingSegmentCount": 6,
        "ffmpegPath": str(root / "ffmpeg.exe"),
        "ffprobePath": str(root / "ffprobe.exe"),
    }
    spec.update(over)
    return spec


class RunStepsTestBase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.events = []
        # PRD I0-B:run_steps 内部自己包契约层,所以这里同时留一份裸事件做逐步断言
        self.raw_events = []

    def tearDown(self):
        self._tmp.cleanup()

    def emit(self, payload):
        self.raw_events.append(dict(payload))
        self.events.append(dict(payload))

    def run_ok(self, spec, runner=None, behavior=None, plan_builder=None,
               ocr_shards=1):
        runner = runner or FakeRunner(behavior=behavior)
        emit = rp.make_emit(self.emit, task_id=str(spec.get("jobId") or ""))
        self.events.clear()
        self.raw_events.clear()
        result = rp.run_steps(spec, runner, emit,
                              plan_builder=plan_builder or fake_plan_builder,
                              ocr_shards=ocr_shards)
        return runner, result

    def task_phases(self):
        return [(e["task"], e["phase"]) for e in self.raw_events]


class TestStepOrderAndArgv(RunStepsTestBase):
    def test_a_step_order_and_argv(self):
        spec = make_spec(self.root)
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        seq = [os.path.basename(c[0][1]) for c in runner.calls]
        self.assertEqual(
            seq,
            ["01_timeline.py", "02_ocr_dir.py", "03_merge_ocr.py",
             "llm_hooks.py", "combo_planner.py",
             "04_validate_plan.py", "multitimeline_builder.py", "multitimeline_builder.py"],
        )
        probe = runner.argvs_of("01_timeline.py")[0]
        self.assertEqual(probe[probe.index("--dir") + 1], spec["materialDir"])
        self.assertEqual(probe[probe.index("--work") + 1], spec["workDir"])
        self.assertEqual(probe[probe.index("--ffprobe") + 1], spec["ffprobePath"])
        self.assertEqual(os.path.basename(sys.executable), os.path.basename(probe[0]))

        ocr = runner.argvs_of("02_ocr_dir.py")[0]
        self.assertEqual(ocr[ocr.index("--dir") + 1], spec["materialDir"])
        self.assertEqual(ocr[ocr.index("--work") + 1], spec["workDir"])
        # crop 缺省为空=自动派生(02 按 probe 分辨率等比定位字幕带),不传显式值
        self.assertNotIn("--crop", ocr)
        self.assertEqual(ocr[ocr.index("--ffprobe") + 1], spec["ffprobePath"])
        self.assertEqual(ocr[ocr.index("--fps") + 1], "2")
        # 02 的 FFMPEG_CANDIDATES 写死别机器路径,必须显式传,不许它自己找
        self.assertEqual(ocr[ocr.index("--ffmpeg") + 1], spec["ffmpegPath"])

        merge = runner.argvs_of("03_merge_ocr.py")[0]
        self.assertEqual(merge[merge.index("--work") + 1], spec["workDir"])

        v4 = runner.argvs_of("04_validate_plan.py")[0]
        self.assertEqual(v4[v4.index("--plan") + 1], os.path.join(spec["workDir"], "plan.tsv"))
        self.assertEqual(v4[v4.index("--offsets") + 1], os.path.join(spec["workDir"], "offsets.json"))
        self.assertEqual(v4[v4.index("--subs") + 1], os.path.join(spec["workDir"], "subs_abs.tsv"))
        self.assertIn("--audio", v4)
        self.assertEqual(v4[v4.index("--src") + 1], spec["materialDir"])
        self.assertEqual(v4[v4.index("--ffmpeg") + 1], spec["ffmpegPath"])
        self.assertEqual(v4[v4.index("--end-pad") + 1], "0.35")
        self.assertEqual(v4[v4.index("--start-lead") + 1], "0.04")
        self.assertEqual(v4[v4.index("--min-total") + 1], "120")
        self.assertEqual(v4[v4.index("--max-total") + 1], "300")
        self.assertEqual(v4[v4.index("--max-overlap") + 1], "65")
        self.assertEqual(v4[v4.index("--mode") + 1], "quality")

        build, verify = runner.argvs_of("multitimeline_builder.py")
        self.assertEqual(build[2], "build")
        self.assertEqual(verify[2], "verify")
        self.assertEqual(build[build.index("--spec") + 1], os.path.join(spec["workDir"], "spec_draft.json"))
        self.assertEqual(build[build.index("--drafts-root") + 1], spec["draftOutputDir"])
        self.assertEqual(verify[verify.index("--spec") + 1], os.path.join(spec["workDir"], "spec_draft.json"))
        self.assertEqual(verify[verify.index("--drafts-root") + 1], spec["draftOutputDir"])

    def test_ffprobe_sibling_fallback(self):
        spec = make_spec(self.root)
        del spec["ffprobePath"]
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        probe = runner.argvs_of("01_timeline.py")[0]
        want = os.path.join(os.path.dirname(spec["ffmpegPath"]), "ffprobe.exe")
        self.assertEqual(probe[probe.index("--ffprobe") + 1], want)


class TestProgress(RunStepsTestBase):
    def test_b_progress_sequence(self):
        spec = make_spec(self.root)
        self.run_ok(spec)
        phases = self.task_phases()
        order = ["probe", "ocr", "merge", "plan", "validate", "draft", "verify", "snapshot"]
        seen_start = [t for t, p in phases if p == "start"]
        self.assertEqual(seen_start, order)
        for task in order:
            starts = [i for i, (t, p) in enumerate(phases) if t == task and p == "start"]
            dones = [i for i, (t, p) in enumerate(phases) if t == task and p == "done"]
            self.assertEqual(len(starts), 1, task)
            self.assertEqual(len(dones), 1, task)
            self.assertLess(starts[0], dones[0], task)
        # 逐集事件由 02_ocr_dir.py 自己发(假 runner 不发),产线只在收尾补一条汇总
        ocr_runs = [e for e in self.events if e["task"] == "ocr" and e["phase"] == "run"]
        self.assertEqual(len(ocr_runs), 1)
        self.assertEqual((ocr_runs[0]["current"], ocr_runs[0]["total"]), (3, 3))
        percents = [e["percent"] for e in self.events]
        self.assertEqual(percents, sorted(percents))
        last = self.events[-1]
        # renderMp4 缺省关 → render 步直接跳过,收尾仍是 snapshot done 100
        self.assertEqual((last["task"], last["phase"]), ("snapshot", "done"))
        self.assertEqual(last["percent"], rp.TOTAL_WEIGHT - rp.WEIGHTS["render"])
        self.assertNotIn("render", [t for t, _ in self.task_phases()])
        for e in self.events:
            # stagePercent 是本阶段自己的 0–100(界面「本阶段 x%」),percent 是整条线
            self.assertEqual(set(e.keys()),
                             {"task", "phase", "percent", "stagePercent", "current", "total", "file", "stage", "unit", "taskId"})


class TestProbeFailure(RunStepsTestBase):
    def test_c_probe_failure_short_circuits(self):
        spec = make_spec(self.root)
        runner = FakeRunner(behavior=lambda s, a, n: (1, "", "ffprobe 坏了\n第二行 stderr"))
        result = rp.run_steps(spec, runner, self.emit, plan_builder=fake_plan_builder)
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "probe")
        self.assertIn("第二行 stderr", result["stderrTail"])
        self.assertIn("ffprobe 坏了", result["stderrTail"])
        self.assertEqual(len(runner.calls), 1)  # 短路:后续零调用
        phases = self.task_phases()
        self.assertEqual([p for t, p in phases if t == "probe"], ["start", "error"])
        self.assertEqual([t for t, _ in phases], ["probe", "probe"])
        on_disk = json.loads((Path(spec["workDir"]) / "result.json").read_text(encoding="utf-8"))
        self.assertFalse(on_disk["ok"])
        self.assertEqual(on_disk["failedStep"], "probe")


class TestValidateRetry(RunStepsTestBase):
    def test_d_validate_replan_then_second_round_pass(self):
        """第 1 轮违规 → adjust_after_report 出修正指令 → plan 真重建 → 第 2 轮过。

        04 的判据读磁盘上的 plan.tsv:内容没变(重排没发生)就继续打回,
        杜绝"同输入重验"的假重试。
        """
        spec = make_spec(self.root)
        builder_calls = []

        def counting_builder(work_dir, spec_, corrections=None):
            w = Path(work_dir)
            builder_calls.append(corrections)
            rows = PLAN_TSV_3ROWS if corrections is None else PLAN_TSV_3ROWS + (
                "# replanned\n" if corrections else "")
            (w / "plan.tsv").write_text(rows, encoding="utf-8")
            (w / "spec_draft.json").write_text("{}", encoding="utf-8")
            return []

        def behavior(script, argv, n):
            if script == "04_validate_plan.py":
                plan_text = Path(argv[argv.index("--plan") + 1]).read_text(encoding="utf-8")
                if "replanned" not in plan_text:
                    return 1, "❌ 违规 1 项:\n  - 第4条 与上条重叠 66.0% > 65%（起点需后移 ≥1.1s 至 120.00）", ""
                return 0, "✅ 通过:3 条", ""
            return 0, "", ""

        runner, result = self.run_ok(spec, behavior=behavior, plan_builder=counting_builder)
        self.assertTrue(result["ok"], result)
        # 初排一次 + 违规后带修正指令重排一次,且指令非空
        self.assertEqual(len(builder_calls), 2)
        self.assertIsNone(builder_calls[0])
        self.assertTrue(builder_calls[1], "重排必须拿到非空修正指令")
        v4 = runner.argvs_of("04_validate_plan.py")
        self.assertEqual(len(v4), 2)
        for argv in v4:
            self.assertEqual(argv[argv.index("--end-pad") + 1], "0.35")
        validate_runs = [e for e in self.events if e["task"] == "validate" and e["phase"] == "run"]
        self.assertEqual(len(validate_runs), 2)

    def test_e_validate_thirteen_rounds_all_fail(self):
        spec = make_spec(self.root)

        def behavior(script, argv, n):
            if script == "04_validate_plan.py":
                return 1, "❌ 违规 2 项:\n  - 相邻重叠 75% 超上限\n  - 单条 310s 超上限", ""
            return 0, "", ""

        runner, result = self.run_ok(spec, behavior=behavior)
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "validate")
        self.assertIn("❌", result["error"])
        self.assertIn("相邻重叠 75% 超上限", result["error"])
        self.assertEqual(len(runner.argvs_of("04_validate_plan.py")), 13)


class TestSuccessResult(RunStepsTestBase):
    def test_f_success_result_fields_and_snapshot(self):
        spec = make_spec(self.root)
        work = Path(spec["workDir"])
        work.mkdir()
        (work / "offsets.json").write_text("旧产物", encoding="utf-8")  # 幂等:应被清掉
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["draftPath"], os.path.join(spec["draftOutputDir"], "测试草稿"))
        self.assertEqual(result["snapshotPath"], os.path.join(spec["workDir"], "snapshot"))
        self.assertEqual(result["planTsv"], os.path.join(spec["workDir"], "plan.tsv"))
        self.assertEqual(result["timelines"], 3)
        self.assertEqual(result["minSeconds"], 150.0)  # 由 plan.tsv 实算
        self.assertEqual(result["maxSeconds"], 160.0)
        self.assertEqual(result["maxOverlapPct"], 65)
        self.assertIn("planner 警告: 内容级判断未做", result["warnings"])
        self.assertTrue(any("verify 警告" in w for w in result["warnings"]))
        self.assertFalse((work / "offsets.json").exists())  # 旧产物已清
        snap = work / "snapshot"
        self.assertTrue((snap / "plan.tsv").exists())
        self.assertTrue((snap / "测试草稿" / "draft_content.json").exists())
        on_disk = json.loads((work / "result.json").read_text(encoding="utf-8"))
        self.assertTrue(on_disk["ok"])
        self.assertEqual(on_disk["timelines"], 3)
        self.assertTrue((work / "spec.json").exists())  # spec 留档在工作目录

    def test_project_config_lands_in_work_project_json(self):
        # U1:参数中心随 spec.json 下发 projectConfig,产线启动清空 workDir 后回写 project.json
        spec = make_spec(self.root)
        spec["projectConfig"] = {"llmModel": "glm-5.3-flash", "minTotal": 150, "maxTotal": 180}
        work = Path(spec["workDir"])
        work.mkdir()
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        proj = json.loads((work / "project.json").read_text(encoding="utf-8"))
        self.assertEqual(proj["llmModel"], "glm-5.3-flash")
        # ai/combo 子进程的 --config 必须指向这份快照
        for argv in runner.argvs_of("llm_hooks.py"):
            self.assertIn(str(work / "project.json"), argv)
        for argv in runner.argvs_of("combo_planner.py"):
            self.assertIn(str(work / "project.json"), argv)

    def test_project_config_absent_writes_no_project_json(self):
        spec = make_spec(self.root)
        work = Path(spec["workDir"])
        work.mkdir()
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        self.assertFalse((work / "project.json").exists())

    def test_project_config_non_dict_ignored(self):
        spec = make_spec(self.root)
        spec["projectConfig"] = "not-a-dict"
        work = Path(spec["workDir"])
        work.mkdir()
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        self.assertFalse((work / "project.json").exists())

    def test_verify_warnings_collected(self):
        spec = make_spec(self.root)

        def behavior(script, argv, n):
            if script == "multitimeline_builder.py" and argv[2] == "verify":
                return 0, "⚠ 警告: 剪映版本 8.9 兼容性待实测\n结论: 全部通过", ""
            return 0, "", ""

        _, result = self.run_ok(spec, behavior=behavior)
        self.assertTrue(result["ok"], result)
        self.assertTrue(any("剪映版本" in w for w in result["warnings"]))


class TestSpecValidation(RunStepsTestBase):
    def test_g_missing_material_dir(self):
        spec = make_spec(self.root)
        del spec["materialDir"]
        runner = FakeRunner()
        result = rp.run_steps(spec, runner, self.emit, plan_builder=fake_plan_builder)
        self.assertFalse(result["ok"])
        self.assertIn("materialDir", result["error"])
        self.assertEqual(len(runner.calls), 0)  # 不调任何 runner
        on_disk = json.loads((Path(spec["workDir"]) / "result.json").read_text(encoding="utf-8"))
        self.assertFalse(on_disk["ok"])
        self.assertIn("materialDir", on_disk["error"])


class TestEnvInjection(RunStepsTestBase):
    def test_h_env_vars(self):
        spec = make_spec(self.root)
        os.environ["MUXI_TEST_MARKER"] = "1"
        # 环境隔离:宿主机可能全局带 JY_SKILL_ROOT(别的工具链),会污染「非 JY 步不注入」断言
        saved_jy = os.environ.pop("JY_SKILL_ROOT", None)
        try:
            runner, result = self.run_ok(spec)
        finally:
            del os.environ["MUXI_TEST_MARKER"]
            if saved_jy is not None:
                os.environ["JY_SKILL_ROOT"] = saved_jy
        self.assertTrue(result["ok"], result)
        for argv, env in runner.calls:
            self.assertEqual(env.get("OMP_NUM_THREADS"), "1", argv)
            self.assertEqual(env.get("KMP_DUPLICATE_LIB_OK"), "TRUE", argv)
            self.assertEqual(env.get("PYTHONIOENCODING"), "utf-8", argv)
            self.assertEqual(env.get("MUXI_TEST_MARKER"), "1", argv)  # 基于系统环境拷贝
        for script in ("multitimeline_builder.py",):
            for argv, env in runner.calls_of(script):
                jy = env.get("JY_SKILL_ROOT", "")
                self.assertEqual(os.path.basename(jy), "jianying-editor", argv)
                self.assertEqual(os.path.basename(os.path.dirname(jy)), "skills", argv)
        for argv, env in runner.calls_of("01_timeline.py"):
            self.assertNotIn("JY_SKILL_ROOT", env)


class TestTemplateStep(RunStepsTestBase):
    """T20:spec.templateVideo 非空 → verify 后 snapshot 前插 template 步(提取→硬校验→注入)。

    模板两个子脚本由 behavior 替身模拟:按 argv 里的 --report/--json-out 落盘报告 JSON
    (真 template_extract.py / inject_overlay.py 的产物契约),快照仍由 FakeRunner 建草稿。
    """

    def canvas_plan_builder(self, work_dir, spec, corrections=None):
        """带画布的 plan 步替身:spec_draft.json 写出 canvas(真 builder 落盘同款结构)。"""
        w = Path(work_dir)
        (w / "plan.tsv").write_text(PLAN_TSV_3ROWS, encoding="utf-8")
        (w / "spec_draft.json").write_text(
            json.dumps({"jobId": spec.get("jobId"),
                        "canvas": {"width": 1080, "height": 1920}}, ensure_ascii=False),
            encoding="utf-8")
        return ["planner 警告: 内容级判断未做"]

    def make_template_spec(self, **over):
        tpl = self.root / "template_src.mp4"
        tpl.write_bytes(b"x")
        return make_spec(self.root, templateVideo=str(tpl), **over)

    def behavior_factory(self, *, extract_code=0, extract_report=None, inject_code=0,
                         inject_report=None, band_ok=True, route="black-key"):
        """template_extract.py / inject_overlay.py 的子进程替身,报告落盘可编程。"""
        def behavior(script, argv, n):
            if script == "template_extract.py":
                rep_path = Path(argv[argv.index("--report") + 1])
                if extract_code != 0:
                    return extract_code, "", "extract 假失败\nffprobe: bad frame"
                rep = extract_report
                if rep is None:
                    rep = {"ok": True,
                           "pngPath": str(rep_path.parent / "overlay_1080x1920.png"),
                           "route": route, "bandOk": band_ok,
                           "alphaBBox": [8, 100, 1000, 1400], "warnings": []}
                rep_path.parent.mkdir(parents=True, exist_ok=True)
                rep_path.write_text(json.dumps(rep, ensure_ascii=False), encoding="utf-8")
                return 0, json.dumps(rep, ensure_ascii=False), ""
            if script == "inject_overlay.py":
                rep_path = Path(argv[argv.index("--json-out") + 1])
                rep = inject_report
                if rep is None:
                    if inject_code == 2:
                        rep = {"ok": False, "encrypted": True,
                               "error": "密文草稿,无法注入(剪映已打开保存过);只能注入明文(主时间线)"}
                    elif inject_code != 0:
                        rep = {"ok": False, "error": "断言失败: track_count==2[主时间线]",
                               "restored": True}
                    else:
                        rep = {"ok": True,
                               "timelines": [{"name": "时间线%d" % k, "overlayDurUs": 1500000,
                                              "tracks": 2} for k in range(3)],
                               "assertions": "all-pass", "warnings": []}
                rep_path.parent.mkdir(parents=True, exist_ok=True)
                rep_path.write_text(json.dumps(rep, ensure_ascii=False), encoding="utf-8")
                return inject_code, "", ""
            return default_behavior(script, argv, n)
        return behavior

    def test_weights_sum_100_and_monotonic_with_template(self):
        """权重表:verify 匀出后总和仍 100,_BASE 沿步骤顺序单调不减(render 在 snapshot 后)。"""
        # PRD v4.3 §9.2:理解段 10+80+10、出片段 21+28+26+2+4+2+17 = 200(legacy 是旧路径,不占新权重)
        self.assertEqual(sum(rp.WEIGHTS.values()), rp.TOTAL_WEIGHT + rp.WEIGHTS["legacy"])
        self.assertEqual(rp.TOTAL_WEIGHT, 200)
        self.assertEqual(rp.WEIGHTS["probe"] + rp.WEIGHTS["ocr"] + rp.WEIGHTS["merge"], 100)
        ordered = ["probe", "ocr", "merge", "plan", "validate", "draft",
                   "verify", "template", "snapshot", "render", "legacy"]
        self.assertEqual(sorted(rp.WEIGHTS), sorted(ordered))
        bases = [rp._BASE[t] for t in ordered]
        self.assertEqual(bases, sorted(bases))

    def test_a1_template_step_inserted_between_verify_and_snapshot(self):
        spec = self.make_template_spec()
        runner, result = self.run_ok(spec, behavior=self.behavior_factory(),
                                     plan_builder=self.canvas_plan_builder)
        self.assertTrue(result["ok"], result)
        seq = [os.path.basename(c[0][1]) for c in runner.calls]
        self.assertEqual(
            seq,
            ["01_timeline.py", "02_ocr_dir.py", "03_merge_ocr.py",
             "llm_hooks.py", "combo_planner.py", "04_validate_plan.py",
             "multitimeline_builder.py", "multitimeline_builder.py",
             "template_extract.py", "inject_overlay.py"],
        )
        work = spec["workDir"]
        extract = runner.argvs_of("template_extract.py")[0]
        self.assertEqual(extract[extract.index("--template") + 1], spec["templateVideo"])
        # --canvas 从 spec_draft.json 的 canvas 取(plan 步写出)
        self.assertEqual(extract[extract.index("--canvas") + 1], "1080x1920")
        self.assertEqual(extract[extract.index("--out") + 1], os.path.join(work, "template"))
        self.assertEqual(extract[extract.index("--ffmpeg") + 1], spec["ffmpegPath"])
        self.assertEqual(extract[extract.index("--ffprobe") + 1], spec["ffprobePath"])
        self.assertEqual(extract[extract.index("--report") + 1],
                         os.path.join(work, "template", "report.json"))
        self.assertEqual(os.path.basename(sys.executable), os.path.basename(extract[0]))

        inject = runner.argvs_of("inject_overlay.py")[0]
        self.assertEqual(inject[inject.index("--draft") + 1],
                         os.path.join(spec["draftOutputDir"], "测试草稿"))
        # --png 来自提取报告的 pngPath
        self.assertEqual(inject[inject.index("--png") + 1],
                         os.path.join(work, "template", "overlay_1080x1920.png"))
        self.assertEqual(inject[inject.index("--canvas") + 1], "1080x1920")
        self.assertEqual(inject[inject.index("--json-out") + 1],
                         os.path.join(work, "template", "inject_report.json"))

    def test_success_progress_and_warning(self):
        """⑤ 成功路径:PROGRESS start→run→run→done,percent 单调,终值 100;warnings 带「模板已注入」。"""
        spec = self.make_template_spec()
        runner, result = self.run_ok(spec, behavior=self.behavior_factory(),
                                     plan_builder=self.canvas_plan_builder)
        self.assertTrue(result["ok"], result)
        self.assertTrue(any(w.startswith("模板已注入 3 条时间线(route=black-key)")
                            for w in result["warnings"]),
                        result["warnings"])
        phases = self.task_phases()
        # 该用例未开 legacySplit / renderMp4 → 无 legacy、render 起止事件
        order = ["probe", "ocr", "merge", "plan", "validate", "draft",
                 "verify", "template", "snapshot"]
        self.assertEqual([t for t, p in phases if p == "start"], order)
        tpl = [(e["phase"], e["percent"]) for e in self.events if e["task"] == "template"]
        # 全局进度:template 段落在 snapshot 之前(verify 走完后)
        tpl_base = rp._BASE["template"]
        self.assertEqual(len(tpl), 4)
        self.assertEqual(tpl[0], ("start", tpl_base))
        self.assertEqual(tpl[-1][0], "done")
        self.assertEqual([p for _, p in tpl], sorted(p for _, p in tpl))
        percents = [e["percent"] for e in self.events]
        self.assertEqual(percents, sorted(percents))
        # 没开 render:line 停在 render 段起点
        self.assertEqual(self.events[-1]["percent"], rp.TOTAL_WEIGHT - rp.WEIGHTS["render"])

    def test_band_conflict_rejected_before_inject(self):
        """② report.bandOk=false → 短路失败,error 含「字幕区」,不注入、不快照。"""
        spec = self.make_template_spec()
        runner, result = self.run_ok(
            spec,
            behavior=self.behavior_factory(
                extract_report={"ok": True, "pngPath": "X", "route": "black-key",
                                "bandOk": False, "alphaBBox": [0, 1600, 1080, 1900],
                                "warnings": []}),
            plan_builder=self.canvas_plan_builder)
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "template")
        self.assertIn("字幕区", result["error"])
        self.assertIn("已拒绝注入", result["error"])
        self.assertEqual(runner.calls_of("inject_overlay.py"), [])  # 短路:后续零调用
        tpl_tasks = [t for t, _ in self.task_phases()]
        self.assertNotIn("snapshot", tpl_tasks)
        on_disk = json.loads((Path(spec["workDir"]) / "result.json").read_text(encoding="utf-8"))
        self.assertEqual(on_disk["failedStep"], "template")

    def test_extract_failure_includes_stderr_tail(self):
        """③ extract exit 1 → failedStep=template,stderr 尾如实带出,不注入。"""
        spec = self.make_template_spec()
        runner, result = self.run_ok(spec, behavior=self.behavior_factory(extract_code=1),
                                     plan_builder=self.canvas_plan_builder)
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "template")
        self.assertIn("模板提取失败", result["error"])
        self.assertIn("exit 1", result["error"])
        self.assertIn("ffprobe: bad frame", result["stderrTail"])
        self.assertEqual(runner.calls_of("inject_overlay.py"), [])

    def test_inject_encrypted_exit2(self):
        """④ inject exit 2(草稿密文)→ error 含「密文」。"""
        spec = self.make_template_spec()
        runner, result = self.run_ok(spec, behavior=self.behavior_factory(inject_code=2),
                                     plan_builder=self.canvas_plan_builder)
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "template")
        self.assertIn("密文", result["error"])

    def test_inject_assertion_failure_includes_report(self):
        """inject exit 1(断言败)→ error 带注入报告的 error 文本。"""
        spec = self.make_template_spec()
        runner, result = self.run_ok(
            spec,
            behavior=self.behavior_factory(
                inject_code=1,
                inject_report={"ok": False, "error": "断言失败: track_count==2[主时间线]",
                               "restored": True}),
            plan_builder=self.canvas_plan_builder)
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "template")
        self.assertIn("模板注入失败", result["error"])
        self.assertIn("track_count==2", result["error"])

    def test_missing_canvas_fails_template_step(self):
        """spec_draft.json 缺 canvas(plan 步没写出)→ template 步失败,零子调用。"""
        spec = self.make_template_spec()
        runner, result = self.run_ok(spec, behavior=self.behavior_factory())
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "template")
        self.assertIn("canvas", result["error"])
        self.assertEqual(runner.calls_of("template_extract.py"), [])
        self.assertEqual(runner.calls_of("inject_overlay.py"), [])

    def test_no_template_video_zero_template_calls(self):
        """⑥ 无 templateVideo → 零 template 调用、PROGRESS 无 template 任务(现状不变)。"""
        spec = make_spec(self.root)  # 不带 templateVideo
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        self.assertEqual(runner.calls_of("template_extract.py"), [])
        self.assertEqual(runner.calls_of("inject_overlay.py"), [])
        self.assertNotIn("template", [t for t, _ in self.task_phases()])
        self.assertEqual([t for t, p in self.task_phases() if p == "start"],
                         ["probe", "ocr", "merge", "plan", "validate", "draft", "verify", "snapshot"])


# ---------------------------------------------------------------- MP4 直出(render 步)

class TestRenderStep(RunStepsTestBase):
    """本轮新功能:renderMp4=true → snapshot 后插 render 步,render_mp4.py 出 MP4;
    缺省关 / ffmpeg 缺失 / 渲染失败均不阻断草稿交付(result.ok 恒真,warnings 如实)。"""

    @staticmethod
    def render_behavior(*, code=0, files=("测试草稿-1", "测试草稿-2", "测试草稿-3"),
                        progress=True):
        """render_mp4.py 替身:按 --report 落盘报告,stdout 吐 PROGRESS 行。"""
        def behavior(script, argv, n):
            if script == "render_mp4.py":
                rep_path = Path(argv[argv.index("--report") + 1])
                mp4 = []
                if code == 0:
                    out_dir = Path(argv[argv.index("--out") + 1])
                    draft = argv[argv.index("--draft-name") + 1]
                    for name in files:
                        target = out_dir / ("%s.mp4" % name if name.startswith(draft)
                                            else "%s-%s.mp4" % (draft, name))
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target.write_bytes(b"mp4")
                        mp4.append(str(target))
                    lines = ""
                    if progress:
                        for i in range(1, len(mp4) + 1):
                            lines += 'PROGRESS {"current": %d, "total": %d}\n' % (i, len(mp4))
                    rep = {"ok": True, "error": "", "mp4Files": mp4,
                           "note": "M1 不烧字幕:MP4 为无字幕干净画面"}
                else:
                    lines = ""
                    rep = {"ok": False, "error": "第 2 条渲染失败: 分段 1 转码失败 (exit 1): boom",
                           "mp4Files": []}
                rep_path.parent.mkdir(parents=True, exist_ok=True)
                rep_path.write_text(json.dumps(rep, ensure_ascii=False), encoding="utf-8")
                return code, lines, "" if code == 0 else "ffmpeg boom"
            return default_behavior(script, argv, n)
        return behavior

    def test_render_disabled_by_default(self):
        """缺省 renderMp4=false → 零 render 调用、无 render 事件、result.mp4Files 为空。"""
        spec = make_spec(self.root)
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        self.assertEqual(runner.calls_of("render_mp4.py"), [])
        self.assertNotIn("render", [t for t, _ in self.task_phases()])
        self.assertEqual(result["mp4Files"], [])

    def test_render_inserted_after_snapshot_with_argv(self):
        """renderMp4=true → render_mp4.py 在 snapshot 后调用,argv 齐全;result 带 mp4Files。"""
        spec = make_spec(self.root, renderMp4=True, mp4OutDir=str(self.root / "mp4out"))
        runner, result = self.run_ok(spec, behavior=self.render_behavior())
        self.assertTrue(result["ok"], result)
        seq = [os.path.basename(c[0][1]) for c in runner.calls]
        self.assertIn("render_mp4.py", seq)
        self.assertGreater(seq.index("render_mp4.py"), seq.index("multitimeline_builder.py"))
        argv = runner.argvs_of("render_mp4.py")[0]
        self.assertEqual(argv[argv.index("--plan") + 1],
                         os.path.join(spec["workDir"], "plan.tsv"))
        self.assertEqual(argv[argv.index("--offsets") + 1],
                         os.path.join(spec["workDir"], "offsets.json"))
        self.assertEqual(argv[argv.index("--src") + 1], spec["materialDir"])
        self.assertEqual(argv[argv.index("--out") + 1], str(self.root / "mp4out"))
        self.assertEqual(argv[argv.index("--draft-name") + 1], spec["draftName"])
        self.assertEqual(argv[argv.index("--ffmpeg") + 1], spec["ffmpegPath"])
        self.assertEqual(argv[argv.index("--report") + 1],
                         os.path.join(spec["workDir"], "render_report.json"))
        self.assertEqual(len(result["mp4Files"]), 3)
        self.assertTrue(all(p.endswith(".mp4") for p in result["mp4Files"]))
        # 进度透传:render run 事件带 current/total,percent 单调
        runs = [e for e in self.events if e["task"] == "render" and e["phase"] == "run"]
        self.assertEqual([(e["current"], e["total"]) for e in runs],
                         [(1, 3), (2, 3), (3, 3)])
        percents = [e["percent"] for e in self.events]
        self.assertEqual(percents, sorted(percents))
        self.assertEqual(self.events[-1]["percent"], rp.TOTAL_WEIGHT)   # 整套权重走完
        self.assertTrue(any("MP4 直出:已渲染 3 个 MP4" in w for w in result["warnings"]))

    def test_render_out_dir_defaults_to_draft_sibling_mp4(self):
        """mp4OutDir 空 → 回落草稿库上级目录的 mp4/。"""
        spec = make_spec(self.root, renderMp4=True)
        expected = str(Path(spec["draftOutputDir"]).parent / "mp4")
        runner, result = self.run_ok(spec, behavior=self.render_behavior())
        self.assertTrue(result["ok"], result)
        argv = runner.argvs_of("render_mp4.py")[0]
        self.assertEqual(argv[argv.index("--out") + 1], expected)

    def test_render_skipped_when_ffmpeg_missing(self):
        """renderMp4=true 但 ffmpegPath 空 → 跳过渲染 + 警告,草稿照常交付。
        (ffmpegPath 是必填字段,这里模拟主进程探测不到时的空串兜底。)"""
        spec = make_spec(self.root, renderMp4=True)
        runner = FakeRunner()
        # 单个句点路径:REQUIRED 校验(strip 后非空)能过,渲染分支 strip 后判空 → 跳过
        spec["ffmpegPath"] = "."
        result = rp.run_steps(spec, runner, self.emit, plan_builder=fake_plan_builder)
        self.assertTrue(result["ok"], result)
        self.assertEqual(runner.calls_of("render_mp4.py"), [])
        self.assertEqual(result["mp4Files"], [])
        self.assertTrue(any("未配置 ffmpeg" in w for w in result["warnings"]))

    def test_render_failure_degrades_to_warning(self):
        """渲染 exit 1 → result.ok 仍真,警告带失败详情,不阻断草稿。"""
        spec = make_spec(self.root, renderMp4=True, mp4OutDir=str(self.root / "mp4out"))
        runner, result = self.run_ok(spec, behavior=self.render_behavior(code=1))
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["mp4Files"], [])
        self.assertTrue(any("MP4 渲染未完成" in w and "分段 1 转码失败" in w
                            for w in result["warnings"]), result["warnings"])


if __name__ == "__main__":
    unittest.main()

# ---------------------------------------------------------------- legacy 拆分(8.9 适配)

class TestLegacySplit(RunStepsTestBase):
    def test_legacy_enabled_runs_after_verify_and_registers(self):
        spec = make_spec(self.root, legacySplit=True)
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        seq = [os.path.basename(c[0][1]) for c in runner.calls]
        self.assertIn("legacy_split.py", seq)
        self.assertGreater(seq.index("legacy_split.py"), seq.index("multitimeline_builder.py"))
        legacy = runner.argvs_of("legacy_split.py")[0]
        self.assertEqual(legacy[legacy.index("--prefix") + 1], spec["draftName"])
        self.assertIn("--register", legacy)
        self.assertIn("--drafts-root", legacy)
        self.assertTrue(any("legacy 拆分" in w for w in result.get("warnings", [])))
        legacy_start = [e for e in self.events if e["task"] == "legacy" and e["phase"] == "start"]
        self.assertEqual(len(legacy_start), 1)

    def test_legacy_disabled_by_default(self):
        spec = make_spec(self.root)
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        self.assertNotIn("legacy_split.py", [os.path.basename(c[0][1]) for c in runner.calls])

class TestWorkdirGuard(RunStepsTestBase):
    """真素材回归:workDir 与草稿根跨盘符(E: ↔ C:)时,relpath 抛 ValueError——
    守卫必须视作「不包含」放行,而不是把正常配置当异常崩掉。"""

    def test_cross_drive_config_passes(self):
        spec = make_spec(self.root)
        spec["workDir"] = r"E:\幕析测试\work"
        spec["draftOutputDir"] = r"C:\Users\x\AppData\Local\JianyingPro\User Data\Projects\com.lveditor.draft"
        spec["materialDir"] = r"E:\原素材\剧"
        spec["endingDir"] = r"E:\幕析测试\endings"
        self.assertEqual(rp._workdir_ok(spec), "")

    def test_same_drive_containment_still_blocked(self):
        spec = make_spec(self.root)
        spec["workDir"] = str(self.root)
        spec["materialDir"] = str(self.root / "material")
        self.assertNotEqual(rp._workdir_ok(spec), "")
