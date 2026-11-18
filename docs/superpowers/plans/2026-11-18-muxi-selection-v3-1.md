# 幕析选片台 v3.1 整体重写实施计划

> **执行方式：** 使用 superpowers 执行计划；每个行为严格 RED → GREEN，先运行新测试并确认因功能缺失失败，再写实现。
>
> **工作区：** `C:\Users\Administrator\Desktop\MUXI\muxi\.worktrees\selection-v3.1`
>
> **分支：** `feat/selection-v3.1`
>
> **规格：** `docs/superpowers/specs/2026-11-18-muxi-selection-v3-1-design.md`（用户已批准）
>
> **基线：** `v3.1-baseline`；Electron 426、前端 391、Python 301 tests，typecheck/build exit 0。

## 目标与边界

整体重写工程库、选片台三 Tab、复盘、工作台 store、播放器和交付组件。保留 `start.page.tsx`、`oneclick.page.tsx`、`dashboard.page.tsx` 三个构建入口，旧五步页面和旧暗色视觉不再作为产品入口。保留现有 Python 组合算法、媒体渲染、草稿引擎及 IPC 方法集合，只做两项兼容扩展：

1. AI 点新增可选、模型自评的 `confidence`（0..1）。
2. 既有 `comboEstimate` 参数新增可选 `pointIds`，仅内存筛选已采纳点。

不伪造额度、数据、预览或结果；浏览器 mock 数据只能位于测试/mock。页面代码使用 Tailwind 语义 token，不直接写 `var(--color-*)`。

## 全局约束与命令

- 所有产品改动都在上述 worktree；不 push，不动 shared main，不删除用户数据。
- 新测试使用 Node test + `node:assert/strict`；前端纯函数放 `app/prototype/src/utils/selection-*.ts`，测试同名 `.test.ts`。
- Python 使用 unittest；Electron 使用 Node test。
- 组件行为优先用 Playwright；纯状态、筛选、时间轴、关联逻辑必须有独立单元测试。
- 每个 Task 完成后运行其测试、`pnpm --filter prototype run typecheck`；阶段末运行全套并打本地 annotated tag。
- 全量命令：
  - `cd app && pnpm run test:lib`
  - `cd app && pnpm --filter prototype test`
  - `cd app && pnpm --filter prototype run typecheck`
  - `cd app && pnpm --filter prototype run build`
  - `cd skills/muxi-pipeline && /c/Users/Administrator/Desktop/MUXI/muxi/tools/pyenv/portable/python.exe -m unittest discover -s tests`
  - `cd app/prototype && pnpm exec playwright test`

## 文件结构（新建，入口除外）

```text
app/prototype/src/
  components/lumen/{app-shell,cloud-strip,output-bar,ui}.tsx
  components/library/{project-grid,new-project-panel}.tsx
  components/selection/{candidate-pool,candidate-card,review-timeline}.tsx
  components/compose/{compose-panel,parameter-panel,combo-grid,combo-preview}.tsx
  components/delivery/{delivery-panel,delivery-preview,preflight-list}.tsx
  components/review/{review-kpis,hook-ranking}.tsx
  hooks/{use-project-config,use-analysis,use-estimate}.ts
  stores/selection.store.ts
  utils/selection-{state,candidates,estimate,playback,delivery,review}.ts
  styles/lumen.css
```

---

## Task 1：Lumen token、基础组件与应用外壳

**阶段：** Phase 1（部分）

**Files:**
- Modify: `app/prototype/src/data/theme.json`
- Create: `app/prototype/src/styles/lumen.css`
- Create: `app/prototype/src/components/lumen/ui.tsx`
- Create: `app/prototype/src/components/lumen/app-shell.tsx`
- Create: `app/prototype/src/components/lumen/cloud-strip.tsx`
- Create: `app/prototype/src/components/lumen/output-bar.tsx`
- Test: `app/prototype/src/utils/selection-state.ts`
- Test: `app/prototype/src/utils/selection-state.test.ts`
- Modify: `app/prototype/tools/theme-contract.test.ts`

