# 幕析 MUXI · 首页改版与五设计 Skill 协同方案 v1

> **v1.1 修正（2026-11-14 全量走查后）**：本文档原代码片段使用了 `text-body-sm` 与 `text-title-sm`，
> 这两个类在 `theme.json` 的 fontSize 里**根本不存在**（全应用共 41 处误用，见走查台 SYS-12）。
> 已全部替换为真实存在的 `text-body`（14px）与 `.ui-title-section`（18px）。
> 全量走查结果见同目录 `幕析MUXI-设计走查台.html`（92 条发现，含 11 条 BLOCKER）。
>
> 日期：2026-11-14
> 范围：S1 项目库（首页）UI 补全 + 五个设计 skill 的调用链路梳理
> 交付形态：**方案文档，未改动任何现有项目文件**
> 证据口径：所有结论均标注 `文件:行号` 或实测工具输出；推断项显式标注「推断」

---

## 第一部分 · 判断依据

### 0. 先说结论

首页不是「设计得不好看」，而是**三类问题叠在一起**：

| 类别 | 数量 | 性质 |
|---|---|---|
| A 确定性缺陷 | 4 项 | 是 bug，与设计品味无关，必须先修 |
| B PRD 写了但没实现 | 5 项 | 规格欠账，照 PRD 补即可 |
| C PRD 没写但首页确实缺 | 6 项 | 需要新增设计决策 |

最严重的一条不在首页外观上，而在**任务中心从首页不可达**——截图 3 里那 3 个失败任务，用户一旦退回首页就再也找不回来了。

---

### A. 确定性缺陷（先修这四条）

#### A1 顶栏渲染了两次 ← 截图 1 最显眼的问题

两处各挂了一个 `DesktopTopbar`，叠加成两条：

- `muxi/app/prototype/src/desktop/index.tsx:127-129` — 外壳在 `page === 'start'` 时挂一次
- `muxi/app/prototype/src/pages/start.page.tsx:166` — 页面自己又挂一次

PRD 5.3 规定 AppChrome 只有一条 56px。这是纯粹的重复渲染，删掉页面内那一处即可。

#### A2 「失败」红字对比度 3.54:1，不达标

`task-center.tsx:66` 用 `text-status-error`，卡片底色是 `bg-surface-base`（同文件 :63）。

用 design-token-bridge 的 `validate_contrast` 实测本项目真实 token：

```
status-error (#D92626) on surface-base (#1C1917) = 3.54:1
AA 正文要求 4.5:1  →  不通过
```

字号是 `text-micro`（12px），属于「正文」而非大字，不能用 3:1 的大字豁免。截图 3 里那个暗淡的「失败」就是它。

#### A3 进度条轨道几乎看不见

`task-center.tsx:70` 轨道用 `bg-surface-raised`，而卡片底是 `bg-surface-base`（:63）：

```
surface-raised (#2D2725) on surface-base (#1C1917) = 1.19:1
WCAG 1.4.11 非文本对比度要求 3:1  →  不通过
```

截图 3 里三条进度条看起来是「一条灰线」，就是因为轨道和底色几乎同色。

#### A4 封面占位文字对比度不足

`start.page.tsx:65` 占位底 `bg-surface-elevated`，:79-80 文字 `text-text-muted/70`：

```
text-muted (#A89B94) on surface-elevated (#3E3632) = 4.37:1  →  已低于 4.5
再叠 70% 不透明度，实际更低
```

有真实封面时看不出来（截图 1 就是这种情况），但「未探测画布」的工程会命中。

---

### B. PRD 写了但没实现（规格欠账）

对照 `幕析MUXI-PRD-v3.0-功能与UI可执行.md` 的 S1 章节：

| # | PRD 要求 | 出处 | 当前实现 | 差距 |
|---|---|---|---|---|
| B1 | 元信息 `12 集 · 1280×720 · 上次 11-13` | PRD:303 | `start.page.tsx:258-265` 只有画布 + 上次打开 | **缺集数** |
| B2 | 加载态用 3 张骨架卡 | PRD:307 | `start.page.tsx:198-201` 一行「正在读取本机工程…」 | 形态不符 |
| B3 | 错误态内联 error 条 + 重试 | PRD:308 | `start.page.tsx:290-294` 浮层 toast，无重试按钮 | 形态不符、无补救动作 |
| B4 | 目录丢失 → 标「目录已移动」+「重新定位」 | PRD:315 | 全项目无此逻辑 | **完全缺失** |
| B5 | 右上角阶段色状态胶囊 | PRD:304 | `start.page.tsx:85-87` 在封面**左上**，白色半透明，无阶段色 | 位置与语义都不符 |

