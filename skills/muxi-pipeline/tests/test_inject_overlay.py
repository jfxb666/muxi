# -*- coding: utf-8 -*-
"""inject_overlay.py 测试(任务书 T19,严格 TDD)。

夹具按 multitimeline_core.py 真实输出结构合成(multitimeline.md §2 结构):
- 根 draft_content.json 与主时间线字节一致
- Timelines/project.json + Timelines/<大写UUID>/draft_content.json 每条一个
- 主轨 2 片段:正片 120s + 片尾 3s(片尾段 target.start = 120s → 正片时长 120_000_000µs)
- materials.videos 2 条 mp4 + speeds 2 条;audios/texts 空
- 密文夹具:非 JSON 垃圾字节(§3 剪映保存后 AES 密文)

覆盖:注入字段(§9.2)/幂等(§9.4)/注入后逐条断言(§9.5)/密文检测(§3)/报告与 CLI。
不改 skills/jianying-editor 任何文件。
"""
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
import uuid
from contextlib import redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inject_overlay as inj  # noqa: E402
from PIL import Image  # noqa: E402

MAIN_DUR_US = 120_000_000
TAIL_DUR_US = 3_000_000
TOTAL_DUR_US = MAIN_DUR_US + TAIL_DUR_US
GARBAGE = b"\x03\x7fJY-ENCv2\x00\x9f-not-json-{ \x00\xff"
ENC_MSG = "密文草稿,无法注入(剪映已打开保存过);只能注入明文"


# ---------------------------------------------------------------- 夹具构造


def _uid():
    return uuid.uuid4().hex


def _speed(sid):
    """Speed.export_json 真实结构(vendor/pyJianYingDraft/segment.py)。"""
    return {"curve_speed": None, "id": sid, "mode": 0, "speed": 1.0, "type": "speed"}


def _crop():
    """CropSettings 默认 8 角点。"""
    keys = ("upper_left_x", "upper_left_y", "upper_right_x", "upper_right_y",
            "lower_left_x", "lower_left_y", "lower_right_x", "lower_right_y")
    return {k: 0.0 for k in keys}


def _video_material(mid, path, dur_us, w=1080, h=1920):
    """VideoMaterial.export_json 真实结构(vendor/pyJianYingDraft/local_materials.py)。"""
    return {
        "audio_fade": None, "category_id": "", "category_name": "local",
        "check_flag": 63487, "crop": _crop(), "crop_ratio": "free", "crop_scale": 1.0,
        "duration": dur_us, "height": h, "id": mid, "local_material_id": "",
        "material_id": mid, "material_name": os.path.basename(path),
        "media_path": "", "path": path, "type": "video", "width": w,
    }


def _segment(seg_id, mat_id, speed_id, start, dur):
    """VideoSegment.export_json 真实结构(BaseSegment+MediaSegment+VisualSegment)。"""
    return {
        "enable_adjust": True,
        "enable_color_correct_adjust": False,
        "enable_color_curves": True,
        "enable_color_match_adjust": False,
        "enable_color_wheels": True,
        "enable_lut": True,
        "enable_smart_color_adjust": False,
        "last_nonzero_volume": 1.0,
        "reverse": False,
        "track_attribute": 0,
        "track_render_index": 0,
        "visible": True,
        "id": seg_id,
        "material_id": mat_id,
        "target_timerange": {"start": start, "duration": dur},
        "common_keyframes": [],
        "keyframe_refs": [],
        "source_timerange": {"start": 0, "duration": dur},
        "speed": 1.0,
        "volume": 1.0,
        "extra_material_refs": [speed_id],
        "is_tone_modify": False,
        "clip": {"alpha": 1.0, "flip": {"horizontal": False, "vertical": False},
                 "rotation": 0.0, "scale": {"x": 1.0, "y": 1.0},
                 "transform": {"x": 0.0, "y": 0.0}},
        "uniform_scale": {"on": True, "value": 1.0},
        "hdr_settings": {"intensity": 1.0, "mode": 1, "nits": 1000},
        "render_index": 0,  # 主轨(video)轨道 render_index = 0
    }


