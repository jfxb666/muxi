# 选片台 v3.1 验收记录

- 分支：`feat/selection-v3.1`（worktree `.worktrees/selection-v3.1`）
- 基线：`v3.1-baseline`（Electron 426 / 前端 391 / Python 301 全绿）
- 覆盖提交：`25e8512` … `206ae0b`（共 15 个产品/文档提交，见第 6 节）
- 阶段标签：`v3.1-phase1` … `v3.1-phase7`
- 验收时间：2026-11-19（Windows，Node v24.21.0 / pnpm 12.11.2，Playwright 走系统 Edge `PLAYWRIGHT_CHANNEL=msedge`）
- 验收人：实现者本人（当前会话自审，**不是独立评审**，限制见第 7 节）

## 1. 全量测试证据（本次一次性顺序执行）

| 命令 | 结果 | exit |
| --- | --- | --- |
| `cd app && pnpm run test:lib` | tests 434 / pass 434 / fail 0 | 0 |
| `cd app/prototype && pnpm test` | tests 385 / pass 385 / fail 0 | 0 |
| `cd app/prototype && npx tsc --noEmit` | 无输出 | 0 |
| `cd app/prototype && pnpm run build` | Rspack compiled with 9 warnings | 0 |
| `cd app/prototype && PLAYWRIGHT_CHANNEL=msedge npx playwright test` | 56 passed / 0 failed（13 个 spec 文件，1.0m） | 0 |
| `python.exe -m unittest discover -s skills/muxi-pipeline/tests` | Ran 309 tests, OK | 0 |

基线对比：Electron 426→434（+8：confidence 归一的 5 条 + point-store 的 3 条）、前端 391→385（退役旧五步/旧复盘/旧引导的单测共 -35，新增 v3.1 纯函数 +29，含自审补充的显式空集 2 条与弹窗回焦 3 条）、Python 301→309（+8：`--point-ids` 过滤与 confidence）。

### 9 个构建 warning（全部为既有项，非本次引入）

1. Rspack asset size limit（vendor/pages chunk 体积）——基线即存在。
2. 同上的 size 提示第二条。
3–5. `dashboard/oneclick/start` 三页 wrapper 的 default-only Page export linking warning——入口由 `rspack.config.ts` 自动生成，基线即存在。
6–7. dashboard/oneclick 页的「Page」命名导出提示（与上同源）。
8–9. Browserslist 数据 8 个月未更新。

Python 侧仅 `test_aspect.py` 的 ResourceWarning，基线即存在。

## 2. 阶段验收（AC 逐条对应）

| 阶段 | 标签 | 关键验收断言（真实数据/真实失败语义） |
| --- | --- | --- |
| Lumen 外壳 | `v3.1-phase1` 前（`25e8512`/`864b298`） | 主按钮 `#C72D31` 白字 5.46:1；旧主题迁移到 `lumen`；弹窗初始聚焦/焦点循环/空弹窗不抢焦点/Esc 关闭回焦 |
| 工程库与桌面壳 | `v3.1-phase1` | 三页导航与三 Tab 键盘可达、目标 ≥44px、无横向滚动；`projectCreate→setProjectConfig→projectOpen` 真实顺序，失败即停；deep/quick 分别写 `llmEnabled` |
| 候选三态 | `v3.1-phase2` | 采纳/待定/放弃可再点取消；筛选计数真实；缩略图用 `previewResolve→mediaUrl` 真实首帧（失败显示原因）；`upsert/delete` 失败回滚 + 6 秒撤销；`confidence` 只在模型真给时显示并标注「非校准概率」 |
| 组合参数与网格 | Task 7（`4df1d64`，不含标签） | 常用六项真实写回；未保存参数也驱动预估；`pointIds` 等于已采纳数；换工程清空勾选 |
| 采纳过滤 | Task 6（`47b63fc`） | `--point-ids` 只在内存过滤，空数组返回 0 条并给过滤提示，未传保持旧行为 |
| 跨段预览 | `v3.1-phase3` | 头/尾 5 秒按整组时间轴跨段计算；段接段播放；无媒体时如实报错不伪装播放 |
| 交付 | `v3.1-phase4` | 11 项体检未跑/失败一律阻断并置顶；只出勾选且按 order；mp4 要不到 = 部分成功；manifest 仅成功后按 `projectId` 落盘 |
| 复盘 | `v3.1-phase5` | `draftName` 精确相等才计入 KPI；重复导出只算一次；无数据全给「—」不画 0；排行只列本次交付的候选点，消耗显示「—」 |
| 全局入口与旧五步退役 | `v3.1-phase6` | 任务/素材/设置三面板真实可用、Esc 关闭回焦；Key 只显示掩码；后台进度不抢 Tab；零产品引用后删除旧五步 |
| 三视口五态验收 | `v3.1-phase7` | 见第 3 节 |

## 3. Task 12 验收矩阵（`e2e/acceptance.spec.ts`，14 用例）