**B1 有个便宜可捡**：`ProjectCover` 在 `start.page.tsx:42` 已经调用了 `listEpisodes` 拿分集列表，却只用它取首帧、把 `episodes.length` 丢掉了。集数**已经在内存里**，只是没往上传。补这条几乎零成本。

---

### C. PRD 没写、但首页确实缺（你问的「缺失项」）

#### C1 没有搜索

全 `src` 检索确认首页零搜索框。但阶段 3 的 `compose-grid.tsx:272-275` 已有一套成熟的搜索 + 筛选 + 排序 + 保存视图实现（`composeSearch/composeFilter/composeSort`，store 见 `oneclick.store.ts:69-70,193-194`）。

**工程数一旦超过一屏，找剧只能靠眼睛扫。** 这是首页最刚性的缺口，且轮子已经在仓库里了。

#### C2 没有「继续上次」

`project-registry.cjs:79` 的 `list()` 已按 `lastOpenedAt` 倒序排，但首页只是把它渲染成卡片网格。用户每天开工的真实动作是「继续昨天那部」，现在要两步：认出卡片 → 点「打开工程」。

缺一个**首屏直达的续做入口**。

#### C3 任务中心从首页不可达 ← 最严重的逻辑断裂

- `TaskCenter` 只挂在 `oneclick.page.tsx:144`
- 首页顶栏 `desktop-topbar.tsx:75-99` 只有：引导、环境状态灯、设置

**后果**：素材分析失败（截图 3 的 exit 2）→ 用户退回首页想看看怎么回事 → 没有任何入口 → 只能重新打开工程再点任务。失败信息在首页彻底断链。

#### C4 环境体检与失败原因不联动

顶栏状态灯（`desktop-topbar.tsx:82-99`）点开的是设置抽屉。但「素材探测失败 exit 2」大概率就是 ffmpeg/ffprobe 环境问题，两者之间**没有任何指引关联**。用户看到 exit 2 不会想到去点那个绿灯。

#### C5 工程只能增不能删

`project-registry.cjs` 只有 `create / open / update`，无 `delete`。建错的工程永远留在首页。

#### C6 引导有三处，互不知情

- `desktop/index.tsx:148` 全局 `OnboardingPanel`
- `start.page.tsx:281-287` 首页底部「重新看一遍引导」
- `oneclick.page.tsx:186` 工作台 `WorkflowGuideCard`

三套引导文案各写各的，用户会被反复教育同一件事。

---

### D. 顺带发现的流程逻辑问题（影响首页该显示什么）

这几条虽在首页之外，但决定了首页卡片该显示什么状态，一并列出：

**D1 阶段门禁过松**
`oneclick-topbar.tsx:40`：
```ts
const stageUnlocked = (target) => target === 1 || materialDir !== '';
```
只要选过目录就解锁阶段 2/3，**不检查是否分析完、是否有打点**。截图 2 正是「尚未运行产线，缺少 subs_abs.tsv」却已经能点阶段 2 和 3。

**D2 失败重试是定时器赌博**
`task-center.tsx:34`：
```ts
window.setTimeout(() => window.dispatchEvent(new Event('muxi:analyze')), 50);
```
赌 `MaterialGrid` 能在 50ms 内挂载完成。机器慢一点就丢事件，重试静默失败。

**D3 exit 2 没有诊断分流**
`project-library-routes.cjs:127` 只把 stderr 前 200 字符原样回传。用户看到「exit 2」无法区分是 ffmpeg 缺失、目录为空、还是视频损坏。

---

## 第二部分 · 修改方案

### ① 首页结构调整建议

#### 给非技术同事的一句话说明

> 现在的首页像「一个文件夹图标列表」。改完之后像「工作台的家」：
> 顶部一条导航（不再重复），进门先看到**昨天没做完的那部剧**和**有没有任务出错**，
> 中间是能搜能筛的剧集卡片，右侧不再空着。

#### 线框（≥1280 桌面）

