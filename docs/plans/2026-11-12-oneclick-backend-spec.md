# 一键成片 · 非 UI 功能层 设计规格与实施计划

> 日期：2026-11-12　状态：**规格已冻结并开工**（用户授权原话：「你可以先实现功能，我打算全面升级ui，所以不动手做ui,先把UI计划写好就行」）
> 方法：Superpowers（头脑风暴 → 设计文档 → 实施计划 → RED/GREEN → 两段式评审 → 收尾）
> 配套：`2026-11-12-ui-upgrade-plan.md`（UI 升级计划，本轮只写文档、不落任何 UI 代码）
> 隔离说明：仓库含 `rea/`（7557 文件）与打包产物，体积 1GB+，本轮不新建 git worktree、不提交；在当前分支逐文件改动，靠 298+208 单测守护。

---

## 1. 目标与边界

把「对标魔剪」计划里**不依赖 UI 决策**的能力先做完，让将来全面升级 UI 时只需消费现成的数据契约，不必回头改主进程 / 产线。

本轮交付 4 个能力（F1–F4），全部在 `app/electron/**`（CJS）与 `skills/muxi-pipeline/**`（Python）：

| 编号 | 能力 | 为什么现在做 |
|---|---|---|
| F1 | 点级标记存储 + 点级 IPC | 未来时间轴打点必须「改一个点」，现有 `ai-points-set` 整份覆盖会冲掉别的点与元数据 |
| F2 | 增量分析（按批缓存） | 现有缓存是整份 `subs_abs.tsv` md5；只要台词表变一行，全剧重新调模型、重复烧 token |
| F3 | 素材打标聚合 API | 魔剪的网格打标卡（集号/时长/高光N/钩子M）需要一份聚合数据，现在 UI 得自己拼 |
| F4 | 组合预估临时参数覆盖 | 现在改参数必须先落盘保存才重算；未来 UI「随调随变」需要不落盘的 override |

**明确不做**：任何 `.tsx` / `.css` / `theme.json` / 页面路由 / 组件；OCR 分片数进 schema（会自动在设置页渲染新控件，属于 UI 变更，留给升级时一起做）；MP4 直出；云 / 上传原片 / 自建后端 / TTS。

---

## 2. 现状事实（代码核实，非推测）

- `skills/muxi-pipeline/run_pipeline.py:337,343` **已经**在产线内串了 `llm_hooks.py` 与 `combo_planner.py --plan`。所以「一次调用跑完探测→OCR→AI 标记→组合→建稿」的编排已存在，**不新增编排 IPC**（YAGNI）。
- `llm_hooks.py:354` 缓存键 = `md5(str(subs_path)) + prompt_hash`；`subs_path` 是固定路径，台词表内容虽进了 `digest_src`，但缓存是**整份**，没有「只跑未命中批」的概念。`ai_status.json` 只有 `used/cache_hit/reason/warnings`。
- `app/electron/lib/ipc/project-routes.cjs:281-305` 的 `ai-points-set` 接收整份 `points` 后整体重写 `ai_highlight.json` 与 `ai_narration.json`。
- `combo_planner.py:283-310` 只从落盘 `project.json` 读配置；`project-routes.cjs:307` 的 `combo-estimate` 不接受任何参数。
- 测试基线：主进程 298 pass / Python 208 OK / `tsc --noEmit` 0 错 / rspack build exit 0。

---

## 3. 替代方案与取舍（4 组）

| 议题 | 方案 A | 方案 B（选中） | 取舍 |
|---|---|---|---|
| 增量分析 | 保留整份缓存，加「强制重跑」按钮 | **按批缓存**：每批台词内容+prompt 做指纹，逐批命中 | B 稍复杂，但改一句台词不再全剧重算；且天然给出「已分析 N/M 批」进度 |
| 点级编辑 | 继续整份覆盖，UI 自己维护数组 | **新增 upsert/delete 纯函数 + 两个 IPC**，旧 `ai-points-set` 保留兼容 | B 不破坏现有抽屉，未来打点 UI 直接调点级接口 |
| 一键编排 | 新增 `desktop:oneclick-run` 串两次产线 | **复用现有 `desktop:pipeline-run`** | 产线已内嵌 AI 步骤，A 是重复造轮子，还会引入「跑两遍」的新坑 |
| 实时预估 | 改参数先 `setProjectConfig` 落盘再重算 | **`--override <json>` 临时覆盖，不落盘** | B 不产生配置写入副作用，滑块拖动时可以防抖调用 |

