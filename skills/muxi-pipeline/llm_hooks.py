# -*- coding: utf-8 -*-
"""AI 高光 / 钩子 / 高光旁白：本地台词表 → 可插拔大模型 → 结构化标记点。

设计口径（05 方案 §5.2–§5.4、§5.9）：
  * 只把【台词文本 + 句 ID + 策略】发给模型；不发视频/音频/图片/路径/剧名。
  * 模型严禁输出时间码；时间码一律回查 subs_abs.tsv 的 a_abs / b_abs 实测值。
  * 默认走大模型 API（OpenAI 兼容 /chat/completions），Ollama 只是另一个端点。
  * Key 只从环境变量 MUXI_LLM_API_KEY 读，绝不写入任何落盘文件。
  * 未配置 / 超时 / 结构非法 → 回退【本地规则候选】并如实标注 used=false，不阻断产线。

产物（workDir 下）：
  ai_highlight.json   {provider_id, prompt_hash, points:[...]}
  ai_narration.json   {style_id, items:[{point_id,text}]}
  ai_status.json      {used, cache_hit, reason, warnings[], batches_total,
                       batches_cached, batches_called, episodes[]}

纯标准库（urllib），不引入第三方依赖；始终 exit 0，产线永不因 AI 失败而中断。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

FALLBACK_CONFIG = {
    "llmEnabled": True,
    "llmProvider": "api",
    "llmBaseUrl": "https://api.openai.com/v1",
    "llmModel": "",
    "llmTimeoutMs": 600000,
    "llmBatchEpisodes": 8,
    "withNarration": True,
    "narrationStyle": "悬念版",
    "narrationCandidates": 3,
    "customHighlightAspects": "",
    "customHookAspects": "",
    "customQuantity": 20,
    "language": "auto",
}

HIGHLIGHT_WORDS = (
    "竟然", "居然", "原来", "真相", "身份", "总裁", "董事长", "打脸", "不可能",
    "凭什么", "开除", "收购", "破产", "跪", "道歉", "揭穿", "反转", "后悔",
    "震惊", "宣布", "其实", "才是", "终于", "滚", "配吗", "你以为", "证据",
)
HOOK_WORDS = (
    "等等", "住手", "别", "还没完", "明天", "是谁", "怎么可能", "不要走",
    "没想到", "竟然是", "且听", "下集", "等着", "你猜", "来不及", "突然",
    "就在这时", "谁知", "门开了", "电话响",
)
EMOTION_RE = re.compile(r"[!?！？]")

SYSTEM_PROMPT = """你是短剧投流素材剪辑顾问。用户给你一批台词稿，每行格式：
[句ID] 第E集 | 台词
你的任务是找出适合做成片开头的「高光」和适合切断留悬念的「钩子」。
只输出 JSON，不要解释、不要 Markdown 代码块。"""

USER_TEMPLATE = """请分析以下台词，输出严格 JSON：

{"points":[
  {"sub_index":12,"type":"highlight","score":0.92,
   "description":"一句画面描述","content":"标题式开场短句","tag":"冲突反转",
   "narration_candidates":["开场旁白1","开场旁白2","开场旁白3"]},
  {"sub_index":87,"type":"hook","score":0.88,
   "end_point_reason":"为什么适合在这里断","hook_type":"身份悬念"}
]}

规则：
1. highlight = 冲突反转、打脸逆袭、身份揭露、情绪爆点；hook = 话没说完、真相将揭、反转前一刻。
2. sub_index 必须是上面台词里出现过的句ID，严禁编造，也【严禁输出任何时间码】。
3. score 取 0–1 小数；description 用中文，不超过 40 字。
__HIGHLIGHT_RULE__
__HOOK_RULE__
__NARRATION_RULE__
4. 每批最多挑 12 个 highlight 与 4 个 hook，宁缺毋滥。

