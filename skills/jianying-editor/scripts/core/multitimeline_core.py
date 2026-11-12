"""切点表 -> 剪映多时间线草稿：构建与自查核心。

被 scripts/multitimeline_builder.py 调用。核心约束（均为实测结论，详见 references/multitimeline.md）：

1. 多时间线结构 = Timelines/project.json + Timelines/<大写UUID v4>/draft_content.json + 根 timeline_layout.json；
   根 draft_content.json 必须与主时间线 content 字节一致。
2. 只生成明文草稿。剪映 11.7 保存后会把 content 加密（头部不是 `{`），之后脚本无法再注入，
   对已加密草稿的唯一正确动作是重建新草稿。
3. 主轨游标一律用整数微秒（片段实际写入末端），避免 float 秒累加产生 1us 级累计重叠。
4. 音频随视频片段走：不生成独立音频轨（时间线音频轨恒为 0 条），校验断言 `audio_tracks_zero`。
"""

import hashlib
import json
import os
import random
import shutil
import sys
import tempfile
import time
import uuid

from utils.formatters import get_default_drafts_root
from jy_wrapper import JyProject
from pyJianYingDraft.segment import Speed
from pyJianYingDraft import (
    ClipSettings,
    TextBackground,
    TextBorder,
    TextStyle,
    VideoMaterial,
    trange,
)

# ---------------------------------------------------------------- 常量 / 版式预设

# 剪映 style.size 与成品像素字高不是 1:1。1080x1920 下实测 1 单位 ≈ 6px；描边 width 40 ≈ 4px。
FONT_SIZE_UNIT_PX = 6.0
STROKE_UNIT_PER_PX = 10.0

# 可选文本层：数值全部来自 1080x1920 样片量测，仅在 spec.texts 非空时启用。
TEXT_PRESETS = {
    "subtitle": {  # 白字幕（与烧死字幕冲突，默认不用）
        "anchor": "top_center", "x": 0.5, "y": 0.66,
        "size_px": 63, "color": (1.0, 1.0, 1.0), "stroke_px": 4, "duration": 2.0,
    },
    "hook_bottom": {  # 黄字钩子（底部款）：顶边 75.4%
        "anchor": "top_center", "x": 0.5, "y": 0.754,
        "size_px": 65, "color": (1.0, 0.886, 0.290), "stroke_px": 5, "duration": 3.0,
    },
    "hook_top": {  # 黄字钩子（顶部款）
        "anchor": "top_center", "x": 0.5, "y": 0.09,
        "size_px": 65, "color": (1.0, 0.886, 0.290), "stroke_px": 5, "duration": 3.0,
    },
    "location": {  # 地点标签左上
        "anchor": "top_left", "x": 0.086, "y": 0.067,
        "size_px": 100, "color": (1.0, 1.0, 1.0), "stroke_px": 4, "align": 0, "duration": 3.0,
    },
    "badge": {  # 角标「热播漫剧」右上：金字 #FFD700 / 深红底 #901810
        "anchor": "top_right", "x": 0.865, "y": 0.017,
        "size_px": 48, "color": (1.0, 0.843, 0.0), "stroke_px": 0,
        "background": "#901810", "align": 1, "duration": 3.0,
    },
    "disclaimer": {  # 竖排免责声明左侧
        "anchor": "top_left", "x": 0.025, "y": 0.29,
        "size_px": 47, "color": (1.0, 1.0, 1.0), "stroke_px": 4,
        "align": 0, "vertical": True, "duration": 3.0,
    },
    "title": {  # 剧名标题：顶边 88%，44.6px，宽上限 700px
        "anchor": "top_center", "x": 0.5, "y": 0.88,
        "size_px": 44.6, "color": (1.0, 1.0, 1.0), "stroke_px": 2,
        "align": 1, "max_width_px": 700, "duration": 3.0,
    },
    "ai_label": {  # AI 标注
        "anchor": "center", "x": 0.5, "y": 0.96,
        "size_px": 36, "color": (1.0, 1.0, 1.0), "stroke_px": 2, "align": 1, "duration": 3.0,
    },
}

# ---------------------------------------------------------------- spec 读取

REQUIRED_KEYS = ("draft_name", "source_dir", "ending_dir", "rows")

