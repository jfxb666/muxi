# 幕析选片台 v3.1 后续实施计划与验收标准

> 编制：2026-11-18。范围从 Task 6 开始；Task 1–5 不在本计划中继续扩 scope。
> 用户要求：完成本计划后暂停，不开始 Task 6；后续恢复前不得写产品代码。全程不开子代理。
> 上位规格：`docs/superpowers/specs/2026-11-18-muxi-selection-v3-1-design.md`；原始任务拆解：`docs/superpowers/plans/2026-11-18-muxi-selection-v3-1.md`。

## 1. 当前基线与不可变边界

- 分支：`feat/selection-v3.1`；工作区：`C:\Users\Administrator\Desktop\MUXI\muxi\.worktrees\selection-v3.1`。
- 已有回退点：`v3.1-baseline`、`v3.1-phase1`。Task 5 完成后提交候选池并打 `v3.1-phase2`，不提前打 Phase 3 标签。
- 不新增 IPC 方法；Task 6 只扩展现有 `comboEstimate` 的可选参数。
- 不重写 Python 组合算法、媒体渲染、剪映草稿引擎；只加必要的输入过滤和真实数据兼容字段。
- 产品运行禁止演示数据；mock 数据只能存在 Playwright/单测 fixture。失败、空值、未关联均如实显示。
- 所有新行为先写失败测试并保存 RED 证据，再最小实现到 GREEN；每阶段提交前跑相关全套测试、typecheck/build 和 `git diff --check`。
- 主按钮只保留产出栏“去交付”及真正当前主任务动作；普通卡片按钮不得使用主按钮样式冒充多个 CTA。

## 2. 全局验收门槛

### 2.1 数据与状态

1. 工程切换不泄漏候选判断、组合选择、预览、交付结果或复盘 manifest。
2. 所有候选、评分、置信度、组合、播放区间、成本、投放指标来自真实 bridge 结果；缺数据用“—”或真实原因。
3. 候选 `accepted|pending|rejected` 刷新后仍在；只有 accepted 进入组合预估；显式空 accepted 不回退全部点。
4. 扫描失败/取消保留已完成点；编辑失败回滚；删除可撤销；过期预估和预览回包不得覆盖新状态。

### 2.2 UI 与可访问性

1. 三主页面为工程库/选片台/复盘；选片台为候选池/组合编排/交付；无旧五步轨和暗色琥珀入口。
2. 1440×900、1280×800、1024×768 均无横向滚动、遮挡或不可达控件；内容区独立滚动，产出栏常驻。
3. 每屏覆盖 loading/empty/normal/partial/failure；加载不造内容，部分成功说明保留范围，失败给可执行动作。
4. 键盘可完成导航、筛选、编辑、选择、排序、预览、导出和关闭对话框；交互目标至少 44px；焦点可见且弹窗关闭后恢复。
5. 200% 文本、reduced-motion、progressbar/alertdialog、状态文字+图形+颜色、对比度均通过；无渐变/玻璃拟态。
6. 浏览器 console 0 error，新增构建 warning 为 0；既有包体积/Browserslist/default-only Page export warnings单独记录。

### 2.3 每个阶段的完成定义

- 新测试先失败且失败原因对应缺失行为，不接受仅环境错误作为产品 RED。
- 新测试、相关旧测试和全量测试通过；typecheck/build exit 0。
- 浏览器验收使用系统 Edge：`PLAYWRIGHT_CHANNEL=msedge`；截图必须实际读取检查，不能只生成文件。
- ledger 记录 commit、测试结果、偏差与 deferred；提交可回退。未满足任何一项不得宣称阶段完成。

## 3. Task 6：accepted 点过滤贯穿组合预估

**目标：** 让候选三态真正影响 Python 组合输入，而不改写原始 `ai_highlight.json`。

**实施顺序：**
1. Electron RED：`pointIds:['a']` 只序列化该 ID；未传不加 CLI 参数；`[]` 保持显式空集；非法 JSON 给可读错误。
2. Python RED：两点 fixture 过滤后只剩目标点；空集返回 `available:0, combos:[]`；原点文件内容/修改时间不变。
3. 最小实现：扩展现有 `comboEstimate({overrides, pointIds})` → `desktop:combo-estimate` → 可选 `--point-ids`；加载后仅内存过滤。
4. 前端 RED/GREEN：实现 estimate 输入快照、150ms 防抖和请求序号；accepted/参数变化使旧回包失效。
5. 跑 Electron/Python/前端相关与全量测试，提交 `feat(v3.1): limit combo estimates to accepted candidates`。

**验收：**
- AC6.1 未传 pointIds 与旧行为完全一致；`['a']` 不含 b；`[]` 明确为空，不能回退全部点。
- AC6.2 源点文件不被过滤操作改写，非法 ID/JSON 不崩溃、不伪造组合。
- AC6.3 连续修改参数只结算最后一次 150ms 请求；慢旧响应不能覆盖新结果。
- AC6.4 全 Electron、Python、前端测试和 typecheck 通过。

## 4. Task 7：组合参数、实时预估与组合网格

