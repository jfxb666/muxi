# -*- coding: utf-8 -*-
"""auto_planner.py — 幕析 M1 自动排条器(M1 唯一新算法,设计见 docs/plans/2026-11-08-m1-design.md §4)。

核心纪律:音频包络判据零重写。
  20ms RMS 包络 / 噪声底 8% 分位 / +10dB 阈值 / <160ms 归并,全部直接 import
  skills/duanju-cut-planning/scripts/04_validate_plan.py 的 speech_runs(L137)与
  group_sentences(L163)(该文件 argparse 在 main() 内且有 __main__ 保护,可安全 import);
  句内停顿 0.60s = 04 --sentence-pau 默认。绝不把阈值抄进来重算一遍。

口径(cut-planning-rules.md §0c 20 条批量 + §4c + 01-启动说明 §五):
  单条 120–300s(含片尾);起点贴句开口 −startLead(0.04s);止点=人声句尾收口 +
  ≥endPad(0.35s)静音且不越下一句开口(帧取整补偿再后移 ≈0.068s);
  相邻重叠 ≤maxOverlapPct(65%,按 04 口径「重叠/较短条主片」校验并留 0.5% 余量);
  片尾按段数均分、相邻不重复;人声占比 <10% 的 BGM 集不做收尾。

输入:<workDir>/offsets.json(01_timeline 产出)、<workDir>/subs_abs.tsv(03_merge_ocr 产出,
      列 n a b a_abs b_abs text,制表符分隔)。
输出:<workDir>/plan.tsv(no/start/end/tail/title/open/endq,绝对秒 2 位小数)、
      <workDir>/spec_draft.json(multitimeline_builder 的 spec)、
      <workDir>/coverage.json(每集人声占比+BGM 标记,M2 预检读);返回 {rows, warnings}。

单测:tests/test_planner.py —— 全部注入合成 analyze_window,不碰真 ffmpeg/真音频。
"""
import bisect
import csv
import importlib
import json
import os
import re
import subprocess
import sys
from collections import Counter

# ---- 判据零重写:直接复用 04_validate_plan 的包络实现 ----
_HERE = os.path.dirname(os.path.abspath(__file__))
_SCRIPTS_04 = os.path.normpath(os.path.join(_HERE, os.pardir, "duanju-cut-planning", "scripts"))
if _SCRIPTS_04 not in sys.path:
    sys.path.insert(0, _SCRIPTS_04)
_v04 = importlib.import_module("04_validate_plan")
speech_runs = _v04.speech_runs            # 8% 分位 / +10dB / 160ms 全在其默认参数里
group_sentences = _v04.group_sentences
DEFAULT_TAIL_04 = dict(_v04.DEFAULT_TAIL)  # 04 L67:t1..t6 默认片尾时长(仅探测失败时回退)

# ---- 常量(来源注明;除注明外均为任务书 T5 定死值,非新造阈值)----
SENTENCE_PAUSE_S = 0.60      # 04 --sentence-pau 默认:句内停顿上限
FRAME_COMP_S = 0.068         # 帧取整补偿(设计 §7「后移 0.06–0.08s」;30fps 定 0.068)
BGM_COVERAGE_MAX = 0.10      # 人声占比 <10% 判 BGM 集(任务书 T5)
OV_MARGIN_PCT = 0.5          # 重叠校验余量 0.5%(任务书「按 04 口径算并留 0.5% 余量」)
NEXT_ONSET_GUARD_S = 0.02    # 止点上限不越下一句开口 −0.02s(任务书)
CORRECTION_SHIFT_S = 1.1     # 04 报告重叠超限的起点回退量(实测 65.5% 坑,任务书)
START_RETRY_STEP_S = 2.0     # 句尾扫不到时「起点 +2s 重试」(任务书)
WIN_BACK_S = 2.5             # 止点分析窗前置量(04 --win 默认)
ENDQ_TOL_S = 0.02            # 末句定位容差:a_abs ≤ 止点 + 0.02
DISJOINT_GAP_S = 0.5         # 重叠修正兜底:起点退到上一条止点之后(实现选择,保证严格不相交)
MAX_END_SLIDES = 5           # 止点向后顺延上限(任务书「最多 5 句」)
MAX_START_RETRIES = 3        # 起点 +2s 重试上限
MAX_OVERLAP_RETRIES = 3      # 重叠回退上限
MAX_TAIL_SEGMENTS = 12       # 片尾段数探测上限(实现选择,防瞎扫)
_ADJUST_MAX_ROUND = 12       # 校验修正轮数上限(与 run_pipeline MAX_VALIDATE_ROUNDS 同步;密集对话逐句回退实测需 6+ 步)
_EPS = 1e-6


# ---------------------------------------------------------------- 绝对秒 ↔ 文件内换算

def abs_to_file_at(abs_s, files):
    """绝对秒 → (文件号, 文件内相对秒)。

    files 须含 start/dur/n 键(01_timeline 的 offsets.json 结构),按 start 递增。
    定死行为:文件区间 [start, start+dur) 右开;容差 1e-6 内贴着文件末尾的绝对秒
    归下一文件开头;恰好等于全剧总长或更晚 → None;负数 → ValueError。
    """
    t = float(abs_s)
    if t < 0:
        raise ValueError("绝对秒为负: %r" % (abs_s,))
    starts = [float(f["start"]) for f in files]
    k = bisect.bisect_right(starts, t + _EPS) - 1
    if k < 0:
        raise ValueError("绝对秒早于首个文件: %r" % (abs_s,))
    f = files[k]
    st, du = float(f["start"]), float(f["dur"])
    if t < st + du - _EPS:
        return (int(f["n"]), max(0.0, t - st))
    # 落在本文件末尾容差带 → 归下一文件开头;没有下一文件(=总长处)→ 越界
    if k + 1 < len(files):
        nf = files[k + 1]
        return (int(nf["n"]), max(0.0, t - float(nf["start"])))
    return None


# ---------------------------------------------------------------- 字幕句界

def sentence_spans(subs_rows, files=None):
    """subs 行 [(n, a, b, a_abs, b_abs, text)] → [(file_n, a, b, text, a_abs, b_abs)],按时间排序。"""
    out = []
    for r in subs_rows:
        n, a, b, a_abs, b_abs, text = r
        out.append((int(n), float(a), float(b), str(text), float(a_abs), float(b_abs)))
    out.sort(key=lambda s: (s[4], s[0], s[1]))
    return out


def next_onset_after(spans, t_abs, file_n=None):
    """spans 中第一个开口 a_abs > t_abs 的句(可限文件);无 → None。"""
    best = None
    for s in spans:
        if file_n is not None and s[0] != file_n:
            continue
        if s[4] > t_abs + _EPS and (best is None or s[4] < best):
            best = s[4]
    return best


def endq_text(spans, end_abs):
    """末句文本:最后一个 a_abs ≤ 止点+0.02 的字幕句(04 seg_at 口径收紧);兜底放宽。"""
    best = None
    for s in spans:
        if s[4] <= end_abs + ENDQ_TOL_S:
            best = s
    if best is not None:
        return best[3]
    for s in spans:
        if s[5] <= end_abs + 1.0:
            best = s
    return best[3] if best else ""


def clip_text(s, n=28):
    """open/endq 截断 ≤28 字,并去掉制表/换行(plan.tsv 制表符分隔)。"""
    s = (s or "").replace("\t", " ").replace("\r", " ").replace("\n", " ").strip()
    return s[:n]


