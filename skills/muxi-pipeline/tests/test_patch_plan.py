# -*- coding: utf-8 -*-
"""patch_plan 外科修补:按条目号直改 plan.tsv + spec_draft.json,不重排。"""
import json
import os
import tempfile
import unittest

import auto_planner


def _make_work(work, files, rows):
    with open(os.path.join(work, "offsets.json"), "w", encoding="utf-8") as fp:
        json.dump({"files": files}, fp, ensure_ascii=False)
    auto_planner.write_plan_tsv(
        os.path.join(work, "plan.tsv"),
        [{"no": str(r["no"]), "start": r["start"], "end": r["end"],
          "tail": "t1", "title": "剧-%02d" % r["no"],
          "open": r.get("open", ""), "endq": r.get("endq", "")} for r in rows],
        with_text=True)
    spec_rows = []
    for r in rows:
        s_fn, s_at = auto_planner.abs_to_file_at(r["start"], files)
        e_fn, e_at = auto_planner.abs_to_file_at(r["end"], files)
        spec_rows.append({"idx": r["no"],
                          "start": {"file": s_fn, "at_s": round(s_at, 3)},
                          "end": {"file": e_fn, "at_s": round(e_at, 3)},
                          "ending": 1, "expected_s": round(r["end"] - r["start"] + 5, 2)})
    with open(os.path.join(work, "spec_draft.json"), "w", encoding="utf-8") as fp:
        json.dump({"rows": spec_rows}, fp, ensure_ascii=False, indent=1)


def _read_back(work):
    with open(os.path.join(work, "plan.tsv"), encoding="utf-8") as fp:
        lines = [ln.split("\t") for ln in fp.read().split("\n") if ln.strip()]
    head = lines[0]
    plan = [dict(zip(head, cells)) for cells in lines[1:]]
    with open(os.path.join(work, "spec_draft.json"), encoding="utf-8") as fp:
        spec = json.load(fp)
    return plan, {int(r["idx"]): r for r in spec["rows"]}


FILES = [{"n": 1, "start": 0.0, "dur": 100.0},
         {"n": 2, "start": 100.0, "dur": 100.0}]
ROWS = [{"no": 1, "start": 0.5, "end": 50.0},
        {"no": 2, "start": 40.0, "end": 120.0},
        {"no": 3, "start": 80.0, "end": 150.0}]


