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
import math
import os
import re
import socket
import sys
import time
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

# W5.2 评分模型数据化:分析收尾从最新回流拟合「题材×钩子类型」权重并烘焙加权分。
try:
    from weight_model import apply_weight_model
except ImportError:  # 打包态/脚本直跑兜底:同目录加入 path 再试
    _HERE = os.path.dirname(os.path.abspath(__file__))
    if _HERE not in sys.path:
        sys.path.insert(0, _HERE)
    from weight_model import apply_weight_model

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

# ---- v2.0 W2.2 钩子链:五类枚举 + 0-100 强度分 + 一句话理由 ----
HOOK_TYPE_ENUM = ("conflict", "reversal", "suspense", "emotion", "spectacle")
HOOK_TYPE_LABEL = {
    "conflict": "冲突", "reversal": "反转", "suspense": "悬念",
    "emotion": "情绪", "spectacle": "名场面",
}
# 旧自由文本/中文标签 → 枚举(兼容历史 ai_highlight.json 与模型自由发挥)
HOOK_FREE_TEXT_MAP = {
    "冲突": "conflict", "冲突断点": "conflict", "冲突反转": "conflict",
    "反转": "reversal", "反转前": "reversal", "反转前一刻": "reversal",
    "悬念": "suspense", "悬念断点": "suspense", "身份悬念": "suspense",
    "情绪": "emotion", "情绪爆点": "emotion", "情绪断点": "emotion",
    "名场面": "spectacle", "场面": "spectacle",
}
CONFLICT_WORDS = ("凭什么", "开除", "滚", "配吗", "打脸", "破产", "跪", "道歉",
                  "你敢", "废物", "滚出", "威胁", "完了")
REVERSAL_WORDS = ("原来", "其实", "才是", "真相", "揭穿", "竟然是", "反转",
                  "没想到", "身份", "总裁", "董事长", "秘密")
SUSPENSE_WORDS = ("等等", "别走", "还没完", "且听", "下集", "门开了", "电话响",
                  "突然", "就在这时", "谁知", "来不及", "你猜", "刚要走")
EMOTION_WORDS = ("对不起", "原谅", "恨", "我爱你", "哭", "眼泪", "后悔",
                 "心疼", "难过", "舍不得", "别哭")
SPECTACLE_WORDS = ("爆炸", "车祸", "跳楼", "血", "杀", "救人", "救护车",
                   "大火", "跳", "摔", "婚礼", "枪")
HOOK_REASON_TEXT = {
    "conflict": "台词含正面冲突/施压表达，适合做冲突断点",
    "reversal": "台词指向身份或信息反转，适合在揭晓前切断",
    "suspense": "台词留有未说完的悬念，适合切断留钩",
    "emotion": "台词情绪浓度高，适合做情绪断点",
    "spectacle": "台词指向强动作/名场面，适合做画面钩子",
}

# W4.5 成本埋点:最近一次模型调用的真实 usage(token);批间累计进 ai_status.json
LAST_USAGE: dict = {"model": "", "prompt_tokens": None, "completion_tokens": None}

SYSTEM_PROMPT = """你是短剧投流素材剪辑顾问。用户给你一批台词稿，每行格式：
[句ID] 第E集 | 台词
你的任务是找出适合做成片开头的「高光」和适合切断留悬念的「钩子」。
只输出 JSON，不要解释、不要 Markdown 代码块。"""

