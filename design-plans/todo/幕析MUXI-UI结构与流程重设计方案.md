# 幕析 MUXI · 界面结构、信息层级与交互路径重设计方案

Written against: `8b565de`

> 产出方式：按 `ui-skills-root` 路由（topic=redesign / stack=Tailwind3 + motion/react + cn / intent=完整设计方案），选 3 个互补 skill：
> - `frontend-design`（创意层）：定方向、重构界面结构与信息层级；
> - `baseline-ui`（约束层）：守住交互、动效、排版的工程底线；
> - `improve-ui`（交付层）：用 Contract / Runtime / Correction 证明每个改动，计划写入 `design-plans/`，不改产品源码。
>
> 本报告是**设计方案**，不是实现。所有"性能状态与优势"均来自原型中已存在的真实数据字段，不虚构能力。

---

## 0. 设计方向（frontend-design）

- **Purpose**：把"本地离线、一部剧一个工程、一键出片"的短剧切片工具，做成新手能一眼走完、老手能一屏掌控批量任务的生产工具。
- **Tone**：refined utilitarian（克制、精密的工业工具感）——承接已落地的 SaaS 极简视觉，不推翻主题。
- **Differentiation（记忆点）**：**"产出即指标"**——把原本藏在驾驶舱/任务中心的性能与优势数据（可生成条数、分析进度、成本、钩子梯队、任务吞吐），提升为贯穿首页与工作台的**状态语言**，让"我现在能不能出片、出了多少、花了多少、还剩多久"在任意一步一眼可见。
- **约束**：Tailwind3 语义 token、`motion/react`、`cn`；沿用 `theme.json` 双主题与 `global.css` 的 `.ui-*/.u-*` 组件，不引入新 token 体系。

---

## 1. 现状诊断（重点改进问题）

用 improve-ui 的 Contract/Runtime/Correction 取证，按视觉呈现相关度排序，列出**重设计必须解决**的问题：

| # | 问题 | Contract | Runtime（原型证据） | Correction（方案里的落点） |
|---|---|---|---|---|
| P1 | 性能与优势数据被隔离在驾驶舱，主流程看不到 | 用户诉求"性能状态与优势更直观体现" | 可生成条数仅在 `oneclick-topbar.tsx:47-51` 小字；梯队/成本/回流在 `dashboard.page.tsx` 独立页；首页 `start.page.tsx` 只有四节点状态点 | 设"产出状态带"，把真实指标上移到首页与工作台顶部（见 §3.1/§3.2） |
| P2 | 首屏找不到"下一步"，项目库信息层级平铺 | baseline-ui「空态/主行动明确」+ improve-ui 层级 | `start.page.tsx:570-711` 工具条 5 个按钮并列、列表行信息密集，无主次；"继续上次工程"无入口（启动已改为不跳页） | 建立"主行动 → 状态 → 明细"三级层级，加工作区继续入口（见 §3.1） |
| P3 | 工作台阶段切换的"进入条件/下一步"靠猜 | 用户诉求"步骤顺序清晰、逻辑连贯" | `cockpit-flow.tsx` 五节点可点击资格由 `reachable` 判定，但 filler 文案与锁态原因不显式；阶段 1 完成门禁在 footer、阶段 2 门禁在另一 footer | 统一"下一步卡"，把进入条件、当前目标、解锁原因集中一处（见 §3.2） |
| P4 | 流程分支反馈分散：错误走全局 toast、进度在任务中心 | baseline-ui「错误显示在动作发生处」 | `start.page.tsx` 多处 `pushToast(error)`；进度仅在任务中心抽屉 `task-center.tsx`；两者物理分离 | 分级反馈：动作内联错误 + 全局状态带进度（见 §4） |
| P5 | 同一细节两种写法（一致性） | better-ui「同一细节两种写法 = finding」 | `start.page.tsx:761` `accent-[hsl(var(--color-brand-primary))]` vs `dashboard.page.tsx:168` `accent-[color:var(--brand-primary,#f59e0b)]`（后者变量未定义，靠 fallback 兜底） | 统一到 `--color-brand-primary`（见 §6） |

