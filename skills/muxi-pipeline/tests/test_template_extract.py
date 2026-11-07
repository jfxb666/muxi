# -*- coding: utf-8 -*-
"""T18 template_extract 测试 —— 纯函数单元 + extract_from_image 集成(PIL 夹具,零 ffmpeg)+ CLI 校验。

跑法(venv python 全路径,基线 43 → 本文件后 ≥55):
    "E:\\zcode workspace\\MUXI\\tools\\pyenv\\.venv\\Scripts\\python.exe" -m unittest \
        skills/muxi-pipeline/tests/test_template_extract.py -v
    (合跑) ... -m unittest discover -s skills/muxi-pipeline/tests -v

口径出处(逐字对齐):
  - skills/jianying-editor/references/multitimeline.md §9.1(路线判定/亮度 20→60 线性映射)
    §9.3(等比缩放 + 透明留边两实测案例);
  - docs/plans/2026-11-08-m3m4-plan.md T18(阈值定死值、字幕带硬约束、report 字段、exit 0/1)。
视频真链路(ffmpeg 抽帧/ffprobe)不在单测内 —— 任务书:PIL 合成夹具,不依赖 ffmpeg,
真 ffmpeg 链留 smoke/真跑。
"""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

_HERE = Path(__file__).resolve().parent
_PKG = _HERE.parent                                   # skills/muxi-pipeline
sys.path.insert(0, str(_PKG))
import template_extract as te  # noqa: E402

W, H = 1080, 1920                                     # 项目画布(§2/§9.3 同口径)


# ---------------------------------------------------------------- PIL 夹具

def black_key_img(rect=(200, 100, 799, 299), fill=(64, 64, 64), w=W, h=H):
    """纯黑底 + 顶部灰元素(RGB 无 alpha);元素 luma=64 ≥ 60 → 抠图后 alpha 满格。"""
    img = Image.new("RGB", (w, h), (0, 0, 0))
    ImageDraw.Draw(img).rectangle(rect, fill=fill)
    return img


def alpha_img(rect=(300, 200, 899, 499), color=(255, 80, 40, 255), w=W, h=H):
    """自带 alpha 的素材(路线①):透明底 + 不透明矩形。"""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(img).rectangle(rect, fill=color)
    return img


def fullframe_img(w=W, h=H):
    """整幅画面(路线③):横向渐变 luma 60..220,几乎无 ≤20 暗像素。"""
    xs = np.linspace(60, 220, w).astype(np.uint8)
    arr = np.broadcast_to(xs[None, :, None], (h, w, 3)).copy()
    return Image.fromarray(arr, "RGB")


def opaque_img(w, h, color=(10, 200, 30)):
    """满幅不透明 RGBA(测归一化留边:内容即全部像素)。"""
    return Image.new("RGBA", (w, h), color + (255,))


# ---------------------------------------------------------------- 路线判定

class TestJudgeRoute(unittest.TestCase):
    """judge_route 三选一(§9.1:带 alpha → 直取;纯黑底可抠 → 抠图;整幅画面 → 拒绝)。"""

    def test_alpha_route_wins_over_stats(self):
        self.assertEqual(te.judge_route(0.97, 16, True), "alpha")

    def test_alpha_route_even_fullframe_stats(self):
        self.assertEqual(te.judge_route(0.0, 255, True), "alpha")

    def test_black_key_typical(self):
        self.assertEqual(te.judge_route(0.97, 16, False), "black-key")

    def test_black_key_boundary_inclusive(self):
        # 定死阈值 bgRatio≥0.30,边界含等号(maxLuma 不再参与判定,见评审修正)
        self.assertEqual(te.judge_route(0.30, 80, False), "black-key")

    def test_reject_below_ratio_min(self):
        self.assertEqual(te.judge_route(0.29, 16, False), "reject")

    def test_max_luma_no_longer_gates(self):
        # 评审修正:maxLuma(背景簇内,恒≤20)不参与判定——亮元素(白字 255)的
        # 纯黑底模板必须照常走抠图,不被误拒
        self.assertEqual(te.judge_route(0.97, 81, False), "black-key")
        self.assertEqual(te.judge_route(0.97, 255, False), "black-key")

    def test_reject_fullframe(self):
        self.assertEqual(te.judge_route(0.05, 180, False), "reject")


# ---------------------------------------------------------------- 亮度→alpha

