# -*- coding: utf-8 -*-
"""W2.6 黄金 3 秒重剪 v1:钩子前置 + 开头标题模板回归测试。

口径(计划 W2.6):
  * goldenCut 开启 → 每条组合的开头改由「钩子点」起剪(前置冲突画面):
    new startMs = 钩子 start_ms,止点不变(时长守恒校验: endMs−newStartMs
    仍在 [minTotal, maxTotal] 秒内,越界/重叠超限/无更早钩子 → 保持原切法);
  * 组合带 goldenOpen 标记;corrections.start_fix 同步钩子秒(产线前 3 秒
    真的是钩子画面);
  * goldenCut 关闭/缺省 → 旧行为(高光开头,无 goldenOpen 键);
  * 标题模板:build_plan 在 goldenCut 开启时给 spec_draft 注入 texts
    (preset 'title' 剧名 + preset 'hook_bottom' 悬念问句,各 3s);
    关闭/缺省不注入(旧行为零文本轨)。
纯标准库,不依赖真实模型/素材/ffmpeg(排条侧全注入)。
"""
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

_HERE = os.path.dirname(os.path.abspath(__file__))
_PKG = os.path.dirname(_HERE)                       # skills/muxi-pipeline
_SCRIPTS_04 = os.path.normpath(os.path.join(_PKG, os.pardir, "duanju-cut-planning", "scripts"))
_JY_SCRIPTS = os.path.normpath(os.path.join(_PKG, os.pardir, "jianying-editor", "scripts"))
for _p in (_PKG, _SCRIPTS_04, _JY_SCRIPTS, os.path.join(_JY_SCRIPTS, "vendor")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import combo_planner  # noqa: E402
import auto_planner  # noqa: E402


# ---------------------------------------------------------------- 夹具

def make_golden_points():
    """三集素材:ep1 冲突钩子(120s,早) + ep1 高光起点(200s) + ep2 钩子止点(350s)。

    黄金 3 秒开启时:组合开头从 hk_pre(120s)起剪,止点仍 350s,
    窗口 230s ∈ [120,300] 守恒;原切法为 200s→350s(150s)。
    """
    return [
        {
            "point_id": "hk_pre", "episode": 1, "start_ms": 120000,
            "end_ms": 140000, "type": "hook", "score": 0.85,
            "description": "女主当场质问，冲突爆发", "content": "",
            "tag": "", "end_point_reason": "冲突爆发，双方对峙",
            "hook_type": "conflict", "hook_score": 85,
        },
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


GOLDEN_CFG_OVERRIDES = {"customQuantity": 1, "headSharePct": 100,
                        "headRangeEpisodes": 1, "openPerHead": 1,
                        "firstEpisodeExtra": 0, "avoidSimilar": False,
                        "maxOverlapPct": 65}


# ---------------------------------------------------------------- a) 组合重剪

class GoldenCutComboTest(unittest.TestCase):
    def setUp(self):
        self.cfg = dict(combo_planner.FALLBACK_CONFIG)
        self.cfg.update(GOLDEN_CFG_OVERRIDES)
        self.cfg["goldenCut"] = True

    def _one_combo(self, points, cfg=None):
        r = combo_planner.build_combos(cfg or self.cfg, points)
        self.assertEqual(r["total"], 1)
        return r["combos"][0]

    def test_golden_cut_moves_opening_to_earlier_hook(self):
        combo = self._one_combo(make_golden_points())
        self.assertEqual(combo["startMs"], 120000)      # 钩子点起剪
        self.assertEqual(combo["endMs"], 348500)        # 止点随 W2.5 卡点(348.5s)
        self.assertEqual(combo["startEpisode"], 1)
        self.assertTrue(combo.get("goldenOpen"))

    def test_duration_conserved_within_bounds(self):
        combo = self._one_combo(make_golden_points())
        span_ms = combo["endMs"] - combo["startMs"]
        self.assertGreaterEqual(span_ms, self.cfg["minTotal"] * 1000)
        self.assertLessEqual(span_ms, self.cfg["maxTotal"] * 1000)

    def test_start_fix_carries_hook_seconds(self):
        r = combo_planner.build_combos(self.cfg, make_golden_points())
        self.assertAlmostEqual(r["corrections"]["start_fix"]["1"], 120.0)
        self.assertAlmostEqual(r["corrections"]["end_fix"]["1"], 348.5)  # W2.5 卡点止点

    def test_golden_cut_off_keeps_old_behavior(self):
        cfg = dict(self.cfg)
        cfg["goldenCut"] = False
        combo = self._one_combo(make_golden_points(), cfg)
        self.assertEqual(combo["startMs"], 200000)      # 高光开头(旧行为)
        self.assertIsNone(combo.get("goldenOpen"))

    def test_golden_cut_absent_defaults_off_in_planner(self):
        """兜底表不预设开启:CLI 直跑/老工程没写 goldenCut → 旧行为(开关默认值由 UI schema 承担)。"""
        cfg = dict(self.cfg)
        cfg.pop("goldenCut")
        combo = self._one_combo(make_golden_points(), cfg)
        self.assertEqual(combo["startMs"], 200000)
        self.assertIsNone(combo.get("goldenOpen"))

    def test_shift_beyond_max_total_keeps_original(self):
        """唯一可用钩子在 minTotal 之前 → 前置会超时长上限 → 保持原切法。"""
        points = make_golden_points()
        points[0]["start_ms"] = 1000                    # 350−1s=349s > 300s 上限
        points[0]["end_ms"] = 21000
        combo = self._one_combo(points)
        self.assertEqual(combo["startMs"], 200000)
        self.assertIsNone(combo.get("goldenOpen"))

    def test_no_earlier_hook_keeps_original(self):
        """钩子比高光还晚 → 不能前置 → 旧行为。"""
        points = make_golden_points()
        points[0]["start_ms"] = 260000
        points[0]["end_ms"] = 280000
        combo = self._one_combo(points)
        self.assertEqual(combo["startMs"], 200000)
        self.assertIsNone(combo.get("goldenOpen"))

    def test_prefers_conflict_hook_then_higher_score(self):
        """多钩子可用:优先 conflict;无 conflict 时分高者;同分取更早者。"""
        points = make_golden_points()
        points[0]["hook_type"] = "suspense"
        points[0]["hook_score"] = 60
        extra = dict(points[0], point_id="hk_pre2", start_ms=150000,
                     end_ms=170000, hook_type="emotion", hook_score=92)
        points.append(extra)
        combo = self._one_combo(points)
        self.assertEqual(combo["startMs"], 150000)      # 无冲突钩子 → 分高者

        points2 = make_golden_points()
        points2.append(dict(points2[0], point_id="hk_pre2", start_ms=150000,
                            end_ms=170000, hook_type="conflict", hook_score=70))
        combo3 = self._one_combo(points2)
        self.assertEqual(combo3["startMs"], 120000)     # conflict 优先(即使分低)

    def test_overlap_guard_keeps_original(self):
        """前置窗口与已选成片重叠超限 → 放弃重剪,保持原切法。"""
        points = make_golden_points()
        points[0]["start_ms"] = 205000                  # 前置后窗口 145s
        points[0]["end_ms"] = 225000
        r = combo_planner.build_combos(self.cfg, points)
        self.assertEqual(r["total"], 1)
        combo = r["combos"][0]
        self.assertEqual(combo["startMs"], 200000)
        self.assertIsNone(combo.get("goldenOpen"))

    def test_estimate_and_plan_emit_golden_open(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            (work / "ai_highlight.json").write_text(
                json.dumps({"points": make_golden_points()}, ensure_ascii=False),
                encoding="utf-8")
            (work / "project.json").write_text(
                json.dumps({"goldenCut": True}, ensure_ascii=False),
                encoding="utf-8")
            rc = combo_planner.main(["--work", str(work), "--estimate", "--plan"])
            self.assertEqual(rc, 0)
            est = json.loads((work / "combo_estimate.json").read_text(encoding="utf-8"))
            self.assertEqual(est["combos"][0]["startMs"], 120000)
            self.assertTrue(est["combos"][0].get("goldenOpen"))
            plan = json.loads((work / "combo_plan.json").read_text(encoding="utf-8"))
            self.assertTrue(plan["combos"][0].get("goldenOpen"))
            self.assertAlmostEqual(plan["corrections"]["start_fix"]["1"], 120.0)


# ---------------------------------------------------------------- b) 标题模板注入

def _planner_fixture():
    """4 文件 × 90s + 每文件 6 句的合成排条夹具(与 test_planner 同构)。"""
    files, acc = [], 0.0
    for i in range(4):
        files.append({"n": i + 1, "dur": 90.0, "start": round(acc, 2),
                      "name": "%d.mp4" % (i + 1), "w": 1080, "h": 1920, "fps": 30.0,
                      "audio": "aac", "audio_n": 1})
        acc += 90.0
    onsets = (0.0, 13.0, 24.0, 35.0, 46.0, 57.0)
    durs = (4.2, 2.0, 2.0, 2.0, 2.0, 2.0)
    subs = []
    for f in files:
        n, s = int(f["n"]), float(f["start"])
        for j, (a, d) in enumerate(zip(onsets, durs)):
            subs.append((n, a, a + d, round(s + a, 3), round(s + a + d, 3),
                         "第%d集第%02d句:合成台词测试" % (n, j + 1)))
    runs, sents = {}, {}
    for (n, a, b, _aa, _bb, text) in subs:
        rb = a + (b - a) * 0.9
        runs.setdefault(n, []).append((a, rb))
        sents.setdefault(n, []).append((a, rb, text))

    def analyze(file_n, ss, dur):
        n = int(file_n)
        return {
            "runs": [(max(0.0, x - ss), min(dur, y - ss))
                     for x, y in runs.get(n, []) if y > ss and x < ss + dur],
            "sentences": [(max(0.0, x - ss), min(dur, y - ss))
                          for x, y, _t in sents.get(n, []) if y > ss and x < ss + dur],
        }
    return files, subs, analyze


TAILS = {"t1": 2.0, "t2": 2.3, "t3": 2.6, "t4": 2.9, "t5": 3.1, "t6": 3.3}


class GoldenCutTitleTextsTest(unittest.TestCase):
    def setUp(self):
        self.files, self.subs, self.analyze = _planner_fixture()
        self.tmp = tempfile.mkdtemp(prefix="muxi_golden_")
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        with open(os.path.join(self.tmp, "offsets.json"), "w", encoding="utf-8") as fp:
            json.dump({"total": 360.0, "files": self.files}, fp, ensure_ascii=False)
        with open(os.path.join(self.tmp, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
            fp.write("n\ta\tb\ta_abs\tb_abs\ttext\n")
            for (n, a, b, aa, bb, text) in self.subs:
                fp.write("%d\t%.3f\t%.3f\t%.3f\t%.3f\t%s\n" % (n, a, b, aa, bb, text))

    def _spec(self):
        return {"draftName": "测试剧", "materialDir": "M:\\mat", "endingDir": "E:\\end",
                "draftOutputDir": "D:\\draft", "timelineCount": 4, "minTotal": 8,
                "maxTotal": 20, "maxOverlapPct": 65, "endPad": 0.35, "startLead": 0.04,
                "endingSegmentCount": 6, "ffmpegPath": "ffmpeg"}

    def _run(self, project_json=None, ai_highlight=None):
        if project_json is not None:
            with open(os.path.join(self.tmp, "project.json"), "w", encoding="utf-8") as fp:
                json.dump(project_json, fp, ensure_ascii=False)
        if ai_highlight is not None:
            with open(os.path.join(self.tmp, "ai_highlight.json"), "w", encoding="utf-8") as fp:
                json.dump(ai_highlight, fp, ensure_ascii=False)
        with mock.patch.object(auto_planner, "probe_tail_durations", lambda d, f: dict(TAILS)), \
             mock.patch.object(auto_planner, "make_analyze_window",
                               lambda ff, src, fs: self.analyze):
            return auto_planner.build_plan(self.tmp, self._spec())

    def _spec_draft(self, ret):
        self.assertEqual(len(ret["rows"]), 4)
        with open(os.path.join(self.tmp, "spec_draft.json"), encoding="utf-8") as fp:
            return json.load(fp)

    def test_golden_cut_injects_title_and_hook_texts(self):
        ret = self._run({"goldenCut": True}, {
            "points": [{
                "point_id": "hk_1", "episode": 2, "start_ms": 100000,
                "end_ms": 120000, "type": "hook", "score": 0.9,
                "description": "女主质问未获回答", "content": "",
                "end_point_reason": "冲突未解决", "hook_type": "conflict",
                "hook_score": 88,
            }],
        })
        spec = self._spec_draft(ret)
        texts = spec.get("texts")
        self.assertEqual(len(texts), 2)
        title = next(t for t in texts if t["preset"] == "title")
        hook = next(t for t in texts if t["preset"] == "hook_bottom")
        self.assertEqual(title["text"], "测试剧")       # 剧名预设
        self.assertEqual(title["start"], 0)
        self.assertEqual(title["duration"], 3)
        self.assertIn("？", hook["text"])               # 悬念问句预设
        self.assertEqual(hook["start"], 0)
        self.assertEqual(hook["duration"], 3)

    def test_golden_cut_off_has_no_texts(self):
        ret = self._run({"goldenCut": False})
        spec = self._spec_draft(ret)
        self.assertEqual(spec.get("texts") or [], [])

    def test_golden_cut_absent_has_no_texts(self):
        ret = self._run(None)
        spec = self._spec_draft(ret)
        self.assertEqual(spec.get("texts") or [], [])

    def test_hook_question_falls_back_without_ai_points(self):
        ret = self._run({"goldenCut": True}, None)
        spec = self._spec_draft(ret)
        texts = spec.get("texts")
        self.assertEqual(len(texts), 2)
        hook = next(t for t in texts if t["preset"] == "hook_bottom")
        self.assertTrue(hook["text"])                   # 通用兜底问句,不为空


if __name__ == "__main__":
    unittest.main()
