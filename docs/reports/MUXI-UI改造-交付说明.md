# MUXI UI 改造 · 交付说明（第 1 批执行结果）

执行依据：`幕析MUXI-UI改善执行计划.md`（批次 1–3 + 批次 2 中可落地的一条）。
设计依据：impeccable 的 craft-floor（对比度/间距/状态/浏览器原生表面）、ui-design-brain 的行式列表与空态/骨架规范、design-token-bridge 的 token 单一真源思路。
改动文件：10 个，全部在 `app/prototype` 内；未动 `apps/business`、未动 Electron 主进程。

---

## 一、改了什么

| 文件 | 改动 | 解决的真实问题 |
| --- | --- | --- |
| `src/data/theme.json` | 新增 4 个字号键 `title 26 / title-sm 18 / title-section 18 / body-sm 13`；`text-muted` 62%→64%；`status-error` 由 `0 70% 50%` 改 `0 72% 72%`；新增 `border-control / progress-track / error-solid` | 页面引用的 4 个字号类此前**根本没生成**，37 处全渲染成 16px，h1 和正文一样大，层级是平的；`status-error` 当正文只有 3.02:1；`border-subtle` 描边只有 1.57:1；进度槽与卡片同色没有"槽" |
| `src/global.css` | `.ui-field` 描边由 `border-subtle` 改为 `border-control` | 输入框边界 1.57:1，低于非文本控件 3:1 下限，深色下基本看不出输入区在哪 |
| `oneclick/compose-grid.tsx`（3 处）、`material-grid.tsx`、`export-panel.tsx`、`point-detail.tsx`、`ending-library-panel.tsx` | 内联表单控件描边同改 `border-control` | 同上（用 Tailwind 内联样式的那批输入框没走 `.ui-field`） |
| `oneclick/task-center.tsx` | 进度槽 `bg-surface-raised` → `bg-progress-track`；补 `role="progressbar"` + `aria-valuenow` | 进度槽压在 raised 卡片上几乎同色，看不出一条进度条该有的"轨道"；屏幕阅读器读不到进度 |
| `components/desktop-topbar.tsx` | 高度 `h-12` → `h-14` | 顶栏装不下"可以出片"胶囊按钮 + 14px 正文的行高 |
| `pages/start.page.tsx` | 删掉重复挂载的 `DesktopTopbar` 与 `SettingsDrawer`（外壳已挂）；删 eyebrow；项目库改行式列表；加载改骨架；空态改成内联；封面退成 72×40 静态块；打开工程改为"先 navigate 再一次性写状态 + 检查 ok" | 详见下节 |

### 项目库（`start.page.tsx`）具体做了什么

1. **去掉重复顶栏 / 抽屉**：`desktop/index.tsx` 已经统一 `sticky` 渲染 + 全局 `SettingsDrawer`，页面内再挂一份，两层可滚动容器叠着，抽屉状态也各存一份。
2. **去掉 header 上方的小字**（`MUXI · 短剧切片工作台`）：标题自己扛层级，不需要眉标。
3. **卡片墙 → 行式列表**：一行一条工程，固定三列 —— `缩略块 | 标题+画布/上次打开 | 阶段 + 箭头`。列表里只保留"这部剧是什么 / 到哪一步 / 能不能进去"，磁盘路径从可见文案退到 `title` 悬浮与 `aria`。
4. **封面不再逐卡解码**：原来每张卡 `listEpisodes` + `mediaUrl` + `<video>` 播首帧（N 次 IPC + N 个解码器，还引入 `coverCache` 与鉴权失效），现在换成静态缩略块（画布尺寸 / `—`）。列表里没有一张 16:9 大图压过标题。
5. **骨架代替 spinner 文案**：3 行 `ui-skeleton`，形状和真实行一致。
6. **空态不再是一整块大卡**：图标 + 标题 + 一句解释 + 主按钮 + 示例入口，`max-w-[58ch]`，不做外框。
7. **打开工程的逻辑修复**：`projectOpen` 失败的 `ok: false` 以前被直接忽略，继续写 `loadProject/setStage` 然后跳转，工作台会显示上一部剧的素材、并停在旧阶段；现在失败即 `toast` 并 `return`，成功路径按"先跳转、再一次性应用状态"，只应用一次。

---

## 二、验证（都是跑出来的，不是推断）

| 检查 | 结果 |
| --- | --- |
| `pnpm run typecheck`（工作区 5 个包） | 通过 |
| `pnpm --filter prototype run build` | exit 0（仅原有 `export 'Page'` 警告，与本次改动无关） |
| 产物 `dist/start.html` 实测 | `.text-title{font-size:26px}`、`.text-title-section{font-size:18px}`、`.text-title-sm{font-size:18px}`、`--color-border-control`、`--color-progress-track`、`--color-error-solid` 均真实存在 |
| `pnpm --filter prototype run test` | 190 passed / 0 failed |

对比度我自己按 WCAG 2.x 的 sRGB 公式实算了一遍（HSL → sRGB → 相对亮度），不是抄文档：

