# 幕析 MUXI · UI 改善执行计划（交接给其他开发工具）

> 版本：2026-11-14
> 用途：**把这份文档 + 下面列出的资料喂给另一个 AI 编码工具（Cursor / Claude Code / Windsurf 等），让它按批次落地。**
> 现状：产品代码尚未做任何改动。本计划中所有行号、代码片段、对比度数值均已在当前代码上实测核对。
> 判断依据：当前产品实况与代码实测，**不引用 PRD**。PRD 与实现已大面积脱节，拿它当验收标准会误导。

---

## 0. 怎么用这份文档

**一次只交一批。** 不要把整份文档丢进去让它一次做完——批次 2 会碰产线契约，批次 4 会碰持久化，混在一起出问题很难定位。

每批的用法：
1. 把「§2 资料清单」里该批标注的文件打开/附加给工具
2. 粘贴该批的「可粘贴 prompt」
3. 让它做完后跑该批的「验收」
4. 验收过了再进下一批

**每批开始前先建分支或提交一次当前状态**，方便回滚。

---

## 1. 环境与命令

### 路径

| 项 | 路径 |
|---|---|
| 仓库根（git 在此） | `C:\Users\Administrator\Desktop\MUXI\muxi` |
| 应用根（pnpm workspace） | `muxi\app` |
| 前端源码 | `muxi\app\prototype\src` |
| Electron 主进程 | `muxi\app\electron` |
| 共享组件 | `muxi\app\components` |
| Python 产线 | `muxi\skills\muxi-pipeline` |
| 设计 token 唯一真源 | `muxi\app\prototype\src\data\theme.json` |
| 全局样式与语义类 | `muxi\app\prototype\src\global.css` |