- [ ] **Step 1：写 token/产出栏纯函数失败测试。** 覆盖 `summarizeAccepted(points, decisions)` 的 0、7、8、20、21 条，返回 `{count,durationSec,averageScore,status:'need-more'|'ready'|'over-limit',remaining}`；无数据平均分 `null`，不是 0。
- [ ] **Step 2：运行 RED。** `cd app/prototype && npx tsx --test src/utils/selection-state.test.ts`；Expected：模块或导出不存在，非零退出。
- [ ] **Step 3：最小实现并 GREEN。** 再跑同命令，Expected：全部通过。
- [ ] **Step 4：先写 Lumen token 失败测试。** 在 theme-contract 测试中断言 paper/ink/seal、语义色、字族、radius/shadow，以及无渐变 token；此时旧暗色 token 应使命题失败。
- [ ] **Step 5：运行 RED。** `npx tsx --test tools/theme-contract.test.ts`；Expected：Lumen token 断言失败。
- [ ] **Step 6：实现 token 与外壳。** 写入批准的 paper/ink/seal/语义色、宋体标题、UI/等宽字族、4px 间距、6/10/14 radius、三档 shadow；实现 56/38/48px 外壳、独立滚动内容、底部产出栏、Lucide 图标文字/aria-label、focus-visible、reduced-motion，禁用渐变。
- [ ] **Step 7：运行 GREEN 与构建。** 重跑 `npx tsx --test tools/theme-contract.test.ts src/utils/selection-state.test.ts`、`pnpm run typecheck && pnpm run build`；Expected：exit 0。完整导航/唯一主按钮 Playwright 验收在 Task 3 页面接线后执行。
- [ ] **Step 8：提交。** `git add app/prototype && git commit -m "feat(v3.1): add Lumen foundation and application shell"`。

## Task 2：全新工作台 store、工程隔离与持久化

**阶段：** Phase 1（部分）

**Files:**
- Create: `app/prototype/src/stores/selection.store.ts`
- Create: `app/prototype/src/utils/selection-state.ts`
- Modify: `app/prototype/src/core/desktop-state.ts`（仅在需要类型化读取时）
- Test: `app/prototype/src/utils/selection-state.test.ts`

- [ ] **Step 1：追加失败测试。** 覆盖 `cycleDecision(undefined) === 'accepted'`、`accepted→pending→rejected` 的显式设置与再次点击取消、损坏 JSON 回退、版本校验、projectId 隔离、loadProject 清空 estimate/selection/runResult 但保留该剧 decisions。
- [ ] **Step 2：运行 RED。** `npx tsx --test src/utils/selection-state.test.ts`；Expected：缺少 `createSelectionStore`/持久化函数或断言失败。
- [ ] **Step 3：实现最小 store。** 使用 Zustand；核心类型：

```ts
type DeskTab = 'candidates' | 'compose' | 'delivery';
type CandidateDecision = 'accepted' | 'pending' | 'rejected';
interface SelectionProjectState {
  projectId: string; title: string; materialDir: string; workDir: string;
  points: AiPoint[]; tags: MaterialTags | null;
  estimate: ComboEstimate | null; paramOverrides: Record<string, unknown>;
  selection: number[]; order: number[]; runResult: DesktopPipelineResult | null;
  analyzing: boolean; generating: boolean;
}
interface SelectionPersistedV1 {
  version: 1;
  decisionsByProject: Record<string, Record<string, CandidateDecision>>;
}
```

- [ ] **Step 4：持久化。** 只把 decisions、delivery manifest 等允许的 UI 状态通过 `saveState` 写入；不持久化 analyzing/generating/媒体对象。写失败后 UI 给出可读错误，不声称保存成功。
- [ ] **Step 5：GREEN + typecheck + commit。** `npx tsx --test src/utils/selection-state.test.ts && pnpm run typecheck`；提交 `feat(v3.1): replace workbench state with project-scoped store`。

## Task 3：工程库整体重写与创建后真实扫描

**阶段：** Phase 1 完成

**Files:**
- Rewrite: `app/prototype/src/pages/start.page.tsx`
- Rewrite: `app/prototype/src/pages/oneclick.page.tsx`（先接新 shell/store 与候选加载骨架）
- Modify: `app/prototype/src/desktop/index.tsx`
- Create: `app/prototype/src/components/library/project-grid.tsx`
- Create: `app/prototype/src/components/library/new-project-panel.tsx`
- Create: `app/prototype/src/hooks/use-analysis.ts`
- Create: `app/prototype/src/utils/selection-analysis.ts`
- Test: `app/prototype/src/utils/selection-analysis.test.ts`
- Test: `app/prototype/e2e/library.spec.ts`
- Test: `app/prototype/e2e/lumen-shell.spec.ts`

