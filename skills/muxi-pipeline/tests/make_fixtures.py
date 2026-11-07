# -*- coding: utf-8 -*-
"""make_fixtures.py — 合成小素材生成器(T8 e2e smoke 的夹具,可复用模块 + CLI)。

用 tools ffmpeg 的 lavfi 合成(不依赖任何真实素材、不依赖 PATH):
  正片  <out>/material/{1,2,3}.mp4  1080×1920 / 30fps / 各 24s
        画面:深色底 0x101018 + 每 4s 一句烧录中文台词(共 6 句,每句显示 2.5s),
             字幕落在 y=1250 —— 恰在 02_ocr_dir 默认 crop 带 1080:260:0:1200(y∈[1200,1460))内;
        音频:aevalsrc 合成「语音段+真静音」——每句一个 2.0s 的 440Hz 正弦段
             ([4i+0.25, 4i+2.25]),句间静音 ≥2.0s、句尾静音 ≥1.75s,
             保证 auto_planner.pick_end(止点=句尾+endPad0.35+帧补偿0.068)能找到收口;
  片尾  <out>/ending/{1,2}.mp4     1080×1920 / 30fps / 2.5s、2.0s,纯色 + 静音 aac 轨
        (builder 对片尾音轨不敏感,带静音轨更稳);
  模板  <out>/template.mp4         1080×1920 / 30fps / 2s,纯黑底 0x000000 + 白色描边
        矩形 + 白字元素,全部集中在画面顶部 y∈[200,600](避开字幕带 y∈[1497,1824]
        即画布 78%–95% 带,保证 template_extract bandOk=true);libx264/yuv420p
        与真模板同 format —— 无 alpha,走 template_extract 的 black-key 抠图路线
        (T24,build_fixtures(with_template=True) 默认生成,--no-template 关闭)。

时间轴设计(与 02/03/04/planner 的判据逐项对齐,帧步进 0.5s、02 的 t=帧时刻+0.25、
03 外扩 0.25s —— 三者恰好抵消,subs_abs 句 i ≈ [4i, 4i+3.0],人声 [4i+0.25, 4i+2.25]):
  04 speech_runs(8%分位/+10dB):静音段为数字 0(RMS≈-120dB),正弦段明显活跃 → 检出即设计值;
  03 merge-gap 1.0s:相邻同文本帧间隔 0.5s < 1.0s → 每句并成一段;
  04/planner 句间停顿 0.60s:人声句间隔 2.0s > 0.6s → 每段人声各成一句。

字体坑规避:drawtext 的 Windows 盘符/空格路径转义是重灾区 —— 把字体复制到
<out>/_assets(纯 ASCII 相对名),ffmpeg 以 cwd=_assets 运行,filter 内全用相对路径。

自检:生成后 ffprobe 逐文件校验时长(24s±0.5)与分辨率(1080×1920),失败 exit 1。

CLI:
    python make_fixtures.py <outDir> [--no-template]
"""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
_REPO = _HERE.parent.parent.parent                    # 仓库根(skills/muxi-pipeline/tests → 上三级)
_TOOLS_FFMPEG = _REPO / "tools" / "ffmpeg" / "bin" / "ffmpeg.exe"
_TOOLS_FFPROBE = _REPO / "tools" / "ffmpeg" / "bin" / "ffprobe.exe"

W, H, FPS = 1080, 1920, 30
DUR = 24.0                                            # 正片时长(s)
SLOT = 4.0                                            # 句槽距:每 4s 一句
TEXT_DUR = 2.5                                        # 每句字幕显示时长
VOICE_DUR = 2.0                                       # 每句人声时长
VOICE_LEAD = 0.25                                     # 人声相对句槽起点的滞后
FREQ_HZ = 440.0
VOICE_AMP = 0.4
FONT_SIZE = 56
TEXT_Y = 1250                                         # 必须 ∈ [1200, 1460)(02 默认 crop 带)
BG_COLOR = "0x101018"
ENDING_COLORS = ["0x1b2a4a", "0x3a1b2a"]
ENDING_DURS = [2.5, 2.0]