# ---------------------------------------------------------------- 音频包络(真实现,判据复用 04)

def _natural_sorted(names, exts):
    """目录名自然序过滤:media 文件按「数字当数字比」排,与 run_pipeline.media_files 同口径。"""
    picked = [n for n in names if n.lower().endswith(exts)]
    return sorted(picked, key=lambda n: [int(p) if p.isdigit() else p
                                         for p in re.split(r"(\d+)", n)])


def media_path_for(src_dir, file_n, name=None):
    """编号 → 素材文件路径:优先 offsets 记下的真实文件名(name),缺失时按编号猜。

    素材常见命名是 01.mp4/001.mp4(示例素材如此),按「id+'.mp4'」硬拼会找不到文件,
    音频包络拿到空 PCM → 判成整剧无人声 → plan 为空、validate 13 轮不通过。
    """
    if name:
        candidate = os.path.join(src_dir, str(name))
        if os.path.exists(candidate):
            return candidate
    guess = os.path.join(src_dir, "%d.mp4" % int(file_n))
    if os.path.exists(guess):
        return guess
    try:
        names = _natural_sorted(os.listdir(src_dir), (".mp4", ".mov", ".mkv"))
    except OSError:
        return guess
    idx = int(file_n)
    return os.path.join(src_dir, names[idx - 1]) if 0 < idx <= len(names) else guess


def voice_for_window(ff, src_dir, file_n, ss, dur, file_dur=None, pause=SENTENCE_PAUSE_S,
                     name=None):
    """取 [ss, ss+dur] 窗的人声 runs 与句子边界(**秒,ss 起的窗口相对**)。

    真实现:04 的 speech_runs(默认 8% 分位/+10dB/160ms 归并,零重写)+
    group_sentences(pause=0.60,04 --sentence-pau 默认)。
    speech_runs 返回文件内相对秒(其内部 t = ss + …),此处统一转成窗口相对秒
    ——坐标契约:pick_end/search_end/first_speech_onset_after 全部按窗口相对消费。
    ss<0 截 0;dur 封顶文件剩余(file_dur 提供时)。
    """
    ss = max(0.0, float(ss))
    dur = float(dur)
    if file_dur is not None:
        dur = min(dur, float(file_dur) - ss)
    if dur <= 0.05:
        return [], []
    path = media_path_for(src_dir, file_n, name)
    runs, _base = speech_runs(ff, path, ss, dur)
    runs = [(max(0.0, float(a) - ss), min(dur, float(b) - ss))
            for a, b in runs if float(b) - ss > 0.0]
    sentences = group_sentences(runs, pause)
    return ([(float(a), float(b)) for a, b in runs],
            [(float(a), float(b)) for a, b in sentences])


def make_analyze_window(ff, src_dir, files):
    """真分析器:analyze_window(file_n, ss, dur) -> {runs, sentences}。

    runs=[(a,b)] 文件内相对;sentences=[(a,b,text)],文本由字幕层另行定位(音频无文本)。
    """
    dur_by_n = {int(f["n"]): float(f["dur"]) for f in files}
    name_by_n = {int(f["n"]): f.get("name") for f in files}

    def analyze(file_n, ss, dur):
        runs, sents = voice_for_window(ff, src_dir, file_n, ss, dur,
                                       file_dur=dur_by_n.get(int(file_n)),
                                       name=name_by_n.get(int(file_n)))
        return {"runs": runs, "sentences": [(a, b, "") for a, b in sents]}

    return analyze


# ---------------------------------------------------------------- 起点候选

def pick_start(spans, file_n, t_hint, start_lead, skip_texts=None):
    """该文件内 ≥t_hint 的第一个句开口;起点 = 开口 − start_lead(不小于 0)。

    spans 为 sentence_spans 输出。skip_texts:已用过的开头句文本(开头唯一性),
    命中的句直接跳过。返回 (起点文件内秒, 句 tuple);该文件没有更多句 → None。
    """
    skip = skip_texts or set()
    for s in spans:
        if s[0] != file_n:
            continue
        if s[3] and s[3] in skip:
            continue
        if s[1] >= float(t_hint) - _EPS:
            return (max(0.0, s[1] - float(start_lead)), s)
    return None


def first_speech_onset_after(analyze_window, file_n, fdur, start_abs, back=2.5):
    """start_abs 处(含覆盖它的那一句)之后的第一个人声开口(绝对秒)。

    字幕开口常晚于人声开口(真素材实测 0.1~1.3s),按字幕取起点会「吃句首」
    ——04 终审红线。本函数给出真实人声开口,调用方据此回退起点。
    分析失败/窗口不足 → None(调用方保持原起点)。"""
    ss = max(0.0, start_abs - back)
    dur = min(fdur - ss, back + 5.0)
    if dur < 0.5:
        return None
    try:
        data = analyze_window(file_n, ss, dur) or {}
    except Exception:
        return None
    best = None
    for a, b in (data.get("runs") or []):
        ra, rb = ss + float(a), ss + float(b)
        if rb >= start_abs - 0.05 and (best is None or ra < best):
            best = ra
    return best


# ---------------------------------------------------------------- 止点

def pick_end(runs, sentences, file_n, dur, t_min, end_pad, fps=30):
    """从 t_min 起找第一个合法「句尾收口」止点(文件内相对秒)。

    合法 = 止点 = 句尾人声结束点 r_end + end_pad + 帧取整补偿(FRAME_COMP_S,随帧率
    不降于 2 帧),且 ≤ dur(分析窗右沿/上限),且不越下一句开口或下一 run 开口 −
    NEXT_ONSET_GUARD_S。本句太贴下一句 → 内部顺延下一句;窗口内无合法收口 → None
    (调用方滑到下一文件再试)。
    """
    fps_v = float(fps) if fps else 30.0
    comp = max(FRAME_COMP_S, 2.0 / fps_v)
    sents = sorted((float(s[0]), float(s[1])) for s in sentences)
    run_starts = sorted(float(r[0]) for r in runs)
    limit = float(dur) - _EPS
    t_min = float(t_min)
    for (a, b) in sents:
        if b < t_min - _EPS:
            continue
        end = b + float(end_pad) + comp
        if end > limit:
            return None          # 窗口右沿装不下,后续句只会更晚
        nxt = None
        for (a2, _b2) in sents:
            if a2 > b + _EPS:
                nxt = a2
                break
        ri = bisect.bisect_right(run_starts, b + _EPS)
        if ri < len(run_starts):
            ra = run_starts[ri]
            if nxt is None or ra < nxt:
                nxt = ra
        if nxt is not None and end > nxt - NEXT_ONSET_GUARD_S:
            continue             # 静音不足/贴下一句 → 顺延下一句
        return end
    return None


# ---------------------------------------------------------------- 片尾分配

def allocate_endings(count, segments):
    """20 条/6 段 → [1,2,…,6,1,2,…](round-robin);次数 base 均分、余数从第 1 段起多分,
    相邻不重复。断言两条性质,违反即抛 AssertionError。"""
    count = int(count)
    segments = int(segments)
    if count < 0 or segments <= 0:
        raise ValueError("allocate_endings(%d, %d) 参数不合法" % (count, segments))
    out = [(k % segments) + 1 for k in range(count)]
    base, rem = divmod(count, segments)
    got = [out.count(s) for s in range(1, segments + 1)]
    want = [base + (1 if s < rem else 0) for s in range(segments)]
    assert got == want, "片尾均分失败:%s ≠ %s" % (got, want)
    if segments > 1:
        assert all(out[k] != out[k + 1] for k in range(count - 1)), "片尾相邻重复:%s" % out
    return out


