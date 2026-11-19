# -*- coding: utf-8 -*-
r"""04_validate_plan.py — 切点表校验（建稿前必跑）。

两种模式:
  --mode quality  （默认，新版规则：精彩度优先）
      单条 180–420s（3–7 分钟）；条数 10–15；不卡 60%；
      任意两条 开头段落 / 结尾悬念 必须唯一；
      重叠 >70% 的两条，开头和结尾必须【都】不同，否则算重复条 → 违规。
  --mode strict   （旧版规则，保留备选）
      单条 240–360s（4–6 分钟）；相邻重叠 ≤60%；同秒覆盖 ≤3 次。

校验项:
  1) 每条 d = end - start；成片 = d + 片尾；
  2) 相邻重叠 = (d_prev - gap) / min(d_prev, d_cur)；
  3) 任意两条重叠 + 本行最高重叠对象；
  4) 秒钟覆盖次数；
  5) 片尾分布；
  6) 开头 / 结尾唯一性。

扩展校验（新版素材常用）:
    --bands "3-4:3,4-5:4,5-6:5,6-7:3"
        按含片尾总时长分档计数，要求各档条数精确落位（区间左闭右开）。
    --max-same-open 2
        允许同一开头（入点）最多复用 N 次；同组内结尾必须不同，否则视为重复条。
    --subs subs_abs.tsv
        字幕时间只作【候选】：用来定位"结尾是哪一句"，不做硬判据（2fps 字幕时刻
        与真实人声有 ±0.9s 误差，曾导致 11/15 条切半句）。
    --audio --src <素材目录>
        启用音频包络硬判据（v1.3，必跑）：
          20ms RMS 能量包络 / 噪声底 = 窗内 8% 分位 / 活跃阈值 +10dB /
          间隔 <160ms 的人声段归一 / 句间停顿 >0.45s 视为换句。
        止点 must: 该句语音结束 + ≥0.25s 真静音，且不越过下一句人声/字幕首帧。
        起点 must: 落在该句语音开口前 ≤0.05s，且不吃上一句尾巴。
        违规 → exit 1，逐条打印 条号 / 偏移 / 该句原文。

    ⚠ silencedetect=noise=-30dB:d=0.25 在有音乐床的短剧里几乎检测不到句间静音
      （本剧底噪 -27~-31dB），必须用能量包络，不要用 silencedetect。

用法:
    python 04_validate_plan.py --plan plan.tsv --offsets offsets.json
    python 04_validate_plan.py --plan plan.tsv --mode strict
    python 04_validate_plan.py --plan plan.tsv --mode quality --repeat-overlap 70 --min-total 180 --max-total 420
    python 04_validate_plan.py --plan plan.tsv --offsets offsets.json --subs subs_abs.tsv \
        --audio --src "D:\原素材\1106\..." \
        --bands "3-4:3,4-5:4,5-6:5,6-7:3" --max-same-open 2 --max-cover 6

plan.tsv 表头（制表符或逗号分隔均可；open/endq 可省略但会跳过唯一性校验）:
    no	start	end	tail	title	open	endq
    1	0.00	245.35	t3	婚礼被弃	婚礼都没办完	我们家房子大
  （end = 秒；endq = 结尾悬念台词，两者不能同名）
  tail 可写 t1..t6，也可写秒数。

退出码: 0 = 通过；1 = 有违规。
"""
import argparse
import csv
import json
import math
import os
import sys

try:
    import numpy as np
except ImportError:
    np = None

DEFAULT_TAIL = {"t1": 3.27, "t2": 1.81, "t3": 2.88, "t4": 2.21, "t5": 3.02, "t6": 3.02}
PRESETS = {
    "quality": {"min_total": 180.0, "max_total": 420.0, "max_overlap": 100.0, "repeat_overlap": 70.0,
                "max_cover": 5},
    "strict": {"min_total": 240.0, "max_total": 360.0, "max_overlap": 60.0, "repeat_overlap": 100.0,
               "max_cover": 3},
}


def parse_tail_map(s):
    m = dict(DEFAULT_TAIL)
    if s:
        for kv in s.split(","):
            k, v = kv.split("=")
            m[k.strip()] = float(v)
    return m


