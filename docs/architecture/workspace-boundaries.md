# Workspace 边界：活跃面 vs dormant-future

> 决策来源：`docs/plans/2026-11-10-s2-s6-execution.md` 的 D-S3 —— `business/` 与 `lib/api-client-react` 保留为 dormant-future，只标注 + 守卫，不删包、不改 workspace 成员。
> 守卫测试：`app/electron/lib/boundaries.test.mjs`。

## 1. 现状清单

| 成员 | 目录 | 状态 | 活跃面引用 |
|---|---|---|---|
| `electron` | `app/electron/` | 活跃（宿主：主进程 + preload） | — |
| `prototype` | `app/prototype/` | 活跃（渲染界面，rspack 打包 `desktop.html`） | 被 electron 加载 |
| `components` | `app/components/` | 活跃（跨域复用 UI） | `prototype/src/**` 以 `@components/*` 引用 |
| `business` | `app/business/` | **dormant-future** | 0 处 |
| `@workspace/api-client-react` | `app/lib/api-client-react/` | **dormant-future** | 1 处，已冻结（见 §3） |

## 2. 判定口径

- **活跃面 = `prototype` + `components` + `electron`**。`electron` 起宿主、`prototype` 出界面、`components` 供复用；三者缺一则桌面版跑不起来。`business` 与 `lib/api-client-react` 不在活跃面。
- **扫描范围**：`app/prototype/src/**` 与 `app/components/**` 下的 `.ts/.tsx/.js/.jsx/.mjs/.cjs`（跳过 `node_modules` 与隐藏目录）。`electron` 不参与：主进程不 import 前端包，其边界由 A1 的适应度测试覆盖。
- **算作「接线」的写法**：`import ... from '<pkg>'`、副作用 `import '<pkg>'`、动态 `import('<pkg>')`、`require('<pkg>')`。命中包名本身或其子路径（如 `@workspace/api-client-react/generated`）都算。
- **不算**：注释、README/文档正文、`package.json` 依赖声明、`tsconfig` 的路径别名。包被「能解析」不等于被「接线」——守卫只认源码里的实际引用。
- **改边界的口径**：任何一侧变化都必须同步三处 —— 两个包的 README 顶部段落、本文件、`boundaries.test.mjs` 的常量。

## 3. 唯一冻结活口：`prototype/src/core/app.ts:4`

- `app/prototype/src/core/app.ts:4` 仍 `import { configureGeneratedApi, createSupabaseClient } from '@workspace/api-client-react'`；`prototype/package.json` 也把它列为 `workspace:*` 依赖，删掉会断 `pnpm install` 解析与 `typecheck`。
- 该文件头自注 `// design-template code, don't change this file.`，且 `bootstrapGeneratedApi()` 在 `__APP_CONFIG__.supabaseUrl/anonKey` 缺失时第 50 行直接 `return` —— 桌面版没有 Supabase 配置，这段实际不生效。
- 因此守卫不写「零引用」，而是把这一条**精确冻结**成白名单（`API_CLIENT_ALLOWLIST`：file + line + specifier 三元组）。效果：新增任何一条引用即失败；白名单被清空时测试也会失败并提示回收 dormant 标注。
- **升级为零引用严格模式**：摘掉 `app.ts` 的这条 import 与 `bootstrapGeneratedApi()`（同时从 `prototype/package.json` 移除依赖），然后把 `API_CLIENT_ALLOWLIST` 置为 `[]`。

## 4. 守卫测试

- 位置：`app/electron/lib/boundaries.test.mjs`（被 `test:lib` 的 `node --test "electron/lib/*.test.mjs"` 自动纳入）。
- 运行：`cd app && pnpm --config.verify-deps-before-run=false test:lib`；单跑：`cd app && node --test electron/lib/boundaries.test.mjs`。
- 断言：
  1. 活跃面零引用 `business`（含 `@workspace/business` 别名）。
  2. 活跃面对 `@workspace/api-client-react` 的引用**恰好等于**冻结清单。
  3. 扫描器自检 —— 目录存在、解析出 >100 条 import、能命中 `@components/workflow-header` 与 `app.ts`（防「路径写错所以永远绿」）。
  4. 两个 README 顶部含 `dormant-future` 与「保留原因 / 活跃面 / 未来启用」四要素，且活跃面定义点名 prototype + components + electron。
  5. `pnpm-workspace.yaml` 仍含 `business` 与 `lib/api-client-react` 两个成员。

## 5. 未来启用路径

首个真实云函数落地、需要这条备选时，按顺序做：

1. **定契约**：在 `app/supabase/functions/<fn>/contract.ts` 写请求/响应契约（契约是 SSOT）。
2. **生成客户端**：`cd app && pnpm gen:supabase-api`，产物落到 `lib/api-client-react/src/generated/`（不手改产物）。
3. **落地实现**：业务代码写在 `app/business/`（`app/AGENTS.md` 的默认写作用域），消费 `@workspace/api-client-react` 的生成 hook / `generatedApi`。
4. **接线入口**：由 `electron` 侧（主进程或新增渲染入口）承载 Supabase 配置与页面挂载，不让 `prototype` 直接消费云客户端。
5. **回收 dormant 标注**：删除两个 README 顶部段落、更新本文件 §1 表格、把 `boundaries.test.mjs` 的 `DORMANT_PACKAGES` 收窄到真正剩余的 dormant 包（全启用则整条规则随文件删除）。
6. **验收**：`cd app && pnpm --config.verify-deps-before-run=false test:lib` 全绿 + `pnpm typecheck` 通过。

> 任何一步跳过都会留下「包是活的、守卫还按 dormant 判」的漂移，守卫测试会以红的方式提醒。
