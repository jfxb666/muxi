# MUXI v2.0 长周期迭代总计划（大工作量 Loop 版 · Claude Design）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans 或 subagent-driven-development 按任务执行。步骤用 checkbox（`- [ ]`）跟踪。
> 版本：v2.0-loop · 2026-11-15
> 配套文档：总纲 `docs/plans/2026-11-15-v2-master-plan.md`（三主线 + Skills 军火库）
> 定位：**不限时长、以完成度驱动的大工作量迭代**——7 个波次 34 个任务，做完一个勾一个，状态板全勾即 v2.0 收官发版。
> 约束：本地运行不变；每任务独立可验证、可中断、可续跑；不许跳过质量门。

---

## 〇、Loop 运行模型（怎么用这份计划）

```
读取 v2-progress.md → 领取第一个未勾任务 → TDD 执行 → 质量门 → 更新进度 → commit → 下一个
```

- **v2-progress.md**（`docs/plans/v2-progress.md`）是唯一进度事实源：完成即打勾 + 写一行验证记录。
- **每次 commit** = 一个任务，message 前缀 `feat|fix|test|docs|chore(v2):`。
- **中断安全**：任何时刻停掉，重启后从第一个未勾任务继续，不依赖会话记忆。
- **回滚纪律**：单任务卡死超过 15 分钟 → `git checkout -- . && git clean -fd` 回滚，进度里记录"跳过+原因"，继续下一个；波次收尾时回看跳过项再补。
- **禁止事项**：不改 store 状态语义（只加派生 selector）；不引入云端 GPU 依赖；不跳过质量门；UI 改动必须双主题都过。

### 质量门（每任务收尾强制，全绿才算完成）

| 门 | 命令 | 位置 | 通过标准 |
|---|---|---|---|
| 类型 | `pnpm run typecheck` | `app/` | 0 error |
| 前端测试 | `npx tsx --test tools/*.test.ts tools/*.test.mjs src/utils/*.test.ts` | `app/prototype/` | 全 pass（基线 190，只增不减） |
| 产线测试 | `python -m unittest discover -s skills/muxi-pipeline/tests -t . -p "test_runner.py"` | 仓库根 | 31+ 全 OK |
| 构建 | `pnpm run build:all`（仅波次收尾跑） | `app/` | 成功 |
| 走查 | dev server 打开 `/desktop.html`，双主题切换 | — | 无破版、无控制台报错 |

### 波次收尾门（每个 Wave 结束额外执行）

1. 本波次全部任务勾完，跳过项有记录且有补救计划；
2. `pnpm run build:all` 通过；
3. 双主题三端（项目库/工作台/驾驶舱）走查截图存 `docs/reports/`；
4. 打波次 tag（`v0.0.29-w1` 起，逢发版递增），可选 GitHub Release。

### 全局验收标准（Definition of Done，状态板全勾时的验收线）

1. **功能**：演示工程从导入→分析→打点→成片→导出 MP4 全流程跑通；支持打点撤销、任务取消/重试、变体批量导出。
2. **智能**：每条素材自带钩子类型/强度分/梯队（冲量/稳健/测试）与"为什么选它"的解释；结尾默认卡在悬念点。
3. **体验**：新工程"继续分析"≤2 次点击；错误提示人话+自救按钮；参数新手零配置可出片。
4. **UI**：产线状态带常驻；右栏按阶段固定为体检/质量/导出；全局一套 Toast/空态；数据驾驶舱可判读。
5. **质量**：两套测试全绿、typecheck 0 error、Playwright 关键路径通过、双主题对比度 4.5:1 抽查通过。
6. **交付**：全部计划/进度/报告推送 GitHub；打包发版并冒烟通过。

---

## 一、波次总览