# 用户长期规则（2026-11 起）：草稿内所有视频片段（含片尾）scale 必须严格 1.0、位置 (0,0)。
# 禁止 1.5 / 2.25 / 0.667 / 1.02 之类缩放；混档素材先做 _norm<宽x高> 归一化副本，而不是改缩放。
SCALE_RULE = "所有视频片段（含片尾）scale 必须严格 1.0、transform 必须 (0, 0)"
SCALING_KEYS = ("per_clip", "ending_scale", "base_height", "scale")


def _warn_scale_rule(source):
    """显式开启缩放时的醒目告警（默认路径不应触发）。"""
    print(
        "[WARN][违反用户规则] " + SCALE_RULE + "\n"
        f"        检测到显式缩放配置: {source}；落盘仍强制 1.0/(0,0)，verify 将判定失败。\n"
        "        正确做法：画布取素材主流原生分辨率，非该分辨率的素材先做 _norm<宽x高> 归一化副本。",
        file=sys.stderr,
        flush=True,
    )


def load_spec(path):
    """读取并补齐 spec 默认值。rows 里每条就是切点表的一行。"""
    with open(path, "r", encoding="utf-8") as f:
        spec = json.load(f)
    missing = [k for k in REQUIRED_KEYS if not spec.get(k)]
    if missing:
        raise ValueError(f"spec 缺少必填字段: {', '.join(missing)}")

    spec = dict(spec)
    spec["source_dir"] = os.path.abspath(spec["source_dir"])
    spec["ending_dir"] = os.path.abspath(spec["ending_dir"])
    spec["drafts_root"] = os.path.abspath(
        spec.get("drafts_root") or get_default_drafts_root()
    )
    spec["stage_root"] = os.path.abspath(
        spec.get("stage_root")
        or os.path.join(tempfile.gettempdir(), "jy_multitimeline_stage")
    )
    canvas = spec.get("canvas") or {}
    spec["canvas"] = {
        "width": int(canvas.get("width", 1080)),
        "height": int(canvas.get("height", 1920)),
    }
    spec["fps"] = int(spec.get("fps", 30))
    spec["source_pattern"] = spec.get("source_pattern") or "{n}.mp4"
    spec["ending_pattern"] = spec.get("ending_pattern") or "{n}.mp4"
    # T4 片头/片尾模板(整段视频,可选):空串=不使用;与 PNG 模板(templateVideo)互不影响
    spec["head_template"] = str(spec.get("head_template") or "")
    spec["tail_template"] = str(spec.get("tail_template") or "")
    # U5d 多模板池(可选):按出片序轮换;空池=未启用,回退上面的单值字段
    spec["head_templates"] = [str(p) for p in (spec.get("head_templates") or []) if str(p)]
    spec["tail_templates"] = [str(p) for p in (spec.get("tail_templates") or []) if str(p)]
    spec["video_speed"] = str(spec.get("video_speed") or "none")
    spec["timeline_name_pattern"] = spec.get("timeline_name_pattern") or "时间线{n:02d}"
    spec["texts"] = spec.get("texts") or []
    spec["fit"] = spec.get("fit") or {}
    flags = [k for k in SCALING_KEYS if spec["fit"].get(k)]
    if flags:
        _warn_scale_rule(", ".join("fit." + k for k in flags))
    for i, row in enumerate(spec["rows"], start=1):
        row.setdefault("idx", i)
        row.setdefault("expected_s", None)
    return spec


def source_path(spec, n):
    return os.path.join(spec["source_dir"], spec["source_pattern"].format(n=n))


def ending_path(spec, n):
    return os.path.join(spec["ending_dir"], spec["ending_pattern"].format(n=n))


def timeline_name(spec, idx):
    return spec["timeline_name_pattern"].format(n=idx)


# ---------------------------------------------------------------- 素材


def material_duration_s(path):
    """与 add_media_safe 使用同一份解析结果。"""
    return VideoMaterial(path).duration / 1e6


# ---------------------------------------------------------------- 切点 -> 片段


def apply_template_rotation(spec, row):
    """U5d 多模板轮换:按 plan 行号 no %% len 取池内模板,回写单值字段。

    池为空(未启用多模板或全缺回退)时不动单值字段,保持 T4 单模板行为;
    build_clips 只读单值字段,对此无感知。
    """
    no = int(row.get("idx") or 0)
    for key, pool_key in (("head_template", "head_templates"),
                          ("tail_template", "tail_templates")):
        pool = spec.get(pool_key) or []
        if pool:
            spec[key] = pool[no % len(pool)]


