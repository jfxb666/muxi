# -*- coding: utf-8 -*-
"""T5 auto_planner 单测(严格 TDD)。

纪律:
  - 全部注入合成 analyze_window,不碰真 ffmpeg / 真音频;
  - 片尾时长探测注入假函数;
  - 阈值判据零重写:只断言 auto_planner 复用 04 的 speech_runs/group_sentences。
运行:
  cd "E:\\zcode workspace\\MUXI" && tools/pyenv/.venv/Scripts/python.exe -m unittest skills/muxi-pipeline/tests/test_planner -v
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
for _p in (_PKG, _SCRIPTS_04):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import auto_planner  # noqa: E402


# ---------------------------------------------------------------- 夹具构造

def build_files(durs=(90.0, 90.0, 90.0, 90.0), wh=(1080, 1920), fps=30.0):
    """offsets.json 的 files 结构:4 个文件各 90s,start 累计 0/90/180/270。"""
    files, acc = [], 0.0
    for i, d in enumerate(durs):
        files.append({"n": i + 1, "dur": d, "start": round(acc, 2),
                      "name": "%d.mp4" % (i + 1), "w": wh[0], "h": wh[1], "fps": fps,
                      "audio": "aac", "audio_n": 1})
        acc += d
    return files


ONSETS = (0.0, 13.0, 24.0, 35.0, 46.0, 57.0)     # 首句 0–4.2,句间隔 8–15s
DURS = (4.2, 2.0, 2.0, 2.0, 2.0, 2.0)


def std_pairs(n):
    """每文件 6 句(首句 0–4.2s,间隔 8.8~9s),文本中文。"""
    return [(a, d, "第%d集第%02d句:合成台词测试" % (n, j + 1))
            for j, (a, d) in enumerate(zip(ONSETS, DURS))]


def make_subs(files, per_file=None):
    """subs_abs.tsv 行结构 (n, a, b, a_abs, b_abs, text)。per_file: {n: [(a,dur,text)]}。"""
    start_by_n = {int(f["n"]): float(f["start"]) for f in files}
    rows = []
    for n in sorted(start_by_n):
        pairs = (per_file or {}).get(n, std_pairs(n))
        s = start_by_n[n]
        for (a, d, text) in pairs:
            rows.append((n, a, a + d, round(s + a, 3), round(s + a + d, 3), text))
    return rows


def synth_audio(files, subs, bgm_ns=(), bgm_cov=0.05):
    """合成 analyze 数据:runs=句区间 90% 覆盖(句尾留静音),sentences=句表。
    bgm_ns 里的文件人声覆盖率压到 bgm_cov(判 BGM 集)。"""
    runs, sents = {}, {}
    for (n, a, b, _aa, _bb, text) in subs:
        if n in bgm_ns:
            continue
        rb = a + (b - a) * 0.9
        runs.setdefault(n, []).append((a, rb))
        sents.setdefault(n, []).append((a, rb, text))
    dur_by = {int(f["n"]): float(f["dur"]) for f in files}
    for n in bgm_ns:
        d = dur_by[n] * bgm_cov
        runs[n] = [(0.0, d)]
        sents[n] = [(0.0, d, "")]
    return runs, sents


def fake_analyze(runs_by_n, sent_by_n):
    """注入用 analyze_window(file_n, ss, dur) -> {runs, sentences}。

    契约与真实现(make_analyze_window)及坐标修正后的 search_end/起点回贴一致:
    只返回 [ss, ss+dur] 窗内的句/人声,坐标 = ss 起的窗口相对秒(裁剪到 dur)。
    旧版「忽略窗口,返全文件」在止点坐标修正后会泄漏窗外句——起点回贴
    (first_speech_onset_after)与止点定位(pick_end)全被平移,排布失真。
    """
    def analyze(file_n, ss, dur):
        n = int(file_n)
        return {
            "runs": [(max(0.0, a - ss), min(dur, b - ss))
                     for a, b in runs_by_n.get(n, []) if b > ss and a < ss + dur],
            "sentences": [(max(0.0, a - ss), min(dur, b - ss))
                          for a, b, _t in sent_by_n.get(n, []) if b > ss and a < ss + dur],
        }
    return analyze


TAILS = {"t1": 2.0, "t2": 2.3, "t3": 2.6, "t4": 2.9, "t5": 3.1, "t6": 3.3}  # 6 段各 2.0–3.3s


def base_params(**kw):
    p = {"timeline_count": 4, "min_total": 8.0, "max_total": 20.0, "max_overlap_pct": 65.0,
         "end_pad": 0.35, "start_lead": 0.04, "tail_durations": dict(TAILS),
         "fps": 30.0, "draft_name": "测试剧"}
    p.update(kw)
    return p


# ---------------------------------------------------------------- a) abs_to_file_at

class TestAbsToFileAt(unittest.TestCase):
    def setUp(self):
        self.files = build_files()

    def test_basic_mapping(self):
        self.assertEqual(auto_planner.abs_to_file_at(0.0, self.files), (1, 0.0))
        self.assertEqual(auto_planner.abs_to_file_at(89.5, self.files), (1, 89.5))
        self.assertEqual(auto_planner.abs_to_file_at(90.0, self.files), (2, 0.0))
        self.assertEqual(auto_planner.abs_to_file_at(271.0, self.files), (4, 1.0))

    def test_total_boundary_is_out_of_range(self):
        # 定死:恰好等于全剧总长(360)即越界,返回 None(半开区间,右端不归最后文件)
        self.assertIsNone(auto_planner.abs_to_file_at(360.0, self.files))
        self.assertIsNone(auto_planner.abs_to_file_at(500.0, self.files))

    def test_negative_raises(self):
        with self.assertRaises(ValueError):
            auto_planner.abs_to_file_at(-0.1, self.files)

    def test_boundary_tolerance(self):
        # 边界容差 1e-6:贴着文件末尾的绝对秒归下一文件开头
        self.assertEqual(auto_planner.abs_to_file_at(89.9999995, self.files), (2, 0.0))


# ---------------------------------------------------------------- b) allocate_endings

class TestAllocateEndings(unittest.TestCase):
    def test_20_over_6(self):
        out = auto_planner.allocate_endings(20, 6)
        self.assertEqual(out, [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 1, 2])
        counts = [out.count(k) for k in range(1, 7)]
        self.assertEqual(counts, [4, 4, 3, 3, 3, 3])
        self.assertTrue(all(out[k] != out[k + 1] for k in range(len(out) - 1)))

    def test_small_cases(self):
        self.assertEqual(auto_planner.allocate_endings(2, 2), [1, 2])
        out = auto_planner.allocate_endings(5, 3)
        self.assertEqual(out, [1, 2, 3, 1, 2])
        self.assertEqual([out.count(1), out.count(2), out.count(3)], [2, 2, 1])
        self.assertTrue(all(out[k] != out[k + 1] for k in range(len(out) - 1)))


# ---------------------------------------------------------------- c) pick_end

class TestPickEnd(unittest.TestCase):
    def test_normal_closure_with_frame_comp(self):
        # 句尾 12.0s,end_pad 0.35 → 止点 = 12.0+0.35+0.068 = 12.418,且 < 下一句开口 13.0
        runs = [(2.0, 12.0), (13.0, 16.0)]
        sents = [(2.0, 12.0, "甲"), (13.0, 16.0, "乙")]
        end = auto_planner.pick_end(runs, sents, 1, 18.0, 10.0, 0.35, fps=30)
        self.assertGreaterEqual(end, 12.418)
        self.assertLessEqual(end, 12.43)
        self.assertLess(end, 13.0)

    def test_tight_gap_returns_none_within_window(self):
        # 定死:本句收口距下一句开口仅 0.2s(<end_pad),窗口内再无合法收口 → None
        runs = [(2.0, 12.0), (12.2, 15.0)]
        sents = [(2.0, 12.0, "甲"), (12.2, 15.0, "乙")]
        end = auto_planner.pick_end(runs, sents, 1, 13.5, 10.0, 0.35, fps=30)
        self.assertIsNone(end)

    def test_skips_to_next_valid_closure(self):
        # 定死:本句贴下一句开口不可用 → 内部顺延到下一句的收口
        runs = [(2.0, 12.0), (12.2, 15.0)]
        sents = [(2.0, 12.0, "甲"), (12.2, 15.0, "乙")]
        end = auto_planner.pick_end(runs, sents, 1, 20.0, 10.0, 0.35, fps=30)
        self.assertAlmostEqual(end, 15.0 + 0.35 + 0.068, places=6)

    def test_respects_window_dur(self):
        runs = [(2.0, 12.0)]
        sents = [(2.0, 12.0, "甲")]
        self.assertIsNone(auto_planner.pick_end(runs, sents, 1, 12.3, 10.0, 0.35, fps=30))

    def test_no_closure_after_t_min(self):
        runs = [(2.0, 8.0)]
        sents = [(2.0, 8.0, "甲")]
        self.assertIsNone(auto_planner.pick_end(runs, sents, 1, 30.0, 10.0, 0.35, fps=30))


# ---------------------------------------------------------------- d) pick_start

class TestPickStart(unittest.TestCase):
    def setUp(self):
        self.spans = [(1, 10.0, 14.0, "甲", 10.0, 14.0),
                      (1, 0.0, 4.2, "零", 0.0, 4.2),
                      (2, 5.0, 7.0, "乙", 95.0, 97.0)]
        self.spans.sort(key=lambda s: s[4])

    def test_lead(self):
        start_at, sent = auto_planner.pick_start(self.spans, 1, 8.0, 0.04)
        self.assertAlmostEqual(start_at, 9.96, places=6)
        self.assertEqual(sent[3], "甲")

    def test_file_head_clamped(self):
        start_at, _sent = auto_planner.pick_start(self.spans, 1, 0.0, 0.04)
        self.assertEqual(start_at, 0.0)

    def test_none_when_no_onset(self):
        self.assertIsNone(auto_planner.pick_start(self.spans, 1, 50.0, 0.04))

    def test_filters_by_file(self):
        start_at, sent = auto_planner.pick_start(self.spans, 2, 0.0, 0.04)
        self.assertAlmostEqual(start_at, 4.96, places=6)
        self.assertEqual(sent[3], "乙")


# ---------------------------------------------------------------- e) plan_windows 主流程

class TestPlanWindowsBase(unittest.TestCase):
    def setUp(self):
        self.files = build_files()
        self.subs = make_subs(self.files)


class TestPlanWindows(TestPlanWindowsBase):
    """e) 4 条;重叠 ≤65%;成片 ∈[8,20];止点在句尾收口后;止点不落 BGM 集(文件3)。"""

    def setUp(self):
        super().setUp()
        self.runs, self.sents = synth_audio(self.files, self.subs, bgm_ns=(3,))

    def test_four_rows_with_constraints(self):
        res = auto_planner.plan_windows(self.files, self.subs, base_params(),
                                        fake_analyze(self.runs, self.sents))
        rows = res["rows"]
        self.assertEqual(len(rows), 4)
        # 定死的排布(合成句界下可复算;坐标修正+夹具按窗口契约裁剪后逐行复核不变:
        # 旧代码的坐标混用恰与本夹具的「返全文件」泄漏相抵,新代码+合规夹具排布一致)
        self.assertAlmostEqual(rows[0]["start_abs"], 0.0, places=3)
        self.assertAlmostEqual(rows[1]["start_abs"], 12.96, places=3)
        self.assertAlmostEqual(rows[2]["start_abs"], 23.96, places=3)
        self.assertAlmostEqual(rows[3]["start_abs"], 34.96, places=3)
        prev = None
        for r in rows:
            self.assertGreaterEqual(r["expected_s"], 8.0)
            self.assertLessEqual(r["expected_s"], 20.0)
            self.assertNotEqual(r["end_file"], 3)          # 收尾文件非 BGM 集
            # 止点 = 该文件某句尾收口 + end_pad + 帧补偿,且不越下一句开口
            clos = [b for (_a, b) in self.runs[r["end_file"]]]
            hit = [c for c in clos if abs((r["end_at"] - 0.418) - c) < 1e-6]
            self.assertTrue(hit, "止点 %r 不在任何句尾收口后" % r["end_at"])
            c = hit[0]
            self.assertGreaterEqual(r["end_at"] - c, 0.35)  # 收口后静音 ≥0.35
            nxt = [a for (a, _b) in self.runs[r["end_file"]] if a > c + 1e-6]
            if nxt:
                self.assertLess(r["end_at"], nxt[0])
            # 起点贴句开口(−0.04,不越文件头)
            self.assertAlmostEqual(r["start_at"], max(0.0, r["start_at"] + 0.04) - 0.04, places=6)
            self.assertTrue(r["open"])
            self.assertTrue(r["endq"])
            self.assertEqual(r["title"], "测试剧-%02d" % r["no"])
            if prev is not None:
                self.assertGreater(r["start_abs"], prev["start_abs"])
                gap = r["start_abs"] - prev["start_abs"]
                ov = (prev["end_abs"] - prev["start_abs"]) - gap
                mn = min(prev["end_abs"] - prev["start_abs"], r["end_abs"] - r["start_abs"])
                self.assertLessEqual(ov / mn * 100.0, 65.0)
            prev = r
        # BGM 集有告警
        self.assertTrue(any("BGM" in w for w in res["warnings"]), res["warnings"])

    def test_bgm_file_ends_are_avoided(self):
        # 4 文件各 30s、文件2 BGM、文件1 只有 1 句 → 行1 的止点必须越过文件2 落到文件3
        files = build_files(durs=(30.0, 30.0, 30.0, 30.0))
        subs = make_subs(files, per_file={
            1: [(0.0, 4.2, "第一句")],
            2: std_pairs(2),
            3: std_pairs(3),
            4: std_pairs(4),
        })
        runs, sents = synth_audio(files, subs, bgm_ns=(2,))
        res = auto_planner.plan_windows(
            files, subs, base_params(timeline_count=2, max_total=100.0,
                                     tail_durations={"t1": 2.0, "t2": 2.3}),
            fake_analyze(runs, sents))
        rows = res["rows"]
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["end_file"], 3)   # 未做 BGM 避让时会落在文件2(33.78)
        self.assertEqual(rows[1]["end_file"], 3)
        self.assertTrue(all(r["end_file"] != 2 for r in rows))
        # 起点可以落在 BGM 集(字幕分组不依赖语音),这里起点随句界自然走
        self.assertIn(rows[1]["start_file"], (1, 2, 3))

    def test_all_bgm_fallback(self):
        # 全部集 BGM → 告警「整剧无人声」,止点避让解除,仍尽力出条
        runs, sents = synth_audio(self.files, self.subs,
                                  bgm_ns=(1, 2, 3, 4))
        res = auto_planner.plan_windows(
            self.files, self.subs, base_params(timeline_count=1, max_total=100.0,
                                               tail_durations={"t1": 2.0}),
            fake_analyze(runs, sents))
        self.assertTrue(any("整剧无人声" in w for w in res["warnings"]), res["warnings"])
        self.assertEqual(len(res["rows"]), 1)


# ---------------------------------------------------------------- f) 65.5% 回退

class TestOverlapPullback(TestPlanWindowsBase):
    def test_pullback_over_65(self):
        # 上一条主片 ≈102.2s;本条自然起点(37.44 开口)造成 ≈66% 重叠(04 口径)
        # → plan_windows 内部把起点后移 ≥1.1s,终态重叠 ≤65%。
        files = build_files()
        subs = make_subs(files, per_file={
            1: [(0.0, 4.2, "开场句"),
                (13.0, 2.0, "甲"), (24.0, 2.0, "乙"), (37.44, 2.0, "丙"),
                (47.44, 2.0, "丁"), (58.44, 2.0, "戊"), (69.44, 2.0, "己"), (80.44, 2.0, "庚")],
            2: [(10.0, 2.0, "A"), (21.0, 2.0, "B"), (32.0, 2.0, "C"), (43.0, 2.0, "D"),
                (54.0, 2.0, "E"), (65.0, 2.0, "F"), (76.0, 2.0, "G"), (87.0, 2.0, "H")],
        })
        runs, sents = synth_audio(files, subs)
        res = auto_planner.plan_windows(
            files, subs,
            base_params(timeline_count=2, min_total=98.0, max_total=130.0,
                        tail_durations={"t1": 2.0, "t2": 2.0}),
            fake_analyze(runs, sents))
        rows = res["rows"]
        self.assertEqual(len(rows), 2)
        natural_start = 37.44 - 0.04          # 未修正时本条起点(首个 ≥下限的开口)
        self.assertGreaterEqual(rows[1]["start_abs"], natural_start + 1.1)
        # 终态相邻重叠(04 口径:重叠/较短主片)≤ 65%
        d0 = rows[0]["end_abs"] - rows[0]["start_abs"]
        d1 = rows[1]["end_abs"] - rows[1]["start_abs"]
        ov = d0 - (rows[1]["start_abs"] - rows[0]["start_abs"])
        self.assertLessEqual(ov / min(d0, d1) * 100.0, 65.0)
        for r in rows:
            self.assertGreaterEqual(r["expected_s"], 98.0)
            self.assertLessEqual(r["expected_s"], 130.0)


# ---------------------------------------------------------------- g) build_plan 端到端

class TestBuildPlanEndToEnd(unittest.TestCase):
    def test_end_to_end_writes_files(self):
        files = build_files()
        subs = make_subs(files)
        runs, sents = synth_audio(files, subs, bgm_ns=(3,))
        tmp = tempfile.mkdtemp(prefix="muxi_plan_")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        with open(os.path.join(tmp, "offsets.json"), "w", encoding="utf-8") as fp:
            json.dump({"total": 360.0, "files": files}, fp, ensure_ascii=False)
        with open(os.path.join(tmp, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
            fp.write("n\ta\tb\ta_abs\tb_abs\ttext\n")
            for (n, a, b, aa, bb, text) in subs:
                fp.write("%d\t%.3f\t%.3f\t%.3f\t%.3f\t%s\n" % (n, a, b, aa, bb, text))
        spec = {"jobId": "t5", "draftName": "测试剧", "materialDir": "M:\\mat",
                "endingDir": "E:\\end", "draftOutputDir": "D:\\draft",
                "timelineCount": 4, "minTotal": 8, "maxTotal": 20, "maxOverlapPct": 65,
                "endPad": 0.35, "startLead": 0.04, "endingSegmentCount": 6,
                "ffmpegPath": "ffmpeg"}

        start_by_n = {int(f["n"]): float(f["start"]) for f in files}

        def fake_probe(ending_dir, ffprobe):
            self.assertEqual(ending_dir, "E:\\end")
            return dict(TAILS)

        def fake_make(ff, src_dir, files_arg):
            return fake_analyze(runs, sents)

        with mock.patch.object(auto_planner, "probe_tail_durations", fake_probe), \
             mock.patch.object(auto_planner, "make_analyze_window", fake_make):
            ret = auto_planner.build_plan(tmp, spec)

        self.assertEqual(len(ret["rows"]), 4)
        self.assertIsInstance(ret["warnings"], list)

        # plan.tsv:表头 + 行数 + 内容
        with open(os.path.join(tmp, "plan.tsv"), encoding="utf-8") as fp:
            lines = fp.read().splitlines()
        self.assertEqual(lines[0], "no\tstart\tend\ttail\ttitle\topen\tendq")
        self.assertEqual(len(lines), 5)
        plan_rows = [dict(zip(lines[0].split("\t"), ln.split("\t"))) for ln in lines[1:]]

        # spec_draft.json:rows 与 plan.tsv 一一对应,绝对秒 ↔ file@at_s 往返一致
        with open(os.path.join(tmp, "spec_draft.json"), encoding="utf-8") as fp:
            sd = json.load(fp)
        self.assertEqual(sd["draft_name"], "测试剧")
        self.assertEqual(sd["source_dir"], "M:\\mat")
        self.assertEqual(sd["ending_dir"], "E:\\end")
        self.assertEqual(sd["drafts_root"], "D:\\draft")
        self.assertEqual(sd["canvas"], {"width": 1080, "height": 1920})
        self.assertEqual(sd["fps"], 30.0)
        self.assertEqual(sd["source_pattern"], "{n}.mp4")
        self.assertEqual(sd["ending_pattern"], "{n}.mp4")
        self.assertEqual(len(sd["rows"]), len(plan_rows))
        for sr, pr in zip(sd["rows"], plan_rows):
            self.assertEqual(sr["idx"], int(pr["no"]))
            self.assertEqual("t%d" % sr["ending"], pr["tail"])
            abs_start = start_by_n[sr["start"]["file"]] + sr["start"]["at_s"]
            abs_end = start_by_n[sr["end"]["file"]] + sr["end"]["at_s"]
            self.assertAlmostEqual(abs_start, float(pr["start"]), delta=0.011)
            self.assertAlmostEqual(abs_end, float(pr["end"]), delta=0.011)
            self.assertGreaterEqual(sr["expected_s"], 8.0)
            self.assertLessEqual(sr["expected_s"], 20.0)
            self.assertTrue(pr["title"].startswith("测试剧-"))
            self.assertTrue(pr["open"])
            self.assertTrue(pr["endq"])

    def test_probe_failure_falls_back(self):
        # 片尾文件在而探测失败 → 记 warning,回退 04 默认片尾时长,段数用 spec 值
        files = build_files()
        subs = make_subs(files)
        runs, sents = synth_audio(files, subs)
        tmp = tempfile.mkdtemp(prefix="muxi_plan_")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        ending_dir = os.path.join(tmp, "endings")
        os.makedirs(ending_dir)
        for n in range(1, 7):
            open(os.path.join(ending_dir, "%d.mp4" % n), "wb").close()
        with open(os.path.join(tmp, "offsets.json"), "w", encoding="utf-8") as fp:
            json.dump({"total": 360.0, "files": files}, fp, ensure_ascii=False)
        with open(os.path.join(tmp, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
            fp.write("n" + chr(9) + "a" + chr(9) + "b" + chr(9) + "a_abs" + chr(9) + "b_abs" + chr(9) + "text" + chr(10))
            for (n, a, b, aa, bb, text) in subs:
                fp.write(("%d" % n) + chr(9) + ("%.3f" % a) + chr(9) + ("%.3f" % b) + chr(9) + ("%.3f" % aa) + chr(9) + ("%.3f" % bb) + chr(9) + text + chr(10))
        spec = {"draftName": "测试剧", "materialDir": "M:\\mat", "endingDir": ending_dir,
                "draftOutputDir": "D:\\draft", "timelineCount": 4, "minTotal": 8,
                "maxTotal": 20, "maxOverlapPct": 65, "endingSegmentCount": 6}

        def fail_probe(ending_dir, ffprobe):
            return {}

        with mock.patch.object(auto_planner, "probe_tail_durations", fail_probe),              mock.patch.object(auto_planner, "make_analyze_window",
                               lambda ff, src, fs: fake_analyze(runs, sents)):
            ret = auto_planner.build_plan(tmp, spec)
        self.assertEqual(len(ret["rows"]), 4)
        self.assertTrue(any("回退 04 默认片尾时长" in w for w in ret["warnings"]), ret["warnings"])
        self.assertTrue(all(r["ending"] in (1, 2, 3, 4, 5, 6) for r in ret["rows"]))

    def test_missing_ending_dir_skips_endings(self):
        # 片尾目录/文件缺失 → 0 段片尾,不排片尾段(draft 不会引用不存在的文件)
        files = build_files()
        subs = make_subs(files)
        runs, sents = synth_audio(files, subs)
        tmp = tempfile.mkdtemp(prefix="muxi_plan_")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        with open(os.path.join(tmp, "offsets.json"), "w", encoding="utf-8") as fp:
            json.dump({"total": 360.0, "files": files}, fp, ensure_ascii=False)
        with open(os.path.join(tmp, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
            fp.write("n" + chr(9) + "a" + chr(9) + "b" + chr(9) + "a_abs" + chr(9) + "b_abs" + chr(9) + "text" + chr(10))
            for (n, a, b, aa, bb, text) in subs:
                fp.write(("%d" % n) + chr(9) + ("%.3f" % a) + chr(9) + ("%.3f" % b) + chr(9) + ("%.3f" % aa) + chr(9) + ("%.3f" % bb) + chr(9) + text + chr(10))
        spec = {"draftName": "测试剧", "materialDir": "M:\\mat",
                "endingDir": os.path.join(tmp, "no_such_endings"),
                "draftOutputDir": "D:\\draft", "timelineCount": 4, "minTotal": 8,
                "maxTotal": 20, "maxOverlapPct": 65, "endingSegmentCount": 6}
        with mock.patch.object(auto_planner, "make_analyze_window",
                               lambda ff, src, fs: fake_analyze(runs, sents)):
            ret = auto_planner.build_plan(tmp, spec)
        self.assertEqual(len(ret["rows"]), 4)
        self.assertTrue(any("片尾库不可用" in w for w in ret["warnings"]), ret["warnings"])
        self.assertTrue(all(r["ending"] == 0 for r in ret["rows"]))
        with open(os.path.join(tmp, "plan.tsv"), encoding="utf-8") as fp:
            lines = fp.read().splitlines()
        self.assertEqual(len(lines), 5)


# ---------------------------------------------------------------- T11: coverage.json 落盘

class TestCoverageJson(TestPlanWindowsBase):
    """T11:build_plan 落盘 coverage.json(每集人声占比 + BGM 标记,预检「BGM 集」项读)。

    口径:n 与 offsets files[].n 一致;coverage=runs 总长/文件时长(2 位小数);
    bgm 沿用 BGM_COVERAGE_MAX 现有阈值;分析失败按现有语义(按无人声处理→BGM 集)
    如实记 coverage:null + error 字段;all_bgm 与「整剧无人声」warning 分支一致。
    """

    def _make_workdir(self):
        tmp = tempfile.mkdtemp(prefix="muxi_cov_")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        with open(os.path.join(tmp, "offsets.json"), "w", encoding="utf-8") as fp:
            json.dump({"total": 360.0, "files": self.files}, fp, ensure_ascii=False)
        with open(os.path.join(tmp, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
            fp.write("n\ta\tb\ta_abs\tb_abs\ttext\n")
            for (n, a, b, aa, bb, text) in self.subs:
                fp.write("%d\t%.3f\t%.3f\t%.3f\t%.3f\t%s\n" % (n, a, b, aa, bb, text))
        return tmp

    @staticmethod
    def _spec():
        return {"draftName": "测试剧", "materialDir": "M:\\mat", "endingDir": "E:\\end",
                "draftOutputDir": "D:\\draft", "timelineCount": 4, "minTotal": 8,
                "maxTotal": 20, "maxOverlapPct": 65, "endPad": 0.35, "startLead": 0.04,
                "endingSegmentCount": 6, "ffmpegPath": "ffmpeg"}

    @staticmethod
    def _want_cov(runs_for_n, dur):
        return round(sum(float(b) - float(a) for (a, b) in runs_for_n) / float(dur), 2)

    def test_plan_windows_returns_coverage_entries(self):
        # plan_windows 返回值新增 coverage/all_bgm:占比即 BGM 判定已算值
        runs, sents = synth_audio(self.files, self.subs, bgm_ns=(3,))
        res = auto_planner.plan_windows(self.files, self.subs, base_params(),
                                        fake_analyze(runs, sents))
        cov = res["coverage"]
        self.assertEqual([e["n"] for e in cov], [1, 2, 3, 4])
        dur_by = {int(f["n"]): float(f["dur"]) for f in self.files}
        for e in cov:
            self.assertNotIn("error", e)
            self.assertAlmostEqual(e["coverage"],
                                   self._want_cov(runs[e["n"]], dur_by[e["n"]]), places=2)
        by_n = {e["n"]: e for e in cov}
        self.assertTrue(by_n[3]["bgm"])            # 占比 0.05 < 10% → BGM 集
        self.assertFalse(by_n[1]["bgm"])
        self.assertFalse(res["all_bgm"])

    def test_build_plan_writes_coverage_json(self):
        # 正常路径:coverage.json 落盘,n 集合与 offsets 一致,值与注入 runs 吻合
        runs, sents = synth_audio(self.files, self.subs, bgm_ns=(3,))
        tmp = self._make_workdir()
        with mock.patch.object(auto_planner, "probe_tail_durations", lambda d, f: dict(TAILS)), \
             mock.patch.object(auto_planner, "make_analyze_window",
                               lambda ff, src, fs: fake_analyze(runs, sents)):
            ret = auto_planner.build_plan(tmp, self._spec())
        # 返回值契约不变:仍只有 rows/warnings 两个键
        self.assertEqual(sorted(ret.keys()), ["rows", "warnings"])
        with open(os.path.join(tmp, "coverage.json"), encoding="utf-8") as fp:
            cov = json.load(fp)
        dur_by = {int(f["n"]): float(f["dur"]) for f in self.files}
        self.assertEqual([e["n"] for e in cov["files"]], sorted(dur_by))
        by_n = {e["n"]: e for e in cov["files"]}
        for n, e in by_n.items():
            self.assertNotIn("error", e)
            self.assertAlmostEqual(e["coverage"],
                                   self._want_cov(runs[n], dur_by[n]), places=2)
        self.assertTrue(by_n[3]["bgm"])            # 夹具:文件3 人声占比低(0.05)
        self.assertFalse(by_n[1]["bgm"])
        self.assertFalse(by_n[2]["bgm"])
        self.assertFalse(by_n[4]["bgm"])
        self.assertFalse(cov["all_bgm"])

    def test_build_plan_all_bgm_flag(self):
        # 全 BGM 夹具:all_bgm true,与「整剧无人声」warning 分支一致
        runs, sents = synth_audio(self.files, self.subs, bgm_ns=(1, 2, 3, 4))
        tmp = self._make_workdir()
        with mock.patch.object(auto_planner, "probe_tail_durations", lambda d, f: dict(TAILS)), \
             mock.patch.object(auto_planner, "make_analyze_window",
                               lambda ff, src, fs: fake_analyze(runs, sents)):
            ret = auto_planner.build_plan(tmp, self._spec())
        self.assertTrue(any("整剧无人声" in w for w in ret["warnings"]), ret["warnings"])
        with open(os.path.join(tmp, "coverage.json"), encoding="utf-8") as fp:
            cov = json.load(fp)
        self.assertTrue(cov["all_bgm"])
        self.assertTrue(all(e["bgm"] for e in cov["files"]))

    def test_build_plan_analysis_failure_recorded(self):
        # 注入文件3 分析抛异常:不崩、排条行为不变(按无人声→BGM 集,止点避让,4 条照出),
        # coverage.json 如实记 coverage:null + bgm:true + error
        runs, sents = synth_audio(self.files, self.subs)      # 文件3 本有正常数据
        base = fake_analyze(runs, sents)

        def raising_make(ff, src, fs):
            def analyze(file_n, ss, dur):
                if int(file_n) == 3:
                    raise RuntimeError("注入:音频分析失败")
                return base(file_n, ss, dur)
            return analyze

        tmp = self._make_workdir()
        with mock.patch.object(auto_planner, "probe_tail_durations", lambda d, f: dict(TAILS)), \
             mock.patch.object(auto_planner, "make_analyze_window", raising_make):
            ret = auto_planner.build_plan(tmp, self._spec())
        self.assertEqual(len(ret["rows"]), 4)
        self.assertTrue(any("文件3 音频分析失败" in w for w in ret["warnings"]),
                        ret["warnings"])
        with open(os.path.join(tmp, "coverage.json"), encoding="utf-8") as fp:
            cov = json.load(fp)
        by_n = {e["n"]: e for e in cov["files"]}
        self.assertIsNone(by_n[3]["coverage"])
        self.assertTrue(by_n[3]["bgm"])            # 现有语义:失败按无人声处理 → BGM 集
        self.assertIn("error", by_n[3])
        self.assertIn("注入:音频分析失败", by_n[3]["error"])
        self.assertNotIn("error", by_n[1])         # 其余文件照常
        self.assertFalse(by_n[1]["bgm"])
        self.assertFalse(cov["all_bgm"])


# ---------------------------------------------------------------- h) adjust_after_report

class TestAdjustAfterReport(unittest.TestCase):
    SAMPLE_OVERLAP = (
        "mode=quality  单条 120–300s  相邻重叠上限 65%  高重叠阈值 70%\n"
        "1   0.00     245.35   242.08  3.27   245.35  F1@0.0    F2@65.4   0.0%    0.0% (第1条)\n"
        "\n❌ 违规 1 项:\n"
        "  - 第4条 与上条重叠 65.5% > 65%(起点需后移 ≥0.9s 至 512.30)\n"
    )
    SAMPLE_TOTAL_LO = (
        "\n❌ 违规 1 项:\n"
        "  - 第7条 成片 118.20s < 120s(下限 2 分钟),止点需后移 1.8\n"
    )
    SAMPLE_TOTAL_HI = (
        "\n❌ 违规 1 项:\n"
        "  - 第2条 成片 301.00s > 300s(上限 5 分钟),止点需前移 1.0\n"
    )

    def test_overlap_sample_shifts(self):
        inst = auto_planner.adjust_after_report(self.SAMPLE_OVERLAP, 1)
        self.assertEqual(inst, {"start_fix": {"4": 512.30}})
        # 无「至 Y」落点的老报文仍回退 shift_start_after
        no_tgt = self.SAMPLE_OVERLAP.replace("(起点需后移 ≥0.9s 至 512.30)", "")
        self.assertEqual(auto_planner.adjust_after_report(no_tgt, 1),
                         {"shift_start_after": 4, "min_gap_s": 1.1})

    def test_overlap_fix_exact_target(self):
        report = (
            "❌ 违规 1 项:\n"
            "  - 第6条 与上条重叠 67.1% > 65%(起点需后移 ≥2.5s 至 232.33)\n"
        )
        self.assertEqual(auto_planner.adjust_after_report(report, 1),
                         {"start_fix": {"6": 232.33}})


    def test_total_low_rescans(self):
        # 契约更新(边界收敛批次):报文带「止点需后移 X」→ end_delta=X+0.1 精确延长;
        # 报文无精确量时才回退 end_fix[no]=None(0.15s 重扫占位)
        self.assertEqual(auto_planner.adjust_after_report(self.SAMPLE_TOTAL_LO, 1),
                         {"end_delta": {"7": 1.9}})

        no_delta = self.SAMPLE_TOTAL_LO.replace("止点需后移 1.8", "")
        self.assertEqual(auto_planner.adjust_after_report(no_delta, 1),
                         {"end_fix": {"7": None}})

    def test_total_high_rescans(self):
        self.assertEqual(auto_planner.adjust_after_report(self.SAMPLE_TOTAL_HI, 2),
                         {"end_fix": {"2": None}})

    def test_speak_cut_speech_end(self):
        report = (
            "❌ 违规 2 项:\n"
            "  - 第3条 止点 212.66 切在人声内（该句讲到 213.53 才完，差 -0.87s）「喝可可以」\n"
            "  - 第6条 止点 351.58 切在人声内（该句讲到 352.99 才完，差 -1.41s）「我们就可以再免费们送您一杯」"
        )
        self.assertEqual(auto_planner.adjust_after_report(report, 1),
                         {"end_fix": {"3": 213.9, "6": 353.36}})

    def test_combined_report_all_parsed(self):
        report = (
            "❌ 违规 3 项:\n"
            "  - 第1条 成片 119.49s < 120s(下限 2 分钟),止点需后移 0.5s\n"
            "  - 第3条 止点 212.66 切在人声内（该句讲到 213.53 才完，差 -0.87s）「喝可可以」\n"
            "  - 第5条 起点 191.63 吃句首 0.47s（该句开口 191.20，应取 191.16）「谢谢谢学长」"
        )
        inst = auto_planner.adjust_after_report(report, 1)
        self.assertEqual(inst["end_delta"], {"1": 0.6})
        self.assertEqual(inst["end_fix"], {"3": 213.9})
        self.assertEqual(inst["start_fix"], {"5": 191.16})

    def test_delta_and_silence_coexist(self):
        # 真素材实况:同一行既有「成片不足」又有「静音不足」。两约束是同一终点的
        # 独立条件(end = max(old+delta, fix+0.01)),互斥会让该行当轮修不到,
        # 且 None 兜底会把精确值覆盖成占位,行五轮空转
        report = (
            "❌ 违规 2 项:\n"
            "  - 第1条 成片 119.34s < 120s（下限 2 分钟），止点需后移 0.7s\n"
            "  - 第1条 止点 116.46 静音仅 0.33s < 0.35s（该句语音结束 116.13，止点应 ≥ 116.48）「经管系大一新生」"
        )
        inst = auto_planner.adjust_after_report(report, 1)
        self.assertEqual(inst["end_delta"], {"1": 0.8})
        self.assertEqual(inst["end_fix"], {"1": 116.48})

    def test_eat_onset_kept_when_it_satisfies_overlap(self):
        # 吃句首「应取 X」≥ 重叠下限「至 Y」:直接用 X(X 是音频开口−lead,更准)
        report = (
            "❌ 违规 2 项:\n"
            "  - 第6条 与上条重叠 65.0% > 65%（起点需后移 ≥0.0s 至 232.33）\n"
            "  - 第6条 起点 233.92 吃句首 0.31s（该句开口 233.66，应取 233.62）「好呦16块」"
        )
        self.assertEqual(auto_planner.adjust_after_report(report, 1),
                         {"start_fix": {"6": 233.62}})

    def test_conflict_shifts_to_next_sub(self):
        # 真冲突(应取 X < 重叠下限 Y):取谁都必引另一半,逐轮漂移不收敛
        # (真跑实测 233.39→231.56→229.83)。→ start_shift,由 patch_plan
        # 移到 Y 之后第一句字幕开口
        report = (
            "❌ 违规 2 项:\n"
            "  - 第6条 与上条重叠 67.1% > 65%（起点需后移 ≥2.5s 至 232.33）\n"
            "  - 第6条 起点 229.83 吃句首 0.51s（该句开口 229.36，应取 229.32）「阿姨两份酸辣土豆丝盖饭在这吃」"
        )
        self.assertEqual(auto_planner.adjust_after_report(report, 1),
                         {"start_shift": {"6": 232.33}})

    def test_novoice_suggestion(self):
        # 分片边界伪静音(04 前向窗口只见下一片头):04 附带「止点建议 ≥ W」落点
        report = (
            "❌ 违规 1 项:\n"
            "  - 第3条 止点 214.20 前 2.5s 内未检出人声，无法确认整句（下一句语音结束 219.01，止点建议 ≥ 219.36）"
        )
        self.assertEqual(auto_planner.adjust_after_report(report, 1),
                         {"end_fix": {"3": 219.37}})

    def test_empty_and_unparsable(self):
        self.assertEqual(auto_planner.adjust_after_report("", 1), {})
        self.assertEqual(auto_planner.adjust_after_report("一切正常 ✅", 1), {})

    def test_round_cap(self):
        self.assertEqual(auto_planner.adjust_after_report(self.SAMPLE_OVERLAP, 12),
                         {"start_fix": {"4": 512.30}})
        self.assertEqual(auto_planner.adjust_after_report(self.SAMPLE_OVERLAP, 13), {})


# ---------------------------------------------------------------- 补充:零重写证据

class TestVoiceForWindowDelegates(unittest.TestCase):
    def test_delegates_to_04(self):
        calls = []

        def fake_speech_runs(ff, path, ss, dur, *a, **kw):
            calls.append((ff, path, ss, dur))
            return [(4.0, 5.0), (5.2, 6.0)], -99.0   # 文件内相对;0.2s 气口 ≤0.60 → 同句

        files = [{"n": 3, "dur": 90.0, "start": 180.0}]
        with mock.patch.object(auto_planner, "speech_runs", fake_speech_runs):
            runs, sents = auto_planner.voice_for_window("ff.exe", "M:\\x", 3, 4.0, 6.0,
                                                        file_dur=90.0)
        self.assertEqual(calls, [("ff.exe", os.path.join("M:\\x", "3.mp4"), 4.0, 6.0)])
        self.assertEqual([(round(a, 6), round(b, 6)) for a, b in runs], [(0.0, 1.0), (1.2, 2.0)])
        self.assertEqual(sents, [(0.0, 2.0)])        # group_sentences(0.60) 归并生效

    def test_dur_capped_by_file_remainder(self):
        captured = []

        def fake_speech_runs(ff, path, ss, dur, *a, **kw):
            captured.append(dur)
            return [], -99.0

        with mock.patch.object(auto_planner, "speech_runs", fake_speech_runs):
            auto_planner.voice_for_window("ff", "M:\\x", 1, 88.0, 6.0, file_dur=90.0)
        self.assertAlmostEqual(captured[0], 2.0, places=6)


# ---------------------------------------------------------------- build_plan 应用修正指令

class TestBuildPlanCorrections(unittest.TestCase):
    def test_shift_correction_applied(self):
        # 稠密句界(0.9s 网格 + 2.7→4.1 局部 1.4s 缺口):基础 hint 吸附到 2.7;
        # +1.1s 后 hint ≈3.36 越过它吸附到 4.1(end_pad 0.05 让收口不滑句)
        files = build_files()
        subs = make_subs(files, per_file={
            1: [(s, 0.4, "s%02d" % k) for k, s in enumerate([
                0, 0.9, 1.8, 2.7, 4.1, 5.0, 5.9, 6.8, 7.7, 8.6, 9.5, 10.4, 11.3,
                12.2, 13.1, 14.0, 14.9, 15.8, 16.7, 17.6, 18.5, 19.4, 20.3, 21.2,
                22.1, 23.0, 23.9, 24.8, 25.7, 26.6])],
        })
        runs, sents = synth_audio(files, subs)
        base = auto_planner.plan_windows(
            files, subs,
            base_params(timeline_count=2, tail_durations={"t1": 2.0, "t2": 2.0},
                        end_pad=0.05),
            fake_analyze(runs, sents))
        self.assertAlmostEqual(base["rows"][1]["start_abs"], 2.66, places=3)
        shifted = auto_planner.plan_windows(
            files, subs,
            base_params(timeline_count=2, tail_durations={"t1": 2.0, "t2": 2.0},
                        end_pad=0.05,
                        corrections={"shift_start_after": 2, "min_gap_s": 1.1}),
            fake_analyze(runs, sents))
        self.assertGreaterEqual(shifted["rows"][1]["start_abs"],
                                base["rows"][1]["start_abs"] + 1.1 - 1e-6)
        self.assertAlmostEqual(shifted["rows"][1]["start_abs"], 4.06, places=3)


if __name__ == "__main__":
    unittest.main()

# ---------------------------------------------------------------- 无字幕纯音频回退

class TestNoSubsAudioFallback(unittest.TestCase):
    """真素材适配:素材无内嵌字幕时,句界退化为整集语音 group_sentences,open/endq 留空。"""

    def _setup_no_subs(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        files = [
            {"n": 1, "dur": 90.0, "start": 0.0, "name": "1.mp4", "w": 1920, "h": 1080, "fps": 30.0},
            {"n": 2, "dur": 90.0, "start": 90.0, "name": "2.mp4", "w": 1920, "h": 1080, "fps": 30.0},
        ]
        (root / "offsets.json").write_text(
            json.dumps({"total": 180.0, "files": files}, ensure_ascii=False), encoding="utf-8")
        # 故意不写 subs_abs.tsv → 无字幕
        (root / "subs_abs.tsv").write_text("n\ta\tb\ta_abs\tb_abs\ttext\n", encoding="utf-8")
        return root, files

    def _analyze(self, files):
        def analyze_window(n, ss, dur):
            # 每集 3 句语音(0-10 / 20-30 / 40-50),句间静音充足
            base = next(f["start"] for f in files if int(f["n"]) == n)
            runs = [(0.0, 10.0), (20.0, 30.0), (40.0, 50.0)]
            sents = [(0.0, 10.0), (20.0, 30.0), (40.0, 50.0)]
            return {"runs": [(max(0.0, a - ss), min(dur, b - ss)) for a, b in runs if b > ss and a < ss + dur],
                    "sentences": [(max(0.0, a - ss), min(dur, b - ss)) for a, b in sents if b > ss and a < ss + dur]}
        return analyze_window

    def test_no_subs_produces_rows_with_empty_text(self):
        root, files = self._setup_no_subs()
        spec = {"timelineCount": 2, "minTotal": 8, "maxTotal": 20, "maxOverlapPct": 65,
                "endPad": 0.35, "startLead": 0.04, "endingSegmentCount": 2,
                "draftName": "t", "materialDir": "x", "endingDir": "y",
                "draftOutputDir": "z", "ffmpegPath": "ffmpeg"}
        (root / "plan_out").mkdir()
        # 片尾探测注入:2 段各 2s
        res = auto_planner.build_plan(
            root, spec, analyze_window=self._analyze(files),
            probe_tail=lambda d, fp: {"t1": 2.0, "t2": 2.0})
        self.assertGreaterEqual(len(res["rows"]), 2)
        self.assertTrue(any("无内嵌字幕" in w for w in res["warnings"]), res["warnings"])
        for r in res["rows"]:
            self.assertEqual(r["open"], "")
            self.assertEqual(r["endq"], "")
        plan_text = (root / "plan.tsv").read_text(encoding="utf-8")
        self.assertIn("no\tstart\tend\ttail\ttitle", plan_text.splitlines()[0])
        self.assertNotIn("open", plan_text.splitlines()[0], "无字幕模式 plan.tsv 不应有 open/endq 列")

    def test_with_subs_keeps_seven_columns(self):
        root, files = self._setup_no_subs()
        (root / "subs_abs.tsv").write_text(
            "n\ta\tb\ta_abs\tb_abs\ttext\n1\t0.0\t10.0\t0.0\t10.0\t你好\n1\t20.0\t30.0\t20.0\t30.0\t世界\n"
            "2\t0.0\t10.0\t90.0\t100.0\t再见\n2\t20.0\t30.0\t110.0\t120.0\t结束\n",
            encoding="utf-8")
        spec = {"timelineCount": 2, "minTotal": 8, "maxTotal": 20, "maxOverlapPct": 65,
                "endPad": 0.35, "startLead": 0.04, "endingSegmentCount": 2,
                "draftName": "t", "materialDir": "x", "endingDir": "y",
                "draftOutputDir": "z", "ffmpegPath": "ffmpeg"}
        res = auto_planner.build_plan(
            root, spec, analyze_window=self._analyze(files),
            probe_tail=lambda d, fp: {"t1": 2.0, "t2": 2.0})
        self.assertGreaterEqual(len(res["rows"]), 2)
        self.assertFalse(any("无内嵌字幕" in w for w in res["warnings"]))
        plan_text = (root / "plan.tsv").read_text(encoding="utf-8")
        self.assertIn("open\tendq", plan_text.splitlines()[0])

# ---------------------------------------------------------------- 质量迭代:吃句首/唯一性/边界余量

class TestQualityGaps(unittest.TestCase):
    """真素材 04 终审暴露的四类缺口。夹具:2 集 × 90s,句子和上一夹具同构。"""

    def _setup(self, subs_extra_text="", vary_text=False):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        files = [
            {"n": 1, "dur": 90.0, "start": 0.0, "name": "1.mp4", "w": 1920, "h": 1080, "fps": 30.0},
            {"n": 2, "dur": 90.0, "start": 90.0, "name": "2.mp4", "w": 1920, "h": 1080, "fps": 30.0},
        ]
        (root / "offsets.json").write_text(
            json.dumps({"total": 180.0, "files": files}, ensure_ascii=False), encoding="utf-8")
        # 字幕开口比人声开口晚 1.2s(真实素材实测),文本全部相同 → 唯一性压力。
        # vary_text=True:句间可区分(苏奇0..3,跨集仍重复),供「需要 ≥2 条」的测试
        # 在跨条开头唯一生效后仍能排满——全同文本夹具只能降级出 1 条。
        subs = []
        sents = []
        for n in (1, 2):
            base = (n - 1) * 90.0
            for k, (a, b) in enumerate([(5.0, 12.0), (25.0, 32.0), (45.0, 52.0), (65.0, 72.0)]):
                text = ("苏奇%d" % k) if vary_text else ("苏奇" + subs_extra_text)
                subs.append((n, a + 1.2, b + 1.2, base + a + 1.2, base + b + 1.2, text))
                sents.append((a, b))
        (root / "subs_abs.tsv").write_text(
            "n\ta\tb\ta_abs\tb_abs\ttext\n" +
            "".join("%d\t%.2f\t%.2f\t%.2f\t%.2f\t%s\n" % r for r in subs), encoding="utf-8")

        def analyze_window(n, ss, dur):
            base = (n - 1) * 90.0
            out_runs, out_sents = [], []
            for a, b in sents:
                rel_a, rel_b = max(0.0, a - ss), min(dur, b - ss)
                if rel_b > rel_a + 0.2:
                    out_runs.append((rel_a, rel_b))
                    out_sents.append((rel_a, rel_b))
            return {"runs": out_runs, "sentences": out_sents}

        return root, files, analyze_window

    def spec(self):
        return {"timelineCount": 2, "minTotal": 8, "maxTotal": 20, "maxOverlapPct": 65,
                "endPad": 0.35, "startLead": 0.04, "endingSegmentCount": 2,
                "draftName": "t", "materialDir": "x", "endingDir": "y",
                "draftOutputDir": "z", "ffmpegPath": "ffmpeg"}

    def test_start_snaps_before_speech_onset(self):
        """字幕开口晚于人声 1.2s:起点必须贴「人声开口 − 0.04」,不吃句首。

        开头句唯一是跨条的,全同文本夹具会降级到 1 条;本测要 ≥2 条验回贴,
        故用句间可区分(跨集仍重复)的文本,保留唯一性压力。"""
        root, files, analyze = self._setup(vary_text=True)
        res = auto_planner.build_plan(root, self.spec(), analyze_window=analyze,
                                      probe_tail=lambda d, fp: {"t1": 2.0, "t2": 2.0})
        self.assertGreaterEqual(len(res["rows"]), 2)
        for r in res["rows"]:
            n, at = r["start_file"], r["start_at"]
            base = (n - 1) * 90.0
            abs_start = base + at
            # 人声句开口集合(绝对秒):起点必须 ≤ 某句开口+0.05(即没有咬进人声内部)
            onsets = [base + 5.0, base + 25.0, base + 45.0, base + 65.0]
            ok = any(abs_start <= o + 0.06 for o in onsets)
            self.assertTrue(ok, "第%d条 起点 %.2f 咬进人声(最近开口 %s)" % (
                r["no"], abs_start, min(onsets, key=lambda o: abs(o - abs_start))))

    def test_opening_uniqueness_enforced(self):
        """全部字幕同文本时,开头句必须互不相同(跳过已用开口,取下一句)。

        开头唯一是跨条的(04 终审「第2/6条 开头相同:苏奇」):已用开口文本
        全剧不再做起点。全剧同文本 → 第 2 条没有未用开口句可跳,按
        「尽力而为」降级只出 1 条并告警,绝不重复开头。"""
        root, files, analyze = self._setup()
        res = auto_planner.build_plan(root, self.spec(), analyze_window=analyze,
                                      probe_tail=lambda d, fp: {"t1": 2.0, "t2": 2.0})
        opens = [r["open"] for r in res["rows"] if r["open"]]
        self.assertEqual(len(opens), len(set(opens)), "开头句重复:%s" % opens)
        # 跨条唯一生效的直接后果:全同文本素材第 2 条排条失败(无未用开口句),降级 1 条
        self.assertEqual(len(res["rows"]), 1)
        self.assertTrue(any("排条失败" in w for w in res["warnings"]), res["warnings"])

    def test_min_duration_margin(self):
        """任何一条的主片+片尾不得贴死下限(≥ minTotal + 0.1)。"""
        root, files, analyze = self._setup()
        res = auto_planner.build_plan(root, self.spec(), analyze_window=analyze,
                                      probe_tail=lambda d, fp: {"t1": 2.0, "t2": 2.0})
        for r in res["rows"]:
            self.assertGreaterEqual(r["expected_s"], 8.1,
                                    "第%d条 expected_s=%.2f 贴死下限" % (r["no"], r["expected_s"]))

    def test_adjust_parses_speech_and_duplicate_violations(self):
        report = ("❌ 违规 10 项:\n"
                  "  - 第3条 起点 106.51 吃句首 0.19s（该句开口 106.36，应取 106.32）「地震能做到」\n"
                  "  - 第2条 止点 181.30 静音仅 0.35s < 0.35s（该句语音结束 180.95，止点应 ≥ 181.30）「都累一上午了」\n"
                  "  - 第20条 成片 119.90s < 120s（下限 2 分钟），止点需后移 0.1s\n"
                  "  - 第2/6条 开头相同：苏奇\n")
        inst = auto_planner.adjust_after_report(report, 1)
        self.assertEqual(inst.get("start_fix", {}).get("3"), 106.32)
        self.assertEqual(inst.get("end_fix", {}).get("2"), 181.30)
        self.assertEqual(inst.get("end_delta", {}).get("20"), 0.2)  # 0.1 + 0.1 贴边余量
        # 成片越界带「止点需后移 X」= end_delta 精确延长;无精确量才回退 end_fix None 占位
        self.assertIn("20", inst.get("end_delta", {}), "成片越界应有修正指令")