USER_TEMPLATE = """请分析以下台词，输出严格 JSON：

{"points":[
  {"sub_index":12,"type":"highlight","score":0.92,"confidence":0.86,
   "description":"一句画面描述","content":"标题式开场短句","tag":"冲突反转",
   "narration_candidates":["开场旁白1","开场旁白2","开场旁白3"]},
  {"sub_index":87,"type":"hook","score":0.88,"confidence":0.81,
   "hook_type":"suspense","hook_score":86,"reason":"在真相揭晓前一刻切断留钩",
   "end_point_reason":"为什么适合在这里断"}
]}

规则：
1. highlight = 冲突反转、打脸逆袭、身份揭露、情绪爆点；hook = 话没说完、真相将揭、反转前一刻。
2. sub_index 必须是上面台词里出现过的句ID，严禁编造，也【严禁输出任何时间码】。
3. score 取 0–1 小数；description 用中文，不超过 40 字。
__HIGHLIGHT_RULE__
__HOOK_RULE__
__NARRATION_RULE__
4. 每批最多挑 12 个 highlight 与 4 个 hook，宁缺毋滥。
5. 每个 hook 必须给 hook_type（五选一：conflict=冲突 / reversal=反转 / suspense=悬念 /
   emotion=情绪 / spectacle=名场面）、hook_score（0–100 整数，钩子强度）、
   reason（≤40 字，为什么在这里断）。
6. confidence 取 0–1 数值，表示模型对这个点判断的自评置信度，不是统计校准概率，也不要复制 score；不知道时可省略。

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


def _prefer_ipv4() -> None:
    """本机 IPv6 路由常为「配了地址但不通」，对双栈域名会先试 v6 再超时几十秒。
    这里把解析收窄到 A 记录：v4 可达时直接连，v6-only 环境再回退默认行为。"""
    if os.environ.get("MUXI_LLM_IPV4_ONLY") == "0":
        return
    if not hasattr(socket, "getaddrinfo"):
        return
    _orig_getaddrinfo = socket.getaddrinfo

    def _v4_only(*args, **kwargs):
        try:
            results = _orig_getaddrinfo(*args, **kwargs)
        except (socket.gaierror, OSError):
            return []
        v4 = [r for r in results if r[0] == socket.AF_INET]
        return v4 or results

    socket.getaddrinfo = _v4_only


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
    headers = {"Content-Type": "application/json",
               # Cloudflare 前置的中转站会拦无 UA 的 urllib 流量(403/1010)，带个常规 UA
               "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"}
    if key:
        headers["Authorization"] = "Bearer " + key
    _prefer_ipv4()
    timeout = max(10, int(float(cfg.get("llmTimeoutMs") or 600000)) / 1000.0)
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        body = json.loads(resp.read().decode("utf-8", errors="replace"))
    # W4.5 成本埋点:真实 usage(token 数)挂到模块级,主流程按批累计后落账
    usage = body.get("usage") if isinstance(body, dict) else None
    if isinstance(usage, dict):
        LAST_USAGE["model"] = model
        LAST_USAGE["prompt_tokens"] = usage.get("prompt_tokens")
        LAST_USAGE["completion_tokens"] = usage.get("completion_tokens")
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


def call_api_with_retry(cfg: dict, system: str, user: str) -> dict:
    """W2.2 解析容错:坏 JSON 重试 1 次(第一次带 response_format,重试去掉),
    两次都失败抛 RuntimeError,由批次循环回退规则候选。其余异常直接上抛。"""
    try:
        return call_api(cfg, system, user, json_format=True)
    except Exception as first_error:
        try:
            return call_api(cfg, system, user, json_format=False)
        except Exception as second_error:
            raise RuntimeError("%s；重试仍失败：%s"
                               % (str(first_error)[:100], str(second_error)[:100]))


def normalize_hook_type(value) -> str | None:
    """模型/落盘的 hook_type → 枚举;无法识别返回 None(由文本分类兜底)。"""
    if not isinstance(value, str):
        return None
    v = value.strip().lower()
    if v in HOOK_TYPE_ENUM:
        return v
    mapped = HOOK_FREE_TEXT_MAP.get(value.strip()) or HOOK_FREE_TEXT_MAP.get(v)
    if mapped:
        return mapped
    for enum_v in HOOK_TYPE_ENUM:
        if enum_v in v:
            return enum_v
    return None


def hook_score_of(raw_score, base_score=None) -> int:
    """hook_score 归一:0-100 直接用;0-1 小数放大;越界收敛;非法从 score(0-1)推导。"""
    try:
        s = float(raw_score)
    except (TypeError, ValueError):
        s = None
    if s is None or s != s:  # NaN
        s = float(base_score) if base_score is not None else 0.0
    if 0 <= s <= 1:
        s *= 100.0
    return int(round(max(0.0, min(100.0, s))))


def classify_hook(text: str) -> tuple[str, int, str]:
    """事件链文本 → (枚举钩子类型, 0-100 强度分, 一句话理由)。规则版兜底。"""
    t = text or ""
    hits = {
        "conflict": sum(1 for w in CONFLICT_WORDS if w in t),
        "reversal": sum(1 for w in REVERSAL_WORDS if w in t),
        "suspense": sum(1 for w in SUSPENSE_WORDS if w in t),
        "emotion": sum(1 for w in EMOTION_WORDS if w in t),
        "spectacle": sum(1 for w in SPECTACLE_WORDS if w in t),
    }
    if sum(hits.values()) == 0:
        # 无特征词:按标点情绪给低档悬念兜底,不空转
        emo = 1 if EMOTION_RE.search(t) else 0
        return "suspense", 40 + emo * 10, "未命中特征词，按悬念断点保守兜底"
    best = max(hits.items(), key=lambda kv: (kv[1], kv[0] == "suspense"))
    htype = best[0]
    # 命中词数 ×25 + 情绪标点 ×10,封顶 95(规则分不冒充满分)
    score = min(95, best[1] * 25 + (10 if EMOTION_RE.search(t) else 0) + 40)
    return htype, score, HOOK_REASON_TEXT[htype]


def normalize_confidence(value) -> float | None:
    """模型自评置信度：只接受有限数值；缺省/非法值不由规则或 score 代填。"""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value):
        return None
    return max(0.0, min(1.0, float(value)))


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
        confidence = normalize_confidence(item.get("confidence"))
        if confidence is not None:
            point["confidence"] = confidence
        if ptype == "hook":
            point["end_point_reason"] = str(item.get("end_point_reason") or "")[:80]
            # W2.2 钩子链:类型枚举化(模型自由文本→映射,识别不了用台词文本兜底分类),
            # 强度分 0-100(兼容 0-1 小数),理由落盘——「为什么选它」的数据源
            enum_type = normalize_hook_type(item.get("hook_type"))
            reason = str(item.get("reason") or "")[:60]
            if enum_type is None:
                enum_type, text_score, text_reason = classify_hook(row["text"])
                point["hook_score"] = hook_score_of(item.get("hook_score"), score)
                if not reason:
                    reason = text_reason
            else:
                point["hook_score"] = hook_score_of(item.get("hook_score"), score)
            point["hook_type"] = enum_type
            point["reason"] = reason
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
        htype, hscore, reason = classify_hook(r["text"])
        out.append({
            "point_id": "hk_rule_%d" % r["idx"], "episode": r["episode"], "sub_index": r["idx"],
            "start_ms": int(round(r["a_abs"] * 1000)), "end_ms": int(round(r["b_abs"] * 1000)),
            "type": "hook", "score": round(min(0.85, 0.3 + k * 0.08), 2),
            "description": r["text"][:60], "content": "", "tag": "规则候选",
            "end_point_reason": reason,
            "hook_type": htype, "hook_score": hscore, "reason": reason,
            "source": "manual",
        })
    return out


def write_outputs(work: Path, points: list[dict], cfg: dict, status: dict, prompt_hash: str,
                  usage: dict | None = None) -> None:
    provider = "%s/%s" % (cfg.get("llmProvider", "api"), cfg.get("llmModel") or "rule")
    # W5.2 评分模型数据化:落盘前从最新回流拟合「题材×钩子类型」权重并烘焙
    # hook_weight / hook_score_weighted 进钩子点;拟合摘要随 ai_status.json 如实记录。
    # genre 未指定/拟合异常 → 不加权(旧产物形状零影响),产线不因权重失败中断。
    try:
        weight_table = apply_weight_model(work, cfg, points)
    except Exception as exc:  # 权重是增强项,失败只记录不阻断
        weight_table = None
        status = {**status, "warnings": list(status.get("warnings") or [])
                  + ["权重拟合失败(不影响评分): %s" % str(exc)[:120]]}
    if weight_table is not None:
        status = {**status, "weights": {
            "key": weight_table["key"],
            "genre": weight_table["genre"],
            "samples": weight_table["samples"],
            "fitted": True,
            "weights": weight_table["weights"],
        }}
    with open(work / "ai_highlight.json", "w", encoding="utf-8") as fp:
        json.dump({"provider_id": provider, "prompt_hash": prompt_hash, "points": points},
                  fp, ensure_ascii=False, indent=2)
    items = [{"point_id": p["point_id"], "text": p.get("assigned_narration", "")}
             for p in points if p.get("assigned_narration")]
    with open(work / "ai_narration.json", "w", encoding="utf-8") as fp:
        json.dump({"style_id": cfg.get("narrationStyle", "悬念版"), "items": items},
                  fp, ensure_ascii=False, indent=2)
    if usage:
        status = {**status, **usage}
    with open(work / "ai_status.json", "w", encoding="utf-8") as fp:
        json.dump(status, fp, ensure_ascii=False, indent=2)


def usage_stats(batches_called: int, elapsed_ms: int) -> dict:
    """W4.5:本次分析的 token/耗时账(真实 usage 优先;模型没回 usage 就按
    字符数保守估算,成本侧宁可有据可依也不空转)。"""
    prompt_tokens = 0
    completion_tokens = 0
    if isinstance(LAST_USAGE.get("prompt_tokens"), (int, float)) and LAST_USAGE["prompt_tokens"] >= 0:
        prompt_tokens = int(LAST_USAGE["prompt_tokens"])
    if isinstance(LAST_USAGE.get("completion_tokens"), (int, float)) and LAST_USAGE["completion_tokens"] >= 0:
        completion_tokens = int(LAST_USAGE["completion_tokens"])
    return {
        "usage_model": LAST_USAGE.get("model") or "",
        "usage_prompt_tokens": prompt_tokens,
        "usage_completion_tokens": completion_tokens,
        "usage_duration_ms": max(0, int(elapsed_ms)),
        "usage_batches": max(0, int(batches_called)),
    }


def emit_progress(batch_index: int, batches_total: int, batches_cached: int) -> None:
    """批次级进度 → stdout 一行 JSON（进度协议 §desktop:progress）。
    主进程逐行解析后转 desktop:progress(task='ai-analyze') 推给渲染层；
    解析失败只当普通日志，不影响分析本身。"""
    done = max(0, batch_index - 1 + batches_cached)  # 缓存命中批也算已完成；起跑报 0
    total = max(1, int(batches_total))
    percent = int(round(100.0 * min(done, total) / total))
    print(json.dumps({
        "progress": "ai-analyze", "phase": "run",
        "percent": percent, "current": batch_index, "total": total,
        "cached": int(batches_cached),
    }), flush=True)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="AI 高光/钩子/旁白识别")
    ap.add_argument("--work", required=True)
    ap.add_argument("--config", default="")
    args = ap.parse_args(argv)
    usage_t0 = time.monotonic()  # W4.5:整个分析步的耗时(含所有批)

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
    emit_progress(0, batches_total, 0)  # 起跑即报 0/total，UI 立刻有「总共多少批」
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
    fallback_points: list[dict] = []  # 失败批的集回退规则候选(钩子链兜底)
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
                emit_progress(i, batches_total, batches_cached)
                continue
            except (OSError, ValueError):
                pass
        try:
            raw = call_api_with_retry(cfg, sys_msg, user_msg)
            pts = points_from_model(raw.get("points") if isinstance(raw, dict) else raw, rows, cfg)
            collected.extend(pts)
            used = True
            batches_called += 1
            emit_progress(i, batches_total, batches_cached)
            try:
                with open(cache_path, "w", encoding="utf-8") as fp:
                    json.dump({"points": pts}, fp, ensure_ascii=False)
            except OSError:
                warnings.append("本地缓存写入失败（不影响本次结果）")
        except Exception as exc:  # 单批失败不影响其它批:该批的集回退规则候选,不空手
            failures.append("第 %d/%d 批：%s" % (i, len(batches), str(exc)[:160]))
            fallback_points.extend(rule_candidates(batch, cfg))
            emit_progress(i, batches_total, batches_cached)

    stats = {
        "batches_total": batches_total, "batches_cached": batches_cached,
        "batches_called": batches_called, "episodes": all_episodes,
    }
    usage = usage_stats(batches_called, (time.monotonic() - usage_t0) * 1000)
    if failures:
        warnings.extend(failures)
    if not collected and not used:
        points = rule_candidates(rows, cfg)
        write_outputs(work, points, cfg, {
            "used": False, "cache_hit": False, "warnings": warnings,
            "reason": "未使用 LLM（%s），已回退本地规则候选；可在设置中填接口地址、模型名与 API Key 后重试。"
                      % (failures[0] if failures else "模型未返回候选"),
            **stats,
        }, prompt_hash, usage)
        return 0

    # 失败批的规则候选并入收集集(去重逻辑同下:同 point_id 保留分高者)
    collected.extend(fallback_points)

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
    }, prompt_hash, usage)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # 兜底：任何异常都不阻断产线
        print("llm_hooks: %s" % exc, file=sys.stderr)
        sys.exit(0)