注意：桌面 `MUXI\` 目录下还有 `rea`、`rea-video`、`tauri-action` 等无关项目，**不要动**。真正的产品只在 `MUXI\muxi\` 里。

### 技术栈

Electron + React + TypeScript + Tailwind 3.4.19 + rspack + zustand + framer-motion + radix-ui + lucide-react。包管理是 **pnpm workspace**。

### 命令（在 `muxi\app` 下执行）

```bash
pnpm typecheck                 # 全 workspace 类型检查
pnpm --filter prototype typecheck   # 只查前端（快）
pnpm --filter prototype test        # 前端单测（utils + tools）
pnpm test:lib                  # 主进程单测
pnpm dev:prototype             # 只跑前端（浏览器里看 UI，最常用）
pnpm electron:dev              # 跑完整桌面应用（需要 IPC 的功能用这个）
pnpm build:prototype           # 构建
```

**改 UI 时用 `pnpm dev:prototype` 就够了**，改 IPC / 持久化 / 产线时必须用 `pnpm electron:dev`。

---

## 2. 资料清单（要喂给开发工具的东西）

### 2.1 每批都必须给（上下文底座）

| 文件 | 为什么必须 |
|---|---|
| `muxi/app/agents.md` | **写入范围与样式政策的硬约束**，见 §3。不给它会乱改目录 |
| `muxi/app/prototype/src/data/theme.json` | 颜色、字号、间距、圆角的唯一真源 |
| `muxi/app/prototype/src/global.css` | 语义类（`.ui-title-page` / `.ui-empty` / `.ui-skeleton` / `.u-focus` 等）都在这里 |
| 本计划文档 | 任务定义与验收 |

### 2.2 按批次追加

**批次 1（显示止血）**
- `prototype/src/pages/start.page.tsx`
- `prototype/src/desktop/index.tsx`
- `prototype/src/components/desktop-topbar.tsx`
- `prototype/src/components/oneclick/task-center.tsx`
- `prototype/src/data/theme.json`

**批次 2（正确性）**
- `prototype/src/utils/oneclick-compose.ts`
- `prototype/src/components/oneclick/oneclick-topbar.tsx`
- `prototype/src/pages/oneclick.page.tsx`
- `prototype/src/desktop/bridge.ts`（`DesktopPipelineSpec` 定义在 103-123 行）
- `electron/lib/ipc/pipeline-routes.cjs`（**参数白名单在 20-25 行，是安全边界**）
- `skills/muxi-pipeline/run_pipeline.py`（调 combo 的 argv 在 350-352 行）
- `skills/muxi-pipeline/combo_planner.py`（已有 `--override` 参数，见 339 行）

**批次 3（首页改版）**
- `prototype/src/pages/start.page.tsx`
- `prototype/src/components/desktop-topbar.tsx`
- `prototype/src/components/ui/skeleton.tsx`（**`SkeletonCards` 已存在，零引用**）
- `prototype/src/components/ui/empty-state.tsx`
- `prototype/src/components/ui/toast.tsx`
- `prototype/src/components/oneclick/compose-grid.tsx`（**搜索/筛选/排序/保存视图的现成范式，抄它**）
- `prototype/src/stores/task.store.ts`
- `electron/lib/project-registry.cjs`（工程 schema）

**批次 4（数据落盘）**
- `app/components/settings-drawer.tsx`
- `prototype/src/components/oneclick/ending-library-panel.tsx`
- `electron/lib/ipc/project-routes.cjs`
- `electron/lib/secret-store.cjs`
- `prototype/src/stores/oneclick.store.ts`

### 2.3 参考产物（可选，帮我理解目标长什么样）

桌面 `MUXI\` 下这三个是我这轮产出的，**双击浏览器打开即可，不需要构建**：

| 文件 | 内容 |
|---|---|
| `幕析MUXI-UI改善提案.html` | **最有用**。六个视图，每个可切「现状 / 改善后」对照。改善后的首页、工作台三阶段、任务中心都是可交互原型——直接照着它实现即可 |
| `幕析MUXI-设计走查台.html` | 92 条问题清单，带文件行号、原因、修法，可筛选可导出 |
| `幕析MUXI-首页改版方案-v1.md` | 首页改版的线框与代码片段（注意其中字号类已修正过一轮） |

> 建议：让开发工具**先看 `UI改善提案.html` 里对应界面的「改善后」形态**，再动手。比读文字描述准确得多。

### 2.4 明确不要给它

- `幕析MUXI-PRD-v3.0-功能与UI可执行.md` —— 与实现脱节，会把它带偏去补一堆不需要的规格
- `node_modules`、`dist`、`.tmp-work`、`.archify`
- 其他三个无关项目目录

---

## 3. 硬约束（务必写进 prompt）

1. **写入范围**：`app/agents.md` 规定默认只写 `business/**`。本计划要改的首页、顶栏、theme.json **全在 `prototype/**`**，属于「任务明确要求修 prototype 侧问题」的例外。**必须在 prompt 里显式授权**，否则工具会拒绝或改错地方。

2. **样式政策**：页面/组件代码用 Tailwind 语义类（`bg-*` / `text-*` / `border-*`），**不要直接写 `var(--color-*)`**。复杂渐变等确需 CSS 变量的，局部化并注释。

3. **token 唯一真源**：颜色字号只改 `theme.json`，不要在组件里硬编码色值。`tailwind.config.ts` 从 theme.json 生成，新增 color 键会自动变成 `bg-*` / `text-*` / `border-*` 工具类。

4. **产线白名单是安全边界**：`pipeline-routes.cjs:20-25` 的 `IPC_SPEC_FIELDS` 存在的理由写在注释里——`workDir` 绝不放行（产线启动会 `shutil.rmtree(work)`，任意路径等于任意目录删除），未知字段不落 `spec.json`（可能含 API Key）。**只能新增一个经过形状校验的具体字段，绝不许改成透传或放开整个白名单。**

5. **不要引入 shadcn**：仓库没有 `components.json`，且它自带一套 CSS 变量主题会与现有 token 体系打架。需要的控件用 `components/ui/` 已有的 + `compose-grid` 的现成范式手写。

6. **不要跑 taste-skill 的 gate**：它面向营销落地页（一屏一节、照片主导、每屏 60–80 词），本产品是工具型界面，套上去会大面积误报。

7. **优先复用已有组件**：`SkeletonCards` / `EmptyState` / `Toast` / `StatusDot` / `Toggle` / `PipelineProgress` 都已存在但大面积没被引用。**先换轮子，不要新造。**

---

## 4. 批次 1 · 显示止血（低风险，建议先做）

四项都是纯显示修复，不碰业务逻辑与数据。做完界面立刻不一样。

### 1.1 删掉重复的顶栏与设置抽屉

**现状**：外壳和页面各挂了一份，首页出现两条一样的导航栏。

- `prototype/src/desktop/index.tsx:127-129` 挂 `DesktopTopbar`
- `prototype/src/desktop/index.tsx:149` 挂 `SettingsDrawer`
- `prototype/src/pages/start.page.tsx:166` **又**挂 `DesktopTopbar`
- `prototype/src/pages/start.page.tsx:295` **又**挂 `SettingsDrawer`

**改法**：保留外壳那份，删页面里的。

```tsx
// start.page.tsx:166 —— 删掉这一行
- <DesktopTopbar current="start" onOpenSettings={() => setSettingsOpen(true)} />

// start.page.tsx:295 —— 删掉这一行
- <SettingsDrawer workbench isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />

// start.page.tsx:108 —— 删掉不再使用的 state
- const [settingsOpen, setSettingsOpen] = useState(false);

// start.page.tsx:10, :15 —— 删掉不再使用的 import
- import { SettingsDrawer } from '@components/settings-drawer';
- import { DesktopTopbar } from '../components/desktop-topbar';
```

**验收**：首页只有一条顶栏；点顶栏设置能打开抽屉（走外壳那份）；`pnpm --filter prototype typecheck` 无未使用变量报错。

### 1.2 修字号层级（37 处引用了不存在的类）

**现状**：`theme.json` 的 `fontSize` 只有 8 个键：`micro / caption / body / body-lg / h3 / h2 / h1 / display`。
但代码里用了 4 个**不存在**的键，共 **37 处**。Tailwind 不生成规则 → 元素继承父级 → 页标题「项目库」实际渲染 16px 而不是 26px。

已确认：`tailwind.config.ts` 没有补充 fontSize，`tools/build-theme-classes.ts` 只读 theme.json 的 fontSize，全仓 CSS 也没有定义这些类。

精确分布：

| 不存在的类 | 处数 | 位置 |
|---|---|---|
| `text-body-sm` | 31 | compose-grid(4)、compose-preview(1)、export-panel(2)、generate-bar(2)、marker-timeline(3)、material-grid(6)、point-detail(3)、style-preset-cards(1)、task-center(1)、oneclick.page(2)、start.page(6) |
| `text-title-sm` | 3 | task-center.tsx:53、oneclick.page.tsx:158、oneclick.page.tsx:189 |
| `text-title` | 2 | splash.tsx:103、start.page.tsx:171 |
| `text-title-section` | 1 | onboarding-panel.tsx:212 |

**改法（推荐 A：改 1 个文件，37 处一次全部生效）**

在 `theme.json` 的 `fontSize` 里补 4 个键。数值对齐 `global.css` 已有的 `--text-page: 26px` / `--text-section: 18px`：

```json
"title": ["26px", { "lineHeight": "1.15", "letterSpacing": "-0.015em", "fontWeight": "700" }],
"title-sm": ["18px", { "lineHeight": "1.3", "letterSpacing": "-0.005em", "fontWeight": "600" }],
"title-section": ["18px", { "lineHeight": "1.3", "letterSpacing": "-0.005em", "fontWeight": "600" }],
"body-sm": ["13px", { "lineHeight": "1.4", "letterSpacing": "0.01em" }]
```

> 为什么推荐 A：改 1 个文件 vs 改 13 个文件 37 处，交给 AI 工具做时漏改风险低得多，且立刻见效。
> 代价：`title` 与 `.ui-title-page`、`body-sm` 与 `caption` 语义重复。这是**有意的过渡态**，命名收敛留到批次 5（可选）。

> **数字更正**：我前两份产物（`设计走查台.html`、`UI改善提案.html`）里写的是「41 处」，那是把 `text-title` 的通配匹配与 `text-title-sm`/`text-title-section` 重复计数了。
> **准确数字是 37 处、13 个文件**，已逐文件核对（见上表）。以本计划为准。

**改法 B（可选，命名收敛）**：不新增键，把 37 处引用改成已有类——`text-title` → `ui-title-page`，`text-title-sm` / `text-title-section` → `ui-title-section`，`text-body-sm` → `text-caption`（密集控件）或 `text-body`（正文段落）。工作量更大但只留一套命名。

**验收**：首页「项目库」渲染 26px（DevTools 量 computed font-size）；任务中心标题 18px；按钮文字 13px；`grep -rn "text-body-sm\|text-title" src --include=*.tsx` 若走 A 则仍有引用但都能命中真实规则，若走 B 应为 0。

### 1.3 修错误色与进度轨道（全应用不达标）

**实测现状**（用当前 theme.json 值算的 WCAG 对比度）：

| 配对 | 现状 | 要求 |
|---|---|---|
| `status-error` on `surface-base` | 3.54 | 4.5 |
| `status-error` on `surface-raised` | 2.98 | 4.5 |
| `status-error` on `surface-elevated` | 2.39 | 4.5 |
| `text-muted` on `surface-elevated` | 4.37 | 4.5 |
| `surface-raised` 轨道 on `surface-base` 卡片 | 1.19 | 3.0（非文本） |

**改法**：改 `theme.json` 的 `colors`，并新增 3 个键。以下数值均已实测通过：

```json
"text-muted":      "hsl(20 10% 64%)",
"status-error":    "hsl(0 72% 72%)",
"error-solid":     "hsl(0 72% 46%)",
"border-control":  "hsl(20 10% 54%)",
"progress-track":  "hsl(20 10% 46%)"
```

实测结果：

| 新值 | hex | on base | on raised | on elevated |
|---|---|---|---|---|
| `text-muted` 64% | `#ACA09A` | 6.87 | 5.77 | 4.64 |
| `status-error` 72%/72% | `#EB8484` | 6.80 | 5.72 | 4.59 |
| `border-control` 54% | `#95867E` | 4.99 | 4.19 | 3.37 |
| `progress-track` 46% | `#81716A` | 3.75 | 3.15 | — |
| `error-solid` 46% + 白字 | `#CA2121` | 5.11（白字对其） | — | — |

**关键概念**：深色主题里错误色要**拆两个 token**——文字/图标用浅红 `status-error`，实心危险按钮填充用深红 `error-solid` 配白字。不能拿浅红当按钮底色（白字对其只有 2.35）。

配套改动：
- `task-center.tsx:70` 进度轨道 `bg-surface-raised` → `bg-progress-track`
- 表单控件（13 个含 input/select/textarea 的文件）描边 `border-border-subtle` → `border-border-control`。**装饰性卡片描边保持 `border-subtle` 不动**，它不需要 3:1
- `start.page.tsx:79` 封面占位文字去掉 `/70` 不透明度

**验收**：任务中心「失败」二字清晰可读；进度条轨道看得见；危险按钮白字清晰。可用 `UI改善提案.html` 的「设计系统 → 配色实验室」拖滑块复核。

### 1.4 顶栏高度对齐

`desktop-topbar.tsx:57` 的 `h-12`（48px）→ `h-14`（56px）。

### 批次 1 可粘贴 prompt

```
项目：Electron + React + TS + Tailwind 的桌面应用，仓库根 <仓库根>/muxi，前端在 app/prototype/src。

【授权】本次任务明确要求修改 prototype 侧的显示问题，允许写入 app/prototype/**。
这符合 app/agents.md 里「任务明确要求修 prototype 侧问题」的例外条款。

【硬约束】
- 颜色字号只改 app/prototype/src/data/theme.json，不在组件里硬编码色值
- 页面代码用 Tailwind 语义类，不直接写 var(--color-*)
- 不引入任何新依赖，不引入 shadcn
- 优先复用 app/prototype/src/components/ui/ 下已有组件

【任务】按顺序做完这 4 项，每项做完跑一次 pnpm --filter prototype typecheck：
1. 删除 start.page.tsx 里重复挂载的 DesktopTopbar(:166) 与 SettingsDrawer(:295)，
   连带删掉不再使用的 settingsOpen state 与两个 import。外壳 desktop/index.tsx 已提供这两者。
2. 在 theme.json 的 fontSize 补 4 个缺失的键：title(26px/700)、title-sm(18px/600)、
   title-section(18px/600)、body-sm(13px/400)。代码里 37 处引用了这些不存在的类，
   补键后一次全部生效。不要逐处改引用。
3. 在 theme.json 的 colors 改 text-muted 为 hsl(20 10% 64%)、status-error 为 hsl(0 72% 72%)，
   新增 error-solid: hsl(0 72% 46%)、border-control: hsl(20 10% 54%)、progress-track: hsl(20 10% 46%)。
   然后把 task-center.tsx:70 的进度轨道底色换成 bg-progress-track；
   把表单控件的 border-border-subtle 换成 border-border-control（装饰性卡片描边不要动）；
   去掉 start.page.tsx:79 封面占位文字的 /70 不透明度。
4. desktop-topbar.tsx:57 的 h-12 改 h-14。

【验收】首页只有一条顶栏；页标题「项目库」computed font-size 为 26px；
任务中心失败文字与进度轨道清晰可见；typecheck 通过。
做完把每项的实际 diff 给我看。
```

---

## 5. 批次 2 · 正确性（最重要，也最需要小心）

### 2.1 勾选与顺序真正进生成参数 ← 全应用最严重的问题

**现状**：用户在成片阶段勾选要保留哪几条、拖拽调顺序，但 `composeSelectionToSpec` 只传条数：

```ts
// prototype/src/utils/oneclick-compose.ts:124-134（现状）
export function composeSelectionToSpec(input: ComposeSpecInput): DesktopPipelineSpec {
  const picked = [...new Set(input.selection)];
  const previews = namingPreviews(input);
  return {
    jobId: crypto.randomUUID(),
    draftName: previews[0] ?? '未命名作品',
    materialDir: input.materialDir,
    timelineCount: picked.length,
    customQuantity: picked.length,
  };
}
```

`input.selection` 是 `number[]`（组合序号 `combo.no`）。**哪几条、什么顺序，全部丢失。** 产线拿到数量后自己重排。

**这条要穿四层，缺一层就等于没修：**

**第 1 层 · 前端**（`oneclick-compose.ts`）
新增字段传出有序序号列表。注意 `picked` 当前用 `new Set` 去重会保序，但**不要排序**——顺序就是用户拖拽的结果。

```ts
return {
  jobId: crypto.randomUUID(),
  draftName: previews[0] ?? '未命名作品',
  materialDir: input.materialDir,
  timelineCount: picked.length,
  customQuantity: picked.length,
  comboSelection: picked,        // 新增：有序的组合序号
};
```

同时在 `bridge.ts` 的 `DesktopPipelineSpec`（103-123 行）显式声明 `comboSelection?: number[];`（虽然有索引签名，但显式声明才有类型保护）。

**第 2 层 · 主进程白名单**（`electron/lib/ipc/pipeline-routes.cjs:20-25`）

⚠️ **这是安全边界**。注释写明：`workDir` 绝不放行（产线会 `shutil.rmtree(work)`），未知字段不落 spec.json（可能含 API Key）。

只加一个字段名，并在 `pickSpecFields` 之后**做形状校验**：

```js
const IPC_SPEC_FIELDS = [
  // ...existing...
  'comboSelection',
];

// pickSpecFields 之后追加校验，不合法就丢弃该字段（不要抛错中断整个 run）
if (out.comboSelection !== undefined) {
  const ok = Array.isArray(out.comboSelection)
    && out.comboSelection.length <= 200
    && out.comboSelection.every(n => Number.isInteger(n) && n > 0 && n <= 10000);
  if (!ok) delete out.comboSelection;
}
```

**绝不许**把白名单改成透传、`...payload`、或删掉校验。

**第 3 层 · Python 产线**（`skills/muxi-pipeline/run_pipeline.py:350-352`）

`combo_planner.py` **已经有 `--override` 参数**（`combo_planner.py:339`，「临时参数覆盖（JSON 字符串，不落盘）」），这是天然注入点，不用新增 CLI 参数：

```python
combo_argv = [py, str(_MUXI_SCRIPTS / "combo_planner.py"), "--plan",
              "--work", str(work), "--config", str(project_json)]
sel = spec.get("comboSelection")
if isinstance(sel, list) and sel:
    combo_argv += ["--override", json.dumps({"comboSelection": sel})]
```

**第 4 层 · 组合器**（`skills/muxi-pipeline/combo_planner.py`）

读 `--override` 里的 `comboSelection`，在写出结果前**按该列表过滤并重排**组合行，并把 `timelineCount` 设为列表长度。列表里不存在的序号跳过并记 warning，不要静默补数。

**验收（必须端到端，不能只看前端）**：
1. `pnpm electron:dev` 起完整应用
2. 成片阶段勾选 3 条（例如 01、03、05），拖成 05 → 01 → 03
3. 生成，检查 `workDir/spec.json` 里 `comboSelection` 为 `[5,1,3]`
4. 检查产出的 `plan.tsv` 行顺序与勾选顺序一致
5. 检查剪映草稿里时间线顺序与勾选顺序一致
6. 只勾 1 条时产出 1 条，不是产线默认条数

### 2.2 阶段门禁按真实进度解锁

**现状**：`oneclick-topbar.tsx:40`

```ts
const stageUnlocked = (target: OneclickStage) => target === 1 || materialDir !== '';
```

只要选过目录就解锁后两阶段。快捷键路径 `oneclick.page.tsx:75` 用的是同一个松条件（`stageUnlocked: s.materialDir !== ''`）。

**改法**：

```ts
const stageUnlocked = (target: OneclickStage) => {
  if (target === 1) return true;
  if (target === 2) return (tags?.episodes?.length ?? 0) > 0;
  return points.length > 0;
};
const stageHint = (target: OneclickStage) => stageUnlocked(target) ? ''
  : target === 2 ? '先完成素材分析，产出分集与台词表' : '先在阶段 2 打至少 1 个点';
```

按钮加 `title={stageHint(target)}`。`oneclick.page.tsx:75` 的快捷键 env 同步改成按 stage 判断，两处口径必须一致。

**验收**：新导入未分析时阶段 2/3 灰掉且悬停有原因；分析出分集后阶段 2 解锁；打了点后阶段 3 解锁；按 1/2/3 快捷键遵守同一门禁。

### 2.3 任务中心纳入弹层状态（Esc + 快捷键穿透）

**现状**：`oneclick.page.tsx:73`

```ts
modalOpen: s.helpOpen || s.aiModalOpen || settingsOpen,   // 漏了 tasksOpen
```

后果两个：抽屉开着时按 Delete 会删掉背后时间轴上的点、按 1/2/3 会在背后切阶段；`close-overlay` 分支（:80-86）只处理那三个，**Esc 关不掉任务中心**。

**改法**：

```ts
modalOpen: s.helpOpen || s.aiModalOpen || settingsOpen || tasksOpen,
```

```ts
if (action === 'close-overlay') {
  event.preventDefault(); event.stopPropagation();
  if (tasksOpen) { setTasksOpen(false); return; }      // 新增，放最前
  if (s.helpOpen) useOneclickStore.getState().setHelpOpen(false);
  else if (s.aiModalOpen) useOneclickStore.getState().setAiModalOpen(false);
  else setSettingsOpen(false);
  return;
}
```

注意 `useEffect` 依赖数组要加 `tasksOpen`，否则闭包拿到旧值。

**验收**：任务中心开着按 Esc 能关；开着按 Delete / 1 / 2 / 3 背后无反应。

### 2.4 失败重试去掉定时器赌博

**现状**：`task-center.tsx:34`

```ts
useOneclickStore.getState().setStage(1);
window.setTimeout(() => window.dispatchEvent(new Event('muxi:analyze')), 50);
```

赌 `MaterialGrid` 能在 50ms 内挂载。慢机器上事件丢失，重试静默失败。

**改法**：store 加 `pendingAnalyze: boolean`，重试时置 true 并切阶段；`MaterialGrid` 挂载的 `useEffect` 里若为 true 则消费并触发分析、随即置 false。

### 批次 2 可粘贴 prompt

```
项目同上。【授权】允许写入 app/prototype/**、app/electron/**、skills/muxi-pipeline/**。

【最高优先约束】
app/electron/lib/ipc/pipeline-routes.cjs 的 IPC_SPEC_FIELDS 是安全白名单，
注释说明了理由：workDir 绝不放行（产线会 shutil.rmtree(work)，任意路径等于任意目录删除），
未知字段不落 spec.json（可能含 API Key）。
只允许新增一个具名字段并对它做形状校验。绝不许改成透传、展开 payload、或删掉校验。

【任务 1：让勾选与顺序真正影响成片】这是正确性 bug，要穿四层：
a) prototype/src/utils/oneclick-compose.ts:124 的 composeSelectionToSpec
   增加 comboSelection: picked（有序 number[]，不要去重后排序，顺序即用户拖拽结果）
b) prototype/src/desktop/bridge.ts 的 DesktopPipelineSpec 显式加 comboSelection?: number[]
c) pipeline-routes.cjs 白名单加 'comboSelection'，并在 pickSpecFields 后校验：
   必须是数组、长度<=200、每项为正整数且<=10000；不合法则 delete 该字段，不要抛错中断 run
d) skills/muxi-pipeline/run_pipeline.py:350 调 combo_planner 时，
   若 spec 有 comboSelection 则追加 --override '{"comboSelection":[...]}'
   （combo_planner.py:339 已有 --override 参数，不要新增 CLI 参数）
e) combo_planner.py 读 override 里的 comboSelection，按该列表过滤并重排组合行，
   timelineCount 设为列表长度；列表里不存在的序号跳过并记 warning

【任务 2】oneclick-topbar.tsx:40 的 stageUnlocked 改为：
阶段2 需 tags.episodes.length>0，阶段3 需 points.length>0；
禁用按钮加 title 说明缺什么。oneclick.page.tsx:75 的快捷键 env 同步同一口径。

【任务 3】oneclick.page.tsx:73 的 modalOpen 加上 || tasksOpen；
close-overlay 分支最前面加 if (tasksOpen) { setTasksOpen(false); return; }；
useEffect 依赖数组加 tasksOpen。

【任务 4】task-center.tsx:34 的 setTimeout(...,50) 改为 store 的 pendingAnalyze 标记，
由 MaterialGrid 挂载时 useEffect 消费。

【验收】任务 1 必须端到端验证：pnpm electron:dev 起应用，
勾选 3 条并拖成非默认顺序，生成后检查 spec.json 的 comboSelection、
plan.tsv 行顺序、剪映草稿时间线顺序三者一致。只看前端不算通过。
任务 2/3/4 按各自条件手动验证。做完给我每层的实际 diff。
```

---

## 6. 批次 3 · 首页改版

目标形态直接看 `幕析MUXI-UI改善提案.html` 的「首页改版 → 改善后」，那是可交互原型。

### 3.1 结构调整

```
一条 56px 顶栏：品牌 | 搜索框 | 环境状态 | 任务(角标) | 设置 | 新建
─────────────────────────────────────────────────────────
首屏双卡：
  ┌ 继续上次（1.55fr）────────┐ ┌ 需要你处理（1fr）──────┐
  │ 封面 剧名                  │ │ ⚠ 失败任务列表          │
  │ 阶段·集数·打点数·时间      │ │ 每条写清原因            │
  │ [继续打点 →] [工程详情]    │ │ [查看全部] [一键重试]   │
  └───────────────────────────┘ └────────────────────────┘
─────────────────────────────────────────────────────────
筛选条：共 N 个 | 全部/素材/打点/成片 | 排序▾
─────────────────────────────────────────────────────────
工程网格（≥1280 三列 / 1080–1279 两列 / <1080 一列）
  卡片：封面(右上阶段色胶囊) 剧名 路径 [目录已移动] 集数·画布·点数·日期 [打开工程]
```

### 3.2 逐项改动

| # | 改动 | 数据来源 / 复用 |
|---|---|---|
| a | 顶栏加搜索框 + 任务入口与未读角标 | `useTaskStore` 已是全局 store，直接 selector |
| b | 外壳挂 `TaskCenter` | 现在只挂在 `oneclick.page.tsx:144`，首页够不着 |
| c | 「继续上次」卡 | `projects[0]`（`project-registry.cjs:79` 已按 `lastOpenedAt` 倒序） |
| d | 「需要你处理」卡 | `useTaskStore.tasks.filter(t => t.status === 'failed')` |
| e | 搜索 + 阶段筛选 + 排序 | **抄 `compose-grid.tsx:121-148` 的过滤范式**，纯前端 `useMemo` 派生 |
| f | 卡片补集数 | `start.page.tsx:42` 已调 `listEpisodes` 拿到列表，把 `episodes.length` 通过回调上提即可，**零额外 IPC** |
| g | 阶段胶囊移到右上 + 阶段色 | 素材 `text-muted` / 打点 `brand-primary` / 成片 `status-success`（或按提案用青/酸绿，需先在 theme.json 加键） |
| h | 加载态换骨架卡 | **`SkeletonCards({count:3})` 已存在于 `ui/skeleton.tsx:19`，零引用**。注意它用 `lg:grid-cols-3` 而真实网格用 `xl:grid-cols-3`，要改成一致否则加载完跳版 |
| i | 空态换共享组件 | `ui/empty-state.tsx` 的 `EmptyState`，把新建按钮作为 `action` 传入 |
| j | 错误态改内联 + 重试 | 现在 `start.page.tsx:290-294` 是浮层 toast 无重试。改列表区内联条 + `role="alert"` + 重试调已有 `refresh()` |
| k | 错误与空态严格区分 | 现在读取失败时 `projects=[]` 会渲染「还没有工程」，用户以为工程丢了。要独立 error 分支 |
| l | 整卡可点可聚焦 | `start.page.tsx:240` 的 `article` 加 `role="button"` `tabIndex={0}` + Enter/Space 处理，内部按钮保持独立焦点 |
| m | 网格断点修正 | `sm:grid-cols-2` → `min-[1080px]:grid-cols-2 min-[1280px]:grid-cols-3` |
| n | 空态只留一个主按钮 | 空态时页头「新建项目」降为次级描边 |
| o | 圆角对齐 | 卡片 `rounded-lg`(16px) → `rounded-md`(12px)；按钮 `rounded-md`(12px) → `rounded-sm`(8px) |

### 3.3 目录丢失（需后端配合，可单独排期）

`project-registry.cjs` 无存在性校验。`projectList` 时校验 `sourceDir` 是否存在并回传 `missing` 标记；新增 `projectRelocate` IPC。卡片标「目录已移动」，按钮变「重新定位」。

同时修 `start.page.tsx:93-99`：`opened?.project ?? project` 无视 `ok/error`，打开失败也照常导航。改成 `ok=false` 时不导航、就地报错。

### 批次 3 可粘贴 prompt

```
项目同上。【授权】允许写入 app/prototype/**。

【先做】用浏览器打开 <桌面>/MUXI/幕析MUXI-UI改善提案.html，
切到「首页改版」→「改善后」，那是可交互目标原型。照它实现。

【硬约束】
- 必须复用已有组件：ui/skeleton.tsx 的 SkeletonCards、ui/empty-state.tsx 的 EmptyState、
  ui/toast.tsx 的 Toast。这三个都已存在但大面积没被引用，不要再手写同类视觉。
- 搜索/筛选/排序抄 components/oneclick/compose-grid.tsx:121-148 的现成范式，不引入新状态库
- 不引入 shadcn，不加新依赖
- 颜色只用 theme.json 的语义类

【任务】按 a–o 逐项实现（见计划 §6.2 表格），重点：
- 集数不要新增 IPC：start.page.tsx:42 已经调了 listEpisodes，把 episodes.length 上提即可
- SkeletonCards 的 lg:grid-cols-3 要改成 xl:grid-cols-3，与真实网格一致，否则加载完跳版
- 读取失败必须与空态严格区分，不能都渲染「还没有工程」
- 错误态改内联条 + role=alert + 重试按钮，不要浮层 toast
- 整卡可点可聚焦，内部按钮保持独立焦点
- 网格断点改为 min-[1080px]:grid-cols-2 min-[1280px]:grid-cols-3

【验收】
搜索剧名与路径都能过滤；阶段筛选与四种排序生效；
加载显示 3 张骨架卡且列数与加载后一致；空态只有一个主按钮；
读取失败显示内联错误+重试而不是空态；卡片显示集数；
从首页能打开任务中心并看到失败任务；
1440/1280/1080/768/390 五档宽度无横向滚动、无元素重叠、无不可达控件。
```

---

## 7. 批次 4 · 数据落盘（信任问题）

三处都在告诉用户「存好了」，实际没存。比崩溃更伤信任，因为不会立刻发现。

| # | 问题 | 位置 | 改法 |
|---|---|---|---|
| a | 「保存并关闭」只是 `Dialog.Close`，不执行保存 | `settings-drawer.tsx:497-504` | 真正提交各面板草稿；或改名「关闭」并在有未保存改动时提示 |
| b | 素材目录「校验通过」后不写配置 | `settings-drawer.tsx:796-815` | 校验成功后调 `setProjectConfig` / `saveState` 并回显已保存路径 |
| c | 片尾库导入不落盘，切页签即清零 | `ending-library-panel.tsx:28,112-114`、`settings-drawer.tsx:227` | 片尾清单提升到工程级持久化（写 `ending_assets.json`），组件挂载时回读 |
| d | `safeStorage` 不可用时静默明文写密钥，UI 仍报「已保存」 | `secret-store.cjs:74-75`、`settings-drawer.tsx:708-715` | 后端已返回 `encrypted:false`，前端必须读它并显著警告或拒存 |
| e | 「清空已完成」连失败一起删 | `task.store.ts:121-122` | 只清 `done`；失败证据保留 |
| f | 工作台模式「导出诊断包」结果永不显示，失败套绿色成功样式 | `settings-drawer.tsx:96-105,297-302` | workbench 分支也渲染 notice，按成败着色 |
| g | 片尾段数无上限，填大数卡死页面 | `ending-library-panel.tsx:148-152,223` | clamp 到合理上限（如 20） |

**验收**：填 Key 点「保存并关闭」→ 重开抽屉仍在；设素材目录 → 重开仍显示已保存路径；导入片尾 → 切页签再回来仍在 → 重启应用仍在；`safeStorage` 不可用时 UI 明确告知未加密；清空已完成后失败记录还在。

---

## 8. 批次 5 · 可选打磨

按需，不影响核心体验：

- 字号命名收敛（批次 1 走 A 的话）：把 `title`/`body-sm` 引用改成 `.ui-title-page`/`text-caption`，删掉过渡键
- 删远程字体：`fonts.css:1-2` 的 Google Fonts 与 emtech `@import`。离线应用不该联网拉字体，且 Manrope 下载了没被任何字族引用
- 弹层无障碍统一：`task-center` / `ai-config-modal` / `onboarding-panel` 手写 `role=dialog` 但无焦点陷阱与焦点归还；`settings-drawer` 已用 radix `Dialog`，其余三个复用同一套
- 进度条补 `role="progressbar"` + `aria-valuenow`；消息区补 `aria-live="polite"`
- `::selection` 与 `caret-color` 主题化（`global.css` 已有自定义滚动条与 `.u-num`，这两项还是浏览器默认蓝）
- 阶段/状态配色分离：现在只有一个琥珀色，三阶段与三状态长得一样
- 死代码清理：`ai-workbench.tsx`、`template-import.tsx` 全仓无挂载；`preflight.tsx` 写好了零引用（应接进成片右栏）
- 撤销栈策略统一：`oneclick.store.ts:250-257` 的 `setComposeOrder` 栈满丢新条目，`pushComposeUndo` 丢最旧，两者相反导致排序 20 步后不可撤销
- 阶段 2 的 Ctrl+Z：`utils/shortcuts.ts:59-61` 只在 stage 3 返回 undo，导致 `oneclick.page.tsx:103-105` 的撤销转发是死代码

---

## 9. 全局验收（每批都跑）

```bash
cd muxi/app
pnpm --filter prototype typecheck
pnpm --filter prototype test
pnpm test:lib
pnpm dev:prototype            # 浏览器里走一遍 UI
pnpm electron:dev             # 批次 2/4 必须用这个
```

手动检查项：
- [ ] 控制台无 error / unhandled rejection
- [ ] 1440 / 1280 / 1080 / 768 / 390 五档宽度：无横向滚动、无重叠、无裁切、无不可达控件
- [ ] 键盘：Tab 能走到所有交互元素；弹层内 Tab 循环、Esc 关闭、关闭后焦点归还
- [ ] 反复操作 10 次以上（切阶段、开关抽屉、生成取消）无状态错乱、无重复监听器
- [ ] 错误色文字与进度轨道清晰可读

---

## 10. 已验证数值速查

改配色时直接用这些，不要凭感觉调。全部用当前 `theme.json` 的背景色实测：

| Token | 值 | hex | on base | on raised | on elevated |
|---|---|---|---|---|---|
| `text-muted` | `hsl(20 10% 64%)` | `#ACA09A` | 6.87 | 5.77 | 4.64 |
| `status-error`（文字） | `hsl(0 72% 72%)` | `#EB8484` | 6.80 | 5.72 | 4.59 |
| `border-control` | `hsl(20 10% 54%)` | `#95867E` | 4.99 | 4.19 | 3.37 |
| `progress-track` | `hsl(20 10% 46%)` | `#81716A` | 3.75 | 3.15 | 2.53 |
| `error-solid`（填充） | `hsl(0 72% 46%)` | `#CA2121` | 白字对其 5.11 | — | — |

背景基准：`surface-base` `#1C1917` / `surface-raised` `#2D2725` / `surface-elevated` `#3E3632`。

要求：正文 4.5:1（WCAG 1.4.3），控件边框与进度轨道 3:1（WCAG 1.4.11）。装饰性卡片描边不受 3:1 约束。

`progress-track` 在 `surface-elevated` 上只有 2.53，所以**轨道只放在 base / raised 底的卡片里**，不要放在 elevated 面上。

---

## 11. 一句话交接

> 按 `幕析MUXI-UI改善执行计划.md` 的批次 1 开始做。先读 `app/agents.md` 与 `theme.json`、`global.css`。
> 本次授权修改 `app/prototype/**`。目标形态看 `幕析MUXI-UI改善提案.html` 的「改善后」。
> 做完批次 1 的四项，跑 typecheck，把 diff 给我，我验收后再进批次 2。