# -*- coding: utf-8 -*-
"""W5.2 评分模型数据化：题材 × 钩子类型权重随回流数据拟合进化。

口径（计划 W5.2，失败测试先行）：
  * 给回流样本 → 拟合「题材×钩子类型」权重表并落盘（<workDir>/perf/structure_weights.json）；
  * 无样本用默认权重（= 结构库先验 hook_weight_of，乘数退化为 1.0）；
  * 评分 = 规则分 × 权重；权重随回流自动更新（贝叶斯平均向 1.0 收缩，本机拟合不上云）；
  * 验收：积累 ≥20 条回流后，评分排序与真实消耗（CTR）正相关。
纯标准库，不依赖真实模型或素材。
"""
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import llm_hooks  # noqa: E402
import weight_model  # noqa: E402
from structure_lib import STRUCTURE_WEIGHT_KEY, hook_weight_of  # noqa: E402


def hook_point(point_id, hook_type, rule_score, description=""):
    return {
        "point_id": point_id, "episode": 1, "sub_index": 1,
        "start_ms": 0, "end_ms": 3000, "type": "hook", "score": 0.8,
        "description": description, "content": "", "tag": "",
        "end_point_reason": "真相将揭", "hook_type": hook_type,
        "hook_score": rule_score, "reason": "测试",
    }


def perf_row(name, spend, ctr, conversions=5):
    return {"name": name, "spend": spend, "ctr": ctr, "conversions": conversions}


def pearson(xs, ys):
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    vx = sum((x - mx) ** 2 for x in xs)
    vy = sum((y - my) ** 2 for y in ys)
    return cov / math.sqrt(vx * vy)


class FitWeightTableTest(unittest.TestCase):
    """回流样本 → 题材×钩子类型权重表；无样本退化为结构先验。"""

    def test_no_samples_use_default_prior_weights(self):
        """无样本用默认权重：乘数 1.0，权重 = 结构库先验。"""
        table = weight_model.fit_weight_table("逆袭", [])
        self.assertEqual(table["genre"], "逆袭")
        self.assertEqual(table["samples"], 0)
        for ht in weight_model.HOOK_TYPES:
            self.assertAlmostEqual(table["weights"][ht], hook_weight_of("逆袭", ht))
            self.assertAlmostEqual(table["perHook"][ht]["mult"], 1.0)
            self.assertEqual(table["perHook"][ht]["samples"], 0)
        self.assertEqual(table["key"], STRUCTURE_WEIGHT_KEY)

    def test_fit_boosts_high_ctr_type_and_damps_low_ctr_type(self):
        """高 CTR 钩子类型权重上浮（越过先验）、低 CTR 下压。"""
        samples = []
        for i in range(12):
            samples.append({"hook_type": "reversal", "ctr": 3.0, "spend": 200,
                            "point_id": "r%d" % i, "name": "r%d" % i})
            samples.append({"hook_type": "emotion", "ctr": 0.3, "spend": 200,
                            "point_id": "e%d" % i, "name": "e%d" % i})
        table = weight_model.fit_weight_table("逆袭", samples)
        self.assertEqual(table["samples"], 24)
        w = table["weights"]
        self.assertGreater(w["reversal"], hook_weight_of("逆袭", "reversal"))
        self.assertLess(w["emotion"], hook_weight_of("逆袭", "emotion"))
        self.assertGreater(w["reversal"], w["emotion"])
        # 乘数方向正确：reversal > 1 > emotion
        self.assertGreater(table["perHook"]["reversal"]["mult"], 1.0)
        self.assertLess(table["perHook"]["emotion"]["mult"], 1.0)

    def test_small_samples_shrink_toward_prior(self):
        """贝叶斯收缩：小消耗样本几乎不动先验（不冒进）。"""
        samples = [{"hook_type": "suspense", "ctr": 3.0, "spend": 10,
                    "point_id": "s1", "name": "s1"}]
        table = weight_model.fit_weight_table("逆袭", samples)
        prior = hook_weight_of("逆袭", "suspense")  # 0.6
        self.assertLess(abs(table["weights"]["suspense"] - prior), 0.05)

    def test_unknown_genre_resolves_to_generic_prior(self):
        table = weight_model.fit_weight_table("科幻机甲", [])
        self.assertEqual(table["genre"], "通用")
        self.assertAlmostEqual(table["weights"]["conflict"], hook_weight_of("通用", "conflict"))

    def test_weights_clamped_to_sane_bounds(self):
        """CTR 异常值(刷量/极低)被单样本钳位 + 最终权重钳位双重约束。"""
        samples = [{"hook_type": "spectacle", "ctr": 99.0, "spend": 100000,
                    "point_id": "x1", "name": "x1"}]
        table = weight_model.fit_weight_table("逆袭", samples)
        self.assertLessEqual(table["weights"]["spectacle"], weight_model.WEIGHT_MAX)
        low = [{"hook_type": "spectacle", "ctr": 0.01, "spend": 100000,
                "point_id": "x2", "name": "x2"}]
        table2 = weight_model.fit_weight_table("逆袭", low)
        self.assertGreaterEqual(table2["weights"]["spectacle"], weight_model.WEIGHT_MIN)