| 波次 | 主题 | 任务数 | 关键交付 | 发版锚点 |
|---|---|---|---|---|
| W1 | 体验止血 + 流水线骨架 | 6 | Toast 统一、产线状态带、项目库重构、右栏决策面板、空态统一、语义 token | v0.0.29-w1 |
| W2 | 钩子引擎 + 梯队输出 | 6 | hook 数据模型、LLM 钩子链、打点可视化、三梯队、卡点结尾、黄金3秒重剪 | v0.0.30-w2 |
| W3 | 驾驶舱 + 变体工厂 | 5 | 驾驶舱 v1、变体工厂、E2/E3/E5 收尾、成片工位升级、任务中心增强 | v0.0.31-w3 |
| W4 | 平台出包 + 数据回流 | 5 | 平台适配出包、封面选择器、回流 MVP、数据驱动排序、成本仪表盘 | v0.0.32-w4 |
| W5 | 结构库 + 智能升级 | 4 | 爆款结构库、评分模型数据化、多剧批量工厂、A/B 实验对比 | v0.0.33-w5 |
| W6 | 工程质量 + 体验加固 | 5 | Playwright E2E、性能加固、错误边界、无障碍复检、自动更新 UI | v0.0.34-w6 |
| W7 | 终验 + 发版 | 3 | 全量回归、打包冒烟、Release + 文档 | v0.1.0 正式 |

合计 **34 个任务**。顺序即依赖：W1 是地基，W2 是核心价值，W3-W5 是增长功能，W6-W7 是质量与交付。允许跨波次并行 Only 同文件不冲突时（如 W6.2 性能可提前）。

---

## 二、任务分解

### Wave W1 · 体验止血 + 流水线骨架

#### W1.1 全局 Toast 统一
**Files:** Modify `app/prototype/src/components/ui/toast.tsx`；Create `app/prototype/src/stores/toast.store.ts` + `src/utils/toast-store.test.ts`；替换 `generate-bar / material-grid / param-panel / point-detail / marker-timeline / style-preset-cards / ending-library-panel / start.page / oneclick.store` 消费处。

- [ ] 写失败测试：入队/自动出队(3s)/上限 3 条/同消息去重
- [ ] 实现 store：`push(message, tone: 'info'|'success'|'error')` + `dismiss(id)`
- [ ] `toast.tsx` 改订阅 store 渲染堆叠 toast（底部居中；error 用 `border-status-error`）
- [ ] 逐处替换自制 toast（每处替换后跑相关测试）；删掉 `generate-bar.tsx` 的 `fixed bottom-loose...` 等 9 处
- [ ] 质量门 + 双主题走查 + Commit `feat(v2): 全局统一 Toast——堆叠/语气/自动消失`

**验收**：全站搜索自制 `fixed` toast = 0 处；store 测试 pass；双主题可读。

#### W1.2 PipelineBanner 产线状态带
**Files:** Create `app/prototype/src/components/oneclick/pipeline-banner.tsx`、`src/utils/pipeline-stage.ts` + 测试；Modify `oneclick.page.tsx`。

- [ ] 失败测试：selector 输入 store 切片（materialDir/tags/points/selection/runPhase）→ 四节点 done/active/blocked
- [ ] 规则：tags 非空=导入 done；analyzing=分析 active；points>0=打点 done；runPhase done=成片 done；有失败任务=blocked
- [ ] 组件：四节点横排，done=✓ 200ms 勾选微动效、active=呼吸点、blocked=警示色；节点可点→setStage；遵守 reduced-motion
- [ ] 挂载到工作台顶栏；双主题走查 + Commit `feat(v2): 产线状态带——四节点可点/阻塞可见`

**验收**：任意时刻可见全流程进度；点节点跳阶段；selector 全分支有测试。

#### W1.3 项目库行式重构（E1 一键续跑）
**Files:** Modify `start.page.tsx`、`start.store.ts`；复用 `pipeline-stage` selector。