- [ ] **Step 1：写失败测试。** 覆盖搜索大小写/空串、当前工程优先、加载/空/部分失败；`deep→llmEnabled:true`、`quick→false`；只有 create+config+open 成功才允许 analysis；缺台词表先 `analysisRun`，再 `aiAnalyze`，失败保留真实原因。
- [ ] **Step 2：RED。** 分别运行 `npx tsx --test src/utils/selection-analysis.test.ts`、`pnpm exec playwright test e2e/library.spec.ts e2e/lumen-shell.spec.ts`；Expected：函数/新面板不存在，旧五步/暗色页面不满足 Lumen 导航与唯一主按钮断言。shell spec 覆盖三主页面、三 Tab role、44px 目标、键盘 focus、云端条 progressbar、无横向滚动。
- [ ] **Step 3：实现工程库。** 真实 `projectList`、搜索/刷新、真实首帧/无帧占位、继续选片；新建面板调用 `projectCreate → projectConfigSet → projectOpen`，模式说明不得把 quick 写成云端模式。
- [ ] **Step 4：实现扫描闭环。** 订阅真实 `onProgress(task='ai-analyze')`，支持取消、重试、保留已完成点；成本读取 `llmUsageSummary`，Key 状态读取 `llmProvidersGet`，没有额度字段就显示“未提供额度查询”，不造余额。
- [ ] **Step 5：接入新工作台骨架。** 移除步骤轨和旧 CTA；自由切换三 Tab，冷启动仍工程库，后台完成不强制跳 Tab。
- [ ] **Step 6：GREEN + 全量 + tag。** 新测试、旧前端测试、typecheck/build 全跑；按规格更新不再适用的旧断言，不删有效业务约束。提交 `feat(v3.1): rewrite project library and scan flow`，打 `v3.1-phase1`。

## Task 4：后端模型自评置信度兼容扩展

**阶段：** Phase 2（部分）

**Files:**
- Modify: `skills/muxi-pipeline/llm_hooks.py`
- Modify: `skills/muxi-pipeline/tests/test_ai_combo.py`
- Modify: `app/electron/lib/point-store.cjs`
- Modify: `app/electron/lib/point-store.test.mjs`
- Modify: `app/prototype/src/desktop/bridge.ts`

- [ ] **Step 1：Python RED。** 新测试要求模型点 `confidence:0.42` 原样落盘，1.2/-0.1 夹到 1/0，字符串/bool/NaN/缺失不生成 confidence，rule_candidates 不生成 confidence；先跑 `python -m unittest tests.test_ai_combo` 并确认失败。
- [ ] **Step 2：Python GREEN。** prompt schema 每个点增加 0..1 confidence 及“模型自评、不知道可省略”的说明；用独立 `normalize_confidence` 校验有限数值，复用 points_from_model 落盘，规则候选不补值。重跑 Expected：301+ 全过。
- [ ] **Step 3：Electron RED。** point-store 新测试覆盖 confidence clamp、非法值删除、旧点不变、upsert 保留其他元数据；先运行 `node --test electron/lib/point-store.test.mjs` 确认失败。
- [ ] **Step 4：Electron GREEN。** `normalizePoint` 仅接受 `typeof number && Number.isFinite`，clamp 0..1；否则 `delete out.confidence`。`AiPoint.confidence?: number` 注释明确模型自评、非统计校准。
- [ ] **Step 5：全量 GREEN + commit。** 跑 Electron/Python 全套和前端 typecheck；提交 `feat(v3.1): propagate model confidence through point data`。

## Task 5：候选池、三态、真实缩略图与抽查时间轴

**阶段：** Phase 2 完成

**Files:**
- Create: `app/prototype/src/components/selection/candidate-pool.tsx`
- Create: `app/prototype/src/components/selection/candidate-card.tsx`
- Create: `app/prototype/src/components/selection/review-timeline.tsx`
- Create: `app/prototype/src/utils/selection-candidates.ts`
- Test: `app/prototype/src/utils/selection-candidates.test.ts`
- Test: `app/prototype/e2e/candidates.spec.ts`