台词：
__LINES__
"""


def load_config(config_path: Path, work: Path) -> dict:
    cfg = dict(FALLBACK_CONFIG)
    source = config_path if config_path and config_path.exists() else work / "project.json"
    if source and Path(source).exists():
        try:
            with open(source, encoding="utf-8") as fp:
                cfg.update(json.load(fp) or {})
        except (OSError, ValueError):
            pass
    return cfg


def load_subs(path: Path) -> list[dict]:
    """subs_abs.tsv：n a b a_abs b_abs text（制表符，首行表头）。"""
    if not path.exists():
        return []
    rows: list[dict] = []
    with open(path, encoding="utf-8", errors="replace") as fp:
        for raw in fp:
            parts = raw.rstrip("\r\n").split("\t")
            if len(parts) < 6 or parts[0] in ("n", "no", "idx"):
                continue
            try:
                text = "\t".join(parts[5:]).strip()
                if len(text) < 2:
                    continue
                rows.append({
                    "idx": len(rows),
                    "episode": int(float(parts[0])),
                    "a_abs": float(parts[3]),
                    "b_abs": float(parts[4]),
                    "text": text,
                })
            except (ValueError, IndexError):
                continue
    return rows


def detect_language(rows: list[dict], configured: str) -> str:
    if configured in ("zh-CN", "en"):
        return configured
    han = sum(len(re.findall(r"[\u4e00-\u9fff]", r["text"])) for r in rows[:200])
    latin = sum(len(re.findall(r"[A-Za-z]", r["text"])) for r in rows[:200])
    return "zh-CN" if not han and not latin or han * 3 >= latin else "en"


def build_batches(rows: list[dict], episodes_per_batch: int) -> list[list[dict]]:
    by_ep: dict[int, list[dict]] = {}
    for r in rows:
        by_ep.setdefault(r["episode"], []).append(r)
    episodes = sorted(by_ep)
    size = max(1, episodes_per_batch)
    batches = []
    for i in range(0, len(episodes), size):
        chunk = []
        for ep in episodes[i:i + size]:
            chunk.extend(by_ep[ep])
        # 单批上限 260 行，避免超出上下文
        for j in range(0, len(chunk), 260):
            part = chunk[j:j + 260]
            if part:
                batches.append(part)
    return batches


def make_prompt(batch: list[dict], cfg: dict) -> tuple[str, str]:
    highlight_rule = "3. 高光侧重：%s" % cfg["customHighlightAspects"] if str(cfg.get("customHighlightAspects") or "").strip() else "3. 高光按通用标准：冲突、反转、爽点、情绪高点。"
    hook_rule = "   钩子侧重：%s" % cfg["customHookAspects"] if str(cfg.get("customHookAspects") or "").strip() else "   钩子按通用标准：悬念、断点、反转前一刻。"
    want = bool(cfg.get("withNarration", True))
    count = max(1, int(float(cfg.get("narrationCandidates") or 3)))
    if want:
        narration_rule = ("   每个 highlight 额外给 %d 条开场旁白候选，风格「%s」，"
                          "15–25 字、标题式、不剧透结局、不带引号。" % (count, cfg.get("narrationStyle", "悬念版")))
    else:
        narration_rule = "   本次不生成旁白，narration_candidates 输出空数组。"
    lines = "\n".join("[%d] 第%d集 | %s" % (r["idx"], r["episode"], r["text"][:120]) for r in batch)
    # 用占位符替换而非 str.format：模板里的 JSON 示例含大量花括号，format 会误解析
    user = (USER_TEMPLATE
            .replace("__HIGHLIGHT_RULE__", highlight_rule)
            .replace("__HOOK_RULE__", hook_rule)
            .replace("__NARRATION_RULE__", narration_rule)
            .replace("__LINES__", lines))
    return SYSTEM_PROMPT, user


def call_api(cfg: dict, system: str, user: str, json_format: bool = True) -> dict:
    base = str(cfg.get("llmBaseUrl") or "").strip().rstrip("/")
    model = str(cfg.get("llmModel") or "").strip()
    key = os.environ.get("MUXI_LLM_API_KEY", "").strip()
    if not base or not model:
        raise RuntimeError("未配置接口地址或模型名")
    if not key and cfg.get("llmProvider") != "ollama":
        raise RuntimeError("未配置 API Key")
    url = base + "/chat/completions"
    payload = {
        "model": model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "temperature": 0.3,
        "stream": False,
    }
    # json_object 在多数 OpenAI 兼容端点可用；不支持时由调用方去掉重试
    if json_format:
        payload["response_format"] = {"type": "json_object"}
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    timeout = max(10, int(float(cfg.get("llmTimeoutMs") or 600000)) / 1000.0)
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        body = json.loads(resp.read().decode("utf-8", errors="replace"))
    content = body["choices"][0]["message"]["content"]
    if isinstance(content, list):
        content = "".join(str(x.get("text", "")) for x in content if isinstance(x, dict))
    return parse_json_content(str(content))


def parse_json_content(text: str) -> dict:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except ValueError:
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 and end > start:
            return json.loads(text[start:end + 1])
        raise ValueError("模型返回不是合法 JSON")


def points_from_model(raw_points: list, rows: list[dict], cfg: dict) -> list[dict]:
    """只信 sub_index；时间码一律回查实测 a_abs/b_abs。"""
    by_idx = {r["idx"]: r for r in rows}
    out = []
    for item in raw_points or []:
        if not isinstance(item, dict):
            continue
        try:
            idx = int(item["sub_index"])
        except (KeyError, TypeError, ValueError):
            continue
        row = by_idx.get(idx)
        if not row:
            continue
        ptype = "hook" if item.get("type") == "hook" else "highlight"
        try:
            score = max(0.0, min(1.0, float(item.get("score") or 0.5)))
        except (TypeError, ValueError):
            score = 0.5
        candidates = item.get("narration_candidates") or []
        if not isinstance(candidates, list):
            candidates = []
        point = {
            "point_id": "%s_%d" % ("hk" if ptype == "hook" else "hp", idx),
            "episode": row["episode"],
            "sub_index": idx,
            "start_ms": int(round(row["a_abs"] * 1000)),
            "end_ms": int(round(row["b_abs"] * 1000)),
            "type": ptype,
            "score": score,
            "description": str(item.get("description") or row["text"])[:80],
            "content": str(item.get("content") or "")[:60],
            "tag": str(item.get("tag") or "")[:30],
            "source": "ai",
        }
        if ptype == "hook":
            point["end_point_reason"] = str(item.get("end_point_reason") or "")[:80]
            point["hook_type"] = str(item.get("hook_type") or "")[:30]
        else:
            point["narration_candidates"] = [str(c)[:60] for c in candidates[:6]]
            picks = point["narration_candidates"]
            point["assigned_narration"] = picks[0] if picks else ""
        out.append(point)
    return out


def rule_candidates(rows: list[dict], cfg: dict) -> list[dict]:
    """未使用 LLM 时的真实本地规则候选（启发式打分，不是演示数据）。"""
    scored = []
    for r in rows:
        text = r["text"]
        h = sum(1 for w in HIGHLIGHT_WORDS if w in text)
        k = sum(1 for w in HOOK_WORDS if w in text)
        emo = min(2, len(EMOTION_RE.findall(text)))
        length = min(1.0, len(text) / 30.0)
        scored.append((r, h * 2 + emo * 0.6 + length, k * 2 + emo * 0.5 + length * 0.5, h, k))
    target = max(1, int(float(cfg.get("customQuantity") or 20)))
    hi_n = max(3, min(20, target))
    hk_n = max(1, min(8, target // 4))

    highs = sorted(scored, key=lambda x: (-x[1], x[0]["a_abs"]))[:hi_n]
    hooks = sorted(scored, key=lambda x: (-x[2], x[0]["a_abs"]))[:hk_n]
    out = []
    for r, s, _k, h_hits, _ in highs:
        if h_hits == 0 and s < 1.0:
            continue
        desc = r["text"][:60]
        base = re.sub(r"[，。！？、,.!?…\s]", "", desc)[:18]
        cands = [
            ("%s，谁能想到" % base)[:25],
            ("一句%s，局面彻底翻了" % base)[:25],
            ("真相就藏在这句「%s」里" % base)[:25],
        ] if cfg.get("withNarration", True) else []
        out.append({
            "point_id": "hp_rule_%d" % r["idx"], "episode": r["episode"], "sub_index": r["idx"],
            "start_ms": int(round(r["a_abs"] * 1000)), "end_ms": int(round(r["b_abs"] * 1000)),
            "type": "highlight", "score": round(min(0.85, 0.3 + s * 0.08), 2),
            "description": desc, "content": base, "tag": "规则候选",
            "narration_candidates": cands[:max(1, int(float(cfg.get("narrationCandidates") or 3)))],
            "assigned_narration": cands[0] if cands else "", "source": "manual",
        })
    for r, _s, k, _h, k_hits in hooks:
        if k_hits == 0 and k < 1.0:
            continue
        out.append({
            "point_id": "hk_rule_%d" % r["idx"], "episode": r["episode"], "sub_index": r["idx"],
            "start_ms": int(round(r["a_abs"] * 1000)), "end_ms": int(round(r["b_abs"] * 1000)),
            "type": "hook", "score": round(min(0.85, 0.3 + k * 0.08), 2),
            "description": r["text"][:60], "content": "", "tag": "规则候选",
            "end_point_reason": "台词含悬念/打断词，适合在此切断留钩子",
            "hook_type": "悬念断点", "source": "manual",
        })
    return out


def write_outputs(work: Path, points: list[dict], cfg: dict, status: dict, prompt_hash: str) -> None:
    provider = "%s/%s" % (cfg.get("llmProvider", "api"), cfg.get("llmModel") or "rule")
    with open(work / "ai_highlight.json", "w", encoding="utf-8") as fp:
        json.dump({"provider_id": provider, "prompt_hash": prompt_hash, "points": points},
                  fp, ensure_ascii=False, indent=2)
    items = [{"point_id": p["point_id"], "text": p.get("assigned_narration", "")}
             for p in points if p.get("assigned_narration")]
    with open(work / "ai_narration.json", "w", encoding="utf-8") as fp:
        json.dump({"style_id": cfg.get("narrationStyle", "悬念版"), "items": items},
                  fp, ensure_ascii=False, indent=2)
    with open(work / "ai_status.json", "w", encoding="utf-8") as fp:
        json.dump(status, fp, ensure_ascii=False, indent=2)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="AI 高光/钩子/旁白识别")
    ap.add_argument("--work", required=True)
    ap.add_argument("--config", default="")
    args = ap.parse_args(argv)

    work = Path(args.work).resolve()
    work.mkdir(parents=True, exist_ok=True)
    cfg = load_config(Path(args.config) if args.config else None, work)
    subs_path = work / "subs_abs.tsv"
    rows = load_subs(subs_path)
    if not rows:
        write_outputs(work, [], cfg, {
            "used": False, "cache_hit": False,
            "reason": "subs_abs.tsv 不存在或无有效台词，请先运行 OCR 与 merge 步骤。",
            "warnings": ["无台词数据"],
            "batches_total": 0, "batches_cached": 0, "batches_called": 0, "episodes": [],
        }, "")
        return 0

    language = detect_language(rows, str(cfg.get("language") or "auto"))
    episodes_per_batch = max(1, int(float(cfg.get("llmBatchEpisodes") or 8)))
    batches = build_batches(rows, episodes_per_batch)
    system, sample_user = make_prompt(batches[0], cfg)
    # 整份策略指纹：台词指纹下沉到每批 batch_md5，改一句台词只失效该批，改策略才全批失效。
    digest_src = json.dumps({
        k: cfg.get(k) for k in sorted(FALLBACK_CONFIG)
    }, ensure_ascii=False, sort_keys=True, default=str).encode("utf-8") + system.encode("utf-8")
    prompt_hash = hashlib.sha256(digest_src).hexdigest()[:16]
    cache_dir = work / "ai_cache"

    batches_total = len(batches)
    all_episodes = sorted({r["episode"] for r in rows})
    warnings: list[str] = []
    if not bool(cfg.get("llmEnabled", True)):
        points = rule_candidates(rows, cfg)
        write_outputs(work, points, cfg, {
            "used": False, "cache_hit": False, "warnings": warnings,
            "reason": "设置中已关闭 AI 语义分析，使用本地规则候选（未调用模型）。",
            "batches_total": batches_total, "batches_cached": 0,
            "batches_called": 0, "episodes": all_episodes,
        }, prompt_hash)
        return 0

    try:
        cache_dir.mkdir(parents=True, exist_ok=True)
    except OSError:
        pass

    collected: list[dict] = []
    failures: list[str] = []
    used = False
    batches_cached = 0
    batches_called = 0
    for i, batch in enumerate(batches, 1):
        sys_msg, user_msg = make_prompt(batch, cfg)
        lines = "\n".join("[%d] 第%d集 | %s" % (r["idx"], r["episode"], r["text"][:120]) for r in batch)
        batch_md5 = hashlib.md5((lines + sys_msg).encode("utf-8")).hexdigest()
        cache_path = cache_dir / ("batch_%s_%s.json" % (prompt_hash, batch_md5))
        if cache_path.exists():
            try:
                with open(cache_path, encoding="utf-8") as fp:
                    cached_points = (json.load(fp) or {}).get("points") or []
                collected.extend(cached_points)
                used = True
                batches_cached += 1
                continue
            except (OSError, ValueError):
                pass
        try:
            try:
                raw = call_api(cfg, sys_msg, user_msg, json_format=True)
            except Exception as first_error:
                # 部分端点不支持 response_format，去掉该字段再试一次
                try:
                    raw = call_api(cfg, sys_msg, user_msg, json_format=False)
                except Exception as second_error:
                    raise RuntimeError("%s；去掉 response_format 重试仍失败：%s"
                                       % (str(first_error)[:100], str(second_error)[:100]))
            pts = points_from_model(raw.get("points") if isinstance(raw, dict) else raw, rows, cfg)
            collected.extend(pts)
            used = True
            batches_called += 1
            try:
                with open(cache_path, "w", encoding="utf-8") as fp:
                    json.dump({"points": pts}, fp, ensure_ascii=False)
            except OSError:
                warnings.append("本地缓存写入失败（不影响本次结果）")
        except Exception as exc:  # 单批失败不影响其它批，最终如实汇总
            failures.append("第 %d/%d 批：%s" % (i, len(batches), str(exc)[:160]))

    stats = {
        "batches_total": batches_total, "batches_cached": batches_cached,
        "batches_called": batches_called, "episodes": all_episodes,
    }
    if failures:
        warnings.extend(failures)
    if not collected and not used:
        points = rule_candidates(rows, cfg)
        write_outputs(work, points, cfg, {
            "used": False, "cache_hit": False, "warnings": warnings,
            "reason": "未使用 LLM（%s），已回退本地规则候选；可在设置中填接口地址、模型名与 API Key 后重试。"
                      % (failures[0] if failures else "模型未返回候选"),
            **stats,
        }, prompt_hash)
        return 0

    # 去重：同 point_id 保留分高者
    best: dict[str, dict] = {}
    for p in collected:
        old = best.get(p["point_id"])
        if not old or p["score"] > old["score"]:
            best[p["point_id"]] = p
    points = sorted(best.values(), key=lambda p: p["start_ms"])

    cache_hit = batches_cached == batches_total and batches_total > 0
    if cache_hit:
        reason = "命中本地缓存，复用 %d 批缓存，本次 0 次模型调用。" % batches_cached
    elif batches_cached > 0:
        reason = "复用 %d 批缓存，新分析 %d 批" % (batches_cached, batches_called)
    else:
        reason = "分析完成：%d 个标记点，语言 %s，%d 批。" % (len(points), language, len(batches))
    if failures:
        reason += " 其中 %d 批失败，已保留成功批次。" % len(failures)
    write_outputs(work, points, cfg, {
        "used": used, "cache_hit": cache_hit, "reason": reason, "warnings": warnings,
        **stats,
    }, prompt_hash)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # 兜底：任何异常都不阻断产线
        print("llm_hooks: %s" % exc, file=sys.stderr)
        sys.exit(0)