```
┌──────────────────────────────────────────────────────────────────────┐
│ [幕] 幕析  项目库          [🔍 搜索工程]      ● 可以出片  ⏱ 任务 ③  ⚙ │ 56  ← 只有一条
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌── 继续上次 ────────────────────────┐  ┌── 需要你处理 ③ ─────────┐ │
│  │ [封面] 老婆才是大明星,我摆摊全民追捧 │  │ ⚠ 素材分析失败 × 3      │ │  ← 新增
│  │        阶段 2 打点 · 12 集 · 已打 8 点│  │   exit 2 · 可能是 ffmpeg │ │
│  │        昨天 18:42                   │  │   [查看详情] [一键重试]  │ │
│  │                    [ 继续打点 → ]   │  │ ─────────────────────── │ │
│  └────────────────────────────────────┘  │ ✓ 环境 5/5 通过          │ │
│                                          └─────────────────────────┘ │
│                                                                      │
│  全部工程 12    [全部▾] [素材▾] [打点▾] [成片▾]   最近打开▾  [＋新建] │  ← 新增筛选条
│  ──────────────────────────────────────────────────────────────────  │
│  ┌────────────┐ ┌────────────┐ ┌────────────┐                        │
│  │ 封面  [打点]│ │ 封面  [素材]│ │ 封面  [成片]│  ← 阶段胶囊移到右上   │
│  │ 剧名        │ │ 剧名        │ │ 剧名        │     并带阶段色        │
│  │ 路径省略    │ │ 路径省略    │ │ ⚠ 目录已移动│                      │
│  │ 12集·1280×720│ │ 8集·未探测 │ │ 12集·1280×720│  ← 补集数            │
│  │ 上次 11-13  │ │ 上次 11-12  │ │ 上次 11-10  │                      │
│  │ [打开工程]  │ │ [打开工程]  │ │ [重新定位]  │  ← 丢失目录变按钮     │
│  └────────────┘ └────────────┘ └────────────┘                        │
│                                                                      │
│  第一次用？[看 90 秒引导]     设置 / 片尾库 / 模板库在工作台右侧抽屉    │  ← 引导收敛为一处
└──────────────────────────────────────────────────────────────────────┘
```

#### 结构变化对照

| 区块 | 现在 | 改后 | 为什么 |
|---|---|---|---|
| 顶栏 | **两条**（A1） | 一条，加搜索框 + 任务入口 | 修 bug + 补 C1/C3 |
| 首屏第一屏 | 页头文字 + 刷新/新建 | **继续上次** + **需要你处理** 双卡 | 补 C2/C3，把日常动作提到首屏 |
| 工程列表上方 | 无 | 筛选条（阶段 / 排序 / 计数） | 补 C1，复用 compose-grid 范式 |
| 卡片元信息 | 画布 + 日期 | **集数** + 画布 + 日期 | 补 B1，数据已在内存 |
| 卡片状态胶囊 | 封面左上、白色 | **右上、阶段色** | 补 B5，照 PRD:304 |
| 卡片异常态 | 无 | 目录丢失 → 「重新定位」 | 补 B4 |
| 加载 | 一行字 | 3 张骨架卡 | 补 B2 |
| 错误 | 浮层 toast | 列表区内联条 + 重试 | 补 B3 |
| 页脚引导 | 三处重复 | 收敛为一处入口 | 修 C6 |

**保持不变**：暖炭深色底、琥珀主色、14px 正文、4px 栅格、三列断点（≥1280 三列 / 1080–1279 两列 / <1080 一列）。这套在 `theme.json` 里已定稿为 `layoutMode: UTILITY`，不另起一套。

---

### ② 需新增的功能清单

按优先级排，每条标明数据来源与预估改动面。

#### P0 · 必做（修 bug + 补断链）

| # | 功能 | 数据来源 | 改动位置 | 量级 |
|---|---|---|---|---|
| 1 | 删掉重复顶栏 | — | `start.page.tsx:166` 删一行 | 1 行 |
| 2 | 首页任务入口 + 未读角标 | `useTaskStore` 已是全局 store | `desktop-topbar.tsx` 加按钮；`desktop/index.tsx` 挂 `TaskCenter` | 小 |
| 3 | 「需要你处理」异常卡 | `useTaskStore.tasks.filter(status==='failed')` | 首页新增区块 | 中 |
| 4 | 失败红字改达标色 | token 调整 | `theme.json` 的 `status-error` 提亮 | 小 |
| 5 | 进度条轨道改 `surface-elevated` | — | `task-center.tsx:70` | 1 行 |
| 6 | 卡片补集数 | `listEpisodes` 已调用，回传 length | `start.page.tsx:42` 上提状态 | 小 |
| 7 | 内联错误态 + 重试 | 现有 `refresh()` | `start.page.tsx:198-201, 290-294` | 小 |