视口：1440×900 / 1280×800 / 1024×768。每视口 4 条：

1. 工程库：加载 → **失败态**（接口报真实原因，`role="alert"`）→ 正常态 → 搜索空态；全程 `documentElement.scrollWidth - clientWidth ≤ 0`。
2. 选片台：三 Tab（候选池/组合编排/交付）+ 复盘，纯键盘 Enter 切换；无横向溢出。
3. 交付与复盘：走真实体检按钮（`重新体检`）→ 报告出现「还不能导出」或「体检全部通过」；复盘空数据时每个 KPI 的数值位是「—」（`数据覆盖` 为行数计数，跳过）。
4. 200% 文本（`documentElement.style.fontSize = '200%'`）：同样无横向溢出、Tab 可达。

全局 2 条：

5. `prefers-reduced-motion: reduce` 下交互元素 `transition-duration` 为 `0s`。
6. `.lumen-control` / `.lumen-card` / `.lumen-output-bar` 的 `background-image` 不含 `gradient`。

**五态覆盖位置**：加载与失败在工程库/交付体检/复盘（`perfFailed`/`usageFailed`/`unlinkedReason`/`emptyReason` 各有独立提示）；部分成功在交付（mp4 缺失）与体检（失败项置顶）；空态在候选池、组合网格、复盘、素材面板。loading/empty/partial/failure 一旦出现均带真实原因文本，不使用演示数据。

## 4. 本轮发现并修复的真实缺陷

| # | 缺陷 | 根因 | 修复 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `lumen.css` 从未被导入，候选卡采纳按钮被固定底栏遮挡 | 样式文件只存在于仓库，没有 `@import` | `global.css` 顶部 `@import './styles/lumen.css'` + `.lumen-main` 加 `scroll-padding-block` | candidate-pool E2E 由失败转通过 |
| 2 | 独立页 `start.html → oneclick.html` 丢掉当前工程 | 整页刷新后 store 内存态消失 | 落盘 `selection.v3.1.recent` + 跳转前 `flushPersistedState()` | compose.spec「独立页打开工程保留工作区」 |
| 3 | 写盘去抖队列在整页跳转时丢数据 | 250ms 去抖未 flush | `createPersistQueue` + `flushPersistedState()` | `desktop-state.test.ts` |
| 4 | 组合网格「可用 3 条」却 0 行 | `applyComposeInput` 的 order 只保留手选序号 | 新预估行追加进 order（手选在前） | selection-compose 单测 |
| 5 | 禁用按钮无法被键盘聚焦，听不到「再选 N 条」 | 原生 `disabled` 跳过 Tab 序列 | 改 `aria-disabled` + 阻止点击 + `lumen-control-disabled` | keyboard-path E2E |
| 6 | 工程库读取失败被读成空工程库 | 桥只返回 `{currentId, projects}` | 桥支持 `ok:false + error`；页面抛错；失败态 `role="alert"` | acceptance「工程库失败态」 |
| 7 | 桌面壳内点「继续选片」后选片台显示「尚未选择工程」 | 壳与页面同时调 `projectCurrent()`，页面先拿到 `null` 即放弃 | 工程身份写进地址 `?project=`，页面优先按地址 `projectOpen`；回填结束前显示「正在打开工程…」 | acceptance 全部 3 视口 |
| 8 | 复盘页单独打开没有当前工程，误报「没有交付记录」 | 复盘页自身不回填工程 | 抽出 `openCurrentProject()` 复用 | review.spec、acceptance |
| 9 | 复盘 KPI 缺 `data-metric-value`，无法逐一断言 | 数值 span 无标识 | dashboard 加 `data-metric-value` | acceptance 复盘空数据 |
| 10 | 浏览器预览整页跳转后 mock 桥失效 | 每个页面模块各自调用 `installBrowserMock()`，`window.desktop` 被换新 | mock 暴露 `__MUXI_BROWSER_BRIDGE__`，`getDesktop` 优先复用它 | compose/delivery/review E2E |
| 11 | useReview 加载失败仍保留旧数据 | `catch` 未清 `review` | `setReview(null)` + 加载态 `{loading && !review && !error}` | review.spec 失败态 |

## 5. 明确无法在本次环境实机验证的内容

以下项**只用测试夹具或单元测试覆盖，不代表已实机验收**：

