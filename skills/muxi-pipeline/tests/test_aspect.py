# -*- coding: utf-8 -*-
"""T3 输出画幅策略单测。

覆盖:
  - multitimeline_core._crop_corners 居中裁切角点数学;
  - multitimeline_core.apply_aspect_crop 只补不匹配素材、follow 不动文件;
  - auto_planner.resolve_canvas 预设比例画布。
运行:
  cd muxi && tools/pyenv/portable/python.exe -m unittest discover -s skills/muxi-pipeline/tests -p "test_*.py"
"""
import importlib.util
import json
import os
import sys
import tempfile
import unittest

_HERE = os.path.dirname(os.path.abspath(__file__))
_PKG = os.path.dirname(_HERE)                       # skills/muxi-pipeline
_JY_SCRIPTS = os.path.normpath(os.path.join(_PKG, os.pardir, "jianying-editor", "scripts"))
for _p in (_PKG, _JY_SCRIPTS, os.path.join(_JY_SCRIPTS, "vendor")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import auto_planner  # noqa: E402
from core import multitimeline_core as core  # noqa: E402


def _load_core_direct():
    """按文件路径再载一份 core,保证测试不依赖包导入顺序。"""
    path = os.path.join(_JY_SCRIPTS, "core", "multitimeline_core.py")
    spec = importlib.util.spec_from_file_location("multitimeline_core_aspect_test", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class CropCornersTest(unittest.TestCase):
    def setUp(self):
        self.fn = core._crop_corners

    def test_same_ratio_returns_none(self):
        self.assertIsNone(self.fn(1920, 1080, 1920, 1080))
        self.assertIsNone(self.fn(1080, 1920, 1080, 1920))

    def test_near_ratio_returns_none(self):
        # 差 < 0.5% 视为同比例,不裁
        self.assertIsNone(self.fn(1921, 1080, 1920, 1080))

    def test_zero_dim_returns_none(self):
        self.assertIsNone(self.fn(0, 1080, 1080, 1920))
        self.assertIsNone(self.fn(1920, 1080, 0, 0))

    def test_wide_to_portrait_crops_sides(self):
        c = self.fn(1920, 1080, 1080, 1920)
        self.assertAlmostEqual(c[0], 0.341796875, places=9)
        self.assertAlmostEqual(c[1], 0.0, places=9)
        self.assertAlmostEqual(c[2], 0.658203125, places=9)
        self.assertAlmostEqual(c[3], 1.0, places=9)

    def test_tall_to_square_crops_top_bottom(self):
        c = self.fn(1080, 1920, 1080, 1080)
        self.assertAlmostEqual(c[0], 0.0, places=9)
        self.assertAlmostEqual(c[1], 0.21875, places=9)
        self.assertAlmostEqual(c[2], 1.0, places=9)
        self.assertAlmostEqual(c[3], 0.78125, places=9)


class ApplyAspectCropTest(unittest.TestCase):
    def _write_draft(self, videos):
        fd, path = tempfile.mkstemp(suffix=".json")
        os.close(fd)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"materials": {"videos": videos}}, f, ensure_ascii=False)
        self.addCleanup(os.unlink, path)
        return path

    @staticmethod
    def _video(w, h):
        return {
            "width": w, "height": h,
            "crop": {"upper_left_x": 0.0, "upper_left_y": 0.0,
                     "upper_right_x": 1.0, "upper_right_y": 0.0,
                     "lower_left_x": 0.0, "lower_left_y": 1.0,
                     "lower_right_x": 1.0, "lower_right_y": 1.0},
            "crop_scale": 1.0,
        }

    def _read(self, path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)

    def test_follow_untouched(self):
        path = self._write_draft([self._video(1920, 1080)])
        raw_before = open(path, "rb").read()
        n = core.apply_aspect_crop(path, {"orientation": "follow",
                                          "canvas": {"width": 1080, "height": 1920}})
        self.assertEqual(n, 0)
        self.assertEqual(open(path, "rb").read(), raw_before)

    def test_missing_canvas_untouched(self):
        path = self._write_draft([self._video(1920, 1080)])
        self.assertEqual(core.apply_aspect_crop(path, {"orientation": "portrait"}), 0)

    def test_patches_only_mismatched_materials(self):
        path = self._write_draft([self._video(1920, 1080), self._video(1080, 1920)])
        spec = {"orientation": "portrait", "canvas": {"width": 1080, "height": 1920}}
        n = core.apply_aspect_crop(path, spec)
        self.assertEqual(n, 1)
        videos = self._read(path)["materials"]["videos"]
        self.assertAlmostEqual(videos[0]["crop"]["upper_left_x"], 0.341796875, places=9)
        self.assertAlmostEqual(videos[0]["crop"]["lower_right_x"], 0.658203125, places=9)
        self.assertAlmostEqual(videos[0]["crop"]["upper_left_y"], 0.0, places=9)
        self.assertEqual(videos[0]["crop_scale"], 1.0)
        # 同比例素材保持默认全幅角点
        self.assertAlmostEqual(videos[1]["crop"]["upper_left_x"], 0.0, places=9)
        self.assertAlmostEqual(videos[1]["crop"]["lower_right_x"], 1.0, places=9)

    def test_direct_load_module_matches(self):
        mod = _load_core_direct()
        path = self._write_draft([self._video(1920, 1080)])
        spec = {"orientation": "square", "canvas": {"width": 1080, "height": 1080}}
        self.assertEqual(mod.apply_aspect_crop(path, spec), 1)
        # 16:9 宽幅 → 1:1 方形:裁左右(keep=0.5625),上下保持全幅
        crop = self._read(path)["materials"]["videos"][0]["crop"]
        self.assertAlmostEqual(crop["upper_left_x"], 0.21875, places=9)
        self.assertAlmostEqual(crop["lower_right_x"], 0.78125, places=9)
        self.assertAlmostEqual(crop["upper_left_y"], 0.0, places=9)
        self.assertAlmostEqual(crop["lower_right_y"], 1.0, places=9)


class ResolveCanvasTest(unittest.TestCase):
    def test_follow_uses_material_mode(self):
        canvas, fps = auto_planner.resolve_canvas([{"w": 1920, "h": 1080, "fps": 30.0}])
        self.assertEqual(canvas, {"width": 1920, "height": 1080})
        self.assertEqual(fps, 30.0)

    def test_portrait_preset(self):
        canvas, _ = auto_planner.resolve_canvas([{"w": 1920, "h": 1080, "fps": 30.0}], "portrait")
        self.assertEqual(canvas, {"width": 1080, "height": 1920})

    def test_landscape_preset(self):
        canvas, _ = auto_planner.resolve_canvas([{"w": 1080, "h": 1920, "fps": 30.0}], "landscape")
        self.assertEqual(canvas, {"width": 1920, "height": 1080})

    def test_square_preset(self):
        canvas, _ = auto_planner.resolve_canvas([{"w": 1920, "h": 1080, "fps": 30.0}], "square")
        self.assertEqual(canvas, {"width": 1080, "height": 1080})

    def test_unknown_orientation_falls_back(self):
        canvas, _ = auto_planner.resolve_canvas([{"w": 1920, "h": 1080, "fps": 30.0}], "weird")
        self.assertEqual(canvas, {"width": 1920, "height": 1080})


if __name__ == "__main__":
    unittest.main()