- [ ] **Step 1：写纯函数 RED。** 覆盖全部/未判断/已采纳/建议抽查/仅画面、台词或集号搜索、`confidence < 0.6` 才抽查、缺失 confidence 不猜、三态计数、accepted ID 顺序稳定。
- [ ] **Step 2：运行 RED。** `npx tsx --test src/utils/selection-candidates.test.ts`；Expected：导出不存在。
- [ ] **Step 3：实现纯函数后写 UI RED。** Playwright 覆盖三态再次点击取消、筛选/搜索、五态、无静态演示卡、真实帧失败占位、键盘展开抽查；先确认失败。
- [ ] **Step 4：实现候选池。** 16:9 区域、真实评分/钩子/时长/集号/文案；按可见卡片懒调用 `sampleFrames`，失败显示占位；不自动播放全部视频。
- [ ] **Step 5：实现真实抽查。** `previewResolve` → `mediaUrl`，区间错误显示 E-5001/真实原因；编辑走 aiPointsUpsert/Delete，失败回滚，删除提供 6 秒撤销与 Ctrl/Cmd+Z。
- [ ] **Step 6：GREEN + 全量 + tag。** 新测试+前端全套+typecheck/build；提交 `feat(v3.1): build candidate triage and review timeline`，打 `v3.1-phase2`。

## Task 6：已采纳点过滤贯穿组合预估

**阶段：** Phase 3（部分）

**Files:**
- Modify: `app/prototype/src/desktop/bridge.ts`
- Modify: `app/electron/lib/ipc/project-routes.cjs`
- Modify: `app/electron/lib/ipc-routes.test.mjs`
- Modify: `skills/muxi-pipeline/combo_planner.py`
- Modify: `skills/muxi-pipeline/tests/test_ai_combo.py`
- Create: `app/prototype/src/utils/selection-estimate.ts`
- Test: `app/prototype/src/utils/selection-estimate.test.ts`

- [ ] **Step 1：Electron RED。** 测试 `pointIds:['a']` 只把 `["a"]` 序列化进 CLI，未传不加参数，空数组不被 `|| points.json` 回退吞掉。
- [ ] **Step 2：Python RED。** 创建含两点的 fixture，过滤后 planner 只能读目标点；显式空集返回 `available:0, combos:[]` 且不报错。
- [ ] **Step 3：最小实现。** CLI 增加可选 `--point-ids` JSON；解析失败返回可读错误；加载后仅内存过滤，绝不重写 ai_highlight.json。
- [ ] **Step 4：前端 RED。** `estimateInput` 始终携带 accepted IDs，候选/参数变化使旧请求序号失效；150ms 防抖只结算最后一次。
- [ ] **Step 5：GREEN。** 跑三层新测试及相关旧测试；提交 `feat(v3.1): limit combo estimates to accepted candidates`。

## Task 7：组合参数、150ms 预估与高级 schema

**阶段：** Phase 3（部分）

**Files:**
- Create: `app/prototype/src/components/compose/compose-panel.tsx`
- Create: `app/prototype/src/components/compose/parameter-panel.tsx`
- Create: `app/prototype/src/components/compose/combo-grid.tsx`
- Create: `app/prototype/src/hooks/use-project-config.ts`
- Create: `app/prototype/src/hooks/use-estimate.ts`
- Modify: `app/prototype/src/utils/selection-estimate.ts`
- Test: `app/prototype/e2e/compose.spec.ts`

- [ ] **Step 1：UI/工具 RED。** 测试常用六组：内容风格、时长、条数、开场方式、去重、黄金3秒；高级区由 `projectConfigGet().schema` 动态生成且排除常用键；preferMode 先保存再预估。
- [ ] **Step 2：实现参数映射。** 内容风格→customHighlightAspects/customHookAspects；时长→minTotal/maxTotal；条数→quantityMode/customQuantity；去重→avoidSimilar；黄金3秒→goldenCut；开场方式只映射已有片头/偏好键，不新增配置键。
- [ ] **Step 3：实现预估。** 参数变化 150ms 防抖，领号丢弃过期回包；展示真实 `available/combos/warnings`，无可用组合显示真实约束，不造卡。
- [ ] **Step 4：实现组合网格基础。** 搜索、状态优先、评分、智能挑10、拖拽顺序；勾选与顺序进入 store。
- [ ] **Step 5：GREEN。** Playwright + estimate 单测 + 前端全套 + typecheck；提交 `feat(v3.1): add live compose parameters and combination grid`。

## Task 8：跨片段真实预览

**阶段：** Phase 3 完成

**Files:**
- Create: `app/prototype/src/components/compose/combo-preview.tsx`
- Create: `app/prototype/src/utils/selection-playback.ts`
- Test: `app/prototype/src/utils/selection-playback.test.ts`
- Extend: `app/prototype/e2e/compose.spec.ts`

