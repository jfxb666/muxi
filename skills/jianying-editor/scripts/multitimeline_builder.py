#!/usr/bin/env python
"""切点表 -> 剪映多时间线草稿（N 条时间线一次建完）。

用法（必须设置 JY_SKILL_ROOT 与 JY_DRAFT_ROOT，或运行时传 --drafts-root）：

    python <SKILL_ROOT>/scripts/multitimeline_builder.py plan   --spec spec.json
    python <SKILL_ROOT>/scripts/multitimeline_builder.py build  --spec spec.json
    python <SKILL_ROOT>/scripts/multitimeline_builder.py verify --spec spec.json

- plan   只读：校验素材存在性 + 打印每条时间线的预期时长/段数，不写盘
- build  生成 stage 明文时间线 -> 组装 Timelines 结构 -> 自动自查
- verify 只读：对已生成的草稿做结构与时长自查；遇到密文直接判定不可写

安全策略：
- 只生成明文草稿，不导出、不打开剪映、不操作界面。
- 缩放硬规则：所有视频片段（含片尾）scale 严格 1.0、transform (0,0)；落盘时无条件写入，
  verify 逐段断言，任何一段不为 1.0 直接 exit 非 0 并列出违规段。
- 目标草稿已存在时不覆盖、不删除；需显式 --force，旧草稿重命名为 `_bak_<名称>_<时间戳>` 保留。
- 已加密（剪映保存过）的草稿不会被改写；唯一正确动作是用 build 重建新草稿。
"""

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from core import multitimeline_core as core  # noqa: E402


def row_clips(spec, row):
    """本行实际片段:先按行号轮换模板池(与 build_timeline 同口径),再展开。"""
    core.apply_template_rotation(spec, row)
    return core.build_clips(spec, row)


def estimate_row_seconds(spec, row):
    total = 0.0
    for clip in row_clips(spec, row):
        if clip.get("whole"):
            total += core.material_duration_s(clip["path"])
        else:
            total += float(clip["duration"])
    return round(total, 3)


def fmt_hms(sec):
    m, s = divmod(int(round(sec)), 60)
    return f"{m}:{s:02d}"


def print_plan(spec, rows_expected):
    print(f"草稿: {spec['draft_name']}")
    print(f"根目录: {spec['drafts_root']}")
    print(f"画布: {spec['canvas']['width']}x{spec['canvas']['height']} @ {spec['fps']}fps "
          f"| 音频: 随视频片段走（0 条独立音频轨）")
    print("")
    print("| # | 起始 | 结束 | 片尾 | 预计时长 | 段数 |")
    print("|---|---|---|---|---|---|")
    for row, exp in zip(spec["rows"], rows_expected):
        n_clips = len(row_clips(spec, row))
        print(f"| {int(row['idx']):02d} | {row['start']['file']}+{row['start'].get('at_s', 0)}s "
              f"| {row['end']['file']}+{row['end'].get('at_s', 0)}s | {row.get('ending')} "
              f"| {exp}s / {fmt_hms(exp)} | {n_clips} |")
    total = sum(rows_expected) / 60
    print("")
    print(f"合计: {total:.2f} 分钟 / {len(rows_expected)} 条")


def cmd_plan(spec, args):
    missing = []
    for row in spec["rows"]:
        for clip in row_clips(spec, row):
            if not os.path.exists(clip["path"]):
                missing.append(clip["path"])
    missing = sorted(set(missing))
    if missing:
        print(f"[FAIL] 缺失素材 {len(missing)} 个，前 5 个：")
        for p in missing[:5]:
            print("  " + p)
    rows_expected = [estimate_row_seconds(spec, r) for r in spec["rows"]]
    print_plan(spec, rows_expected)
    return 0 if not missing else 1


def cmd_build(spec, args):
    if args.fps:
        spec["fps"] = int(args.fps)
    if args.drafts_root:
        spec["drafts_root"] = os.path.abspath(args.drafts_root)
    if args.stage:
        spec["stage_root"] = os.path.abspath(args.stage)

    draft_dir = os.path.join(spec["drafts_root"], spec["draft_name"])
    if os.path.exists(draft_dir):
        if not args.force:
            print(f"[FAIL] 草稿已存在，未做任何修改: {draft_dir}")
            print("       如要重建，加 --force（旧草稿会重命名为 _bak_ 前缀保留，不删除）")
            return 2
        if not core.is_plaintext_json(os.path.join(draft_dir, "draft_content.json")):
            print("[WARN] 旧草稿 content 已加密，脚本不做任何注入，仅整体重命名保留")
        bak = os.path.join(spec["drafts_root"], f"_bak_{spec['draft_name']}_{time.strftime('%Y%m%d_%H%M%S')}")
        os.rename(draft_dir, bak)
        print(f"[backup] 旧草稿 -> {bak}")

    # 无 expected_s 的 spec:基线用轮换后的实际模板估时,verify 同口径;有则一律尊重原值
    rows_expected = [r.get("expected_s") or estimate_row_seconds(spec, r) for r in spec["rows"]]
    for row, exp in zip(spec["rows"], rows_expected):
        row["expected_s"] = exp

    if os.path.isdir(spec["stage_root"]):
        core.remove_path(spec["stage_root"])
    os.makedirs(spec["stage_root"], exist_ok=True)

    preset_ids = spec.get("timeline_ids") or []
    if preset_ids:
        if len(preset_ids) != len(spec["rows"]):
            raise SystemExit("timeline_ids 数量与 rows 不一致")
        timeline_ids = [t.upper() for t in preset_ids]
    else:
        timeline_ids = [core.guid() for _ in spec["rows"]]

    built = []
    for row in spec["rows"]:
        item = core.build_timeline(spec, row, spec["stage_root"],
                                   timeline_ids[len(built)])
        built.append(item)
        print(f"[build] {item['name']} clips={item['clips']} audio_tracks=0 "
              f"texts={item['texts']} dur={item['end_s']}s")

    draft_dir = core.assemble(spec, built, timeline_ids)
    print(f"[assemble] {draft_dir}")

    if args.keep_stage:
        print(f"[stage] 保留中间产物: {spec['stage_root']}")
    else:
        core.remove_path(spec["stage_root"])

    report = core.verify_draft(spec, draft_dir)
    print_report(spec, report)
    return 0 if report.get("ok") else 1


