# -*- coding: utf-8 -*-
"""v3.1 候选三态:--point-ids 只过滤组合器的内存输入,不改写 ai_highlight.json。
未传 = 旧行为(全部点);[] = 显式空集,绝不回退全部点。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import combo_planner  # noqa: E402


def make_points():
    return [
        {"point_id": "hp_1", "episode": 1, "start_ms": 200000, "end_ms": 320000,
         "type": "highlight", "score": 0.8, "description": "高光一",
         "narration_candidates": ["一", "二", "三"]},
        {"point_id": "hk_1", "episode": 2, "start_ms": 400000, "end_ms": 500000,
         "type": "hook", "score": 0.9, "description": "钩子一"},
    ]


class PointFilterTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name)
        cfg = dict(combo_planner.FALLBACK_CONFIG)
        cfg.update({
            "customQuantity": 20, "quantityMode": "custom",
            "headRangeEpisodes": 20, "headSharePct": 70,
            "openPerHead": 1, "firstEpisodeExtra": 0, "avoidSimilar": False,
        })
        self.cfg_path = self.work / "project.json"
        self.cfg_path.write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        self.points_path = self.work / "ai_highlight.json"
        self.points_path.write_text(
            json.dumps({"points": make_points()}, ensure_ascii=False), encoding="utf-8")
        self.points_before = self.points_path.read_bytes()

    def tearDown(self):
        self.tmp.cleanup()

    def estimate(self, point_ids):
        argv = ["--work", str(self.work), "--config", str(self.cfg_path), "--estimate"]
        if point_ids is not None:
            argv += ["--point-ids", json.dumps(point_ids, ensure_ascii=False)]
        code = combo_planner.main(argv)
        out = json.loads((self.work / "combo_estimate.json").read_text(encoding="utf-8"))
        return code, out

    def test_filter_keeps_only_target_point(self):
        """两点 fixture:只给 hp_1,组合只来自目标点,钩子点不参与。"""
        code, out = self.estimate(["hp_1"])
        self.assertEqual(code, 0)
        self.assertTrue(out["combos"])
        self.assertEqual({c["pointId"] for c in out["combos"]}, {"hp_1"})
        # 钩子点已被过滤掉,止点只能是高光结束时间的机制级回退
        self.assertTrue(all(c["endType"] == "highlight_fallback" for c in out["combos"]))

    def test_filter_to_hook_only_leaves_no_openings(self):
        """只剩钩子点=没有高光开头,如实给 0 可组合。"""
        code, out = self.estimate(["hk_1"])
        self.assertEqual(code, 0)
        self.assertEqual(out["available"], 0)
        self.assertEqual(out["combos"], [])

    def test_empty_point_ids_is_explicit_empty(self):
        """显式空数组 = 零候选参与组合,绝不回退全部点。"""
        code, out = self.estimate([])
        self.assertEqual(code, 0)
        self.assertEqual(out["available"], 0)
        self.assertEqual(out["combos"], [])

    def test_without_flag_keeps_legacy_all_points(self):
        """未传 --point-ids 与旧行为一致:两点照常成组合。"""
        code, out = self.estimate(None)
        self.assertEqual(code, 0)
        self.assertGreater(out["available"], 0)
        self.assertTrue(out["combos"])

    def test_source_points_file_untouched(self):
        """过滤只在内存:ai_highlight.json 内容与修改时间都不变。"""
        stat_before = self.points_path.stat()
        self.estimate(["hp_1"])
        self.assertEqual(self.points_path.read_bytes(), self.points_before)
        stat_after = self.points_path.stat()
        self.assertEqual((stat_before.st_mtime_ns, stat_before.st_size),
                         (stat_after.st_mtime_ns, stat_after.st_size))

    def test_invalid_point_ids_json_fails_with_readable_error(self):
        argv = ["--work", str(self.work), "--config", str(self.cfg_path),
                "--estimate", "--point-ids", "{bad json"]
        code = combo_planner.main(argv)
        self.assertNotEqual(code, 0)