| 组合 | 改前 | 改后 | 结论 |
| --- | --- | --- | --- |
| `border-subtle`(28%) 描边 vs raised 面 | 1.57:1 | — | 输入框边界几乎不存在 |
| `border-control`(54%) vs raised 面 | — | 4.23:1 | 过非文本 3:1，且不抢注意力 |
| `status-error` 旧 (0 70% 50%) vs raised | 3.02:1 | — | 红字当正文不合格 |
| `status-error` 新 (0 72% 72%) | — | 5.81:1 | 过 4.5:1 |
| `error-solid`(46%) 作底 + 白字 | — | 5.67:1 | 实心红按钮可用 |
| `progress-track`(46%) vs base | — | 3.78:1 | 轨道可见 |
| `text-muted` 62% → 64% vs raised | 5.51:1 | 5.86:1 | **本来就过 4.5**，这次仅是与 `text-secondary`(8.33) 拉开层级，不是修 bug |
| 品牌琥珀 vs raised | — | 6.99:1 | 正文级可用 |

顺带一个发现：**执行计划文档里的对比度数字（4.7 / 2.42 / 4.3 / 6.1 / 3.6 / 7.0 / 4.6 / 2.9）用标准 sRGB 公式复现不出来**，方向对、量级偏。所以上面这张表是我自己算的，文档那一栏只当线索。

自己看效果：`cd muxi/app/prototype; pnpm run dev`。

---

## 三、和文档对不上的地方（没改，也没编）

1. **2.2 / 2.3 的 Python 路径在本仓库不存在。** 文档写 `muxi/py/muxi_pipeline/dupcheck/by_timeline.py`，实际 `muxi/` 下没有 `py/` 目录；Python 只在 `skills/duanju-cut-planning/scripts/`（01_timeline、02_ocr、03_merge、04_validate）和 `skills/muxi-pipeline/`。我在 `03_merge_ocr.py` 里搜不到 `1:0:0`、`4s/8s 静音`、占位保护相关代码，所以"占位条必须受保护"和"产线读旧指纹"这两条**没有对应的真实代码可改**。要么是文档对着另一个分支/另一个仓库写的，要么这段逻辑在别处 —— 给我正确路径我立刻改。
2. **2.4（封面逐卡 IPC）根因在 `ProjectCover` 组件里，不在 main.cjs。** 我用"列表不再渲染首帧"直接从根上解决，没有去改主进程加 `coverUrl` 字段。
3. **批次 4（草稿列表 / 工程层持久化）没做。** `app/electron/main.cjs` 等 9 个文件在我动手前就已有未提交改动（`update-service`、`secret-store`、`preload`、`bridge` 等），混在一起会让 diff 不可审。要做请让我单开分支。

---

## 四、还剩什么（第 5 批清单，按性价比排）

| 项 | 影响 | 规模 |
| --- | --- | --- |
| 死代码 4 文件（`pages/import`、`application-old`、`cut.page`、`ai-workbench`）+ `template-import` | 搜索/替换永远改多了，AI 改错改到死文件上 | 删 5 文件 + 路由表同步，半小时 |
| 任务中心的 `Set` 上限 / 清空策略 | 长跑后内存与列表失真 | 小改 |
| 空态收口成 `ui-empty` 组件 | 现在 6 处各写各的 | 中，逐个替换 |
| 硬编码色（`text-error`、`bg-error`、`checked:bg-*`、`text-white/90`、`border-primary`）→ token | 换主题要全库搜索，颜色漂移没人发现 | 中，且需要先补 `text-danger` 等语义键 |
| `start.page` 的 `pulse` 动效 + `draft-preview` 的埋点（46 / 6px / 32px 那三处手写值） | 与 token 脱钩，改字号就破 | 小 |
| toast 统一收口（现在 5 处各写一个） | 交互不一致 | 中 |

---

## 五、前置说明

动手前工作区已有 9 个未提交改动（`settings-drawer.tsx`、`electron/*`、`package.json`、`scripts/package-win.mjs` 等），不是本次改的，我一行没碰。本次 10 个文件的 diff 可直接 `git diff -- app/prototype` 单独审。

## 六、修正记录（你反馈"首页少了东西、缩略图没了"之后）

1. **设置入口补回顶栏**：`desktop-topbar.tsx` 新增 `⚙ 设置` 按钮（原来只能靠"可以出片"那颗状态胶囊去猜），点开就是设置抽屉，标签为 `Key / 素材目录 / 模板管理 / 片尾库 / 软件更新` —— 也就是首页要的东西一次齐了。已实测点击可打开。
2. **缩略图改回真实首帧**：`start.page.tsx` 新增 `ProjectThumb`，96×54 显示首集 0.2s 帧；取图**串行队列 + 按素材目录缓存**（失败缓存空串），字标先占位、首帧 `onSeeked` 后淡入，取不到图也不会留破图。这样既满足"要看得到封面"，又不回到"十张卡同时开十个解码器、十几次 IPC"的老路。
3. 我原来的问题是：删重复顶栏时把**入口**一起删了，又把封面换成字标 —— 属于"按设计原则走到了用户需求的反面"，这次按你的实际期望改回来。

已验证：`pnpm --filter prototype run build` 通过；重启客户端实测首页顶栏有 `引导 / 设置 / 可以出片`，列表缩略块显示真实画面，点击设置成功打开抽屉（截图见 `改造后-项目库-含设置与缩略图.png`、`改造后-设置抽屉.png`）。

生成时间：2026-11-14