> 被证伪、不作为改动依据：按压 scale `0.985/0.993`（better-ui 规定一致的项目约定是 preference 而非 finding）；全站自定义 easing 与 240ms 反馈（属既有动效语言，改之等于发明产品意图）。

---

## 2. 设计语言（现状，必须承接）

- **Surfaces**：`surface-base/raised/elevated` 三级冷中性灰阶（classic-amber `hsl(220 …)` / deep-ocean `hsl(225 …)`）。
- **Accent**：每视图一个——`brand-primary`（点睛），语义色 `status-success/warning/error` 与 `type-hook`。
- **Type**：`text-title`(26) / `text-title-section`(18) / `text-body`(15) / `text-caption`(13) / `text-micro`(12)；数据必须 `u-num`（`tabular-nums`）。
- **Shape/Motion**：圆角 `--r-sm/md/lg` = 8/10/12；反馈 ≤200ms、只动 transform/opacity、尊重 `prefers-reduced-motion`。
- **Owners**：token 归 `theme.json` → `tailwind.config.ts`；组件归 `global.css` 的 `.ui-*/.u-*`；页面归 `src/pages/*`。

---

## 3. 页面 / 模块布局重构

### 3.1 首页 · 项目库（`start.page.tsx`）

**新的信息层级（自上而下，三级）**：

```
┌ 顶栏 desktop-topbar：品牌 | 引导 | 设置 | 环境状态灯 ────────────┐
│                                                                  │
│ [一级·主行动区]  项目库            [回项目库建工程/新建(主 CTA)]   │
│   一句话定位：一部剧一个工程，素材都留本机                          │
│                                                                  │
│ [一级·产出状态带] ← 新增：跨工程概览，性能与优势的集中表达           │
│   可出片 N 条 · 已完成 M 部 · 分析中 K 部 · 本机累计 LLM 成本 ¥X   │
│   （数据：comboEstimate / task.store / llmUsageSummary 真实字段）   │
│                                                                  │
│ [二级·继续工作区] ← 新增：承接"启动不跳页"                          │
│   ⏵ 继续「上次工程」· 停在 阶段2打点        [打开工作台]            │
│   （数据：projectCurrent / ProjectSummary.stage）                  │
│                                                                  │
│ [二级·工程列表]  一行一剧：缩略 | 剧名+画布/打开时间 | 四节点 | 语境按钮 │
│                                                                  │
│ [三级·工具条]  驾驶舱 · 刷新 · 批量工厂 · 批量导入（降为次要操作）   │
└──────────────────────────────────────────────────────────────────┘
```

**关键改动**：
1. 把 `批量工厂/批量导入/刷新` 从与主 CTA 并列降为三级工具条，主 CTA 只留"新建项目"——解决 P2 的平铺问题。
2. 新增**产出状态带**（P1）：用现有 `ui-card` + `u-num`，读 `projectList()` 汇总 + `llmUsageSummary()`，无数据显示 `—` 而非编造。
3. 新增**继续工作区**（P2）：读 `projectCurrent()`，展示"继续上次工程 + 阶段"，点击走既有 `openProjectToWorkspace`。这让"每次打开先到首页"变成优势——用户明确看到从哪继续。
4. 空态保持现有 `CollapsibleGuide` + `EmptyState`，主行动唯一。

### 3.2 工作台（`oneclick.page.tsx`）

**新的信息层级**：