**关于 #4 的取值建议**：把 `status-error` 从 `hsl(0 70% 50%)` 提到约 `hsl(0 72% 62%)`，在 `surface-base` 上可达 ~4.6:1。**改完必须用 `validate_contrast` 复测**，不要凭感觉调。

#### P1 · 该做（日常效率）

| # | 功能 | 数据来源 | 说明 |
|---|---|---|---|
| 8 | 搜索工程（剧名 / 路径） | 前端过滤 `projects` | 直接抄 `compose-grid.tsx:121-148` 的过滤范式 |
| 9 | 「继续上次」大卡 | `projects[0]`（registry 已倒序） | 按钮文案随 stage 变：继续导入 / 继续打点 / 继续成片 |
| 10 | 阶段筛选 + 排序 | `project.stage` / `lastOpenedAt` | 复用 compose-grid 的筛选条视觉 |
| 11 | 3 张骨架卡 | — | 照 PRD:307 |
| 12 | 目录丢失检测 + 重新定位 | 需新增 IPC `projectRelocate` | 照 PRD:315，**需后端配合** |
| 13 | 阶段胶囊移到右上 + 阶段色 | `project.stage` | 素材=muted / 打点=brand / 成片=success |

#### P2 · 可延后

| # | 功能 | 说明 |
|---|---|---|
| 14 | 删除 / 归档工程 | 需新增 registry `delete` + IPC，属破坏性操作，要二次确认 |
| 15 | 保存视图 | compose-grid 已有该能力，工程数 >20 才有价值 |
| 16 | 引导收敛 | 三处合并为一个 `OnboardingPanel`，首页只留入口 |
| 17 | exit 2 诊断分流 | 后端按 stderr 分类，回传「缺 ffmpeg / 目录空 / 文件损坏」+ 对应动作 |

#### 配套的流程修正（不在首页，但建议同批做）

- **D1 门禁收紧**：`stageUnlocked` 改为
  - 阶段 2 需 `tags?.episodes?.length > 0`（已分析出分集）
  - 阶段 3 需 `points.length > 0`（至少有一个打点）
  - 未解锁时 `title` 说明缺什么，而不是单纯灰掉
- **D2 重试去掉 setTimeout**：改为 store 里置 `pendingAnalyze` 标记，`MaterialGrid` 挂载时 `useEffect` 消费该标记。事件不再靠计时赌博。

---

### ③ 五个设计 Skill 的逻辑流程梳理

> 这一节回答的是：做这次首页改版时，**taste-skill / ui-design-brain / impeccable / shadcn MCP / design-token-bridge 该按什么顺序用、各自产出交给谁**。

#### 3.1 关键发现：它们之间没有任何自动交接

读遍五个 skill 的源文件与工具 schema，**没有发现任何跨 skill 的产出物引用**：

- taste-skill 与 ui-design-brain 的正文里，检索不到 `DESIGN.md`、`design-tokens.json`、`components.json`
- `DESIGN.md` 只有 impeccable 自己读写
- 两个 MCP 共 16 个工具**全部是纯字符串进出，不落盘**

**结论：所谓「五个 skill 的流水线」目前不存在，需要人工串。** 谁先谁后、产出怎么传，必须由执行者显式约定。这是当前最大的不合理之处。

#### 3.2 风格冲突：taste-skill 不适合这个产品

| 维度 | taste-skill | ui-design-brain | MUXI 实际 |
|---|---|---|---|
| 版面 | 一屏一节、左右等边 | 克制留白、有意不对称 | 三栏高密度工作台 |
| 图像 | 真实照片主导 | 数据与控件主导 | 剧集封面 + 表格 + 时间轴 |
| 文案 | 每屏 60–80 词营销语言 | 功能性微文案 | 「12 集 · 1280×720」 |
| 定位 | Persuade（说服） | Enterprise / Dashboard | `theme.json` 写明 `layoutMode: UTILITY` |

impeccable 用 Modes 区分 Persuade / Operate，**MUXI 属于 Operate**。

> **建议：不要把 taste-skill 的 gate 套在工作台和首页上。**
> 它的检查项（照片主导、一屏一节、营销文案密度）在这个产品上会大面积 FAIL，而这些 FAIL 是**规格错配，不是质量缺陷**。强行消项会把工具型界面改成营销落地页。
>
> taste-skill 的合理位置：将来做 MUXI 官网 / 下载页时单独启用。本次首页改版**只取它的排版纪律**（间距节奏、层级克制），不跑它的 gate。

#### 3.3 重复能力：对比度检查有三处