class CollectSamplesTest(unittest.TestCase):
    """钩子点 × 回流行按素材名匹配（与前端 perfForPoint 同口径）。"""

    def test_match_by_mutual_includes_and_episode_strip(self):
        points = [
            hook_point("a", "reversal", 80, "E01_雨夜追凶 的开场反转"),
            hook_point("b", "emotion", 70, "天台对峙 情绪爆点"),
        ]
        rows = [perf_row("E01_雨夜追凶", 500, 3.0), perf_row("天台对峙2", 900, 0.5)]
        samples = weight_model.collect_samples(points, rows)
        by_type = {s["hook_type"]: s for s in samples}
        self.assertEqual(by_type["reversal"]["spend"], 500)
        # 剥集号/尾缀后按核心词命中：天台对峙2 → 天台对峙
        self.assertEqual(by_type["emotion"]["spend"], 900)

    def test_bad_rows_and_non_hook_points_skipped(self):
        points = [
            hook_point("a", "reversal", 80, "雨夜追凶"),
            hook_point("b", "未知类型", 80, "雨夜追凶"),
            {"point_id": "hl", "type": "highlight", "description": "雨夜追凶", "hook_score": 90},
        ]
        rows = [
            perf_row("雨夜追凶", 500, 0),      # CTR 非法 → 不计
            perf_row("雨夜追凶", 0, 3.0),      # 消耗 0 → 不计
            perf_row("雨夜追凶", 400, 2.0),    # 唯一有效样本
        ]
        samples = weight_model.collect_samples(points, rows)
        self.assertEqual(len(samples), 1)
        self.assertEqual(samples[0]["hook_type"], "reversal")
        self.assertEqual(samples[0]["spend"], 400)

    def test_multiple_hits_take_highest_spend(self):
        points = [hook_point("a", "reversal", 80, "雨夜追凶")]
        rows = [perf_row("E01_雨夜追凶", 100, 1.0), perf_row("雨夜追凶2", 900, 4.0)]
        samples = weight_model.collect_samples(points, rows)
        self.assertEqual(len(samples), 1)
        self.assertEqual(samples[0]["spend"], 900)
        self.assertEqual(samples[0]["ctr"], 4.0)


class WeightedScoreTest(unittest.TestCase):
    """评分 = 规则分 × 权重，钳位 0-100。"""

    def test_weighted_hook_score(self):
        self.assertEqual(weight_model.weighted_hook_score(80, 1.0), 80)
        self.assertEqual(weight_model.weighted_hook_score(80, 0.5), 40)
        self.assertEqual(weight_model.weighted_hook_score(80, 1.5), 100)  # 120 → 钳 100
        self.assertEqual(weight_model.weighted_hook_score(0, 2.0), 0)

    def test_weighted_hook_score_bad_inputs(self):
        self.assertEqual(weight_model.weighted_hook_score(None, 1.0), 0)
        self.assertEqual(weight_model.weighted_hook_score("bad", 1.0), 0)
        self.assertEqual(weight_model.weighted_hook_score(80, None), 80)   # 坏权重按 1.0
        self.assertEqual(weight_model.weighted_hook_score(80, -3), 80)
        self.assertEqual(weight_model.weighted_hook_score(-5, 1.0), 0)