def build_clips(spec, row):
    """把一行切点展开成片段列表。

    row = {"start": {"file","at_s"}, "end": {"file","at_s"}, "ending": n, "preroll": {...}}
    前贴（可选）：同一文件两段，preroll 给 in_s / cut_s / out_s。
    T4 模板（可选）：spec.head_template 整段贴在时间线最前，spec.tail_template 整段贴在
    最末（片尾分段之后）；画幅不符由 apply_aspect_crop 居中裁切，不缩放。
    """
    clips = []
    head_t = spec.get("head_template")
    if head_t:
        if not os.path.isfile(head_t):
            raise ValueError(f"片头模板不存在: {head_t}")
        clips.append({"path": head_t, "whole": True, "template": True})
    pre = row.get("preroll", spec.get("preroll"))
    if pre:
        p = source_path(spec, pre["file"])
        a, b, c = float(pre["in_s"]), float(pre["cut_s"]), float(pre["out_s"])
        clips.append({"path": p, "source_start": a, "duration": round(b - a, 3), "fit": True})
        clips.append({"path": p, "source_start": b, "duration": round(c - b, 3), "fit": True})

    sf, st = int(row["start"]["file"]), float(row["start"].get("at_s", 0.0))
    ef, et = int(row["end"]["file"]), float(row["end"].get("at_s", 0.0))
    if ef < sf:
        raise ValueError(f"R{row['idx']} 止点文件 {ef} 小于起点文件 {sf}")

    durs = {n: material_duration_s(source_path(spec, n)) for n in range(sf, ef + 1)}
    for n in range(sf, ef + 1):
        if n == sf and n == ef:
            if et <= st:
                raise ValueError(f"R{row['idx']} 同文件起止点为空: {st}->{et}")
            clips.append({"path": source_path(spec, n), "source_start": st,
                          "duration": round(et - st, 3), "fit": True})
        elif n == sf:
            clips.append({"path": source_path(spec, n), "source_start": st,
                          "duration": round(durs[n] - st, 3), "fit": True})
        elif n == ef:
            clips.append({"path": source_path(spec, n), "source_start": 0,
                          "duration": round(et, 3), "fit": True})
        else:
            clips.append({"path": source_path(spec, n), "whole": True, "fit": True})

    if row.get("ending"):
        clips.append({"path": ending_path(spec, row["ending"]), "whole": True, "fit": False})
    tail_t = spec.get("tail_template")
    if tail_t:
        if not os.path.isfile(tail_t):
            raise ValueError(f"片尾模板不存在: {tail_t}")
        clips.append({"path": tail_t, "whole": True, "template": True})
    return clips


def fit_scale(spec):
    """分辨率对齐比例：默认恒为 1.0（用户规则：全片不缩放）。

    fit.scale / fit.base_height 是旧的显式缩放路径，已默认关闭：只在 spec 里显式写死时
    才返回非 1.0，并打印醒目告警；这种草稿必定无法通过 verify。
    """
    fit = spec["fit"]
    if fit.get("scale"):
        _warn_scale_rule("fit.scale")
        return float(fit["scale"]), "explicit"
    if fit.get("base_height"):
        _warn_scale_rule("fit.base_height")
        return spec["canvas"]["height"] / float(fit["base_height"]), "base_height"
    return 1.0, "none"


_SIZE_CACHE = {}


def material_size(path):
    """素材像素尺寸（复用 VideoMaterial 的解析结果）。"""
    key = os.path.normcase(os.path.abspath(path))
    if key not in _SIZE_CACHE:
        m = VideoMaterial(path)
        _SIZE_CACHE[key] = (int(m.width), int(m.height))
    return _SIZE_CACHE[key]


def clip_scale(spec, path, is_source=True):
    """单片段对齐比例。

    默认恒为 1.0（用户长期规则：全片不缩放、位置 (0,0)）。
    fit.per_clip / fit.ending_scale 属显式违规路径，已默认关闭：显式开启会打印醒目告警，
    且 build_timeline 不采纳该值，verify 必然判失败。
    """
    if is_source and spec["fit"].get("per_clip"):
        _warn_scale_rule("fit.per_clip")
        return spec["canvas"]["height"] / float(material_size(path)[1]), "per_clip"
    if not is_source and spec["fit"].get("ending_scale"):
        _warn_scale_rule("fit.ending_scale")
        return spec["canvas"]["height"] / float(material_size(path)[1]), "ending_scale"
    return fit_scale(spec)


# ---------------------------------------------------------------- 文本层（可选）


def _size_units(px):
    return px / FONT_SIZE_UNIT_PX