class TestLumaToAlpha(unittest.TestCase):
    """§9.1 实测:亮度 ≤20 → alpha 0;≥60 → alpha 255;之间线性。"""

    def test_at_or_below_20_is_zero(self):
        a = te.luma_to_alpha(np.array([0, 10, 20], dtype=np.uint8))
        self.assertEqual(a.dtype, np.uint8)
        self.assertTrue((a == 0).all())

    def test_at_or_above_60_is_full(self):
        a = te.luma_to_alpha(np.array([60, 128, 255], dtype=np.uint8))
        self.assertTrue((a == 255).all())

    def test_midpoint_40_is_128(self):
        # (40-20)/40*255 = 127.5 → 四舍六入五成双 → 128
        a = te.luma_to_alpha(np.array([40]))
        self.assertEqual(int(a[0]), 128)

    def test_linear_values(self):
        # 30 → round(10/40*255)=64;50 → round(30/40*255)=191
        a = te.luma_to_alpha(np.array([30, 50]))
        self.assertEqual([int(v) for v in a], [64, 191])

    def test_monotonic_and_shape(self):
        luma = np.arange(0, 256, dtype=np.uint8)
        a = te.luma_to_alpha(luma)
        self.assertEqual(a.shape, luma.shape)
        self.assertTrue(bool(np.all(np.diff(a.astype(np.int32)) >= 0)),
                        "alpha 必须随亮度单调不减")


# ---------------------------------------------------------------- 底色统计

class TestFrameStats(unittest.TestCase):
    """§9.1「确认底色(背景像素占比、最大亮度)」—— bgRatio + maxLuma(背景簇口径)。"""

    def test_black_with_gray_rect(self):
        arr = np.asarray(black_key_img().convert("RGB"))
        ratio, mx = te.frame_stats(arr)
        expect = 1 - (799 - 200 + 1) * (299 - 100 + 1) / (W * H)
        self.assertAlmostEqual(ratio, expect, places=3)
        self.assertEqual(mx, 0)

    def test_noisy_dark_bg_max_luma_within_20(self):
        rng = np.random.default_rng(7)
        arr = rng.integers(0, 21, size=(64, 64, 3)).astype(np.uint8)  # 全部 ≤20 的暗噪声
        ratio, mx = te.frame_stats(arr)
        self.assertEqual(ratio, 1.0)
        self.assertGreater(mx, 0)
        self.assertLessEqual(mx, te.BG_LUMA_MAX)

    def test_white_element_not_in_bg_cluster(self):
        # 黑底白字(真模板形态):背景簇(≤20)统计不含烧死白元素 —— maxLuma 是底色亮度上界
        img = black_key_img(fill=(255, 255, 255))
        ratio, mx = te.frame_stats(np.asarray(img.convert("RGB")))
        self.assertGreaterEqual(ratio, 0.90)
        self.assertEqual(mx, 0)

    def test_fullframe_gradient_low_ratio(self):
        ratio, mx = te.frame_stats(np.asarray(fullframe_img().convert("RGB")))
        self.assertLess(ratio, te.KEY_BG_RATIO_MIN)
        self.assertEqual(te.judge_route(ratio, mx, False), "reject")


# ---------------------------------------------------------------- 归一化 §9.3

class TestNormalizeToCanvas(unittest.TestCase):
    """§9.3:等比缩放 + 透明留边,不裁内容、不拉伸;两实测案例逐项断言。"""

    def test_case_1080x1922_to_1080x1920(self):
        # §9.3:1080×1922 → 1080×1920 画布,等比缩到 1079×1920,左右各 0.5px 透明
        out = te.normalize_to_canvas(opaque_img(1080, 1922), 1080, 1920)
        self.assertEqual(out.size, (1080, 1920))
        bbox = te.alpha_bbox(out)
        self.assertEqual(bbox, (0, 0, 1079, 1920))
        self.assertEqual(bbox[2] - bbox[0], 1079)          # 任务书:断言 bbox 宽 1079

    def test_case_1920x1080_to_1878x1080(self):
        # §9.3:1920×1080 → 1878×1080 画布,等比缩到 1878×1056,上下各 12px 透明
        out = te.normalize_to_canvas(opaque_img(1920, 1080), 1878, 1080)
        self.assertEqual(out.size, (1878, 1080))
        bbox = te.alpha_bbox(out)
        self.assertEqual(bbox, (0, 12, 1878, 1068))        # 上 12px + 下 12px
        self.assertEqual(out.getpixel((5, 5))[3], 0)       # 顶部留边透明
        self.assertEqual(out.getpixel((5, 1075))[3], 0)    # 底部留边透明
        self.assertEqual(out.getpixel((5, 12))[3], 255)    # 内容首行不透明

    def test_same_size_noop(self):
        img = alpha_img()
        out = te.normalize_to_canvas(img, W, H)
        self.assertTrue(np.array_equal(np.asarray(out), np.asarray(img)),
                        "尺寸已符画布必须原样返回,不许重采样")

    def test_aspect_mismatch_centered(self):
        # 1000×1000 → 1080×1920:scale=min(1.08,1.92)=1.08 → 1080×1080 居中,上下各 420px
        out = te.normalize_to_canvas(opaque_img(1000, 1000), 1080, 1920)
        self.assertEqual(out.size, (1080, 1920))
        self.assertEqual(te.alpha_bbox(out), (0, 420, 1080, 1500))

    def test_output_mode_rgba(self):
        out = te.normalize_to_canvas(opaque_img(1920, 1080), 1878, 1080)
        self.assertEqual(out.mode, "RGBA")