# ---------------------------------------------------------------- 主循环

def plan_windows(files, subs, params, analyze_window):
    """均匀铺 timelineCount 条(依赖注入:analyze_window 可为合成替身)。

    params: timeline_count / min_total / max_total / max_overlap_pct / end_pad /
            start_lead / tail_durations{tN:秒} / fps / draft_name / corrections(可选)。
    返回 {rows, warnings, coverage, all_bgm};rows 元素含 no/start/end(绝对秒,2 位小数)/
    tail/title/open/endq/start_file/start_at/end_file/end_at/ending/expected_s/main_s,
    以及内部全精度 start_abs/end_abs;coverage=[{n, coverage, bgm}](占比即下方 BGM
    判定已算值;分析失败的文件为 {n, coverage:None, bgm:True, error},与「按无人声
    处理」分支一致),all_bgm=全部文件判 BGM。尽力而为,不抛。
    """
    warnings = []
    files_sorted = sorted(files, key=lambda f: float(f["start"]))
    if not files_sorted:
        return {"rows": [], "warnings": ["offsets 无文件,无法排条"],
                "coverage": [], "all_bgm": False}
    tl = int(params.get("timeline_count", 20))
    min_total = float(params.get("min_total", 120.0))
    max_total = float(params.get("max_total", 300.0))
    max_ov = float(params.get("max_overlap_pct", 65.0))
    end_pad = float(params.get("end_pad", 0.35))
    start_lead = float(params.get("start_lead", 0.04))
    fps = float(params.get("fps") or 30.0)
    draft_name = str(params.get("draft_name") or "draft")
    tails = dict(params.get("tail_durations") or {})
    corr = params.get("corrections") or {}
    corr_no = int(corr.get("shift_start_after") or 0)
    corr_gap = float(corr.get("min_gap_s") or 0.0)
    if not tails:
        warnings.append("片尾库不可用,本次不附加片尾段")
    # 片尾段号 0 = 本条不附加片尾(draft 侧 row["ending"] 为 0 时跳过)
    endings = allocate_endings(tl, len(tails)) if tails else [0] * tl

    pos_by_n = {int(f["n"]): k for k, f in enumerate(files_sorted)}

    # ---- BGM 判定:该文件 runs 总长/文件时长 < 10% → 不做收尾(起点照常)----
    # 同一批已算占比顺手收集为 coverage 条目(T11 落盘 coverage.json,不重算不注新阈值)
    bgm = {}
    coverage = []
    audio_rows = []
    subs_spans = sentence_spans(subs, files_sorted)
    for f in files_sorted:
        n = int(f["n"])
        err = None
        try:
            data = analyze_window(n, 0.0, float(f["dur"])) or {}
        except Exception as exc:
            warnings.append("文件%d 音频分析失败(%s),按无人声处理" % (n, exc))
            data = {}
            err = str(exc)
        runs = data.get("runs") or []
        # 真素材适配:起点必须贴「人声开口」(字幕开口可晚于人声数秒,按字幕取起点
        # 会吃句首——04 终审实测)。把整集 group_sentences 的语音句收成「音频句
        # spans」作为起点候选;字幕 spans 只用于 open/endq 文本。
        fst = float(f["start"])
        for sent_row in (data.get("sentences") or []):
            a, b = sent_row[0], sent_row[1]
            abs_a, abs_b = fst + float(a), fst + float(b)
            # 覆盖文本:取与音频句相交的字幕行(最后一条开口 ≤ 音频句尾的)
            text = ""
            for s in subs_spans:
                if s[4] <= abs_b + 0.3 and s[5] >= abs_a - 0.3:
                    text = s[3]
            audio_rows.append((n, float(a), float(b), abs_a, abs_b, text))
        cov = sum(float(b) - float(a) for a, b in runs) / max(float(f["dur"]), _EPS)
        bgm[n] = cov < BGM_COVERAGE_MAX
        entry = {"n": n, "coverage": None if err is not None else round(cov, 2),
                 "bgm": bool(bgm[n])}
        if err is not None:
            entry["error"] = err
        coverage.append(entry)
    bgm_ns = sorted(n for n in bgm if bgm[n])
    all_bgm = len(bgm_ns) == len(bgm)

    spans = sentence_spans(audio_rows, files_sorted)
    if not spans:
        return {"rows": [], "warnings": ["无字幕且无人声句,无法排条"],
                "coverage": coverage, "all_bgm": all_bgm}
    if not subs_spans:
        warnings.append("素材无内嵌字幕:open/endq 留空,唯一性校验跳过(句界全按人声)")
    if all_bgm:
        warnings.append("整剧无人声,句尾判定不可靠(全部文件按 BGM 处理,止点避让解除)")
    elif bgm_ns:
        warnings.append("文件 %s 人声占比 <%.0f%%,判 BGM 集:止点避开、起点照常"
                        % (",".join(str(x) for x in bgm_ns), BGM_COVERAGE_MAX * 100))
    elif bgm_ns:
        warnings.append("文件 %s 人声占比 <%.0f%%,判 BGM 集:止点避开、起点照常"
                        % (",".join(str(x) for x in bgm_ns), BGM_COVERAGE_MAX * 100))

    def end_ok(n):
        return all_bgm or not bgm[n]

    def search_end(start_abs, tail_s):
        """从 start+minTotal−tail 起向后扫句尾收口;跳过 BGM 文件;主片不越上限。
        返回 (end_abs, file_n, at_s) 或 None。"""
        # 真素材 04 回归:第20条 119.90<120——止点贴下限会被 plan.tsv 的 2 位小数
        # 四舍五入吃掉边界,下限内缩 0.12s 余量
        t_min_abs = max(start_abs + min_total - tail_s + MIN_TOTAL_MARGIN_S, start_abs + 0.5)
        upper_abs = start_abs + max_total - tail_s
        loc = abs_to_file_at(t_min_abs, files_sorted)
        if loc is None:
            return None
        fn0, at0 = loc
        tried = 0
        for fi in range(pos_by_n[fn0], len(files_sorted)):
            f = files_sorted[fi]
            n = int(f["n"])
            fst, fdur = float(f["start"]), float(f["dur"])
            if not end_ok(n):
                continue
            up_rel = upper_abs - fst
            if up_rel <= _EPS:
                break                      # 本文件起已超主片上限,后续更晚
            at_min = at0 if fi == pos_by_n[fn0] else 0.0
            win_end = min(fdur, up_rel)
            ss = max(0.0, at_min - WIN_BACK_S)
            if win_end - ss < 0.2:
                continue
            tried += 1
            if tried > MAX_END_SLIDES:
                break
            try:
                data = analyze_window(n, ss, win_end - ss) or {}
            except Exception as exc:
                warnings.append("文件%d 音频分析失败(%s)" % (n, exc))
                continue
            # 坐标修正:analyze/sentences 是 ss 起的窗口相对秒,pick_end 的 t_min/limit
            # 必须同一坐标系(此前混用文件相对秒,小窗口下会把合法句尾全部跳过)
            end_at = pick_end(data.get("runs") or [], data.get("sentences") or [],
                              n, win_end - ss, at_min - ss, end_pad, fps)
            if end_at is not None:
                return (fst + ss + end_at, n, ss + end_at)
            # 本文件窗口内无合法收口 → 顺延下一文件(「最多 5 句」预算由 MAX_END_SLIDES 承担)
        return None

    rows = []
    prev = None
    # 开头句唯一是跨条的(04 终审:「第2/6条 开头相同:苏奇」):已用开口文本全剧不再做起点。
    # 全剧同文本、无未用句可跳时按「尽力而为」降级——该条排条失败并告警,绝不重复开头。
    used_open = set()
    for i in range(tl):
        no = i + 1
        seg = endings[i] if i < len(endings) else 0
        tail_key = "t%d" % seg
        tail_s = float(tails.get(tail_key, 0.0))
        # 起点下限:上一条起点 + 上一条主片 ×(1 −(上限−0.5%)/100)→ 保证相邻重叠 ≤ 上限
        if prev is None:
            hint = spans[0][4]             # 首条:第 1 个有字幕文件的第一个句开口
        else:
            hint = prev["start_abs"] + prev["main_s"] * (1.0 - (max_ov - OV_MARGIN_PCT) / 100.0)
        if corr_no == no and corr_gap > 0:
            hint = (hint if prev is not None else spans[0][4]) + corr_gap
        # 04 修正指令:吃句首的「应取 X」= 精确起点,直接作为 hint(X 已含 −start_lead)
        corr_start_fix = (corr.get("start_fix") or {}).get(str(no))
        if corr_start_fix:
            hint = float(corr_start_fix)

        picked = None
        start_retries = 0
        ov_fixes = 0
        used_endq = set()   # 结尾句唯一只约束本条重试(跨条收尾由片尾分段轮换避免重复)
        while True:
            loc = abs_to_file_at(hint, files_sorted)
            if loc is None:
                break                      # 素材尽头
            fn0, at_hint = loc
            ps = None
            fn_use = None
            for fi in range(pos_by_n[fn0], len(files_sorted)):
                f = files_sorted[fi]
                th = at_hint if fi == pos_by_n[fn0] else 0.0
                got = pick_start(spans, int(f["n"]), th, start_lead, skip_texts=used_open)
                if got:
                    ps, fn_use = got, int(f["n"])
                    break
            if ps is None:
                break                      # 后面没有句了
            start_at, sent = ps
            start_abs = float(files_sorted[pos_by_n[fn_use]]["start"]) + start_at

            # 起点音频校验:字幕开口常晚于人声开口(真素材实测 0.1~1.3s),
            # 按字幕取起点会「吃句首」——回退到该句人声开口 − start_lead
            fdur_use = float(files_sorted[pos_by_n[fn_use]]["dur"])
            onset = first_speech_onset_after(analyze_window, fn_use, fdur_use, start_abs)
            if onset is not None and onset < start_abs - 0.05:
                new_start = max(0.0, onset - start_lead)
                if prev is None or new_start >= prev["start_abs"] + 0.05:
                    start_abs = new_start
                    start_at = new_start - float(files_sorted[pos_by_n[fn_use]]["start"])

            end_info = search_end(start_abs, tail_s)
            if end_info is None:
                start_retries += 1
                if start_retries > MAX_START_RETRIES:
                    break
                hint = start_abs + START_RETRY_STEP_S
                continue
            end_abs, e_fn, e_at = end_info
            # 04 修正指令:静音不足「止点应 ≥ X」→ 抬到 X+0.01;成片越界 → 止点延长 0.15s
            corr_end_raw = (corr.get("end_fix") or {}).get(str(no))
            if str(no) in (corr.get("end_fix") or {}):
                # end_abs 变了,file@at 必须重算,否则 plan.tsv(abs)与 spec_draft(file@at)不一致
                loc_fix = abs_to_file_at(end_abs, files_sorted)
                if loc_fix is not None:
                    e_fn, e_at = loc_fix
                end_abs = (end_abs + 0.15) if corr_end_raw is None else max(end_abs, float(corr_end_raw) + 0.01)
            elif (corr.get("end_delta") or {}).get(str(no)) is not None:
                # end_delta:成片越界报文带「止点需后移 Xs」精确量 → 直接延长并重算 file@at
                end_abs += float(corr["end_delta"][str(no)])
                loc_fix = abs_to_file_at(end_abs, files_sorted)
                if loc_fix is not None:
                    e_fn, e_at = loc_fix
            main_s = end_abs - start_abs

            # 唯一性:结尾句已用过 → 推迟到本句之后重挑(受重试预算约束)
            eq_text = endq_text(spans, end_abs)
            if eq_text and eq_text in used_endq:
                start_retries += 1
                if start_retries > MAX_START_RETRIES:
                    break
                hint = end_abs + 0.1
                continue

            # 相邻重叠(04 口径:重叠 = d_prev − gap,分母取较短主片)+ 0.5% 余量
            if prev is not None:
                gap = start_abs - prev["start_abs"]
                ov = prev["main_s"] - gap
                mn = min(prev["main_s"], main_s)
                ratio = (ov / mn * 100.0) if mn > _EPS else 0.0
                lim = max_ov - OV_MARGIN_PCT
                if ratio > lim:
                    if ov_fixes >= MAX_OVERLAP_RETRIES:
                        warnings.append("第%d条 与上条重叠 %.1f%% 仍 > %.1f%%(修正 %d 次未果),留待 04 终审"
                                        % (no, ratio, lim, ov_fixes))
                    else:
                        ov_fixes += 1
                        if ov_fixes <= 2:
                            # 后移到 ≤(上限−0.5%),再多让出一个句内停顿以跳过当前句
                            delta = ov - (lim / 100.0) * mn + SENTENCE_PAUSE_S
                            hint = start_abs + max(delta, 0.1)
                        else:
                            hint = prev["end_abs"] + DISJOINT_GAP_S   # 兜底:退到上条止点之后
                        continue

            picked = {
                "no": no,
                "start": round(start_abs, 2), "end": round(end_abs, 2),
                "tail": tail_key, "title": "%s-%02d" % (draft_name, no),
                "open": clip_text(sent[3]), "endq": clip_text(eq_text),
                "start_file": fn_use, "start_at": round(start_at, 3),
                "end_file": e_fn, "end_at": round(e_at, 3),
                "ending": seg, "expected_s": round(main_s + tail_s, 2),
                "main_s": main_s, "start_abs": start_abs, "end_abs": end_abs,
            }
            if sent[3]:
                used_open.add(sent[3])
            if eq_text:
                used_endq.add(eq_text)
            break

        if picked is not None:
            rows.append(picked)
            prev = picked
        else:
            warnings.append("第%d条 排条失败:起点 %.2fs 附近找不到合规句尾(素材或句界不足),跳过"
                            % (no, max(hint, 0.0)))

    for k, r in enumerate(rows):
        r["no"] = k + 1
        r["title"] = "%s-%02d" % (draft_name, k + 1)
    if len(rows) < tl:
        warnings.append("实际排出 %d 条 < 目标 %d 条" % (len(rows), tl))
    return {"rows": rows, "warnings": warnings, "coverage": coverage, "all_bgm": all_bgm}