def _stroke_units(px):
    return px * STROKE_UNIT_PER_PX


def _char_width_units(text):
    return sum(1.0 if ord(ch) > 127 else 0.55 for ch in text)


def _estimate_box(text, size_px, vertical=False, max_width_px=None):
    glyph_h = size_px * 1.25
    if vertical:
        return glyph_h, glyph_h * max(len(text), 1)
    width = _char_width_units(text) * size_px
    if max_width_px:
        width = min(width, max_width_px)
    return width, glyph_h


def _to_transform(anchor, x, y, box_w, box_h, canvas_w, canvas_h):
    """版式坐标（顶边/左/右）-> clip.transform（1.0 = 半个画布）。"""
    w_r, h_r = box_w / canvas_w, box_h / canvas_h
    if anchor == "top_left":
        cx, cy = x + w_r / 2, y + h_r / 2
    elif anchor == "top_right":
        cx, cy = x - w_r / 2, y + h_r / 2
    elif anchor == "top_center":
        cx, cy = x, y + h_r / 2
    else:
        cx, cy = x, y
    return 2.0 * (cx - 0.5), -2.0 * (cy - 0.5)


def add_texts(project, spec, row):
    """按 spec.texts / row.texts 叠加文本。空列表时整条时间线零文本轨。"""
    items = list(spec.get("texts") or []) + list(row.get("texts") or [])
    if not items:
        return 0
    cw, ch = spec["canvas"]["width"], spec["canvas"]["height"]
    for item in items:
        preset_name = item.get("preset", "subtitle")
        p = dict(TEXT_PRESETS[preset_name])
        p.update({k: v for k, v in item.items() if k != "preset" and k != "text"})
        text = item["text"]
        size_px = p["size_px"]
        vertical = bool(p.get("vertical"))
        box_w, box_h = _estimate_box(text, size_px, vertical, p.get("max_width_px"))
        tx, ty = _to_transform(p["anchor"], p["x"], p["y"], box_w, box_h, cw, ch)

        kwargs = {
            "style": TextStyle(
                size=_size_units(size_px),
                color=p["color"],
                align=p.get("align", 1),
                vertical=vertical,
                auto_wrapping=bool(p.get("max_width_px")),
                max_line_width=(p["max_width_px"] / cw) if p.get("max_width_px") else 0.82,
            ),
            "clip_settings": ClipSettings(transform_x=tx, transform_y=ty),
        }
        if p["stroke_px"] > 0:
            kwargs["border"] = TextBorder(
                color=(0.0, 0.0, 0.0), alpha=1.0, width=_stroke_units(p["stroke_px"])
            )
        if p.get("background"):
            kwargs["background"] = TextBackground(
                color=p["background"], style=1, alpha=1.0, round_radius=0.15,
                width=min(box_w / cw, 1.0), height=min(box_h / ch, 1.0),
            )
        project.add_text_simple(
            text,
            start_time=float(item.get("start", 0.0)),
            duration=float(item.get("duration", p["duration"])),
            track_name="Text_" + preset_name,
            **kwargs,
        )
    return len(items)


# ---------------------------------------------------------------- 单条时间线