---

## 4. 数据契约（冻结）

### F1 点级标记
- 新增纯模块 `app/electron/lib/point-store.cjs`：`normalizePoint(raw)` / `upsertPoint(doc, point)` / `removePoint(doc, pointId)` / `nextPointId(doc, type)`。
- `normalizePoint` 保证字段：`point_id`（缺省生成 `hp_/hk_` 前缀 + 稳定序号）、`episode`、`start_ms`、`end_ms`、`type ∈ {highlight,hook}`、`score`、`description`、`source`（`ai` / `manual`）、`is_ai`；手动点默认 `source:'manual', is_ai:false`；其余已知字段（`content/tag/narration_candidates/assigned_narration/end_point_reason/hook_type`）原样保留。
- `upsertPoint` / `removePoint` **不改** `doc.provider_id` / `doc.prompt_hash`，返回新文档（纯函数，不写盘）。
- 新增 IPC：`desktop:ai-points-upsert`(`point`) → `{ok, pointId, points}`；`desktop:ai-points-delete`(`pointId`) → `{ok, removed, points}`。两者都同步刷新 `ai_narration.json`（沿用现有规则）。

### F2 增量分析
- 缓存目录 `work/ai_cache/`，文件名 `batch_<prompt_hash>_<batch_md5>.json`；`batch_md5 = md5(该批台词行 + system prompt)`，策略或台词变化自然失效。
- `ai_status.json` 新增：`batches_total`、`batches_cached`、`batches_called`、`episodes`（本次覆盖集号数组）。
- `cache_hit` 语义：**全部批命中**才为 `true`；部分命中为 `false` 但 `batches_cached > 0`，`reason` 写「复用 N 批缓存，新分析 M 批」。
- 不变：`llmEnabled=false` 走规则候选、单批失败不阻断、全失败回退规则候选并如实标「未使用 LLM」、`provider_id`/`prompt_hash` 落盘。
- `desktop:ai-analyze` 返回体增加 `batchesTotal / batchesCached / batchesCalled / episodes`（旧字段不动）。

### F3 素材打标聚合
- 新增纯模块 `app/electron/lib/material-tags.cjs`：`buildMaterialTags(subsRows, points, probeMap = {})`。
- 输出：`{ episodes: [{ episode, durationSec|null, highlightCount, hookCount, pointCount, points: [{point_id,type,start_ms,end_ms,score}] }], totalPoints }`。
- `durationSec` 只取 `probeMap[episode].durationSec`；**没有就给 null，不估算、不造假**。
- 新增 IPC `desktop:material-tags` → `{ok, episodes, totalPoints, generatedAt}`；缺 `subs_abs.tsv` 时 `{ok:false, reason}`。

### F4 组合预估临时覆盖
- `combo_planner.py` 新增 `--override <json字符串>`，只接受白名单键：
  `timelineCount, customQuantity, quantityMode, minTotal, maxTotal, headRangeEpisodes, headSharePct, openPerHead, endMatch, avoidSimilar, firstEpisodeExtra`。
  未知键 / 非法值忽略并写入 `warnings`；`quantityMode`、`endMatch` 走枚举校验（不抛、不落盘）。
  **评审修正**：`preferMode` 不参与 `build_combos`，从白名单移除并明确提示（避免「改了没反应」的假生效）；`timelineCount` 映射为 `customQuantity` + `quantityMode=custom`，让 UI 的「成片数量」滑块真的影响预估。
- `desktop:combo-estimate` 接受可选 `{ overrides?: object }`，透传 `--override`；**不调用 `setProjectConfig`、不重写已有 `project.json`**。`ensureProjectJson(work, force=false)` 在只读路径上幂等，只有设置页保存配置时 `force=true` 才刷新。

---

## 5. 默认决策（用户未单独拍板，按已授权「按你的意思来」执行）