class PersistTest(unittest.TestCase):
    """权重表落盘 <workDir>/perf/structure_weights.json；坏文件如实返回 None。"""

    def test_save_and_load_roundtrip(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            table = weight_model.fit_weight_table("甜宠", [])
            path = weight_model.save_weight_table(work, table)
            self.assertEqual(path, weight_model.weights_path(work))
            self.assertTrue(path.exists())
            loaded = weight_model.load_weight_table(work)
            self.assertEqual(loaded["weights"], table["weights"])
            self.assertEqual(loaded["genre"], "甜宠")

    def test_load_missing_or_corrupt_returns_none(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            self.assertIsNone(weight_model.load_weight_table(work))
            (weight_model.weights_path(work)).parent.mkdir(parents=True, exist_ok=True)
            (weight_model.weights_path(work)).write_text("{broken", encoding="utf-8")
            self.assertIsNone(weight_model.load_weight_table(work))


class ApplyWeightModelTest(unittest.TestCase):
    """分析收尾拟合 + 烘焙：钩子点就地获得 hook_weight / hook_score_weighted。"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name)
        self.cfg = {"genre": "逆袭"}

    def tearDown(self):
        self.tmp.cleanup()

    def test_apply_bakes_weighted_scores_and_persists_table(self):
        points = [
            hook_point("a", "reversal", 80, "E01_雨夜追凶 反转"),
            hook_point("b", "emotion", 80, "天台对峙 情绪"),
            {"point_id": "hl", "type": "highlight", "score": 0.9, "description": "高光", "hook_score": 95},
        ]
        perf_dir = self.work / "perf"
        perf_dir.mkdir(parents=True)
        (perf_dir / "perf.json").write_text(json.dumps({
            "platform": "巨量", "rows": [
                perf_row("E01_雨夜追凶", 1000, 4.5, 30),
                perf_row("天台对峙", 1000, 0.3, 1),
            ],
        }, ensure_ascii=False), encoding="utf-8")

        table = weight_model.apply_weight_model(self.work, self.cfg, points)

        self.assertIsNotNone(table)
        self.assertEqual(table["samples"], 2)
        self.assertGreater(table["weights"]["reversal"], table["weights"]["emotion"])
        # 钩子点烘焙加权分；高光点不动
        self.assertEqual(points[0]["hook_score_weighted"],
                         weight_model.weighted_hook_score(80, table["weights"]["reversal"]))
        self.assertEqual(points[1]["hook_score_weighted"],
                         weight_model.weighted_hook_score(80, table["weights"]["emotion"]))
        self.assertNotIn("hook_score_weighted", points[2])
        self.assertNotIn("hook_weight", points[2])
        # 落盘可回读
        loaded = weight_model.load_weight_table(self.work)
        self.assertEqual(loaded["weights"], table["weights"])

    def test_apply_without_samples_uses_prior_weights(self):
        """无回流样本 → 默认权重（结构先验）仍生效（评分 = 规则分 × 先验）。"""
        points = [hook_point("a", "reversal", 80, "任意")]
        table = weight_model.apply_weight_model(self.work, self.cfg, points)
        self.assertEqual(table["samples"], 0)
        self.assertAlmostEqual(points[0]["hook_weight"], hook_weight_of("逆袭", "reversal"))
        self.assertEqual(points[0]["hook_score_weighted"],
                         weight_model.weighted_hook_score(80, hook_weight_of("逆袭", "reversal")))

    def test_apply_skips_when_genre_blank(self):
        """genre 未指定（auto/空）→ 不加权不落盘（与 W5.1 偏置激活口径一致）。"""
        points = [hook_point("a", "reversal", 80, "任意")]
        for cfg in ({"genre": ""}, {"genre": "auto"}, {}, None):
            self.assertIsNone(weight_model.apply_weight_model(self.work, cfg, points))
            self.assertNotIn("hook_score_weighted", points[0])
        self.assertFalse(weight_model.weights_path(self.work).exists())

    def test_apply_refits_from_latest_perf(self):
        """权重随回流自动更新：换一份报表重跑 → 权重表整体重算（幂等、不累加漂移）。"""
        points = [hook_point("a", "reversal", 80, "雨夜追凶")]
        perf_dir = self.work / "perf"
        perf_dir.mkdir(parents=True)
        (perf_dir / "perf.json").write_text(json.dumps(
            {"rows": [perf_row("雨夜追凶", 50, 3.0)]}), encoding="utf-8")
        first = weight_model.apply_weight_model(self.work, self.cfg, points)
        small = first["weights"]["reversal"]
        (perf_dir / "perf.json").write_text(json.dumps(
            {"rows": [perf_row("雨夜追凶", 5000, 3.0)]}), encoding="utf-8")
        second = weight_model.apply_weight_model(self.work, self.cfg, points)
        # 同样的 CTR、消耗变大 → 更信数据 → 乘数更远离 1.0
        self.assertGreater(second["weights"]["reversal"], small)
        self.assertEqual(second["samples"], 1)

    def test_apply_with_corrupt_perf_file_falls_back_to_prior(self):
        points = [hook_point("a", "suspense", 70, "任意")]
        (self.work / "perf").mkdir(parents=True)
        (self.work / "perf" / "perf.json").write_text("not json", encoding="utf-8")
        table = weight_model.apply_weight_model(self.work, self.cfg, points)
        self.assertEqual(table["samples"], 0)
        self.assertAlmostEqual(points[0]["hook_weight"], hook_weight_of("逆袭", "suspense"))


class LlmHooksIntegrationTest(unittest.TestCase):
    """llm_hooks 收尾接线：规则路径产出的钩子点也带加权分；ai_status 记录拟合摘要。"""

    def test_main_rule_path_bakes_weighted_scores(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            lines = ["你竟然是总裁？", "等等，先别走", "原来真相是这样", "公司破产了！",
                     "你以为这就完了？", "明天再来", "身份终于揭穿", "谁知门开了",
                     "打脸来得太快", "来不及了"]
            (work / "subs_abs.tsv").write_text(
                "n\ta\tb\ta_abs\tb_abs\ttext\n"
                + "".join("1\t0\t3\t%d\t%d\t%s\n" % (i * 5, i * 5 + 3, t)
                          for i, t in enumerate(lines)), encoding="utf-8")
            cfg_path = work / "project.json"
            cfg_path.write_text(json.dumps({"llmEnabled": False, "genre": "逆袭"}),
                                encoding="utf-8")
            rc = llm_hooks.main(["--work", str(work), "--config", str(cfg_path)])
            self.assertEqual(rc, 0)

            highlight = json.loads((work / "ai_highlight.json").read_text(encoding="utf-8"))
            hooks = [p for p in highlight["points"] if p["type"] == "hook"]
            self.assertTrue(hooks)
            for p in hooks:
                self.assertIn("hook_weight", p)
                self.assertIn("hook_score_weighted", p)
                self.assertAlmostEqual(
                    p["hook_score_weighted"],
                    weight_model.weighted_hook_score(p["hook_score"], p["hook_weight"]))

            status = json.loads((work / "ai_status.json").read_text(encoding="utf-8"))
            self.assertTrue(status["weights"]["fitted"])
            self.assertEqual(status["weights"]["genre"], "逆袭")
            self.assertEqual(status["weights"]["samples"], 0)  # 无回流 → 默认权重
            self.assertEqual(status["weights"]["key"], STRUCTURE_WEIGHT_KEY)

    def test_main_without_genre_keeps_legacy_output(self):
        """genre 未指定 → 产物无加权字段（旧工程/旧数据零影响）。"""
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            (work / "subs_abs.tsv").write_text(
                "n\ta\tb\ta_abs\tb_abs\ttext\n1\t0\t3\t0\t3\t等等，先别走\n",
                encoding="utf-8")
            cfg_path = work / "project.json"
            cfg_path.write_text(json.dumps({"llmEnabled": False}), encoding="utf-8")
            self.assertEqual(llm_hooks.main(["--work", str(work), "--config", str(cfg_path)]), 0)
            highlight = json.loads((work / "ai_highlight.json").read_text(encoding="utf-8"))
            for p in highlight["points"]:
                self.assertNotIn("hook_score_weighted", p)
                self.assertNotIn("hook_weight", p)
            status = json.loads((work / "ai_status.json").read_text(encoding="utf-8"))
            self.assertNotIn("weights", status)


class AcceptanceTest(unittest.TestCase):
    """验收：积累 ≥20 条回流后，评分排序与真实消耗（CTR）正相关。"""

    def test_25_samples_weight_multiplier_tracks_ctr(self):
        genre = "逆袭"
        ctrs = {"emotion": 0.6, "suspense": 1.2, "conflict": 1.8,
                "reversal": 2.4, "spectacle": 3.0}
        samples = []
        for ht, ctr in ctrs.items():
            for i in range(5):  # 5 类型 × 5 条 = 25 条 ≥ 20
                samples.append({"hook_type": ht, "ctr": ctr, "spend": 300,
                                "point_id": "%s_%d" % (ht, i), "name": "%s_%d" % (ht, i)})
        table = weight_model.fit_weight_table(genre, samples)
        self.assertEqual(table["samples"], 25)
        # 数据观测(ctrRatio=钳位 CTR/基准均值)与真实 CTR 强正相关;
        # shrink 只随消耗变化(各类型同消耗 → 同值),不作相关性维度
        order = list(ctrs.keys())
        r = pearson([ctrs[ht] for ht in order],
                    [table["perHook"][ht]["ctrRatio"] for ht in order])
        self.assertGreater(r, 0.95)

    def test_data_overwhelms_prior_flips_ranking_to_match_spend(self):
        """大消耗回流可推翻结构先验：低 CTR 的头牌类型权重被高 CTR 的末位类型反超。"""
        samples = [
            # reversal 是逆袭先验头牌(1.0)，但真实 CTR 很差
            {"hook_type": "reversal", "ctr": 0.3, "spend": 5000, "point_id": "r", "name": "r"},
            # emotion 是先验末位(0.2)，但真实 CTR 很好
            {"hook_type": "emotion", "ctr": 4.5, "spend": 5000, "point_id": "e", "name": "e"},
        ]
        table = weight_model.fit_weight_table("逆袭", samples)
        self.assertGreater(table["weights"]["emotion"], table["weights"]["reversal"])
        # 同规则分下，评分排序与真实消耗一致（先验排序被数据纠正）
        rule = 90
        w_emotion = weight_model.weighted_hook_score(rule, table["weights"]["emotion"])
        w_reversal = weight_model.weighted_hook_score(rule, table["weights"]["reversal"])
        self.assertGreater(w_emotion, w_reversal)


class ComboPlannerPassthroughTest(unittest.TestCase):
    """加权分进组合器：load_points 透传 + combos 带 endHookScoreWeighted。"""

    def setUp(self):
        import combo_planner
        self.combo_planner = combo_planner
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name)
        self.cfg = dict(combo_planner.FALLBACK_CONFIG)
        self.cfg.update({"customQuantity": 1, "headSharePct": 100,
                         "headRangeEpisodes": 1, "openPerHead": 1,
                         "firstEpisodeExtra": 0, "avoidSimilar": False})
        self.points = [
            {"point_id": "hp_1", "episode": 1, "start_ms": 200000,
             "end_ms": 230000, "type": "highlight", "score": 0.8,
             "description": "第1集高光", "narration_candidates": ["开场一"]},
            {"point_id": "hk_1", "episode": 2, "start_ms": 330000,
             "end_ms": 350000, "type": "hook", "score": 0.9,
             "description": "反转止点", "hook_type": "reversal",
             "hook_score": 80, "hook_weight": 1.3, "hook_score_weighted": 100},
        ]

    def tearDown(self):
        self.tmp.cleanup()

    def test_load_points_passthrough_weighted_fields(self):
        (self.work / "ai_highlight.json").write_text(
            json.dumps({"points": self.points}, ensure_ascii=False), encoding="utf-8")
        loaded = self.combo_planner.load_points(self.work)
        self.assertEqual(len(loaded), 2)
        hook = next(p for p in loaded if p["type"] == "hook")
        self.assertEqual(hook["hook_score_weighted"], 100.0)
        self.assertEqual(hook["hook_weight"], 1.3)

    def test_load_points_legacy_data_has_no_weighted_keys(self):
        legacy = [dict(p) for p in self.points]
        for p in legacy:
            p.pop("hook_weight", None)
            p.pop("hook_score_weighted", None)
        (self.work / "ai_highlight.json").write_text(
            json.dumps({"points": legacy}, ensure_ascii=False), encoding="utf-8")
        loaded = self.combo_planner.load_points(self.work)
        for p in loaded:
            self.assertNotIn("hook_score_weighted", p)
            self.assertNotIn("hook_weight", p)

    def test_combo_carries_end_hook_score_weighted(self):
        result = self.combo_planner.build_combos(self.cfg, self.points)
        self.assertEqual(result["total"], 1)
        combo = result["combos"][0]
        # 加权分 100 优先透传;缺加权分的点回退规则分
        self.assertEqual(combo["endHookScoreWeighted"], 100)
        self.assertEqual(combo["endHookScore"], 80)

    def test_combo_weighted_falls_back_to_rule_score(self):
        points = [dict(p) for p in self.points]
        for p in points:
            p.pop("hook_score_weighted", None)
            p.pop("hook_weight", None)
        combo = self.combo_planner.build_combos(self.cfg, points)["combos"][0]
        self.assertEqual(combo["endHookScoreWeighted"], 80)

    def test_cli_estimate_and_plan_emit_weighted(self):
        """端到端：ai_highlight 带加权分 → estimate/plan 落盘均携带。"""
        (self.work / "ai_highlight.json").write_text(
            json.dumps({"points": self.points}, ensure_ascii=False), encoding="utf-8")
        rc = self.combo_planner.main(["--work", str(self.work), "--estimate", "--plan"])
        self.assertEqual(rc, 0)
        est = json.loads((self.work / "combo_estimate.json").read_text(encoding="utf-8"))
        plan = json.loads((self.work / "combo_plan.json").read_text(encoding="utf-8"))
        self.assertEqual(est["combos"][0]["endHookScoreWeighted"], 100)
        self.assertEqual(plan["combos"][0]["endHookScoreWeighted"], 100)


if __name__ == "__main__":
    unittest.main()