| 来源 | 检查时机 | 粒度 |
|---|---|---|
| token-bridge `validate_contrast` | 设计期，静态 | token 两两配对 |
| impeccable detector | 代码编辑后 | 扫描实际用法 |
| taste-skill consistency | 渲染后 | 截图级 gate |

**建议只保留前两处**：token-bridge 定基线，impeccable 查实际落地。taste-skill 那层随 gate 一起不启用。

**token-bridge 的实测坑（本次跑出来的，不是推断）**：

1. **不吃 `hsl()`**。本项目 `theme.json` 全部是 `hsl(38 92% 50%)` 这种写法，直接喂进去返回
   `"CSS custom properties found but none could be mapped to design tokens."`
   必须先转 hex。
2. **会削掉语义前缀**。`--color-text-primary` 被提取成 `primary`、`--color-text-muted` 变成 `muted`，语义丢失，回填时会撞名。
3. **输出是无差别笛卡尔积**。12 个颜色跑出 66 对，其中 40 对「失败」——但绝大多数是「文字色 vs 文字色」「底色 vs 底色」这类**根本不会同时出现的组合**，是噪声。

> **正确用法**：只人工挑「前景色 × 背景色」的真实组合看。本次这样筛出 2 个真缺陷（A2 / A3），而不是被「40 项失败」吓到。

#### 3.4 shadcn MCP 的落地前提没满足

7 个工具里有 3 个（`get_project_registries` / `list_items_in_registries` / `search_items_in_registries）**明确要求项目根有 `components.json`**，而本仓库**没有这个文件**。

另外工具描述里提到的 `init_project`，**在当前暴露的 7 个工具里并不存在**——这是个能力缺口，初始化只能走 CLI。

> **风险提示（推断，未实测）**：本项目已有 `theme.json` → `tailwind.config.ts` 的自定义 token 体系。直接 `shadcn init` 会引入它自己的一套 CSS 变量主题，与现有 token **并存打架**。
>
> **建议**：本次首页改版**不引入 shadcn**。所需的搜索框、筛选下拉、骨架卡、状态胶囊，用现有 Tailwind 语义类 + 仓库里已有的 `compose-grid` 范式手写即可，成本低于接入 + 调和两套 token。真要用 shadcn，先单独做一次「引入并调和 token」的独立任务，不要和首页改版混在一起。

#### 3.5 推荐调用顺序（无冲突版）

```
① impeccable init / document
   输入：现有代码 + theme.json + PRD
   产出：PRODUCT.md、根目录 DESIGN.md（YAML token + 八节规范）
   作用：把「已有设计语言」固化成唯一真源，后面所有人都读它
        ↓
② design-token-bridge  extract → validate → generate
   输入：theme.json 的 colors（先转 hex！）
   产出：universal tokens JSON → 对比度报告 → CSS 变量文本
   作用：定基线、抓 A2/A3 这类缺陷；修完复测
   注意：只人工筛真实前景×背景组合，忽略笛卡尔积噪声
        ↓
③ ui-design-brain
   输入：DESIGN.md + 本次要做的组件清单
   产出：组件范式选型（搜索框 / 筛选条 / 骨架屏 / 空态 / 状态胶囊）
   作用：按 Enterprise / Dashboard 预设出结构，不套营销预设
        ↓
④ 手写实现（本次不接 shadcn，理由见 3.4）
   输入：③ 的范式 + ② 的 token
   产出：start.page.tsx 等实际代码
   约束：遵循 app/agents.md 的 Styling Policy——用 Tailwind 语义类，
         不在页面代码里直接写 var(--color-*)
        ↓
⑤ impeccable critique / audit / polish
   输入：改完的代码
   产出：走查报告
   作用：查实际落地的对比度、间距、字号、状态齐备度
   Windows：走 scripts\impeccable.cmd；Electron 需开
            --remote-debugging-port=9222 再用 detect --cdp，
            否则降级为源码扫描

