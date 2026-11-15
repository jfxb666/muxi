# W6.4 对比度抽查表 · WCAG 2.1 AA（正文 ≥4.5:1）

> 日期：2026-11-16 · 工具：`src/utils/wcag-contrast.ts`（纯函数，与 WCAG 2.1 §1.4.3 公式一致）
> 口径：正文 token 对三级表面（base/raised/elevated）≥4.5:1；徽章 = 彩字 + 同色 10% 底 ≥4.5:1；
> text-inverse 落实心 brand/success/hook 色 ≥4.5:1；focus-ring 与 brand-primary 同源。
> 持久化守卫：`src/utils/contrast-audit.test.ts`（10 用例，随 `pnpm test` 跑，token 回退即红）。

## classic-amber（默认主题）

### 正文 token 对三级表面

| token | base | raised | elevated | 结论 |
|---|---|---|---|---|
| text-primary | 16.04 | 13.40 | 10.78 | ✅ |
| text-secondary | 9.76 | 8.16 | 6.56 | ✅ |
| text-muted | 6.90 | 5.77 | 4.64 | ✅（最低 4.64） |
| brand-primary | 8.44 | 7.05 | 5.68 | ✅ |
| status-success | 8.38 | 7.00 | 5.63 | ✅ |
| status-warning | 8.02 | 6.70 | 5.39 | ✅ |
| status-error | 8.32 | 6.95 | 5.59 | ✅ |
| type-hook | 8.58 | 7.17 | 5.77 | ✅ |

### 徽章（彩字 + 同色 10% 底，叠加在最亮 elevated 上为最紧约束）

| token | badge on base | badge on raised | badge on elevated | 结论 |
|---|---|---|---|---|
| brand-primary | 7.07 | 5.83 | 4.72 | ✅ |
| type-hook | 7.14 | 5.87 | 4.76 | ✅ |
| status-success | 7.09 | 5.86 | 4.76 | ✅ |
| status-warning | 6.76 | 5.57 | 4.51 | ✅（最低 4.51） |
| status-error | 6.96 | 5.73 | 4.64 | ✅ |

### text-inverse（实心块上的反白字）

| 底色 | 对比度 | 结论 |
|---|---|---|
| brand-primary | 8.44 | ✅ |
| brand-primary-hover | 9.97 | ✅ |
| status-success | 8.38 | ✅ |
| type-hook | 8.58 | ✅ |

## deep-ocean

### 正文 token 对三级表面

| token | base | raised | elevated | 结论 |
|---|---|---|---|---|
| text-primary | 17.08 | 15.78 | 13.50 | ✅ |
| text-secondary | 9.98 | 9.22 | 7.88 | ✅ |
| text-muted | 6.99 | 6.46 | 5.52 | ✅ |
| brand-primary | 6.82 | 6.30 | 5.39 | ✅（本次由 hsl(226 88% 62%) 调至 hsl(224 84% 71%)，降饱和提亮） |
| status-success | 8.39 | 7.75 | 6.63 | ✅ |
| status-warning | 9.51 | 8.79 | 7.52 | ✅ |
| status-error | 7.36 | 6.80 | 5.82 | ✅ |
| type-hook | 11.47 | 10.60 | 9.06 | ✅ |

### 徽章（彩字 + 同色 10% 底）

| token | badge on base | badge on raised | badge on elevated | 结论 |
|---|---|---|---|---|
| brand-primary | 5.97 | 5.42 | 4.59 | ✅（最低 4.59） |
| type-hook | 9.56 | 8.63 | 7.27 | ✅ |
| status-success | 7.26 | 6.59 | 5.58 | ✅ |
| status-warning | 8.14 | 7.38 | 6.24 | ✅ |
| status-error | 6.45 | 5.86 | 4.97 | ✅ |

### text-inverse（实心块上的反白字）

| 底色 | 对比度 | 结论 |
|---|---|---|
| brand-primary | 6.39 | ✅（本次由近白 hsl(220 30% 96%) 调至深藏青 hsl(226 45% 12%)，旧值仅 3.86 不达标） |
| brand-primary-hover | 8.00 | ✅ |
| status-success | 7.86 | ✅ |
| type-hook | 10.75 | ✅ |

## 本轮调整摘要（theme.json）

| token | 主题 | 旧值 | 新值 | 原因 |
|---|---|---|---|---|
| brand-primary / brand-accent / focus-ring | classic-amber | hsl(38 92% 45%) | hsl(38 92% 52%) | 正文/徽章线不达标 |
| brand-primary-hover | classic-amber | hsl(38 96% 54%) | hsl(38 96% 62%) | hover 实心块上的 inverse 对比 |
| status-success | classic-amber | hsl(142 60% 42%) | hsl(142 64% 49%) | 徽章 on elevated 4.2 → 4.51 |
| status-warning | classic-amber | hsl(38 92% 55%) | hsl(28 94% 62%) | 同上 |
| status-error | classic-amber | hsl(0 72% 68%) | hsl(6 74% 76%) | 徽章线不达标（色相 0→6 保红观感） |
| type-hook | classic-amber | hsl(255 62% 68%) | hsl(255 62% 80%) | on elevated 3.78 → 5.77 |
| brand-primary / brand-accent / focus-ring | deep-ocean | hsl(226 88% 62%) | hsl(224 84% 71%) | 三级表面全线 3.5~4.4 → ≥5.39（降饱和比提亮度更有效） |
| brand-primary-hover | deep-ocean | hsl(226 92% 70%) | hsl(226 92% 78%) | inverse-on-solid 线 |
| text-inverse | deep-ocean | hsl(220 30% 96%) | hsl(226 45% 12%) | on brand 3.86 → 6.39 |

## 键盘走查（E2E，`e2e/keyboard-path.spec.ts`，21 passed 总套件内 3 条）

1. 纯键盘新建工程进工作台：Tab 聚焦「新建项目」→ Enter → 工作台；吸底「开始分析」可聚焦可用。
2. 纯键盘完成 新建→分析→打点→成片→导出→生成：全程 Tab/Enter/Space，零鼠标——
   新建 → Enter「开始分析」→ 分集卡 Enter 进第 1 集 → Enter「用这版打点去成片」→
   Space 勾选全选（batch-summary「3 条已选」）→ Enter「合成并导出草稿」→ 结果卡「已生成」。
3. 焦点环：键盘聚焦「新建项目」computed outlineStyle = solid（`:focus-visible` 全站 2px focus-ring）。

## 徽章底色配套调整

彩字徽章的半透明底由 `/15` 统一降为 `/10`（提升徽章内对比度）：hook-tiers、compose-grid、
export-panel、point-detail、material-grid、onboarding-panel、reflux-panel、error-boundary；
同时给 marker-timeline 的「添加高光/添加钩子」补 `aria-pressed`。