def _track(tid, name, segs):
    """Track.export_json 真实结构(track 对象本身没有 render_index 字段)。"""
    return {"attribute": 0, "flag": 0, "id": tid, "is_default_name": False,
            "name": name, "segments": segs, "type": "video"}


def _content(tl_id, segs, mats, speeds):
    return {
        "id": tl_id,
        "duration": TOTAL_DUR_US,
        "canvas_config": {"width": 1080, "height": 1920, "ratio": "original"},
        "fps": 30,
        "tracks": [_track(_uid(), "VideoTrack", segs)],
        "materials": {"audios": [], "videos": mats, "speeds": speeds, "texts": []},
    }


def _compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def make_fake_draft(root, n_timelines=2, encrypted=False, n_main_segments=2):
    """合成最小草稿夹具(结构按 §2 / core assemble;主轨按 core build_timeline 段结构)。

    主轨 2 片段:正片 120s + 片尾 3s,片尾段 target.start = 120_000_000µs(正片时长)。
    根 draft_content.json 与主时间线字节一致;encrypted 时全部 content 写非 JSON 垃圾字节。
    """
    root = Path(root)
    (root / "Timelines").mkdir(parents=True, exist_ok=True)
    ids = [str(uuid.uuid4()).upper() for _ in range(n_timelines)]
    names = ["时间线%02d" % (i + 1) for i in range(n_timelines)]
    base_t = 1793774496000000
    proj = {
        "config": {"color_space": 0, "hdr_vivid": False, "mixed_track_mode_on": False,
                   "render_index_track_mode_on": False, "use_float_render": False},
        "create_time": base_t, "id": ids[0], "main_timeline_id": ids[0],
        "timelines": [{"create_time": base_t + i * 1000000, "id": ids[i],
                       "is_marked_delete": False, "name": names[i],
                       "update_time": base_t + i * 1000000} for i in range(n_timelines)],
        "update_time": base_t, "version": 0,
    }
    (root / "Timelines" / "project.json").write_bytes(_compact(proj))
    (root / "timeline_layout.json").write_bytes(_compact({
        "activeTimeline": ids[0],
        "dockItems": [{"dockIndex": 0, "ratio": 1,
                       "timelineIds": ids, "timelineNames": names}],
        "layoutOrientation": 1,
    }))

    mp4s = [_video_material(_uid(), "E:\\原素材\\剧\\1.mp4", 300_000_000),
            _video_material(_uid(), "E:\\片尾\\竖屏片尾 (1).mp4", TAIL_DUR_US)]
    main_bytes = None
    for i, tid in enumerate(ids):
        segs, speeds = [], []
        if n_main_segments >= 1:
            s1, s2 = _speed(_uid()), _speed(_uid())
            segs.append(_segment(_uid(), mp4s[0]["id"], s1["id"], 0, MAIN_DUR_US))
            speeds.append(s1)
        if n_main_segments >= 2:
            s2 = _speed(_uid())
            segs.append(_segment(_uid(), mp4s[1]["id"], s2["id"], MAIN_DUR_US, TAIL_DUR_US))
            speeds.append(s2)
        b = _compact(_content(tid, segs, mp4s, speeds))
        if i == 0:
            main_bytes = b
        tdir = root / "Timelines" / tid
        tdir.mkdir()
        (tdir / "draft_content.json").write_bytes(GARBAGE if encrypted else b)
    (root / "draft_content.json").write_bytes(GARBAGE if encrypted else main_bytes)
    return {"ids": ids, "names": names, "main": ids[0]}


def make_png(path, w=8, h=16):
    """PIL 合成小 PNG 夹具(顶部一行非透明元素,其余透明)。"""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    img.putpixel((0, 0), (255, 255, 255, 255))
    img.save(str(path))


