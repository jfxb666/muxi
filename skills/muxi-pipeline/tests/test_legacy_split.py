# -*- coding: utf-8 -*-
"""legacy_split 测试:多时间线草稿 → 剪映 8.9 经典单时间线草稿 ×N + root_meta_info 注册。

夹具按 multitimeline.md §2 结构合成(根 draft_content.json + Timelines/project.json
+ Timelines/<UUID>/draft_content.json),零外部依赖。
"""
import json
import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import legacy_split as ls  # noqa: E402


def make_multitimeline(root: Path, n_timelines=2, draft_name="测试草稿", schema="new"):
    """合成多时间线草稿目录,返回 (draft_dir, [各时间线 content bytes])。

    schema="new":timelines:[{id,...}](multitimeline_core 现行写入);
    schema="legacy":历史 "a": [id,...] 旧结构(兼容老草稿)。
    """
    draft_dir = root / draft_name
    tl_root = draft_dir / "Timelines"
    ids, contents = [], []
    for i in range(n_timelines):
        tid = str(uuid.uuid4()).upper()
        content = json.dumps({"id": tid, "duration": 1000000 * (i + 1), "materials": {},
                              "tracks": [], "name": "时间线%d" % (i + 1)},
                             ensure_ascii=False).encode("utf-8")
        tdir = tl_root / tid
        tdir.mkdir(parents=True, exist_ok=True)
        (tdir / "draft_content.json").write_bytes(content)
        ids.append(tid)
        contents.append(content)
    if schema == "new":
        project = {"config": {}, "id": ids[0], "main_timeline_id": ids[0],
                   "timelines": [{"create_time": 0, "id": tid, "is_marked_delete": False,
                                  "name": "时间线%d" % (i + 1), "update_time": 0}
                                 for i, tid in enumerate(ids)],
                   "update_time": 0, "version": 0}
    else:
        project = {"a": ids, "b": ids, "name": draft_name}
    (tl_root / "project.json").write_text(
        json.dumps(project, ensure_ascii=False), encoding="utf-8")
    (tl_root / "timeline_layout.json").write_text(
        json.dumps({"a": ids, "b": ids}, ensure_ascii=False), encoding="utf-8")
    (draft_dir / "draft_content.json").write_bytes(contents[0])
    return draft_dir, contents


class TestLegacySplit(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.draft_dir, self.contents = make_multitimeline(self.root / "src")
        self.drafts_root = self.root / "com.lveditor.draft"
        self.drafts_root.mkdir(parents=True)

    def test_split_supports_legacy_a_schema(self):
        draft_dir, contents = make_multitimeline(self.root / "src-legacy", schema="legacy")
        res = ls.split_legacy(draft_dir, self.drafts_root, "幕析测试-legacy")
        self.assertTrue(res["ok"], res)
        self.assertEqual(len(res["created"]), 2)

    def test_split_creates_one_folder_per_timeline(self):
        res = ls.split_legacy(self.draft_dir, self.drafts_root, "幕析测试-小区求生")
        self.assertTrue(res["ok"], res)
        self.assertEqual(len(res["created"]), 2)
        for i, item in enumerate(res["created"], 1):
            d = Path(item["path"])
            self.assertTrue(d.is_dir())
            self.assertTrue(d.name.startswith("幕析测试-小区求生-"))
            content = (d / "draft_content.json").read_bytes()
            self.assertIn(content, self.contents, "内容字节必须与某条时间线一致")
            meta = json.loads((d / "draft_meta_info.json").read_text(encoding="utf-8"))
            self.assertEqual(meta["draft_name"], d.name)
            # Windows 8.3 短名（ADMINI~1）与长名指向同一目录，按真实路径比较
            self.assertEqual(
                os.path.normcase(os.path.realpath(meta["draft_fold_path"])),
                os.path.normcase(os.path.realpath(str(d.resolve()))),
            )
            self.assertTrue(meta["draft_id"])

    def test_register_appends_to_root_meta(self):
        res = ls.split_legacy(self.draft_dir, self.drafts_root, "幕析测试-小区求生",
                              register=True)
        self.assertTrue(res["ok"])
        meta_path = self.drafts_root / "root_meta_info.json"
        self.assertTrue(meta_path.exists(), "root_meta_info.json 不存在时应新建")
        d = json.loads(meta_path.read_text(encoding="utf-8"))
        self.assertEqual(len(d["all_draft_store"]), 2)
        e0 = d["all_draft_store"][0]
        self.assertEqual(e0["draft_name"], res["created"][0]["name"])
        self.assertTrue(os.path.isdir(e0["draft_fold_path"]))
        self.assertTrue(os.path.isfile(e0["draft_json_file"]))
        # 首次注册:文件不存在 → 无备份(备份语义在幂等用例验证)

    def test_register_idempotent_by_fold_path(self):
        ls.split_legacy(self.draft_dir, self.drafts_root, "幕析测试-小区求生", register=True)
        res = ls.split_legacy(self.draft_dir, self.drafts_root, "幕析测试-小区求生", register=True)
        self.assertTrue(res["ok"])
        d = json.loads((self.drafts_root / "root_meta_info.json").read_text(encoding="utf-8"))
        self.assertEqual(len(d["all_draft_store"]), 2, "同 fold_path 不得重复注册")
        backups = list(self.drafts_root.glob("root_meta_info.json.bak-*"))
        self.assertEqual(len(backups), 1, "第二次注册前必须先备份旧索引")

    def test_split_replaces_existing_target(self):
        res1 = ls.split_legacy(self.draft_dir, self.drafts_root, "幕析测试-小区求生")
        # 目标已存在时重跑:整目录重建,不抛异常
        res2 = ls.split_legacy(self.draft_dir, self.drafts_root, "幕析测试-小区求生")
        self.assertTrue(res1["ok"] and res2["ok"])
        self.assertEqual(len(res2["created"]), 2)

    def test_missing_timelines_fails_clean(self):
        bad = self.root / "bad" / "Timelines"
        bad.mkdir(parents=True)
        draft_dir = self.root / "bad"
        (draft_dir / "draft_content.json").write_bytes(b"{}")
        res = ls.split_legacy(draft_dir, self.drafts_root, "x")
        self.assertFalse(res["ok"])
        self.assertIn("Timelines", res.get("error", ""))


if __name__ == "__main__":
    unittest.main()