def build_timeline(spec, row, out_root, timeline_id=None):
    """在 out_root 下生成一条明文时间线草稿（stage 目录，未组装）。"""
    w, h = spec["canvas"]["width"], spec["canvas"]["height"]
    name = f"tl{int(row['idx']):02d}"
    # 用户规则：画布只取 spec；缩放恒为 1.0，不读 fit，也不由素材/缩放反推画布
    scale, scale_src = 1.0, "fixed_1.0"

    project = JyProject(name, width=w, height=h, drafts_root=out_root, overwrite=True)
    project.script.fps = spec["fps"]

    # U5d 多模板:本条按行号从池里取模板,回写单值字段后交给 build_clips
    apply_template_rotation(spec, row)
    clips = build_clips(spec, row)
    # T6 轻随机变速:每条时间线抽一个速度,只作用于正文切段;
    # whole(片尾/模板/整段贴)不动,保证片尾与模板时长稳定
    tl_speed = None
    if str(spec.get("video_speed") or "none") == "random":
        tl_speed = random.uniform(0.99, 1.03)
    cursor_us = 0
    for clip in clips:
        if clip.get("whole"):
            dur_s = material_duration_s(clip["path"])
            if not dur_s:
                raise ValueError(f"无法读取素材时长: {clip['path']}")
            duration_arg, src_s = f"{dur_s:.3f}s", 0
        else:
            dur_s = float(clip["duration"])
            duration_arg, src_s = dur_s, float(clip.get("source_start", 0))

        seg = project.add_media_safe(
            clip["path"], start_time=cursor_us, duration=duration_arg,
            track_name="VideoTrack", source_start=src_s,
        )
        if seg is None:
            raise RuntimeError(f"素材导入失败: {clip['path']}")
        # 用户长期规则：无论 spec 写了什么，落盘一律 scale=1.0、位置 (0,0)。
        seg.clip_settings = ClipSettings(scale_x=1.0, scale_y=1.0,
                                        transform_x=0.0, transform_y=0.0)
        if tl_speed and not clip.get("whole") and seg.source_timerange:
            src_us = seg.source_timerange.duration
            seg.target_timerange.duration = max(1, int(round(src_us / tl_speed)))
            # speed 导出读 segment.speed(MediaSegment);原位变更保 global_id 与 extra_material_refs 一致
            seg.speed.speed = tl_speed
        # 硬规则：音频随视频片段走，不生成独立音频轨（audio_segments 恒为 0）
        # 整数微秒游标 = 实际写入片段末端，避免帧对齐累计重叠
        cursor_us = seg.target_timerange.start + seg.target_timerange.duration

    text_count = add_texts(project, spec, row)
    project.save()

    content_path = os.path.join(project.draft_dir, "draft_content.json")
    # JyProject 会把画布设成首个素材的分辨率；spec 里的画布必须为准（否则 1922 宽素材会改画布）
    rewrite_json(content_path, {"canvas_config": {"width": w, "height": h, "ratio": "original"}})
    aspect_crops = apply_aspect_crop(content_path, spec)
    if timeline_id:
        rewrite_json(content_path, {"id": timeline_id})
    return {
        "idx": int(row["idx"]),
        "name": name,
        "path": project.draft_dir,
        "clips": len(clips),
        "texts": text_count,
        "aspect_crops": aspect_crops,
        "end_s": round(cursor_us / 1e6, 3),
        "scale": round(scale, 6),
        "scale_source": scale_src,
    }


def _crop_corners(sw, sh, tw, th):
    """源/目标画幅比例不一致时返回居中裁切的归一化角点(左上x,y,右下x,y);一致则 None。

    比例差 <=0.5% 视为同比例不裁;源更宽裁左右,源更高裁上下;任一边缺失返回 None。
    """
    if not sw or not sh or not tw or not th:
        return None
    src_r, tgt_r = sw / sh, tw / th
    if abs(src_r - tgt_r) <= 0.005:
        return None
    if src_r > tgt_r:
        keep = tgt_r / src_r
        x0 = (1.0 - keep) / 2.0
        return (x0, 0.0, x0 + keep, 1.0)
    keep = src_r / tgt_r
    y0 = (1.0 - keep) / 2.0
    return (0.0, y0, 1.0, y0 + keep)


def apply_aspect_crop(content_path, spec):
    """画幅策略非 follow 时,对草稿视频素材写居中裁切角点(建稿层补丁,不重编码)。

    VideoMaterial 导出恒带 crop/crop_scale 字段,这里只按 spec 画布与素材宽高改角点;
    正片与片尾同样处理。返回打了补丁的素材数;follow 或画布缺失时不做任何修改。
    """
    spec = spec or {}
    orientation = str(spec.get("orientation") or "follow")
    canvas = spec.get("canvas") or {}
    tw, th = int(canvas.get("width") or 0), int(canvas.get("height") or 0)
    if orientation == "follow" or not tw or not th:
        return 0
    content = read_json(content_path)
    patched = 0
    for material in ((content.get("materials") or {}).get("videos") or []):
        corners = _crop_corners(int(material.get("width") or 0),
                                int(material.get("height") or 0), tw, th)
        if corners is None:
            continue
        material["crop"] = {
            "upper_left_x": corners[0], "upper_left_y": corners[1],
            "upper_right_x": corners[2], "upper_right_y": corners[1],
            "lower_left_x": corners[0], "lower_left_y": corners[3],
            "lower_right_x": corners[2], "lower_right_y": corners[3],
        }
        material["crop_scale"] = 1.0
        patched += 1
    if patched:
        write_json(content_path, content)
    return patched


# ---------------------------------------------------------------- JSON 工具


