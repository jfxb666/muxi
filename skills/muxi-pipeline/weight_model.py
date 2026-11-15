# -*- coding: utf-8 -*-
"""W5.2 评分模型数据化：题材 × 钩子类型权重随平台回流数据拟合进化。

设计口径（计划 W5.2）：
  * 评分 = 规则分 × 权重；权重 = 结构库先验(hook_weight_of) × 数据乘数，
    数据乘数按消耗做贝叶斯式收缩向 1.0（样本少/消耗小 → 几乎不动先验）。
  * 回流样本来自 <workDir>/perf/perf.json（W4.3 落盘的平台报表行），
    钩子点与素材行按名称互相包含匹配（与前端 perfForPoint 同口径）。
  * 权重表落盘 <workDir>/perf/structure_weights.json（键名 STRUCTURE_WEIGHT_KEY），
    本机拟合、不上云；每次分析从最新报表整体重算（幂等，不累积漂移）。
  * CTR 基准/消耗半衰与前端 hook-tiers.ts 同值（PERF_CTR_BASELINE=1.5、
    PERF_SPEND_HALF=250），保证两端排序可对账。

纯标准库；llm_hooks 收尾时调用 apply_weight_model 烘焙钩子点加权分。
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

from structure_lib import HOOK_TYPES, STRUCTURE_WEIGHT_KEY, hook_weight_of, structure_for

# 与前端 hook-tiers.ts 同值:CTR 基准(%)与消耗置信半饱和(元)
PERF_CTR_BASELINE = 1.5
PERF_SPEND_HALF = 250.0
# 单样本 CTR 观测钳位(倍率):防单条刷量/坏行把乘数打飞
CTR_OBS_MIN = 0.05
CTR_OBS_MAX = 6.0
# 权重终值钳位:再强的数据也不让某类钩子归零/封顶,保留结构先验的底盘
WEIGHT_MIN = 0.1
WEIGHT_MAX = 1.6
# 消耗收缩强度:K 越大越保守。spend=K 时数据权重 0.5;5000 元 ≈ 0.95
SPEND_SHRINK_K = 250.0

_WEIGHTS_FILE = "structure_weights.json"


def weights_path(work: Path) -> Path:
    """权重表落盘位置：<workDir>/perf/structure_weights.json（与 perf.json 同目录）。"""
    return Path(work) / "perf" / _WEIGHTS_FILE


def _clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


def _finite(value) -> float | None:
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else f  # NaN 视为非法由调用方判


def _valid_ctr(ctr) -> float | None:
    f = _finite(ctr)
    if f is None or f != f or f <= 0:
        return None
    return f


def _valid_spend(spend) -> float | None:
    f = _finite(spend)
    if f is None or f != f or f <= 0:
        return None
    return f


def _strip_episode(name: str) -> str:
    """素材名剥集号/尾缀：E01_雨夜追凶 / 第2集 天台对峙 / 雨夜追凶2 → 核心词。"""
    out = re.sub(r"^E\d+\s*[-_]?", "", name, flags=re.IGNORECASE)
    out = re.sub(r"^第?\d+\s*[集话期]\s*[-_]?", "", out)
    out = re.sub(r"\d+$", "", out)
    return out.strip()


def load_perf_rows(work: Path) -> list[dict]:
    """读 W4.3 落盘的平台报表行；缺失/损坏 → []（回退默认权重，不抛）。"""
    path = Path(work) / "perf" / "perf.json"
    if not path.exists():
        return []
    try:
        with open(path, encoding="utf-8") as fp:
            data = json.load(fp) or {}
    except (OSError, ValueError):
        return []
    rows = data.get("rows") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        return []
    out = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        out.append({
            "name": name,
            "spend": _finite(row.get("spend")) or 0.0,
            "ctr": _finite(row.get("ctr")) or 0.0,
            "conversions": _finite(row.get("conversions")) or 0.0,
        })
    return out


def collect_samples(points: list[dict], perf_rows: list[dict]) -> list[dict]:
    """钩子点 × 回流行 → 拟合样本。

    匹配口径与前端 perfForPoint 一致：点描述/理由/标签与素材名互相包含
    （报表名常带集号/变体后缀，剥掉后按核心词再试）；一题多行命中取消耗最高的一行
    （投放预算最集中的那条最具参考性）。
    样本形状：{point_id, hook_type, name, spend, ctr}；CTR/消耗非法的行不计。
    """
    samples: list[dict] = []
    # 坏行(CTR/消耗非法)先剔除再选最优:避免「高消耗坏行」挡住「低消耗好行」
    usable_rows = [
        row for row in perf_rows or []
        if _valid_spend(row.get("spend")) is not None and _valid_ctr(row.get("ctr")) is not None
    ]
    for point in points or []:
        if not isinstance(point, dict) or point.get("type") != "hook":
            continue
        hook_type = point.get("hook_type")
        if hook_type not in HOOK_TYPES:
            continue
        haystacks = [str(point.get(k) or "") for k in ("description", "content", "tag", "end_point_reason")]
        haystacks = [h for h in haystacks if h]
        if not haystacks:
            continue
        best = None
        for row in usable_rows:
            name = str(row.get("name") or "")
            if not name:
                continue
            core = _strip_episode(name)
            hit = any(
                h == name or h in name or name in h
                or (core and (h in core or core in h))
                for h in haystacks)
            if not hit:
                continue
            if best is None or (row.get("spend") or 0) > (best.get("spend") or 0):
                best = row
        if best is None:
            continue
        spend = _valid_spend(best.get("spend"))
        ctr = _valid_ctr(best.get("ctr"))
        if spend is None or ctr is None:
            continue  # 坏行不计（宁缺毋假）
        samples.append({
            "point_id": str(point.get("point_id") or ""),
            "hook_type": hook_type,
            "name": best["name"],
            "spend": spend,
            "ctr": ctr,
        })
    return samples


def fit_weight_table(genre: str | None, samples: list[dict]) -> dict:
    """回流样本 → 题材×钩子类型权重表（贝叶斯式收缩，本机拟合）。

    weight[type] = clamp(prior[type] × mult[type], WEIGHT_MIN, WEIGHT_MAX)
      prior = structure_lib.hook_weight_of(genre, type)   （W5.1 结构先验，0~1）
      mult  = 1 + shrink × (ctr_ratio − 1)                （数据乘数，向 1.0 收缩）
        ctr_ratio = mean(clamp(ctr / PERF_CTR_BASELINE, CTR_OBS_MIN, CTR_OBS_MAX))
        shrink    = Σspend / (Σspend + SPEND_SHRINK_K)      （消耗置信 0~1）
    无样本 → mult=1、weight=prior（默认权重）。
    """
    resolved = structure_for(genre)
    g = resolved["genre"]
    per_hook: dict[str, dict] = {}
    weights: dict[str, float] = {}
    for hook_type in HOOK_TYPES:
        prior = hook_weight_of(g, hook_type)
        type_samples = [s for s in samples or [] if s.get("hook_type") == hook_type]
        ratios = []
        total_spend = 0.0
        for s in type_samples:
            spend = _valid_spend(s.get("spend"))
            ctr = _valid_ctr(s.get("ctr"))
            if spend is None or ctr is None:
                continue
            ratios.append(_clamp(ctr / PERF_CTR_BASELINE, CTR_OBS_MIN, CTR_OBS_MAX))
            total_spend += spend
        if ratios:
            shrink = total_spend / (total_spend + SPEND_SHRINK_K)
            mean_ratio = sum(ratios) / len(ratios)
            mult = 1.0 + shrink * (mean_ratio - 1.0)
            weight = _clamp(prior * mult, WEIGHT_MIN, WEIGHT_MAX)
        else:
            shrink = 0.0
            mult = 1.0
            weight = prior
        weights[hook_type] = round(weight, 4)
        per_hook[hook_type] = {
            "prior": prior,
            "mult": round(mult, 4),
            "shrink": round(shrink, 4),
            "ctrRatio": round(mean_ratio, 4) if ratios else None,
            "spend": round(total_spend, 2),
            "samples": len(ratios),
        }
    return {
        "key": STRUCTURE_WEIGHT_KEY,
        "version": 1,
        "genre": g,
        "samples": sum(h["samples"] for h in per_hook.values()),
        "ctrBaseline": PERF_CTR_BASELINE,
        "weights": weights,
        "perHook": per_hook,
    }


def weighted_hook_score(rule_score, weight) -> int:
    """评分 = 规则分 × 权重，钳位 0-100；非法规则分按 0、非法权重按 1.0。"""
    try:
        s = float(rule_score)
    except (TypeError, ValueError):
        s = 0.0
    if s != s:  # NaN
        s = 0.0
    try:
        w = float(weight)
    except (TypeError, ValueError):
        w = 1.0
    if w != w or w <= 0:
        w = 1.0
    return int(round(_clamp(s * w, 0.0, 100.0)))


def save_weight_table(work: Path, table: dict) -> Path:
    """权重表原子落盘（同目录临时文件 + os.replace）。"""
    path = weights_path(work)
    path.parent.mkdir(parents=True, exist_ok=True)
    import os
    import tempfile
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".weights-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fp:
            json.dump(table, fp, ensure_ascii=False, indent=2)
        os.replace(tmp, path)
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass
    return path


def load_weight_table(work: Path) -> dict | None:
    """读回权重表；缺失/损坏 → None（调用方退回结构先验）。"""
    path = weights_path(work)
    if not path.exists():
        return None
    try:
        with open(path, encoding="utf-8") as fp:
            data = json.load(fp)
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("weights"), dict):
        return None
    return data


def apply_weight_model(work: Path, cfg: dict | None, points: list[dict]) -> dict | None:
    """分析收尾一步：读最新回流 → 拟合权重表 → 落盘 → 就地烘焙钩子点加权分。

    * genre 未指定（auto/空）→ 不加权不落盘，返回 None（与 W5.1 偏置激活口径一致，
      旧工程/旧数据零影响）。
    * 无回流样本 → 默认权重（结构先验）仍然生效：hook_weight = prior、
      hook_score_weighted = rule × prior。
    * 返回拟合摘要（fit_weight_table 产物），供 ai_status.json 如实记录。
    只处理钩子点；高光点不加权（评分语义不同）。
    """
    genre = ""
    if isinstance(cfg, dict):
        raw = cfg.get("genre")
        if isinstance(raw, str):
            genre = raw.strip()
    if not genre or genre.lower() == "auto":
        return None

    perf_rows = load_perf_rows(work)
    samples = collect_samples(points or [], perf_rows)
    table = fit_weight_table(genre, samples)
    weights = table["weights"]
    for point in points or []:
        if not isinstance(point, dict) or point.get("type") != "hook":
            continue
        hook_type = point.get("hook_type")
        if hook_type not in HOOK_TYPES:
            continue
        weight = weights.get(hook_type)
        if weight is None:
            continue
        point["hook_weight"] = weight
        point["hook_score_weighted"] = weighted_hook_score(point.get("hook_score"), weight)
    save_weight_table(work, table)
    return table