- [ ] 工程行改行式：封面缩略 + 剧名 + 四节点迷你进度 + 数据摘要（集数/可出条数/最后出片）+ 语境化按钮
- [ ] 按钮逻辑：未分析→「分析」；分析中→「查看队列」；已分析→「继续」(stage2)；可成片→「出片」(stage3)
- [ ] 空态压缩为工具条 + 折叠三步引导（仅首次展开）
- [ ] 质量门 + 走查 + Commit `feat(v2): 项目库行式重构——迷你进度+语境化操作(E1)`

**验收**：打开到触发分析 ≤2 次点击；一屏判读全部工程状态。

#### W1.4 右栏决策面板 + 打点质量面板（E4）
**Files:** Create `marker-quality-panel.tsx` + 覆盖率/密度 selector 测试；Modify `oneclick.page.tsx`、`param-panel.tsx`、`settings-drawer.tsx`。

- [ ] 失败测试：points+集时长 → 覆盖率(高亮+钩子秒数/总时长)、密度(点/10min)、低密度预警文案
- [ ] 实现 marker-quality-panel：本集点数、覆盖率环、密度条、建议（"第 3 集钩子密度低，建议复看"）
- [ ] stage2 右栏挂质量面板；ParamPanel 迁入 settings-drawer 新 tab「参数中心」
- [ ] 质量门 + Commit `feat(v2): 右栏=决策面板——打点质量(E4)，参数中心入设置`

**验收**：打点完即见覆盖率/密度/建议；右栏三阶段身份固定（体检/质量/导出）。

#### W1.5 空态/引导统一（EmptyState 全站化）
**Files:** Create `app/prototype/src/components/ui/empty-state.tsx`；替换项目库/组合网格/任务中心/片尾库空态。

- [ ] 统一 EmptyState：图标 + 一句话 + 主操作按钮 + 可选折叠说明；紧凑不占大卡
- [ ] 四处空态接入；首启向导与空态合并逻辑梳理（首启只提示一次）
- [ ] 质量门 + Commit `feat(v2): EmptyState 统一——空态即操作入口`

**验收**：全站空态同一组件语言；空态首屏高度 ≤ 1/3 视口。

#### W1.6 语义 token 扩展 + 视觉体系统一
**Files:** Modify `theme.json`（两主题各加 `pipeline-done/-active/-blocked`）、`global.css`（例外区注释内）、若干卡片类名。

- [ ] token 测试（theme-token-vars）补三语义色断言
- [ ] 卡片统一「玻璃卡 + 一级边框」，去掉杂多边框层级；首屏 `.u-stagger` 阶梯进场（reduced-motion 降级）
- [ ] 双主题对比度抽查（正文 ≥4.5:1） + Commit `feat(v2): 产线语义 token + 卡片体系统一`

**验收**：三语义 token 两主题齐备；卡片视觉层级只靠留白与字重。

### Wave W2 · 钩子引擎 + 梯队输出（核心价值波次）

#### W2.1 钩子数据模型 hook_type / hook_score
**Files:** Modify `bridge.ts`(AiPoint)、`point-store.cjs`、`contract.cjs`；Test 产线 + point-store。

- [ ] point-store 测试先行：新字段读写透传、旧数据缺字段兼容（undefined 不报错）
- [ ] AiPoint 增 `hook_type?: 'conflict'|'reversal'|'suspense'|'emotion'|'spectacle'`、`hook_score?: number(0-100)`
- [ ] 质量门 + Commit `feat(v2): 钩子数据模型——hook_type+hook_score 透传`

**验收**：新点带钩子字段；旧工程数据打开不报错。

#### W2.2 LLM 钩子链 v1（规则兜底）
**Files:** Modify `skills/muxi-pipeline/llm_hooks.py`、`auto_planner.py`；Test `skills/muxi-pipeline/tests/`。

- [ ] 产线测试先行：事件链文本 → 钩子分类+分数；无 key/超时 → 规则兜底（开场 3s 冲突词→score≥70 等）
- [ ] prompt 升级：输出 JSON `{hook_type, hook_score, reason}`，解析容错（坏 JSON 重试 1 次再兜底）
- [ ] reason 字段随点落盘（"为什么选它"的数据源）
- [ ] 质量门 + Commit `feat(v2): LLM 钩子链 v1——分类+强度分+理由，规则兜底`