# ---------------------------------------------------------------- 片尾时长探测(真实现)

def probe_tail_durations(ending_dir, ffprobe, max_segments=MAX_TAIL_SEGMENTS):
    """ffprobe 逐个探测 endingDir/{n}.mp4 时长 → {"t1": 秒, ...};断号即止。
    探测失败/目录不存在 → {}(调用方回退 04 默认片尾时长)。"""
    out = {}
    if not ending_dir or not ffprobe or not os.path.isdir(ending_dir):
        return out
    for n in range(1, int(max_segments) + 1):
        p = os.path.join(ending_dir, "%d.mp4" % n)
        if not os.path.exists(p):
            break
        try:
            r = subprocess.run(
                [ffprobe, "-v", "error", "-show_entries", "format=duration",
                 "-of", "default=nw=1:nk=1", p],
                capture_output=True, timeout=30)
            d = float(r.stdout.decode("utf-8", "ignore").strip().splitlines()[0])
            out["t%d" % n] = d
        except Exception:
            break
    return out


# ---------------------------------------------------------------- 04 报告 → 修正指令

_RE_OVERLAP = re.compile(r"第(\d+)条\s+与上条重叠\s+[\d.]+%")
_RE_TOTAL_LO = re.compile(r"第(\d+)条\s+成片\s+[\d.]+s\s+<")
_RE_TOTAL_HI = re.compile(r"第(\d+)条\s+成片\s+[\d.]+s\s+>")
# 真素材 04 回归新增:吃句首(带「应取 X」精确修正)/ 静音不足(带「止点应 ≥ X」)
_RE_EAT_ONSET = re.compile(r"第(\d+)条\s+起点\s+[\d.]+s?\s*吃句首\s+[\d.]+s（该句开口\s+[\d.]+，应取\s+([\d.]+)）")
_RE_END_FIX = re.compile(r"第(\d+)条\s+止点\s+[\d.]+\s+静音仅\s+[\d.]+s\s+<\s+[\d.]+s（该句语音结束\s+[\d.]+，止点应\s+≥\s+([\d.]+)）")
_RE_SPEAK_CUT = re.compile(r"第(\d+)条\s+止点\s+[\d.]+\s+切在人声内（该句讲到\s+([\d.]+)\s*才完")
# 重叠超限报文自带精确落点:「起点需后移 ≥2.5s 至 232.33」
_RE_OVERLAP_FIX = re.compile(
    r"第(\d+)条\s+与上条重叠\s+[\d.]+%.*?起点需后移\s*≥\s*[\d.]+s?\s*至\s*([\d.]+)")
