# -*- coding: utf-8 -*-
"""03_merge_ocr.py — 合并 OCR 中间件 → 带时间码的完整字幕时间轴。

规则（写死，别改否则段数与时间码会漂）：
  1) 同一文件内按时间排序；
  2) 相邻两条文本相同 → 视为同一段字幕，间隔 ≤ MERGE_GAP(1.0s) 则延长，> 1.0s 则另起一段；
  3) 每段首尾各外扩 EXPAND(0.25s)，且不越过文件边界。

用法:
    python 03_merge_ocr.py --work "C:\\Temp\\sd1105b" [--merge-gap 1.0] [--expand 0.25]

输出:
    <work>/timeline.txt      "=== 文件 N.mp4 (时长s, 累计起点 s) ===" + "[起-止] 文本"（文件内相对秒）
    <work>/subs_abs.tsv      n \t 起(文件内) \t 止(文件内) \t 起(绝对) \t 止(绝对) \t 文本
"""
import argparse
import glob
import json
import os
import sys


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
    ap.add_argument("--work", required=True)
    ap.add_argument("--merge-gap", type=float, default=1.0)
    ap.add_argument("--expand", type=float, default=0.25)
    args = ap.parse_args()

    work = os.path.abspath(args.work)
    off_path = os.path.join(work, "offsets.json")
    if not os.path.exists(off_path):
        sys.exit("缺 offsets.json：先跑 01_timeline.py")
    meta = json.load(open(off_path, encoding="utf-8"))
    dur = {r["n"]: r["dur"] for r in meta["files"]}
    start = {r["n"]: r["start"] for r in meta["files"]}

    rows = []
    for fp in sorted(glob.glob(os.path.join(work, "ocr_part*.txt"))):
        for line in open(fp, encoding="utf-8"):
            line = line.rstrip("\n")
            if not line or "|" not in line:
                continue
            n, t, txt = line.split("|", 2)
            rows.append((int(n), float(t), txt))
    if not rows:
        sys.exit("没有 OCR 结果（ocr_part*.txt 为空或缺失）")

    rows.sort(key=lambda r: (r[0], r[1]))

    # 段合并
    segs = []          # (n, a, b, text)
    for n, t, txt in rows:
        if segs and segs[-1][0] == n and segs[-1][3] == txt and t - segs[-1][2] <= args.merge_gap:
            segs[-1] = (n, segs[-1][1], t, txt)
        elif segs and segs[-1][0] == n and segs[-1][3] == txt and t <= segs[-1][2]:
            continue
        else:
            segs.append((n, t, t, txt))

    # 首尾外扩
    out = []
    for n, a, b, txt in segs:
        a2 = max(0.0, a - args.expand)
        b2 = min(dur.get(n, b), b + args.expand)
        out.append((n, round(a2, 2), round(b2, 2), txt))

    with open(os.path.join(work, "timeline.txt"), "w", encoding="utf-8") as fp:
        cur = None
        for n, a, b, txt in out:
            if n != cur:
                fp.write("=== 文件 %d.mp4 (%.2f, %.2f) ===\n" % (n, dur.get(n, 0), start.get(n, 0)))
                cur = n
            fp.write("[%.1f-%.1f] %s\n" % (a, b, txt))

    with open(os.path.join(work, "subs_abs.tsv"), "w", encoding="utf-8") as fp:
        fp.write("n\ta\tb\ta_abs\tb_abs\ttext\n")
        for n, a, b, txt in out:
            fp.write("%d\t%.2f\t%.2f\t%.2f\t%.2f\t%s\n" % (
                n, a, b, start.get(n, 0) + a, start.get(n, 0) + b, txt))

    # PRD I0-B:merge 阶段只有两个数(开始 0 / 完成 100),中间事件给出已处理的台词段数
    print("PROGRESS " + json.dumps(
        {"stage": "merge", "phase": "done", "percent": 100,
         "current": len(out), "total": len(out), "unit": "clip"},
        ensure_ascii=False), flush=True)
    print("字幕段: %d  文件: %d  merge_gap=%.1fs expand=%.2fs" % (len(out), len(set(s[0] for s in out)),
                                                            args.merge_gap, args.expand))
    print("输出: %s\\timeline.txt , subs_abs.tsv" % work)


if __name__ == "__main__":
    main()