1. 出口**保持剪映明文草稿**，不做 MP4 直出（保住 `scale=1.0` 与可继续精剪的优势）。
2. 单页工作台**新增为默认首页**，六页保留为高级模式；本轮不动 UI，只把数据 API 备好。
3. 手动打点 UI **列入 UI 升级 P2**；本轮只做它需要的点级数据层。
4. 全程**不碰**音频包络止点 / `04_validate_plan.py` / 片尾均分 / 跟随实测画幅 / 模板 Overlay / 环境体检缓存。

---

## 6. 实施计划（每个任务 2–5 分钟，按顺序执行）

### 任务 1 · RED：点级存储测试
- 文件：`app/electron/lib/point-store.test.mjs`（新建）
- 要做的：写 4 个 `node:test` 用例 —— ① upsert 新增点不改 `provider_id/prompt_hash`；② upsert 同 `point_id` 覆盖而非重复；③ remove 按 id 删除且不误删；④ `normalizePoint` 给手动点补 `source/is_ai/point_id`。
- 验证：`cd muxi/app && node --test electron/lib/point-store.test.mjs` **必须失败**（模块不存在）。

### 任务 2 · GREEN：点级存储实现
- 文件：`app/electron/lib/point-store.cjs`（新建）
- 要做的：按 §4 F1 实现 4 个纯函数；不 import electron / fs。
- 验证：任务 1 的测试转绿；`node --check` 通过。

### 任务 3 · 点级 IPC
- 文件：`app/electron/lib/ipc/project-routes.cjs`
- 要做的：引入 `point-store.cjs`，在 `ai-points-set` 之后注册 `desktop:ai-points-upsert` / `desktop:ai-points-delete`，复用现有 `persistNarrations` 逻辑；旧接口保留。
- 验证：新增 `point-store.test.mjs` 内的 IPC 冒烟（fake ipcMain + 临时 workDir）通过。

### 任务 4 · RED：增量缓存测试
- 文件：`skills/muxi-pipeline/tests/test_llm_incremental.py`（新建）
- 要做的：3 个 unittest —— ① 同一批二次运行 `batches_cached == batches_total` 且 `call_api` 0 次；② 只改最后一批台词 → 只调用 1 批；③ 全命中时 `cache_hit=true`。用 `mock.patch` 掉 `call_api`，临时目录做 work。
- 验证：`python -m unittest tests.test_llm_incremental -v` **必须失败**（字段不存在）。

### 任务 5 · GREEN：llm_hooks 按批缓存
- 文件：`skills/muxi-pipeline/llm_hooks.py`（`main()` 349–431 行）
- 要做的：整份 `cache_file` 逻辑改为循环内逐批查/写 `batch_*.json`；统计并写 `ai_status.json` 新字段；保持降级分支不变。
- 验证：任务 4 转绿 + 既有 `test_ai_combo.py` / `test_runner.py` 仍绿。

### 任务 6 · RED：打标聚合测试
- 文件：`app/electron/lib/material-tags.test.mjs`（新建）
- 要做的：3 个用例 —— ① 按集聚合高光/钩子计数；② 无 probe 时 `durationSec === null`；③ 空台词表返回空数组不抛。
- 验证：`node --test electron/lib/material-tags.test.mjs` **必须失败**。

### 任务 7 · GREEN：打标聚合 + IPC
- 文件：`app/electron/lib/material-tags.cjs`（新建）、`app/electron/lib/ipc/project-routes.cjs`
- 要做的：纯函数 + `desktop:material-tags` 路由（读 `subs_abs.tsv` 与 `ai_highlight.json`，缺文件返回 `{ok:false}`）。
- 验证：任务 6 转绿。

### 任务 8 · RED：预估覆盖测试
- 文件：`skills/muxi-pipeline/tests/test_combo_override.py`（新建）
- 要做的：2 个 unittest —— ① `--override` 白名单键生效并改变 `total`；② 未知键被忽略且进 `warnings`，且不修改 `project.json`。
- 验证：`python -m unittest tests.test_combo_override -v` **必须失败**。

### 任务 9 · GREEN：预估覆盖实现
- 文件：`skills/muxi-pipeline/combo_planner.py`（`main()`）、`app/electron/lib/ipc/project-routes.cjs`（`combo-estimate`）
- 要做的：`--override` 解析 + 白名单合并 + 不落盘；IPC 接受 `{overrides}` 并透传。
- 验证：任务 8 转绿 + 既有 `test_ai_combo.py` 仍绿。