_RE_TOTAL_DELTA = re.compile(r"第(\d+)条\s+成片\s+[\d.]+s\s+<.*?止点需后移\s+([\d.]+)")
# 未检出人声(止点落在分片边界伪静音/深静音):04 附带下一句建议落点
_RE_NOVOICE = re.compile(
    r"第(\d+)条\s+止点\s+[\d.]+\s+前\s+[\d.]+s\s+内未检出人声.*?止点建议\s+≥\s+([\d.]+)")
# 密集对话区自验证失败:04 给不出能过的应取,只给整行后移目标
_RE_START_SHIFT = re.compile(
    r"第(\d+)条\s+起点\s+[\d.]+s?\s*位于密集对话区.*?起点需后移至\s*([\d.]+)")
MIN_TOTAL_MARGIN_S = 0.12   # 下限内缩余量:防 2 位小数舍入吃掉边界(见 search_end)


def adjust_after_report(report_text, round_no):
    """解析 04_validate_plan stdout 的 ❌ 行 → 参数修正指令(精确修正值优先;M1 最小实现)。

    吃句首(「应取 X」)→ {'start_fix': {N: X}};静音不足(「止点应 ≥ X」)→ end_fix[N]=X;
    切在人声内(「讲到 X」)→ end_fix[N]=X+0.37(一次给足 0.35s 静音带);
    未检出人声(「止点建议 ≥ W」)→ end_fix[N]=W+0.01;
    成片不足(「止点需后移 X」)→ end_delta[N]=X+0.1(与 end_fix 同行共存,不互斥);
    无精确量 → end_fix[N]=None 占位;
    重叠超限(「起点需后移 ≥Xs 至 Y」)→ start_fix[N]=Y;同 row 有吃句首「应取 X」时:
    X ≥ Y 直接用 X(音频开口−lead,比几何点 Y 准),X < Y 为真冲突 → start_shift[N]=Y
    (patch_plan 移到 Y 后下一句字幕开口),无落点才退 {'shift_start_after': N, 'min_gap_s': 1.1}。
    解析不出 / 轮次超限 → {}。round_no 从 1 计。
    """
    if round_no is None or int(round_no) > _ADJUST_MAX_ROUND:
        return {}
    text = report_text or ""
    # 优先吃句首/静音不足(报文自带「应取 X / 止点应 ≥ X」精确修正值)
    start_fix, end_fix, end_delta = {}, {}, {}
    for m in _RE_EAT_ONSET.finditer(text):
        start_fix[str(int(m.group(1)))] = float(m.group(2))
    start_shift = {}
    for m6 in _RE_START_SHIFT.finditer(text):
        # 04 自验证失败(密集对话区无干净起点):不再盲给应取,整行后移到 Y 之后
        # 下一句字幕开口(patch_plan start_shift 语义),单调前进不回退
        no6 = str(int(m6.group(1)))
        start_shift[no6] = float(m6.group(2))
        start_fix.pop(no6, None)
    for m in _RE_END_FIX.finditer(text):
        end_fix[str(int(m.group(1)))] = float(m.group(2))
    for m2 in _RE_SPEAK_CUT.finditer(text):
        # 讲到的语音结束点 +0.37:一次性给足 0.35s 静音带,否则 +0.01 下一轮
        # 会以「静音仅 0.01s < 0.35s」复发,每条多耗一轮
        end_fix[str(int(m2.group(1)))] = round(float(m2.group(2)) + 0.37, 4)
    for m5 in _RE_NOVOICE.finditer(text):
        no5 = str(int(m5.group(1)))
        cur = end_fix.get(no5)
        v5 = round(float(m5.group(2)) + 0.01, 4)
        if not isinstance(cur, float) or v5 > cur:
            end_fix[no5] = v5
    for m3 in _RE_TOTAL_DELTA.finditer(text):
        # 先于 end_fix 解析且不互斥:同一行可同时有「成片不足」与「静音不足」,
        # 两者是同一终点的独立约束(end = max(old+delta, fix+0.01)),
        # 跳过会让该行当轮什么都修不到
        no = str(int(m3.group(1)))
        end_delta[no] = round(float(m3.group(2)) + 0.1, 4)  # 需后移量 + 贴边余量
    overlap_floor = {}
    for m4 in _RE_OVERLAP_FIX.finditer(text):
        no4 = str(int(m4.group(1)))
        overlap_floor[no4] = float(m4.group(2))
        if no4 not in start_fix:
            start_fix[no4] = float(m4.group(2))
    # X < Y 的真冲突:取 X 仍超重叠,取 Y 仍吃句首,逐轮互相漂移不收敛
    # (真跑实测 233.39→231.56→229.83)。改为移到 Y 之后的下一句字幕开口
    for no4, floor in overlap_floor.items():
        x = start_fix.get(no4)
        if isinstance(x, float) and x < floor - 0.01:
            del start_fix[no4]
            start_shift[no4] = floor
    m = _RE_TOTAL_LO.search(text) or _RE_TOTAL_HI.search(text)
    if m:
        no_l = str(int(m.group(1)))
        # 占位:rescan 语义(报文无精确量)。该行已有精确修正(delta/fix)时不覆盖,
        # 否则 null 会把 116.48 这类精确值冲掉,该行五轮空转
        if no_l not in end_delta and no_l not in end_fix:
            end_fix[no_l] = None
    if start_fix or end_fix or end_delta or start_shift:
        inst: dict = {}
        if start_fix:
            inst["start_fix"] = start_fix
        if start_shift:
            inst["start_shift"] = start_shift
        if end_fix:
            inst["end_fix"] = end_fix
        if end_delta:
            inst["end_delta"] = end_delta
        return inst
    m = _RE_OVERLAP.search(text)
    if m:
        return {"shift_start_after": int(m.group(1)), "min_gap_s": CORRECTION_SHIFT_S}
    return {}


