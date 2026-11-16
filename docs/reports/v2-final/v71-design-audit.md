# W7.1 设计审计报告（design-taste-frontend + finesse-ui product 口径）

- 日期：2026-11-16
- 范围：全站（项目库 start / 工作台 oneclick 三段 / 驾驶舱 dashboard / 设置抽屉），双主题 classic-amber / deep-ocean
- 方法：finesse-ui `detect.mjs` 机器扫描（124 个源文件）→ 反模式手工扫描（grep）→ 浏览器实走双主题（截图存档本目录）→ 对照 W6.4 对比度程序化复核

## 结论

**verdict：通过（无 P0）。** 机器扫描 0 P0；手工扫描仅 2 项 P2 级观察项，均为有意设计决策且有注释备案；无廉价感 AI 味（无渐变文字滥用/无假截图/无紫色 AI 光晕/无 em-dash 文案/无同质卡片阵列）。

## 机器扫描（detect.mjs）

- 输入：app/components + app/prototype/src 全部 ts/tsx/css（124 文件，剔除测试）
- 结果：`p0: 0`，全部文件无 regex 可检 slop
- notCovered 项（需人工）逐条见下

## 人工扫描逐项

| 检查项 | 结果 |
|---|---|
| em-dash 文案 | 通过。正文无 `—`；数字区间用 `–`（如「55–74」「1–4 条」），中文产品语境标准用法，不算分隔符滥用 |
| 渐变文字 | `.u-title-gradient` 仅用于 2 处页面大标题（项目库/驾驶舱），brand-primary→text-primary 低调渐变，global.css 注释备案。非滥用 |
| 玻璃拟态 | `.u-glass` 仅页面级大卡片（项目库列表/工作台主面板），token 驱动 + 0.82 实底兜底，blur 失效仍可读。非装饰性滥用 |
| 侧边条卡片 | 无。`.u-rowbar` 是 2px 悬停/激活指示条（scaleY 过渡），非装饰性 side-stripe |
| eyebrow 密度 | 仅 splash/brand-mark 有 2 处品牌字距标签（MUXI · CUT STUDIO 等），非「每节一个 eyebrow」模式 |
| 编号脚手架 | 无 `01 · 02 ·` 装饰编号；步骤条 1/2/3 是真实流程状态 |
| 同质卡片阵列 | 通过。组合表/项目库行结构相同是数据表语义，非营销卡阵 |
| div 假截图 | 无。预览用真实 video 元素，空态如实（「片源无法解码」横幅） |
| 假精确数字 | 无。所有数字来自真实数据或如实空态（「—」） |
| 默认品类配色 | 否。琥珀唯一主色 + type-hook 语义紫，deep-ocean 深海蓝。非 AI 紫/米色+黄铜 |
| 纯黑纯白 | 无 `#000`/`#fff` token；表面全部 hsl 带色相偏移（20°/230° 暖冷一致） |
| 圆角一致性 | 通过。token 阶梯 10/16/20（控件/卡片/弹层），全部组件走 `--radius-*` |
| 色彩锁定 | 通过。琥珀（或深海蓝）单主色贯穿；语义色仅状态/钩子类型使用 |
| 字体 | Segoe UI Variable/系统栈 + JetBrains Mono（mono）+ Manrope（模板叠加用）。无 Inter/Fraunces 盲选 |
| 图标库 | 全站 lucide-react 单一来源（46 文件），无手绘 SVG、无混库 |
| 动效纪律 | 优。四档时长 80/120/200/240ms 全一次性播放；唯一循环 `.u-breath` 是产线状态语义脉冲；全部有 prefers-reduced-motion 兜底 |
| 焦点环 | 全局 `:focus-visible` 2px focus-ring + offset；W6.4 E2E 实证 |
| 对比度 | W6.4 已程序化复核：双主题全 token ≥4.5:1（最紧 4.51） |
| 视口稳定性 | 桌面固定窗口，min-h-screen 合理 |
| 触控目标 | 按钮 32/36/44px 三档；桌面端 pointer:fine，44px 大按钮留给主 CTA，合理 |

## 观察项（P2，不阻塞）

1. **数字区间 `–`（en-dash）**：`draft-modal.tsx`、`settings-drawer.tsx`（1–4 条）、`ai-workbench.tsx`、`tier-board.tsx`（55–74）。中文产品 UI 标准用法，保留；若未来接国际化再统一。
2. **开发态 React key 警告**：console 可见 `Each child in a list should have a unique "key"`，源自 `src/core/jsx-dev-runtime.js`（design-template 定制运行时，仅 development 构建生效，rspack alias 仅 isDev 注入）。生产构建不受影响。W3.1 已修过 Fragment 误标，剩余为既有噪音，历次走查均备案「无新增」。

## 双主题三端截图（本目录）

| 端 | classic-amber | deep-ocean |
|---|---|---|
| 项目库 | start-classic-amber.jpg | start-deep-ocean.jpg |
| 工作台·素材 | oneclick-classic-amber.jpg | oneclick-deep-ocean.jpg |
| 工作台·打点 | marker-classic-amber.jpg | marker-deep-ocean.jpg |
| 工作台·成片 | compose-classic-amber.jpg | compose-deep-ocean.jpg |
| 数据驾驶舱 | dashboard-classic-amber.jpg | dashboard-deep-ocean.jpg |
| 设置·软件更新+版本公告 | w65-update-panel-classic-amber.jpg | —（同结构，主题色随 token） |

## W7.1 全量回归结果

| 门 | 结果 |
|---|---|
| typecheck（workspace 全包） | 0 err |
| 前端单测（prototype） | 363/363 |
| electron lib | 414/414 |
| muxi-pipeline | 31 OK |
| jianying-editor | 22 OK（PYTHONIOENCODING=utf-8） |
| Playwright E2E | 21/21 |
| 浏览器控制台 | 无新增报错（仅既有 jsx-dev-runtime key 警告） |