# ---------------------------------------------------------------- 测试基座


class InjectTestBase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.png = self.root / "overlay_1080x1920.png"
        make_png(self.png, 8, 16)
        self.draft = self.root / "测试草稿"
        self.fx = make_fake_draft(self.draft)

    def tearDown(self):
        self._tmp.cleanup()

    def run_inject(self, draft=None, png=None, canvas=None, json_out=None):
        argv = ["--draft", str(draft or self.draft), "--png", str(png or self.png)]
        if canvas:
            argv += ["--canvas", canvas]
        if json_out:
            argv += ["--json-out", str(json_out)]
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = inj.main(argv)
        return code, buf.getvalue()

    def draft_files(self, draft=None):
        d = Path(draft or self.draft)
        out = {"root": d / "draft_content.json"}
        for tid in self.fx_ids(draft):
            out[tid] = d / "Timelines" / tid / "draft_content.json"
        return out

    def fx_ids(self, draft=None):
        d = Path(draft or self.draft)
        proj = json.loads((d / "Timelines" / "project.json").read_bytes().decode("utf-8"))
        return [t["id"] for t in proj["timelines"]]

    def load_tl(self, tl_id, draft=None):
        d = Path(draft or self.draft)
        return json.loads((d / "Timelines" / tl_id / "draft_content.json")
                          .read_bytes().decode("utf-8"))

    def load_root(self, draft=None):
        d = Path(draft or self.draft)
        return json.loads((d / "draft_content.json").read_bytes().decode("utf-8"))

    def load_all_bytes(self, draft=None):
        return {k: p.read_bytes() for k, p in self.draft_files(draft).items()}

    def main_track(self, content):
        return next(t for t in content["tracks"]
                    if t.get("type") == "video" and t.get("name") != "Overlay")

    def overlay_track(self, content):
        return next(t for t in content["tracks"]
                    if t.get("type") == "video" and t.get("name") == "Overlay")

    def main_sig(self, content):
        """§9.5 主轨基线:material_id/target_timerange/source_timerange/scale/transform。"""
        return [(s["material_id"], s["target_timerange"], s["source_timerange"],
                 s["clip"]["scale"], s["clip"]["transform"])
                for s in self.main_track(content)["segments"]]


# ---------------------------------------------------------------- §9.2 注入字段


