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
        self._behavior = behavior or default_behavior
        self.draft_name = draft_name

    def __call__(self, argv, env=None):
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

    def tearDown(self):
        self._tmp.cleanup()

    def emit(self, payload):
        self.events.append(dict(payload))

    def run_ok(self, spec, runner=None, behavior=None, plan_builder=None):
        runner = runner or FakeRunner(behavior=behavior)
        result = rp.run_steps(spec, runner, self.emit,
                              plan_builder=plan_builder or fake_plan_builder)
        return runner, result

    def task_phases(self):
        return [(e["task"], e["phase"]) for e in self.events]


class TestStepOrderAndArgv(RunStepsTestBase):
    def test_a_step_order_and_argv(self):
        spec = make_spec(self.root)
        runner, result = self.run_ok(spec)
        self.assertTrue(result["ok"], result)
        seq = [os.path.basename(c[0][1]) for c in runner.calls]
        self.assertEqual(
            seq,
            ["01_timeline.py", "02_ocr_dir.py", "03_merge_ocr.py",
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
        self.assertEqual(ocr[ocr.index("--crop") + 1], "1080:260:0:1200")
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
        ocr_runs = [e for e in self.events if e["task"] == "ocr" and e["phase"] == "run"]
        self.assertEqual(len(ocr_runs), 3)
        self.assertEqual([e["current"] for e in ocr_runs], [1, 2, 3])
        self.assertEqual([e["total"] for e in ocr_runs], [3, 3, 3])
        self.assertEqual([os.path.basename(e["file"]) for e in ocr_runs],
                         ["2.mp4", "3.mp4", "10.mp4"])
        percents = [e["percent"] for e in self.events]
        self.assertEqual(percents, sorted(percents))
        last = self.events[-1]
        self.assertEqual((last["task"], last["phase"], last["percent"]), ("snapshot", "done", 100))
        for e in self.events:
            self.assertEqual(set(e.keys()), {"task", "phase", "percent", "current", "total", "file"})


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

    def test_e_validate_three_rounds_all_fail(self):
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
        self.assertEqual(len(runner.argvs_of("04_validate_plan.py")), 3)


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
        try:
            runner, result = self.run_ok(spec)
        finally:
            del os.environ["MUXI_TEST_MARKER"]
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


if __name__ == "__main__":
    unittest.main()