（taste-skill 本次不启用 gate，理由见 3.2；留待官网项目）
```

#### 3.6 落地约束备忘

- **taste-skill 的 Stop hook 在本仓库大概率落空**（推断）：它按 `$CLAUDE_SKILL_DIR` → `$CLAUDE_PLUGIN_ROOT` → `$CLAUDE_PROJECT_DIR` → `$HOME` 顺序找脚本。skills 装在 `MUXI\.claude\`，而 git 仓库根是 `MUXI\muxi`，`PROJECT_DIR` 候选路径对不上。宿主若不设 `CLAUDE_SKILL_DIR`，hook 静默不执行。Node 24 满足其 22+ 要求。
- **impeccable 首跑会下载自包含 exe** 并用 certutil 校验，不需要 Node。
- **DESIGN.md 的 YAML token 与 token-bridge 的 universal tokens 之间没有官方互转器**，需要自己写一层映射。这是①→②交接的实际工作量所在。

---

## 第三部分 · 关键代码片段（可运行）

以下代码使用项目**真实存在的 token 与 bridge API**，遵循 `app/agents.md` 的 Styling Policy（Tailwind 语义类，不直接写 CSS 变量）。

### 片段 1 · 修双顶栏（P0-1）

```tsx
// muxi/app/prototype/src/pages/start.page.tsx
// 删除第 166 行这一整行，外壳 desktop/index.tsx:127 已经挂过了：
- <DesktopTopbar current="start" onOpenSettings={() => setSettingsOpen(true)} />
```

同时删掉该文件里已不再需要的 `settingsOpen` state 与页尾 `<SettingsDrawer>`（:108, :295），因为外壳 `desktop/index.tsx:149` 也挂了一份，同样是重复。

### 片段 2 · 卡片补集数（P0-6）

把 `ProjectCover` 里已经拿到的分集数上提，避免重复 IPC：

```tsx
// start.page.tsx —— 用回调把已 fetched 的集数交给父组件
function ProjectCover({
  project,
  onEpisodeCount,
}: {
  project: ProjectSummary;
  onEpisodeCount?: (n: number) => void;
}) {
  // ...existing state...
  useEffect(() => {
    let alive = true;
    void (async () => {
      const listed = await desktop?.listEpisodes?.(project.sourceDir);
      if (!alive) return;
      if (listed?.ok) {
        onEpisodeCount?.(listed.episodes.length);   // ← 新增：数据本来就有，只是之前丢了
        if (listed.episodes.length === 0) { setFailed(true); return; }
        const media = await desktop!.mediaUrl(listed.episodes[0].path);
        if (alive && media.ok && media.url) setUrl(media.url);
        else if (alive) setFailed(true);
      } else if (alive) setFailed(true);
    })();
    return () => { alive = false; };
  }, [project.sourceDir, onEpisodeCount]);
  // ...render 不变，但占位文字去掉 /70：
  //   className="... text-text-muted"  ← 修 A4
}
```

父组件持有计数并渲染元信息：

```tsx
const [episodeCounts, setEpisodeCounts] = useState<Record<string, number>>({});

const handleCount = useCallback((id: string, n: number) => {
  setEpisodeCounts((prev) => (prev[id] === n ? prev : { ...prev, [id]: n }));
}, []);

// 卡片内，替换 start.page.tsx:258-265 的元信息行：
<div className="flex items-center justify-between gap-snug text-micro text-text-muted">
  <span className="u-num">
    {episodeCounts[project.id] != null ? `${episodeCounts[project.id]} 集 · ` : ''}
    {project.canvas ? `${project.canvas.width}×${project.canvas.height}` : '未探测画布'}
  </span>
  <span className="u-num">
    {project.lastOpenedAt ? `上次 ${project.lastOpenedAt.slice(5, 10)}` : ''}
  </span>
</div>
```

### 片段 3 · 搜索 + 阶段筛选条（P1-8 / P1-10）

复用 `compose-grid` 的过滤范式，纯前端派生，不引入新状态库：

```tsx
type StageFilter = 'all' | 1 | 2 | 3;
type SortKey = 'recent' | 'title' | 'stage';

const [keyword, setKeyword] = useState('');
const [stageFilter, setStageFilter] = useState<StageFilter>('all');
const [sortKey, setSortKey] = useState<SortKey>('recent');