**验收**：无 API key 全流程可用（规则分）；有 key 时点带类型/分数/理由。

#### W2.3 打点工位可视化升级
**Files:** Modify `marker-timeline.tsx`、`point-detail.tsx`。

- [ ] 时间轴上方：钩子/高光双轨图例 + 密度热度条（10s 桶）
- [ ] 点详情卡：hook_type 徽章（五色）+ hook_score 环 + reason 一句话 + 「作为开头/结尾」快捷标记
- [ ] 质量门 + 双主题走查 + Commit `feat(v2): 打点工位——双轨热度+钩子徽章+首尾标记`

**验收**：3 秒看出哪段钩子密；点详情可标首尾。

#### W2.4 三梯队输出（冲量/稳健/测试）
**Files:** Create `src/utils/hook-tiers.ts` + 测试；Modify `compose-grid.tsx`、`generate-bar.tsx`。

- [ ] 失败测试：score≥75→冲量；55-74→稳健；<55→测试；同分按开头钩子分优先
- [ ] 组合行梯队徽章三色（brand-primary/type-hook/status-warning）+ 按梯队排序视图
- [ ] generate-bar 本批摘要：条数/总时长/预计转码时间/梯队分布
- [ ] 质量门 + Commit `feat(v2): 三梯队输出——徽章+排序+本批摘要`

**验收**：20 条一屏按梯队排好，先测哪条一目了然。

#### W2.5 悬念卡点结尾 v1
**Files:** Modify `combo_planner.py`、`bridge.ts`(组合带 endingHook)；Test 产线。

- [ ] 产线测试先行：事件链含"未解决冲突"点 → 结尾卡点在其前 1-2s；无标注 → 保持旧行为
- [ ] combo_planner 规则版 cliffhanger；组合行显示"卡点结尾"标记与结尾类型
- [ ] 质量门 + Commit `feat(v2): 悬念卡点结尾 v1——规则版断点收尾`

**验收**：产线用例覆盖卡点；组合行可见结尾类型。

#### W2.6 黄金 3 秒重剪 v1
**Files:** Modify `render_mp4.py` / `combo_planner.py`（开头重排）、`export-panel.tsx`（重剪开关）；Test 产线。

- [ ] 产线测试先行：开启重剪 → 组合开头改为 hook 点起剪（前置冲突画面），时长守恒校验
- [ ] 开头大字标题模板（复用 template 叠加层，剧名/悬念问句两套预设）
- [ ] export-panel 增「黄金3秒重剪」开关（默认开），参数入 PARAM_SCHEMA
- [ ] 质量门 + Commit `feat(v2): 黄金3秒重剪 v1——钩子前置+标题模板`

**验收**：开启后成片前 3 秒为钩子画面+标题；关闭恢复原切法。

### Wave W3 · 驾驶舱 + 变体工厂

#### W3.1 数据驾驶舱 v1
**Files:** Create `src/pages/dashboard.page.tsx`、`components/dashboard/tier-board.tsx`、`score-dist.tsx` + 归一化测试；挂路由。

- [ ] 失败测试：评分数组→10 桶直方图归一化；梯队聚合统计
- [ ] 两块看板：素材梯队看板（三列卡片流）、钩子评分分布（SVG 条形，先图后数、色觉无障碍）
- [ ] 路由注册 + 项目库/工作台入口按钮
- [ ] 质量门 + Commit `feat(v2): 数据驾驶舱 v1——梯队看板+评分分布`

**验收**：3 秒看出本批素材冲量潜力；双主题可读。

#### W3.2 变体工厂 v1
**Files:** Create `src/utils/variant-factory.ts` + 测试；Modify `compose-grid.tsx`。