**目标：** 常用六项清晰可控，高级项由真实 schema 驱动，组合区只显示真实预估结果。

**实施顺序：**
1. UI RED：常用区包含内容风格、单条时长、出片条数、开场方式、去重、黄金3秒；无额外第七个常用组。
2. 参数映射：内容风格→现有 customHighlightAspects/customHookAspects；时长→minTotal/maxTotal；条数→quantityMode/customQuantity；去重→avoidSimilar；黄金3秒→goldenCut；开场只映射已有片头/偏好键。
3. 高级区：`projectConfigGet().schema` 动态生成并排除常用键；按 group 折叠，label/desc/type/min/max/options 原样驱动；不硬写“37项”。
4. `preferMode` 等变更先 `projectConfigSet` 成功，再触发预估；保存失败不回写假成功，显示真实错误。
5. 组合网格：真实 available/combos/warnings；搜索、状态优先、评分、智能挑10、拖拽及键盘排序；勾选与顺序写 store。
6. E2E 覆盖参数保存→预估→选择/排序→切工程隔离，提交 `feat(v3.1): add live compose parameters and combination grid`。

**验收：**
- AC7.1 六项常用控件值与真实 config 一致；高级区无重复键，刷新后配置仍在。
- AC7.2 预估只使用 accepted IDs；无解展示真实卡死约束/缺口，不能生成演示组合。
- AC7.3 智能挑10在不足10条时全选、超过10条按明确规则选10；手动勾选/顺序不被后续回包无故重置。
- AC7.4 键盘可完成选择与排序，1024px 下参数和网格均可达。

## 5. Task 8：跨片段真实预览（Phase 3 完成）

**目标：** 同一播放器处理组合与交付预览，头尾5秒按整组时间轴计算。

**实施顺序：**
1. 纯函数 RED：单段、跨段、full/head5/tail5、不足5秒、0/负/NaN区间、跨多段 tail5、E-5001。
2. 实现 `resolvePlaybackSegments`：输出规范化区间、整组偏移与播放顺序；输入不可变。
3. 播放器 RED：`previewResolve→mediaUrl`、真实片段切换、尾点暂停、重播、错误/空态、快速切组合、键盘控制。
4. 实现真实 `<video>`：media URL 白名单失败如实显示；清理监听器；异步领号取消陈旧结果；不伪造进度/首帧。
5. 全量前端测试、typecheck/build、Playwright；提交 `feat(v3.1): add real multi-segment combo playback`，打 `v3.1-phase3`。

**验收：**
- AC8.1 head5 从整组0秒开始，tail5 从整组末尾向前5秒，可跨两个以上原片片段；不足5秒播放全组。
- AC8.2 每段只播放指定区间，段末自动切下一段，整组结束暂停；重播从整组起点开始。
- AC8.3 快速切换组合时旧 resolve/mediaUrl 回包不替换新视频；非法区间显示真实错误。
- AC8.4 无真实媒体时显示失败，不用静态图或计时器伪装播放。

## 6. Task 9：交付、11项体检、双出口与 manifest（Phase 4 完成）

**目标：** 只导出勾选且排序后的真实组合，失败阻断，成功结果可精确追溯。

**实施顺序：**
1. 工具/UI RED：draft/mp4/both 配置、空选择不运行、preflight 未运行不显示通过、失败置顶阻断、只生成勾选且按 order。
2. 交付页：整片预览、序列排序、每条 draft/MP4 选择；调用既有 preflight 与 `pipelineRun`，读取真实 drafts/mp4Files。
3. 11项体检：失败优先、真实 detail、可定位到对应组合/配置；映射现有错误码和可操作动作；不覆盖旧草稿。
4. manifest：仅成功后按 projectId 持久化 `{projectId,draftName,draftPath,comboId,pointIds,hookType,exportedAt}`；无法唯一确定 comboId 时不猜。
5. 成功/部分成功/失败结果条显示真实条数和路径；失败绝不写成功 manifest。
6. 全量前端/Electron、typecheck/build、交付 E2E；提交 `feat(v3.1): rebuild checked draft and MP4 delivery`，打 `v3.1-phase4`。

**验收：**
- AC9.1 未选择组合、体检未运行或任一失败均不能运行导出；11项全过才解锁。
- AC9.2 draft/mp4/both 产生的 pipeline 参数与每条选择一致；未选组合不出包，顺序与网格一致。
- AC9.3 结果只来自 `drafts/mp4Files`，路径可复制/定位；E-7001/E-8001 显示真实层级原因。
- AC9.4 同名草稿、多组合来源或缺字段的 manifest 标为不可精确关联，不进入确定排行。

## 7. Task 10：复盘整体重写与精确关联

**目标：** 所有指标有来源，无数据不画假图。

**实施顺序：**
1. RED：无数据全“—”；KPI 只来自 perfList/llmUsageSummary；draftName 精确匹配；同名/多组合歧义不关联；历史无 manifest 显示未关联。
2. 实现 selection-review：只消费 Task 9 manifest 和真实 perf 数据；禁止名称包含/相似匹配，禁止把 score 当投放表现。
3. 重写 dashboard：Lumen shell、KPI、钩子投放排行、加载/空/部分成功/失败、数据覆盖范围和未关联原因。
4. 全量前端、typecheck/build、复盘 E2E；提交 `feat(v3.1): rebuild review from exact delivery metrics`。

