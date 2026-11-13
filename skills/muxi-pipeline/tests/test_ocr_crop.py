# -*- coding: utf-8 -*-
"""derive_crop 字幕带单测:竖屏校准不变 + 横屏贴底回归(真素材 1920x1080)。"""
import importlib.util
import os
import unittest

_HERE = os.path.dirname(os.path.abspath(__file__))
_OCR = os.path.normpath(os.path.join(_HERE, os.pardir, os.pardir,
                                     "duanju-cut-planning", "scripts", "02_ocr_dir.py"))
_spec = importlib.util.spec_from_file_location("ocr_dir_mod", _OCR)
_ocr = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_ocr)
derive_crop = _ocr.derive_crop


class TestDeriveCrop(unittest.TestCase):
    def test_portrait_calibration_unchanged(self):
        # 1080x1920 校准:与历史默认逐位一致
        self.assertEqual(derive_crop(1080, 1920), "1080:260:0:1200")

    def test_landscape_band_moves_to_bottom(self):
        # 1920x1080 横屏:带高 146 不变,y 从 675(空带)移到 864(80%h,贴台词)
        self.assertEqual(derive_crop(1920, 1080), "1920:146:0:864")

    def test_landscape_small_clamps_inside(self):
        w, h = 640, 360
        out = derive_crop(w, h)
        _, ch, _, cy = (int(x) for x in out.split(":"))
        self.assertGreater(ch, 0)
        self.assertLessEqual(cy + ch, h)
        self.assertGreaterEqual(cy, 0)


if __name__ == "__main__":
    unittest.main()