# 合成模板(T24):纯黑底 + 白描边矩形/白字,元素集中顶部 y∈[200,600]。
# 字幕带 y∈[0.78H,0.95H]=[1497.6,1824] —— 元素最底 ≈ TPL_TEXT_Y+TPL_TEXT_SIZE*1.2
# ≈ 517,距带上缘 980px,bandOk 必为 true。
TPL_DUR = 2.0                                         # 模板时长(s)
TPL_BG = "0x000000"                                   # 纯黑底(亮度 0 ≤ 20 → bg 簇,走 black-key)
TPL_BOX = {"x": 120, "y": 220, "w": 840, "h": 160, "t": 10}   # 白描边矩形:y∈[220,380]
TPL_TEXT = "幕析模板元素"                              # 白字元素(6 CJK 字,居中)
TPL_TEXT_SIZE = 64
TPL_TEXT_Y = 440                                      # 文字顶:y∈[440,~517] ⊂ [200,600]
TPL_TEXTFILE = "template_text.txt"                    # drawtext textfile(UTF-8,绕 argv 编码坑)

# 短剧风台词(纯中文 —— 02 默认 has_cjk 过滤,禁拉丁)
LINES = [
    "你竟然敢背叛我",
    "今天谁都别想走",
    "你以为这样就能瞒过我",
    "这笔账我们慢慢算",
    "我等这一天等了十年",
    "好戏才刚刚开始",
]

# CJK 字体候选(按优先级;Windows 自带)
FONT_CANDIDATES = ["msyh.ttc", "msyhbd.ttc", "msyhl.ttc", "simhei.ttf",
                   "simsun.ttc", "Deng.ttf", "Dengb.ttf"]

DUR_TOL = 0.5                                         # 自检时长公差(s)


def default_ffmpeg():
    return str(_TOOLS_FFMPEG)


def default_ffprobe():
    return str(_TOOLS_FFPROBE)


def find_cjk_font(assets_dir):
    """把 Windows 自带 CJK 字体复制到 assets_dir(纯 ASCII 相对名);找不到返回 None。"""
    win_dir = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
    for name in FONT_CANDIDATES:
        src = win_dir / name
        if src.exists():
            dst = Path(assets_dir) / name
            if not dst.exists():
                shutil.copy2(src, dst)
            return name
    return None


def sentence_text_windows():
    """[(起, 止)] 每句字幕显示窗:[4i, 4i+2.5]。"""
    return [(i * SLOT, i * SLOT + TEXT_DUR) for i in range(len(LINES))]


def sentence_voice_windows():
    """[(起, 止)] 每句人声窗:[4i+0.25, 4i+2.25]。"""
    return [(i * SLOT + VOICE_LEAD, i * SLOT + VOICE_LEAD + VOICE_DUR)
            for i in range(len(LINES))]


def voice_expr(windows):
    """aevalsrc 表达式:窗内 440Hz 正弦、窗外数字 0(真静音)。"""
    gates = "+".join("between(t,%.3f,%.3f)" % (a, b) for a, b in windows)
    return "%.3f*sin(2*PI*%.1f*t)*(%s)" % (VOICE_AMP, FREQ_HZ, gates)


def drawtext_chain():
    """6 句 drawtext 串成的 -vf 链;字体/文本用相对名,依赖 cwd=assets_dir。"""
    parts = []
    for i, (a, b) in enumerate(sentence_text_windows()):
        parts.append(
            "drawtext=fontfile=%(font)s:textfile=line%(i)d.txt"
            ":fontsize=%(size)d:fontcolor=white:x=(w-text_w)/2:y=%(y)d"
            ":enable='between(t,%(a).2f,%(b).2f)'" % dict(font=FONT_NAME[0], i=i,
                                                          size=FONT_SIZE, y=TEXT_Y,
                                                          a=a, b=b))
    return ",".join(parts)


def run_ffmpeg(ffmpeg, args, cwd=None):
    p = subprocess.run([ffmpeg] + args, cwd=cwd, capture_output=True,
                       encoding="utf-8", errors="replace")
    if p.returncode != 0:
        raise SystemExit("ffmpeg 失败(exit %d):\n%s\n%s"
                         % (p.returncode, " ".join(args), p.stderr[-2000:]))
    return p