class TestInjectFields(InjectTestBase):
    def test_track_count_and_names_per_timeline(self):
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            self.assertEqual(len(c["tracks"]), 2)
            names = [t["name"] for t in c["tracks"]]
            self.assertEqual(names, ["VideoTrack", "Overlay"])  # Overlay 追加在末尾(前景)
            self.assertTrue(all(t["type"] == "video" for t in c["tracks"]))
            self.assertEqual(set(self.overlay_track(c).keys()),
                             {"attribute", "flag", "id", "is_default_name",
                              "name", "segments", "type"})

    def test_overlay_segment_fields_9_2(self):
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            main = self.main_track(c)
            ovl = self.overlay_track(c)
            self.assertEqual(len(ovl["segments"]), 1)
            s = ovl["segments"][0]
            self.assertEqual(len(main["segments"]), 2)
            self.assertEqual(main["segments"][0]["render_index"], 0)
            self.assertEqual(main["segments"][0]["track_render_index"], 0)
            self.assertEqual(s["render_index"], 1)
            self.assertEqual(s["track_render_index"], 1)
            self.assertEqual(s["target_timerange"], {"start": 0, "duration": MAIN_DUR_US})
            self.assertEqual(s["source_timerange"], {"start": 0, "duration": MAIN_DUR_US})
            self.assertEqual(s["speed"], 1.0)
            self.assertEqual(s["clip"]["scale"], {"x": 1.0, "y": 1.0})
            self.assertEqual(s["clip"]["transform"], {"x": 0.0, "y": 0.0})
            self.assertEqual(s["clip"]["alpha"], 1.0)
            self.assertEqual(s["id"], s["id"].lower())
            self.assertNotEqual(s["id"], s["material_id"])
            # 字段集合与主轨片段一致(不确定字段照主轨同名字段抄)
            self.assertEqual(set(s.keys()), set(main["segments"][0].keys()))
            # extra_material_refs 指向新增 speed 素材
            refs = s["extra_material_refs"]
            self.assertEqual(len(refs), 1)
            sp = next(x for x in c["materials"]["speeds"] if x["id"] == refs[0])
            self.assertEqual(sp, {"curve_speed": None, "id": refs[0], "mode": 0,
                                  "speed": 1.0, "type": "speed"})

    def test_photo_and_speed_material_fields(self):
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            videos = c["materials"]["videos"]
            self.assertEqual(len(videos), 3)  # 2 mp4 + 1 photo
            photos = [v for v in videos if v.get("type") == "photo"]
            self.assertEqual(len(photos), 1)
            p = photos[0]
            self.assertEqual(p["path"], os.path.abspath(str(self.png)))
            self.assertEqual(p["width"], 8)   # PIL 读 PNG 实际尺寸
            self.assertEqual(p["height"], 16)
            self.assertEqual(p["duration"], MAIN_DUR_US)
            self.assertEqual(p["id"], p["material_id"])
            for key in ("audio_fade", "category_id", "category_name", "check_flag",
                        "crop", "crop_ratio", "crop_scale", "local_material_id",
                        "material_name", "media_path"):
                self.assertIn(key, p)
            ovl = self.overlay_track(c)
            self.assertEqual(ovl["segments"][0]["material_id"], p["id"])

    def test_overlay_end_equals_ending_start_no_tail_overlap(self):
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            s = self.overlay_track(c)["segments"][0]
            ending_start = self.main_track(c)["segments"][-1]["target_timerange"]["start"]
            self.assertEqual(ending_start, MAIN_DUR_US)
            self.assertEqual(s["target_timerange"]["start"], 0)
            self.assertEqual(s["target_timerange"]["start"] + s["target_timerange"]["duration"],
                             ending_start)
            # 片尾段不叠:止点 == 片尾段起点,而不是时间线总时长
            self.assertNotEqual(s["target_timerange"]["start"] + s["target_timerange"]["duration"],
                                c["duration"])


# ---------------------------------------------------------------- §9.5 不变量


class TestInvariants(InjectTestBase):
    def test_main_segments_snapshot_unchanged(self):
        before = {tid: self.main_sig(self.load_tl(tid)) for tid in self.fx_ids()}
        before_track_ids = {tid: self.main_track(self.load_tl(tid))["id"]
                            for tid in self.fx_ids()}
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        for tid in self.fx_ids():
            self.assertEqual(self.main_sig(self.load_tl(tid)), before[tid], tid)
            self.assertEqual(self.main_track(self.load_tl(tid))["id"],
                             before_track_ids[tid], tid)

    def test_duration_unchanged_and_ids_stable(self):
        before = {tid: self.load_tl(tid) for tid in self.fx_ids()}
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            self.assertEqual(c["duration"], before[tid]["duration"])
            self.assertEqual(c["id"], before[tid]["id"])  # content.id == 目录名不变
        proj_bytes = (self.draft / "Timelines" / "project.json").read_bytes()
        self.assertIn(b'"main_timeline_id"', proj_bytes)  # project.json 未被改写

    def test_audios_empty_no_audio_no_text_tracks(self):
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            self.assertEqual(c["materials"].get("audios", []), [])
            self.assertEqual(sum(1 for t in c["tracks"] if t.get("type") == "audio"), 0)
            self.assertEqual(sum(1 for t in c["tracks"] if t.get("type") == "text"), 0)
            self.assertEqual(len(c["materials"].get("texts", [])), 0)

    def test_root_bytes_equal_main_bytes_on_disk(self):
        code, _ = self.run_inject()
        self.assertEqual(code, 0)
        main_id = self.fx["main"]
        self.assertEqual((self.draft / "draft_content.json").read_bytes(),
                         (self.draft / "Timelines" / main_id / "draft_content.json")
                         .read_bytes())


