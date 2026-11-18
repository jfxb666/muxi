# -*- coding: utf-8 -*-
"""AI 高光/旁白与组合器的回归测试（纯标准库，无需真实模型或素材）。"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import combo_planner  # noqa: E402
import llm_hooks  # noqa: E402


def make_points(count=30):
    """每集一个高光起点 + 一个落在后 2.5 分钟的钩子止点（跨集连续窗口）。"""
    points = []
    for ep in range(1, count + 1):
        start = ep * 200000
        points.append({
            "point_id": "hp_%d" % ep, "episode": ep, "sub_index": ep,
            "start_ms": start, "end_ms": start + 30000,
            "type": "highlight", "score": 0.8, "description": "第%d集高光" % ep,
            "content": "", "tag": "冲突反转",
            "narration_candidates": ["开场一", "开场二", "开场三"],
            "assigned_narration": "开场一",
        })
        end = start + 150000
        points.append({
            "point_id": "hk_%d" % ep, "episode": ep + 1, "sub_index": 1000 + ep,
            "start_ms": end - 20000, "end_ms": end,
            "type": "hook", "score": 0.8, "description": "第%d集钩子" % ep,
            "content": "", "tag": "", "end_point_reason": "真相将揭",
            "hook_type": "身份悬念",
        })
    return points


class ComboPlannerTest(unittest.TestCase):
    def setUp(self):
        self.cfg = dict(combo_planner.FALLBACK_CONFIG)
        self.cfg.update({"customQuantity": 20, "headRangeEpisodes": 20,
                         "headSharePct": 70, "openPerHead": 1,
                         "firstEpisodeExtra": 0, "avoidSimilar": False})
        self.points = make_points()

    def test_quota_20_by_70pct_gives_14_head(self):
        r = combo_planner.build_combos(self.cfg, self.points)
        self.assertEqual(r["head_quota"], 14)
        self.assertEqual(r["tail_quota"], 6)
        self.assertEqual(r["total"], 20)

    def test_weight_only_constrains_start_episode(self):
        r = combo_planner.build_combos(self.cfg, self.points)
        head = [c for c in r["combos"] if c["startEpisode"] <= 20]
        tail = [c for c in r["combos"] if c["startEpisode"] > 20]
        self.assertEqual(len(head), 14)
        self.assertEqual(len(tail), 6)
        # 止点可跨到起点之后的集（对应「起点 18 集 / 止点 21 集」场景）
        for c in r["combos"]:
            self.assertGreaterEqual(c["endMs"], c["startMs"])
            self.assertGreaterEqual(c["endEpisode"], c["startEpisode"])

    def test_cross_episode_window_example(self):
        cfg = dict(self.cfg, customQuantity=1, headSharePct=0, headRangeEpisodes=17)
        r = combo_planner.build_combos(cfg, self.points)
        self.assertEqual(r["total"], 1)
        combo = r["combos"][0]
        self.assertGreater(combo["startEpisode"], 17)
        self.assertGreater(combo["endEpisode"], combo["startEpisode"])

    def test_duration_range_filters_pairs(self):
        cfg = dict(self.cfg, minTotal=400, maxTotal=500)
        r = combo_planner.build_combos(cfg, self.points)
        self.assertEqual(r["total"], 0)
        self.assertTrue(any("时长区间" in w for w in r["warnings"]))

    def test_over_quota_clamps_with_warning(self):
        cfg = dict(self.cfg, customQuantity=999)
        r = combo_planner.build_combos(cfg, self.points)
        self.assertLessEqual(r["total"], r["available"])
        self.assertTrue(any("夹到上限" in w for w in r["warnings"]))

    def test_max_quantity_mode_uses_all_available(self):
        cfg = dict(self.cfg, quantityMode="max")
        r = combo_planner.build_combos(cfg, self.points)
        self.assertEqual(r["total"], r["available"])

    def test_head_pool_shortage_warns(self):
        cfg = dict(self.cfg, headRangeEpisodes=2, headSharePct=100)
        r = combo_planner.build_combos(cfg, self.points)
        self.assertLessEqual(r["head_quota"], 2)
        self.assertTrue(any("只有" in w for w in r["warnings"]))

    def test_narration_candidates_rotate_within_pool(self):
        """T5:同一开头连出多条时,旁白按候选池轮换,不再三条同文。

        时间多样性约束(回归#4)落地后,同一开头的多条窗口互相重叠恒为
        100%,默认只出一条;轮换游标语义保留在 _narration_of 的 use_no 上,
        作为该约束被放宽时的防线,此处直接单测游标循环。"""
        hp = make_points(1)[0]
        self.assertEqual(combo_planner._narration_of(hp, 0), "开场一")
        self.assertEqual(combo_planner._narration_of(hp, 1), "开场二")
        self.assertEqual(combo_planner._narration_of(hp, 2), "开场三")
        self.assertEqual(combo_planner._narration_of(hp, 3), "开场一")

    def test_same_start_yields_single_combo_by_default(self):
        """同一开头的多条候选窗口互相重叠≈100%,默认多样性下只出一条。"""
        single_hp = make_points(1)[0]
        hooks = []
        for k, extra in enumerate((150000, 160000, 170000), start=1):
            hooks.append({"point_id": "hk_s%d" % k, "episode": 2, "sub_index": 200 + k,
                          "start_ms": single_hp["start_ms"] + extra - 20000,
                          "end_ms": single_hp["start_ms"] + extra,
                          "type": "hook", "score": 0.8, "description": "钩子%d" % k,
                          "content": "", "tag": "", "end_point_reason": "测试",
                          "hook_type": ""})
        cfg = dict(self.cfg, customQuantity=3, headSharePct=100, openPerHead=3)
        r = combo_planner.build_combos(cfg, [single_hp] + hooks)
        self.assertEqual(r["total"], 1)
        self.assertTrue(any("多样性" in w for w in r["warnings"]))

    def test_window_diversity_rejects_overlapping_candidates(self):
        """P0:多条成片不得剪同一段内容(回归#4:600–720s 打包 3–4 条短段)。"""
        cfg = dict(self.cfg, customQuantity=6, headSharePct=0,
                   headRangeEpisodes=40, openPerHead=2)
        points = []
        for ep, base_s in enumerate((600, 640, 680), start=1):
            points.append({"point_id": "hp_c%d" % ep, "episode": ep,
                           "start_ms": base_s * 1000, "end_ms": (base_s + 30) * 1000,
                           "type": "highlight", "score": 0.9, "description": "高光%d" % ep,
                           "content": "", "tag": "", "narration_candidates": [],
                           "assigned_narration": ""})
            points.append({"point_id": "hk_c%d" % ep, "episode": ep,
                           "start_ms": (base_s + 140) * 1000,
                           "end_ms": (base_s + 160) * 1000,
                           "type": "hook", "score": 0.9, "description": "钩子%d" % ep,
                           "content": "", "tag": "", "end_point_reason": "测试",
                           "hook_type": ""})
        r = combo_planner.build_combos(cfg, points)
        combos = r["combos"]
        self.assertLess(len(combos), 6)
        for i in range(len(combos)):
            for j in range(i + 1, len(combos)):
                a, b = combos[i], combos[j]
                inter = min(a["endMs"], b["endMs"]) - max(a["startMs"], b["startMs"])
                if inter <= 0:
                    continue
                mn = min(a["endMs"] - a["startMs"], b["endMs"] - b["startMs"])
                self.assertLessEqual(inter / mn * 100.0, 65.0)
        self.assertTrue(any("多样性" in w for w in r["warnings"]))

    def test_empty_points_returns_actionable_warning(self):
        r = combo_planner.build_combos(self.cfg, [])
        self.assertEqual(r["total"], 0)
        self.assertTrue(r["warnings"])
        self.assertIn("corrections", r)

    def test_corrections_are_seconds_and_match_combos(self):
        r = combo_planner.build_combos(self.cfg, self.points)
        corr = r["corrections"]
        self.assertEqual(len(corr["start_fix"]), r["total"])
        for c in r["combos"]:
            self.assertAlmostEqual(corr["start_fix"][str(c["no"])], c["startMs"] / 1000.0)
            self.assertAlmostEqual(corr["end_fix"][str(c["no"])], c["endMs"] / 1000.0)

    def test_cli_estimate_writes_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            (work / "ai_highlight.json").write_text(
                json.dumps({"points": self.points}, ensure_ascii=False), encoding="utf-8")
            (work / "project.json").write_text(json.dumps(self.cfg), encoding="utf-8")
            rc = combo_planner.main(["--estimate", "--work", str(work),
                                     "--config", str(work / "project.json")])
            self.assertEqual(rc, 0)
            data = json.loads((work / "combo_estimate.json").read_text(encoding="utf-8"))
            self.assertEqual(data["total"], 20)


class LlmHooksTest(unittest.TestCase):
    def test_load_subs_parses_absolute_seconds(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "subs_abs.tsv"
            p.write_text("n\ta\tb\ta_abs\tb_abs\ttext\n"
                         "1\t0.0\t2.5\t0.0\t2.5\t你怎么敢\n"
                         "2\t0.0\t3.0\t90.0\t93.0\t原来如此\n", encoding="utf-8")
            rows = llm_hooks.load_subs(p)
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[1]["episode"], 2)
            self.assertEqual(rows[1]["a_abs"], 90.0)

    def test_model_never_supplies_timecodes(self):
        rows = [{"idx": 7, "episode": 3, "a_abs": 12.5, "b_abs": 15.75,
                 "text": "总裁身份揭露"}]
        raw = [{"sub_index": 7, "type": "highlight", "score": 0.9,
                "description": "身份揭露", "content": "一句台词",
                "narration_candidates": ["甲", "乙", "丙"],
                "start_ms": 999999, "end_ms": 9999999}]
        points = llm_hooks.points_from_model(raw, rows, llm_hooks.FALLBACK_CONFIG)
        self.assertEqual(len(points), 1)
        self.assertEqual(points[0]["start_ms"], 12500)
        self.assertEqual(points[0]["end_ms"], 15750)
        self.assertEqual(points[0]["narration_candidates"], ["甲", "乙", "丙"])

    def test_model_confidence_is_optional_finite_and_clamped(self):
        rows = [{"idx": i, "episode": 1, "a_abs": i * 2.0, "b_abs": i * 2.0 + 1.0,
                 "text": "真实台词"} for i in range(1, 8)]
        raw = [
            {"sub_index": 1, "type": "highlight", "confidence": 0.42},
            {"sub_index": 2, "type": "highlight", "confidence": 1.2},
            {"sub_index": 3, "type": "highlight", "confidence": -0.1},
            {"sub_index": 4, "type": "highlight", "confidence": "0.8"},
            {"sub_index": 5, "type": "highlight", "confidence": True},
            {"sub_index": 6, "type": "highlight", "confidence": float("nan")},
            {"sub_index": 7, "type": "highlight"},
        ]
        points = llm_hooks.points_from_model(raw, rows, llm_hooks.FALLBACK_CONFIG)
        self.assertEqual(points[0]["confidence"], 0.42)
        self.assertEqual(points[1]["confidence"], 1.0)
        self.assertEqual(points[2]["confidence"], 0.0)
        for point in points[3:]:
            self.assertNotIn("confidence", point, "非法/缺省置信度不得伪造")

    def test_rule_candidates_never_fabricate_model_confidence(self):
        rows = [{"idx": 1, "episode": 1, "a_abs": 0.0, "b_abs": 2.0,
                 "text": "你竟然是总裁？等等，先别走"}]
        points = llm_hooks.rule_candidates(rows, llm_hooks.FALLBACK_CONFIG)
        self.assertTrue(points)
        self.assertTrue(all("confidence" not in point for point in points))

    def test_unknown_sub_index_is_dropped(self):
        rows = [{"idx": 1, "episode": 1, "a_abs": 0.0, "b_abs": 1.0, "text": "你好"}]
        self.assertEqual(llm_hooks.points_from_model(
            [{"sub_index": 999, "type": "highlight"}], rows, llm_hooks.FALLBACK_CONFIG), [])

    def test_rule_candidates_are_real_and_have_hook_reason(self):
        rows = [
            {"idx": i, "episode": 1 + i // 5,
             "a_abs": i * 4.0, "b_abs": i * 4.0 + 3.0,
             "text": t}
            for i, t in enumerate([
                "你竟然是总裁？", "等等，先别走", "原来真相是这样",
                "公司破产了！", "你以为这就完了？", "明天再来",
                "身份终于揭穿", "谁知门开了", "打脸来得太快", "来不及了",
            ])
        ]
        points = llm_hooks.rule_candidates(rows, llm_hooks.FALLBACK_CONFIG)
        self.assertTrue(points)
        hooks = [p for p in points if p["type"] == "hook"]
        self.assertTrue(hooks)
        self.assertTrue(all(p["end_point_reason"] for p in hooks))
        self.assertTrue(all(p["start_ms"] < p["end_ms"] for p in points))

    def test_parse_json_tolerates_markdown_fence(self):
        data = llm_hooks.parse_json_content('```json\n{"points":[{"sub_index":1}]}\n```')
        self.assertEqual(data["points"][0]["sub_index"], 1)

    def test_end_to_end_without_api_key_falls_back(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            (work / "subs_abs.tsv").write_text(
                "n\ta\tb\ta_abs\tb_abs\ttext\n"
                + "".join("1\t0\t3\t%d\t%d\t%s\n" % (i * 5, i * 5 + 3, t)
                          for i, t in enumerate([
                              "你竟然是总裁？", "等等先别走", "原来真相是这样",
                              "公司破产了！", "你以为这就完了？", "明天再来",
                          ])), encoding="utf-8")
            (work / "project.json").write_text(json.dumps({
                "llmEnabled": True, "llmProvider": "api",
                "llmBaseUrl": "https://api.openai.com/v1", "llmModel": "test-model",
                "llmTimeoutMs": 1000, "withNarration": True,
            }), encoding="utf-8")
            old = os.environ.pop("MUXI_LLM_API_KEY", None)
            try:
                rc = llm_hooks.main(["--work", str(work), "--config", str(work / "project.json")])
            finally:
                if old is not None:
                    os.environ["MUXI_LLM_API_KEY"] = old
            self.assertEqual(rc, 0, "无 Key 也必须 exit 0，不阻断产线")
            status = json.loads((work / "ai_status.json").read_text(encoding="utf-8"))
            self.assertFalse(status["used"])
            self.assertIn("未使用 LLM", status["reason"])
            pts = json.loads((work / "ai_highlight.json").read_text(encoding="utf-8"))["points"]
            self.assertTrue(pts, "降级必须产出真实规则候选，不能是空占位")
            self.assertTrue((work / "ai_narration.json").exists())


class HookChainTest(unittest.TestCase):
    """W2.2 钩子链 v1:事件链文本→五类枚举+0-100 强度分+理由;坏 JSON 重试 1 次;
    无 key/超时→规则兜底(开场冲突词保底 ≥70 分)。"""

    def test_classify_conflict_word_scores_at_least_70(self):
        htype, score, reason = llm_hooks.classify_hook("你凭什么开除我？我可是总监！")
        self.assertEqual(htype, "conflict")
        self.assertGreaterEqual(score, 70)
        self.assertTrue(reason)

    def test_classify_maps_each_category(self):
        cases = {
            "suspense": "等等，你先别走，还没完",
            "reversal": "原来你才是真正的董事长",
            "emotion": "对不起，我恨你，我不会原谅你",
        }
        for want, text in cases.items():
            htype, score, reason = llm_hooks.classify_hook(text)
            self.assertEqual(htype, want, text)
            self.assertTrue(0 <= score <= 100)
            self.assertTrue(reason)

    def test_classify_default_is_suspense(self):
        htype, score, _reason = llm_hooks.classify_hook("今天天气不错")
        self.assertEqual(htype, "suspense")
        self.assertTrue(0 <= score <= 100)

    def test_rule_candidates_hooks_carry_enum_score_reason(self):
        rows = [
            {"idx": i, "episode": 1 + i // 5, "a_abs": i * 4.0, "b_abs": i * 4.0 + 3.0,
             "text": t}
            for i, t in enumerate([
                "你竟然是总裁？", "等等，先别走", "原来真相是这样",
                "公司破产了！", "你以为这就完了？", "明天再来",
                "身份终于揭穿", "谁知门开了", "打脸来得太快", "来不及了",
            ])
        ]
        hooks = [p for p in llm_hooks.rule_candidates(rows, llm_hooks.FALLBACK_CONFIG)
                 if p["type"] == "hook"]
        self.assertTrue(hooks)
        for p in hooks:
            self.assertIn(p["hook_type"], llm_hooks.HOOK_TYPE_ENUM)
            self.assertTrue(0 <= p["hook_score"] <= 100)
            self.assertTrue(p["reason"])

    def test_points_from_model_keeps_hook_fields(self):
        rows = [{"idx": 7, "episode": 3, "a_abs": 12.5, "b_abs": 15.75, "text": "真相即将揭晓"}]
        raw = [{"sub_index": 7, "type": "hook", "score": 0.88,
                "end_point_reason": "真相将揭", "hook_type": "suspense",
                "hook_score": 86, "reason": "在揭晓前一刻切断"}]
        pts = llm_hooks.points_from_model(raw, rows, llm_hooks.FALLBACK_CONFIG)
        self.assertEqual(len(pts), 1)
        self.assertEqual(pts[0]["hook_type"], "suspense")
        self.assertEqual(pts[0]["hook_score"], 86)
        self.assertEqual(pts[0]["reason"], "在揭晓前一刻切断")

    def test_points_from_model_normalizes_hook_payload(self):
        """自由文本 hook_type 映射枚举;0-1 小数 hook_score 放大到 0-100;缺省从 score 推导。"""
        rows = [{"idx": 7, "episode": 3, "a_abs": 12.5, "b_abs": 15.75, "text": "真相即将揭晓"}]
        raw = [{"sub_index": 7, "type": "hook", "score": 0.8,
                "hook_type": "身份悬念", "hook_score": 0.9}]
        pts = llm_hooks.points_from_model(raw, rows, llm_hooks.FALLBACK_CONFIG)
        self.assertEqual(pts[0]["hook_type"], "suspense")
        self.assertEqual(pts[0]["hook_score"], 90)
        raw2 = [{"sub_index": 7, "type": "hook", "score": 0.8}]
        pts2 = llm_hooks.points_from_model(raw2, rows, llm_hooks.FALLBACK_CONFIG)
        self.assertEqual(pts2[0]["hook_score"], 80, "缺 hook_score 时从 0-1 score 推导")

    def test_points_from_model_falls_back_to_text_classification(self):
        rows = [{"idx": 7, "episode": 3, "a_abs": 12.5, "b_abs": 15.75, "text": "你凭什么开除我"}]
        raw = [{"sub_index": 7, "type": "hook", "score": 0.8, "hook_type": "完全乱写的类型"}]
        pts = llm_hooks.points_from_model(raw, rows, llm_hooks.FALLBACK_CONFIG)
        self.assertEqual(pts[0]["hook_type"], "conflict")
        self.assertGreaterEqual(pts[0]["hook_score"], 70)

    def test_hook_prompt_requests_enum_score_reason(self):
        _sys, user = llm_hooks.make_prompt(
            [{"idx": 1, "episode": 1, "a_abs": 0.0, "b_abs": 2.0, "text": "测试"}],
            llm_hooks.FALLBACK_CONFIG)
        for token in ("hook_type", "hook_score", "reason",
                      "conflict", "reversal", "suspense", "emotion", "spectacle"):
            self.assertIn(token, user)

    def test_bad_json_retries_once_then_accepts_second(self):
        calls = {"n": 0}

        def fake_call(cfg, system, user, json_format=True):
            calls["n"] += 1
            if calls["n"] == 1:
                raise ValueError("模型返回不是合法 JSON")
            return {"points": [{"sub_index": 0, "type": "hook", "score": 0.9,
                                "hook_type": "suspense", "hook_score": 88, "reason": "r"}]}

        orig = llm_hooks.call_api
        llm_hooks.call_api = fake_call
        try:
            raw = llm_hooks.call_api_with_retry({}, "s", "u")
        finally:
            llm_hooks.call_api = orig
        self.assertEqual(calls["n"], 2, "坏 JSON 必须恰好重试 1 次")
        self.assertEqual(raw["points"][0]["hook_score"], 88)

    def test_bad_json_twice_raises_for_batch_fallback(self):
        calls = {"n": 0}

        def fake_call(cfg, system, user, json_format=True):
            calls["n"] += 1
            raise ValueError("模型返回不是合法 JSON")

        orig = llm_hooks.call_api
        llm_hooks.call_api = fake_call
        try:
            with self.assertRaises(RuntimeError) as ctx:
                llm_hooks.call_api_with_retry({}, "s", "u")
        finally:
            llm_hooks.call_api = orig
        self.assertEqual(calls["n"], 2)
        self.assertIn("重试仍失败", str(ctx.exception))

    def test_failed_batch_falls_back_to_rule_candidates(self):
        """一批超时另一批成功:失败批的集回退规则候选,成功批照常出 AI 点。"""
        work_lines = [
            (1, "等等，你先别走"), (1, "怎么可能是我"),
            (2, "你竟然是总裁"), (2, "原来真相是这样"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            (work / "subs_abs.tsv").write_text(
                "n\ta\tb\ta_abs\tb_abs\ttext\n"
                + "".join("%d\t0\t3\t%d\t%d\t%s\n" % (ep, i * 5, i * 5 + 3, t)
                          for i, (ep, t) in enumerate(work_lines)), encoding="utf-8")
            (work / "project.json").write_text(json.dumps({
                "llmEnabled": True, "llmProvider": "api",
                "llmBaseUrl": "https://api.openai.com/v1", "llmModel": "test-model",
                "llmTimeoutMs": 1000, "llmBatchEpisodes": 1, "withNarration": False,
            }), encoding="utf-8")

            def fake_call(cfg, system, user, json_format=True):
                if "第1集" in user:
                    raise RuntimeError("模拟超时")
                return {"points": [{"sub_index": 2, "type": "hook", "score": 0.9,
                                    "end_point_reason": "测试", "hook_type": "reversal",
                                    "hook_score": 91, "reason": "模型理由"}]}

            orig = llm_hooks.call_api
            llm_hooks.call_api = fake_call
            try:
                rc = llm_hooks.main(["--work", str(work),
                                     "--config", str(work / "project.json")])
            finally:
                llm_hooks.call_api = orig
            self.assertEqual(rc, 0)
            status = json.loads((work / "ai_status.json").read_text(encoding="utf-8"))
            self.assertTrue(status["used"])
            pts = json.loads((work / "ai_highlight.json").read_text(encoding="utf-8"))["points"]
            rule_hooks = [p for p in pts if p["type"] == "hook" and p["point_id"].startswith("hk_rule")]
            ai_hooks = [p for p in pts if p["type"] == "hook" and p["point_id"].startswith("hk_")]
            self.assertTrue(rule_hooks, "失败批(第1集)必须回退规则候选")
            self.assertTrue(all(p["hook_type"] in llm_hooks.HOOK_TYPE_ENUM for p in rule_hooks))
            self.assertTrue(any(p["point_id"] == "hk_2" for p in ai_hooks), "成功批保留 AI 点")
            self.assertTrue(all("reason" in p for p in pts))


if __name__ == "__main__":
    unittest.main()