# ---------------------------------------------------------------- bbox / 字幕带

class TestAlphaBBox(unittest.TestCase):
    """非透明包围盒(alpha>10 阈值);PIL 口径 x2/y2 排他。"""

    def test_rect_bbox_exclusive(self):
        self.assertEqual(te.alpha_bbox(alpha_img(rect=(100, 200, 399, 599))),
                         (100, 200, 400, 600))

    def test_fully_transparent_is_none(self):
        self.assertIsNone(te.alpha_bbox(Image.new("RGBA", (10, 10), (0, 0, 0, 0))))

    def test_alpha_10_excluded(self):
        img = Image.new("RGBA", (3, 3), (0, 0, 0, 0))
        img.putpixel((1, 1), (255, 255, 255, 10))
        self.assertIsNone(te.alpha_bbox(img), "alpha=10 不超阈值(>10 才算)")

    def test_alpha_11_included(self):
        img = Image.new("RGBA", (3, 3), (0, 0, 0, 0))
        img.putpixel((1, 1), (255, 255, 255, 11))
        self.assertEqual(te.alpha_bbox(img), (1, 1, 2, 2))


class TestBandCheck(unittest.TestCase):
    """硬约束:非透明 bbox 与 y∈[78%,95%]H 相交 → False;处置权在调用方。"""

    def test_top_element_ok(self):
        self.assertTrue(te.band_check((100, 0, 800, 100), H))

    def test_element_at_85pct_fails(self):
        self.assertFalse(te.band_check((100, 1632, 800, 1800), H))

    def test_straddle_band_start_fails(self):
        # 内容末行 1499 ≥ 1497.6(=0.78×1920) → 相交
        self.assertFalse(te.band_check((0, 1400, 800, 1500), H))

    def test_just_above_band_ok(self):
        # 内容末行 1497 < 1497.6 → 不相交
        self.assertTrue(te.band_check((0, 1400, 800, 1498), H))

    def test_empty_bbox_ok(self):
        self.assertTrue(te.band_check(None, H))

    def test_below_band_ok(self):
        # 任务书只判 y∈[78%,95%] 带内相交;带下(y>95%)不算侵入(逐字口径)
        self.assertTrue(te.band_check((0, 1830, 800, 1900), H))


# ---------------------------------------------------------------- 集成(零 ffmpeg)

