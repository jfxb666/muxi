# -*- coding: utf-8 -*-
"""增量分析：按批缓存的回归测试（纯标准库，模型调用全部 mock）。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import llm_hooks  # noqa: E402

FAKE_RESPONSE = {
    "points": [{"sub_index": 0, "type": "highlight", "score": 0.9,
                "description": "冲突反转"}]
}


def write_subs(work, episodes=2, lines=3, last_text=None):
    rows = ["n\ta\tb\ta_abs\tb_abs\ttext\n"]
    idx = 0
    for ep in range(1, episodes + 1):
        for j in range(lines):
            text = "第%d集第%d句台词内容" % (ep, j)
            if last_text and ep == episodes and j == lines - 1:
                text = last_text
            rows.append("%d\t%d\t%d\t%.1f\t%.1f\t%s\n"
                        % (ep, idx, idx + 1, idx * 2.0, idx * 2.0 + 1, text))
            idx += 1
    (work / "subs_abs.tsv").write_text("".join(rows), encoding="utf-8")


class IncrementalCacheTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name)
        write_subs(self.work)
        (self.work / "project.json").write_text(json.dumps({
            "llmEnabled": True, "llmBatchEpisodes": 1,
        }), encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def status(self):
        return json.loads((self.work / "ai_status.json").read_text(encoding="utf-8"))

    def test_second_run_all_cached_zero_calls(self):
        with mock.patch.object(llm_hooks, "call_api", return_value=FAKE_RESPONSE) as api:
            self.assertEqual(llm_hooks.main(["--work", str(self.work)]), 0)
            first = api.call_count
            self.assertGreater(first, 0)
            s1 = self.status()
            self.assertGreater(s1["batches_total"], 1)
            self.assertEqual(s1["batches_cached"], 0)
            self.assertEqual(s1["batches_called"], first)

            api.reset_mock()
            self.assertEqual(llm_hooks.main(["--work", str(self.work)]), 0)
            self.assertEqual(api.call_count, 0)
            s2 = self.status()
            self.assertEqual(s2["batches_cached"], s2["batches_total"])
            self.assertEqual(s2["batches_called"], 0)
            self.assertTrue(s2["cache_hit"])

    def test_change_one_batch_only_calls_one(self):
        with mock.patch.object(llm_hooks, "call_api", return_value=FAKE_RESPONSE) as api:
            self.assertEqual(llm_hooks.main(["--work", str(self.work)]), 0)
            total = self.status()["batches_total"]
            self.assertGreater(total, 1)

            write_subs(self.work, last_text="这一句被改过了所以这一批必须重跑")
            api.reset_mock()
            self.assertEqual(llm_hooks.main(["--work", str(self.work)]), 0)
            self.assertEqual(api.call_count, 1)
            s = self.status()
            self.assertEqual(s["batches_cached"], total - 1)
            self.assertEqual(s["batches_called"], 1)
            self.assertFalse(s["cache_hit"])

    def test_status_reports_episodes(self):
        with mock.patch.object(llm_hooks, "call_api", return_value=FAKE_RESPONSE):
            self.assertEqual(llm_hooks.main(["--work", str(self.work)]), 0)
        self.assertEqual(self.status()["episodes"], [1, 2])


if __name__ == "__main__":
    unittest.main()