# ---------------------------------------------------------------- 落盘

def load_subs_abs(path):
    """subs_abs.tsv(表头 n a b a_abs b_abs text,制表符)→ [(n,a,b,a_abs,b_abs,text)]。"""
    rows = []
    with open(path, encoding="utf-8") as f:
        next(f)
        for line in f:
            p = line.rstrip("\n").split("\t")
            if len(p) < 6:
                continue
            try:
                rows.append((int(float(p[0])), float(p[1]), float(p[2]),
                             float(p[3]), float(p[4]), p[5]))
            except ValueError:
                continue
    return rows


def pick_canvas_fps(files):
    """画布=分辨率档众数(同票数取高最大/宽最大);fps 同理取众数(同票数取高值)。"""
    wh_c = Counter((int(f.get("w", 0)), int(f.get("h", 0))) for f in files)
    (w, h), _n = sorted(wh_c.items(), key=lambda kv: (-kv[1], -kv[0][1], -kv[0][0]))[0]
    fps_c = Counter()
    for f in files:
        try:
            fps_c[round(float(f.get("fps")), 3)] += 1
        except (TypeError, ValueError):
            continue
    fps = sorted(fps_c.items(), key=lambda kv: (-kv[1], -kv[0]))[0][0] if fps_c else 30.0
    return {"width": w, "height": h}, float(fps)


ASPECT_PRESETS = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}


ORIENTATION_TO_PRESET = {
    "portrait": "9:16",
    "landscape": "16:9",
    "square": "1:1",
}


def resolve_canvas(files, orientation="follow"):
    """按输出画幅策略决定成片画布。

    follow=跟随素材实测(pick_canvas_fps 众数);portrait/landscape/square=预设比例,
    帧率仍取素材众数。与素材不符的裁切在建稿层完成(居中裁切,不重编码)。
    """
    canvas, fps = pick_canvas_fps(files)
    key = ORIENTATION_TO_PRESET.get(orientation)
    if not key:
        return canvas, fps
    w, h = ASPECT_PRESETS[key]
    return {"width": w, "height": h}, fps


def resolve_templates(spec, warnings):
    """T4 片头/片尾模板校验:给了但文件缺失 → 降级为不使用并记 warning(不中止整单)。

    U5d 多模板:优先读 head_templates/tail_templates 池(按出片序轮换),逐文件
    剔除缺失项并记 warning;池里有文件时单值字段回写池首,池全缺则回退单值
    字段原逻辑;spec 未给数组时不产出池键,T4 单模板行为不变。
    """
    out = {}

    def _warn_once(msg):
        # 同一缺失文件在池里重复出现/两池同名时只报一次(评审 Minor)
        if msg not in warnings:
            warnings.append(msg)

    for key, label in (("head_template", "片头模板"), ("tail_template", "片尾模板")):
        pool_key = key + "s"
        raw_pool = spec.get(pool_key)
        has_pool = isinstance(raw_pool, list)
        kept = []
        if has_pool:
            for item in raw_pool:
                val = str(item or "")
                if val and os.path.isfile(val):
                    kept.append(val)
                elif val:
                    _warn_once(f"{label}文件不存在,已忽略: {val}")
        if kept:
            out[pool_key] = kept
            out[key] = kept[0]
            continue
        if has_pool:
            out[pool_key] = []
        val = str(spec.get(key) or "")
        if val and os.path.isfile(val):
            out[key] = val
        else:
            out[key] = ""
            if val:
                _warn_once(f"{label}文件不存在,已忽略: {val}")
    return out


def write_plan_tsv(path, rows, with_text=True):
    TAB, CR, LF = chr(9), chr(13), chr(10)
    def _clean(v):
        # title 由 draftName 拼接而来,draftName 含制表符/换行会错位 TSV 列,统一压平
        return str(v).replace(TAB, " ").replace(CR, " ").replace(LF, " ")

    # 无字幕模式降为 5 列(缺 open/endq 列,04_validate 自动跳过唯一性校验)
    sep = TAB
    header = sep.join(["no", "start", "end", "tail", "title"] + (["open", "endq"] if with_text else []))
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(header + LF)
        for r in rows:
            cells = [str(r["no"]), "%.3f" % r["start"], "%.3f" % r["end"], r["tail"], _clean(r["title"])]
            if with_text:
                cells += [_clean(r["open"]), _clean(r["endq"])]
            f.write(sep.join(cells) + LF)


def _next_sub_start(work_dir, floor):
    """work_dir/subs_abs.tsv 里 ≥ floor+0.5s 的第一句字幕起点;缺文件/无匹配 → None。"""
    path = os.path.join(work_dir, "subs_abs.tsv")
    if not os.path.isfile(path):
        return None
    best = None
    with open(path, encoding="utf-8", newline="") as fp:
        for row in csv.DictReader(fp, delimiter="\t"):
            try:
                a = float(row["a_abs"])
            except (KeyError, TypeError, ValueError):
                continue
            if a >= floor + 0.5 and (best is None or a < best):
                best = a
    return best


