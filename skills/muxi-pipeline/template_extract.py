# -*- coding: utf-8 -*-
"""幕析 M3 T18:模板素材 → 透明 PNG 抠图提取(纯黑底 mp4 → RGBA overlay)。

任务书: docs/plans/2026-11-08-m3m4-plan.md T18
实测规范: skills/jianying-editor/references/multitimeline.md §9.1-9.3(锁定版,逐字对齐)

流程(§9.1「先探测素材,再选路线」,不许直接叠):
  ① 视频先 ffprobe 探 width/height/pix_fmt(§9.1 实测:模板是 h264/yuv420p 无 alpha 整幅视频);
  ② 路线判定 judge_route 三选一:
     - alpha:素材本身带 alpha(pix_fmt rgba/argb/yuva* 等,或图片模式带 alpha)→ 抽帧直接当 RGBA;
     - black-key:无 alpha 但纯色黑底可抠(背景占比 + 底色亮度双门)→ 抽帧 +
       亮度 20→60 线性映射 alpha(§9.1 实测:亮度 ≤20 → alpha 0,≥60 → alpha 255,之间线性;
       烧死元素保为不透明);
     - reject:整幅画面(背景占比低)→ 拒绝,如实报告,不硬做(§9.1:不能直接叠,会整幅遮住正片)。
  ③ 归一化 normalize_to_canvas(§9.3):模板尺寸 ≠ 画布 → 等比缩放 + 透明留边,不裁内容、不拉伸。
  ④ 字幕带检查(硬约束):输出 PNG 的非透明像素 bbox(alpha>10)与 y∈[78%,95%] 画布带相交
     → bandOk=false;处置权在调用方(run_pipeline 层判失败),本脚本仍算提取成功 exit 0。

CLI:
    python template_extract.py --template <mp4|png> --canvas 1080x1920 --out <dir>
                               [--t 秒] [--report report.json]
                               --ffmpeg <全路径> --ffprobe <全路径>(视频素材必传)

输出: <out>/overlay_<W>x<H>.png(RGBA)+ report.json:
    {ok, pngPath, srcW, srcH, dstW, dstH, route, bgRatio, maxLuma, alphaBBox, bandOk, warnings[, error]}
    - alphaBBox = [x1,y1,x2,y2],PIL 口径 x2/y2 排他,宽 = x2-x1;全透明时 null;
    - 拒绝路线 ok=false + error 说明,不产 PNG;判定前失败(缺参/探针失败)route=null;
    - exit 0 = 提取成功(含 bandOk=false);exit 1 = 拒绝/失败。

ffmpeg/ffprobe 全路径必须 --ffmpeg/--ffprobe 显式传 —— 全项目铁律:不碰 PATH 上的 2018 老快照。
被 run_pipeline.py 以子进程调:stdout 只打一行 JSON 摘要(本进程自行 reconfigure utf-8)。
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

# ---------------------------------------------------------------- 常量(具名 + 出处)

# 背景像素定义:亮度 ≤ 20 —— §9.1 实测「亮度 20→60 线性映射 alpha」的下端点(≤20 → alpha 0)
BG_LUMA_MAX = 20
# alpha 满格亮度 —— §9.1 实测「亮度 20→60 线性映射 alpha」的上端点(≥60 → alpha 255)
KEY_LUMA_FULL = 60
# 可抠判定·背景占比下限 —— 任务书 T18 定死;依据 §9.1 案例语义,真素材阶段按实测校准
KEY_BG_RATIO_MIN = 0.30
# 可抠判定·底色最大亮度上限 —— 任务书 T18 定死;依据 §9.1 案例语义,真素材阶段按实测校准。
# 非透明包围盒统计的 alpha 阈值 —— 任务书 T18:按 alpha>10 阈值取 bbox
ALPHA_BBOX_THRESH = 10
# 字幕带(画布高占比)—— 任务书 T18 硬约束:非透明 bbox 侵入 y∈[78%,95%] → bandOk=false
BAND_TOP = 0.78
BAND_BOTTOM = 0.95
# ffprobe pix_fmt 判「素材自带 alpha」的集合(§9.1:实测模板是 yuv420p,无 alpha;此处从宽)
ALPHA_PIX_FMTS = {
    "rgba", "argb", "bgra", "abgr",
    "rgba64be", "rgba64le", "argb64be", "argb64le", "abgr64be", "abgr64le",
    "yuva420p", "yuva422p", "yuva444p",
    "yuva420p10le", "yuva422p10le", "yuva444p10le", "yuva444p12le",
    "yuva420p16le", "yuva422p16le", "yuva444p16le",
    "pal8",                                            # 调色板可带透明索引
}
# PIL 模式判 alpha(P 另查 transparency 信息)
ALPHA_MODES = {"RGBA", "RGBa", "LA", "La", "PA"}
# 图片后缀(走 PIL 直读,不需要 ffmpeg);其余后缀按视频处理(ffprobe/ffmpeg 必传)
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}

RESAMPLE = getattr(Image, "Resampling", Image).LANCZOS  # Pillow 新旧版本兼容

ROUTE_ALPHA = "alpha"
ROUTE_BLACK_KEY = "black-key"
ROUTE_REJECT = "reject"

REPORT_KEYS = ("ok", "pngPath", "srcW", "srcH", "dstW", "dstH", "route",
               "bgRatio", "maxLuma", "alphaBBox", "bandOk", "warnings")


class ExtractError(Exception):
    """基础设施失败(ffprobe/ffmpeg/读图):携带如实错误文本,由 CLI 层转 report。"""


# ---------------------------------------------------------------- 纯函数(单测直测)

def luma_of(rgb_arr):
    """RGB uint8 数组 → 亮度数组(ITU-R 601,PIL "L" 同口径,整数运算保证确定性)。"""
    r = rgb_arr[..., 0].astype(np.int32)
    g = rgb_arr[..., 1].astype(np.int32)
    b = rgb_arr[..., 2].astype(np.int32)
    return (r * 299 + g * 587 + b * 114) // 1000


def luma_to_alpha(luma):
    """亮度 → alpha 线性映射(§9.1 实测:≤20 → 0;≥60 → 255;之间线性)。

    luma: 任意形状数值数组;返回同形状 uint8。中点 40 → 127.5 → 128(四舍六入五成双)。
    """
    l = np.asarray(luma, dtype=np.float64)
    span = KEY_LUMA_FULL - BG_LUMA_MAX                 # 40
    a = (l - BG_LUMA_MAX) * (255.0 / span)
    return np.rint(np.clip(a, 0.0, 255.0)).astype(np.uint8)


def judge_route(bg_ratio, max_luma, has_alpha):
    """§9.1 三选一:带 alpha → 直取;纯黑底可抠(bgRatio≥0.30)→ 抠图;
    否则(整幅画面/底色不够黑)→ 拒绝,不硬做。

    评审修正:maxLuma 门是恒真死门(frame_stats 的 maxLuma 定义为「背景簇内最大亮度」,
    按定义 ≤20,永远过 ≤80 门)——删掉,底色黑度由 bg_ratio 单门承担;maxLuma 保留在
    report 里仅供真素材阶段校准参考(语义:背景簇内最大亮度,恒 ≤ BG_LUMA_MAX)。
    """
    if has_alpha:
        return ROUTE_ALPHA
    if bg_ratio >= KEY_BG_RATIO_MIN:
        return ROUTE_BLACK_KEY
    return ROUTE_REJECT


def frame_stats(rgb_arr):
    """§9.1「确认底色(背景像素占比、最大亮度)」两 stat。

    bgRatio  = P(亮度 ≤ BG_LUMA_MAX)(最暗像素占比);
    maxLuma  = 背景簇内的最大亮度(底色亮度上界,按定义 ≤ BG_LUMA_MAX=20;烧死元素不在簇内)。
    刻意不取全帧最大亮度:烧死元素本身是亮的(白字 255),全帧口径会把 §9.1 三支真模板
    (白/黄元素)全部误拒。该值仅供真素材阶段校准参考,不参与路线判定(评审修正)。
    无背景像素时 maxLuma=0(此时 bgRatio≈0 已说明是整幅画面)。
    """
    luma = luma_of(rgb_arr)
    mask = luma <= BG_LUMA_MAX
    bg_ratio = float(mask.mean()) if mask.size else 0.0
    bg_max = int(luma[mask].max()) if mask.any() else 0
    return bg_ratio, bg_max


def key_to_rgba(rgb_arr):
    """黑底抠图:RGB 原样保留,alpha = luma_to_alpha(亮度)(§9.1 路线②)。"""
    alpha = luma_to_alpha(luma_of(rgb_arr))
    rgba = np.dstack([rgb_arr, alpha])
    return Image.fromarray(rgba.astype(np.uint8), "RGBA")


def detect_mode_alpha(img):
    """判「真带 alpha」:模式 ∈ ALPHA_MODES 且通道里确有 ≤250 的透明像素——
    全不透明的 RGBA(如 yuv420p 经 rawvideo rgba 管道)不算,防止整幅实心帧
    走 alpha 路线跳过抠图(评审后补的双保险)。"""
    if img.mode in ALPHA_MODES:
        try:
            a_min = img.getchannel("A").getextrema()[0]
        except Exception:
            return False
        return a_min <= 250
    return img.mode == "P" and "transparency" in getattr(img, "info", {})


def alpha_bbox(img):
    """非透明像素包围盒(alpha>ALPHA_BBOX_THRESH)。

    返回 (x1,y1,x2,y2),PIL getbbox 口径 x2/y2 排他(宽 = x2-x1);全透明 → None。
    """
    mask = img.getchannel("A").point(lambda v: 255 if v > ALPHA_BBOX_THRESH else 0)
    return mask.getbbox()


def band_check(bbox, canvas_h):
    """硬约束:bbox 与字幕带 y∈[BAND_TOP,BAND_BOTTOM]×H 相交 → False。

    bbox 为 PIL 排他口径(内容行 = [y1, y2-1]);None(全透明)不算相交 → True。
    只判带内相交(带上方/带下不算,任务书逐字口径);处置权在调用方。
    """
    if not bbox:
        return True
    b0, b1 = BAND_TOP * canvas_h, BAND_BOTTOM * canvas_h
    y1, y2 = bbox[1], bbox[3]
    return not (y1 <= b1 and (y2 - 1) >= b0)


def normalize_to_canvas(img, canvas_w, canvas_h):
    """§9.3 归一化:与画布不一致 → 等比缩放 + 透明留边,不裁内容、不拉伸。

    scale = min(cw/sw, ch/sh)(双实测案例同解:1920×1080→1878×1080 得 1878×1056 上下各 12px;
    1080×1922→1080×1920 得 1079×1920 左右各 0.5px,整数光栅化落 0/1px);居中粘贴到透明画布。
    尺寸已符画布 → 原样返回(不重采样)。
    """
    sw, sh = img.size
    if sw == canvas_w and sh == canvas_h:
        return img
    scale = min(canvas_w / sw, canvas_h / sh)
    dw = min(canvas_w, int(round(sw * scale)))
    dh = min(canvas_h, int(round(sh * scale)))
    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    canvas.paste(img.resize((dw, dh), RESAMPLE),
                 ((canvas_w - dw) // 2, (canvas_h - dh) // 2))
    return canvas


# ---------------------------------------------------------------- 提取管线

def _write_report(report_path, report):
    if report_path is None:
        return
    p = Path(report_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8") as fp:
        json.dump(report, fp, ensure_ascii=False, indent=2)


def extract_from_image(img, canvas_w, canvas_h, out_dir,
                       has_alpha_hint=False, report_path=None):
    """PIL 图直接进管线(测试注入点;ffmpeg 视频链见 extract_from_video)→ report dict。

    路线判定 → 抠图/直取 → §9.3 归一化 → overlay PNG → bbox/字幕带 → report + report.json。
    report_path 缺省落 <out>/report.json;reject 路线:ok=false + error,不产 PNG;
    bandOk 仅在成功提取时有布尔义(其余 null)。
    """
    if report_path is None:
        report_path = Path(out_dir) / "report.json"
    warnings = []
    has_alpha = bool(detect_mode_alpha(img) or has_alpha_hint)
    rgb = np.asarray(img.convert("RGB"))
    bg_ratio, bg_max = frame_stats(rgb)
    route = judge_route(bg_ratio, bg_max, has_alpha)

    report = {
        "ok": False, "pngPath": None,
        "srcW": int(img.width), "srcH": int(img.height),
        "dstW": int(canvas_w), "dstH": int(canvas_h),
        "route": route,
        "bgRatio": round(bg_ratio, 4), "maxLuma": int(bg_max),
        "alphaBBox": None, "bandOk": None, "warnings": warnings,
    }

    if route == ROUTE_REJECT:
        reason = "背景占比 %.2f < %.2f(整幅画面/底色不够黑)" % (bg_ratio, KEY_BG_RATIO_MIN)
        report["error"] = ("route=reject: %s —— §9.1:不是纯黑底可抠素材,不能直接叠"
                           "(会整幅遮住正片),如实拒绝,不硬做" % reason)
        warnings.append("模板判为整幅画面已拒绝;请换带 alpha 或纯黑底的模板素材")
        _write_report(report_path, report)
        return report

    rgba = img.convert("RGBA") if route == ROUTE_ALPHA else key_to_rgba(rgb)
    out = normalize_to_canvas(rgba, canvas_w, canvas_h)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    png_path = out_dir / ("overlay_%dx%d.png" % (canvas_w, canvas_h))

    bbox = alpha_bbox(out)
    band_ok = band_check(bbox, canvas_h)
    if not band_ok:
        warnings.append("非透明像素侵入字幕带 y∈[78%%,95%%](bandOk=false,由调用方处置)")
    if bbox is None:
        # 评审 P1 修正:alpha 全空说明解码丢 alpha(半透明帧经 ffmpeg 转换变全透明)
        # 或该帧根本没有模板元素——注入就是「隐形模板」,必须如实失败,不硬做
        report["ok"] = False
        report["error"] = ("提取后无可见元素(alpha 全空):解码丢失 alpha 或该帧没有模板元素,"
                           "不能当叠加素材(§9.1 如实回报,不硬做)")
        _write_report(report_path, report)
        return report
    out.save(str(png_path))
    report.update({
        "ok": True,
        "pngPath": str(png_path),
        "alphaBBox": [int(v) for v in bbox],
        "bandOk": bool(band_ok),
    })
    _write_report(report_path, report)
    return report


def probe_video(ffprobe, src):
    """§9.1 第①步:ffprobe 探 v:0 的 width/height/pix_fmt(实测规范同款 show_entries)。"""
    argv = [str(ffprobe), "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=width,height,pix_fmt,r_frame_rate,duration",
            "-of", "json", str(src)]
    p = subprocess.run(argv, capture_output=True, encoding="utf-8", errors="replace")
    if p.returncode != 0:
        raise ExtractError("ffprobe 失败 (exit %d): %s"
                           % (p.returncode, (p.stderr or "").strip()[-400:]))
    try:
        streams = (json.loads(p.stdout or "{}") or {}).get("streams") or []
    except ValueError:
        raise ExtractError("ffprobe 输出不是 JSON: %s" % (p.stdout or "")[:200])
    if not streams:
        raise ExtractError("ffprobe 未探到视频流: %s" % src)
    s = streams[0]
    try:
        duration = s.get("duration")
        return {"width": int(s["width"]), "height": int(s["height"]),
                "pix_fmt": str(s.get("pix_fmt") or ""),
                "duration": float(duration) if duration not in (None, "N/A") else None}
    except (KeyError, TypeError, ValueError) as exc:
        raise ExtractError("ffprobe 流信息缺字段: %s (%s)" % (s, exc))


def frame_from_raw(data, width, height):
    """rawvideo RGBA 字节 → PIL Image(评审 P1 修正:image2 落盘链路会把
    yuva→rgba 的半透明转成全透明;rawvideo 管道实测保留 alpha)。"""
    expect = width * height * 4
    if len(data) < expect:
        raise ExtractError("rawvideo 帧字节数不足: %d < %d" % (len(data), expect))
    arr = np.frombuffer(data[:expect], dtype=np.uint8).reshape((height, width, 4))
    return Image.fromarray(arr, "RGBA")


def extract_frame(ffmpeg, src, t, width, height):
    """抽帧:rawvideo RGBA 管道直出内存,不经落盘(保 alpha)。"""
    argv = [str(ffmpeg), "-v", "error", "-ss", str(t), "-i", str(src),
            "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"]
    p = subprocess.run(argv, capture_output=True)
    if p.returncode != 0 or not p.stdout:
        raise ExtractError("ffmpeg 抽帧失败 (exit %d): %s"
                           % (p.returncode, (p.stderr or b"").decode("utf-8", "replace").strip()[-400:]))
    return frame_from_raw(p.stdout, width, height)


def default_sample_t(duration):
    """默认采样点:素材时长中段(评审 P2:§9.1 要求避开淡入首帧,t=0 是最差采样点)。"""
    if not duration or duration <= 0:
        return 0.0
    return round(duration / 2.0, 3)


def extract_from_video(src, canvas_w, canvas_h, out_dir, ffmpeg, ffprobe,
                       t=None, report_path=None):
    """视频链:ffprobe 探 pix_fmt/尺寸/时长 → rawvideo 抽帧(内存)→ extract_from_image 管线。

    基础设施失败 raise ExtractError(CLI 层转 report)。
    §9.1 建议抽 2-3 帧确认底色;当前取 --t 单帧,t 缺省取时长中段(避开第 0 帧淡入),
    阈值常量可调,真素材阶段按实测校准。
    """
    info = probe_video(ffprobe, src)
    if t is None:
        t = default_sample_t(info.get("duration"))
    pix_alpha = info["pix_fmt"] in ALPHA_PIX_FMTS
    img = extract_frame(ffmpeg, src, t, info["width"], info["height"])
    if not pix_alpha:
        # 源无 alpha:rawvideo 强制取 RGBA 管道,但第 4 通道对 yuv420p 无意义(恒 255);
        # 降回 RGB,路线判定以源 pix_fmt 为权威,不因帧模式误判 alpha 路线
        img = img.convert("RGB")
    return extract_from_image(img, canvas_w, canvas_h, out_dir,
                              has_alpha_hint=pix_alpha, report_path=report_path)


# ---------------------------------------------------------------- CLI

def _fail_report(error, **known):
    """判定前失败的 report 底座:未知字段如实置 null(route 在判定前为 null)。"""
    report = {"ok": False, "pngPath": None, "srcW": None, "srcH": None,
              "dstW": None, "dstH": None, "route": None,
              "bgRatio": None, "maxLuma": None, "alphaBBox": None,
              "bandOk": None, "warnings": [], "error": error}
    report.update(known)
    return report


def main(argv=None):
    try:  # Windows 控制台可能是 gbk,强制本进程 stdout 走 utf-8(调用方另注 PYTHONIOENCODING)
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    ap = argparse.ArgumentParser(
        description="幕析模板提取:--template <mp4|png> --canvas WxH --out <dir> "
                    "→ overlay_<WxH>.png + report.json")
    ap.add_argument("--template", help="模板素材(mp4 类视频或 png 等图片)")
    ap.add_argument("--canvas", help="画布尺寸 WxH,如 1080x1920")
    ap.add_argument("--out", help="输出目录(overlay_<W>x<H>.png 与默认 report.json 落这里)")
    ap.add_argument("--t", default=None, help="抽帧时刻(秒),缺省取素材时长中段(避开第 0 帧淡入)")
    ap.add_argument("--report", default=None, help="report.json 路径(默认 <out>/report.json)")
    ap.add_argument("--ffmpeg", default=None,
                    help="ffmpeg 全路径(视频素材必传;铁律:不碰 PATH 老快照)")
    ap.add_argument("--ffprobe", default=None, help="ffprobe 全路径(视频素材必传)")
    args = ap.parse_args(argv)

    out_dir = Path(args.out) if args.out else None
    report_path = Path(args.report) if args.report else \
        (out_dir / "report.json" if out_dir else None)

    def finish(report):
        _write_report(report_path, report)
        print(json.dumps(report, ensure_ascii=False), flush=True)
        return 0 if report.get("ok") else 1

    def fail(error, **known):
        return finish(_fail_report(error, **known))

    # ---- 参数校验:任务书要求缺 --template/--canvas → exit 1 + report
    # (argparse required 的退出码是 2,不合规,故手动校验)
    missing = [n for n, v in (("--template", args.template), ("--canvas", args.canvas),
                              ("--out", args.out)) if not (v or "").strip()]
    if missing:
        return fail("缺必填参数: %s" % ", ".join(missing))

    m = re.fullmatch(r"(\d{2,5})\s*[xX*]\s*(\d{2,5})", args.canvas.strip())
    if not m:
        return fail("--canvas 格式应为 WxH(如 1080x1920),实得 %r" % args.canvas,
                    dstW=None, dstH=None)
    canvas_w, canvas_h = int(m.group(1)), int(m.group(2))

    try:
        t = float(args.t) if args.t is not None else None
    except ValueError:
        return fail("--t 应为秒数,实得 %r" % args.t, dstW=canvas_w, dstH=canvas_h)
    if t is not None and t < 0:
        return fail("--t 应 ≥ 0,实得 %s" % t, dstW=canvas_w, dstH=canvas_h)

    src = Path(args.template)
    if not src.is_file():
        return fail("模板素材不存在: %s" % src, dstW=canvas_w, dstH=canvas_h)

    try:
        if src.suffix.lower() in IMAGE_EXTS:
            try:
                img = Image.open(src)
                img.load()
            except Exception as exc:
                return fail("模板图片读取失败: %s" % exc, dstW=canvas_w, dstH=canvas_h)
            report = extract_from_image(img, canvas_w, canvas_h, out_dir,
                                        report_path=report_path)
        else:
            if not args.ffmpeg or not args.ffprobe:
                return fail("视频素材必须显式传 --ffmpeg 与 --ffprobe 全路径"
                            "(全项目铁律:不碰 PATH 上的 ffmpeg 老快照)",
                            dstW=canvas_w, dstH=canvas_h)
            for name, path in (("--ffmpeg", args.ffmpeg), ("--ffprobe", args.ffprobe)):
                if not Path(path).is_file():
                    return fail("%s 指向的程序不存在: %s" % (name, path),
                                dstW=canvas_w, dstH=canvas_h)
            report = extract_from_video(src, canvas_w, canvas_h, out_dir,
                                        args.ffmpeg, args.ffprobe, t=t,
                                        report_path=report_path)
    except ExtractError as exc:
        return fail(str(exc), dstW=canvas_w, dstH=canvas_h)
    except Exception as exc:  # 兜底:任何未预期异常也必须出 report + exit 1
        return fail("template_extract 异常退出: %s" % exc, dstW=canvas_w, dstH=canvas_h)
    return finish(report)


if __name__ == "__main__":
    sys.exit(main())