```
┌ OneclickTopbar：项目库 | 剧名 | 产出带(可生成 N 条) | 驾驶舱 | 任务 | 设置 ┐
│ [产出状态带·工作台版]  本剧：N 条可出片 · 分析 a/b 集 · M 点 · 成本 ¥X      │
│ [CockpitFlow 五节点]  素材 → 分析 → 打点 → 成片 → 导出（真实数字+副标题）    │
│ ┌ 下一步卡 ← 新增：统一的"进入条件/当前目标/解锁原因" ────────────────┐    │
│ │ 当前：阶段 2 打点 ｜ 目标：保留≥1个高光/钩子点 ｜ 下一步：去成片(已解锁) │   │
│ └──────────────────────────────────────────────────────────────────┘    │
│ 主工作区(阶段1素材 / 2打点 / 3成片)  │ 右侧控制台(参数/点详情/导出)         │
│ 吸底主操作：开始分析/去打点 或 用这版去成片 或 合成导出                    │
└────────────────────────────────────────────────────────────────────────┘
```

**关键改动**：
1. 顶栏"可生成 N 条"升级为**产出状态带**（P1），补上分析进度、点数、成本——全部来自 store 已有字段（`estimate`/`tags`/`points`/`llmUsageSummary`）。
2. 新增**下一步卡**（P3）：把分散在 `StageImportFooter`/`StageMarkFooter`/`CockpitFlow` 的门禁条件与下一步，收敛成一张卡片，明确显示：当前阶段 → 进入条件 → 目标 → 下一步按钮状态与锁定原因。
3. 阶段切换维持 `setStage`，不新增路由；卡片只是把既有语义显式化。

### 3.3 驾驶舱（`dashboard.page.tsx`）

定位为"深度分析层"，不再承担"能不能出片"的判断（那已上移到产出状态带）。保留钩子评分分布、梯队看板、投放回流、LLM 成本、A/B 实验五块。修 P5（checkbox accent 统一），空态主按钮"回项目库建工程"保持不变。

### 3.4 首启向导（`onboarding-panel.tsx`）

四步结构不变（环境→素材→AI→出片）。优化：末步"去导入素材"已按上一轮改为 `navigateTo('oneclick')`，本方案确认该出口；保留跳过/关闭/Esc 三通道。

---

## 4. 关键交互说明与流程优化

### 4.1 主流程（冷启动 → 出片）

```
打开应用 → Splash(环境预取) → 首页项目库
   ├─ 首次使用 → 首启向导(可跳过) → 回首页
   ├─ 有上次工程 → "继续工作区"卡 → 点开 → 工作台对应阶段
   ├─ 新建 → 选目录 → projectCreate → 工作台阶段1
   └─ 打开已有 → projectOpen → 工作台对应阶段

工作台阶段1(素材)：选目录 → 开始分析 → [进度在产出带+任务中心]
   └─ 分析完成 → 下一步卡解锁"去打点" → 阶段2
工作台阶段2(打点)：时间轴加/删点 → 点详情 → 质量面板
   └─ ≥1点 → 下一步卡解锁"去成片" → 阶段3
工作台阶段3(成片)：勾选组合 → 预览 → 合成导出 → 草稿落库
   └─ 产出状态带刷新"可出片 N 条"
```

**流程优化点**：
- **F1 进入条件显式化**（对应 P3）：每阶段的"能否进入下一步"由 `derivePipelineStages` 真实判定，UI 用下一步卡显示"已解锁/还差什么"，不再让用户猜灰按钮原因。
- **F2 分支反馈分层**（对应 P4）：动作级错误（创建/导入失败）内联到发生处（`.ui-error`）；任务级进度进产出状态带（全局可见）+ 任务中心（明细）；非动作通知才用 toast。
- **F3 状态可回退**：工作台任意阶段→顶栏"项目库"；驾驶舱→"返回项目库"；首启任意步可跳过/关闭。分支与返回路径闭合。
- **F4 批量并行**：批量工厂保持"先分析后出片"队列，产出状态带实时聚合 N 部剧状态，无需逐个打开。

### 4.2 反馈与性能状态呈现规则

- **性能状态**（真实字段）：分析进度 `analyzeProgress`、任务吞吐 `task.store`、可出片 `estimate`、成本 `llmUsageSummary`、钩子梯队 `dashboard-data`。
- **优势表达**：把"本地离线/数据不出网/一部剧一个工程不串数据"做成首页状态带的副文案（现有定位语已含此义，提升到主行动区）。
- **动效约束**（baseline-ui）：状态带数字变化用 `number-roll`（现有组件，控制在 ≤200ms）；只动 transform/opacity；`prefers-reduced-motion` 降级；不新增渐变/glow。

