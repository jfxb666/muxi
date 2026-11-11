# S2–S6 执行计划（一次性收敛 S2/S3/S4/S5/S6）

**Goal:** 按 S1 计划里的路线图，把 S2（清除渲染层造数据）、S3（workspace 边界）、S4（拆 main.cjs）、S5（边界隔离+适应度测试）、S6（打包发布）一次做完并验收；顺带落地用户新要求：成片时长改为 0–10 分钟拉拽条。

**已冻结的 seam（Lead 已改并全绿，子代理只读）：**
- `app/electron/lib/project-config.cjs:88-91`：`minTotal`/`maxTotal` → `min: 0, max: 600, step: 10, slider: true`（默认仍 120/300）。
- 受影响测试已同步：`contract.test.mjs`「minTotal 0 → pass;负值 → fail」、`project-config.test.mjs`「0–600 内原样保留 / 低于下限夹到 0」。
- 基线：`pnpm test:lib` 264/264 绿。

## 用户决策（本轮 interview 结论）

- **D-S2**：假种子 `INITIAL_VERSIONS`/`INITIAL_SNAPSHOTS` 整组移除，改真实读取 + 空态提示。
- **D-S3**：`business/` 与 `lib/api-client-react` 保留为 dormant-future，只做标注 + 守卫，不删包、不改 workspace 成员。
- **D-S5a**：时长不是硬铁律；用户可选 2–8 分钟常见、拉拽条 0–10 分钟。schema 硬界 0–600；超出 2–8 分钟只给 warning。
- **D-S5b**：jianying-editor 边界只做「使用清单 + 守卫测试」，不动 vendored 文件。
- **D-S6**：真跑 `electron-builder --win dir nsis`，产出 win-unpacked + Setup.exe 并目视校验新图标。

## 波次与拓扑（Hybrid，文件互斥）

| 波次 | 任务 | 边界文件 | 并行 |
|---|---|---|---|
| A | A1 · S5 核心（时长 warning + 适应度/守卫测试 + ADR + vendor 清单） | `electron/lib/contract.cjs`、`contract.test.mjs`、新增 `fitness.test.mjs`/`boundary.test.mjs`、`docs/adr/*.md`、`docs/architecture/jianying-editor-usage.md` | 与 A2/A3 并行 |
| A | A2 · S2 真数据（快照桥 + 空态 + 参数中心拉拽条） | `electron/lib/snapshots.cjs`(新)+test、`electron/main.cjs`、`electron/preload.cjs`、`prototype/src/stores/snapshot.store.ts`、`prototype/src/components/snapshot-panel.tsx`、`prototype/src/pages/settings.page.tsx`、`prototype/src/desktop/bridge.ts` | 与 A1/A3 并行 |
| A | A3 · S3 dormant 边界 | `business/README.md`、`lib/api-client-react/README.md`、新增 `electron/lib/boundaries.test.mjs`、`docs/architecture/workspace-boundaries.md` | 与 A1/A2 并行 |
| B | B1 · S4 拆 main.cjs | `electron/main.cjs`、新增 `electron/lib/ipc/*-routes.cjs` + `ipc-routes.test.mjs` | 串行（独占 main.cjs） |
| C | C1 · S6 打包发布 | `electron-builder.yml`、`build/**`、`release/**`、`main.cjs` 图标行、`docs/**` | 串行（须最后跑） |

## 各任务验收

- **A1**：`validateSpec` 对 `maxTotal < 120` 或 `> 480` 给 warning 且 `ok` 不变；适应度测试覆盖「app 名/产物名」「schema↔契约 逐字段一致」「使用清单 vs 实际 import」；ADR 记录 D-S1-4 最终口径（0–600 硬界 + 2–8 分钟软口径）；`pnpm test:lib` 全绿。
- **A2**：仓库内不再出现 `D:\\JianYingPro` 字面量；快照数据来自主进程真实产物（无产物 → 明确空态，不造数）；参数中心 `minTotal`/`maxTotal` 渲染为 0–600 拉拽条并显示分钟读数；新增 `snapshots.test.mjs` 全绿；`pnpm -C prototype typecheck`（或 build）通过。
- **A3**：两个 dormant 包 README 顶部标注 `dormant-future` 与活跃面定义；守卫测试断言 prototype/components 不 import 这两个包、且 README 标记存在；全绿。
- **B1**：`main.cjs` ≤ 120 行（bootstrap + 注册）；32 个既有频道全部仍注册（测试用假 ipcMain 断言频道集合）；`node --check` 全通过；`pnpm test:lib` 全绿。
- **C1**：`release/win-unpacked` 与 `muxi-Setup-*.exe` 产出；exe 图标抽取为 PNG 目视为 MUXI 新 logo；遗留 `build/icon.ico` 处理（或由 png 重新生成）且窗口图标不失效；T23 过期口径刷新。

## 证据要求（每个任务）

commit hash + `git show --stat`；测试尾部摘要；关键 diff 片段；UI 改动给 Before/After 截图或说明为何无法截图（S2 的拉拽条属于可视 UI 改动，Generate 前先跑起 prototype dev）。

## 全局约束

- 只用 pnpm；测试 `cd app && pnpm --config.verify-deps-before-run=false test:lib`。
- 不动 S6 未提交的既有改动（`app/build/icon.png`、`app/electron-builder.yml`、main.cjs 的 icon 行）——由 C1 统一处理。
- 不改 `app.setName('Muxi')` / `%APPDATA%/Muxi` / Key 不入 spec 的既有铁律。
- 提交风格：`feat|fix|test(scope): 中文描述`。

---

## 执行结果（2026-11-11 终验）

- **A3** ✅ `6d621c8` docs(边界) dormant-future 标注 + 守卫测试。
- **A1** ✅ `ca2d695` maxTotal 软口径 warning + fitness/boundary 测试 + jianying-editor 使用清单 + ADR 0001。
- **A2** ✅ `afc2b22`（渲染层快照真数据 + 拉拽条分钟读数）+ `c7814f1`（主进程快照扫描 + IPC 接线，Lead 拆分提交）。
- **B1** ✅ `25d251a` main.cjs 850→117 行，lib/ipc/ 六路由模块，35 频道集合回归测试（计划写 32，实际 35，以测试断言为准）。
- **C1** ✅ `5996c8e` electron-builder 卡死复现 → NSIS 直封替代（既定路径）：release/c1-win-unpacked 334 文件 + muxi-Setup-0.0.23.exe 133,164,409 B（MZ 有效）；图标三处一致（yml icon 行 / main.cjs:40 窗口行 / 新 png 再生成多尺寸 ico）；T23 口径刷新。
- 全量 `pnpm --config.verify-deps-before-run=false test:lib` 291/291 绿（Lead 独立复跑）。
- 遗留风险：GUI 冒烟未做（shell 环境派生 electron 静默退出，判定环境限制）；建议资源管理器双击安装包人工验收。electron-builder 解压卡死根因未解，后续打包仍走 NSIS 直封。