**验收：**
- AC10.1 每个 KPI 可追溯到 API 字段或明确聚合公式；消耗加权口径不伪造。
- AC10.2 只有 projectId+draftName 唯一匹配才进入排行；旧数据/歧义数据明确列“未关联”。
- AC10.3 空数据不显示0冒充真实业务结果，API 部分失败保留可用部分并标注缺失。

## 8. Task 11：任务、素材、设置与旧工作台退役

**目标：** 三个全局入口真实可用，旧五步实现无产品引用。

**实施顺序：**
1. E2E RED：任务进度/取消、素材重定位、供应商/Key设置、Esc关闭alertdialog、冷启动工程库、后台任务不抢Tab。
2. 工具面板：任务接真实 task store/onProgress；素材接 listEpisodes/probe/目录重定位；设置接真实 provider/key IPC，外观重写为 Lumen。
3. 完整 Key 永不进入 DOM/日志；错误诊断脱敏；浮层使用 focus trap 和焦点恢复。
4. grep 确认零产品引用后删除旧五步组件/store；仍被真实功能使用的共享工具保留。
5. 前端全套、Electron contract/boundary、typecheck/build；提交 `refactor(v3.1): retire legacy five-step workbench`。

**验收：**
- AC11.1 顶栏任务/素材/设置均可键盘到达并关闭，真实操作可完成，后台进度不抢当前 Tab。
- AC11.2 页面源码/构建入口无旧五步导航、旧工作台 store 或暗色琥珀产品入口。
- AC11.3 Key 只显示 masked 值，测试 DOM/console/诊断文本均无完整 Key。

## 9. Task 12：三视口、五态与全量验收（Phase 5 完成）

**实施顺序：**
1. 建立明确标注的 IPC fixture 驱动 loading/empty/normal/partial/failure，不把 fixture 注入桌面默认路径。
2. 在1440/1280/1024逐一走工程库、候选池、组合、交付、复盘；保存并读取截图，记录实际缺陷。
3. 跑键盘、200%文本、reduced-motion、44px、焦点、语义、对比度、无渐变和 console 检查；缺陷先 RED 再修。
4. 顺序运行全量 Electron、前端、Python、typecheck、build、Playwright；记录实际测试数、exit code 和 warnings。
5. 写 `docs/superpowers/specs/2026-11-18-muxi-selection-v3-1-verification.md`，提交 `test(v3.1): verify responsive accessible selection desk`，打 `v3.1-phase5`。

**验收命令（工作目录均在 worktree）：**
```bash
cd app && pnpm run test:lib
cd app/prototype && pnpm test && npx tsc --noEmit && pnpm run build
cd app/prototype && PLAYWRIGHT_CHANNEL=msedge npx playwright test
"C:/Users/Administrator/Desktop/MUXI/muxi/tools/pyenv/portable/python.exe" -m unittest discover -s skills/muxi-pipeline/tests
```

**最终验收：** 第2节全部通过；所有测试 exit 0；无新增 warning；截图人工检查完成；verification 文档列明任何无法执行的真实桌面/媒体测试，不得用 mock 结果冒充实机验收。

## 10. Task 13：当前会话整分支评审与交付报告

- 因用户明确“不开子代理”，由当前会话从 `v3.1-baseline..HEAD` 自审；这不是独立评审，报告中必须明确该证据限制。
- 重点审查：显式空 pointIds、工程隔离、过期回包、confidence缺省、tail5跨段、草稿精确关联、Key脱敏、演示数据、旧视觉残留、1024px/200%文本。
- Critical/Important 集中修复，每项 RED→GREEN 后全量回归；Minor记录 deferred，不扩 scope。
- 最终报告：分支、提交、标签、测试证据、rulings、未实机验证项、deferred minors；不 push、不合并 main。

## 11. 标签、依赖与恢复顺序

| 顺序 | 阶段 | 依赖 | 提交/标签 |
|---|---|---|---|
| 1 | Task 6 accepted 过滤 | Task 5 | 独立提交，无阶段标签 |
| 2 | Task 7 组合参数/网格 | Task 6 | 独立提交 |
| 3 | Task 8 真实预览 | Task 7 | `v3.1-phase3` |
| 4 | Task 9 交付 | Task 8 | `v3.1-phase4` |
| 5 | Task 10 复盘 | Task 9 manifest | 独立提交 |
| 6 | Task 11 工具/退役 | 三页面功能完整 | 独立提交 |
| 7 | Task 12 总验收 | 全部功能 | `v3.1-phase5` |
| 8 | Task 13 自审 | 全量 GREEN | 修复提交与最终报告 |

**当前暂停点：** 只交付 Task 5 及本计划；不得自动进入 Task 6。用户明确恢复后，从 Task 6 的 Electron RED 开始。
