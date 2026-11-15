# -*- coding: utf-8 -*-
"""W5.1 爆款结构库 v1：按题材取「钩子类型序列 + 卡点位置建议」，并给组合器提供同分偏置。

设计口径：
  * 数据落 structures.json（运营经验先验，v1 静态）；W5.2 起权重表随回流数据拟合进化。
  * 钩子类型沿用 llm_hooks 的五枚举 conflict/reversal/suspense/emotion/spectacle；
    本模块自带同值枚举，不 import llm_hooks（组合器保持独立可跑）。
  * 未知题材/空值一律回落「通用」结构，不抛错——冷启动新剧永远有建议可看。
  * 偏置只影响【同分候选的排序】，不改钩子分本身（评分语义仍归 W2.4/W5.2）。

纯标准库；被 combo_planner（可选偏置）与前端结构建议面板（经 IPC）共同消费。
"""
from __future__ import annotations

import json
from pathlib import Path

# 与 llm_hooks.HOOK_TYPE_ENUM 同值;独立声明避免组合器依赖 llm_hooks
HOOK_TYPES = ("conflict", "reversal", "suspense", "emotion", "spectacle")
HOOK_TYPE_LABEL = {
    "conflict": "冲突", "reversal": "反转", "suspense": "悬念",
    "emotion": "情绪", "spectacle": "名场面",
}

# 卡点位置分档（按成片内大致进度;组合器只消费类型偏好,分档供 UI 展示）
BEAT_SLOTS = ("early", "mid", "late", "finale")
BEAT_LABEL = {"early": "前段", "mid": "中段", "late": "后段", "finale": "结尾"}

GENERIC_GENRE = "通用"

# W5.2 评分模型数据化:权重表在 project.json / 落盘文件里的键名(先占位统一口径)
STRUCTURE_WEIGHT_KEY = "structureHookWeights"

_DATA_FILE = Path(__file__).resolve().parent / "structures.json"
_DATA: dict | None = None


def _load_data() -> dict:
    """structures.json 只读一次;坏文件 → 空结构(调用方回落通用,不抛)。"""
    global _DATA
    if _DATA is None:
        try:
            with open(_DATA_FILE, encoding="utf-8") as fp:
                _DATA = json.load(fp) or {}
        except (OSError, ValueError):
            _DATA = {}
    return _DATA


def _structures() -> dict:
    data = _load_data()
    out = data.get("structures")
    return out if isinstance(out, dict) else {}


def list_genres() -> list[str]:
    """可用题材(含「通用」兜底);供 UI 下拉与测试。"""
    return list(_structures().keys())


def structure_for(genre: str | None) -> dict:
    """按题材取结构；未知/空/None 回落「通用」。返回 dict 恒含
    genre/hook_sequence/cliffhanger_beats/opening_advice/end_hook_preference。"""
    structures = _structures()
    name = str(genre or "").strip()
    entry = structures.get(name)
    if entry is None:
        # 别名命中（逆袭打脸 → 逆袭）；仍不中 → 通用
        for key, item in structures.items():
            aliases = item.get("aliases") if isinstance(item, dict) else None
            if isinstance(aliases, list) and name in aliases:
                entry = item
                name = key
                break
    if entry is None:
        name = GENERIC_GENRE
        entry = structures.get(GENERIC_GENRE)
    if not isinstance(entry, dict):
        entry = {}
    hooks = [h for h in entry.get("hook_sequence") or [] if h in HOOK_TYPES]
    beats = []
    for beat in entry.get("cliffhanger_beats") or []:
        if not isinstance(beat, dict):
            continue
        at = beat.get("at")
        if at not in BEAT_SLOTS:
            continue
        beats.append({
            "at": at,
            "hook_type": str(beat.get("hook_type") or ""),
            "why": str(beat.get("why") or ""),
        })
    pref = [h for h in entry.get("end_hook_preference") or [] if h in HOOK_TYPES]
    return {
        "genre": name,
        "opening_advice": str(entry.get("opening_advice") or ""),
        "hook_sequence": hooks,
        "cliffhanger_beats": beats,
        "end_hook_preference": pref or list(HOOK_TYPES),
    }


def structure_summary(genre: str | None) -> dict:
    """UI 直读的展示形态：中文标签序列 + 分档建议行（snake_case，随 combo_estimate 落盘）。"""
    s = structure_for(genre)
    hook_flow = ["%s（%s）" % (HOOK_TYPE_LABEL.get(h, h), h) for h in s["hook_sequence"]]
    beat_lines = [
        "%s：卡「%s」——%s" % (BEAT_LABEL[b["at"]], HOOK_TYPE_LABEL.get(b["hook_type"], b["hook_type"]), b["why"])
        for b in s["cliffhanger_beats"]
    ]
    return {
        "genre": s["genre"],
        "openingAdvice": s["opening_advice"],
        "hook_flow": hook_flow,
        "beat_lines": beat_lines,
    }


def hook_weight_of(genre: str | None, hook_type: str | None) -> float:
    """题材 × 钩子类型权重（0~1）。止点钩子类型越靠 end_hook_preference 前列权重越高。

    未知题材回落通用表；未知钩子类型 → 0。W5.1 用作同分偏置；W5.2 起与回流拟合权重相乘。
    """
    pref = structure_for(genre)["end_hook_preference"]
    htype = str(hook_type or "").strip()
    if htype not in HOOK_TYPES:
        return 0.0
    try:
        idx = pref.index(htype)
    except ValueError:
        return 0.0
    n = len(pref)
    # 第一名 1.0，线性递减到 1/n；保持单调、无跳变
    return round(1.0 - idx / max(1, n), 4)


def structure_bias_for(genre: str | None, points: list[dict]) -> dict:
    """给钩子点打「题材契合度」偏置分（0~100 封顶，不改原 hook_score）。

    bias = hook_weight_of(genre, hook_type) × 100；非法/非钩子/未知类型 → 0。
    返回 {genre, scored: [{point_id, hook_type, hook_score, bias}]}，顺序与入参一致
    （组合器侧自行按 (bias desc, 原顺序) 稳定重排）。入参里的非钩子/坏点也占位返回
    （bias=0），调用方按 point_id 对齐即可。
    """
    s = structure_for(genre)
    scored = []
    for p in points or []:
        pid = str(p.get("point_id") or "") if isinstance(p, dict) else ""
        if not isinstance(p, dict) or p.get("type") != "hook":
            scored.append({"point_id": pid, "hook_type": "", "hook_score": None, "bias": 0.0})
            continue
        htype = p.get("hook_type")
        htype = htype if htype in HOOK_TYPES else None
        try:
            hs = p.get("hook_score")
            hs_f = float(hs) if hs is not None else None
            if hs_f is not None and (hs_f != hs_f):  # NaN
                hs_f = None
        except (TypeError, ValueError):
            hs_f = None
        # 钩子类型合法且有合法强度分才给偏置；缺分/坏分 → 0（不硬猜）
        bias = round(hook_weight_of(s["genre"], htype) * 100.0, 2) if (htype and hs_f is not None) else 0.0
        scored.append({
            "point_id": pid,
            "hook_type": htype or "",
            "hook_score": int(hs_f) if hs_f is not None else None,
            "bias": bias,
        })
    return {"genre": s["genre"], "scored": scored}
