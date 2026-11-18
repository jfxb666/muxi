# 实施计划 · ui-status-band

分支：`feat/ui-status-band`（从 `main@8b565de` 建，携带未提交改动）
基线：typecheck 0；test 367/367 全绿
规格来源：`幕析MUXI-UI设计方案-像素君审核与调整.md`

> 范围纪律（YAGNI）：只做**能真实取到字段**的 3 个切片。审核文档 A-1 提到 `etaSeconds`/`durationMs` 作为运行时摘要字段，但核查 `bridge.ts` 后确认 `TaskProgressEvent` **没有** `etaSeconds`、`durationMs` 只在草稿/成本结构里——故本计划**不实现剩余时间文案**，只用 `analyzeProgress.{current,total,percent}` 与 env `summary.worst`。虚构字段一律不写。

---

### 任务 1（RED）：为"工程置顶排序"写失败测试
- 文件：`src/utils/library-order.test.ts`（新建）
- 要做的：测试纯函数 `orderProjectsWithCurrentFirst(projects, currentId)`：
  1. `currentId` 命中项返回到数组首位；
  2. 其余项保持原相对顺序（稳定）；
  3. `currentId` 为 null / 未命中时原样返回；
  4. 不修改入参（不可变）。
- 验证：`pnpm run test` 中该测试**失败**（函数未实现）—— 确认 RED 是因功能缺失，非语法错误。

### 任务 2（GREEN）：实现置顶排序纯函数
- 文件：`src/utils/library-order.ts`（新建）
- 要做的：导出 `orderProjectsWithCurrentFirst<T extends { id: string }>(items: T[], currentId: string | null): T[]`，用 `filter` + `find` 实现，不改入参。
- 验证：`pnpm run test` → 任务 1 测试全绿；`pnpm run typecheck` → 0。

### 任务 3（接线）：首页工程列表消费置顶排序
- 文件：`src/pages/start.page.tsx`
- 要做的：`refresh()` 里 `setProjects(result.projects)` 改为 `setProjects(orderProjectsWithCurrentFirst(result.projects, result.currentId))`；顶部 import 该函数。行组件 `data-resume` 由 `project.id === currentId` 决定（保留现有视觉，仅加属性供 QA）。
- Preserve：`projectList` 其余字段、列表行所有动作、空态。
- 验证：`pnpm run typecheck` → 0；契约测试（任务 4）通过。

### 任务 4（RED→GREEN）：置顶行为的契约守卫
- 文件：`tools/library-order-contract.test.mjs`（新建，仿 `startup-home-contract.test.mjs`）
- 要做的：读 `start.page.tsx` 源码，断言 `setProjects(` 调用中包含 `orderProjectsWithCurrentFirst` 且传入 `result.currentId`。
- RED：先写断言→失败；GREEN：任务 3 已接线→通过。
- 验证：`pnpm run test` → 全绿。

### 任务 5（RED）：为"运行状态摘要文案"写失败测试
- 文件：`src/utils/runtime-summary.test.ts`（新建）
- 要做的：测试纯函数 `runtimeSummaryText(input)`：
  1. 无分析任务、env=pass → `'环境就绪 · 可以出片'`；
  2. 分析中、current=3/total=5 → `'环境就绪 · 分析 3/5 集'`（**不含虚构的剩余时间**）；
  3. env=warn/fail → `'环境就绪 · N 项建议修复'`（N 来自 summary.warn+fail）；
  4. 字段缺失（analyzeProgress=null、env=null）→ 返回保守默认 `'正在准备运行环境…'`，不编造。
- 验证：`pnpm run test` 中该测试失败（函数未实现）→ RED。

### 任务 6（GREEN）：实现运行状态摘要纯函数
- 文件：`src/utils/runtime-summary.ts`（新建）
- 要做的：导出 `runtimeSummaryText({ worst, warn, fail, analyze })`，`analyze` 形如 `{current,total}|null`；按任务 5 四分支返回字符串；无数据给保守默认。
- 验证：`pnpm run test` → 任务 5 全绿；`pnpm run typecheck` → 0。

### 任务 7（接线）：工作台顶栏消费运行摘要
- 文件：`src/components/oneclick/oneclick-topbar.tsx`（含 `src/pages/oneclick.page.tsx` 评估后未改）
- **实现口径调整（评审后确认，2026-11-17）**：原计划"topbar 收 `runtimeNote` prop + page 计算"经评审，改为 **topbar 内部自订阅**——与 `desktop-topbar.tsx` 的 envCheck 订阅模式完全同构、摘要本就是顶栏的一部分，内聚性更好，且避免为传一个值改 page。此为实现口径更新，非遗漏。
- 要做的：topbar 从 store 读 `analyzeProgress`，内部 `useEffect` 订阅 `desktop.envCheck()` + `onEnvStatus`（带 alive 守卫与 unsubscribe），调用 `runtimeSummaryText({ env, analyze })`，在剧名下方以 `text-micro text-text-muted`（次要信息比剧名小一号，正确的信息层级）单行显示，带 `data-testid="runtime-summary"`。
- Preserve：`estimate` 徽标、驾驶舱/任务/设置按钮、快捷键、三阶段内容。
- 验证：`pnpm run typecheck` → 0；`pnpm run build` → exit 0；运行摘要文案由任务 5/6 单测覆盖。

### 任务 8（A-6 术语统一，最小改动）
- 文件：`src/components/oneclick/oneclick-topbar.tsx`
- 要做的：第 2 行注释 `可出片条数` → `可生成条数`（唯一出现处，UI 文案本就已是"可生成"，仅注释不一致）。
- 验证：`grep -rn 可出片 src/` 无结果；`pnpm run test` → 全绿。

### 任务 9（全量验证 + 两段式评审）
- 验证：`pnpm run typecheck` → 0；`pnpm --filter prototype run build` → exit 0；`pnpm run test` → 全绿（367 + 新增）。
- 评审 ① 规格符合度：逐条对照本计划任务 1-8；评审 ② 代码质量：DRY/YAGNI/可读性。
- 真实运行：`pnpm --filter prototype run dev` 起服务，Edge 截图首页（置顶行）+ 工作台（运行摘要）。

---

## 停止条件
- 若任务 7 接线需要触碰 `core/*` 模板文件或 electron 主进程 → 停，超出范围。
- 若运行摘要取不到 env 数据 → 用保守默认文案，不编造。

## 不做（明确排除）
- A-1 的剩余时间/ETA（字段不存在）；A-2 的可展开摘要组件（范围膨胀，另立分支）；A-5 按钮高度回归（会改变既有视觉，另立分支）。