### 任务 9.5 · 同步频道基准（实施中发现，回头改计划，不悄悄改）
- 文件：`app/electron/lib/ipc-routes.test.mjs`
- 要做的：新增 3 个 IPC 使注册频道基准从 **40 → 43**（`ai-points-upsert` / `ai-points-delete` / `material-tags`），加进 `EXPECTED` 并更新注释、用例名与数量断言。原文件注释写「37 频道」已过时，`EXPECTED` 集合实际有 40 项，以集合为准。
- 验证：该用例转绿；这是规格要求的频道新增，不是放宽断言。

### 任务 10.5 · 两段式评审后修复（评审报告 Critical=0 / Major=3）
- 文件：`app/electron/lib/ipc/project-routes.cjs`、`skills/muxi-pipeline/combo_planner.py`、`point-store.cjs`、`material-tags.cjs`、`llm_hooks.py`
- 要做的：① `ai-analyze` 三个早退分支补 `EMPTY_BATCH_STATS`，返回体形状一致；② `timelineCount` 真生效、`preferMode` 移出白名单、枚举值校验；③ `ensureProjectJson` 改幂等（只读路径不重写已有 `project.json`）；④ `is_ai` 按 `source` 推导、`ai-points-set` 复用 `writePointDoc`、`readProbeMap` 只认 `durationSec`、点集号数值化、文件头注释同步。
- 验证：新增 3 条 RED 用例（`test_combo_override.py`）转绿；全套回归仍全绿。

### 任务 10.6 · 复核后加固（评审复核 ⚠️ 项）
- 文件：`app/electron/lib/material-tags.cjs`、`app/electron/lib/ipc/project-routes.cjs`、`material-tags.test.mjs`、`tests/test_combo_override.py`
- 要做的：① `parseSubsTsv` 改成与 `llm_hooks.load_subs` 同口径（只认 `n/no/idx` 表头，无表头不丢首行）；② `ensureProjectJson` 早退改为「规范化后内容比对」，配置变更才同步一次，消除「store 已更新但 work/project.json 过期」路径；③ 补 3 条回归守卫（非法枚举不改 total、`timelineCount` 在 max 模式下仍生效、无表头 TSV）。
- 验证：Node 307 pass / Python 218 OK / tsc 0 错 / build exit 0。

### 任务 10 · 回归与评审
- 验证：`node --test electron/lib/*.test.mjs`（≥298，含新增）、`python -m unittest discover -s skills/muxi-pipeline/tests`（≥208）、`tsc --noEmit`、rspack build。
- 评审：派子代理做两段式评审（① 规格符合度 ② 代码质量），Critical 级修复后重跑。

---

## 7. 验收口径

- [ ] F1：upsert/delete 不丢 `provider_id/prompt_hash`，手动点带 `source:'manual'`；旧 `ai-points-set` 行为不变
- [ ] F2：二次分析全命中 0 次模型调用；改一批只调用一批；`ai_status.json` 带 4 个统计字段；全失败仍如实降级
- [ ] F3：聚合结果按集号升序；无 probe 数据 `durationSec=null`；缺文件返回 `{ok:false, reason}` 不抛
- [ ] F4：`--override` 不落盘、未知键忽略并 warning；`desktop:combo-estimate` 兼容无参调用
- [ ] 全程素材不出本机、Key 不进 `spec.json`/日志/快照；不新增任何 UI 文件
- [ ] 四条回归线全绿，构建 exit 0

## 8. 已知风险

- 按批缓存改变了缓存文件名，旧 `ai_cache/*.json` 会自然失效一次（可接受，重新分析一遍即可）。
- 点级 IPC 与 `ai-points-set` 并存，未来 UI 必须统一走点级接口，否则整份覆盖仍会冲掉手动点（已写入 UI 计划的约束）。
- `--override` 同时给 `timelineCount` 与 `quantityMode:"max"` 时，max 语义优先（`build_combos` 用 `available` 覆盖 target），数量值被忽略；UI 若切「最大数量」应同步禁用数量输入。
- `preferMode` 不参与组合器计算，已从 override 白名单移除；UI 切换偏好必须先保存配置再重算，不能只靠临时覆盖。
- `durationSec` 需要产线 probe 产物提供；当前路由先给 `null`，UI 升级时接 `probe.json` 映射即可。