# ---------------------------------------------------------------- §9.4 幂等


class TestIdempotency(InjectTestBase):
    def test_double_run_bytes_identical(self):
        code1, _ = self.run_inject()
        self.assertEqual(code1, 0)
        after1 = self.load_all_bytes()
        code2, _ = self.run_inject()
        self.assertEqual(code2, 0)
        after2 = self.load_all_bytes()
        self.assertEqual(after1, after2)  # 连跑两次字节完全一致
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            self.assertEqual(len(c["tracks"]), 2)
            self.assertEqual(len(self.overlay_track(c)["segments"]), 1)

    def test_second_run_no_duplicate_materials(self):
        self.run_inject()
        self.run_inject()
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            self.assertEqual(len(c["materials"]["videos"]), 3)  # 2 mp4 + 1 photo,不多不少
            self.assertEqual(len(c["materials"]["speeds"]), 3)  # 2 主轨 + 1 Overlay
            photos = [v for v in c["materials"]["videos"] if v.get("type") == "photo"]
            self.assertEqual(len(photos), 1)

    def test_rerun_with_other_png_replaces_exclusive_materials(self):
        png_a = self.root / "overlay_a.png"
        png_b = self.root / "overlay_b.png"
        make_png(png_a, 8, 16)
        make_png(png_b, 16, 8)
        self.assertEqual(self.run_inject(png=png_a)[0], 0)
        self.assertEqual(self.run_inject(png=png_b)[0], 0)
        for tid in self.fx_ids():
            c = self.load_tl(tid)
            photos = [v for v in c["materials"]["videos"] if v.get("type") == "photo"]
            self.assertEqual(len(photos), 1)  # 旧 PNG 独占 photo 已移除
            self.assertEqual(photos[0]["path"], os.path.abspath(str(png_b)))
            self.assertEqual(photos[0]["width"], 16)
            self.assertEqual(photos[0]["height"], 8)
            self.assertEqual(len(c["materials"]["videos"]), 3)
            self.assertEqual(len(c["materials"]["speeds"]), 3)  # 旧 Overlay speed 已移除
            ovl = self.overlay_track(c)
            self.assertEqual(ovl["segments"][0]["material_id"], photos[0]["id"])
            self.assertEqual(ovl["segments"][0]["extra_material_refs"],
                             [ovl["segments"][0]["extra_material_refs"][0]])
            refs = ovl["segments"][0]["extra_material_refs"]
            self.assertTrue(any(sp["id"] == refs[0] for sp in c["materials"]["speeds"]))


# ---------------------------------------------------------------- 失败路径


class TestFailurePaths(InjectTestBase):
    def test_encrypted_exit2_report_and_untouched(self):
        draft = self.root / "密文草稿"
        fx = make_fake_draft(draft, encrypted=True)
        before = {str(p): p.read_bytes() for p in
                  [draft / "draft_content.json"]
                  + [draft / "Timelines" / t / "draft_content.json" for t in fx["ids"]]}
        out = self.root / "enc_report.json"
        code, stdout = self.run_inject(draft=draft, json_out=out)
        self.assertEqual(code, 2)
        report = json.loads(out.read_text(encoding="utf-8"))
        self.assertFalse(report["ok"])
        self.assertIn(ENC_MSG, report["error"])
        self.assertTrue(report.get("encrypted"))
        after = {str(p): p.read_bytes() for p in
                 [draft / "draft_content.json"]
                 + [draft / "Timelines" / t / "draft_content.json" for t in fx["ids"]]}
        self.assertEqual(before, after)  # 零写入

    def test_zero_segment_fixture_restore_exit1(self):
        draft = self.root / "坏草稿"
        make_fake_draft(draft, n_main_segments=0)
        before = self.load_all_bytes(draft)
        out = self.root / "bad_report.json"
        code, _ = self.run_inject(draft=draft, json_out=out)
        self.assertEqual(code, 1)
        report = json.loads(out.read_text(encoding="utf-8"))
        self.assertFalse(report["ok"])
        self.assertTrue(report["failedAssertions"])
        self.assertTrue(any("main_track" in a["assertion"]
                            for a in report["failedAssertions"]),
                        report["failedAssertions"])
        self.assertEqual(self.load_all_bytes(draft), before)  # 恢复注入前状态(零写入)

    def test_missing_png_input_error(self):
        code, _ = self.run_inject(png=self.root / "不存在.png")
        self.assertEqual(code, 2)


