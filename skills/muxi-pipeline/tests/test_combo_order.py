# -*- coding: utf-8 -*-
"""F-A 勾选顺序穿透:用户拖拽序经 corrections.comboOrder 进 build_plan,plan.tsv 行序=产出顺序。

纪律(与 test_planner 相同):合成 analyze/probe 注入,不碰真 ffmpeg。
"""
import json
import os
import shutil
import sys
import tempfile
import unittest
from contextlib import contextmanager
from unittest import mock

_HERE = os.path.dirname(os.path.abspath(__file__))
_PKG = os.path.dirname(_HERE)
_SCRIPTS_04 = os.path.normpath(os.path.join(_PKG, os.pardir, "duanju-cut-planning", "scripts"))
for _p in (_PKG, _SCRIPTS_04):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import auto_planner  # noqa: E402


def build_files(durs=(90.0, 90.0, 90.0, 90.0), wh=(1080, 1920), fps=30.0):
    files, acc = [], 0.0
    for i, d in enumerate(durs):
        files.append({"n": i + 1, "dur": d, "start": round(acc, 2),
                      "name": "%d.mp4" % (i + 1), "w": wh[0], "h": wh[1], "fps": fps,
                      "audio": "aac", "audio_n": 1})
        acc += d
    return files


ONSETS = (0.0, 13.0, 24.0, 35.0, 46.0, 57.0)
DURS = (4.2, 2.0, 2.0, 2.0, 2.0, 2.0)


def std_pairs(n):
    return [(a, d, "第%d集第%02d句:合成台词测试" % (n, j + 1))
            for j, (a, d) in enumerate(zip(ONSETS, DURS))]


def make_subs(files):
    start_by_n = {int(f["n"]): float(f["start"]) for f in files}
    rows = []
    for n in sorted(start_by_n):
        s = start_by_n[n]
        for (a, d, text) in std_pairs(n):
            rows.append((n, a, a + d, round(s + a, 3), round(s + a + d, 3), text))
    return rows


def synth_audio(files, subs):
    runs, sents = {}, {}
    for (n, a, b, _aa, _bb, _text) in subs:
        rb = a + (b - a) * 0.9
        runs.setdefault(n, []).append((a, rb))
        sents.setdefault(n, []).append((a, rb, _text))
    return runs, sents


def fake_analyze(runs_by_n, sent_by_n):
    def analyze(file_n, ss, dur):
        n = int(file_n)
        return {
            "runs": [(max(0.0, a - ss), min(dur, b - ss))
                     for a, b in runs_by_n.get(n, []) if b > ss and a < ss + dur],
            "sentences": [(max(0.0, a - ss), min(dur, b - ss))
                          for a, b, _t in sent_by_n.get(n, []) if b > ss and a < ss + dur],
        }
    return analyze


TAILS = {"t1": 2.0, "t2": 2.3, "t3": 2.6, "t4": 2.9, "t5": 3.1, "t6": 3.3}


