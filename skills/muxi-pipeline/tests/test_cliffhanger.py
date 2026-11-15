# -*- coding: utf-8 -*-
"""W2.5 悬念卡点结尾 v1:规则版断点收尾(cliffhanger)回归测试。

口径(计划 W2.5):
  * 事件链含「未解决冲突」钩子点(hook_type=conflict 或 end_point_reason/
    description 命中未解决冲突词) → 该钩子作为止点时,成片结尾卡点在其
    start 前 1–2 秒(默认 1.5s),combo 带 endingHook 标记与秒偏移;
  * 无标注 → 保持旧行为(end = 钩子点 end_ms,不产 endingHook);
  * 卡点秒必须夹在 [0, 钩子时长) 内,不产生负窗口/零窗口;
  * endHookScore/startHookScore 随组合透传(W2.4 梯队真实数据源)。
纯标准库,不依赖真实模型或素材。
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import combo_planner  # noqa: E402


def make_cliff_points():
    """两集素材:ep1 高光起点 + ep2 未解决冲突钩子止点(窗口约 150s)。"""
    return [
        {
            "point_id": "hp_1", "episode": 1, "start_ms": 200000,
            "end_ms": 230000, "type": "highlight", "score": 0.8,
            "description": "第1集高光", "content": "", "tag": "冲突反转",
            "narration_candidates": ["开场一"], "assigned_narration": "开场一",
        },
        {
            "point_id": "hk_1", "episode": 2, "start_ms": 330000,
            "end_ms": 350000, "type": "hook", "score": 0.9,
            "description": "女主质问未获回答", "content": "",
            "tag": "", "end_point_reason": "冲突未解决，双方僵持",
            "hook_type": "conflict", "hook_score": 88,
        },
    ]


def make_plain_points():
    """对照:同一形状,但钩子无任何未解决冲突标注(suspense 钩子)。"""
    points = make_cliff_points()
    points[1].update({
        "description": "下一幕前的悬念",
        "end_point_reason": "真相将揭",
        "hook_type": "suspense",
        "hook_score": 80,
    })
    return points


CLIFF_MS = 350000 - 330000  # 钩子 span 20s


class CliffhangerRuleTest(unittest.TestCase):
    def setUp(self):
        self.cfg = dict(combo_planner.FALLBACK_CONFIG)
        self.cfg.update({"customQuantity": 1, "headSharePct": 100,
                         "headRangeEpisodes": 1, "openPerHead": 1,
                         "firstEpisodeExtra": 0, "avoidSimilar": False})

    def _one_combo(self, points):
        r = combo_planner.build_combos(self.cfg, points)
        self.assertEqual(r["total"], 1)
        return r["combos"][0]

    def test_unresolved_conflict_clips_ending_before_hook_point_end(self):
        combo = self._one_combo(make_cliff_points())
        self.assertTrue(combo.get("endingHook"), "未解决冲突止点必须标记 endingHook")
        self.assertEqual(combo["endingHook"], "conflict")
        # 卡点在钩子点收束前 1.5s(默认):350000 - 1500 = 348500
        self.assertEqual(combo["endMs"], 350000 - 1500)
        # end_fix 同步卡点(产线修正以组合 endMs 为准)
        plan = combo_planner.build_combos(self.cfg, make_cliff_points())
        self.assertAlmostEqual(
            plan["corrections"]["end_fix"]["1"], (350000 - 1500) / 1000.0)

    def test_cliff_offset_within_one_to_two_seconds(self):
        combo = self._one_combo(make_cliff_points())
        clip = 350000 - combo["endMs"]
        self.assertGreaterEqual(clip, 1000)
        self.assertLessEqual(clip, 2000)

    def test_clamped_when_hook_span_shorter_than_offset(self):
        """钩子 span 1s < 1.5s+0.5s:卡点钳到留 0.5s 钩子画面(349500),不产生零窗口。"""
        points = make_cliff_points()
        points[1]["start_ms"] = 349000
        points[1]["end_ms"] = 350000
        combo = self._one_combo(points)
        self.assertEqual(combo["endMs"], 349500)
        self.assertTrue(combo.get("endingHook"))

    def test_no_annotation_keeps_old_behavior(self):
        combo = self._one_combo(make_plain_points())
        self.assertIsNone(combo.get("endingHook"))
        self.assertEqual(combo["endMs"], 350000)

    def test_cliffhanger_marker_in_chinese_reason_counts(self):
        """自由文本标注(历史数据):end_point_reason/description 命中也算。"""
        points = make_plain_points()
        points[1]["hook_type"] = ""
        points[1]["end_point_reason"] = "冲突没有解决，留到下一集"
        combo = self._one_combo(points)
        self.assertEqual(combo.get("endingHook"), "conflict")
        self.assertEqual(combo["endMs"], 350000 - 1500)

    def test_hook_scores_pass_through_for_tiers(self):
        """W2.4 缺口:组合透传 endHookScore/startHookScore,梯队有真实数据源。"""
        combo = self._one_combo(make_cliff_points())
        self.assertEqual(combo.get("endHookScore"), 88)
        self.assertIsNone(combo.get("startHookScore"))  # 开头是高光,无钩子分

    def test_estimate_and_plan_emit_ending_hook(self):
        import json
        import tempfile
        from pathlib import Path as P
        with tempfile.TemporaryDirectory() as td:
            work = P(td)
            (work / "ai_highlight.json").write_text(
                json.dumps({"points": make_cliff_points()}, ensure_ascii=False),
                encoding="utf-8")
            rc = combo_planner.main(["--work", str(work), "--estimate", "--plan"])
            self.assertEqual(rc, 0)
            est = json.loads((work / "combo_estimate.json").read_text(encoding="utf-8"))
            self.assertEqual(est["combos"][0].get("endingHook"), "conflict")
            plan = json.loads((work / "combo_plan.json").read_text(encoding="utf-8"))
            self.assertEqual(plan["combos"][0].get("endingHook"), "conflict")


if __name__ == "__main__":
    unittest.main()