def patch_plan(work_dir, corrections):
    """外科修补:按条目号直改现有 plan.tsv + spec_draft.json,不重排。

    04 报文的修正以「输出条目号」定位;逐轮 build_plan 重排会因 end 延长级联推移
    后续行 hint(行边界漂移),修正打不准还引出新违规。此处按行号直改:
      start_fix  → start = X 精确直设(04 已按 −start_lead 折算,不再走字幕吸附)
      start_shift → start = Y 之后第一句字幕开口 − 0.04(Y+0.5s 安全垫盖住字幕
                   与人声开口的错位;开口前 ≤0.6s 不触发「首帧静音」警示)
      end_fix    → end = max(end, X + 0.01)(「止点应 ≥ / 讲到」的绝对值)
      end_delta  → end += delta(「止点需后移 X」的精确增量)
    只改 start/end 并重算 file@at,不重排、不换句;expected_s 随跨度同步。
    至少修一行 → True;文件缺失 / 无可用修正 / 行号越界 → False,调用方回退重排。
    """
    plan_path = os.path.join(work_dir, "plan.tsv")
    spec_path = os.path.join(work_dir, "spec_draft.json")
    offsets_path = os.path.join(work_dir, "offsets.json")
    if not all(os.path.exists(p) for p in (plan_path, spec_path, offsets_path)):
        return False
    start_fix, end_fix, end_delta, start_shift = {}, {}, {}, {}
    for key, dst in (("start_fix", start_fix), ("end_fix", end_fix), ("end_delta", end_delta),
                     ("start_shift", start_shift)):
        for k, v in (corrections.get(key) or {}).items():
            if v is not None:
                dst[int(k)] = float(v)
    if not (start_fix or end_fix or end_delta or start_shift):
        return False

    with open(offsets_path, encoding="utf-8") as fp:
        offsets = json.load(fp)
    files = offsets.get("files") if isinstance(offsets, dict) else offsets

    with open(plan_path, encoding="utf-8", newline="") as fp:
        lines = [ln for ln in fp.read().split("\n") if ln.strip()]
    if len(lines) < 2:
        return False
    header = lines[0].split("\t")
    with_text = "open" in header
    rows = []
    for ln in lines[1:]:
        row = dict(zip(header, ln.rstrip("\r").split("\t")))
        row["start"], row["end"] = float(row["start"]), float(row["end"])
        rows.append(row)

    with open(spec_path, encoding="utf-8") as fp:
        spec_draft = json.load(fp)
    spec_by_idx = {int(r["idx"]): r for r in spec_draft.get("rows", [])}

    patched = 0
    for row in rows:
        no = int(row["no"])
        old_start, old_end = row["start"], row["end"]
        start_s, end_s = old_start, old_end
        if no in start_fix and start_fix[no] < old_end:
            start_s = start_fix[no]
        if no in start_shift:
            # 真冲突(吃句首落点 X < 重叠下限 Y):起点 = Y 后第一句字幕开口 − lead。
            # 开口用字幕近似(字幕与人声错位实测 ≤0.3s,+0.5s 安全垫保证 start ≥ Y
            # 且「开口前 ≤0.6s」不触发首帧静音警示);04 下一轮按音频开口终判
            sub_a = _next_sub_start(work_dir, start_shift[no])
            if sub_a is not None:
                cand = round(sub_a - 0.04, 4)
                if 0.0 <= cand < old_end:
                    start_s = cand
        if no in end_delta:
            end_s += end_delta[no]
        if no in end_fix:
            end_s = max(end_s, end_fix[no] + 0.01)
        if start_s >= end_s or (start_s, end_s) == (old_start, old_end):
            continue
        s_map = abs_to_file_at(start_s, files)
        e_map = abs_to_file_at(end_s, files)
        if s_map is None or e_map is None:
            continue
        row["start"], row["end"] = start_s, end_s
        patched += 1
        srow = spec_by_idx.get(no)
        if srow is not None:
            span_delta = (end_s - start_s) - (old_end - old_start)
            srow["start"] = {"file": s_map[0], "at_s": round(s_map[1], 3)}
            srow["end"] = {"file": e_map[0], "at_s": round(e_map[1], 3)}
            srow["expected_s"] = round(float(srow.get("expected_s", 0)) + span_delta, 2)

    if not patched:
        return False
    write_plan_tsv(plan_path, rows, with_text=with_text)
    with open(spec_path, "w", encoding="utf-8") as fp:
        json.dump(spec_draft, fp, ensure_ascii=False, indent=1)
    return True


# W2.6 黄金 3 秒:开头标题模板(复用 multitimeline_core TEXT_PRESETS 叠加层)。
# 预设 1:剧名(preset 'title');预设 2:悬念问句(preset 'hook_bottom' 金字)。
GOLDEN_TEXT_PRESET_TITLE = "title"
GOLDEN_TEXT_PRESET_HOOK = "hook_bottom"
GOLDEN_TEXT_DURATION_S = 3.0
GOLDEN_HOOK_QUESTION_FALLBACK = "接下来的反转，你猜到了吗？"


def _golden_hook_question(work_dir: str) -> str:
    """悬念问句:取 ai_highlight.json 里 hook_score 最高的钩子点,
    用其描述/理由生成「……？」;无标注时用通用兜底问句。"""
    try:
        with open(os.path.join(work_dir, "ai_highlight.json"), encoding="utf-8") as fp:
            data = json.load(fp) or {}
    except (OSError, ValueError):
        return GOLDEN_HOOK_QUESTION_FALLBACK
    points = data.get("points") if isinstance(data, dict) else data
    best, best_score = None, -1.0
    for p in points or []:
        if not isinstance(p, dict) or p.get("type") not in (None, "", "hook"):
            continue
        try:
            score = float(p.get("hook_score") or 0)
        except (TypeError, ValueError):
            score = 0.0
        if score > best_score:
            best, best_score = p, score
    if not best:
        return GOLDEN_HOOK_QUESTION_FALLBACK
    text = " ".join([str(best.get("description") or ""),
                     str(best.get("end_point_reason") or ""),
                     str(best.get("content") or "")]).strip()
    text = re.sub(r"\s+", " ", text).strip("。；;，,！!？? ")
    if not text:
        return GOLDEN_HOOK_QUESTION_FALLBACK
    return text + "？"


def _golden_title_texts(work_dir: str, draft_name: str) -> list[dict]:
    """黄金 3 秒开头 0–3s 叠加两层文本(剧名 + 悬念问句),走 spec.texts 通道。"""
    return [
        {"preset": GOLDEN_TEXT_PRESET_TITLE, "text": draft_name,
         "start": 0.0, "duration": GOLDEN_TEXT_DURATION_S},
        {"preset": GOLDEN_TEXT_PRESET_HOOK,
         "text": _golden_hook_question(work_dir),
         "start": 0.0, "duration": GOLDEN_TEXT_DURATION_S},
    ]


def _sibling_ffprobe(ff):
    if not ff:
        return "ffprobe"
    base = os.path.basename(ff)
    if "ffmpeg" in base:
        return os.path.join(os.path.dirname(ff), base.replace("ffmpeg", "ffprobe"))
    return "ffprobe"


# ---------------------------------------------------------------- 入口

def apply_combo_order(rows, corrections):
    """按 corrections.comboOrder(用户拖拽序)重排 rows 并重新编号 no=1..N。

    返回 (新rows, 旧no→新no 映射);corrections.start_fix/end_fix 的键(原编号)
    同步改写成新编号,后续 04 终审轮次与 patch_plan 以 plan.tsv 行号定位,键必须一致。
    comboOrder 未覆盖的行按原序补尾(不丢条);非法/重复序号忽略。
    """
    order, seen = [], set()
    for raw in ((corrections or {}).get("comboOrder") or []):
        try:
            n = int(raw)
        except (TypeError, ValueError):
            continue
        if n not in seen:
            seen.add(n)
            order.append(n)
    if not order or not rows:
        return rows, {}
    by_no = {int(r["no"]): r for r in rows}
    head = [by_no[n] for n in order if n in by_no]
    tail = [r for r in rows if int(r["no"]) not in seen]
    ordered = head + tail
    remap = {}
    for pos, row in enumerate(ordered):
        remap[int(row["no"])] = pos + 1
        row["no"] = pos + 1
    if isinstance(corrections, dict):
        for field in ("start_fix", "end_fix"):
            mapping = corrections.get(field)
            if not isinstance(mapping, dict):
                continue
            fresh = {}
            for key, val in mapping.items():
                try:
                    old = int(key)
                except (TypeError, ValueError):
                    continue
                if old in remap:
                    fresh[str(remap[old])] = val
            corrections[field] = fresh
    return ordered, remap


def numbered_pattern(entries, key="n"):
    """从 [{n, name}] 推「按编号拼文件名」的模式:01.mp4 → {n:02d}.mp4;猜不出 → {n}.mp4。"""
    widths = []
    for entry in entries or []:
        name = str(entry.get("name") or "")
        num = str(entry.get(key) or "")
        head = name.split(".")[0] if name else ""
        # 文件名的数字段必须就是编号(01.mp4→"01"、ep01.mp4 这种别称一律不猜)
        if head and head.isdigit() and int(head) == int(num or -1):
            widths.append(len(head))
    if not widths or len(set(widths)) != 1:
        return "{n}.mp4"
    # 只有真出现补零(01.mp4)才换成 ${n:0Nd}:单集素材的 "1.mp4" 不是补零风格,
    # 主库草稿按字面拼 "01" 反而找不到文件。
    if widths[0] <= 1:
        return "{n}.mp4"
    return "{n:0%dd}.mp4" % widths[0]


