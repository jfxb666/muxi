import json
# -*- coding: utf-8 -*-
"""T1/T2:OCR crop 自动派生(derive_crop/clamp_crop)+ 分片并行编排测试。"""
import importlib.util
import os
import sys
import unittest
from pathlib import Path

_TESTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(_TESTS_DIR.parent))
sys.path.insert(0, str(_TESTS_DIR))
import run_pipeline as rp  # noqa: E402
from test_runner import FakeRunner, RunStepsTestBase, make_spec  # noqa: E402

_PIPE_ROOT = _TESTS_DIR.parent.parent
_OCR02 = _PIPE_ROOT / "duanju-cut-planning" / "scripts" / "02_ocr_dir.py"


def load_ocr02():
    spec_ = importlib.util.spec_from_file_location("ocr02", _OCR02)
    mod = importlib.util.module_from_spec(spec_)
    spec_.loader.exec_module(mod)
    return mod


class DeriveCropTest(unittest.TestCase):
    """derive_crop:1080x1920 校准等比 + clamp;clamp_crop:显式值越界收敛。"""

    def test_vertical_calibration_bit_exact(self):
        self.assertEqual(load_ocr02().derive_crop(1080, 1920), "1080:260:0:1200")

    def test_other_resolutions(self):
        m = load_ocr02()
        self.assertEqual(m.derive_crop(720, 1280), "720:173:0:800")
        self.assertEqual(m.derive_crop(1920, 1080), "1920:146:0:675")

    def test_tiny_picture_stays_in_bounds(self):
        w, h, x, y = (int(v) for v in load_ocr02().derive_crop(10, 10).split(":"))
        self.assertEqual(w, 10)
        self.assertTrue(1 <= h <= 10 and 0 <= y and y + h <= 10 and x == 0)

    def test_clamp_crop_explicit_out_of_bounds(self):
        m = load_ocr02()
        out, changed = m.clamp_crop("1080:260:0:1200", 1920, 1080)
        self.assertEqual(out, "1080:260:0:820")
        self.assertTrue(changed)

    def test_clamp_crop_in_bounds_untouched(self):
        out, changed = load_ocr02().clamp_crop("100:50:0:10", 1920, 1080)
        self.assertEqual((out, changed), ("100:50:0:10", False))


class TestOcrShards(RunStepsTestBase):
    """ocr 分片并行编排:argv 分片参数/重试一次/失败收口/单分片回退。"""

    def test_parallel_shards_argv_and_single_merge(self):
        spec = make_spec(self.root)
        runner, result = self.run_ok(spec, ocr_shards=3)
        self.assertTrue(result["ok"], result)
        argvs = runner.argvs_of("02_ocr_dir.py")
        self.assertEqual(len(argvs), 3)
        self.assertEqual(sorted(a[a.index("--part") + 1] for a in argvs),
                         ["0", "1", "2"])
        for a in argvs:
            self.assertEqual(a[a.index("--parts") + 1], "3")
            self.assertNotIn("--crop", a)
            self.assertEqual(a[a.index("--ffprobe") + 1], spec["ffprobePath"])
        self.assertEqual(len(runner.argvs_of("03_merge_ocr.py")), 1)

    def test_single_shard_legacy_no_part_args(self):
        spec = make_spec(self.root)
        runner, result = self.run_ok(spec, ocr_shards=1)
        self.assertTrue(result["ok"], result)
        argvs = runner.argvs_of("02_ocr_dir.py")
        self.assertEqual(len(argvs), 1)
        self.assertNotIn("--part", argvs[0])

    def test_failed_shard_retried_once(self):
        calls = {"n": 0}

        def behavior(script, argv, n):
            if script == "02_ocr_dir.py" and argv[argv.index("--part") + 1] == "1":
                calls["n"] += 1
                if calls["n"] == 1:
                    return 1, "", "boom"
            return 0, "", ""

        spec = make_spec(self.root)
        runner, result = self.run_ok(spec, behavior=behavior, ocr_shards=3)
        self.assertTrue(result["ok"], result)
        self.assertEqual(calls["n"], 2)

    def test_shard_failed_twice_fails_run(self):
        def behavior(script, argv, n):
            if script == "02_ocr_dir.py" and argv[argv.index("--part") + 1] == "1":
                return 1, "", "boom"
            return 0, "", ""

        spec = make_spec(self.root)
        runner, result = self.run_ok(spec, behavior=behavior, ocr_shards=3)
        self.assertFalse(result["ok"])
        self.assertEqual(result["failedStep"], "ocr")
        self.assertIn("分片 1", result["error"])

    def test_explicit_crop_passthrough(self):
        spec = make_spec(self.root, crop="100:50:0:10")
        runner, result = self.run_ok(spec)
        ocr = runner.argvs_of("02_ocr_dir.py")[0]
        self.assertEqual(ocr[ocr.index("--crop") + 1], "100:50:0:10")


if __name__ == "__main__":
    unittest.main()


class ProbeSizeTest(unittest.TestCase):
    """probe_size 走真 subprocess:stub run 验证 JSON 解析路径(曾漏 import json)。"""

    def test_probe_size_parses_ffprobe_json(self):
        from unittest import mock
        import importlib.util as _ilu
        script = Path(__file__).resolve().parents[2] / "duanju-cut-planning" / "scripts" / "02_ocr_dir.py"
        spec = _ilu.spec_from_file_location("ocr_dir_probe", script)
        mod = _ilu.module_from_spec(spec)
        spec.loader.exec_module(mod)

        fake = mock.Mock(returncode=0,
                         stdout=json.dumps({"streams": [{"width": 1920, "height": 1080}]}),
                         stderr="")
        with mock.patch.object(mod.subprocess, "run", return_value=fake):
            self.assertEqual(mod.probe_size("ffprobe", "x.mp4"), (1920, 1080))

        bad = mock.Mock(returncode=1, stdout="", stderr="boom")
        with mock.patch.object(mod.subprocess, "run", return_value=bad):
            self.assertIsNone(mod.probe_size("ffprobe", "x.mp4"))