- [ ] **Step 1：时间轴 RED。** 覆盖单段、跨段、开头5秒、完整、结尾5秒（跨多个 segments）、不足5秒、0/非法区间、E-5001。
- [ ] **Step 2：实现纯函数。** `resolvePlaybackSegments(segments, mode)` 返回带绝对区间与展示顺序的新数组；head/tail 必须在整组总时长上计算，不能只切第一段/最后一段。
- [ ] **Step 3：播放器 UI RED。** 测试真实 `previewResolve→mediaUrl`、切换片段加载、尾点暂停、播放/重播、错误/空态、键盘操作；确认失败。
- [ ] **Step 4：实现播放器。** 用真实 `video`，不伪造首帧或播放进度；清理 timeupdate/ended 监听，切组合取消陈旧异步结果。
- [ ] **Step 5：GREEN + 全量 + tag。** 新测试+前端全套+typecheck/build；提交 `feat(v3.1): add real multi-segment combo playback`，打 `v3.1-phase3`。

## Task 9：交付、体检阻断、双出口与交付清单

**阶段：** Phase 4 完成

**Files:**
- Create: `app/prototype/src/components/delivery/delivery-panel.tsx`
- Create: `app/prototype/src/components/delivery/delivery-preview.tsx`
- Create: `app/prototype/src/components/delivery/preflight-list.tsx`
- Create: `app/prototype/src/utils/selection-delivery.ts`
- Test: `app/prototype/src/utils/selection-delivery.test.ts`
- Test: `app/prototype/e2e/delivery.spec.ts`

- [ ] **Step 1：RED。** 覆盖 draft/mp4/both 配置、空选择不运行、真实 preflight fail 置顶阻断、未运行不伪 pass、只生成勾选且按 order、成功 manifest 精确记录、失败不写成功。
- [ ] **Step 2：实现交付。** 复用 Task 8 新播放器做整片预览；序列可排序；分段选择草稿/MP4；调用既有 `pipelineRun`，真实读取 `drafts/mp4Files`。
- [ ] **Step 3：实现 11 项体检。** 失败置顶、可定位、显示真实 detail；错误按现有错误码映射可操作动作；不覆盖旧草稿。
- [ ] **Step 4：实现 manifest。** 每个成功草稿记录 `{projectId,draftName,draftPath,comboId,pointIds,hookType,exportedAt}`，按 projectId 经 saveState 持久化；无法确定 comboId 的记录不得猜关联。
- [ ] **Step 5：GREEN + 全量 + tag。** 新测试+前端/Electron 全套+typecheck/build；提交 `feat(v3.1): rebuild checked draft and MP4 delivery`，打 `v3.1-phase4`。

## Task 10：复盘整体重写与精确草稿关联

**阶段：** Phase 5（部分）

**Files:**
- Rewrite: `app/prototype/src/pages/dashboard.page.tsx`
- Create: `app/prototype/src/components/review/review-kpis.tsx`
- Create: `app/prototype/src/components/review/hook-ranking.tsx`
- Create: `app/prototype/src/utils/selection-review.ts`
- Test: `app/prototype/src/utils/selection-review.test.ts`
- Test: `app/prototype/e2e/review.spec.ts`

- [ ] **Step 1：RED。** 覆盖无数据全“—”、KPI 只从 perfList/llmUsageSummary、draftName 精确匹配、同名/多组合歧义不关联、历史无 manifest 列“未关联”、消耗加权口径不伪造。
- [ ] **Step 2：实现关联与排行。** 只消费 Task 9 manifest + perfList；不使用名称包含/相似匹配，不把 score 当投放表现。
- [ ] **Step 3：实现复盘页。** 接 Lumen shell；KPI、钩子投放排行、加载/空/部分成功/失败五态；显示数据覆盖范围与未关联原因。
- [ ] **Step 4：GREEN + commit。** 新测试+前端全套+typecheck/build；提交 `feat(v3.1): rebuild review from exact delivery metrics`。

## Task 11：任务、素材、设置与旧工作台退役

**阶段：** Phase 5（部分）

**Files:**
- Rewrite: `app/prototype/src/desktop/index.tsx`
- Rewrite: `app/prototype/src/components/oneclick/workspace-shell.tsx`（或删除并由 lumen/app-shell 替代）
- Create: `app/prototype/src/components/lumen/utility-dialogs.tsx`
- Modify/remove: 仅已被新入口完全替代且无其他引用的旧 oneclick 组件/store/utils
- Test: `app/prototype/e2e/navigation.spec.ts`
- Modify: 受入口/视觉变更影响的既有前端测试

