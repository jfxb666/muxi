# -*- coding: utf-8 -*-
"""组合器：高光池 × 钩子池 → 成片窗口 / 实时预估 / 产线修正指令。

设计口径（05 方案 §5.8 / §5.10）：
  * 成片数量与每条时长由用户自由填，不写死 20 条 / 2-5 分钟。
  * 「前 N 集占比」只约束【片头起点】落在前 N 集，止点从全剧钩子池自由取。
  * 一条成片 = 全剧绝对秒长轴上的连续区间 [start, end]（H8，不跳段拼接）。
  * 时间码来自 ai_highlight.json（回查 subs_abs.tsv 实测值），LLM 不产时间码。
  * W2.5 悬念卡点结尾：止点钩子属「未解决冲突」→ 结尾在钩子点收束前 1.5s 卡断
    （endingHook 标记 + end_fix 同步提前；04 终审用 end_max 复核）。

两种模式：
  --estimate  写 combo_estimate.json，供设置面板实时显示「共 N 条 / 配额」
  --plan      额外写 combo_plan.json（含 start_fix / end_fix），供 run_pipeline 注入
              auto_planner.build_plan(corrections=...)。不改动 auto_planner 本体。

纯标准库，不依赖第三方包。
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile
from pathlib import Path

# W5.1 爆款结构库:题材 → 钩子类型序列/卡点建议/同分偏置(本模块同目录,直接同包导入)
try:
    from structure_lib import structure_bias_for, structure_summary
except ImportError:  # 打包态/脚本直跑兜底:同目录加入 path 再试
    _HERE = os.path.dirname(os.path.abspath(__file__))
    if _HERE not in sys.path:
        sys.path.insert(0, _HERE)
    from structure_lib import structure_bias_for, structure_summary

# W2.5 卡点结尾:钩子点收束前提前量(秒),收敛 1–2s;span 不足时钳留 0.5s 画面
CLIFFHANGER_LEAD_S = 1.5
# 「未解决冲突」判定词:事件链明确冲突且未收束(硬冲突 + 开放质问/僵持/未解)
CLIFF_CONFLICT_WORDS = ("未解决", "没有解决", "没解决", "僵持", "对峙", "质问",
                        "没有回答", "没有回应", "不欢而散", "摊牌", "闹翻",
                        "反目", "决裂", "下落不明", "未完")

# W2.6 黄金 3 秒重剪:成片开头改由钩子点起剪(前置冲突画面)。
# 兜底关闭:CLI 直跑/老工程 work/project.json 没写 goldenCut → 旧行为;
# 「默认开」由 Electron UI schema(PARAM_SCHEMA default true)承担。
GOLDEN_CUT_OFF = False

# CLI 直跑（没经过主进程）时的兜底默认值；正式链路以 work/project.json 为准
FALLBACK_CONFIG = {
    "quantityMode": "custom", "customQuantity": 20,
    "minTotal": 120, "maxTotal": 300,
    "preferMode": "rich", "headRangeEpisodes": 20, "headSharePct": 70,
    "openPerHead": 2, "endMatch": "smart", "avoidSimilar": True,
    "firstEpisodeExtra": 3, "maxOverlapPct": 65,
}

# --override 允许临时覆盖的键；其余一律忽略（不落盘）。
# preferMode 不参与 build_combos，收进白名单会造成「改了没反应」的假生效，故不收。
# timelineCount 是参数中心的成片数量，映射到 customQuantity 才真的影响预估。
# W5.1 genre：题材（逆袭/赘婿/甜宠/复仇/…），触发结构库偏置与 structure 摘要；
# 不在 FALLBACK_CONFIG（缺省 = 无题材，旧行为），白名单单列。
OVERRIDE_KEYS = frozenset({
    "timelineCount", "customQuantity", "quantityMode",
    "minTotal", "maxTotal", "headRangeEpisodes", "headSharePct",
    "openPerHead", "endMatch", "avoidSimilar", "firstEpisodeExtra",
    "genre",
})
ENUM_OVERRIDES = {
    "quantityMode": ("custom", "max"),
    "endMatch": ("smart", "nearest"),
    # W5.1 genre:自由字符串(未知题材由 structure_lib 回落「通用」),非空串即接受
    "genre": None,
}


def load_config(config_path: Path, work: Path) -> dict:
    cfg = dict(FALLBACK_CONFIG)
    source = config_path if config_path and config_path.exists() else work / "project.json"
    if source and Path(source).exists():
        try:
            with open(source, encoding="utf-8") as fp:
                cfg.update(json.load(fp) or {})
        except (OSError, ValueError):
            pass
    # 类型与范围兜底，避免坏配置让产线崩
    for key, default in FALLBACK_CONFIG.items():
        if isinstance(default, (int, float)) and not isinstance(default, bool):
            try:
                cfg[key] = float(cfg[key])
            except (TypeError, ValueError):
                cfg[key] = default
    if float(cfg["minTotal"]) > float(cfg["maxTotal"]):
        cfg["minTotal"], cfg["maxTotal"] = cfg["maxTotal"], cfg["minTotal"]
    cfg["headSharePct"] = max(0.0, min(100.0, float(cfg["headSharePct"])))
    cfg["headRangeEpisodes"] = max(1, int(float(cfg["headRangeEpisodes"])))
    cfg["openPerHead"] = max(1, int(float(cfg["openPerHead"])))
    cfg["firstEpisodeExtra"] = max(0, int(float(cfg["firstEpisodeExtra"])))
    return cfg


def load_points(work: Path) -> list[dict]:
    path = work / "ai_highlight.json"
    if not path.exists():
        return []
    try:
        with open(path, encoding="utf-8") as fp:
            data = json.load(fp) or {}
    except (OSError, ValueError):
        return []
    points = data.get("points") if isinstance(data, dict) else data
    out = []
    for p in points or []:
        if not isinstance(p, dict):
            continue
        try:
            item = {
                "point_id": str(p.get("point_id") or ""),
                "episode": int(p.get("episode") or 0),
                "start_ms": float(p.get("start_ms") or 0),
                "end_ms": float(p.get("end_ms") or 0),
                "type": "hook" if p.get("type") == "hook" else "highlight",
                "score": float(p.get("score") or 0),
                "description": str(p.get("description") or ""),
                "content": str(p.get("content") or ""),
                "tag": str(p.get("tag") or ""),
                "narration_candidates": list(p.get("narration_candidates") or []),
                "assigned_narration": str(p.get("assigned_narration") or ""),
                "end_point_reason": str(p.get("end_point_reason") or ""),
                "hook_type": str(p.get("hook_type") or ""),
                "hook_score": _hook_score_100(p.get("hook_score"), p.get("score")),
            }
            # W5.2 评分模型数据化:llm_hooks 烘焙的加权分随点透传(组合/梯队真实数据源);
            # 旧产物无此键 → 不落 key,保持旧行为
            weighted = p.get("hook_score_weighted")
            if isinstance(weighted, (int, float)):
                item["hook_score_weighted"] = float(weighted)
            weight = p.get("hook_weight")
            if isinstance(weight, (int, float)):
                item["hook_weight"] = float(weight)
            out.append(item)
        except (TypeError, ValueError):
            continue
    return [p for p in out if p["end_ms"] > p["start_ms"] >= 0]


def _hook_score_100(raw, base=None) -> int | None:
    """钩子强度归一 0–100(W2.4 梯队透传):0–100 直接用;0–1 放大;越界收敛;非法 None。"""
    try:
        s = float(raw)
    except (TypeError, ValueError):
        s = None
    if s is None or s != s:  # NaN
        try:
            s = float(base) if base is not None else None
        except (TypeError, ValueError):
            s = None
        if s is not None and 0 <= s <= 1:
            s *= 100.0
    if s is None:
        return None
    return int(round(max(0.0, min(100.0, s))))


def _is_cliffhanger(point: dict) -> bool:
    """W2.5:该钩子点是否「未解决冲突」事件链(卡点结尾判定)。

    命中任一即算:hook_type 为 conflict 枚举/中文「冲突」；
    或 end_point_reason/description 命中未解决冲突词。
    """
    htype = str(point.get("hook_type") or "")
    if htype == "conflict" or "冲突" in htype:
        return True
    text = " ".join([str(point.get("end_point_reason") or ""),
                     str(point.get("description") or ""),
                     str(point.get("content") or "")])
    return any(w in text for w in CLIFF_CONFLICT_WORDS)


def _cliffhanger_end(end: dict) -> int | None:
    """卡点结尾的成片 end_ms:钩子点收束前 1.5s(悬念峰值处切断)。

    无标注返回 None(旧行为:end=钩子 end_ms)。钳位保证窗口有效:
    至少保留 0.5s 钩子画面,且必须早于旧行为止点(否则不算卡点)。
    """
    start_ms = float(end["start_ms"])
    end_ms = float(end["end_ms"])
    span_ms = end_ms - start_ms
    if span_ms <= 0:
        return None
    clip = end_ms - CLIFFHANGER_LEAD_S * 1000.0
    clip = max(clip, start_ms + 500.0)   # span 不足 1s:至少留半程钩子画面
    clip = min(clip, end_ms - 500.0)     # 必须早于旧行为,才算卡点
    if clip >= end_ms:
        return None
    return int(round(clip))


def _golden_open_candidate(start: dict, hooks: list[dict], end_ms: float,
                           cfg: dict) -> dict | None:
    """W2.6 黄金 3 秒:为该组合挑「前置钩子」(冲突画面起剪)。

    约束(全过才返回钩子,否则 None = 保持原切法):
      * 钩子起点严格早于原高光开头(前置,不是原地换);
      * 时长守恒:end_ms − 钩子 start_ms 仍在 [minTotal, maxTotal] 内;
      * 钩子本身有画面(span > 0)。
    优先级:conflict 枚举 > hook_score 高者 > 更早者。
    """
    min_ms = float(cfg["minTotal"]) * 1000.0
    max_ms = float(cfg["maxTotal"]) * 1000.0
    cands = []
    for h in hooks:
        h_start = float(h["start_ms"])
        if h_start >= float(start["start_ms"]):
            continue                     # 不比原开头早,前置无意义
        if float(h["end_ms"]) <= h_start:
            continue                     # 钩子无画面
        new_span = end_ms - h_start
        if not (min_ms <= new_span <= max_ms):
            continue                     # 时长守恒:越界不重剪
        cands.append(h)
    if not cands:
        return None
    cands.sort(key=lambda h: (
        0 if str(h.get("hook_type") or "") == "conflict" else 1,
        -float(h.get("hook_score") or 0),
        float(h["start_ms"]),
    ))
    return cands[0]


def _narration_of(point: dict, use_no: int = 0) -> str:
    """T5 旁白候选池轮换:同一开头的第 N 条组合取第 N 个候选(循环),
    首条仍优先 assigned_narration;避免多条成片共用同一句旁白。"""
    candidates = list(point.get("narration_candidates") or [])
    if not candidates:
        return str(point.get("assigned_narration") or "")
    if use_no <= 0:
        return str(point.get("assigned_narration") or candidates[0])
    return candidates[use_no % len(candidates)]


def _end_candidates(highs: list[dict], hooks: list[dict]) -> list[dict]:
    """止点池：优先 AI 钩子点；钩子不足时用高光点的结束时间兜底（真实候选，不造假）。"""
    if hooks:
        return hooks
    return [dict(h, type="highlight_fallback") for h in highs]


def _pair_for(start: dict, ends: list[dict], cfg: dict, used_pairs: set,
              bias_of: dict[str, float] | None = None) -> list[dict]:
    min_ms = float(cfg["minTotal"]) * 1000.0
    max_ms = float(cfg["maxTotal"]) * 1000.0
    found = []
    for end in ends:
        gap = end["end_ms"] - start["start_ms"]
        if not (min_ms <= gap <= max_ms):
            continue
        key = (start["point_id"], end["point_id"])
        if key in used_pairs:
            continue
        found.append({
            "gap": gap,
            "score": float(end.get("score") or 0) + float(start.get("score") or 0),
            "end": end,
        })
    if bias_of:
        # W5.1 结构偏置:偏置降序优先,再按原口径(得分/就近)稳定次序
        found.sort(key=lambda x: (-bias_of.get(x["end"]["point_id"], 0.0),
                                  x["gap"] if cfg.get("endMatch") == "nearest" else -x["score"],
                                  x["gap"]))
    elif cfg.get("endMatch") == "nearest":
        found.sort(key=lambda x: x["gap"])
    else:
        found.sort(key=lambda x: (-x["score"], x["gap"]))
    return found[: max(1, int(float(cfg["openPerHead"])))]


def build_combos(cfg: dict, points: list[dict], genre: str | None = None) -> dict:
    """组合器。genre 传入题材（逆袭/赘婿/甜宠/复仇/…）时可选接入 W5.1 结构库偏置：
    同分止点候选按「题材 × 钩子类型」偏好稳定重排（不改钩子分、不改配额、不改可组合数），
    结果附 structure 块（题材结构摘要）供前端展示；genre 缺省 → 旧行为，无 structure 键。"""
    warnings: list[str] = []
    highs = sorted([p for p in points if p["type"] == "highlight"],
                   key=lambda p: (p["start_ms"], -p["score"]))
    hooks = sorted([p for p in points if p["type"] == "hook"],
                   key=lambda p: (p["end_ms"], -p["score"]))
    ends = _end_candidates(highs, hooks)

    # W5.1 结构库偏置:仅当显式给 genre 时生效;bias 表按 point_id 查,0 = 不偏置
    structure: dict | None = None
    bias_of: dict[str, float] = {}
    if genre is not None and str(genre).strip():
        structure = structure_summary(genre)
        bias_of = {b["point_id"]: float(b["bias"])
                   for b in structure_bias_for(genre, ends).get("scored", [])}

    if not highs:
        return {
            "total": 0, "available": 0, "head_quota": 0, "tail_quota": 0,
            "warnings": ["没有可用高光开头：请先跑产线并执行 AI 识别高光/钩子。"],
            "combos": [], "corrections": {"start_fix": {}, "end_fix": {}},
        }
    if not ends:
        warnings.append("没有可用钩子止点，成片将沿用机制级止点。")

    min_ms = float(cfg["minTotal"]) * 1000.0
    max_ms = float(cfg["maxTotal"]) * 1000.0
    boundary = int(float(cfg["headRangeEpisodes"]))

    # 每个起点的可用配对（先全量算，供「可用组合数」与配额分配）
    pool: dict[str, list[dict]] = {}
    for h in highs:
        pairs = _pair_for(h, ends, cfg, set(), bias_of)
        if pairs:
            pool[h["point_id"]] = pairs
    available = sum(len(v) for v in pool.values())
    if available == 0:
        warnings.append(
            "当前时长区间 %.0f–%.0f 秒内没有任何「起点→止点」可用组合；"
            "请放宽时长或补充标记点。" % (min_ms / 1000, max_ms / 1000))

    target = int(float(cfg["customQuantity"]))
    if cfg.get("quantityMode") == "max":
        target = available
    target = max(0, target)
    if target > available:
        warnings.append("指定 %d 条超过可用组合 %d 条，已自动夹到上限。" % (target, available))
        target = available

    pct = float(cfg["headSharePct"]) / 100.0
    head_quota = min(target, int(math.floor(target * pct + 0.5)))
    tail_quota = target - head_quota

    head_ids = [h for h in highs if h["episode"] <= boundary and h["point_id"] in pool]
    tail_ids = [h for h in highs if h["episode"] > boundary and h["point_id"] in pool]

    used_pairs: set = set()
    combos: list[dict] = []

    point_use: dict[str, int] = {}  # 每个开头已用组合数 → 旁白候选池轮换游标
    dropped_seen: set = set()       # 已计数的多样性淘汰候选(start_id, end_id)
    dropped_similar = 0

    def _overlaps_chosen(start_ms: float, end_ms: float) -> bool:
        """时间多样性:候选窗口与任一已选成片重叠(04 口径,分母取较短主片)
        超过 maxOverlapPct−2%(留规划层句锚漂移余量)则拒绝,防止多条剪同一段内容。"""
        limit = max(0.0, float(cfg.get("maxOverlapPct", 65.0)) - 2.0)
        d_new = end_ms - start_ms
        if d_new <= 0:
            return True
        for c in combos:
            d_old = c["endMs"] - c["startMs"]
            inter = min(c["endMs"], end_ms) - max(c["startMs"], start_ms)
            if inter <= 0:
                continue
            mn = min(d_old, d_new)
            if mn > 0 and inter / mn * 100.0 > limit:
                return True
        return False

    def take(candidates: list[dict], quota: int, bucket_name: str) -> int:
        nonlocal dropped_similar
        taken = 0
        # 轮转取，保证「每个开头 N 条」与起点分散，不把配额全压在一个高光上
        round_no = 0
        while taken < quota:
            progressed = False
            for start in candidates:
                if taken >= quota:
                    break
                pairs = _pair_for(start, ends, cfg, used_pairs, bias_of)
                chosen = None
                for idx in range(round_no, len(pairs)):
                    cand = pairs[idx]
                    if _overlaps_chosen(start["start_ms"], cand["end"]["end_ms"]):
                        key = (start["point_id"], cand["end"]["point_id"])
                        if key not in dropped_seen:
                            dropped_seen.add(key)
                            dropped_similar += 1
                        continue
                    chosen = cand
                    break
                if chosen is None:
                    continue
                used_pairs.add((start["point_id"], chosen["end"]["point_id"]))
                use_no = point_use.get(start["point_id"], 0)
                point_use[start["point_id"]] = use_no + 1
                end = chosen["end"]
                end_ms = int(round(end["end_ms"]))
                combo = {
                    "no": len(combos) + 1,
                    "startMs": int(round(start["start_ms"])),
                    "endMs": end_ms,
                    "startEpisode": start["episode"],
                    "endEpisode": end["episode"],
                    "openType": "highlight",
                    "endType": "hook" if end.get("type") == "hook" else "highlight_fallback",
                    "pointId": start["point_id"],
                    "narration": _narration_of(start, use_no),
                    "bucket": bucket_name,
                }
                # W2.4:钩子强度分透传(梯队徽章真实数据源;高光开头无钩子分不落 key)
                if end.get("type") == "hook":
                    if end.get("hook_score") is not None:
                        combo["endHookScore"] = end["hook_score"]
                    s_hp = start.get("hook_score")
                    if s_hp is not None:
                        combo["startHookScore"] = s_hp
                    # W5.2 评分模型数据化:加权分(规则分×题材钩子权重)优先透传,
                    # 缺失(旧产物/未选题材)回退规则分,消费端永远有可用分
                    if end.get("hook_score_weighted") is not None:
                        combo["endHookScoreWeighted"] = end["hook_score_weighted"]
                    elif end.get("hook_score") is not None:
                        combo["endHookScoreWeighted"] = end["hook_score"]
                    # W2.5 卡点结尾:未解决冲突止点 → 结尾提到钩子起点前 1.5s
                    if _is_cliffhanger(end):
                        clip = _cliffhanger_end(end)
                        if clip is not None and clip < end_ms:
                            combo["endMs"] = clip
                            combo["endingHook"] = "conflict"
                # W2.6 黄金 3 秒重剪:开头改由更早的钩子点起剪(前置冲突画面)。
                # 止点不变(时长守恒在候选过滤里保证);重叠超限 → 放弃重剪。
                if cfg.get("goldenCut", GOLDEN_CUT_OFF):
                    g_hook = _golden_open_candidate(start, hooks,
                                                    float(combo["endMs"]), cfg)
                    if g_hook is not None:
                        new_start_ms = int(round(g_hook["start_ms"]))
                        if not _overlaps_chosen(new_start_ms, combo["endMs"]):
                            combo["startMs"] = new_start_ms
                            combo["startEpisode"] = g_hook["episode"]
                            combo["pointId"] = g_hook["point_id"]
                            combo["goldenOpen"] = True
                combos.append(combo)
                taken += 1
                progressed = True
            round_no += 1
            if not progressed:
                break
        return taken

    got_head = take(head_ids, head_quota, "head")
    if got_head < head_quota:
        shortage = head_quota - got_head
        filled = take(tail_ids, shortage, "head_overflow_tail")
        warnings.append("前 %d 集只有 %d 条可用开头，最多占 %.0f%%%s。"
                        % (boundary, got_head, (got_head / target * 100) if target else 0,
                           "，%d 条由后续集补齐" % filled if filled else "，已按实际可用分配"))
    got_tail = take(tail_ids, tail_quota, "tail")
    if got_tail < tail_quota:
        shortage = tail_quota - got_tail
        # 后面集不够时，允许用前段剩余补，并如实说明（不硬凑不存在的组合）
        extra = take(head_ids, shortage, "head_overflow")
        if extra:
            warnings.append("第 %d 集之后可用开头不足，%d 条由前 %d 集补齐。"
                            % (boundary, extra, boundary))

    # S2：第一集额外组合
    extra_count = int(float(cfg["firstEpisodeExtra"]))
    if extra_count > 0 and target > 0:
        first_eps = [h for h in head_ids if h["episode"] == 1]
        if first_eps:
            added = take(first_eps, extra_count, "s2")
            if added:
                warnings.append("第一集额外组合 %d 条（S2）。" % added)

    if dropped_similar:
        warnings.append(
            "时间多样性：丢弃 %d 条与已选成片重叠超过 %.0f%% 的候选组合，防止多条剪同一段内容。"
            % (dropped_similar, max(0.0, float(cfg.get("maxOverlapPct", 65.0)) - 2.0)))

    # 规避相似：同起点连续重复时丢弃重复项
    if cfg.get("avoidSimilar") and combos:
        seen_starts: set = set()
        filtered = []
        for c in combos:
            if c["startMs"] in seen_starts and c["bucket"] not in ("s2",):
                continue
            seen_starts.add(c["startMs"])
            filtered.append(c)
        if len(filtered) < len(combos):
            warnings.append("规避相似：丢弃 %d 条同起点重复组合。" % (len(combos) - len(filtered)))
        combos = filtered

    for i, c in enumerate(combos, 1):
        c["no"] = i

    # 产线修正指令：绝对秒。auto_planner.plan_windows 直接把 start_fix 当 hint，
    # end_fix 当止点下限；04 音频终审仍会硬复核，LLM/组合器绕不过。
    # W2.5 卡点条目的 end_fix 已随 endMs 提前;ending_fix 由 04 终审消费(止点上限)。
    corrections = {
        "start_fix": {str(c["no"]): c["startMs"] / 1000.0 for c in combos},
        "end_fix": {str(c["no"]): c["endMs"] / 1000.0 for c in combos},
    }
    ending_fix = {str(c["no"]): c["endMs"] / 1000.0 for c in combos if c.get("endingHook")}
    if ending_fix:
        corrections["ending_fix"] = ending_fix
    result = {
        "total": len(combos),
        "available": available,
        "head_quota": got_head,
        "tail_quota": got_tail,
        "warnings": warnings,
        "combos": combos,
        "corrections": corrections,
    }
    if structure is not None:
        result["structure"] = structure
    return result


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="高光/钩子组合器")
    ap.add_argument("--work", required=True, help="产线 workDir")
    ap.add_argument("--config", default="", help="参数中心 project.json")
    ap.add_argument("--estimate", action="store_true", help="只写预估结果")
    ap.add_argument("--plan", action="store_true", help="写产线修正指令")
    ap.add_argument("--override", default="", help="临时参数覆盖（JSON 字符串，不落盘）")
    ap.add_argument("--point-ids", default="",
                    help="仅组合这些候选点（JSON 字符串数组；未传=全部点；[] =显式空集）")
    args = ap.parse_args(argv)

    work = Path(args.work).resolve()
    work.mkdir(parents=True, exist_ok=True)
    cfg = load_config(Path(args.config) if args.config else None, work)

    override_warnings: list[str] = []
    if args.override:
        try:
            overrides = json.loads(args.override)
        except (ValueError, TypeError):
            override_warnings.append("覆盖参数解析失败，已忽略：不是合法 JSON")
        else:
            if not isinstance(overrides, dict):
                override_warnings.append("覆盖参数解析失败，已忽略：不是对象")
            else:
                alias_quantity = False
                for key, value in overrides.items():
                    if key not in OVERRIDE_KEYS:
                        override_warnings.append("已忽略未知覆盖键: %s" % key)
                        continue
                    default = FALLBACK_CONFIG.get(key, 0)  # timelineCount 不在兜底表，按数字处理
                    if isinstance(default, bool):
                        ok = isinstance(value, bool)
                    elif isinstance(default, (int, float)):
                        ok = False
                        if isinstance(value, (int, float)) and not isinstance(value, bool):
                            try:
                                num = float(value)
                                ok = (math.isfinite(num) and num >= 0
                                      and (key != "headSharePct" or num <= 100))
                            except (OverflowError, ValueError):
                                pass
                    else:
                        allowed = ENUM_OVERRIDES.get(key)
                        ok = isinstance(value, str) and (allowed is None or value in allowed)
                    if not ok:
                        override_warnings.append("已忽略非法覆盖值: %s" % key)
                        continue
                    if key == "timelineCount":
                        cfg["customQuantity"] = value
                        alias_quantity = True
                    else:
                        cfg[key] = value
                if alias_quantity and "quantityMode" not in overrides:
                    cfg["quantityMode"] = "custom"

    points = load_points(work)
    # v3.1 候选三态:--point-ids 只过滤内存输入,不改写 ai_highlight.json;
    # 未传=旧行为(全部点);[] =显式空集,绝不回退全部点。
    if args.point_ids:
        try:
            wanted = json.loads(args.point_ids)
        except (ValueError, TypeError):
            print("combo_planner: --point-ids 不是合法 JSON 数组", file=sys.stderr)
            return 2
        if (not isinstance(wanted, list)
                or any(not isinstance(x, str) or not x.strip() for x in wanted)):
            print("combo_planner: --point-ids 必须是非空字符串数组", file=sys.stderr)
            return 2
        kept = {x.strip() for x in wanted}
        points = [p for p in points if p["point_id"] in kept]
    # W5.1 结构库:genre 来自参数中心 project.json 或临时 override(显式给才偏置);
    # 非法类型/空白 → None 走旧行为。
    genre = cfg.get("genre")
    genre = str(genre).strip() if isinstance(genre, str) and genre.strip() else None
    result = build_combos(cfg, points, genre=genre)
    result["warnings"].extend(override_warnings)
    if args.point_ids and not points:
        # 显式过滤后 0 命中时,兜底「请先跑产线」提示会误导;把真实原因放在最前
        result["warnings"].insert(0, "已按采纳候选过滤：没有命中的候选点参与组合。")

    estimate_keys = ("total", "available", "head_quota", "tail_quota", "warnings", "combos")
    if "structure" in result:
        estimate_keys += ("structure",)
    estimate = {k: result[k] for k in estimate_keys}
    # 原子写:同目录临时文件写完后 os.replace,并发读者不会撞见半写文件
    fd, tmp_path = tempfile.mkstemp(dir=str(work), prefix=".combo_estimate-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fp:
            json.dump(estimate, fp, ensure_ascii=False, indent=2)
        os.replace(tmp_path, work / "combo_estimate.json")
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
    if args.plan:
        with open(work / "combo_plan.json", "w", encoding="utf-8") as fp:
            json.dump({
                "timelineCount": result["total"],
                "corrections": result["corrections"],
                "combos": result["combos"],
                "warnings": result["warnings"],
            }, fp, ensure_ascii=False, indent=2)
    if args.estimate:
        print(json.dumps(estimate, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
