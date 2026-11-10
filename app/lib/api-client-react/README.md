# API Client React

> **状态：`dormant-future`（休眠保的将来包——保留、不接线、不删除）**
>
> - **保留原因**：用户已决策保留云备选（Supabase Edge Functions + 生成式 API 客户端路线）；当前桌面版不接线，但删包会丢掉这条备选的技术底座。
> - **活跃面定义**：活跃 = `prototype` + `components` + `electron`（`electron` 起宿主、`prototype` 出界面、`components` 供复用）。本包不属于活跃面。
> - **判定口径**：活跃面源码里出现指向本包的 `import` / `require` / 动态 `import()` / 副作用 `import` 即视为「被接线回潮」；守卫测试 `app/electron/lib/boundaries.test.mjs` 冻结了允许的引用清单。
> - **未来启用要做什么**：见 `docs/architecture/workspace-boundaries.md` 的「未来启用路径」（定契约 → `pnpm gen:supabase-api` → 落地 `business/` → 接线入口 → 回收 dormant 标注 → 跑 `test:lib` + `typecheck`）。

> **当前唯一引用**：`prototype/src/core/app.ts:4`（模板引导处的 `configureGeneratedApi` 接线；该文件头自注「don't change」，且 `__APP_CONFIG__` 无 Supabase 配置时 `bootstrapGeneratedApi()` 直接 return，桌面版实际不生效）。此引用已被守卫测试冻结为白名单，新增任何引用都会让测试失败。

Generated frontend client for Supabase Edge Functions（当前未接线，见上方 dormant-future 标注）。

## Source of truth

- Contracts live in `/workspace/supabase/functions/*/contract.ts`
- Refresh generated artifacts from `/workspace` with `pnpm gen:supabase-api`

## Import rules

- Frontend packages should import from `@workspace/api-client-react`
- Prefer creating one shared Supabase client with `createSupabaseClient(...)`
- Configure the generated client once at app startup with `configureGeneratedApi({ client })`
- In the template workspace, prototype bootstrap already does this once in `prototype/src/core/app.ts`
- Business/features/pages should usually consume generated query/mutation hooks or generated plain functions, not re-run bootstrap in feature code
- Hook names depend on the currently generated contracts; if a concrete `useXxxQuery` / `useXxxMutation` export is not present yet, use `generatedApi` first and regenerate after contracts are updated

## Example

```ts
import {
  generatedApi,
  useCreateFooMutation,
} from '@workspace/api-client-react'

await generatedApi.createFoo({ name: 'demo' })

const mutation = useCreateFooMutation()
```

If a project cannot pass a Supabase client, `configureGeneratedApi({ baseUrl, getAuthToken })` remains available as a fallback runtime mode.

## Generated outputs

- `src/generated/endpoints.ts`
- `src/generated/types.ts`
- `src/generated/api.ts`
- `src/generated/spec/route-manifest.json`
- `src/generated/spec/edge-functions.openapi.json`