class TestExtractFromImage(unittest.TestCase):
    """extract_from_image 三类夹具端到端 + report.json 字段。"""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.out = Path(self._tmp.name) / "out"

    def tearDown(self):
        self._tmp.cleanup()

    def test_black_key_end_to_end(self):
        report = te.extract_from_image(black_key_img(), W, H, self.out)
        self.assertTrue(report["ok"], report)
        self.assertEqual(report["route"], "black-key")
        self.assertEqual(report["srcW"], W)
        self.assertEqual(report["srcH"], H)
        self.assertEqual(report["dstW"], W)
        self.assertEqual(report["dstH"], H)
        png = Path(report["pngPath"])
        self.assertEqual(png.name, "overlay_1080x1920.png")
        self.assertTrue(png.is_file())
        out = Image.open(png)
        self.assertEqual(out.mode, "RGBA")
        self.assertEqual(out.size, (W, H))
        self.assertEqual(report["alphaBBox"], [200, 100, 800, 300])
        self.assertIs(report["bandOk"], True)
        self.assertAlmostEqual(report["bgRatio"], 1 - 600 * 200 / (W * H), places=3)
        self.assertEqual(report["maxLuma"], 0)
        # 抠图像素:元素满格不透明,背景全透明
        self.assertEqual(out.getpixel((500, 200))[3], 255)
        self.assertEqual(out.getpixel((500, 200))[:3], (64, 64, 64))
        self.assertEqual(out.getpixel((10, 1800))[3], 0)
        # report.json 落盘
        on_disk = json.loads((self.out / "report.json").read_text(encoding="utf-8"))
        self.assertTrue(on_disk["ok"])
        self.assertEqual(on_disk["route"], "black-key")

    def test_alpha_route_end_to_end(self):
        report = te.extract_from_image(alpha_img(), W, H, self.out)
        self.assertTrue(report["ok"], report)
        self.assertEqual(report["route"], "alpha")
        out = Image.open(report["pngPath"])
        self.assertEqual(out.getpixel((500, 300)), (255, 80, 40, 255))
        self.assertEqual(out.getpixel((5, 5))[3], 0)
        self.assertEqual(report["alphaBBox"], [300, 200, 900, 500])
        self.assertIs(report["bandOk"], True)

    def test_fullframe_rejected(self):
        report = te.extract_from_image(fullframe_img(), W, H, self.out)
        self.assertFalse(report["ok"])
        self.assertEqual(report["route"], "reject")
        self.assertIn("整幅画面", report["error"])
        self.assertIn("拒绝", report["error"])
        self.assertIsNone(report["pngPath"])
        written = list(self.out.glob("overlay_*.png"))
        self.assertEqual(written, [], "拒绝路线不产 PNG")
        on_disk = json.loads((self.out / "report.json").read_text(encoding="utf-8"))
        self.assertFalse(on_disk["ok"])

    def test_band_violation_reported_but_ok(self):
        # 元素压在 y=85%:提取成功(exit 0),bandOk=false 由调用方处置
        report = te.extract_from_image(alpha_img(rect=(300, 1632, 899, 1799)), W, H, self.out)
        self.assertTrue(report["ok"], report)
        self.assertIs(report["bandOk"], False)
        self.assertTrue(report["warnings"], "bandOk=false 必须留 warnings 说明")

    def test_empty_extraction_fails(self):
        # 评审 P1 修正:整幅全黑(可抠但无可见元素)→ alpha 全空注入即「隐形模板」,
        # 必须 ok=false 如实失败,不硬做
        report = te.extract_from_image(Image.new("RGB", (W, H), (0, 0, 0)), W, H, self.out)
        self.assertFalse(report["ok"], report)
        self.assertEqual(report["route"], "black-key")
        self.assertIsNone(report["alphaBBox"])
        self.assertIn("无可见元素", report["error"])
        self.assertEqual(list(self.out.glob("overlay_*.png")), [], "失败不产 PNG")

    def test_alpha_loss_fails(self):
        # 评审 P1 主场景:全透明 RGBA(ffmpeg yuva→rgba 解码丢 alpha 的产物)
        # → ok=false,不许静默注入隐形模板
        report = te.extract_from_image(Image.new("RGBA", (W, H), (0, 0, 0, 0)), W, H,
                                       self.out, has_alpha_hint=True)
        self.assertFalse(report["ok"], report)
        self.assertEqual(report["route"], "alpha")
        self.assertIn("无可见元素", report["error"])

    def test_report_schema_fields_complete(self):
        report = te.extract_from_image(black_key_img(), W, H, self.out)
        for key in ("ok", "pngPath", "srcW", "srcH", "dstW", "dstH", "route",
                    "bgRatio", "maxLuma", "alphaBBox", "bandOk", "warnings"):
            self.assertIn(key, report)
        on_disk = json.loads((self.out / "report.json").read_text(encoding="utf-8"))
        for key in ("ok", "pngPath", "route", "alphaBBox", "bandOk", "warnings"):
            self.assertIn(key, on_disk)


# ---------------------------------------------------------------- CLI