def ffprobe_info(ffprobe, path):
    """→ {duration, width, height};解析失败抛 SystemExit。"""
    p = subprocess.run([ffprobe, "-v", "error", "-show_entries",
                        "format=duration:stream=codec_type,width,height",
                        "-of", "json", str(path)],
                       capture_output=True, encoding="utf-8", errors="replace")
    if p.returncode != 0:
        raise SystemExit("ffprobe 失败(%s): %s" % (path, p.stderr[-500:]))
    j = json.loads(p.stdout or "{}")
    dur = float((j.get("format") or {}).get("duration") or 0.0)
    v = next((s for s in j.get("streams", []) if s.get("codec_type") == "video"), {})
    return {"duration": dur, "width": int(v.get("width") or 0),
            "height": int(v.get("height") or 0)}


def build_material(out_dir, ffmpeg):
    """3 个正片:深底+烧录字幕+正弦语音段。"""
    assets = Path(out_dir) / "_assets"
    font = FONT_NAME[0]
    vf = drawtext_chain()
    expr = voice_expr(sentence_voice_windows())
    for k in range(1, 4):
        out = Path(out_dir) / "material" / ("%d.mp4" % k)
        out.parent.mkdir(parents=True, exist_ok=True)
        run_ffmpeg(ffmpeg, [
            "-y", "-v", "error",
            "-f", "lavfi", "-i", "color=c=%s:s=%dx%d:r=%d:d=%.2f" % (BG_COLOR, W, H, FPS, DUR),
            "-f", "lavfi", "-i", "aevalsrc='%s':s=44100:d=%.2f" % (expr, DUR),
            "-vf", vf,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "96k",
            "-movflags", "+faststart",
            str(out),
        ], cwd=str(assets))


def build_endings(out_dir, ffmpeg):
    """2 个片尾:纯色 + 静音 aac 轨。"""
    for k in (1, 2):
        out = Path(out_dir) / "ending" / ("%d.mp4" % k)
        out.parent.mkdir(parents=True, exist_ok=True)
        d = ENDING_DURS[k - 1]
        run_ffmpeg(ffmpeg, [
            "-y", "-v", "error",
            "-f", "lavfi", "-i", "color=c=%s:s=%dx%d:r=%d:d=%.2f" % (ENDING_COLORS[k - 1], W, H, FPS, d),
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
            "-t", "%.2f" % d,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "64k",
            "-movflags", "+faststart",
            str(out),
        ])


def template_drawtext_chain():
    """模板元素 -vf 链:白描边矩形(drawbox t=只画边框)+ 白字(drawtext),全静态。

    字体/文本用相对名,依赖 cwd=assets_dir(同正片 drawtext 的字体坑规避)。
    """
    b = TPL_BOX
    return ",".join([
        "drawbox=x=%(x)d:y=%(y)d:w=%(w)d:h=%(h)d:color=white:t=%(t)d" % b,
        "drawtext=fontfile=%(font)s:textfile=%(txt)s"
        ":fontsize=%(size)d:fontcolor=white:x=(w-text_w)/2:y=%(y)d"
        % dict(font=FONT_NAME[0], txt=TPL_TEXTFILE, size=TPL_TEXT_SIZE, y=TPL_TEXT_Y),
    ])


def build_template(out_dir, ffmpeg):
    """合成模板 template.mp4:纯黑底 + 白描边矩形/白字(顶部,避开字幕带)。

    libx264/yuv420p 与真模板同 format —— 无 alpha 码流,template_extract 按纯黑底
    判 black-key 抠图路线;无音频轨(提取只探 v:0)。
    """
    out = Path(out_dir) / "template.mp4"
    out.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg(ffmpeg, [
        "-y", "-v", "error",
        "-f", "lavfi", "-i", "color=c=%s:s=%dx%d:r=%d:d=%.2f" % (TPL_BG, W, H, FPS, TPL_DUR),
        "-vf", template_drawtext_chain(),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(out),
    ], cwd=str(Path(out_dir) / "_assets"))


