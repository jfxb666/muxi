# -*- coding: utf-8 -*-
"""02_ocr_dir.py — 多文件短剧素材：分片抽帧 + OCR（每帧一个时间戳）。

与 video-content-extraction/scripts/02_extract.py 的分工：
  * 那个是「单文件」脚本，OCR 时再 crop，适合 1 个视频；
  * 这个是「一整个目录几十个分集」的批处理：crop 交给 ffmpeg，抽完即 OCR 即删帧，
    支持 --part/--parts 多进程分片（两个进程各跑一半文件），并输出带文件号的中间件。

用法（必须带两个环境变量，否则 onnxruntime 段错误）:
    $env:OMP_NUM_THREADS="1"; $env:KMP_DUPLICATE_LIB_OK="TRUE"
    & $VP 02_ocr_dir.py --dir <素材目录> --work <工作目录> --crop "1080:260:0:1200" --fps 2 --part 0 --parts 2

输出: <work>/ocr_part{part}.txt   每行  "文件号|文件内秒|字幕文本"
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")


FFMPEG_CANDIDATES = [
    r"C:\Users\Administrator\Downloads\ffmpeg-install\ffmpeg-9.0.1-essentials_build\bin\ffmpeg.exe",
    r"C:\Users\Administrator\Downloads\ffmpeg-install\bin\ffmpeg.exe",
]


def find_ffmpeg(explicit=None):
    if explicit and os.path.exists(explicit):
        return explicit
    p = shutil.which("ffmpeg")
    if p:
        return p
    for c in FFMPEG_CANDIDATES:
        if os.path.exists(c):
            return c
    sys.exit("找不到 ffmpeg：请用 --ffmpeg 指定绝对路径")


def num_key(name):
    m = re.search(r"(\d+)", os.path.splitext(name)[0])
    return (int(m.group(1)) if m else 10 ** 9, name)


def has_cjk(s):
    return any("\u4e00" <= ch <= "\u9fff" for ch in s)


def derive_crop(w, h):
    """按 1080x1920 校准等比派生字幕带:全宽、高≈13.5%、y=62.5%。

    (1080,1920) → "1080:260:0:1200",与历史默认逐位一致;小图自动收敛不越界。
    横屏(w>h)素材字幕贴画面底部(实测 1920x1080 台词带 y≈82%-91%h),
    y=62.5% 会裁到中部空带导致 OCR 全空 → 横屏改取 y=80%h,带高不变。
    """
    ch = max(1, min(int(round(h * 260 / 1920)), h))
    if w > h:
        cy = max(0, min(int(round(h * 0.80)), h - ch))
    else:
        cy = max(0, min(int(round(h * 1200 / 1920)), h - ch))
    return "%d:%d:0:%d" % (w, ch, cy)


def probe_size(ffprobe, path):
    """ffprobe 读首视频流分辨率 (w, h);任何失败 → None。"""
    try:
        p = subprocess.run([ffprobe, "-v", "error", "-select_streams", "v:0",
                            "-show_entries", "stream=width,height",
                            "-of", "json", path],
                           capture_output=True, encoding="utf-8",
                           errors="replace", timeout=30)
        if p.returncode != 0:
            return None
        st = (json.loads(p.stdout or "{}").get("streams") or [{}])[0]
        return int(st["width"]), int(st["height"])
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired):
        return None


def clamp_crop(crop, w0, h0):
    """显式 crop "w:h:x:y" 越界时收敛到画面内;返回 (crop, 是否修改)。"""
    try:
        w, h, x, y = (int(v) for v in str(crop).split(":"))
    except ValueError:
        return crop, False
    w = max(1, min(w, w0))
    h = max(1, min(h, h0))
    x = max(0, min(x, w0 - w))
    y = max(0, min(y, h0 - h))
    out = "%d:%d:%d:%d" % (w, h, x, y)
    return out, out != str(crop)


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
    ap.add_argument("--dir", required=True, help="素材目录")
    ap.add_argument("--work", required=True, help="工作目录（输出 ocr_part*.txt）")
    ap.add_argument("--crop", default="",
                    help="ffmpeg crop=w:h:x:y;留空=按素材分辨率自动派生字幕带(1080x1920 校准)")
    ap.add_argument("--fps", type=float, default=2.0, help="抽帧帧率，字幕类建议 2")
    ap.add_argument("--part", type=int, default=0)
    ap.add_argument("--parts", type=int, default=1)
    ap.add_argument("--min-score", type=float, default=0.4)
    ap.add_argument("--allow-latin", action="store_true",
                    help="允许非中文台词（英文剧必须开，否则 has_cjk 会过滤掉全部行）")
    ap.add_argument("--ffmpeg", default=None)
    ap.add_argument("--ffprobe", default=None, help="ffprobe 路径;缺省取 --ffmpeg 同目录")
    ap.add_argument("--keep-frames", action="store_true")
    args = ap.parse_args()

    src = os.path.abspath(args.dir)
    work = os.path.abspath(args.work)
    os.makedirs(work, exist_ok=True)
    files = sorted([f for f in os.listdir(src) if f.lower().endswith((".mp4", ".mov", ".mkv"))], key=num_key)
    mine = [f for i, f in enumerate(files) if i % args.parts == args.part]
    if not mine:
        sys.exit("part %d 无文件可跑" % args.part)

    ff = find_ffmpeg(args.ffmpeg)
    fdir = os.path.dirname(ff)
    fsib = "ffprobe.exe" if ff.lower().endswith(".exe") else "ffprobe"
    fp = args.ffprobe or (os.path.join(fdir, fsib) if fdir else fsib)
    from rapidocr_onnxruntime import RapidOCR  # 重依赖延迟导入:纯函数无需 cv2 即可单测
    eng = RapidOCR()
    out_path = os.path.join(work, "ocr_part%d.txt" % args.part)
    n_ok = n_frm = 0
    # PRD I0-B:按文件发一行 PROGRESS(本分片内 0–100),界面据此显示「第几集 + 文件名」
    pct_step = 100.0 / max(len(mine), 1)
    total_files = len(files)          # 整批集数:分片的 current 是片内序号,进度要用整批算

    with open(out_path, "w", encoding="utf-8") as out:
        for f in mine:
            n = num_key(f)[0]
            path = os.path.join(src, f)
            size = probe_size(fp, path)
            if size is None:
                sys.exit("无法读取视频分辨率:%s" % path)
            w0, h0 = size
            if args.crop:
                crop, changed = clamp_crop(args.crop, w0, h0)
                if changed:
                    print("crop %s 超出画面 %dx%d,已收敛为 %s"
                          % (args.crop, w0, h0, crop), file=sys.stderr, flush=True)
            else:
                crop = derive_crop(w0, h0)
            d = os.path.join(work, "_frames", str(n))
            shutil.rmtree(d, ignore_errors=True)
            os.makedirs(d, exist_ok=True)
            pat = os.path.join(d, "%05d.png")
            subprocess.run([ff, "-y", "-v", "error", "-i", os.path.join(src, f),
                            "-vf", "fps=%g,crop=%s" % (args.fps, crop),
                            "-q:v", "2", pat], check=True)
            imgs = sorted(os.listdir(d))
            last = None
            for i, im in enumerate(imgs):
                t = (i + 0.5) / args.fps
                res, _ = eng(os.path.join(d, im))
                txt = ""
                if res:
                    parts = []
                    for r in res:
                        sc = float(r[2]) if isinstance(r[2], str) else r[2]
                        if sc >= args.min_score and (args.allow_latin or has_cjk(r[1])):
                            parts.append(r[1])
                    txt = "".join(parts).replace(" ", "").strip()
                if txt and txt != last:
                    out.write("%d|%.1f|%s\n" % (n, t, txt))
                    out.flush()
                    last = txt
                n_frm += 1
            n_ok += 1
            print("F%d done  frames=%d" % (n, len(imgs)), flush=True)
            print("PROGRESS " + json.dumps(
                {"stage": "ocr", "phase": "running",
                 # 分片内序号只是"本片跑到第几集",total 用整批集数、percent 留 0:
                 # 真正的进度由产线按「已完成集数/总集数」统一换算(否则并行分片各自 1/1)
                 "percent": 0, "current": n_ok, "total": total_files,
                 "unit": "episode", "file": os.path.basename(f)},
                ensure_ascii=False), flush=True)
            if not args.keep_frames:
                shutil.rmtree(d, ignore_errors=True)

    print("PART %d DONE  files=%d frames=%d -> %s" % (args.part, n_ok, n_frm, out_path))


if __name__ == "__main__":
    main()
