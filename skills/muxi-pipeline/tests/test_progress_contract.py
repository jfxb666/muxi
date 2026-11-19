# -*- coding: utf-8 -*-
"""I0-B 进度事件契约(PRD §9.1/§9.2):stage / unit / taskId / 全局 percent。

口径:
  * 产线每行 PROGRESS 必须带 stage(界面阶段名)与全局 0–100 的 percent;
  * spec 里有 jobId 时每行带 taskId,界面按它匹配 Job,不按 task 名猜;
  * 阶段顺序反着来(如子脚本在看 probe 但父任务已是 ocr)时 stage 跟父任务区间走;
  * 产线是分开两步跑的(先「识别素材」10+80+10,再「出片」21+28+26+2+4+2+17),
    所以这里的 percent 是产线内部累计值:识别段落在 0-100,出片段接着 100 往上走
    (plan 100-121 ... render 183-200),界面按 Job 的 kind 各自夹取/归一;
  * 整链单调不降,识别段最后一行正好 100,出片段最后一行到权重合计;
  * 失败行落在失败阶段自己的区间起点上(error 不是进度,不推进)。
纯标准库,不依赖真实素材/子进程。
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import run_pipeline as rp  # noqa: E402

# PRD §9.2 两组阶段权重(出片段与总控内部渲染顺序一致)
PIPELINE_ORDER = ["plan", "validate", "draft", "verify", "template", "snapshot", "render"]


class WeightTableTest(unittest.TestCase):
    def test_weights_are_prd_split(self):
        self.assertEqual(rp.WEIGHTS["probe"], 10)
        self.assertEqual(rp.WEIGHTS["ocr"], 80)
        self.assertEqual(rp.WEIGHTS["merge"], 10)
        self.assertEqual(rp.WEIGHTS["plan"], 21)
        self.assertEqual(rp.WEIGHTS["validate"], 28)
        self.assertEqual(rp.WEIGHTS["draft"], 26)
        self.assertEqual(rp.WEIGHTS["verify"], 2)
        self.assertEqual(rp.WEIGHTS["template"], 4)
        self.assertEqual(rp.WEIGHTS["snapshot"], 2)
        self.assertEqual(rp.WEIGHTS["render"], 17)

    def test_stage_bases_accumulate(self):
        self.assertEqual(rp._BASE["probe"], 0)
        self.assertEqual(rp._BASE["ocr"], 10)
        self.assertEqual(rp._BASE["merge"], 90)
        self.assertEqual(rp._BASE["plan"], 100)
        # legacy 走旧平铺路径,排在 render 之后但归入 snapshot 段
        self.assertEqual(rp._BASE["legacy"], rp._BASE["render"] + rp.WEIGHTS["render"])


class PayloadTest(unittest.TestCase):
    def test_payload_carries_stage_and_unit(self):
        payload = rp._payload("ocr", "run", 50, current=2, total=4, file="02.mp4")
        self.assertEqual(payload["task"], "ocr")
        self.assertEqual(payload["stage"], "ocr")
        self.assertEqual(payload["unit"], "episode")
        self.assertEqual(payload["current"], 2)
        self.assertEqual(payload["total"], 4)
        self.assertEqual(payload["file"], "02.mp4")

    def test_legacy_maps_to_snapshot_stage(self):
        payload = rp._payload("legacy", "start", 0)
        self.assertEqual(payload["stage"], "snapshot")
        self.assertEqual(payload["unit"], "clip")

    def test_clip_stages(self):
        for task in PIPELINE_ORDER:
            self.assertEqual(rp._payload(task, "start", 0)["unit"], "clip", task)


class MakeEmitTest(unittest.TestCase):
    def run_chain(self, task_id="job-1"):
        out = []
        emit = rp.make_emit(out.append, task_id=task_id)
        for stage in ["probe", "ocr", "merge", "plan", "validate", "draft",
                      "verify", "template", "snapshot", "render"]:
            emit(rp._payload(stage, "start", 0))
            emit(rp._payload(stage, "run", 50))
            emit(rp._payload(stage, "done", 100))
        return out

    def test_global_percent_is_monotonic_and_covers_weight_total(self):
        events = self.run_chain()
        percents = [int(e["percent"]) for e in events]
        self.assertEqual(percents[0], 0)
        # 识别段(probe/ocr/merge)自成 0-100,重播时界面从 0 起算
        self.assertEqual(events[8]["percent"], 100)
        # 出片段接着识别段的 100 往后走到权重合计
        self.assertEqual(percents[-1], rp.TOTAL_WEIGHT)
        for before, after in zip(percents, percents[1:]):
            self.assertLessEqual(before, after)

    def test_stage_midpoints_hit_weight_boundaries(self):
        events = self.run_chain()
        by = {}
        for event in events:
            by.setdefault((event["stage"], event["phase"]), int(event["percent"]))
        # 理解段:probe 占 10%,ocr 收到 90%,merge 走完才是 100%
        self.assertEqual(by[("ocr", "start")], 10)
        self.assertEqual(by[("ocr", "run")], 50)
        self.assertEqual(by[("ocr", "done")], 90)
        # 出片段按 PRD 权重 21/28/26/2/4/2/17,从识别段的 100 接着算
        self.assertEqual(by[("validate", "run")], 100 + 21 + 14)
        self.assertEqual(by[("plan", "start")], 100)
        self.assertEqual(by[("render", "done")], rp.TOTAL_WEIGHT)

    def test_every_event_has_stage_and_task_id(self):
        for event in self.run_chain("gen-42"):
            self.assertIn(event["stage"], {*PIPELINE_ORDER, "probe", "ocr", "merge"})
            self.assertEqual(event["taskId"], "gen-42")
            self.assertGreaterEqual(int(event["percent"]), 0)
            self.assertLessEqual(int(event["percent"]), rp.TOTAL_WEIGHT)

    def test_no_task_id_when_spec_lacks_job_id(self):
        for event in self.run_chain(task_id=""):
            self.assertNotIn("taskId", event)

    def test_out_of_range_percent_is_clamped_by_owner_stage(self):
        out = []
        emit = rp.make_emit(out.append)
        emit(rp._payload("render", "run", 100))   # 渲染子进度直接给 100
        self.assertEqual(int(out[-1]["percent"]), 200)  # render 区间起点 183 + 17*1
        emit(rp._payload("render", "run", 999))
        self.assertEqual(int(out[-1]["percent"]), 200)  # 越界按权重上限夹取

    def test_error_event_does_not_advance(self):
        out = []
        emit = rp.make_emit(out.append)
        emit(rp._payload("validate", "error", 0))
        self.assertEqual(out[-1]["phase"], "error")
        self.assertEqual(int(out[-1]["percent"]), rp._BASE["validate"])


class AdoptChildTest(unittest.TestCase):
    def test_child_line_is_relabelled_to_parent_task(self):
        out = []
        adopt = rp._adopt_child(rp.make_emit(out.append), "ocr", {})
        adopt({"stage": "ocr", "phase": "running", "percent": 50,
               "current": 1, "total": 2, "unit": "episode", "file": "01.mp4"})
        event = out[-1]
        self.assertEqual(event["task"], "ocr")
        self.assertEqual(event["stage"], "ocr")
        self.assertEqual(event["phase"], "run")
        self.assertEqual(event["file"], "01.mp4")
        self.assertEqual(int(event["percent"]), 50)

    def test_child_stays_in_parent_stage_range(self):
        out = []
        adopt = rp._adopt_child(rp.make_emit(out.append), "ocr", {})
        adopt({"stage": "probe", "phase": "running", "percent": 100, "file": "04.mp4"})
        self.assertEqual(int(out[-1]["percent"]), 90)

    def test_child_done_and_bad_payloads(self):
        out = []
        adopt = rp._adopt_child(rp.make_emit(out.append), "probe", {})
        # 子脚本的 done 由父进程统一补(带自己的 current/total),这里降为 run,避免同阶段两条 done
        adopt({"stage": "probe", "phase": "done", "percent": 100})
        self.assertEqual(out[-1]["phase"], "run")
        self.assertEqual(int(out[-1]["percent"]), rp._BASE["probe"] + rp.WEIGHTS["probe"])
        before = len(out)
        adopt(None)
        adopt("not-a-dict")
        self.assertEqual(len(out), before)


class MonotonicEmitTest(unittest.TestCase):
    """产线累计 percent 只进不退:子脚本晚到的旧阶段进度不许把总进度拨回去。"""

    def test_late_child_stage_does_not_rewind_percent(self):
        out = []
        emit = rp.make_emit(out.append)
        emit(rp._payload("probe", "done", 100))
        emit(rp._payload("ocr", "done", 100))
        emit({"task": "probe", "stage": "probe", "phase": "running", "percent": 30})
        self.assertEqual(out[-1]["percent"], 90)   # 进度不回落(停在 ocr 收尾处)
        emit({"task": "probe", "stage": "probe", "phase": "done", "percent": 100})
        self.assertEqual(out[-1]["percent"], 90)
        emit(rp._payload("merge", "start", 0))
        self.assertEqual(out[-1]["percent"], 90)

    def test_later_stage_start_keeps_sealed_floor(self):
        out = []
        emit = rp.make_emit(out.append)
        emit(rp._payload("ocr", "done", 100))
        emit(rp._payload("merge", "start", 0))
        emit(rp._payload("merge", "done", 100))
        emit(rp._payload("plan", "start", 0))
        self.assertEqual(out[-1]["stage"], "plan")
        self.assertEqual(out[-1]["percent"], 100)

    def test_child_done_seals_parent_stage(self):
        out = []
        emit = rp.make_emit(out.append)
        emit(rp._payload("ocr", "done", 100))
        adopt = rp._adopt_child(emit, "ocr", {})
        adopt({"stage": "ocr", "phase": "running", "percent": 10, "file": "01.mp4"})
        self.assertEqual(out[-1]["percent"], 90)   # ocr 已写满 → 停在区间终点


class RenderFloorTest(MakeEmitTest):
    """渲染步的 percent 有子进程兜底(>=1),这里只确认不会超过权重线。"""

    def test_render_never_passes_weight_total(self):
        for pct in (0, 1, 50, 100, 999):
            out = []
            emit = rp.make_emit(out.append)
            emit(rp._payload("render", "run", pct))
            self.assertLessEqual(out[-1]["percent"], rp.TOTAL_WEIGHT, pct)


if __name__ == "__main__":
    unittest.main()