def self_check(out_dir, ffprobe, with_template=True):
    """ffprobe 逐文件自检并打印;不达标抛 SystemExit(1)。"""
    expect = [("material/%d.mp4" % k, DUR) for k in (1, 2, 3)] + \
             [("ending/%d.mp4" % k, ENDING_DURS[k - 1]) for k in (1, 2)]
    if with_template:
        expect.append(("template.mp4", TPL_DUR))
    infos = {}
    for rel, want in expect:
        p = Path(out_dir) / rel
        if not p.exists():
            raise SystemExit("自检失败: 缺文件 %s" % p)
        info = ffprobe_info(ffprobe, p)
        infos[rel] = info
        ok_dur = abs(info["duration"] - want) <= DUR_TOL
        ok_res = info["width"] == W and info["height"] == H
        print("  %-18s dur=%.3fs (期望 %.1f±%.1f)  %dx%d  %s"
              % (p.name, info["duration"], want, DUR_TOL,
                 info["width"], info["height"],
                 "OK" if (ok_dur and ok_res) else "FAIL"))
        if not ok_dur:
            raise SystemExit("自检失败: %s 时长 %.3fs 超出 %.1f±%.1f"
                             % (p, info["duration"], want, DUR_TOL))
        if not ok_res:
            raise SystemExit("自检失败: %s 分辨率 %dx%d ≠ %dx%d(竖屏)"
                             % (p, info["width"], info["height"], W, H))
    return infos


def build_fixtures(out_dir, ffmpeg=None, ffprobe=None, with_template=True):
    """生成全部夹具并自检;返回 {相对名: {duration,width,height}}。

    out_dir 下产出:material/{1,2,3}.mp4、ending/{1,2}.mp4、_assets/(字体+文本,
    drawtext 的 cwd 依赖,勿删);with_template=True(默认,T24)另产 template.mp4
    合成模板。向后兼容:既有调用(仅 ffmpeg/ffprobe 位置/关键字)行为不变,
    仅多一个 template.mp4 产物;--no-template 可关。
    """
    ffmpeg = ffmpeg or default_ffmpeg()
    ffprobe = ffprobe or default_ffprobe()
    if not os.path.exists(ffmpeg):
        raise SystemExit("找不到 ffmpeg: %s" % ffmpeg)
    if not os.path.exists(ffprobe):
        raise SystemExit("找不到 ffprobe: %s" % ffprobe)

    out_dir = Path(out_dir)
    assets = out_dir / "_assets"
    assets.mkdir(parents=True, exist_ok=True)

    font = find_cjk_font(assets)
    if font is None:
        raise SystemExit("Windows Fonts 下找不到中文字体(候选: %s)" % ", ".join(FONT_CANDIDATES))
    FONT_NAME[0] = font

    for i, line in enumerate(LINES):          # drawtext 文本走 UTF-8 textfile,绕开 argv 编码坑
        (assets / ("line%d.txt" % i)).write_text(line, encoding="utf-8", newline="")

    print("生成正片 material/{1,2,3}.mp4 (24s, 6 句台词+语音段)...")
    build_material(out_dir, ffmpeg)
    print("生成片尾 ending/{1,2}.mp4 (%ss/%ss, 静音轨)..." % (ENDING_DURS[0], ENDING_DURS[1]))
    build_endings(out_dir, ffmpeg)
    if with_template:
        (assets / TPL_TEXTFILE).write_text(TPL_TEXT, encoding="utf-8", newline="")
        print("生成合成模板 template.mp4 (%ss, 黑底+白描边矩形/白字, "
              "元素 y∈[%d,%d] 避开字幕带 y78–95%%)..."
              % (TPL_DUR, TPL_BOX["y"], TPL_TEXT_Y + int(TPL_TEXT_SIZE * 1.2)))
        build_template(out_dir, ffmpeg)
    print("ffprobe 自检:")
    return self_check(out_dir, ffprobe, with_template=with_template)


FONT_NAME = [None]                                # drawtext_chain 与 build_material 共享的字体文件名


def main(argv=None):
    try:                                          # Windows 控制台 gbk 兜底
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    args = argv if argv is not None else sys.argv[1:]
    no_tpl = "--no-template" in args                 # T24:默认生成模板,可显式关闭
    args = [a for a in args if a != "--no-template"]
    if len(args) != 1:
        print("用法: python make_fixtures.py <outDir> [--no-template]", file=sys.stderr)
        return 2
    infos = build_fixtures(args[0], with_template=not no_tpl)
    print("全部夹具就绪: %d 个文件" % len(infos))
    return 0


if __name__ == "__main__":
    sys.exit(main())
