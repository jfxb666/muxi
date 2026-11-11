# -*- coding: utf-8 -*-
"""T6 轻随机变速单测。

用 tools/sample-project 的真实小视频跑 build_timeline(需要 ffprobe,测试内注入
tools/ffmpeg/bin 到 PATH);断言 random 时正文切段 speed 变更且片尾保持 1.0。
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

_REPO = Path(__file__).resolve().parents[3]          # muxi/
_FFMPEG_BIN = _REPO / "tools" / "ffmpeg" / "bin"
_SAMPLE = _REPO / "tools" / "sample-project"

if _FFMPEG_BIN.is_dir():
    os.environ["PATH"] = str(_FFMPEG_BIN) + os.pathsep + os.environ.get("PATH", "")

_JY_SCRIPTS = _REPO / "skills" / "jianying-editor" / "scripts"
for _p in (str(_REPO / "skills" / "muxi-pipeline"), str(_JY_SCRIPTS),
           str(_JY_SCRIPTS / "vendor")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from core import multitimeline_core as core  # noqa: E402

# jy_wrapper save() 会 print ✅;GBK 控制台直接跑单测会 UnicodeEncodeError,统一 utf-8
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


@unittest.skipUnless(_SAMPLE.is_dir() and _FFMPEG_BIN.is_dir(),
                     "需要 tools/sample-project 与 tools/ffmpeg/bin")
class VideoSpeedTest(unittest.TestCase):
    def setUp(self):
        self.out_root = tempfile.mkdtemp()

    def _spec(self, video_speed):
        return {
            "draft_name": "t6速度测试",
            "source_dir": str(_SAMPLE / "素材"),
            "ending_dir": str(_SAMPLE / "片尾"),
            "drafts_root": self.out_root,
            "stage_root": os.path.join(self.out_root, "stage"),
            "canvas": {"width": 1080, "height": 1920},
            "fps": 30,
            "source_pattern": "0{n}.mp4",
            "ending_pattern": "{n}.mp4",
            "head_template": "",
            "tail_template": "",
            "video_speed": video_speed,
            "rows": [{"idx": 1, "start": {"file": 1, "at_s": 0.5},
                      "end": {"file": 1, "at_s": 2.5}, "ending": 1}],
        }

    def _segments(self, spec):
        ret = core.build_timeline(spec, spec["rows"][0], self.out_root)
        with open(os.path.join(ret["path"], "draft_content.json"), encoding="utf-8") as fp:
            return json.load(fp)

    @staticmethod
    def _seg_speeds(content):
        """按轨序返回每段的 speed 浮点(正文切段在前,片尾在后)。"""
        out = []
        for tr in content.get("tracks", []):
            for seg in tr.get("segments", []):
                if seg.get("visible") is False:
                    continue
                out.append(seg.get("speed"))
        return out

    def test_none_keeps_default_speed(self):
        content = self._segments(self._spec("none"))
        self.assertEqual(self._seg_speeds(content), [1.0, 1.0])

    def test_random_applies_to_body_only(self):
        spec = self._spec("random")
        with mock.patch.object(core.random, "uniform", lambda a, b: 1.02):
            content = self._segments(spec)
        # 正文 1 段(0.5-2.5s 切段)1.02;片尾整段保持 1.0
        self.assertEqual(self._seg_speeds(content), [1.02, 1.0])
        # 切段 target 时长 = 源时长/1.02
        segs = content.get("tracks", [{}])[0].get("segments", [])
        body = next(s for s in segs if s.get("source_timerange"))
        src_us = body["source_timerange"]["duration"]
        tgt_us = body["target_timerange"]["duration"]
        self.assertEqual(tgt_us, int(round(src_us / 1.02)))


if __name__ == "__main__":
    unittest.main()
