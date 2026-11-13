# -*- coding: utf-8 -*-
"""组合预估临时参数覆盖：不落盘、白名单生效、未知键被忽略并提示。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import combo_planner  # noqa: E402


def make_points(count=6):
    points = []
    for ep in range(1, count + 1):
        start = ep * 200000
        points.append({
            "point_id": "hp_%d" % ep, "episode": ep,
            "start_ms": start, "end_ms": start + 30000,
            "type": "highlight", "score": 0.8, "description": "高光",
            "narration_candidates": ["一", "二", "三"],
        })
        end = start + 150000
        points.append({
            "point_id": "hk_%d" % ep, "episode": ep + 1,
            "start_ms": end - 20000, "end_ms": end,
            "type": "hook", "score": 0.8, "description": "钩子",
        })
    return points


class OverrideTest(unittest.TestCase):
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
        (self.work / "ai_highlight.json").write_text(
            json.dumps({"points": make_points()}, ensure_ascii=False), encoding="utf-8")
        self.before = self.cfg_path.read_text(encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def estimate(self, override):
        code = combo_planner.main([
            "--work", str(self.work), "--config", str(self.cfg_path),
            "--estimate", "--override", json.dumps(override, ensure_ascii=False),
        ])
        out = json.loads((self.work / "combo_estimate.json").read_text(encoding="utf-8"))
        return code, out

    def test_override_changes_total_without_writing_config(self):
        code, out = self.estimate({"customQuantity": 1})
        self.assertEqual(code, 0)
        self.assertEqual(out["total"], 1)
        self.assertEqual(self.cfg_path.read_text(encoding="utf-8"), self.before)

    def test_estimate_write_is_atomic(self):
        """评审 Major:combo_estimate.json 必须原子写——写失败旧文件原样保留,不留 .tmp。"""
        code, out = self.estimate({})
        self.assertEqual(code, 0)
        before = (self.work / "combo_estimate.json").read_text(encoding="utf-8")
        self.assertEqual([p.name for p in self.work.iterdir()
                          if p.name.startswith(".combo_estimate-")], [])
        with mock.patch.object(combo_planner.json, "dump", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.estimate({})
        self.assertEqual(
            (self.work / "combo_estimate.json").read_text(encoding="utf-8"), before)
        self.assertEqual([p.name for p in self.work.iterdir()
                          if p.name.startswith(".combo_estimate-")], [])

    def test_unknown_key_ignored_and_warned(self):
        code, out = self.estimate({"evilKey": 999})
        self.assertEqual(code, 0)
        self.assertTrue(any("evilKey" in w for w in out["warnings"]))
        self.assertEqual(self.cfg_path.read_text(encoding="utf-8"), self.before)

    def test_timeline_count_alias_really_changes_total(self):
        """评审 Major 2：成片数量是 UI 一等参数，覆盖后必须真的影响预估。"""
        code, out = self.estimate({"timelineCount": 2})
        self.assertEqual(code, 0)
        self.assertEqual(out["total"], 2)
        self.assertEqual(self.cfg_path.read_text(encoding="utf-8"), self.before)

    def test_unsupported_prefer_mode_is_reported_not_silently_accepted(self):
        """评审 Major 2：不支持的键不能假生效，要明确提示 UI。"""
        code, out = self.estimate({"preferMode": "rich"})
        self.assertEqual(code, 0)
        self.assertTrue(any("preferMode" in w for w in out["warnings"]))
        self.assertEqual(self.cfg_path.read_text(encoding="utf-8"), self.before)

    def test_invalid_enum_value_ignored_with_warning(self):
        """评审 Minor 8：枚举值不合法不能悄悄进 cfg。"""
        code, out = self.estimate({"quantityMode": "not-a-mode"})
        self.assertEqual(code, 0)
        self.assertTrue(any("quantityMode" in w for w in out["warnings"]))

    def test_invalid_enum_does_not_change_total(self):
        """回归加固：非法枚举除了提示，也不能改变预估结果。"""
        _, base = self.estimate({})
        _, bad = self.estimate({"quantityMode": "not-a-mode"})
        self.assertEqual(bad["total"], base["total"])

    def test_timeline_count_overrides_max_mode(self):
        """回归加固：配置里 quantityMode=max 时，timelineCount 覆盖仍应强制 custom 生效。"""
        cfg = json.loads(self.cfg_path.read_text(encoding="utf-8"))
        cfg["quantityMode"] = "max"
        self.cfg_path.write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        self.before = self.cfg_path.read_text(encoding="utf-8")
        code, out = self.estimate({"timelineCount": 2})
        self.assertEqual(code, 0)
        self.assertEqual(out["total"], 2)
        self.assertEqual(self.cfg_path.read_text(encoding="utf-8"), self.before)


if __name__ == "__main__":
    unittest.main()