class TestPatchPlan(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.mkdtemp(prefix="patch-plan-")
        _make_work(self.work, FILES, ROWS)

    def test_start_fix_and_end_fix(self):
        ok = auto_planner.patch_plan(self.work, {"start_fix": {"2": "39.5"},
                                                 "end_fix": {"1": "50.5"}})
        self.assertTrue(ok)
        plan, spec = _read_back(self.work)
        self.assertEqual(plan[1]["start"], "39.500")
        self.assertEqual((spec[2]["start"]["file"], spec[2]["start"]["at_s"]), (1, 39.5))
        self.assertEqual(plan[0]["end"], "50.510")  # max(50, 50.5+0.01)
        self.assertEqual((spec[1]["end"]["file"], spec[1]["end"]["at_s"]), (1, 50.51))
        # expected_s 随跨度同步:+0.51 / +0.5
        self.assertEqual(spec[1]["expected_s"], round(54.5 + 0.51, 2))
        self.assertEqual(spec[2]["expected_s"], round(85.0 + 0.5, 2))

    def test_end_delta_and_cross_file_end(self):
        ok = auto_planner.patch_plan(self.work, {"end_delta": {"3": "1.2"}})
        self.assertTrue(ok)
        plan, spec = _read_back(self.work)
        self.assertEqual(plan[2]["end"], "151.200")
        self.assertEqual((spec[3]["end"]["file"], spec[3]["end"]["at_s"]), (2, 51.2))

    def test_end_fix_wins_over_end_delta_same_row(self):
        ok = auto_planner.patch_plan(self.work, {"end_fix": {"1": "51.0"},
                                                 "end_delta": {"1": "0.3"}})
        self.assertTrue(ok)
        plan, spec = _read_back(self.work)
        # 50 + 0.3 = 50.3,再 max(50.3, 51.01) = 51.01
        self.assertEqual(plan[0]["end"], "51.010")
        self.assertEqual(spec[1]["end"]["at_s"], 51.01)

    def test_start_fix_past_end_skipped(self):
        ok = auto_planner.patch_plan(self.work, {"start_fix": {"1": "60.0"}})
        self.assertFalse(ok)  # start ≥ end 的防呆 + 无其他行 → 未修补
        plan, _ = _read_back(self.work)
        self.assertEqual(plan[0]["start"], "0.500")

    def test_missing_files_or_empty_corrections(self):
        self.assertFalse(auto_planner.patch_plan(self.work, {}))
        self.assertFalse(auto_planner.patch_plan(self.work, {"end_fix": {"9": "10.0"}}))
        empty = tempfile.mkdtemp(prefix="patch-empty-")
        self.assertFalse(auto_planner.patch_plan(empty, {"end_fix": {"1": "10.0"}}))

    def test_end_crossing_boundary_not_clamped(self):
        # 终点跨过分片边界不再压回:04 的前向窗口已并入上一文件尾部,
        # 跨界止点的句尾能正常确认(压回反而制造「静音不足」乒乓)
        files = [{"n": 1, "start": 0.0, "dur": 100.0},
                 {"n": 2, "start": 100.0, "dur": 100.0}]
        rows = [{"no": 1, "start": 5.0, "end": 99.8}]
        work = tempfile.mkdtemp(prefix="patch-boundary-")
        _make_work(work, files, rows)
        ok = auto_planner.patch_plan(work, {"end_delta": {"1": "0.8"}})
        self.assertTrue(ok)
        plan, spec = _read_back(work)
        self.assertEqual(plan[0]["end"], "100.600")
        self.assertEqual(plan[0]["start"], "5.000")
        self.assertEqual((spec[1]["end"]["file"], spec[1]["end"]["at_s"]), (2, 0.6))
        # expected_s 含 5s 片尾:旧值 94.8+5,补上 span_delta 0.8
        self.assertEqual(spec[1]["expected_s"], round(94.8 + 5 + 0.8, 2))

    def test_start_shift_moves_to_next_sub(self):
        # 真冲突:start = 重叠下限 Y 之后第一句字幕开口 − 0.04
        files = [{"n": 1, "start": 0.0, "dur": 200.0},
                 {"n": 2, "start": 200.0, "dur": 200.0}]
        rows = [{"no": 1, "start": 100.0, "end": 250.0}]
        work = tempfile.mkdtemp(prefix="patch-shift-")
        _make_work(work, files, rows)
        with open(os.path.join(work, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
            fp.write("n\ta\tb\ta_abs\tb_abs\ttext\n")
            fp.write("1\t10.0\t10.5\t10.0\t10.5\t早于下限\n")
            fp.write("1\t232.11\t232.61\t232.11\t232.61\t低于安全垫\n")
            fp.write("1\t232.9\t233.4\t232.9\t233.4\t首个达标句\n")
            fp.write("1\t235.71\t236.21\t235.71\t236.21\t付好了\n")
        ok = auto_planner.patch_plan(work, {"start_shift": {"1": "232.33"}})
        self.assertTrue(ok)
        plan, spec = _read_back(work)
        # 232.33+0.5 安全垫 → 第一句 ≥232.83 = 232.9 → start = 232.86
        self.assertEqual(plan[0]["start"], "232.860")
        self.assertEqual((spec[1]["start"]["file"], spec[1]["start"]["at_s"]), (2, 32.86))

    def test_start_shift_without_subs_returns_false(self):
        work = tempfile.mkdtemp(prefix="patch-nosub-")
        _make_work(work, FILES, ROWS)
        self.assertFalse(auto_planner.patch_plan(work, {"start_shift": {"1": "10.0"}}))

    def test_placeholder_none_end_fix_ignored(self):
        # _RE_TOTAL_LO 兜底的 end_fix[no]=None 占位不可直改 → 不算修补
        ok = auto_planner.patch_plan(self.work, {"end_fix": {"1": None}})
        self.assertFalse(ok)
        plan, _ = _read_back(self.work)
        self.assertEqual(plan[0]["end"], "50.000")


if __name__ == "__main__":
    unittest.main()
