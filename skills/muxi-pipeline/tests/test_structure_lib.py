# -*- coding: utf-8 -*-
"""W5.1 爆款结构库：按题材取结构 → 钩子类型序列 + 卡点位置建议；未知题材回落通用结构。"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import structure_lib  # noqa: E402
from structure_lib import (  # noqa: E402
    STRUCTURE_WEIGHT_KEY,
    structure_bias_for,
    structure_for,
    structure_summary,
)


class StructureForTest(unittest.TestCase):
    """按题材取结构：四题材各有钩子类型序列与卡点建议；未知题材回落通用。"""

    def test_four_genres_have_hook_sequence_and_beats(self):
        for genre in ("逆袭", "赘婿", "甜宠", "复仇"):
            s = structure_for(genre)
            self.assertEqual(s["genre"], genre)
            # 钩子类型序列：非空，且都是产线五枚举之一
            self.assertTrue(s["hook_sequence"], genre)
            for h in s["hook_sequence"]:
                self.assertIn(h, structure_lib.HOOK_TYPES)
            # 卡点位置建议：按集数分档，每档给类型 + 理由
            self.assertTrue(s["cliffhanger_beats"], genre)
            for beat in s["cliffhanger_beats"]:
                self.assertIn(beat["at"], ("early", "mid", "late", "finale"))
                self.assertTrue(beat["hook_type"])
                self.assertTrue(beat["why"])
            # 开场黄金 3 秒建议非空
            self.assertTrue(s["opening_advice"])

    def test_unknown_genre_falls_back_to_generic(self):
        s = structure_for("科幻机甲")
        self.assertEqual(s["genre"], "通用")
        self.assertEqual(s, structure_for("通用"))
        self.assertTrue(s["hook_sequence"])
        self.assertTrue(s["cliffhanger_beats"])

    def test_alias_and_blank_map_safely(self):
        # 常见别名/简写也能命中
        self.assertEqual(structure_for("逆袭打脸")["genre"], "逆袭")
        self.assertEqual(structure_for("复仇")["genre"], "复仇")
        # 空/None → 通用
        self.assertEqual(structure_for("")["genre"], "通用")
        self.assertEqual(structure_for(None)["genre"], "通用")

    def test_summary_is_display_friendly(self):
        s = structure_summary("赘婿")
        self.assertEqual(s["genre"], "赘婿")
        # 序列给中文标签，便于 UI 直接展示
        self.assertTrue(all("：" not in h or "→" in h for h in s["hook_flow"]))
        self.assertTrue(s["hook_flow"])
        self.assertTrue(s["beat_lines"])

    def test_bias_scores_preferred_hook_types(self):
        pts = [
            {"point_id": "a", "type": "hook", "hook_type": "reversal", "hook_score": 80},
            {"point_id": "b", "type": "hook", "hook_type": "conflict", "hook_score": 80},
        ]
        bias = structure_bias_for("逆袭", pts)
        self.assertEqual(bias["genre"], "逆袭")
        # 逆袭偏反转/冲突：reversal 加分应高于 conflict
        by_id = {b["point_id"]: b["bias"] for b in bias["scored"]}
        self.assertGreater(by_id["a"], by_id["b"])
        # 同分并列时保持稳定顺序
        self.assertEqual([b["point_id"] for b in bias["scored"]], ["a", "b"])

    def test_bias_handles_missing_or_bad_points(self):
        bias = structure_bias_for("甜宠", [
            {"point_id": "x", "type": "highlight"},          # 非钩子 → bias 0
            {"point_id": "y", "type": "hook", "hook_type": "未知类型"},  # 非法枚举 → 0
            {"point_id": "z", "type": "hook", "hook_type": "emotion", "hook_score": "bad"},
        ])
        scored = {b["point_id"]: b for b in bias["scored"]}
        self.assertEqual(scored["x"]["bias"], 0)
        self.assertEqual(scored["y"]["bias"], 0)
        self.assertEqual(scored["z"]["bias"], 0)  # 非法 hook_score → 0，不抛错

    def test_weight_key_shape_for_combo_config(self):
        key = STRUCTURE_WEIGHT_KEY
        self.assertIsInstance(key, str)
        self.assertTrue(key)


class ComboPlannerBiasTest(unittest.TestCase):
    """combo_planner 可选接结构库偏置：genre 传入时按结构偏好重排同分候选。"""

    def setUp(self):
        import combo_planner
        self.combo_planner = combo_planner

    def _points(self):
        # 同分钩子两枚：reversal（逆袭偏爱） vs emotion（逆袭权重低）
        return [
            {"point_id": "h1", "episode": 1, "start_ms": 0, "end_ms": 200000,
             "type": "highlight", "score": 0.9, "description": "开局",
             "narration_candidates": ["旁白"]},
            {"point_id": "e1", "episode": 2, "start_ms": 130000, "end_ms": 200000,
             "type": "hook", "score": 0.9, "hook_type": "reversal",
             "hook_score": 80, "description": "反转止点"},
            {"point_id": "h2", "episode": 3, "start_ms": 400000, "end_ms": 600000,
             "type": "highlight", "score": 0.9, "description": "次高光",
             "narration_candidates": ["旁白2"]},
            {"point_id": "e2", "episode": 4, "start_ms": 530000, "end_ms": 600000,
             "type": "hook", "score": 0.9, "hook_type": "emotion",
             "hook_score": 80, "description": "情绪止点"},
        ]

    def test_genre_override_reorders_ties(self):
        cfg = dict(self.combo_planner.FALLBACK_CONFIG)
        cfg.update({"customQuantity": 2, "openPerHead": 1, "firstEpisodeExtra": 0,
                    "avoidSimilar": False, "goldenCut": False})
        base = self.combo_planner.build_combos(cfg, self._points())
        biased = self.combo_planner.build_combos(
            cfg, self._points(), genre="逆袭")
        self.assertEqual(base["total"], 2)
        self.assertEqual(biased["total"], 2)
        # 偏置生效：逆袭题材下 reversal 止点组合排第一；无 genre 时不强制该序
        self.assertEqual(biased["combos"][0]["pointId"], "h1")
        self.assertIn("structure", biased)
        self.assertEqual(biased["structure"]["genre"], "逆袭")
        # 结构信息随结果导出，供前端展示
        self.assertTrue(biased["structure"]["hook_flow"])
        # 不传 genre → 无 structure 块（保持旧行为）
        self.assertNotIn("structure", base)

    def test_genre_unknown_falls_back_to_generic_without_warning(self):
        cfg = dict(self.combo_planner.FALLBACK_CONFIG)
        cfg.update({"customQuantity": 1, "openPerHead": 1, "firstEpisodeExtra": 0,
                    "avoidSimilar": False, "goldenCut": False})
        result = self.combo_planner.build_combos(cfg, self._points(), genre="不存在的题材")
        self.assertEqual(result["structure"]["genre"], "通用")
        self.assertEqual(result["total"], 1)


if __name__ == "__main__":
    unittest.main()