const visibleProjects = useMemo(() => {
  const kw = keyword.trim().toLowerCase();
  const filtered = projects.filter((p) => {
    if (stageFilter !== 'all' && p.stage !== stageFilter) return false;
    if (!kw) return true;
    return p.title.toLowerCase().includes(kw) || p.sourceDir.toLowerCase().includes(kw);
  });
  const sorted = [...filtered];
  if (sortKey === 'recent') {
    sorted.sort((a, b) => String(b.lastOpenedAt || '').localeCompare(String(a.lastOpenedAt || '')));
  } else if (sortKey === 'title') {
    sorted.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'));
  } else {
    sorted.sort((a, b) => (b.stage || 1) - (a.stage || 1));
  }
  return sorted;
}, [projects, keyword, stageFilter, sortKey]);
```

```tsx
<div className="flex flex-wrap items-center gap-snug">
  <div className="relative min-w-[240px] flex-1">
    <Search aria-hidden="true" className="pointer-events-none absolute left-snug top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
    <input
      type="search"
      value={keyword}
      onChange={(e) => setKeyword(e.target.value)}
      placeholder="搜索剧名或素材路径"
      aria-label="搜索工程"
      className="w-full rounded-md border border-border-subtle bg-surface-raised py-tight pl-[36px] pr-snug text-body text-text-primary placeholder:text-text-muted u-focus hover:border-border-strong"
    />
  </div>

  <div role="group" aria-label="按阶段筛选" className="flex items-center gap-micro">
    {([['all', '全部'], [1, '素材'], [2, '打点'], [3, '成片']] as const).map(([value, label]) => (
      <button
        key={String(value)}
        type="button"
        aria-pressed={stageFilter === value}
        onClick={() => setStageFilter(value as StageFilter)}
        className={
          'rounded-full border px-snug py-micro text-caption transition-colors u-focus ' +
          (stageFilter === value
            ? 'border-brand-primary/70 bg-brand-primary/15 font-medium text-brand-primary'
            : 'border-border-subtle text-text-secondary hover:bg-surface-raised hover:text-text-primary')
        }
      >
        {label}
      </button>
    ))}
  </div>

  <select
    value={sortKey}
    onChange={(e) => setSortKey(e.target.value as SortKey)}
    aria-label="排序方式"
    className="rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-caption text-text-secondary u-focus"
  >
    <option value="recent">最近打开</option>
    <option value="title">剧名</option>
    <option value="stage">阶段进度</option>
  </select>

  <span className="u-num text-caption text-text-muted">共 {visibleProjects.length} 个</span>
</div>
```

无结果时的空态（不要只显示白屏）：

```tsx
{visibleProjects.length === 0 && projects.length > 0 ? (
  <div className="rounded-lg border border-border-subtle bg-surface-raised p-loose text-center">
    <p className="text-body text-text-secondary">没有匹配的工程</p>
    <button
      type="button"
      onClick={() => { setKeyword(''); setStageFilter('all'); }}
      className="mt-tight text-caption font-medium text-brand-primary hover:underline"
    >
      清空筛选条件
    </button>
  </div>
) : null}
```

### 片段 4 · 「需要你处理」异常卡（P0-3，接通 C3 断链）

```tsx
import { useTaskStore } from '../stores/task.store';

const failedTasks = useTaskStore((s) => s.tasks.filter((t) => t.status === 'failed'));

{failedTasks.length > 0 ? (
  <section
    aria-label="需要处理的任务"
    className="flex flex-col gap-snug rounded-lg border border-status-error/40 bg-surface-raised p-base"
  >
    <div className="flex items-center justify-between gap-snug">
      <h2 className="flex items-center gap-tight ui-title-section font-semibold text-text-primary">
        <AlertTriangle aria-hidden="true" className="h-4 w-4 text-status-error" />
        需要你处理
        <span className="u-num rounded-full bg-status-error/15 px-snug text-micro text-status-error">
          {failedTasks.length}
        </span>
      </h2>
      <button
        type="button"
        onClick={onOpenTasks}
        className="text-caption font-medium text-brand-primary hover:underline"
      >
        查看全部 →
      </button>
    </div>
    <ul className="flex flex-col gap-tight">
      {failedTasks.slice(0, 2).map((task) => (
        <li key={task.id} className="rounded-md bg-surface-base p-snug">
          <p className="text-body text-text-primary">{task.label}</p>
          {/* 用 text-secondary 承载原因正文，红色只做图标与角标，避开 A2 的 3.54:1 */}
          <p className="mt-micro text-micro text-text-secondary">{task.error || '执行失败'}</p>
        </li>
      ))}
    </ul>
  </section>
) : null}
```

> 注意这里刻意**不用红色写正文**：`status-error` 在深色底上只有 3.54:1。红色留给图标和角标（非文本，3:1 即可），原因文字用 `text-text-secondary`（9.76:1）。这样即使暂不改 token 也能达标。

### 片段 5 · 骨架卡（P1-11，照 PRD:307）

```tsx
function ProjectSkeleton() {
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-raised">
      <div className="aspect-video w-full animate-pulse bg-surface-elevated" />
      <div className="flex flex-col gap-snug p-base">
        <div className="h-5 w-3/4 animate-pulse rounded-sm bg-surface-elevated" />
        <div className="h-3 w-full animate-pulse rounded-sm bg-surface-elevated" />
        <div className="h-3 w-1/2 animate-pulse rounded-sm bg-surface-elevated" />
        <div className="mt-tight h-8 w-full animate-pulse rounded-md bg-surface-elevated" />
      </div>
    </div>
  );
}