def read_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path, obj):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def rewrite_json(path, patch):
    """读-改-写；patch 为 dict 时只覆盖这些顶层字段。"""
    content = read_json(path)
    content.update(patch)
    write_json(path, content)
    return content


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def is_plaintext_json(path):
    """剪映保存后的 content 是 AES 密文（头部不是 `{`）；密文一律视为不可写。"""
    if not os.path.exists(path):
        return False
    with open(path, "rb") as f:
        head = f.read(4096).lstrip()
    return head.startswith(b"{")


def guid():
    h = uuid.uuid4().hex.upper()
    return f"{h[0:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:32]}"


# ---------------------------------------------------------------- 组装多时间线


def assemble(spec, built, timeline_ids):
    """把 N 条 stage 草稿合成一个多时间线草稿。

    - 以第 1 条 stage 草稿为骨架（含 draft_meta_info/attachment/settings 等）
    - Timelines/<大写UUID>/draft_content.json 写各条内容，content.id = 该 UUID
    - 根 draft_content.json = 主时间线 content 的字节拷贝
    - project.json 与 timeline_layout.json 的 id 集合完全一致
    """
    draft_dir = os.path.join(spec["drafts_root"], spec["draft_name"])
    base = built[0]["path"]

    shutil.copytree(base, draft_dir)
    for rel in ("draft_content.json.bak", "template-2.tmp", "draft_virtual_store.json",
                ".backup", os.path.join("Timelines")):
        p = os.path.join(draft_dir, rel)
        if os.path.isfile(p) or os.path.isdir(p):
            remove_path(p)

    tl_root = os.path.join(draft_dir, "Timelines")
    os.makedirs(tl_root, exist_ok=True)
    tpl_dir = base

    for tid, item in zip(timeline_ids, built):
        tdir = os.path.join(tl_root, tid)
        os.makedirs(tdir, exist_ok=True)
        for fname in ("attachment_editing.json", "attachment_pc_common.json"):
            src = os.path.join(tpl_dir, fname)
            if os.path.exists(src) and not os.path.exists(os.path.join(tdir, fname)):
                shutil.copy2(src, os.path.join(tdir, fname))
        ca = os.path.join(tpl_dir, "common_attachment")
        if os.path.isdir(ca) and not os.path.isdir(os.path.join(tdir, "common_attachment")):
            shutil.copytree(ca, os.path.join(tdir, "common_attachment"), dirs_exist_ok=True)
        idm = os.path.join(tdir, "common_attachment", "attachment_id_mapping.json")
        if os.path.exists(idm):
            remove_path(idm)

        src_content = os.path.join(item["path"], "draft_content.json")
        dst_content = os.path.join(tdir, "draft_content.json")
        shutil.copy2(src_content, dst_content)
        rewrite_json(dst_content, {"id": tid})

    main_id = timeline_ids[0]
    shutil.copy2(os.path.join(tl_root, main_id, "draft_content.json"),
                 os.path.join(draft_dir, "draft_content.json"))

    meta_src = os.path.join(base, "draft_meta_info.json")
    if os.path.exists(meta_src):
        meta = read_json(meta_src)
        meta["draft_id"] = guid()
        write_json(os.path.join(draft_dir, "draft_meta_info.json"), meta)

    base_t = int(time.time()) * 1000000
    names = [timeline_name(spec, item["idx"]) for item in built]
    timelines = [
        {"create_time": base_t + i * 1000000, "id": tid, "is_marked_delete": False,
         "name": names[i], "update_time": base_t + i * 1000000}
        for i, tid in enumerate(timeline_ids)
    ]
    project_json = {
        "config": {"color_space": 0, "hdr_vivid": False, "mixed_track_mode_on": False,
                   "render_index_track_mode_on": False, "use_float_render": False},
        "create_time": base_t,
        "id": main_id,
        "main_timeline_id": main_id,
        "timelines": timelines,
        "update_time": base_t,
        "version": 0,
    }
    write_json(os.path.join(tl_root, "project.json"), project_json)
    write_json(os.path.join(draft_dir, "timeline_layout.json"), {
        "activeTimeline": main_id,
        "dockItems": [{"dockIndex": 0, "ratio": 1, "timelineIds": timeline_ids,
                       "timelineNames": names}],
        "layoutOrientation": 1,
    })
    return draft_dir