def build_plan(work_dir, spec, corrections=None, analyze_window=None, probe_tail=None):
    """读 offsets.json + subs_abs.tsv → 写 plan.tsv + spec_draft.json + coverage.json;
    返回 {rows, warnings}(coverage.json 是新增落盘产物,不进返回值)。

    spec 关键字段:timelineCount/minTotal/maxTotal/maxOverlapPct/endPad/startLead/
    endingSegmentCount/draftName/materialDir/endingDir/draftOutputDir/ffmpegPath(可注入:
    analyze_window 替代真音频分析;probe_tail(ending_dir, ffprobe) 替代真探测;
    corrections 为 adjust_after_report 的修正指令)。
    """
    work_dir = os.path.abspath(work_dir)
    warnings = []
    # M1 免责(设计 §4):内容级质量判断不做,这里只保证机制级约束
    warnings.append("内容级判断(开头爆点/结尾悬念)M1 不做,仅机制级排条")
    with open(os.path.join(work_dir, "offsets.json"), encoding="utf-8") as fp:
        meta = json.load(fp)
    files = sorted(meta.get("files") or [], key=lambda f: float(f["start"]))
    subs_path = os.path.join(work_dir, "subs_abs.tsv")
    subs = load_subs_abs(subs_path) if os.path.exists(subs_path) else []

    tl = int(spec.get("timelineCount", 20))
    min_total = float(spec.get("minTotal", 120.0))
    max_total = float(spec.get("maxTotal", 300.0))
    max_ov = float(spec.get("maxOverlapPct", 65))
    end_pad = float(spec.get("endPad", 0.35))
    start_lead = float(spec.get("startLead", 0.04))
    seg_count_spec = int(spec.get("endingSegmentCount", 6))
    ff = spec.get("ffmpegPath") or "ffmpeg"
    ffprobe = spec.get("ffprobePath") or _sibling_ffprobe(ff)
    material = spec.get("materialDir") or ""
    ending_dir = spec.get("endingDir") or ""
    draft_name = str(spec.get("draftName") or "muxi")

    # 片尾时长:真探测 {n}.mp4;文件在而探测失败 → 回退 04 默认片尾时长(段数用 spec 值);
    # 目录/1.mp4 缺失 → 0 段片尾(不排,避免 draft 引用不存在的片尾文件而崩)
    probe = probe_tail if probe_tail is not None else probe_tail_durations
    tails = probe(ending_dir, ffprobe) or {}
    segments = len(tails)
    if segments:
        if segments != seg_count_spec:
            warnings.append("片尾实探 %d 段 ≠ spec endingSegmentCount=%d,按实探段数均分"
                            % (segments, seg_count_spec))
    elif ending_dir and os.path.isdir(ending_dir) and os.path.exists(os.path.join(ending_dir, "1.mp4")):
        segments = seg_count_spec
        tails = {("t%d" % k): float(DEFAULT_TAIL_04.get("t%d" % k, 0.0))
                 for k in range(1, segments + 1)}
        warnings.append("片尾目录探测失败(%s),回退 04 默认片尾时长" % ending_dir)
    else:
        segments = 0
        tails = {}
        warnings.append("片尾库不可用(%s),本次不附加片尾段" % ending_dir)

    coverage_files, all_bgm = [], False
    orientation = str(spec.get("orientation") or "follow")
    templates = resolve_templates(spec, warnings)
    head_template, tail_template = templates["head_template"], templates["tail_template"]
    head_templates = templates.get("head_templates") or []
    tail_templates = templates.get("tail_templates") or []
    if not files:
        warnings.append("offsets 无文件,无法排条")
        rows = []
        canvas, fps = {"width": 0, "height": 0}, 30.0
    else:
        canvas, fps = resolve_canvas(files, orientation)
        analyzer = analyze_window or make_analyze_window(ff, material, files)
        params = {"timeline_count": tl, "min_total": min_total, "max_total": max_total,
                  "max_overlap_pct": max_ov, "end_pad": end_pad, "start_lead": start_lead,
                  "tail_durations": tails, "fps": fps, "draft_name": draft_name,
                  "corrections": corrections}
        res = plan_windows(files, subs, params, analyzer)
        rows = res["rows"]
        warnings.extend(res["warnings"])
        coverage_files = res.get("coverage") or []
        all_bgm = bool(res.get("all_bgm"))

    # 用户拖拽顺序:重排行序+重编号,保证 plan.tsv 行序=产出顺序(spec_draft.idx 同步)
    rows, _combo_remap = apply_combo_order(rows, corrections)
    write_plan_tsv(os.path.join(work_dir, "plan.tsv"), rows, with_text=bool(subs))

    # 素材常见命名 01.mp4 / 001.mp4,按「{n}.mp4」拼路径会让建稿侧找不到文件
    # (真素材与示例素材都会踩)。把 offsets/probe 拿到的最小宽度补成命名模式。
    spec_rows = [{
        "idx": r["no"],
        "start": {"file": r["start_file"], "at_s": round(r["start_at"], 3)},
        "end": {"file": r["end_file"], "at_s": round(r["end_at"], 3)},
        "ending": r["ending"], "expected_s": r["expected_s"],
    } for r in rows]
    spec_draft = {
        "draft_name": draft_name,
        "source_dir": material,
        "ending_dir": ending_dir,
        "drafts_root": spec.get("draftOutputDir") or "",
        "canvas": canvas,
        "fps": fps,
        "orientation": orientation,
        "head_template": head_template,
        "tail_template": tail_template,
        "head_templates": head_templates,
        "tail_templates": tail_templates,
        "video_speed": str(spec.get("video_speed") or "none"),
        "source_pattern": numbered_pattern(files),
        "ending_pattern": numbered_pattern([]) or "{n}.mp4",
        "rows": spec_rows,
    }
    # W2.6 黄金 3 秒:开关读 work/project.json(由 run_pipeline 从 spec.projectConfig 落盘;
    # 「默认开」在 Electron UI schema,此处缺省即关,CLI 直跑/老工程不受影响)。
    golden_cut = False
    try:
        with open(os.path.join(work_dir, "project.json"), encoding="utf-8") as fp:
            golden_cut = bool((json.load(fp) or {}).get("goldenCut", False))
    except (OSError, ValueError):
        golden_cut = False
    if golden_cut:
        spec_draft["texts"] = _golden_title_texts(work_dir, draft_name)
    with open(os.path.join(work_dir, "spec_draft.json"), "w", encoding="utf-8") as fp:
        json.dump(spec_draft, fp, ensure_ascii=False, indent=1)
    # T11:coverage.json —— 每集人声占比 + BGM 标记(预检「BGM 集」项直读;
    # 占比即 plan_windows BGM 判定已算值,此处仅落盘,不重算、不加新阈值)
    with open(os.path.join(work_dir, "coverage.json"), "w", encoding="utf-8") as fp:
        json.dump({"files": coverage_files, "all_bgm": bool(all_bgm)},
                  fp, ensure_ascii=False, indent=1)
    return {"rows": rows, "warnings": warnings}
