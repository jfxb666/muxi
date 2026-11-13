# -*- coding: utf-8 -*-
"""legacy_split:多时间线草稿(11.x 结构)→ 剪映 8.9 经典单时间线草稿 ×N。

背景:多时间线草稿(Timelines/<uuid>/draft_content.json)是 11.x 特性;
本机 8.9 的草稿是经典单时间线布局(draft_content.json + draft_meta_info.json
直接放草稿文件夹),且打开保存后整体加密。适配 = 把每条时间线拆成独立草稿
文件夹并注册进 root_meta_info.json 的 all_draft_store(明文写入,剪映打开后
由它自行加密)。meta 用 pyJianYingDraft 的 DRAFT_META_TEMPLATE 明文模板。

CLI:
    python legacy_split.py --draft <多时间线草稿目录> --drafts-root <剪映草稿根> \
        --prefix <拆分草稿名前缀> [--register] [--report <report.json>]
"""
import argparse
import json
import os
import shutil
import sys
import time
import uuid
from pathlib import Path

_VENDOR = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       os.pardir, "jianying-editor", "scripts", "vendor", "pyJianYingDraft")
_META_FIELDS_DEFAULTS = {
    "draft_cloud_last_action_download": False,
    "draft_cloud_purchase_info": "",
    "draft_cloud_template_id": "",
    "draft_cloud_tutorial_info": "",
    "draft_cloud_videocut_purchase_info": "",
    "draft_cover": "",
    "draft_is_ai_shorts": False,
    "draft_is_invisible": False,
    "draft_new_version": "",
    "draft_timeline_materials_size": 0,
    "draft_type": 0,
    "tm_draft_cloud_completed": 0,
    "tm_draft_cloud_modified": 0,
    "tm_draft_removed": 0,
    "tm_duration": 0,
}


def _read_json(path):
    with open(path, encoding="utf-8") as fp:
        return json.load(fp)


def read_timelines(draft_dir):
    """多时间线草稿 → [(timeline_id, content_bytes)],按 project.json 的 id 顺序。

    兼容两种 schema:新版 "timelines": [{id, ...}](multitimeline_core 写入)
    与历史 "a": [id, ...] 旧结构(已存在的老草稿仍可拆)。
    """
    tl_root = os.path.join(draft_dir, "Timelines")
    project = os.path.join(tl_root, "project.json")
    if not os.path.isfile(project):
        return None
    data = _read_json(project)
    tls = data.get("timelines")
    if isinstance(tls, list) and tls:
        ids = [t["id"] for t in tls if isinstance(t, dict) and t.get("id")]
    else:
        ids = data.get("a") or []
    out = []
    for tid in ids:
        p = os.path.join(tl_root, str(tid), "draft_content.json")
        if not os.path.isfile(p):
            continue
        out.append((str(tid), Path(p).read_bytes()))
    return out


def split_legacy(draft_dir, drafts_root, prefix, register=False, report_path=None):
    """把多时间线草稿拆成 N 个 8.9 经典单草稿;register=True 时注册进草稿索引。

    幂等:同名目标整目录重建;root_meta_info 按 draft_fold_path 去重更新。
    """
    draft_dir = os.path.abspath(draft_dir)
    drafts_root = os.path.abspath(drafts_root)
    warnings = []
    if not os.path.isdir(os.path.join(draft_dir, "Timelines")):
        res = {"ok": False, "error": "未找到 Timelines/ 子目录: %s(非多时间线草稿或已损坏)" % draft_dir,
               "created": [], "registered": 0, "warnings": warnings}
        _write_report(report_path, res)
        return res

    timelines = read_timelines(draft_dir)
    if not timelines:
        res = {"ok": False, "error": "Timelines/project.json 为空或时间线内容缺失",
               "created": [], "registered": 0, "warnings": warnings}
        _write_report(report_path, res)
        return res

    os.makedirs(drafts_root, exist_ok=True)
    meta_template_path = _meta_template_path()
    created = []
    for i, (tid, content) in enumerate(timelines, 1):
        name = "%s-%02d" % (prefix, i)
        target = os.path.join(drafts_root, name)
        if os.path.isdir(target):
            shutil.rmtree(target)
        os.makedirs(target)
        (Path(target) / "draft_content.json").write_bytes(content)
        meta = _read_json(meta_template_path) if os.path.isfile(meta_template_path) else {}
        meta.update({
            "draft_id": str(uuid.uuid4()).upper(),
            "draft_name": name,
            "draft_fold_path": target,
            "draft_json_file": os.path.join(target, "draft_content.json"),
            "draft_root_path": drafts_root + os.sep,
            "tm_draft_create": int(time.time() * 1000),
            "tm_draft_modified": int(time.time() * 1000),
        })
        for k, v in _META_FIELDS_DEFAULTS.items():
            meta.setdefault(k, v)
        with open(os.path.join(target, "draft_meta_info.json"), "w", encoding="utf-8") as fp:
            json.dump(meta, fp, ensure_ascii=False, indent=1)
        created.append({"name": name, "path": target,
                        "timeline_id": tid, "duration_us": _duration_of(content)})

    registered = 0
    if register:
        registered = _register(drafts_root, created, warnings)

    res = {"ok": True, "created": created, "registered": registered,
           "warnings": warnings, "draftsRoot": drafts_root}
    _write_report(report_path, res)
    return res