# ---------------------------------------------------------------- 报告与 CLI


class TestReportAndCli(InjectTestBase):
    def test_json_out_report_structure(self):
        out = self.root / "inject_report.json"
        code, _ = self.run_inject(json_out=out)
        self.assertEqual(code, 0)
        r = json.loads(out.read_text(encoding="utf-8"))
        self.assertTrue(r["ok"])
        self.assertEqual(r["assertions"], "all-pass")
        self.assertEqual(r["warnings"], [])
        self.assertEqual(r["timelines"],
                         [{"name": "时间线01", "overlayDurUs": MAIN_DUR_US, "tracks": 2},
                          {"name": "时间线02", "overlayDurUs": MAIN_DUR_US, "tracks": 2}])

    def test_canvas_mismatch_warning_and_match_no_warning(self):
        out1 = self.root / "r1.json"
        self.run_inject(canvas="1080x1920", json_out=out1)
        r1 = json.loads(out1.read_text(encoding="utf-8"))
        self.assertTrue(r1["ok"])
        self.assertTrue(any("画布" in w for w in r1["warnings"]))
        draft3 = self.root / "草稿3"
        make_fake_draft(draft3)
        out2 = self.root / "r2.json"
        png_match = self.root / "overlay_8x16.png"
        make_png(png_match, 8, 16)
        self.run_inject(draft=draft3, png=png_match, canvas="8x16", json_out=out2)
        r2 = json.loads(out2.read_text(encoding="utf-8"))
        self.assertTrue(r2["ok"])
        self.assertEqual(r2["warnings"], [])

    def test_three_timelines_all_injected(self):
        draft = self.root / "草稿3条"
        fx = make_fake_draft(draft, n_timelines=3)
        code, _ = self.run_inject(draft=draft)
        self.assertEqual(code, 0)
        for tid in fx["ids"]:
            c = json.loads((draft / "Timelines" / tid / "draft_content.json")
                           .read_bytes().decode("utf-8"))
            self.assertEqual(len(c["tracks"]), 2)
            self.assertEqual(len(self.overlay_track(c)["segments"]), 1)
        self.assertEqual((draft / "draft_content.json").read_bytes(),
                         (draft / "Timelines" / fx["main"] / "draft_content.json")
                         .read_bytes())

    def test_stdout_single_line_summary(self):
        code, stdout = self.run_inject()
        self.assertEqual(code, 0)
        lines = [ln for ln in stdout.strip().splitlines() if ln.strip()]
        self.assertEqual(len(lines), 1)
        self.assertIn("2", lines[0])

    def test_subprocess_cli_smoke(self):
        script = Path(__file__).resolve().parents[1] / "inject_overlay.py"
        out = self.root / "smoke_report.json"
        env = dict(os.environ, PYTHONIOENCODING="utf-8")
        proc = subprocess.run(
            [sys.executable, str(script), "--draft", str(self.draft),
             "--png", str(self.png), "--json-out", str(out)],
            capture_output=True, text=True, encoding="utf-8", env=env, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        r = json.loads(out.read_text(encoding="utf-8"))
        self.assertTrue(r["ok"])
        self.assertEqual(r["assertions"], "all-pass")


if __name__ == "__main__":
    unittest.main()