def remove_path(path):
    """删除单个文件/目录（不递归删除草稿根，调用方保证路径安全）。"""
    if os.path.isfile(path) or os.path.islink(path):
        os.remove(path)
    elif os.path.isdir(path):
        for root, _dirs, files in os.walk(path):
            for f in files:
                try:
                    os.chmod(os.path.join(root, f), 0o777)
                except Exception:
                    pass
            for d in _dirs:
                try:
                    os.chmod(os.path.join(root, d), 0o777)
                except Exception:
                    pass
        shutil.rmtree(path, ignore_errors=True)


# ---------------------------------------------------------------- 自查


def analyze_content(content, spec, row, expected_s):
    """单条时间线指标：时长/段数/片尾衔接/空隙重叠/文本轨/画布/fps/scale。"""
    w, h = spec["canvas"]["width"], spec["canvas"]["height"]
    tracks = content["tracks"]
    vtrack = next((t for t in tracks if t["type"] == "video"), None)
    if not vtrack:
        return {"ok": False, "error": "没有视频轨"}
    segs = sorted(vtrack["segments"], key=lambda s: s["target_timerange"]["start"])

    holes, overlaps, max_hole_us = 0, 0, 0
    for a, b in zip(segs, segs[1:]):
        a_end = a["target_timerange"]["start"] + a["target_timerange"]["duration"]
        b_start = b["target_timerange"]["start"]
        if b_start > a_end:
            holes += 1
            max_hole_us = max(max_hole_us, b_start - a_end)
        elif b_start < a_end:
            overlaps += 1

    # 硬规则：音频随视频片段走，时间线上不应存在独立音频轨
    atracks = [t for t in tracks if t["type"] == "audio"]

    mats = {m["id"]: m for m in content["materials"]["videos"]}
    scale_bad, transform_bad = [], []
    scale_values = set()
    for s in segs:
        path = mats.get(s["material_id"], {}).get("path", "")
        got, tf = s["clip"]["scale"], s["clip"]["transform"]
        scale_values.add(round(got["x"], 6))
        # 硬断言：不按 spec.fit 推期望值，一律要求 1.0（用户长期规则）
        if abs(got["x"] - 1.0) > 1e-9 or abs(got["y"] - 1.0) > 1e-9:
            scale_bad.append({"file": os.path.basename(path),
                              "want": [1.0, 1.0],
                              "got": [round(got["x"], 6), round(got["y"], 6)]})
        if abs(tf["x"]) > 1e-9 or abs(tf["y"]) > 1e-9:
            transform_bad.append({"file": os.path.basename(path),
                                  "want": [0.0, 0.0],
                                  "got": [round(tf["x"], 6), round(tf["y"], 6)]})

    last = segs[-1]
    last_mat = mats.get(last["material_id"], {})
    expected_s = float(expected_s or 0)
    duration_s = content["duration"] / 1e6
    delta_s = round(duration_s - expected_s, 3) if expected_s else 0.0

    text_tracks = sum(1 for t in tracks if t["type"] == "text")
    text_materials = len(content["materials"].get("texts", []))
    want_text = len(spec.get("texts") or []) + len(row.get("texts") or [])

    res = {
        "idx": int(row["idx"]),
        "duration_s": round(duration_s, 3),
        "expected_s": expected_s,
        "delta_s": delta_s,
        "segments": len(segs),
        "handoff_s": round(last["target_timerange"]["start"] / 1e6, 3),
        "tail_dur_s": round(last["target_timerange"]["duration"] / 1e6, 3),
        "tail_end_s": round((last["target_timerange"]["start"]
                             + last["target_timerange"]["duration"]) / 1e6, 3),
        "tail_src_start_s": round(last["source_timerange"]["start"] / 1e6, 3),
        "tail_material": last_mat.get("material_name") or os.path.basename(last_mat.get("path", "")),
        "video_holes": holes,
        "video_overlaps": overlaps,
        "max_hole_us": max_hole_us,
        "audio_tracks": len(atracks),
        "text_tracks": text_tracks,
        "track_count": len(tracks),
        "canvas": [content["canvas_config"]["width"], content["canvas_config"]["height"]],
        "fps": content["fps"],
        "scale_bad": scale_bad,
        "transform_bad": transform_bad,
        "scale_values": sorted(scale_values),
    }
    res["checks"] = {
        "duration_ok": (abs(delta_s) <= 1.5) if expected_s else True,
        "video_clean": holes == 0 and overlaps == 0,
        "audio_tracks_zero": len(atracks) == 0,
        "text_ok": (text_materials == want_text)
        and ((text_tracks >= 1) if want_text else (text_tracks == 0)),
        "canvas_ok": res["canvas"] == [w, h],
        "fps_ok": abs(float(content["fps"]) - float(spec["fps"])) < 1e-6,
        "scale_ok": not scale_bad and not transform_bad,
    }
    res["ok"] = all(res["checks"].values())
    return res