- [ ] 失败测试：1 剧情点 × 3 开头 × 2 结尾 → 6 变体，命名 -V1..V6，去重、上限 12
- [ ] 组合网格「生成变体」入口；变体入导出队列并带梯队徽章
- [ ] 质量门 + Commit `feat(v2): 变体工厂 v1——开头×结尾组合防查重`

**验收**：单剧情点批量出 ≤12 变体并进导出队列。

#### W3.3 体验收尾 E2/E3/E5
**Files:** Modify `generate-bar.tsx`、`task-center.tsx`、`pipeline-routes.cjs`、`envfix.cjs`、`param-panel.tsx`；错误映射测试。

- [ ] 失败测试：错误码→{人话, 自救动作}映射表（ffmpeg 缺失→一键配置；key 无效→去设置）
- [ ] 进度带阶段文案（"分析中·第 3/12 集"）+ 失败重试按钮
- [ ] 参数分层：新手 3 项默认露出 / 进阶 / 专家折叠；默认值即最优
- [ ] 质量门 + Commit `feat(v2): 体验收尾——人话报错(E3)+阶段进度(E2)+参数分层(E5)`

**验收**：非技术用户见错能自救；进度不再只有百分比。

#### W3.4 成片工位升级
**Files:** Modify `compose-grid.tsx`、`compose-preview.tsx`、`export-panel.tsx`。

- [ ] 组合预览与表格合一：行 = 封面帧 + 序号 + 分集区间 + 旁白摘要 + 梯队徽章 + 结尾类型 + 勾选
- [ ] 顶部「本批摘要」常驻：条数/总时长/预计转码/梯队分布
- [ ] 搜索/筛选/排序（复用 composeSearch/composeFilter/composeSort）与徽章联动
- [ ] 质量门 + Commit `feat(v2): 成片工位——预览表格合一+梯队视图`

**验收**：中栏一屏完成"看—选—排"；勾选导出 ≤3 次点击。

#### W3.5 任务中心增强
**Files:** Modify `task-center.tsx`、`task.store.ts`；批量导入进度聚合。

- [ ] 队列可视化：排队中/运行中/失败/取消四态 + 批量导入的子任务树（一部剧一行，含阶段）
- [ ] 失败任务一键重试（复用 enqueue）；全部取消按钮
- [ ] 质量门 + Commit `feat(v2): 任务中心——队列四态+子任务树+一键重试`

**验收**：批量导入 3 部剧，队列状态一屏可判读、可逐个/全部取消。

### Wave W4 · 平台出包 + 数据回流

#### W4.1 平台适配出包
**Files:** Create `app/electron/lib/platform-pack.cjs` + 测试；Modify `export-panel.tsx`、`pipeline-routes.cjs`。

- [ ] 失败测试：平台规格表（抖音 9:16 ≤60s / 快手 9:16 ≤120s / 视频号 9:16 ≤60s）校验分辨率/时长/封面比例，超限给修正建议
- [ ] 导出增「平台出包」：按平台生成目录结构 + 每条附标题/话题建议（模板库，剧名/钩子类型变量）
- [ ] 质量门 + Commit `feat(v2): 平台适配出包——三平台规格校验+标题话题模板`

**验收**：选平台导出后得到合规目录 + 每条带标题话题文案。

#### W4.2 封面帧选择器
**Files:** Create `cover-picker.tsx`；Modify `platform-pack.cjs`。

- [ ] 从组合抽帧（复用 sampleFrames）供选封面；大字模板叠加预览
- [ ] 封面随出包落盘 `covers/`
- [ ] 质量门 + Commit `feat(v2): 封面帧选择器——抽帧+模板叠加+随包落盘`

**验收**：每条导出带一张合规封面。

#### W4.3 投放回流 MVP（手工报表）
**Files:** Create `app/electron/lib/perf-store.cjs` + 测试、`components/dashboard/reflux-panel.tsx`；IPC `perf-import/perf-list`。