def _duration_of(content_bytes):
    try:
        return int(_read_json_bytes(content_bytes).get("duration") or 0)
    except Exception:
        return 0


def _read_json_bytes(content_bytes):
    return json.loads(content_bytes.decode("utf-8"))


def _meta_template_path():
    vendor_assets = os.path.normpath(os.path.join(_VENDOR, "assets"))
    p = os.path.join(vendor_assets, "draft_meta_info.json")
    return p if os.path.isfile(p) else ""


def _register(drafts_root, created, warnings):
    """把 created 注册进 root_meta_info.json 的 all_draft_store(按 fold_path 去重更新)。"""
    meta_path = os.path.join(drafts_root, "root_meta_info.json")
    backup = None
    if os.path.isfile(meta_path):
        backup = meta_path + ".bak-%s" % time.strftime("%Y%m%d-%H%M%S")
        shutil.copy2(meta_path, backup)
        store = _read_json(meta_path).get("all_draft_store") or []
    else:
        store = []
    now = int(time.time() * 1000)
    by_path = {e.get("draft_fold_path"): e for e in store if e.get("draft_fold_path")}
    for item in created:
        path = os.path.abspath(item["path"])
        entry = by_path.get(path) or {
            "draft_cloud_last_action_download": False,
            "draft_cloud_purchase_info": "",
            "draft_cloud_template_id": "",
            "draft_cloud_tutorial_info": "",
            "draft_cloud_videocut_purchase_info": "",
            "draft_cover": "",
            "draft_is_ai_shorts": False,
            "draft_is_invisible": False,
            "draft_new_version": "",
            "draft_timeline_materials_size": 0,
            "draft_type": 0,
            "tm_draft_cloud_completed": 0,
            "tm_draft_cloud_modified": 0,
            "tm_draft_removed": 0,
        }
        entry.update({
            "draft_id": entry.get("draft_id") or str(uuid.uuid4()).upper(),
            "draft_name": item["name"],
            "draft_fold_path": path,
            "draft_json_file": os.path.join(path, "draft_content.json"),
            "draft_root_path": drafts_root + os.sep,
            "tm_draft_create": entry.get("tm_draft_create") or now,
            "tm_draft_modified": now,
        })
        by_path[path] = entry
    store = list(by_path.values())
    with open(meta_path, "w", encoding="utf-8") as fp:
        json.dump({"all_draft_store": store}, fp, ensure_ascii=False, indent=1)
    if backup:
        warnings.append("root_meta_info.json 已备份: %s" % backup)
    return len(created)


def _write_report(report_path, res):
    if not report_path:
        return
    os.makedirs(os.path.dirname(os.path.abspath(report_path)), exist_ok=True)
    with open(report_path, "w", encoding="utf-8") as fp:
        json.dump(res, fp, ensure_ascii=False, indent=1)


def main():
    ap = argparse.ArgumentParser(description="多时间线草稿 → 8.9 经典单时间线草稿 ×N")
    ap.add_argument("--draft", required=True, help="多时间线草稿目录")
    ap.add_argument("--drafts-root", required=True, help="剪映草稿根(com.lveditor.draft)")
    ap.add_argument("--prefix", required=True, help="拆分草稿名前缀")
    ap.add_argument("--register", action="store_true", help="注册进 root_meta_info.json(先备份)")
    ap.add_argument("--report", default=None, help="report.json 输出路径")
    args = ap.parse_args()
    res = split_legacy(args.draft, args.drafts_root, args.prefix,
                       register=args.register, report_path=args.report)
    print(json.dumps({"ok": res["ok"], "created": len(res.get("created") or []),
                      "registered": res.get("registered", 0),
                      "error": res.get("error")}, ensure_ascii=False), flush=True)
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
