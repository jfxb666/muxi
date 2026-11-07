# -*- coding: utf-8 -*-
"""模板透明 PNG 注入剪映多时间线草稿(T19)。

规格来源(逐字照做,不发明字段):
- skills/jianying-editor/references/multitimeline.md §9.2 注入字段 / §9.4 幂等 / §9.5 注入后断言
- §2 多时间线结构:根 draft_content.json 与主时间线字节一致;Timelines/project.json 列时间线
- §3 明文/密文硬约束:剪映 11.7 打开保存后 content 变 AES 密文,只能注入明文

CLI:
  python inject_overlay.py --draft <草稿目录> --png <overlay.png> [--canvas WxH] [--json-out <report路径>]

行为:
1. 密文检测:任一 draft_content.json(根 + 每条时间线)非明文/JSON 解析失败 → 退出码 2,
   报告「密文草稿,无法注入(剪映已打开保存过);只能注入明文」,零写入。
2. 正片时长 = 主视频轨(type=="video"、name 非 Overlay)最后一个片段(片尾段)的
   target_timerange.start(微秒);片尾段不叠。
3. 幂等(§9.4):先移除已存在 name=="Overlay" 轨及其独占 photo/speed 素材,再注入。
4. 注入(§9.2):materials.videos 增 type:"photo"(path/宽高=PNG 实际尺寸[PIL 读]/
   duration=正片时长),materials.speeds 增 type:"speed"/speed:1.0;新增独立视频轨
   name:"Overlay";片段 render_index=1、track_render_index=1、target/source_timerange
   = 0 → 正片时长、clip.scale=(1.0,1.0)、transform=(0,0)、alpha=1.0、speed=1.0、
   extra_material_refs 指向 speed。字段层级照 core 真实输出:clip.scale/transform 是
   {"x":..,"y":..} 嵌套 dict(不是数组),其余未指明字段照主轨片段同名字段抄。
5. 注入后逐条断言(§9.5,全部硬断言);任何断言失败 → 恢复注入前内存快照(零写入)并退出码 1。
6. 根 draft_content.json = 注入后主时间线字节(§2 字节一致)。

幂等 id:Overlay 的 track/segment/photo/speed id 用 uuid5 确定性派生
(时间线 id + PNG 路径 + 正片时长),同一 PNG 连跑两次产物字节完全一致
(§9.4「轨数、片段数、时间码与主轨基线不变」的强化:整文件字节相同)。

退出码:0 成功;1 注入断言失败(已恢复);2 密文/输入错误(草稿结构不完整、PNG 缺失等)。
--canvas 仅用于告警(PNG 尺寸与画布不一致 → warnings;归一化是 template_extract 职责,§9.3)。
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import re
import sys
import uuid

from PIL import Image

ENC_MSG = "密文草稿,无法注入(剪映已打开保存过);只能注入明文"
OVERLAY_NAME = "Overlay"
TRACK_TYPE_VIDEO = "video"

# Overlay id 派生命名空间(固定,保证跨进程幂等)
UUID_NS = uuid.uuid5(uuid.NAMESPACE_DNS, "muxi.inject-overlay.v1")


def det_id(kind, tl_id, png_key, dur_us):
    """确定性 uuid:同一 (时间线, PNG, 正片时长) 组合永远得到同一 id(幂等)。"""
    return uuid.uuid5(UUID_NS, "|".join([kind, tl_id, png_key, str(dur_us)])).hex


def norm_path(p):
    return os.path.normcase(os.path.abspath(p))


# ---------------------------------------------------------------- 输入


def parse_canvas(s):
    m = re.match(r"^(\d+)[xX*](\d+)$", s.strip())
    if not m:
        raise ValueError("canvas 格式应为 WxH,如 1080x1920: %r" % s)
    return int(m.group(1)), int(m.group(2))


def png_size(path):
    with Image.open(path) as im:
        return int(im.size[0]), int(im.size[1])


def is_plaintext_bytes(b):
    """§3 判据:文件首字符是 `{`(不依赖扩展名)。"""
    return b.lstrip()[:1] == b"{"


def parse_content(b):
    return json.loads(b.decode("utf-8"))


# ---------------------------------------------------------------- 结构定位


def is_video_track(t, overlay=None):
    if t.get("type") != TRACK_TYPE_VIDEO:
        return False
    if overlay is None:
        return True
    return (t.get("name") == OVERLAY_NAME) == overlay


def find_main_track(tracks):
    return next((t for t in tracks if is_video_track(t, overlay=False)), None)


def main_duration_us(content, main_track):
    """正片时长 = 主轨最后一个片段(片尾段)的 target_timerange.start(µs);片尾段不叠。"""
    segs = main_track.get("segments") or []
    if not segs:
        raise _PrecondFail("main_track_last_segment",
                           "主视频轨 0 片段,无法取片尾段起点(正片时长)")
    last = max(segs, key=lambda s: s.get("target_timerange", {}).get("start", 0))
    return int(last["target_timerange"]["start"])


class _PrecondFail(Exception):
    """注入前置断言失败(按 §9.5 断言路径处理:退出 1,零写入)。"""

    def __init__(self, assertion, detail):
        super().__init__(detail)
        self.assertion = assertion
        self.detail = detail


# ---------------------------------------------------------------- 幂等移除(§9.4)


def remove_existing_overlay(content, png_key):
    """移除已存在 Overlay 轨及其独占 photo/speed 素材。返回移除的轨数。"""
    overlay_tracks = [t for t in content["tracks"] if is_video_track(t, overlay=True)]
    if not overlay_tracks:
        return 0

    overlay_mat_ids, overlay_extra_refs = set(), set()
    for t in overlay_tracks:
        for s in t.get("segments", []):
            overlay_mat_ids.add(s.get("material_id"))
            overlay_extra_refs.update(s.get("extra_material_refs") or [])

    content["tracks"] = [t for t in content["tracks"]
                         if not is_video_track(t, overlay=True)]

    # 剩余片段的引用集合:被非 Overlay 片段引用的素材必须保留
    remaining_mat_ids = {s.get("material_id") for t in content["tracks"]
                         for s in t.get("segments", [])}
    remaining_extra_refs = {r for t in content["tracks"] for s in t.get("segments", [])
                            for r in (s.get("extra_material_refs") or [])}

    # photo:指向本 PNG 的旧条目 + 已删 Overlay 片段独占的 photo(换 PNG 重注入场景)
    mats = content.get("materials") or {}
    mats["videos"] = [
        v for v in mats.get("videos", [])
        if not ((v.get("type") == "photo" and norm_path(v.get("path", "")) == png_key
                 and v.get("id") not in remaining_mat_ids)
                or (v.get("id") in overlay_mat_ids
                    and v.get("id") not in remaining_mat_ids))
    ]
    # speed:只被已删 Overlay 片段引用的条目
    mats["speeds"] = [
        sp for sp in mats.get("speeds", [])
        if not (sp.get("id") in overlay_extra_refs
                and sp.get("id") not in remaining_extra_refs
                and sp.get("type") == "speed")
    ]
    return len(overlay_tracks)


# ---------------------------------------------------------------- 注入(§9.2)


def build_photo_material(png_abs, w, h, dur_us, mat_id):
    """materials.videos 的 type:"photo" 条目;字段集合照 VideoMaterial.export_json 真实输出。"""
    return {
        "audio_fade": None,
        "category_id": "",
        "category_name": "local",
        "check_flag": 63487,
        "crop": {"upper_left_x": 0.0, "upper_left_y": 0.0,
                 "upper_right_x": 0.0, "upper_right_y": 0.0,
                 "lower_left_x": 0.0, "lower_left_y": 0.0,
                 "lower_right_x": 0.0, "lower_right_y": 0.0},
        "crop_ratio": "free",
        "crop_scale": 1.0,
        "duration": int(dur_us),
        "height": int(h),
        "id": mat_id,
        "local_material_id": "",
        "material_id": mat_id,
        "material_name": os.path.basename(png_abs),
        "media_path": "",
        "path": png_abs,
        "type": "photo",
        "width": int(w),
    }


def build_speed_material(speed_id):
    """materials.speeds 条目;字段集合照 Speed.export_json 真实输出。"""
    return {"curve_speed": None, "id": speed_id, "mode": 0, "speed": 1.0, "type": "speed"}


def build_overlay_segment(main_first_seg, photo_id, speed_id, dur_us, seg_id):
    """Overlay 片段:以主轨首个片段为模板(未指明字段照抄主轨同名字段),
    再按 §9.2 覆盖注入字段。"""
    seg = copy.deepcopy(main_first_seg)
    seg["id"] = seg_id
    seg["material_id"] = photo_id
    tr = {"start": 0, "duration": int(dur_us)}
    seg["target_timerange"] = dict(tr)
    seg["source_timerange"] = dict(tr)
    seg["render_index"] = 1        # 层级写在片段上:叠加片段 1(§9.2,track 无 render_index)
    seg["track_render_index"] = 1
    seg["speed"] = 1.0
    seg["common_keyframes"] = []   # 静态 PNG,无动画
    clip = copy.deepcopy(seg.get("clip") or {})
    clip["scale"] = {"x": 1.0, "y": 1.0}
    clip["transform"] = {"x": 0.0, "y": 0.0}
    clip["alpha"] = 1.0
    seg["clip"] = clip
    seg["extra_material_refs"] = [speed_id]
    return seg


def inject_timeline(content, png_key, png_abs, png_w, png_h):
    """对单条时间线 content 做幂等移除 + §9.2 注入,返回 (新 content, 正片时长µs)。

    输入 content 不被修改(深拷贝后改)。
    """
    main_track = find_main_track(content["tracks"])
    if main_track is None:
        raise _PrecondFail("main_video_track_exists", "找不到主视频轨(type=video 且非 Overlay)")
    dur_us = main_duration_us(content, main_track)

    nc = copy.deepcopy(content)
    removed = remove_existing_overlay(nc, png_key)

    tl_id = nc.get("id", "")
    key = (tl_id, png_key, dur_us)
    photo_id = det_id("photo", *key)
    speed_id = det_id("speed", *key)
    seg_id = det_id("segment", *key)
    track_id = det_id("track", *key)

    nc.setdefault("materials", {})
    nc["materials"].setdefault("videos", [])
    nc["materials"].setdefault("speeds", [])
    nc["materials"]["videos"].append(build_photo_material(png_abs, png_w, png_h, dur_us, photo_id))
    nc["materials"]["speeds"].append(build_speed_material(speed_id))

    main_segs = main_track.get("segments") or [{}]
    seg = build_overlay_segment(main_segs[0], photo_id, speed_id, dur_us, seg_id)
    overlay_track = {
        "attribute": main_track.get("attribute", 0),
        "flag": main_track.get("flag", 0),
        "id": track_id,
        "is_default_name": False,
        "name": OVERLAY_NAME,
        "segments": [seg],
        "type": TRACK_TYPE_VIDEO,
    }
    nc["tracks"].append(overlay_track)  # 追加在列表末尾 = 前景(builder 同约定)
    return nc, dur_us, removed


# ---------------------------------------------------------------- 注入后逐条断言(§9.5)


def _main_sig(main_track):
    """主轨基线签名:material_id/target_timerange/source_timerange/scale/transform。"""
    return [(s.get("material_id"), s.get("target_timerange"), s.get("source_timerange"),
             (s.get("clip") or {}).get("scale"), (s.get("clip") or {}).get("transform"))
            for s in main_track.get("segments", [])]


def assert_after(new_content, old_content, dur_us):
    """§9.5 逐条硬断言。返回失败列表 [{"assertion","detail","timeline"}]。"""
    fails = []

    def check(name, cond, detail=""):
        if not cond:
            fails.append({"assertion": name, "detail": detail})

    tracks = new_content["tracks"]
    check("track_count==2", len(tracks) == 2, "got %d" % len(tracks))

    overlays = [t for t in tracks if is_video_track(t, overlay=True)]
    check("overlay_track_exactly_1", len(overlays) == 1, "got %d" % len(overlays))
    if len(overlays) == 1:
        segs = overlays[0].get("segments", [])
        check("overlay_segment_exactly_1", len(segs) == 1, "got %d" % len(segs))
        if len(segs) == 1:
            s = segs[0]
            tr = s.get("target_timerange") or {}
            check("overlay_start==0", tr.get("start") == 0, "got %r" % tr.get("start"))
            end = (tr.get("start") or 0) + (tr.get("duration") or 0)
            check("overlay_end==ending_start", end == dur_us,
                  "got %d want %d" % (end, dur_us))

    check("duration_unchanged",
          new_content.get("duration") == old_content.get("duration"),
          "got %r want %r" % (new_content.get("duration"), old_content.get("duration")))

    old_main = find_main_track(old_content["tracks"])
    new_main = find_main_track(tracks)
    if old_main is not None and new_main is not None:
        check("main_segments_unchanged",
              _main_sig(old_main) == _main_sig(new_main),
              "主轨片段 material_id/target_timerange/source_timerange/scale/transform 有变化")
    else:
        check("main_segments_unchanged", False, "主轨缺失")

    check("materials_audios_empty",
          (new_content.get("materials") or {}).get("audios", []) == [],
          "got %r" % ((new_content.get("materials") or {}).get("audios", [])))
    check("audio_tracks==0", sum(1 for t in tracks if t.get("type") == "audio") == 0)
    check("text_tracks==0", sum(1 for t in tracks if t.get("type") == "text") == 0)
    return fails


# ---------------------------------------------------------------- 主流程


def _dump_bytes(content):
    """与 core write_json 同口径:compact、ensure_ascii=False。根与主时间线共用同一字节串。"""
    return json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _write_bytes(path, data):
    with open(path, "wb") as f:
        f.write(data)


def run(draft_dir, png_path, canvas=None):
    """执行注入。返回 (report, exit_code)。只在全部断言通过后写盘。"""
    warnings = []
    draft_dir = os.path.abspath(draft_dir)
    tl_root = os.path.join(draft_dir, "Timelines")
    proj_path = os.path.join(tl_root, "project.json")
    root_path = os.path.join(draft_dir, "draft_content.json")

    # ---- 输入检查(退出码 2)
    if not os.path.isdir(draft_dir) or not os.path.isfile(proj_path):
        return {"ok": False, "error": "草稿目录结构不完整: 未找到 Timelines/project.json (%s)"
                % draft_dir, "warnings": []}, 2
    if not os.path.isfile(root_path):
        return {"ok": False, "error": "草稿目录结构不完整: 未找到根 draft_content.json (%s)"
                % draft_dir, "warnings": []}, 2
    if not os.path.isfile(png_path):
        return {"ok": False, "error": "PNG 不存在: %s" % png_path, "warnings": []}, 2
    try:
        png_w, png_h = png_size(png_path)
    except Exception as e:
        return {"ok": False, "error": "PNG 无法读取: %s (%s)" % (png_path, e), "warnings": []}, 2
    if canvas is not None and (png_w, png_h) != tuple(canvas):
        warnings.append("PNG 尺寸 %dx%d 与画布 %dx%d 不一致;归一化(等比缩放+透明留边,§9.3)"
                        "应由 template_extract 完成,注入不缩放" % (png_w, png_h, canvas[0], canvas[1]))

    # ---- 读 project.json(时间线清单)
    try:
        proj = parse_content(_read(proj_path))
    except Exception:
        return {"ok": False, "encrypted": True, "error": ENC_MSG + "(Timelines/project.json)",
                "warnings": []}, 2
    entries = proj.get("timelines") or []
    main_id = proj.get("main_timeline_id")
    if not entries or not main_id:
        return {"ok": False, "error": "Timelines/project.json 缺少 timelines/main_timeline_id",
                "warnings": []}, 2
    name_by_id = {t["id"]: t.get("name", t["id"]) for t in entries}

    # ---- 读全部 content 字节(根 + 每条时间线),内存快照即备份
    files = {}      # path -> (原 bytes, 解析后 dict 或 None)
    order = [main_id] + [t["id"] for t in entries if t["id"] != main_id]
    all_ids = set(order)
    for tid in order:
        p = os.path.join(tl_root, tid, "draft_content.json")
        if not os.path.isfile(p):
            return {"ok": False, "error": "时间线 content 缺失: %s" % p, "warnings": []}, 2
        files[p] = None
    files[root_path] = None

    try:
        for p in files:
            b = _read(p)
            if not is_plaintext_bytes(b):
                raise _Encrypted(p)
            files[p] = (b, parse_content(b))
    except _Encrypted as e:
        who = "主时间线" if e.path == root_path else name_by_id.get(
            os.path.basename(os.path.dirname(e.path)), e.path)
        return {"ok": False, "encrypted": True, "error": ENC_MSG + "(%s)" % who,
                "timelines": [name_by_id[t["id"]] for t in entries], "warnings": []}, 2
    except Exception:
        # JSON 解析失败按密文口径处理(§3:剪映保存后即密文)
        return {"ok": False, "encrypted": True, "error": ENC_MSG + "(JSON 解析失败)",
                "timelines": [name_by_id[t["id"]] for t in entries], "warnings": []}, 2

    png_key = norm_path(png_path)
    png_abs = os.path.abspath(png_path)

    # ---- 注入主时间线 → 其余时间线(内存中完成,含全部断言)
    new_bytes, new_durs, failed = {}, {}, []
    for tid in order:
        p = os.path.join(tl_root, tid, "draft_content.json")
        _, content = files[p]
        try:
            nc, dur_us, removed = inject_timeline(content, png_key, png_abs, png_w, png_h)
        except _PrecondFail as e:
            failed.append({"assertion": e.assertion, "detail": e.detail,
                           "timeline": name_by_id.get(tid, tid)})
            continue
        if removed:
            warnings.append("时间线%s: 已移除既有 Overlay 轨 %d 条后重注入(幂等,§9.4)"
                            % (name_by_id.get(tid, tid), removed))
        af = assert_after(nc, content, dur_us)
        for f in af:
            f["timeline"] = name_by_id.get(tid, tid)
        failed.extend(af)
        new_bytes[p] = _dump_bytes(nc)
        new_durs[tid] = dur_us

    if failed:
        names = "; ".join("%s[%s]" % (f["assertion"], f["timeline"]) for f in failed)
        return {"ok": False, "error": "断言失败: " + names,
                "failedAssertions": failed, "restored": True,
                "timelines": [name_by_id[t["id"]] for t in entries],
                "warnings": warnings}, 1

    # ---- 写盘:主时间线 → 根(字节一致,§2);其余时间线各自文件
    main_path = os.path.join(tl_root, main_id, "draft_content.json")
    originals = {p: v[0] for p, v in files.items()}
    try:
        _write_bytes(root_path, new_bytes[main_path])
        for p, b in new_bytes.items():
            _write_bytes(p, b)
    except OSError as e:
        for p, b in originals.items():  # 写一半失败也恢复
            _write_bytes(p, b)
        return {"ok": False, "error": "写盘失败,已恢复注入前状态: %s" % e,
                "restored": True, "timelines": [name_by_id[t["id"]] for t in entries],
                "warnings": warnings}, 1

    # ---- 磁盘复核:根 == 主时间线字节
    if _read(root_path) != _read(main_path):
        for p, b in originals.items():
            _write_bytes(p, b)
        return {"ok": False, "error": "断言失败: root==main_bytes",
                "failedAssertions": [{"assertion": "root==main_bytes", "detail": "根 draft_content.json 与主时间线字节不一致", "timeline": name_by_id[main_id]}],
                "restored": True, "timelines": [name_by_id[t["id"]] for t in entries],
                "warnings": warnings}, 1

    report = {
        "ok": True,
        "timelines": [{"name": name_by_id[t["id"]], "overlayDurUs": new_durs[t["id"]],
                       "tracks": 2} for t in entries],
        "assertions": "all-pass",
        "warnings": warnings,
    }
    return report, 0


def _read(path):
    with open(path, "rb") as f:
        return f.read()


class _Encrypted(Exception):
    def __init__(self, path):
        super().__init__(path)
        self.path = path


# ---------------------------------------------------------------- CLI


def main(argv=None):
    ap = argparse.ArgumentParser(
        prog="inject_overlay.py",
        description="模板透明 PNG 注入剪映多时间线草稿每条时间线(§9.2/§9.4/§9.5)")
    ap.add_argument("--draft", required=True, help="草稿目录(含根 draft_content.json + Timelines/)")
    ap.add_argument("--png", required=True, help="模板透明 PNG(§9.3 归一化产物)")
    ap.add_argument("--canvas", default=None, help="画布 WxH(仅用于不一致告警,注入不缩放)")
    ap.add_argument("--json-out", dest="json_out", default=None, help="报告 JSON 输出路径")
    args = ap.parse_args(argv)

    canvas = None
    if args.canvas:
        try:
            canvas = parse_canvas(args.canvas)
        except ValueError as e:
            report = {"ok": False, "error": str(e), "warnings": []}
            if args.json_out:
                _write_json_out(args.json_out, report)
            print("FAIL 输入错误: %s" % e)
            return 2

    report, code = run(args.draft, args.png, canvas)
    if args.json_out:
        _write_json_out(args.json_out, report)
    if report.get("ok"):
        durs = [t["overlayDurUs"] for t in report["timelines"]]
        print("OK 注入 %d 条时间线 Overlay=%sus 断言 all-pass%s"
              % (len(durs), durs[0] if durs else 0,
                 (" 警告%d条" % len(report["warnings"])) if report["warnings"] else ""))
    elif report.get("encrypted"):
        print("FAIL " + report["error"])
    elif report.get("failedAssertions"):
        print("FAIL 断言失败已恢复: " + report["error"])
    else:
        print("FAIL " + report.get("error", "未知错误"))
    return code


def _write_json_out(path, report):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