---

## 5. Reuse（复用清单，不造新 primitive）

- `ui-card` / `u-glass`：产出状态带、下一步卡容器。
- `u-num`（tabular-nums）：所有指标数字。
- `ui-btn--primary` / `--secondary` / `--ghost`：主/次/工具三级按钮。
- `CockpitFlow` + `derivePipelineStages`：阶段状态与数字，直接复用。
- `number-roll` / `pipeline-progress` / `status-dot`：数字/进度/状态点。
- `projectCurrent()` / `comboEstimate()` / `llmUsageSummary()` / `task.store`：真实数据源。
- Exemplar：`src/components/oneclick/cockpit-flow.tsx`、`src/components/ui/`。

---

## 6. Changes（需重点改进的问题 → 实施清单）

1. `src/pages/start.page.tsx`
   - Change：新增产出状态带、继续工作区卡；工具条降级为三级。
   - Preserve：项目库列表行语义、四节点迷你进度、空态引导、所有既有操作。
   - Verify：首页可见跨工程指标；有上次工程时出现"继续"卡且点击进对应阶段。
2. `src/pages/oneclick.page.tsx`
   - Change：顶栏产出带扩展；新增下一步卡（进入条件/目标/解锁原因）。
   - Preserve：三阶段主内容、吸底主操作、快捷键、任务中心。
   - Verify：每阶段卡片显示正确解锁态；锁定态给出"还差什么"。
3. `src/pages/dashboard.page.tsx`
   - Change：`accent-[color:var(--brand-primary,#f59e0b)]` → `accent-[hsl(var(--color-brand-primary))]`（P5）；空态保持。
   - Preserve：五块看板与空态引导。
   - Verify：复选框随主题变色，无 fallback 琥珀。
4. `src/components/desktop-topbar.tsx` / `src/components/onboarding/onboarding-panel.tsx`
   - Change：确认状态灯与首启末步出口；非破坏性操作不引入 AlertDialog（避免 slop）。
   - Preserve：现有引导/设置/环境状态语义。
5. 全局错误呈现（跨页）
   - Change：动作级失败由 toast 改内联（`.ui-error`），需一个共享 error-inline 模式；**这是唯一可能需要的新 primitive**，放在 `src/components/ui/`，供首页创建/导入与设置页复用。
   - Preserve：非动作性通知仍用 toast。

---

## 7. Validation

- Product：新手打开 → 首页看到产出带与继续卡 → 一键进工作台 → 三阶段按"下一步卡"走完 → 出片后指标刷新；老手首页直达批量工厂。
- Interface：`start/oneclick/dashboard` 三页 × 空态/有数据/分析运行中/失败 四态 × 1440/1280/1080 断点。
- System：确认复用既有 token/组件，无并行样式体系；无新增渐变/glow/自定义 easing。
- Repository：`pnpm run typecheck` → 0；`pnpm --filter prototype run build` → exit 0；`pnpm run test` → 367 passed（含 contrast-audit）。
- Browser：修复 #1（字体名缺失）后用 Playwright 指定 Edge 逐态截图复核。

## 8. Stop conditions

- 若"产出状态带"所需数据字段（`llmUsageSummary` 等）在特定环境不可用 → 显示 `—`，不编造；不做假数据。
- 若新增 error-inline primitive 与既有 `.ui-error` 冲突 → 停，优先复用 `.ui-error`。
- 若改动需要触碰 electron 主进程或 `core/*` 模板文件 → 停，超出本方案范围。

## 9. Design documentation

- 验收后：把"产出状态带 = 跨工程/本剧性能与优势的统一表达位"与"下一步卡 = 阶段门禁的唯一显式出口"两条决策，记入 `app/AGENTS.md` 的 Styling Policy 或新建 `DESIGN.md`（当前无 DESIGN.md）。
