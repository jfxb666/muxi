# Business Domain

> **状态：`dormant-future`（休眠保的将来包——保留、不接线、不删除）**
>
> - **保留原因**：用户已决策保留云备选（Supabase Edge Functions + 生成式 API 客户端路线）；当前桌面版不接线，但删包会丢掉这条备选的技术底座。
> - **活跃面定义**：活跃 = `prototype` + `components` + `electron`（`electron` 起宿主、`prototype` 出界面、`components` 供复用）。本包不属于活跃面。
> - **判定口径**：活跃面源码里出现指向本包的 `import` / `require` / 动态 `import()` / 副作用 `import` 即视为「被接线回潮」；守卫测试 `app/electron/lib/boundaries.test.mjs` 冻结了允许的引用清单。
> - **未来启用要做什么**：见 `docs/architecture/workspace-boundaries.md` 的「未来启用路径」（定契约 → `pnpm gen:supabase-api` → 落地 `business/` → 接线入口 → 回收 dormant 标注 → 跑 `test:lib` + `typecheck`）。

Production-facing application area（当前未接线，见上方 dormant-future 标注）。

## Intended source layout

- `src/pages/`
- `src/features/`
- `src/data/`

## Supabase Rule

- Platform-native Supabase usage belongs in `/workspace/lib/integrations/supabase`.
- Prefer generating functions with the Supabase CLI.
- Pages and features should consume generated API clients or hooks instead of calling `supabase.functions.invoke(...)` directly.
- If the project wants automatic OpenAPI generation, prefer a route-first solution such as `Hono + @hono/zod-openapi` over a custom inference script.
- Migrations should be created with the Supabase CLI under `/workspace/supabase/migrations`.
- Generated frontend API code should live under `/workspace/lib/api-client-react`.
- Shared request helpers and Supabase runtime integrations should live under `/workspace/lib/integrations`.

## Frontend Usage

- Import generated clients from `@workspace/api-client-react`.
- The template app shell already configures `configureGeneratedApi({ client })` once during bootstrap in `prototype/src/core/app.ts`.
- Business/features/pages should usually assume bootstrap is already done and focus on consuming the generated client or generated hooks.
- `GET` contracts without request bodies expose query hooks such as `useFooQuery()`.
- Contracts with request bodies expose mutation hooks such as `useCreateFooMutation()`.
- If a concrete hook export is not present yet for the current generated package, consume `generatedApi` or a boundary helper and regenerate after the contract changes.

```ts
import { generatedApi, useCreateFooMutation } from '@workspace/api-client-react'

await generatedApi.createFoo({ name: 'demo' })

const mutation = useCreateFooMutation()
```