def make_work(tmp):
    files = build_files()
    subs = make_subs(files)
    with open(os.path.join(tmp, "offsets.json"), "w", encoding="utf-8") as fp:
        json.dump({"total": 360.0, "files": files}, fp, ensure_ascii=False)
    with open(os.path.join(tmp, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
        fp.write("n\ta\tb\ta_abs\tb_abs\ttext\n")
        for (n, a, b, aa, bb, text) in subs:
            fp.write("%d\t%.3f\t%.3f\t%.3f\t%.3f\t%s\n" % (n, a, b, aa, bb, text))
    return files, subs, synth_audio(files, subs)


class TestApplyComboOrder(unittest.TestCase):
    def test_reorder_and_renumber_with_remap(self):
        rows = [{"no": 1, "start_abs": 10.0}, {"no": 2, "start_abs": 20.0},
                {"no": 3, "start_abs": 30.0}]
        corr = {"start_fix": {"2": 21.0}, "end_fix": {"1": 15.0}, "comboOrder": [3, 1, 2]}
        ordered, remap = auto_planner.apply_combo_order(rows, corr)
        self.assertEqual([r["no"] for r in ordered], [1, 2, 3])
        self.assertEqual([r["start_abs"] for r in ordered], [30.0, 10.0, 20.0])
        self.assertEqual(remap, {3: 1, 1: 2, 2: 3})
        self.assertEqual(corr["start_fix"], {"3": 21.0})
        self.assertEqual(corr["end_fix"], {"2": 15.0})

    def test_missing_order_tail_appends_and_dup_ignored(self):
        rows = [{"no": 1}, {"no": 2}, {"no": 3}]
        corr = {"comboOrder": [3, 3, "x"]}
        ordered, remap = auto_planner.apply_combo_order(rows, corr)
        # 3 在序首,1/2 未覆盖按原序补尾;重复与非法序号忽略,重编号 1..3
        self.assertEqual([r["no"] for r in ordered], [1, 2, 3])
        self.assertEqual(remap, {3: 1, 1: 2, 2: 3})

    def test_empty_order_noop(self):
        rows = [{"no": 1, "start_abs": 5.0}]
        corr = {"comboOrder": []}
        ordered, remap = auto_planner.apply_combo_order(rows, corr)
        self.assertIs(ordered, rows)
        self.assertEqual(remap, {})
        self.assertEqual(corr.get("start_fix"), None)


class TestBuildPlanComboOrder(unittest.TestCase):
    def test_plan_rows_follow_user_order(self):
        tmp = tempfile.mkdtemp(prefix="muxi_order_")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        files = build_files()
        subs = make_subs(files)
        runs, sents = synth_audio(files, subs)
        with open(os.path.join(tmp, "offsets.json"), "w", encoding="utf-8") as fp:
            json.dump({"total": 360.0, "files": files}, fp, ensure_ascii=False)
        with open(os.path.join(tmp, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
            fp.write("n\ta\tb\ta_abs\tb_abs\ttext\n")
            for (n, a, b, aa, bb, text) in subs:
                fp.write("%d\t%.3f\t%.3f\t%.3f\t%.3f\t%s\n" % (n, a, b, aa, bb, text))
        spec = {"draftName": "顺序剧", "materialDir": r"M:\mat", "endingDir": r"E:\end",
                "draftOutputDir": r"D:\draft", "timelineCount": 3, "minTotal": 8,
                "maxTotal": 20, "maxOverlapPct": 65, "endPad": 0.35, "startLead": 0.04,
                "endingSegmentCount": 6, "ffmpegPath": "ffmpeg"}

        # 先无序排 3 条,记录其绝对起点;再用 comboOrder 逆序重排
        with mock_probe_and_analyze(runs, sents):
            base = auto_planner.build_plan(tmp, spec)
            base_starts = [r["start_abs"] for r in base["rows"]]
            spec2 = dict(spec)
            corr = {"comboOrder": [3, 1, 2]}
            ret = auto_planner.build_plan(tmp, spec2, corrections=corr)
        self.assertEqual([r["no"] for r in ret["rows"]], [1, 2, 3])
        self.assertEqual([r["start_abs"] for r in ret["rows"]],
                         [base_starts[2], base_starts[0], base_starts[1]])
        with open(os.path.join(tmp, "plan.tsv"), encoding="utf-8") as fp:
            lines = fp.read().splitlines()
        plan_rows = [dict(zip(lines[0].split("\t"), ln.split("\t"))) for ln in lines[1:]]
        self.assertEqual([int(r["no"]) for r in plan_rows], [1, 2, 3])
        self.assertAlmostEqual(float(plan_rows[0]["start"]), base_starts[2], delta=0.011)
        with open(os.path.join(tmp, "spec_draft.json"), encoding="utf-8") as fp:
            sd = json.load(fp)
        self.assertEqual([r["idx"] for r in sd["rows"]], [1, 2, 3])
        start_by_n = {int(f["n"]): float(f["start"]) for f in files}
        self.assertAlmostEqual(
            start_by_n[sd["rows"][0]["start"]["file"]] + sd["rows"][0]["start"]["at_s"],
            base_starts[2], delta=0.011)


@contextmanager
def mock_probe_and_analyze(runs, sents):
    def fake_probe(ending_dir, ffprobe):
        return dict(TAILS)

    def fake_make(ff, src_dir, files_arg):
        return fake_analyze(runs, sents)

    with mock.patch.object(auto_planner, "probe_tail_durations", fake_probe), \
         mock.patch.object(auto_planner, "make_analyze_window", fake_make):
        yield


if __name__ == "__main__":
    unittest.main()