1. **Electron 真机渲染**：全部 E2E 跑在浏览器预览（系统 Edge）上，mock 桥替代 IPC。桌面窗口内的真实排版、原生菜单、系统字体回退未截图确认。
2. **真实媒体播放**：无真实 `offsets.json` 与 mp4，`previewResolve`/`mediaUrl` 由夹具按真实语义拆分（`EP_SEC=60`）。跨段接段播放、`tailSec` 真实取点未在真实素材上验证。
3. **真实出片**：`pipelineRun` 成功/部分成功/失败均来自夹具注入；真实 FFmpeg 渲染、剪映草稿落盘、mp4 目录可写性未验证。
4. **真实投放报表与 LLM 记账**：`perfList`/`llmUsageSummary` 无真实文件；KPI 关联（`draftName` 精确匹配）只用夹具验证正确性，未用平台导出的真实报表核对。
5. **云端 LLM 与供应商 Key**：`llmTest`/`llmProviderTest` 在预览态恒为失败，真实连通性、Key 写入主进程、诊断脱敏只做了代码路径审查与夹具断言。
6. **200% 文本与对比度**：200% 用 `documentElement.style.fontSize` 模拟浏览器文字缩放，非真实系统级缩放；对比度为静态审计（`wcag-contrast`）与 design token 推导，未逐元素取真实渲染色测量。
7. **自动更新**：`updateCheck/updateDownload/updateInstall` 为夹具，未实机验证升级流程。

## 6. Task 13 自审补充（`a60eda3` / `040776e`）

自审重点核对：显式空 `pointIds`、工程隔离、过期回包丢弃、`confidence` 缺省、`tail5` 跨段、草稿名精确关联、Key 脱敏、演示数据、旧视觉残留、1024px/200% 文本。结论：以上路径实现正确，另补两条此前缺少回归保护的契约：

1. `src/utils/selection-empty-set.test.ts`：没有采纳点时必须真的把 `[]` 发给组合器（退化成 `undefined` = 未传 = 全部点，会显示用户没采纳过的组合）。
2. `src/utils/modal-focus.test.ts`：点遮罩关闭时当前焦点可能已落到 `<body>`，`restoreFocus()` 仍必须把焦点交还触发按钮。

顺手删除不可达的旧引导/顶栏组件（`src/components/onboarding/*`、`src/components/desktop-topbar.tsx`，后者只被前者引用）。自审后复跑：Electron 434/434、前端 385/385、Python 309/309、typecheck exit 0、build exit 0（同一个 9 warning）、Playwright 56/56。

### 记录在案的 Minor（不扩 scope）

- `src/desktop/error-boundary.tsx` 仍用旧语义类（`bg-surface-base`/`text-text-primary`/`ui-btn`）。这些 token 在 `src/data/theme.json` 里已映射到 Lumen 色值，因此不会出现暗色残留，但类名风格与新界面不统一。
- `src/hooks/use-review.ts` 的钩子排行把 `point.hook_score`（0–100 钩子强度）放进 `score` 字段；`src/desktop/bridge.ts:469/555` 中的 `score` 是 0–1 的 `AiPoint.score`。两处都不当作投放表现，界面也标注了「非投放表现」，但字段命名容易误读。
- 1024px 视口下顶栏不换行，依赖验收用例的「无横向溢出」断言守住；未做专门的窄屏重排。

## 7. 提交与标签

```
040776e test(v3.1): match AiPoint fixture shape in empty-set test
a60eda3 test(v3.1): pin explicit empty-set and modal focus contracts
1ccbd47 docs: record v3.1 acceptance evidence and limitations
206ae0b test(v3.1): verify responsive accessible selection desk      v3.1-phase7
20afa8c feat(v3.1): retire the legacy five-step workbench            v3.1-phase6
7fe1228 feat(v3.1): replace legacy global panels with real desk panels
fcfa449 feat(v3.1): rebuild review from exact delivery metrics       v3.1-phase5
2534342 feat(v3.1): rebuild checked draft and MP4 delivery           v3.1-phase4
4f7779b feat(v3.1): add real multi-segment combo playback            v3.1-phase3
4df1d64 feat(v3.1): add live compose parameters and combination grid
47b63fc feat(v3.1): limit combo estimates to accepted candidates
9286cc7 docs: detail remaining v3.1 implementation acceptance
785ee4c feat(v3.1): build candidate triage and review timeline       v3.1-phase2
e19bced feat(v3.1): propagate model confidence through point data
9ed91f6 feat(v3.1): rebuild project library and desktop shell         v3.1-phase1
4e4b7ba feat(v3.1): replace workbench state with project-scoped store
864b298 fix(v3.1): complete Lumen accessibility and theme migration
25e8512 feat(v3.1): add Lumen foundation and application shell
370273d docs: align v3.1 plan task boundaries
910d5b7 docs: plan selection desk v3.1 TDD implementation
```

未 push、未合并 `main`。

## 8. 证据限制

- 全部实现、审查与验收由当前会话（实现者本人）完成，**没有独立评审**。用户明确要求「不开子代理」，因此原计划中的独立评审被替换为自审，Critical 判断可能受实现偏置影响。
- 第 4 节列出的缺陷都是跑测试时真实采到的失败，修复后重新采到通过；但缺陷清单本身来自本人视角，可能遗漏未被测试覆盖的路径。
- 旧五步 E2E（22 条）在 Task 3 重写后即为红，Task 11 随旧界面退役一并删除并重写为 v3.1 契约；退役前的「既有红」结论经 `git stash` 在 `47b63fc` 上复跑证明非 Task 7 引入。