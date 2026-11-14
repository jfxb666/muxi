# -*- coding: utf-8 -*-
"""幕析 MP4 直出渲染器:plan.tsv(绝对秒) + offsets.json(分集边界) → 每条一个 MP4。

约定(见计划 P11):
  - plan.tsv 的 start/end 是拼接时间轴上的**绝对秒**,组合可能跨集(跨素材文件);
    必须按 offsets.json 的 files[].start(每集在拼接轴上的起点)把绝对区间拆成
    (文件, 集内相对起点, 集内相对终点) 分段,逐段转码后再 concat,不能对单文件整段 -ss/-to。
  - 每段: ffmpeg -ss <relStart> -to <relEnd> -i <file> -c:v libx264 -preset veryfast -crf 23 -c:a aac
  - 合成: concat demuxer(-f concat -safe 0 -i list.txt -c copy) → <mp4OutDir>/<draftName>-<no>.mp4
  - 进度: PROGRESS {"current": 第几条, "total": 共几条} 行(stdout, flush)
  - ffmpeg 不可用由 run_pipeline 侧先探测;本脚本拿到 --ffmpeg 后仍以实际执行为准,
    任一段失败即整体失败(产线侧捕获后降级为警告,不阻断草稿交付)。
  - M1 不烧字幕:字幕轨在草稿里,MP4 为无字幕干净画面,报告里如实说明。
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path


def emit(payload):
    print("PROGRESS " + json.dumps(payload, ensure_ascii=False), flush=True)


def natural_key(name):
    return [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", name)]


def read_plan_rows(plan_tsv):
    """与 run_pipeline.read_plan_rows 同口径:容忍 BOM/逗号,跳过残行。"""
    import csv
    with open(plan_tsv, encoding="utf-8-sig") as fp:
        raw = fp.read()
    if not raw.strip():
        return []
    delim = "\t" if "\t" in raw.splitlines()[0] else ","
    rows = []
    for r in csv.DictReader(raw.splitlines(), delimiter=delim):
        try:
            rows.append({"no": (r.get("no") or "").strip(),
                         "start": float(r["start"]),
                         "end": float(r["end"])})
        except (TypeError, ValueError, KeyError):
            continue
    return rows


def resolve_episode_file(material_dir, name):
    """把 offsets/plan 里的文件名解析成素材目录里的真实路径。
    素材名五花八门(1.mp4 / 第01集.mp4 / ep1_x.mp4),统一按
    文件名数字串匹配:先精确同名,再按去掉前导 0 的数字匹配。"""
    direct = os.path.join(material_dir, name)
    if os.path.exists(direct):
        return direct
    m = re.search(r"(\d+)", name)
    if not m:
        return direct
    want = str(int(m.group(1)))
    try:
        entries = os.listdir(material_dir)
    except OSError:
        return direct
    for entry in entries:
        em = re.search(r"(\d+)", entry)
        if em and str(int(em.group(1))) == want:
            return os.path.join(material_dir, entry)
    return direct


def load_offsets(offsets_path, material_dir):
    """读 offsets.json → [(绝对起点秒, 文件绝对路径)] 按时间轴顺序。
    name 缺失时按集号回落 <n>.mp4(与 preview-resolve 同一约定)。"""
    with open(offsets_path, encoding="utf-8-sig") as fp:
        data = json.load(fp) or {}
    files = data.get("files") or []
    timeline = []
    for idx, f in enumerate(files):
        try:
            start = float(f["start"])
        except (KeyError, TypeError, ValueError):
            continue
        name = str(f.get("name") or "")
        if not name:
            episode = int(f.get("n") or idx + 1)
            name = "%d.mp4" % episode
        timeline.append((start, resolve_episode_file(material_dir, name)))
    timeline.sort(key=lambda item: item[0])
    return timeline


def split_segments(start, end, timeline, total):
    """把绝对区间 [start, end) 拆成 (文件路径, 集内相对起, 集内相对止) 分段。
    timeline 按 start 升序;total = 拼接轴总长(截断越界尾段)。"""
    segments = []
    for i, (fstart, fpath) in enumerate(timeline):
        fend = timeline[i + 1][0] if i + 1 < len(timeline) else total
        seg_start = max(start, fstart)
        seg_end = min(end, fend)
        if seg_end - seg_start <= 1e-6:
            continue
        segments.append((fpath, seg_start - fstart, seg_end - fstart))
    return segments


def run_ffmpeg(argv):
    """子进程执行 ffmpeg;返回 (code, stderr_tail)。"""
    p = subprocess.run(argv, capture_output=True, encoding="utf-8", errors="replace")
    return p.returncode, (p.stderr or "")[-800:]


def render_row(segments, ffmpeg, out_path, tmp_dir):
    """渲染一条:逐段转码中间文件 → concat demuxer 合成 out_path。返回错误文本或 ''。"""
    if not segments:
        return "组合区间为空"
    list_path = os.path.join(tmp_dir, "concat_%s.txt" % re.sub(r"[^\w-]", "_", out_path.stem))
    parts = []
    try:
        for seg_idx, (fpath, rel_start, rel_end) in enumerate(segments, 1):
            part = out_path.with_name("%s.part%d.mp4" % (out_path.stem, seg_idx))
            argv = [ffmpeg,
                    "-ss", "%.3f" % rel_start, "-to", "%.3f" % rel_end,
                    "-i", fpath,
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                    "-c:a", "aac",
                    "-y", str(part)]
            code, err = run_ffmpeg(argv)
            if code != 0 or not part.exists():
                return "分段 %d 转码失败 (exit %d): %s" % (seg_idx, code, err)
            parts.append(part)
        with open(list_path, "w", encoding="utf-8") as fp:
            for part in parts:
                fp.write("file '%s'\n" % str(part).replace("'", "'\\''"))
        code, err = run_ffmpeg([ffmpeg, "-f", "concat", "-safe", "0",
                                "-i", list_path, "-c", "copy", "-y", str(out_path)])
        if code != 0 or not out_path.exists():
            return "concat 合成失败 (exit %d): %s" % (code, err)
        return ""
    finally:
        for part in parts:
            try:
                os.remove(part)
            except OSError:
                pass
        try:
            os.remove(list_path)
        except OSError:
            pass


def render_all(plan_tsv, offsets_path, material_dir, mp4_out_dir, draft_name, ffmpeg):
    """渲染全部条目;返回 (mp4_files, error) —— error 非空即整体失败。"""
    rows = read_plan_rows(plan_tsv)
    if not rows:
        return [], "plan.tsv 无有效行"
    timeline = load_offsets(offsets_path, material_dir)
    if not timeline:
        return [], "offsets.json 无有效分集"
    total = float(json.load(open(offsets_path, encoding="utf-8-sig")).get("total") or 0)
    if total <= 0:
        # offsets 缺 total 时用最后一集起点 + 保守外推(正常路径不会走到)
        total = timeline[-1][0] + 1.0

    out_dir = Path(mp4_out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    mp4_files = []
    total_rows = len(rows)
    with tempfile.TemporaryDirectory(prefix="muxi-render-") as tmp:
        tmp_dir = Path(tmp)
        for idx, row in enumerate(rows, 1):
            no = row["no"] or str(idx)
            out_path = out_dir / ("%s-%s.mp4" % (draft_name, no))
            segments = split_segments(row["start"], row["end"], timeline, total)
            err = render_row(segments, ffmpeg, out_path, tmp_dir)
            if err:
                return mp4_files, "第 %d 条渲染失败: %s" % (idx, err)
            mp4_files.append(str(out_path))
            emit({"current": idx, "total": total_rows})
    return mp4_files, ""


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="幕析 MP4 直出:plan.tsv + offsets.json → 每条一个 MP4")
    ap.add_argument("--plan", required=True, help="plan.tsv 路径(绝对秒切点)")
    ap.add_argument("--offsets", required=True, help="offsets.json 路径(分集边界)")
    ap.add_argument("--src", required=True, help="素材目录(分集视频所在)")
    ap.add_argument("--out", required=True, help="MP4 输出目录")
    ap.add_argument("--draft-name", required=True, help="草稿名(输出文件名前缀)")
    ap.add_argument("--ffmpeg", required=True, help="ffmpeg 可执行文件路径")
    ap.add_argument("--report", required=True, help="渲染报告 JSON 输出路径")
    args = ap.parse_args(argv)

    try:
        mp4_files, error = render_all(args.plan, args.offsets, args.src,
                                      args.out, args.draft_name, args.ffmpeg)
    except Exception as exc:  # noqa: BLE001 —— 任何异常都落 report,由产线降级为警告
        mp4_files, error = [], "渲染异常: %s" % exc

    report = {"ok": not error, "error": error, "mp4Files": mp4_files,
              "note": "M1 不烧字幕:MP4 为无字幕干净画面" if not error else ""}
    report_dir = Path(args.report).parent
    report_dir.mkdir(parents=True, exist_ok=True)
    with open(args.report, "w", encoding="utf-8") as fp:
        json.dump(report, fp, ensure_ascii=False, indent=2)
    print(json.dumps(report, ensure_ascii=False), flush=True)
    return 0 if not error else 1


if __name__ == "__main__":
    sys.exit(main())
