# -*- coding: utf-8 -*-
"""T4 片头/片尾模板单测。

覆盖:
  - auto_planner.resolve_templates:存在透传 / 缺失降级 warning / 空串不使用;
  - multitimeline_core.build_clips:head_template 贴最前、tail_template 贴最末、缺失报错;
  - multitimeline_builder.estimate_row_seconds:池轮换进预估,与 build 同口径。
"""
import os
import sys
import tempfile
import unittest
from unittest import mock

_HERE = os.path.dirname(os.path.abspath(__file__))
_PKG = os.path.dirname(_HERE)
_JY_SCRIPTS = os.path.normpath(os.path.join(_PKG, os.pardir, "jianying-editor", "scripts"))
# 全套运行时早先模块经 jy_wrapper/setup_env 会把 JY_SKILL_ROOT(部署副本)插到
# sys.path 前列,故这里必须无条件前置本仓路径,否则会 import 到过期部署版 builder。
for _p in (_PKG, _JY_SCRIPTS, os.path.join(_JY_SCRIPTS, "vendor")):
    sys.path.insert(0, _p)

import auto_planner  # noqa: E402
import multitimeline_builder  # noqa: E402
from core import multitimeline_core as core  # noqa: E402


class ResolveTemplatesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(lambda: None)
        self.head = os.path.join(self.tmp, "head.mp4")
        self.tail = os.path.join(self.tmp, "tail.mp4")
        for f in (self.head, self.tail):
            with open(f, "wb"):
                pass

    def test_existing_templates_pass_through(self):
        warnings = []
        out = auto_planner.resolve_templates(
            {"head_template": self.head, "tail_template": self.tail}, warnings)
        self.assertEqual(out, {"head_template": self.head, "tail_template": self.tail})
        self.assertEqual(warnings, [])

    def test_missing_template_degrades_with_warning(self):
        warnings = []
        out = auto_planner.resolve_templates(
            {"head_template": os.path.join(self.tmp, "gone.mp4"), "tail_template": self.tail},
            warnings)
        self.assertEqual(out["head_template"], "")
        self.assertEqual(out["tail_template"], self.tail)
        self.assertEqual(len(warnings), 1)
        self.assertIn("片头模板", warnings[0])

    def test_empty_means_unused(self):
        out = auto_planner.resolve_templates({"head_template": "", "tail_template": None}, [])
        self.assertEqual(out, {"head_template": "", "tail_template": ""})

    def test_array_rotation_filters_missing_with_warning(self):
        gone = os.path.join(self.tmp, "gone_head.mp4")
        warnings = []
        out = auto_planner.resolve_templates(
            {"head_templates": [self.head, gone], "tail_template": self.tail}, warnings)
        self.assertEqual(out["head_templates"], [self.head])
        self.assertEqual(out["head_template"], self.head)
        self.assertEqual(out["tail_template"], self.tail)
        self.assertEqual(len(warnings), 1)
        self.assertIn("片头模板", warnings[0])
        self.assertIn(gone, warnings[0])

    def test_array_all_missing_falls_back_to_single(self):
        gone = os.path.join(self.tmp, "gone_head.mp4")
        warnings = []
        out = auto_planner.resolve_templates(
            {"head_templates": [gone], "tail_template": ""}, warnings)
        self.assertEqual(out["head_templates"], [])
        self.assertEqual(out["head_template"], "")
        self.assertEqual(len(warnings), 1)
        self.assertIn("片头模板", warnings[0])


def _touch(path):
    with open(path, "wb"):
        pass


class BuildClipsTemplatesTest(unittest.TestCase):
    def setUp(self):
        # build_clips 会探源文件时长;空壳 mp4 探不了,统一打桩为 90s(本测试只看片段布局)
        p = mock.patch.object(core, "material_duration_s", lambda path: 90.0)
        p.start()
        self.addCleanup(p.stop)
        tmp = tempfile.mkdtemp()
        self.tmp = tmp
        self.head = os.path.join(tmp, "head.mp4")
        self.tail = os.path.join(tmp, "tail.mp4")
        _touch(self.head)
        _touch(self.tail)
        _touch(os.path.join(tmp, "1.mp4"))
        _touch(os.path.join(tmp, "2.mp4"))
        _touch(os.path.join(tmp, "1.mp4"))

    def _spec(self, **extra):
        spec = {
            "source_dir": self.tmp,
            "ending_dir": self.tmp,
            "source_pattern": "{n}.mp4",
            "ending_pattern": "{n}.mp4",
            "head_template": "",
            "tail_template": "",
        }
        spec.update(extra)
        return spec

    def _row(self):
        return {"idx": 1, "start": {"file": 1, "at_s": 0.0},
                "end": {"file": 2, "at_s": 10.0}, "ending": 1}

    def test_no_templates_keeps_layout(self):
        clips = core.build_clips(self._spec(), self._row())
        self.assertEqual(clips[0]["path"], os.path.join(self.tmp, "1.mp4"))
        self.assertEqual(clips[-1]["path"], os.path.join(self.tmp, "1.mp4"))
        self.assertTrue(all(not c.get("template") for c in clips))

    def test_zero_ending_appends_no_ending_clip(self):
        # ending=0(片尾库不可用时计划侧产物)→ build_clips 不附加片尾段
        row = self._row()
        with_end = core.build_clips(self._spec(), row)
        row["ending"] = 0
        without_end = core.build_clips(self._spec(), row)
        self.assertEqual(len(without_end), len(with_end) - 1)
        self.assertTrue(with_end[-1].get("whole"))
        self.assertFalse(without_end[-1].get("whole"))

    def test_head_template_prepends(self):
        clips = core.build_clips(self._spec(head_template=self.head), self._row())
        self.assertEqual(clips[0], {"path": self.head, "whole": True, "template": True})
        self.assertEqual(clips[1]["path"], os.path.join(self.tmp, "1.mp4"))

    def test_tail_template_appends_after_ending(self):
        clips = core.build_clips(self._spec(tail_template=self.tail), self._row())
        self.assertEqual(clips[-1], {"path": self.tail, "whole": True, "template": True})
        # 倒数第二段仍是片尾分段
        self.assertEqual(clips[-2]["path"], os.path.join(self.tmp, "1.mp4"))
        self.assertTrue(clips[-2].get("whole"))

    def test_both_templates_order(self):
        clips = core.build_clips(
            self._spec(head_template=self.head, tail_template=self.tail), self._row())
        self.assertEqual(clips[0]["path"], self.head)
        self.assertEqual(clips[-1]["path"], self.tail)

    def test_missing_head_template_raises(self):
        with self.assertRaises(ValueError):
            core.build_clips(self._spec(head_template=os.path.join(self.tmp, "gone.mp4")),
                             self._row())

    def test_missing_tail_template_raises(self):
        with self.assertRaises(ValueError):
            core.build_clips(self._spec(tail_template=os.path.join(self.tmp, "gone.mp4")),
                             self._row())