- [ ] perf-store 测试先行：CSV 解析（消耗/CTR/转化）、按素材名匹配、坏行跳过
- [ ] 驾驶舱增回流面板：导入报表 → 素材行显示真实消耗/CTR
- [ ] 质量门 + Commit `feat(v2): 投放回流 MVP——CSV 导入+素材效果看板`

**验收**：导入平台 CSV 后梯队看板出现真实数据列。

#### W4.4 回流评分接入排序（数据驱动 v1）
**Files:** Modify `hook-tiers.ts`、`perf-store.cjs`；测试。

- [ ] 失败测试：有回流数据的素材按 CTR/消耗加权重排；无数据保持规则分
- [ ] 梯队排序接入回流权重（可开关，默认开）
- [ ] 质量门 + Commit `feat(v2): 梯队排序接入回流数据——数据驱动 v1`

**验收**：跑过投放的素材在梯队中按真实表现浮动。

#### W4.5 LLM 成本仪表盘
**Files:** Create `app/electron/lib/llm-meter.cjs` + 测试；驾驶舱增成本卡。

- [ ] 失败测试：按剧累计 token/费用/耗时；坏数据不计
- [ ] llm_hooks 调用处埋点；驾驶舱成本卡（本剧/累计/单剧均价）
- [ ] 质量门 + Commit `feat(v2): LLM 成本仪表盘——token/费用/耗时按剧统计`

**验收**：跑完一剧能看到本次 LLM 花费。

### Wave W5 · 结构库 + 智能升级

#### W5.1 爆款结构库 v1
**Files:** Create `skills/muxi-pipeline/structure-lib.py` + 数据文件 `structures.json`（逆袭/赘婿/甜宠/复仇四题材的钩子+卡点模式）+ 测试；UI `structure-panel.tsx`。

- [ ] 失败测试：按题材取结构 → 输出钩子类型序列与卡点位置建议；未知题材回落通用结构
- [ ] combo_planner 可选接结构库偏置；工作台右栏（阶段1体检）可看结构建议
- [ ] 质量门 + Commit `feat(v2): 爆款结构库 v1——四题材钩子/卡点模式`

**验收**：新剧选题材后得到结构建议并影响组合排序。

#### W5.2 评分模型数据化
**Files:** Modify `llm_hooks.py`、`hook-tiers.ts`；测试。

- [ ] 失败测试：给回流样本 → 拟合"题材×钩子类型"权重表并落盘；无样本用默认权重
- [ ] 评分 = 规则分 × 权重，权重随回流自动更新（本地极简线性回归/贝叶斯平均即可，不上云）
- [ ] 质量门 + Commit `feat(v2): 评分模型数据化——题材×钩子权重随回流进化`

**验收**：积累 ≥20 条回流后，评分排序与真实消耗相关性为正。

#### W5.3 多剧批量工厂
**Files:** Modify `start.page.tsx`、`task.store.ts`、`task-queue.cjs`；测试。

- [ ] 失败测试：多剧编排——批量分析→批量出片的跨工程任务 DAG（先分析后出片依赖）
- [ ] 项目库顶部「批量工厂」入口：勾选多剧 → 一键排队全流程
- [ ] 质量门 + Commit `feat(v2): 多剧批量工厂——跨工程任务编排`

**验收**：一次选 5 部剧，自动排满分析→出片队列。

#### W5.4 A/B 实验对比
**Files:** Create `components/dashboard/ab-panel.tsx`；Modify `perf-store.cjs`；测试。

- [ ] 失败测试：同剧多变体按实验组聚合，对比 CTR 差异与置信区间（简单 t 检验即可）
- [ ] 驾驶舱 A/B 面板：变体组 vs 组对比表
- [ ] 质量门 + Commit `feat(v2): A/B 实验对比——变体组效果显著性`

**验收**：能回答"V1 开头 vs V2 开头哪个能跑"。

### Wave W6 · 工程质量 + 体验加固