// 替换 start.page.tsx:198-201：
{loading ? (
  <section className="grid gap-base sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="正在读取工程">
    {[0, 1, 2].map((i) => <ProjectSkeleton key={i} />)}
  </section>
) : /* ...rest... */ null}
```

### 片段 6 · 内联错误态 + 重试（P0-7，照 PRD:308）

```tsx
const [loadError, setLoadError] = useState('');

// refresh() 的 catch 里改为 setLoadError(...)，不再用浮层 toast

{loadError ? (
  <div role="alert" className="flex flex-wrap items-center justify-between gap-snug rounded-lg border border-status-error/40 bg-surface-raised p-base">
    <p className="text-body text-text-primary">读取工程库失败：{loadError}</p>
    <button
      type="button"
      onClick={() => { setLoadError(''); void refresh(); }}
      className="inline-flex items-center gap-tight rounded-md border border-border-subtle px-snug py-tight text-caption text-text-secondary u-focus hover:border-brand-primary hover:text-brand-primary"
    >
      <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
      重试
    </button>
  </div>
) : null}
```

### 片段 7 · 阶段门禁收紧（配套 D1）

```tsx
// oneclick-topbar.tsx:40 替换
const stageUnlocked = (target: OneclickStage) => {
  if (target === 1) return true;
  if (target === 2) return (tags?.episodes?.length ?? 0) > 0;
  return points.length > 0;
};

const stageHint = (target: OneclickStage) => {
  if (stageUnlocked(target)) return '';
  return target === 2 ? '先完成素材分析，产出分集与台词表' : '先在阶段 2 打至少 1 个点';
};
// 按钮加 title={stageHint(target)}，让灰掉的按钮说清楚缺什么
```

---

## 第四部分 · 建议执行顺序

分三批，每批可独立验收：

**第 1 批 · 止血（半天）**
P0-1 双顶栏 → P0-5 进度条轨道 → P0-4 红色 token（改完复测对比度）→ P0-7 内联错误态
验收：首页只有一条顶栏；任务中心进度条看得见；失败状态文字达 4.5:1。

**第 2 批 · 接通断链（1 天）**
P0-2 首页任务入口 → P0-3 异常卡 → P0-6 卡片集数 → P1-9 继续上次
验收：从首页能看到失败任务并进入任务中心；卡片显示集数；首屏可一键续做。

**第 3 批 · 效率与规格补齐（1–2 天）**
P1-8 搜索 → P1-10 筛选排序 → P1-11 骨架卡 → P1-13 阶段胶囊 → 配套 D1/D2
验收：12 个工程时搜索筛选可用；加载为骨架卡；未分析完不能跳阶段 2。

P1-12（重新定位）与 P2 全部需要后端新增 IPC，单独排期。

---

## 附 · 本方案的证据清单

| 结论 | 证据 |
|---|---|
| 双顶栏 | `desktop/index.tsx:127-129` + `start.page.tsx:166` |
| 失败红字 3.54:1 | `task-center.tsx:63,66` + token-bridge `validate_contrast` 实测 |
| 进度条轨道 1.19:1 | `task-center.tsx:63,70` + 同上实测 |
| 封面占位 4.37:1 | `start.page.tsx:65,79-80` + 同上实测 |
| 集数已在内存 | `start.page.tsx:42` 调用 `listEpisodes` 但丢弃 length |
| 首页无搜索 | 全 `src` 检索；对照 `compose-grid.tsx:272-275` 已有实现 |
| 任务中心首页不可达 | `oneclick.page.tsx:144` 挂载；`desktop-topbar.tsx:75-99` 无入口 |
| registry 无 delete | `project-registry.cjs` 仅 create/open/update |
| 阶段门禁过松 | `oneclick-topbar.tsx:40` |
| 重试定时器 hack | `task-center.tsx:34` |
| exit 2 无分流 | `project-library-routes.cjs:127` |
| token-bridge 不吃 hsl | 实测返回 `none could be mapped to design tokens` |
| token-bridge 削前缀 | 实测 `--color-text-primary` → `primary` |
| token-bridge 笛卡尔积 | 实测 12 色 → 66 对，40 失败多为无效组合 |
| shadcn 需 components.json | 3 个工具描述明示；仓库无该文件 |
| 五 skill 无自动交接 | 源文件检索无跨引用；16 个 MCP 工具均不落盘 |