class TemplateRotationTest(unittest.TestCase):
    """U5d 多模板轮换:按 plan 行号 no %% len 从池里取当前条模板,回写单值字段。"""

    def test_rotation_picks_by_no_mod_len(self):
        spec = {
            "head_template": "h0", "tail_template": "t0",
            "head_templates": ["h0", "h1"], "tail_templates": ["t0", "t1", "t2"],
        }
        core.apply_template_rotation(spec, {"idx": 1})
        self.assertEqual(spec["head_template"], "h1")
        self.assertEqual(spec["tail_template"], "t1")
        core.apply_template_rotation(spec, {"idx": 2})
        self.assertEqual(spec["head_template"], "h0")
        self.assertEqual(spec["tail_template"], "t2")
        core.apply_template_rotation(spec, {"idx": 3})
        self.assertEqual(spec["head_template"], "h1")
        self.assertEqual(spec["tail_template"], "t0")

    def test_rotation_empty_pool_keeps_single(self):
        spec = {"head_template": "h0", "tail_template": "t0",
                "head_templates": [], "tail_templates": []}
        core.apply_template_rotation(spec, {"idx": 5})
        self.assertEqual(spec["head_template"], "h0")
        self.assertEqual(spec["tail_template"], "t0")


class EstimateRotationTest(unittest.TestCase):
    """评审 Major:预估必须先经 apply_template_rotation,与 build 实际模板同口径。"""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.h1 = os.path.join(self.tmp, "h1.mp4")
        self.h2 = os.path.join(self.tmp, "h2.mp4")
        self.t1 = os.path.join(self.tmp, "t1.mp4")
        self.t2 = os.path.join(self.tmp, "t2.mp4")
        for f in (self.h1, self.h2, self.t1, self.t2,
                  os.path.join(self.tmp, "1.mp4"), os.path.join(self.tmp, "2.mp4")):
            _touch(f)
        # 只打桩素材时长:模板池 5s/10s、3s/7s,池内差 > 0 才能暴露「恒用 pool[0]」
        durs = {self.h1: 5.0, self.h2: 10.0, self.t1: 3.0, self.t2: 7.0}
        p = mock.patch.object(core, "material_duration_s", lambda path: durs.get(path, 90.0))
        p.start()
        self.addCleanup(p.stop)

    def _spec(self, head, tail):
        return {
            "source_dir": self.tmp, "ending_dir": self.tmp,
            "source_pattern": "{n}.mp4", "ending_pattern": "{n}.mp4",
            "head_template": head, "tail_template": tail,
            "head_templates": [] if head else [self.h1, self.h2],
            "tail_templates": [] if tail else [self.t1, self.t2],
        }

    def _row(self, idx):
        return {"idx": idx, "start": {"file": 1, "at_s": 0.0},
                "end": {"file": 2, "at_s": 10.0}, "ending": 1}

    def test_estimate_matches_build_template_for_row(self):
        """池开启时按行号轮换:idx=1 用 pool[1],与显式单值模板的参考 spec 同值。"""
        row1 = multitimeline_builder.estimate_row_seconds(self._spec("", ""), self._row(1))
        ref = multitimeline_builder.estimate_row_seconds(
            self._spec(self.h2, self.t2), self._row(1))
        old = multitimeline_builder.estimate_row_seconds(
            self._spec(self.h1, self.t1), self._row(1))
        self.assertEqual(row1, ref)
        self.assertNotEqual(row1, old)

    def test_estimate_two_rows_use_different_pool_entries(self):
        """连续两行各用各的模板,池内时长差必须进入预估。"""
        spec = self._spec("", "")
        est1 = multitimeline_builder.estimate_row_seconds(spec, self._row(1))
        est2 = multitimeline_builder.estimate_row_seconds(spec, self._row(2))
        self.assertEqual(est2 - est1, 5.0 + 3.0 - 10.0 - 7.0)


if __name__ == "__main__":
    unittest.main()