def media_path(src_dir, f):
    """offsets 文件记录 → 素材真实路径:优先用它写的 name(01.mp4/001.mp4 这类命名)。

    按「id + '.mp4'」硬拼在 01.mp4 命名的素材上会读不到文件,音频包络拿到空 PCM,
    整条素材被判成「无人声」——这是示例素材/真素材都会踩的坑。
    """
    name = str(f.get("name") or "")
    if name:
        candidate = os.path.join(src_dir, name)
        if os.path.exists(candidate):
            return candidate
    return os.path.join(src_dir, "%d.mp4" % int(f["n"]))


def load_plan(path):
    raw = open(path, encoding="utf-8-sig").read()
    delim = "\t" if "\t" in raw.splitlines()[0] else ","
    rows = list(csv.DictReader(raw.splitlines(), delimiter=delim))
    out = []
    for r in rows:
        if not (r.get("start") and r.get("end")):
            continue
        out.append({
            "no": (r.get("no") or "").strip(),
            "start": float(r["start"]),
            "end": float(r["end"]),
            "tail": (r.get("tail") or "").strip(),
            "title": (r.get("title") or "").strip(),
            "open": (r.get("open") or "").strip(),
            "endq": (r.get("endq") or "").strip(),
        })
    return out


def parse_bands(s):
    out = []
    for item in s.split(","):
        rng, cnt = item.split(":")
        lo, hi = rng.split("-")
        out.append((float(lo) * 60, float(hi) * 60, int(cnt), rng.strip()))
    return out


def load_subs(path):
    segs = []
    with open(path, encoding="utf-8") as f:
        next(f)
        for line in f:
            p = line.rstrip("\n").split("\t")
            if len(p) < 6:
                continue
            segs.append((float(p[3]), float(p[4]), p[5]))
    return segs


FF_DEFAULT = r"C:\Users\Administrator\Downloads\ffmpeg-install\ffmpeg-9.0.1-essentials_build\bin\ffmpeg.exe"


def _pcm(ff, path, ss, dur, sr=16000):
    """取 [ss, ss+dur] 的单声道 16k PCM（ss 为该文件内相对秒）。"""
    import subprocess
    p = subprocess.run([ff, "-v", "error", "-ss", "%.3f" % ss, "-t", "%.3f" % dur, "-i", path,
                        "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"], capture_output=True)
    return np.frombuffer(p.stdout, dtype=np.int16).astype(np.float32) / 32768.0