- [ ] **Step 1：RED。** 测试任务进度/取消、素材重定位、设置与供应商 Key 入口可达、Esc 关闭 alertdialog、冷启动工程库、后台任务不抢 Tab、无旧五步导航和暗色琥珀产品入口。
- [ ] **Step 2：实现三个工具入口。** 任务读取真实 task store/onProgress；素材调用现有 listEpisodes/probe 与目录重定位；设置复用真实 provider/key IPC，但重写 Lumen 外观，完整 Key 不进 DOM/日志。
- [ ] **Step 3：退役旧代码。** 用 grep 确认零产品引用后删除旧五步组件/store；保留仍被其他真实功能使用的共享工具，不能为“整体重写”误删有效业务逻辑。
- [ ] **Step 4：GREEN。** 新导航 spec + 前端全套 + Electron contract/boundary 测试 + typecheck/build；提交 `refactor(v3.1): retire legacy five-step workbench`。

## Task 12：响应式、五态、可访问性与最终验收

**阶段：** Phase 5 完成

**Files:**
- Create: `app/prototype/e2e/v31-acceptance.spec.ts`
- Update: `app/prototype/e2e/helpers/*` 与 `app/prototype/src/desktop/browser-mock.ts`（只放明确标注的测试 fixture）
- Create: `docs/superpowers/specs/2026-11-18-muxi-selection-v3-1-verification.md`
- Fix: 仅测试暴露的实际缺陷，每个先加 RED 回归测试

- [ ] **Step 1：建立真实五态 fixture。** loading/empty/normal/partial/failure 均由 mock IPC 返回驱动；桌面产品默认无演示数据。
- [ ] **Step 2：运行三视口验收。** 1440/1280/1024，三主页面及三 Tab；断言无横向滚动、遮挡、每屏唯一主按钮、console 0 error；保存截图到 `app/prototype/artifacts/v3.1/` 并逐张读取检查。
- [ ] **Step 3：可访问性验收。** 键盘全流程、focus-visible、44px 目标、200% 文本、reduced-motion、progressbar/alertdialog、状态文字+图形+颜色、对比度与无渐变。
- [ ] **Step 4：全量新鲜验证。** 依次跑 Electron、前端、Python、typecheck、build、Playwright；记录实际数量、exit code、既有 warnings 与新增 warning（必须为零新增）。
- [ ] **Step 5：提交与 tag。** 提交 `test(v3.1): verify responsive accessible selection desk`，打 `v3.1-phase5`。

## Task 13：整分支当前会话评审与修复

- [ ] 生成从 `v3.1-baseline` 到 HEAD 的 review package，由当前会话按规格、计划、ledger、Review Focus 自审；用户已明确不开子代理，最终报告必须说明这不是独立评审。
- [ ] **Review Focus：** 显式空 pointIds；跨工程状态泄漏；过期预估/预览回包；模型 confidence 缺省；跨片段 tail5；草稿精确关联；Key/日志脱敏；产品静态演示数据；旧视觉/步骤轨残留；1024px 与200%文本。
- [ ] Critical/Important 只做一轮集中修复，每项 RED→GREEN 后全量回归；Minor 记录 deferred，不擅自扩大范围。
- [ ] 最终 git diff/status/tag 检查；不 push、不合并 main，向用户报告分支、标签、验证证据、rulings 与 deferred minors。

## 迁移说明、假设与风险

- **Input：** 原 `start.page.tsx`、`oneclick.page.tsx`、`dashboard.page.tsx` 及 DesktopBridge 契约。
- **Output：** 同入口的 v3.1 三页面与全新交互状态，用户可见行为符合已批准规格。
- **假设：** 桌面壳保持挂载，创建后的扫描由全局 controller/store 承接；独立 HTML 预览不作为生产任务续跑保证。
- **风险：** 现有测试大量绑定五步 DOM，需要逐条区分“已批准移除的旧交互”与“必须保留的业务契约”；构建已有包体积/Page export warnings，不能把它们误报为本次新增。
- **缺口：** 没有真实额度 API 时只显示未提供；旧投放数据无 manifest 时只列未关联；本地规则点没有 confidence 时不显示模型置信度。