#### W6.1 Playwright E2E 关键路径
**Files:** Create `app/prototype/e2e/*.spec.ts`（启动/新建工程/打点撤销/导出配置四条）；Playwright 配置。

- [ ] mock 桌面 bridge（或走 dev server + 演示数据），断言关键交互与可见文案
- [ ] 接入波次收尾门：W6 起 E2E 必须绿
- [ ] Commit `test(v2): Playwright E2E——四条关键路径`

**验收**：`npx playwright test` 全绿。

#### W6.2 性能加固
**Files:** Modify `compose-grid.tsx`（虚拟化）、`material-grid.tsx`、`start.page.tsx`（封面缓存已有，补 memo）。

- [ ] 200+ 组合行渲染 <16ms/帧（Profiler 抽查）；长列表虚拟滚动
- [ ] 质量门 + Commit `perf(v2): 长列表虚拟化+渲染优化`

**验收**：200 行组合网格滚动不掉帧（肉眼+Profiler）。

#### W6.3 错误边界与自愈
**Files:** Create `ErrorBoundary.tsx`；Modify 主流程接入；diagnostics 联动。

- [ ] 渲染层崩溃显示友好恢复页（保留工程数据，一键重载/导出诊断包）
- [ ] 产线崩溃自动写入 diagnostics 并提示
- [ ] 质量门 + Commit `feat(v2): 错误边界+自愈——崩溃不丢工程`

**验收**：人为抛错后可恢复，工程数据完好。

#### W6.4 无障碍与对比度全面复检
**Files:** 全站走查；修 focus ring/键盘导航/对比度问题。

- [ ] 键盘走查：纯键盘完成"新建→打点→导出"主路径
- [ ] 双主题全 token 对比度 ≥4.5:1（正文）；focus ring 全站可见
- [ ] Commit `fix(v2): 无障碍复检——键盘路径+对比度+焦点环`

**验收**：键盘全流程可走；对比度抽查表存 docs/reports/。

#### W6.5 自动更新检查 + 版本公告
**Files:** Modify `update-service.cjs`、设置弹窗「更新」tab。

- [ ] 启动后台查 latest.yml → 有新版设置弹窗提示（下载/暂不）
- [ ] 版本公告：Release notes 摘要展示
- [ ] 质量门 + Commit `feat(v2): 自动更新提示+版本公告`

**验收**：发新版后旧版启动能收到更新提示。

### Wave W7 · 终验 + 发版

#### W7.1 全量回归 + 设计审计
- [ ] typecheck + 全部前端/产线测试 + Playwright
- [ ] design-taste-frontend audit 清单过一遍全站；finesse-ui product-UI 检查工作台
- [ ] 双主题三端截图存档 `docs/reports/v2-final/`
- [ ] Commit `chore(v2): 终验——全量回归+设计审计报告`

#### W7.2 打包 + 冒烟
- [ ] 版本 bump → `node scripts/package-win.mjs`
- [ ] 安装包冒烟：装机→建工程→分析→打点→导出 MP4→平台出包
- [ ] Commit `chore(v2): 打包 <version>`

#### W7.3 Release + 文档
- [ ] git tag `v0.1.0` + GitHub Release（安装包 + 中文 Release Notes：功能清单/截图/已知问题）
- [ ] README 更新（新功能一览 + 截图）；CHANGELOG 落 `docs/reports/`
- [ ] v2-progress.md 全勾归档

---

## 三、Loop Prompt（直接复制给执行会话）