def verify_draft(spec, draft_dir=None):
    """只读自查：结构布尔项 + 每条时间线指标。不写盘、不导出。"""
    draft_dir = draft_dir or os.path.join(spec["drafts_root"], spec["draft_name"])
    tl_root = os.path.join(draft_dir, "Timelines")
    root_content = os.path.join(draft_dir, "draft_content.json")
    report = {"draft": draft_dir, "exists": os.path.isdir(draft_dir)}
    if not report["exists"]:
        report.update({"ok": False, "error": "草稿不存在"})
        return report

    if not is_plaintext_json(root_content):
        report.update({
            "ok": False, "encrypted": True,
            "error": "draft_content.json 已加密（剪映 11.7 保存后）",
            "action": "不能注入；唯一正确动作是用 build 重建一个新草稿",
        })
        return report

    proj_path = os.path.join(tl_root, "project.json")
    layout_path = os.path.join(draft_dir, "timeline_layout.json")
    proj = read_json(proj_path) if os.path.exists(proj_path) else {}
    layout = read_json(layout_path) if os.path.exists(layout_path) else {}

    tl_ids = [t["id"] for t in proj.get("timelines", [])]
    dock_ids = (layout.get("dockItems") or [{}])[0].get("timelineIds", [])
    main_id = proj.get("main_timeline_id")
    active = layout.get("activeTimeline")
    dirs = (
        sorted(d for d in os.listdir(tl_root) if os.path.isdir(os.path.join(tl_root, d)))
        if os.path.isdir(tl_root) else []
    )

    rows_by_idx = {int(r["idx"]): r for r in spec["rows"]}
    timelines = []
    all_plain = True
    for i, tid in enumerate(tl_ids):
        cpath = os.path.join(tl_root, tid, "draft_content.json")
        if not is_plaintext_json(cpath):
            all_plain = False
            timelines.append({"idx": i + 1, "id": tid, "ok": False, "error": "content 非明文"})
            continue
        content = read_json(cpath)
        row = rows_by_idx.get(i + 1, spec["rows"][i] if i < len(spec["rows"]) else {"idx": i + 1})
        timelines.append(analyze_content(content, spec, row, row.get("expected_s")))

    # 用户长期规则硬断言：全部视频片段（含片尾）scale=1.0、transform=(0,0)。
    # 与 spec.fit 无关；任何一段不为 1.0 都让本次 verify 失败并在报告里列出违规段。
    scale_violations, transform_violations = [], []
    scale_values = set()
    for t in timelines:
        for v in t.get("scale_bad") or []:
            scale_violations.append({"timeline": t["idx"], **v})
        for v in t.get("transform_bad") or []:
            transform_violations.append({"timeline": t["idx"], **v})
        for sv in t.get("scale_values") or []:
            scale_values.add(sv)
    scale_rule_ok = not scale_violations and not transform_violations

    checks = {
        "timeline_count_ok": len(tl_ids) == len(spec["rows"]),
        "ids_uppercase": all(t == t.upper() for t in tl_ids),
        "ids_set_consistent": sorted(tl_ids) == sorted(dock_ids),
        "main_timeline_id_ok": main_id == (tl_ids[0] if tl_ids else None),
        "active_timeline_ok": active == (tl_ids[0] if tl_ids else None),
        "timeline_dirs_match_manifest": sorted(dirs) == sorted(tl_ids),
        "root_equals_main": os.path.exists(root_content) and sha256(root_content) == sha256(
            os.path.join(tl_root, main_id, "draft_content.json")) if main_id else False,
        "all_plaintext": all_plain,
    }
    report.update({
        "ok": all(checks.values()) and all(t.get("ok") for t in timelines) and scale_rule_ok,
        "encrypted": False,
        "checks": checks,
        "timelines": timelines,
        "scale_rule_ok": scale_rule_ok,
        "scale_values": sorted(scale_values),
        "scale_violations": scale_violations,
        "transform_violations": transform_violations,
        "total_minutes": round(sum(t["duration_s"] for t in timelines
                                   if t.get("duration_s")) / 60, 2),
        "max_delta_s": max((abs(t.get("delta_s") or 0) for t in timelines), default=0),
    })
    return report