class TestCli(unittest.TestCase):
    """命令行:缺 --template/--canvas → exit 1 + report;png 输入不依赖 ffmpeg。"""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.out = self.tmp / "out"
        self.black_png = self.tmp / "black.png"
        black_key_img().save(self.black_png)
        self.alpha_png = self.tmp / "alpha.png"
        alpha_img().save(self.alpha_png)
        self.full_png = self.tmp / "full.png"
        fullframe_img().save(self.full_png)

    def tearDown(self):
        self._tmp.cleanup()

    def _run(self, *argv):
        """进程内调 main;捕获 stdout 摘要行。→ (exit_code, report_dict_or_None, stdout)"""
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = te.main(list(argv))
        text = buf.getvalue()
        reports = [json.loads(ln) for ln in text.splitlines() if ln.strip().startswith("{")]
        return code, (reports[-1] if reports else None), text

    def test_missing_template_exit1_report(self):
        code, report, _ = self._run("--canvas", "1080x1920", "--out", str(self.out))
        self.assertEqual(code, 1)
        self.assertFalse(report["ok"])
        self.assertIn("--template", report["error"])
        on_disk = json.loads((self.out / "report.json").read_text(encoding="utf-8"))
        self.assertFalse(on_disk["ok"])
        self.assertIn("--template", on_disk["error"])

    def test_missing_canvas_exit1_report(self):
        code, report, _ = self._run("--template", str(self.black_png), "--out", str(self.out))
        self.assertEqual(code, 1)
        self.assertFalse(report["ok"])
        self.assertIn("--canvas", report["error"])
        self.assertTrue((self.out / "report.json").is_file())

    def test_missing_out_exit1(self):
        code, report, _ = self._run("--template", str(self.black_png), "--canvas", "1080x1920")
        self.assertEqual(code, 1)
        self.assertIn("--out", report["error"])

    def test_missing_both_uses_report_flag(self):
        rp = self.tmp / "r.json"
        code, _, _ = self._run("--report", str(rp))
        self.assertEqual(code, 1)
        self.assertTrue(rp.is_file())
        self.assertFalse(json.loads(rp.read_text(encoding="utf-8"))["ok"])

    def test_bad_canvas_format(self):
        code, report, _ = self._run("--template", str(self.black_png),
                                    "--canvas", "1080", "--out", str(self.out))
        self.assertEqual(code, 1)
        self.assertIn("WxH", report["error"])

    def test_template_not_found(self):
        code, report, _ = self._run("--template", str(self.tmp / "nope.mp4"),
                                    "--canvas", "1080x1920", "--out", str(self.out))
        self.assertEqual(code, 1)
        self.assertIn("不存在", report["error"])

    def test_video_requires_explicit_ffmpeg(self):
        fake = self.tmp / "fake.mp4"
        fake.write_bytes(b"\x00\x00\x00\x18ftypisom")     # 后缀即可走到 ffmpeg 校验
        code, report, _ = self._run("--template", str(fake),
                                    "--canvas", "1080x1920", "--out", str(self.out))
        self.assertEqual(code, 1)
        self.assertIn("--ffmpeg", report["error"])
        self.assertIn("--ffprobe", report["error"])

    def test_t_invalid(self):
        code, report, _ = self._run("--template", str(self.black_png),
                                    "--canvas", "1080x1920", "--out", str(self.out),
                                    "--t", "abc")
        self.assertEqual(code, 1)
        self.assertIn("--t", report["error"])

    def test_png_black_key_happy_path(self):
        code, report, _ = self._run("--template", str(self.black_png),
                                    "--canvas", "1080x1920", "--out", str(self.out))
        self.assertEqual(code, 0)
        self.assertTrue(report["ok"])
        self.assertEqual(report["route"], "black-key")
        self.assertTrue(Path(report["pngPath"]).is_file())
        self.assertTrue((self.out / "report.json").is_file())

    def test_png_alpha_happy_path(self):
        code, report, _ = self._run("--template", str(self.alpha_png),
                                    "--canvas", "1080x1920", "--out", str(self.out))
        self.assertEqual(code, 0)
        self.assertEqual(report["route"], "alpha")

    def test_png_fullframe_exit1(self):
        code, report, _ = self._run("--template", str(self.full_png),
                                    "--canvas", "1080x1920", "--out", str(self.out))
        self.assertEqual(code, 1)
        self.assertEqual(report["route"], "reject")


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    unittest.main(verbosity=2)


# ---------------------------------------------------------------- 评审修复补充

class TestRawFrameAndSampling(unittest.TestCase):
    """评审 P1/P2:rawvideo RGBA 组帧、默认采样点取时长中段。"""

    def test_frame_from_raw_roundtrip(self):
        w, h = 4, 3
        px = [(255, 0, 0, 255), (0, 255, 0, 128), (0, 0, 255, 0)] * (w * h // 3)
        data = bytes(v for p in px for v in p)
        img = te.frame_from_raw(data, w, h)
        self.assertEqual(img.size, (w, h))
        self.assertEqual(img.mode, "RGBA")
        self.assertEqual(img.getpixel((0, 0)), (255, 0, 0, 255))
        self.assertEqual(img.getpixel((1, 0)), (0, 255, 0, 128))

    def test_frame_from_raw_short_data_raises(self):
        with self.assertRaises(te.ExtractError):
            te.frame_from_raw(b"\x00" * 10, 4, 3)

    def test_default_sample_t_midpoint(self):
        self.assertEqual(te.default_sample_t(2.0), 1.0)
        self.assertEqual(te.default_sample_t(480.833), 240.417)

    def test_default_sample_t_invalid(self):
        self.assertEqual(te.default_sample_t(None), 0.0)
        self.assertEqual(te.default_sample_t(0), 0.0)
        self.assertEqual(te.default_sample_t(-1), 0.0)
