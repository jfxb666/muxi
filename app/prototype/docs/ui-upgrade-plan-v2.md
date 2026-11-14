# MUXI UI 升级方案 v2（琥珀配额制）

依据：taste-skill（一套系统/克制）· ui-design-brain（Data Dashboard 预设/组件范式）· Impeccable Operate 模式（一致性优先/全状态/150-250ms 动效）。
核心诊断：琥珀（brand）在 5 个界面里同时承担「品牌 / 主 CTA / 图标装饰 / 徽章 / 状态 / hover 反馈」六种职责 → 视觉过载；紫（violet-500/600）未 token 化且与暖炭色板脱节；禁用主按钮 = 暗底上琥珀低透明 → 浑浊棕；音量滑杆 accent-color 拿到裸 HSL 三元组 → 非法回退浏览器蓝；⚠/✓ 文本字形代替图标；时长格式两套（s vs m:ss）。

## 配色纪律（琥珀配额）
琥珀只允许出现在：主 CTA、选中态（卡片/segment/组合点）、焦点环、进行中任务、幕 logo、活动阶段 pill。其余一律中性（surface/border/text token）。
钩子类型色升级为 token `type-hook`：hsl(255 62% 70%)（长春花紫，降饱和融入暖炭；文字对比 ≈7.6:1，实底配 text-inverse ≈6.4:1）。紫保留——它是「钩子」的功能编码（时间轴/徽章/切换三处一致），但要进 token。

## A. Token 桥（theme.json）
- colors += `"type-hook": "hsl(255 62% 70%)"`、`"brand-primary-hover": "hsl(38 96% 60%)"`。
- 既有 17 键不动；tailwind 自动获得 `bg-type-hook`、`hover:bg-brand-primary-hover` 等类。

## B. 全局样式（global.css）
1. 原生控件主题化：`input[type=range/checkbox/radio] { accent-color: hsl(var(--color-brand-primary)); }`（修蓝滑杆根因）。
2. `.ui-btn--primary` hover：`/0.88` 浑浊 → `brand-primary-hover` 亮琥珀；加 `inset 0 1px 0 hsl(0 0% 100% / 0.18)` 顶光（物理感）。
3. `.ui-btn--primary:disabled / [aria-busy]`：改中性（elevated 底 + muted 字），替代 opacity 0.42 浑浊棕。

## C. 组件清单（13 文件）
| 文件 | 改动 |
| --- | --- |
| start.page.tsx | 新建项目→secondary；空态居中 hero 构图；双琥珀主按钮冲突消除；行 hover 中性 |
| material-grid.tsx | 待导入 pill/图标圆/demo 行 hover/导入钮 中性化；选择文件夹/分析钮→ui-btn 体系；钩子 badge→type-hook 并删斜纹；分集卡→u-card-hover |
| oneclick.page.tsx | WorkflowGuideCard 图标 chip 中性化；帮助 modal +X 关闭 + u-modal-in/u-overlay-in |
| marker-timeline.tsx | NAV_BTN 中性 hover；hook 紫全部→type-hook token |
| point-detail.tsx | 同上 + 换一句中性 hover + 空态装卡 |
| video-preview.tsx | 删裸 accent 类（全局规则接管）；图标 hover 中性；空态去 mono |
| compose-preview.tsx | TOOLBTN 中性 hover；四按钮统一纯文字（删 Play/Square 图标） |
| compose-grid.tsx | 删「高光开头」badge（openType 恒定零信息）；钩子结尾 badge→中性强调；TOOLBTN 中性 |
| export-panel.tsx | 删重复 MP4 说明段；⚠→TriangleAlert；chips/按钮 hover 中性 |
| generate-bar.tsx | 主按钮→ui-btn--primary ui-btn--md w-full；⚠/✓→图标；hover 中性 |
| task-center.tsx | retry/清空 hover 中性；抽屉 u-drawer-in + 遮罩 u-overlay-in |
| workspace-rail.tsx | 组合时长 toFixed(1)s→fmtMMSS（m:ss 统一） |
| draft-preview.tsx | 正片 chip 琥珀→中性强调（信息非行动） |

不动：estimate-bar、SectionCard/HintLine、ui/toggle、ui/pipeline-progress（已 token 化、已合规）。

## D. 验证
`pnpm typecheck` → `pnpm test` → `pnpm build` → 浏览器截图 start/阶段1/2/3/帮助弹层（URL 水合法注入演示数据），核对：对比度、footer 按钮几何、琥珀配额、全状态（禁用/hover/选中）。

## 工具替代说明（对用户如实交代）
- shadcn-ui MCP：MUXI 已有 radix-ui 依赖 + 自研 `.ui-*` 原语体系（按钮/卡片/表格/segment/switch/tooltip/toast 全套），再引入注册表组件会产生两套控件体系冲突 → 以 shadcn 的惯例（全状态完备、Radix 原语、语义 token）原生落实在 .ui-* 上。
- Design Token Bridge MCP：仓库已内置 theme.json → tools/theme-token-vars.ts → Tailwind `--color-*` 变量的桥（含多主题机制），直接强化它（新增语义色 type-hook、hover 色）而非外挂 MCP。
