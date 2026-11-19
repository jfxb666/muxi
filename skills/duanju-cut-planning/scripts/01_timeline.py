# -*- coding: utf-8 -*-
"""01_timeline.py — 批量 ffprobe：素材清点 + 「文件号 → 绝对秒」时间轴。

用法:
    python 01_timeline.py --dir "D:\\原素材\\1105\\某剧" --work "C:\\Temp\\sd1105b"
    python 01_timeline.py --dir ... --conv 239.30,1032.31      # 绝对秒 -> 文件@秒
    python 01_timeline.py --dir ... --conv 4@80.0,13@12.9      # 文件@秒 -> 绝对秒

产出:
    <work>/offsets.json   {"total": 1612.39, "files":[{"n":2,"dur":94.63,"start":0.0}, ...]}
    <work>/00_probe.tsv   n \t dur \t start \t widthxheight \t fps \t audio \t name
控制台: 逐文件一行 + 缺号/规格不一致告警 + 总计。
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys

FFPROBE_CANDIDATES = [
    r"C:\Users\Administrator\Downloads\ffmpeg-install\ffmpeg-9.0.1-essentials_build\bin\ffprobe.exe",
    r"C:\Users\Administrator\Downloads\ffmpeg-install\bin\ffprobe.exe",
]


def find_ffprobe(explicit=None):
    if explicit and os.path.exists(explicit):
        return explicit
    p = shutil.which("ffprobe")
    if p:
        return p
    for c in FFPROBE_CANDIDATES:
        if os.path.exists(c):
            return c
    sys.exit("找不到 ffprobe：请用 --ffprobe 指定绝对路径")


NON_EPISODE_NAME = re.compile(r"^(?:[A-Za-z\u4e00-\u9fa5_\-]*?)(\d+)$")


def num_key(name):
    """文件名 → (剧集序号, 文件名)。

    I0-C:只认「主段是纯数字」(01.mp4 / EP12.mp4) 或主段以数字结尾且带分隔(_03、-7);
    否则一律当非剧集文件(片尾.wav 里的 f 是十六进制,不能让它变成 15 号集)。
    非剧集文件排在最后,不参与缺号检查。
    """
    stem = os.path.splitext(name)[0]
    m = re.search(r"(\d+)$", stem)
    if not m:
        return (10 ** 9, name)
    digits = m.group(1)
    head = stem[: m.start()]
    if head and not re.search(r"[_\-\s.]$", head):
        return (10 ** 9, name)
    return (int(digits), name)


def frac(s):
    if not s or s in ("0/0", "N/A"):
        return 0.0
    if "/" in s:
        a, b = s.split("/", 1)
        return float(a) / float(b) if float(b) else 0.0
    return float(s)


def probe_one(ffprobe, path):
    cmd = [ffprobe, "-v", "error", "-show_entries",
           "stream=codec_type,codec_name,width,height,channels,r_frame_rate,avg_frame_rate,duration:format=duration",
           "-of", "json", path]
    out = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8").stdout
    j = json.loads(out or "{}")
    streams = j.get("streams", [])
    v = next((s for s in streams if s.get("codec_type") == "video"), {})
    a = [s for s in streams if s.get("codec_type") == "audio"]
    fps = frac(v.get("avg_frame_rate")) or frac(v.get("r_frame_rate"))
    dur = 0.0
    try:
        dur = float(j.get("format", {}).get("duration") or 0)
    except ValueError:
        dur = 0.0
    if not dur:
        try:
            dur = float(v.get("duration") or 0)
        except ValueError:
            dur = 0.0
    return {
        "w": int(v.get("width") or 0), "h": int(v.get("height") or 0),
        "fps": round(fps, 3), "vcodec": v.get("codec_name", ""),
        "audio": ("%s/%sch" % (a[0].get("codec_name", "?"), a[0].get("channels", "?"))) if a else "无",
        "audio_n": len(a), "dur": round(dur, 2),
    }


def fmt_sec(t):
    return "%.2f" % t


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
    ap.add_argument("--dir", required=True, help="素材目录（含 2.mp4 … 40.mp4）")
    ap.add_argument("--work", default=None, help="工作目录（写 offsets.json）")
    ap.add_argument("--ffprobe", default=None)
    ap.add_argument("--conv", default=None, help="逗号分隔：绝对秒 或 文件号@秒")
    args = ap.parse_args()

    work = args.work or os.path.join(os.environ.get("TEMP", "."), "duanju_work")
    os.makedirs(work, exist_ok=True)
    src = os.path.abspath(args.dir)
    if not os.path.isdir(src):
        sys.exit("目录不存在: %s" % src)

    files = sorted([f for f in os.listdir(src) if f.lower().endswith((".mp4", ".mov", ".mkv"))], key=num_key)
    if not files:
        sys.exit("目录内没有 mp4/mov/mkv")

    ffprobe = find_ffprobe(args.ffprobe)
    rows, acc = [], 0.0
    print("%-4s %-9s %-10s %-12s %-7s %-4s %s" % ("文件", "时长(s)", "累计起点", "分辨率", "fps", "音轨", "文件名"))
    for f in files:
        info = probe_one(ffprobe, os.path.join(src, f))
        n = num_key(f)[0]
        rows.append({"n": n, "dur": info["dur"], "start": round(acc, 2), "name": f,
                     "w": info["w"], "h": info["h"], "fps": info["fps"],
                     "audio": info["audio"], "audio_n": info["audio_n"]})
        print("%-4s %-9s %-10s %-12s %-7s %-4s %s" % (
            n, fmt_sec(info["dur"]), fmt_sec(acc), "%dx%d" % (info["w"], info["h"]), info["fps"],
            info["audio"], f))
        acc += info["dur"]
        # PRD I0-B:按集发一行 PROGRESS,界面能显示「第几集 + 文件名」
        print("PROGRESS " + json.dumps(
            {"stage": "probe", "phase": "running",
             "percent": int(100.0 * len(rows) / max(len(files), 1)),
             "current": len(rows), "total": len(files), "unit": "episode", "file": f},
            ensure_ascii=False), flush=True)

    total = round(acc, 2)
    # 非剧集文件(片尾.wav 之类)的 n 是哨兵值,不能参与缺号区间计算 —— 否则会申请一个天量的 range
    episode_ns = [r["n"] for r in rows if r["n"] < 10 ** 9]
    ns = episode_ns
    missing = [x for x in range(min(episode_ns), max(episode_ns) + 1) if x not in episode_ns] if episode_ns else []
    spec = set((r["w"], r["h"], r["fps"]) for r in rows)
    noaudio = [r["n"] for r in rows if r["audio_n"] == 0]

    print("\n文件数: %d  序号: %d–%d  缺号: %s  合计: %.2fs (%d:%05.2f)" % (
        len(rows), min(ns), max(ns), ("无" if not missing else missing), total, int(total // 60), total % 60))
    if len(spec) > 1:
        print("⚠ 规格不一致: %s" % sorted(spec))
    else:
        print("规格一致: %dx%d / %sfps" % next(iter(spec)))
    if noaudio:
        print("⚠ 无音轨文件: %s" % noaudio)

    with open(os.path.join(work, "offsets.json"), "w", encoding="utf-8") as fp:
        json.dump({"total": total, "files": rows}, fp, ensure_ascii=False, indent=1)
    with open(os.path.join(work, "00_probe.tsv"), "w", encoding="utf-8") as fp:
        fp.write("n\tdur\tstart\tres\tfps\taudio\tname\n")
        for r in rows:
            fp.write("%d\t%.2f\t%.2f\t%dx%d\t%s\t%s\t%s\n" % (
                r["n"], r["dur"], r["start"], r["w"], r["h"], r["fps"], r["audio"], r["name"]))
    print("已写: %s\\offsets.json , 00_probe.tsv" % work)

    if args.conv:
        def conv(tok):
            tok = tok.strip()
            if "@" in tok:
                f, s = tok.split("@", 1)
                for r in rows:
                    if r["n"] == int(f):
                        return "F%d@%.1f = 绝对 %.2f" % (int(f), float(s), r["start"] + float(s))
                return "%s -> 无此文件号" % tok
            t = float(tok)
            for r in rows:
                if r["start"] <= t < r["start"] + r["dur"]:
                    return "绝对 %.2f = F%d@%.2f" % (t, r["n"], t - r["start"])
            return "绝对 %.2f -> 超出片尾 %.2f" % (t, total)
        print("\n换算:")
        for tok in args.conv.split(","):
            print("  " + conv(tok))


if __name__ == "__main__":
    sys.exit(main() or 0)