```text
你在 MUXI 仓库（E:\claude workspace\MUXI\muxi）执行 v2.0 大工作量迭代计划。

先读三份文件，再动手：
1. docs/plans/2026-11-15-v2-loop-execution-plan.md —— 7 波次 34 任务的唯一任务来源与验收标准
2. docs/plans/v2-progress.md —— 进度事实源：找到第一个未勾选任务，从它继续
3. app/AGENTS.md —— 工程约束（Tailwind 语义类优先、prototype/business 边界、质量门）

执行规则：
- 一次只做一个任务；做完立即在 v2-progress.md 打勾并写一行验证记录，然后 commit。
- 每任务收尾过质量门：pnpm run typecheck（app/）；
  npx tsx --test tools/*.test.ts tools/*.test.mjs src/utils/*.test.ts（app/prototype/）；
  python -m unittest discover -s skills/muxi-pipeline/tests -t . -p "test_runner.py"（仓库根）。
  任何一项红了你都不得进入下一个任务，先修到绿。
- 严格 TDD：能写测试的先写测试看它失败，再实现。UI 改动必须双主题（classic-amber / deep-ocean）都走查。
- 不确定的设计决策，选计划里写的默认；计划没写的，选保守方案并在 progress 里记录取舍。
- 不改 store 状态语义、不引入新依赖；不 push 到 GitHub 除非任务明确要求。
- 卡住超过 15 分钟：回滚本任务（git checkout -- . && git clean -fd），progress 里记录"跳过+原因"，继续下一个。波次收尾时回看跳过项。
- 每完成一个波次：跑 pnpm run build:all，双主题三端走查截图存 docs/reports/，按计划打波次 tag。
- 没有时间上限：以 v2-progress.md 状态板全部勾完为唯一终点；全部勾完后执行 W7 发版流程并宣告收官。

开始：读 v2-progress.md，报告你将执行的第一个任务，然后直接开工。
```

---

## 四、v2-progress.md 模板（执行时创建）

```markdown
# v2.0 Loop 进度（唯一事实源）
> 约定：完成一个任务 → [ ] 改 [x]，并在「记录」表加一行（时间/任务/验证/commit）。

## 状态板
### W1 体验止血 + 流水线骨架
- [ ] W1.1 全局 Toast 统一
- [ ] W1.2 PipelineBanner 产线状态带
- [ ] W1.3 项目库行式重构（E1）
- [ ] W1.4 右栏决策面板 + 打点质量面板（E4）
- [ ] W1.5 EmptyState 空态统一
- [ ] W1.6 产线语义 token + 卡片体系统一
### W2 钩子引擎 + 梯队输出
- [ ] W2.1 钩子数据模型 hook_type/hook_score
- [ ] W2.2 LLM 钩子链 v1（规则兜底）
- [ ] W2.3 打点工位可视化升级
- [ ] W2.4 三梯队输出
- [ ] W2.5 悬念卡点结尾 v1
- [ ] W2.6 黄金 3 秒重剪 v1
### W3 驾驶舱 + 变体工厂
- [ ] W3.1 数据驾驶舱 v1
- [ ] W3.2 变体工厂 v1
- [ ] W3.3 体验收尾 E2/E3/E5
- [ ] W3.4 成片工位升级
- [ ] W3.5 任务中心增强
### W4 平台出包 + 数据回流
- [ ] W4.1 平台适配出包
- [ ] W4.2 封面帧选择器
- [ ] W4.3 投放回流 MVP
- [ ] W4.4 回流评分接入排序
- [ ] W4.5 LLM 成本仪表盘
### W5 结构库 + 智能升级
- [ ] W5.1 爆款结构库 v1
- [ ] W5.2 评分模型数据化
- [ ] W5.3 多剧批量工厂
- [ ] W5.4 A/B 实验对比
### W6 工程质量 + 体验加固
- [ ] W6.1 Playwright E2E
- [ ] W6.2 性能加固（虚拟化）
- [ ] W6.3 错误边界与自愈
- [ ] W6.4 无障碍与对比度复检
- [ ] W6.5 自动更新提示 + 版本公告
### W7 终验 + 发版
- [ ] W7.1 全量回归 + 设计审计
- [ ] W7.2 打包 + 冒烟
- [ ] W7.3 Release + 文档

## 记录
| 时间 | 任务 | 验证 | commit |
|---|---|---|---|

## 跳过/降级记录
<!-- 任务 | 原因 | 补救计划 -->
```