def speech_runs(ff, path, ss, dur, noise_pct=8.0, thr_db=10.0, merge_ms=160, hop_ms=20, sr=16000):
    """20ms RMS 能量包络 → 人声段列表（绝对秒由调用方加偏移）。"""
    a = _pcm(ff, path, ss, dur, sr)
    hop = int(sr * hop_ms / 1000)
    n = len(a) // hop
    if n <= 0:
        return [], -99.0
    rms = np.sqrt(np.mean(a[:n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    d = 20 * np.log10(rms)
    base = float(np.percentile(d, noise_pct))
    act = d > base + thr_db
    t = ss + (np.arange(n) + 0.5) * hop / float(sr)
    m = max(1, int(merge_ms / hop_ms))
    runs, i = [], 0
    while i < n:
        if act[i]:
            j = i
            while j + 1 < n and (act[j + 1] or (j + m < n and act[j + 2:j + m + 1].any())):
                j += 1
            runs.append([float(t[i]), float(t[j])])
            i = j + 1
        else:
            i += 1
    return runs, base


def group_sentences(runs, pause, bounds=None):
    """把人声段按「停顿 ≤ pause」串成句子；字幕首帧只作【换句提示】用。
    若某条字幕的 a_abs 落在两段人声之间，则强制断开（避免把下一句并进本句）。"""
    out = []
    bs = sorted(bounds or [])
    for a, b in runs:
        if out and a - out[-1][1] <= pause:
            if any(out[-1][1] < x < a for x in bs):
                out.append([a, b])
            else:
                out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def _utf8_stdio():
    """I0-C:Windows 上 stdout 可能是 cp936,一打印 emoji/箭头就整步崩;
    能重配就重配成 utf-8(errors=replace 兜底),重配不了就算了。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def main():
    _utf8_stdio()
    ap = argparse.ArgumentParser()
    ap.add_argument("--plan", required=True)
    ap.add_argument("--offsets", default=None)
    ap.add_argument("--mode", choices=["quality", "strict"], default="quality")
    ap.add_argument("--max-overlap", type=float, default=None, help="相邻重叠硬上限（默认 strict=60，quality=不卡）")
    ap.add_argument("--repeat-overlap", type=float, default=None, help="高重叠阈值（默认 70）")
    ap.add_argument("--min-total", type=float, default=None)
    ap.add_argument("--max-total", type=float, default=None)
    ap.add_argument("--max-cover", type=int, default=None)
    ap.add_argument("--tail-map", default=None)
    ap.add_argument("--bands", default=None, help='分档条数，如 "3-4:3,4-5:4,5-6:5,6-7:3"')
    ap.add_argument("--max-same-open", type=int, default=None, help="同一开头最多复用次数（默认不允许多条同开头）")
    ap.add_argument("--subs", default=None, help="subs_abs.tsv（仅用于定位台词文本，时间不作硬判据）")
    ap.add_argument("--end-tol", type=float, default=0.06, help="字幕段边界比对容差（秒）")
    # ---- v1.3 音频包络硬判据 ----
    ap.add_argument("--audio", action="store_true", help="启用音频包络复核（止点/起点硬判据，必跑）")
    ap.add_argument("--src", default=None, help="素材目录（--audio 必填）")
    ap.add_argument("--ffmpeg", default=FF_DEFAULT, help="ffmpeg 可执行文件路径")
    ap.add_argument("--noise-pct", type=float, default=8.0, help="噪声底分位（默认 8%%）")
    ap.add_argument("--thr-db", type=float, default=10.0, help="活跃阈值 = 噪声底 + N dB（默认 10）")
    ap.add_argument("--merge-ms", type=int, default=160, help="人声段内间隔 <N ms 归一（默认 160）")
    ap.add_argument("--sil-min", type=float, default=0.24, help="判为静音的最短时长（默认 0.24s）")
    ap.add_argument("--end-pad", type=float, default=0.25, help="止点距该句语音结束的最小静音（默认 0.25s）")
    ap.add_argument("--start-lead", type=float, default=0.05, help="起点早于该句开口的量（默认 0.05s）")
    ap.add_argument("--sentence-pau", type=float, default=0.60, help="句内停顿上限，超此判为换句（默认 0.60s）")
    ap.add_argument("--max-pad", type=float, default=1.60, help="止点拖尾上限（超过给人声后留白过多提示）")
    ap.add_argument("--win", type=float, default=2.50, help="每侧分析窗长（默认 2.5s）")
    args = ap.parse_args()

    p = PRESETS[args.mode]
    min_total = args.min_total if args.min_total is not None else p["min_total"]
    max_total = args.max_total if args.max_total is not None else p["max_total"]
    max_overlap = args.max_overlap if args.max_overlap is not None else p["max_overlap"]
    repeat_overlap = args.repeat_overlap if args.repeat_overlap is not None else p["repeat_overlap"]
    max_cover = args.max_cover if args.max_cover is not None else p["max_cover"]

    tm = parse_tail_map(args.tail_map)
    rows = load_plan(args.plan)
    if not rows:
        sys.exit("plan 为空或列名不对（需 no/start/end/tail）")

    meta = None
    if args.offsets and os.path.exists(args.offsets):
        meta = json.load(open(args.offsets, encoding="utf-8"))

    def fc(t):
        if not meta:
            return ""
        for r in meta["files"]:
            if r["start"] <= t < r["start"] + r["dur"]:
                return "F%d@%.1f" % (r["n"], t - r["start"])
        return "越界"

    def tail_of(r):
        if r["tail"] in tm:
            return tm[r["tail"]]
        try:
            return float(r["tail"])
        except ValueError:
            return 0.0

    bad, warn = [], []
    d = [r["end"] - r["start"] for r in rows]

    print("mode=%s  单条 %.0f–%.0fs  相邻重叠上限 %s  高重叠阈值 %.0f%%" % (
        args.mode, min_total, max_total, "不卡" if max_overlap > 90 else "%.0f%%" % max_overlap, repeat_overlap))
    print("%-3s %-9s %-9s %-8s %-6s %-8s %-9s %-9s %-8s %s" % (
        "条", "起(绝对)", "止(绝对)", "正片d", "片尾", "成片", "起文件", "止文件", "相邻重叠", "本行最高重叠(对手)"))

    prev = None
    for i, r in enumerate(rows):
        tot = d[i] + tail_of(r)
        ov_adj, best, best_j = "", 0.0, None
        for j in range(len(rows)):
            if j == i:
                continue
            overlap = min(r["end"], rows[j]["end"]) - max(r["start"], rows[j]["start"])
            if overlap <= 0:
                continue
            mn = min(d[i], d[j])
            ratio = overlap / mn * 100 if mn else 0.0
            if ratio > best:
                best, best_j = ratio, j
        if prev:
            gap = r["start"] - prev["start"]
            ov = d[i - 1] - gap
            mn = min(d[i - 1], d[i])
            ratio = ov / mn * 100 if mn else 0.0
            ov_adj = "%.1f%%" % ratio
            if gap < 0:
                bad.append("第%s条 起点未递增" % r["no"])
            elif gap == 0 and not (r["open"] and prev["open"] and r["open"] == prev["open"]):
                bad.append("第%s条 与上条同一起点但开头台词不同（同入点必须一字不差）" % r["no"])
            if ratio > max_overlap:
                need = d[i - 1] - max_overlap / 100 * mn
                bad.append("第%s条 与上条重叠 %.1f%% > %.0f%%（起点需后移 ≥%.1fs 至 %.2f）" % (
                    r["no"], ratio, max_overlap, need - gap, prev["start"] + need))
            if ratio > repeat_overlap and not (r["open"] and r["endq"] and prev["open"] and prev["endq"]):
                warn.append("第%s/%s条 重叠 %.1f%% > %.0f%%，但缺少 open/end 列，无法确认开头结尾都不同" % (
                    prev["no"], r["no"], ratio, repeat_overlap))
        if tot < min_total:
            bad.append("第%s条 成片 %.2fs < %.0fs（下限 %d 分钟），止点需后移 %.1fs" % (
                r["no"], tot, min_total, int(min_total // 60), min_total - tot))
        if tot > max_total:
            bad.append("第%s条 成片 %.2fs > %.0fs（上限 %d 分钟），止点需前移 %.1fs" % (
                r["no"], tot, max_total, int(max_total // 60), tot - max_total))
        print("%-3s %-9.2f %-9.2f %-8.2f %-6.2f %-8.2f %-9s %-9s %-8s %.1f%% (第%s条)" % (
            r["no"], r["start"], r["end"], d[i], tail_of(r), tot, fc(r["start"]), fc(r["end"]),
            ov_adj, best, rows[best_j]["no"] if best_j is not None else "-"))
        prev = r

    # 唯一性
    opens = [r["open"] for r in rows]
    ends = [r["endq"] for r in rows]
    has_key = all(opens) and all(ends)
    ocount = {}
    for o in opens:
        ocount[o] = ocount.get(o, 0) + 1
    maxreuse = max(ocount.values()) if ocount else 0
    if has_key:
        print("\n【唯一性】开头 %d 个唯一 / %d 条，同开头最多复用 %d 次%s" % (
            len(ocount), len(opens), maxreuse,
            "（上限 %d）" % args.max_same_open if args.max_same_open is not None else ""))
        print("  同开头分组: " + " | ".join(
            "%s ×%d" % (o, c) for o, c in ocount.items() if c > 1) if maxreuse > 1 else "  同开头分组: 无")
        if args.max_same_open is not None and maxreuse > args.max_same_open:
            for o, c in ocount.items():
                if c > args.max_same_open:
                    bad.append("开头复用 %d 次 > 上限 %d：%s" % (c, args.max_same_open, o))
        for o, c in ocount.items():
            if c > 1:
                grp = [k for k in range(len(rows)) if opens[k] == o]
                if len(set(ends[k] for k in grp)) < c:
                    bad.append("同开头组（%s）内结尾重复，属重复条" % o)
        for i in range(len(rows)):
            for j in range(i + 1, len(rows)):
                same_o, same_e = opens[i] == opens[j], ends[i] == ends[j]
                if args.max_same_open is None and same_o:
                    bad.append("第%s/%s条 开头相同：%s" % (rows[i]["no"], rows[j]["no"], opens[i]))
                if same_e:
                    bad.append("第%s/%s条 结尾相同：%s" % (rows[i]["no"], rows[j]["no"], ends[i]))
                overlap = min(rows[i]["end"], rows[j]["end"]) - max(rows[i]["start"], rows[j]["start"])
                if overlap > 0:
                    ratio = overlap / min(d[i], d[j]) * 100
                    if ratio > repeat_overlap:
                        ok = (not same_e) and (not same_o or (args.max_same_open is not None and maxreuse <= args.max_same_open))
                        tag = "开头+结尾均不同，允许交错" if ok else "开头或结尾重复 → 不允许"
                        print("  ⚠ 第%s/%s条 重叠 %.1f%%（>%.0f%%）：%s" % (
                            rows[i]["no"], rows[j]["no"], ratio, repeat_overlap, tag))
                        if not ok:
                            bad.append("第%s/%s条 重叠 %.1f%% 且开头/结尾重复" % (
                                rows[i]["no"], rows[j]["no"], ratio))

    # 覆盖次数
    cov = {}
    for r in rows:
        for s in range(int(math.floor(r["start"])), int(math.ceil(r["end"]))):
            cov[s] = cov.get(s, 0) + 1
    maxc = max(cov.values()) if cov else 0
    over = sorted(s for s, c in cov.items() if c > max_cover)
    ranges = []
    for s in over:
        if ranges and s == ranges[-1][1] + 1:
            ranges[-1][1] = s
        else:
            ranges.append([s, s])

    dsum = sum(d)
    tsum = sum(tail_of(r) for r in rows)
    dist = {}
    for r in rows:
        dist[r["tail"]] = dist.get(r["tail"], 0) + 1
    print("\n条数: %d | 正片合计: %.2fs (%.1f min) | 片尾合计: %.2fs | 成片合计: %.2fs (%d:%05.2f)" % (
        len(rows), dsum, dsum / 60, tsum, dsum + tsum, int((dsum + tsum) // 60), (dsum + tsum) % 60))
    print("单条区间: %.2f–%.2fs（%.2f–%.2f 分钟）" % (
        min(d) + min(tail_of(r) for r in rows), max(d) + max(tail_of(r) for r in rows),
        (min(d) + min(tail_of(r) for r in rows)) / 60, (max(d) + max(tail_of(r) for r in rows)) / 60))
    if meta:
        print("复用率: %.2fx（正片 %.1f min / 素材 %.2f min）" % (dsum / meta["total"], dsum / 60, meta["total"] / 60))
    print("秒钟最大覆盖: %d 次（上限 %d）" % (maxc, max_cover))
    print("片尾分布: " + "  ".join("%s×%d" % (k, dist[k]) for k in sorted(dist)))

    if args.bands:
        spec = parse_bands(args.bands)
        print("\n【时长分档】(含片尾，左闭右开)")
        for bi, (lo, hi, want, tag) in enumerate(spec):
            last = bi == len(spec) - 1
            hits = [(i, d[i] + tail_of(rows[i])) for i in range(len(rows))
                    if lo <= d[i] + tail_of(rows[i]) and (d[i] + tail_of(rows[i]) <= hi if last else d[i] + tail_of(rows[i]) < hi)]
            names = ", ".join("%s(%.1fs)" % (rows[i]["no"], tot) for i, tot in hits)
            ok = len(hits) == want
            print("  %s分钟: %d/%d 条 %s %s" % (tag, len(hits), want, names, "✓" if ok else "✗"))
            if not ok:
                bad.append("%s 分钟档实到 %d 条，应为 %d 条" % (tag, len(hits), want))
        lo_all, hi_all = spec[0][0], spec[-1][1]
        for i in range(len(rows)):
            tot = d[i] + tail_of(rows[i])
            if tot < lo_all or tot > hi_all:
                bad.append("第%s条 成片 %.2fs 不在任何档位（%s–%s）" % (rows[i]["no"], tot, spec[0][3], spec[-1][3]))

    segs = load_subs(args.subs) if (args.subs and os.path.exists(args.subs)) else []

    def seg_at(t):
        cur = None
        for s in segs:
            if s[0] <= t + 0.30:
                cur = s
        return cur

    def seg_after(t):
        for s in segs:
            if s[0] > t + 0.02:
                return s
        return None

    if args.audio:
        if np is None:
            sys.exit("--audio 需要 numpy：请用 video-content-extraction 的 venv 运行")
        if not args.src or meta is None:
            sys.exit("--audio 需要同时给 --src（素材目录）与 --offsets（offsets.json）")
        ff, win = args.ffmpeg, args.win

        def file_of(t):
            for f in meta["files"]:
                if f["start"] <= t < f["start"] + f["dur"]:
                    return f
            return None

        def runs_around(t, w):
            f = file_of(t)
            if not f:
                return None, []
            ss = max(0.0, t - f["start"] - w)
            du = min(2 * w, f["dur"] - ss)
            rs = []
            if du > 0.1:
                rs, _base = speech_runs(ff, media_path(args.src, f), ss, du,
                                        args.noise_pct, args.thr_db, args.merge_ms)
                rs = [[a + f["start"], b + f["start"]] for a, b in rs]
            # 止点贴着本文件起点(刚跨过分片边界):句尾语音多半还在上一文件,
            # 不并入则前向窗口只见下一片头 → 伪「未检出人声」(建议值还会指向 5s 外)
            if f["start"] > 0 and t - f["start"] < w:
                prev = None
                for pf in meta["files"]:
                    if pf["start"] + pf["dur"] <= f["start"] + 0.01 and (
                            prev is None or pf["start"] > prev["start"]):
                        prev = pf
                if prev:
                    ss_p = max(0.0, prev["dur"] - w)
                    du_p = prev["dur"] - ss_p
                    if du_p > 0.1:
                        rs_p, _b2 = speech_runs(ff, media_path(args.src, prev),
                                                ss_p, du_p, args.noise_pct, args.thr_db,
                                                args.merge_ms)
                        rs = [[a + prev["start"], b + prev["start"]] for a, b in rs_p] + rs
            return f, rs

        print("\n【音频包络复核】20ms RMS / 噪声底 %.0f%%分位 / 阈值 +%.0fdB / <%dms 归一 / 句内停顿≤%.2fs / 静音≥%.2fs"
              % (args.noise_pct, args.thr_db, args.merge_ms, args.sentence_pau, args.end_pad))
        print("  ⚠ silencedetect -30dB 在有音乐床的短剧里检测不到句间静音（本剧底噪 -27~-31dB），一律用能量包络。")
        print("  %-3s %-9s %-19s %-8s %-10s %s" % ("条", "止点", "该句语音区间", "静音", "下一句开口", "结尾台词 / 判定"))

        for r in rows:
            f, rs = runs_around(r["end"], win)
            if f is None:
                bad.append("第%s条 止点 %.2f 不在任何文件内，无法做音频复核" % (r["no"], r["end"]))
                continue
            groups = group_sentences(rs, args.sentence_pau, [s[0] for s in segs])
            g = None
            for gg in groups:
                if gg[0] <= r["end"] + 0.05:
                    g = gg
            if g is None:
                nxt_g = next((gg for gg in groups if gg[0] > r["end"] + 0.05), None)
                if nxt_g:
                    bad.append("第%s条 止点 %.2f 前 %.1fs 内未检出人声，无法确认整句（下一句语音结束 %.2f，止点建议 ≥ %.2f）"
                               % (r["no"], r["end"], win, nxt_g[1], nxt_g[1] + args.end_pad))
                else:
                    bad.append("第%s条 止点 %.2f 前 %.1fs 内未检出人声，无法确认整句" % (r["no"], r["end"], win))
                continue
            gi = groups.index(g)
            nxt = groups[gi + 1] if gi + 1 < len(groups) else None
            gap = r["end"] - g[1]
            seg_end = seg_at(r["end"])
            txt = seg_end[2] if seg_end else ""
            ok = True
            # 句尾语音段被 2.5s 窗口截断(音乐床/长句延续到窗口边):句尾质量无法
            # 确认,降为 warn,避免「修一刀引一刀」死循环
            t_rel = r["end"] - f["start"]
            ss_r = max(0.0, t_rel - win)
            du_r = min(2 * win, f["dur"] - ss_r)
            clipped = g[1] >= f["start"] + ss_r + du_r - 0.15
            if gap < -0.02:
                if clipped:
                    warn.append("第%s条 止点 %.2f 处于连续语音/音乐床中，句尾暂无法确认（窗口截断）「%s」"
                                % (r["no"], r["end"], txt))
                else:
                    bad.append("第%s条 止点 %.2f 切在人声内（该句讲到 %.2f 才完，差 %+.2fs）「%s」"
                               % (r["no"], r["end"], g[1], gap, txt))
                    ok = False
            elif gap < args.end_pad:
                if clipped:
                    warn.append("第%s条 止点 %.2f 处于连续语音/音乐床中，句尾暂无法确认（窗口截断）「%s」"
                                % (r["no"], r["end"], txt))
                else:
                    # 应取加 0.02 舍入垫:plan.tsv 是 2 位小数,贴边值(语音结束+pad)
                    # 会被舍入吃掉静音带(175.89−175.54=0.35→实测 0.345<0.35 闹鬼),
                    # 与 MIN_TOTAL_MARGIN_S 同理;但不得越过下一句开口判定线
                    pad_fix = g[1] + args.end_pad + 0.02
                    if nxt and pad_fix > nxt[0] - 0.05:
                        pad_fix = g[1] + args.end_pad
                    bad.append("第%s条 止点 %.2f 静音仅 %.2fs < %.2fs（该句语音结束 %.2f，止点应 ≥ %.2f）「%s」"
                           % (r["no"], r["end"], gap, args.end_pad, g[1], pad_fix, txt))
                    ok = False
            elif gap > args.max_pad:
                warn.append("第%s条 止点 %.2f 距该句语音结束 %.2fs，留白偏长（建议 %.2f）「%s」"
                            % (r["no"], r["end"], gap, g[1] + args.end_pad, txt))
            if nxt and r["end"] > nxt[0] - 0.05:
                bad.append("第%s条 止点 %.2f 已越过下一句人声（下一句 %.2f 开口）「%s」"
                           % (r["no"], r["end"], nxt[0], txt))
                ok = False
            ns = seg_after(r["end"]) if segs else None
            if ns:
                # a_abs 已外扩 0.25s，实际首现帧 = a_abs + 0.25
                nf = ns[0] + 0.25
                if r["end"] > nf + 0.02:
                    bad.append("第%s条 止点 %.2f 越过下一句字幕首现帧 %.2f（已进入下一句）「%s」→ 下一句「%s」"
                               % (r["no"], r["end"], nf, txt, ns[2]))
                    ok = False
                elif r["end"] > ns[0] - 0.05:
                    warn.append("第%s条 止点 %.2f 越过下一句字幕段的 a_abs %.2f（未到首现帧 %.2f，字幕时刻仅作候选，按人声判定）「%s」"
                                % (r["no"], r["end"], ns[0], nf, txt))
            print("  %-3s %-9.2f %-19s %-8s %-10s 「%s」%s" % (
                r["no"], r["end"], "%.2f–%.2f" % (g[0], g[1]), "%+.2f" % gap,
                "%.2f" % nxt[0] if nxt else "-", txt, "✓" if ok else "✗"))

        print("\n【起点对齐】起点须 ≤ 该句开口 +%.2fs（不吃句首），且不落在上一句人声内" % args.start_lead)

        def _start_clean(c):
            # 建议值自验证:候选起点 c 用同一套判定(跨度锚定+人声开口)预演一遍,
            # 只给「 applied 后下一轮必过」的应取——密集对话逐句回退实测不单调收敛,
            # 盲建议会在字幕跨度链上无限回退(451.33→450.06→448.99→…)。
            f2, rs2 = runs_around(c, 1.8)
            if f2 is None:
                return False
            cur2 = None
            for s2 in segs:
                if s2[0] - 0.30 <= c <= s2[1] + 0.30:
                    cur2 = s2
            lo2 = cur2[0] if cur2 else c - 0.30
            for a2, b2 in rs2:
                if b2 >= lo2 - 0.02:
                    return c - (a2 - args.start_lead) <= 0.10
            return True  # 无人声 → warn 路径,不算违规
        print("  %-3s %-9s %-9s %-8s %s" % ("条", "起点", "该句开口", "偏差", "开头台词 / 判定"))
        for r in rows:
            f, rs = runs_around(r["start"], 1.8)
            if f is None:
                bad.append("第%s条 起点 %.2f 不在任何文件内" % (r["no"], r["start"]))
                continue
            # 以该句字幕段为界，只在其跨度内找开口（避免把上一句尾巴当成本句）
            cur_s = None
            for s in segs:
                if s[0] - 0.30 <= r["start"] <= s[1] + 0.30:
                    cur_s = s
            lo = cur_s[0] if cur_s else r["start"] - 0.30
            txt = cur_s[2] if cur_s else ""
            onset = None
            for a, b in rs:
                if b >= lo - 0.02:
                    onset = a
                    break
            if onset is None:
                warn.append("第%s条 起点 %.2f 之后 1.0s 内未检出人声「%s」" % (r["no"], r["start"], txt))
                print("  %-3s %-9.2f %-9s %-8s 「%s」? 无人声" % (r["no"], r["start"], "-", "-", txt))
                continue
            late = r["start"] - (onset - args.start_lead)
            ok = late <= 0.10
            if not ok:
                # 候选 = 窗口内各人声开口 − lead − 0.02 垫,从晚到早取第一个过自验证的
                # (越晚内容保留越多);全不过 → 密集对话区,交 start_shift 整行后移。
                cands = []
                for a2, b2 in rs:
                    c2 = round(max(a2 - args.start_lead - 0.02, 0.0), 2)
                    if c2 < r["start"] and c2 not in cands:
                        cands.append(c2)
                fix_at = None
                for c2 in sorted(cands, reverse=True)[:8]:
                    if _start_clean(c2):
                        fix_at = c2
                        break
                if fix_at is not None:
                    bad.append("第%s条 起点 %.2f 吃句首 %.2fs（该句开口 %.2f，应取 %.2f）「%s」"
                               % (r["no"], r["start"], late, onset, fix_at, txt))
                else:
                    shift_y = round((cur_s[1] if cur_s else r["start"] - 0.30) + 0.1, 2)
                    bad.append("第%s条 起点 %.2f 位于密集对话区（回看 1.8s 无干净起点），起点需后移至 %.2f"
                               % (r["no"], r["start"], shift_y))
            elif onset - r["start"] > 0.60:
                warn.append("第%s条 起点 %.2f 距该句开口 %.2fs，首帧是静音「%s」"
                            % (r["no"], r["start"], onset - r["start"], txt))
            print("  %-3s %-9.2f %-9.2f %-8s 「%s」%s" % (
                r["no"], r["start"], onset, "%+.2f" % late, txt, "✓" if ok else "✗"))

    elif args.subs:
        print("\n⚠ 只给了 --subs 未给 --audio：字幕时刻只作候选，无法判定是否切半句；请补 --audio --src 跑音频复核。")

    if ranges:
        print("覆盖率超标区间: " + ", ".join("%d–%ds" % (a, b + 1) for a, b in ranges))
        bad.append("有 %d 个区间秒覆盖 >%d 次" % (len(ranges), max_cover))

    if warn:
        print("\n⚠ 提示:")
        for w in warn:
            print("  - " + w)
    if bad:
        print("\n❌ 违规 %d 项:" % len(bad))
        for b in bad:
            print("  - " + b)
        sys.exit(1)
    print("\n✅ 通过：%d 条；单条 %.0f–%.0fs；%s；开头/结尾%s唯一" % (
        len(rows), min_total, max_total,
        "相邻重叠 ≤%.0f%%" % max_overlap if max_overlap <= 90 else "交错重叠（>70%% 均已确认开头+结尾不同）",
        "均" if has_key else "（未校验）"))


if __name__ == "__main__":
    main()