def cmd_verify(spec, args):
    if args.drafts_root:
        spec["drafts_root"] = os.path.abspath(args.drafts_root)
    draft_dir = (os.path.join(spec["drafts_root"], args.name) if args.name
                 else os.path.join(spec["drafts_root"], spec["draft_name"]))
    report = core.verify_draft(spec, draft_dir)
    print_report(spec, report)
    return 0 if report.get("ok") else 1


def print_report(spec, report):
    print("")
    if report.get("encrypted"):
        print(f"[ENCRYPTED] {report['draft']}")
        print("  draft_content.json 已是密文。剪映保存过 = 脚本不能再注入。")
        print("  唯一正确动作：用 build 重建新草稿（旧的重命名备份后保留）。")
        return
    if not report.get("exists"):
        print(f"[FAIL] 草稿不存在: {report['draft']}")
        return

    print("| # | 时长 | 段数 | 片尾衔接点 | 偏差 | 状态 |")
    print("|---|---|---|---|---|---|")
    for t in report["timelines"]:
        if t.get("error"):
            print(f"| {t['idx']:02d} | - | - | - | - | {t['error']} |")
            continue
        flag = "OK" if t.get("ok") else "FAIL"
        print(f"| {t['idx']:02d} | {t['duration_s']}s | {t['segments']} | "
              f"{t['handoff_s']}s | {t['delta_s']:+.2f}s | {flag} |")

    print("")
    print(f"总时长: {report['total_minutes']} 分钟 | 最大偏差: {report['max_delta_s']:.2f}s")
    print("自查:")
    for k, v in report["checks"].items():
        print(f"  [{'PASS' if v else 'FAIL'}] {k}")

    scale_ok = report.get("scale_rule_ok", False)
    print(f"  [{'PASS' if scale_ok else 'FAIL'}] scale_rule: 全部视频片段 scale=1.0 且 transform=(0,0)")
    print(f"  scale 集合: {report.get('scale_values', [])}")
    for v in report.get("scale_violations", [])[:20]:
        print(f"  [违规] 时间线{v['timeline']:02d} {v['file']}: scale={v['got']} (要求 [1.0, 1.0])")
    for v in report.get("transform_violations", [])[:20]:
        print(f"  [违规] 时间线{v['timeline']:02d} {v['file']}: transform={v['got']} (要求 [0.0, 0.0])")

    for t in report["timelines"]:
        if t.get("checks"):
            bad = [k for k, v in t["checks"].items() if not v]
            if bad:
                print(f"  [FAIL] 时间线{t['idx']:02d}: {', '.join(bad)}")
    print(f"结论: {'全部通过' if report.get('ok') else '存在未通过项'}")


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="切点表 -> 剪映多时间线草稿（音频随视频片段走，不生成独立音频轨）")
    sub = parser.add_subparsers(dest="cmd", required=True)

    def add_common(p):
        p.add_argument("--spec", required=True, help="切点表 spec JSON")
        p.add_argument("--drafts-root", default=None, help="覆盖草稿根（默认 JY_DRAFT_ROOT）")
        p.add_argument("--json", action="store_true", help="输出 JSON")

    p_plan = sub.add_parser("plan", help="只读预估")
    add_common(p_plan)
    p_build = sub.add_parser("build", help="生成多时间线草稿")
    add_common(p_build)
    p_build.add_argument("--stage", default=None, help="中间产物目录（默认系统临时目录）")
    p_build.add_argument("--fps", type=int, default=None, help="覆盖 fps（30/60）")
    p_build.add_argument("--force", action="store_true", help="同名草稿存在时重命名备份后重建")
    p_build.add_argument("--keep-stage", action="store_true")
    p_verify = sub.add_parser("verify", help="只读自查")
    add_common(p_verify)
    p_verify.add_argument("--name", default=None, help="草稿名（默认 spec.draft_name）")

    args = parser.parse_args(argv)
    spec = core.load_spec(args.spec)

    if args.cmd == "plan":
        if args.drafts_root:
            spec["drafts_root"] = os.path.abspath(args.drafts_root)
        return cmd_plan(spec, args)
    if args.cmd == "build":
        return cmd_build(spec, args)
    return cmd_verify(spec, args)


if __name__ == "__main__":
    sys.exit(main())
