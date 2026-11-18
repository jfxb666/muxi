# 实施计划 · 视觉批次 2026-11：CTA 层级 / 行内进度可读化 / 空态收口

> 来源：improve-ui 审查报告（3 Findings + 1 次级项），用户委托「行你帮我调整」直接授权改码。
> 治理依据：prototype-v5/DESIGN.md（唯一强调色配额、五步编号圆=唯一进度表达）、docs/ui-upgrade-plan-v2.md、src/global.css 语义类。

## 变更总览

| 项 | 文件 | 改法 |
|---|---|---|
| F1 CTA 层级收敛 | src/pages/start.page.tsx | ①批量工厂按钮 primary→secondary（勾选后仍是唯一强调色语义?不——保留按钮禁用态可见原因行）；②直达卡「进入工作台→」primary→secondary，「新建项目→」保持 primary；③工具条只留「新建项目」一颗实心；④置灰原因可见化：批量工厂 disabled 时旁挂 12px 提示「勾选剧目后可用」 |
| F2 行内进度可读化 | src/pages/start.page.tsx | ProjectMiniPipeline 复用步骤轨编号圆语言：done=✓圆/active=实心青圆+呼吸/blocked=数字描边圆，当前活跃节点旁挂 2 字微标签，≥lg 显示；aria-label/ data-testid 保留 |
| F3 空态收口 | marker-timeline.tsx / start.page.tsx | ③门禁孤文 → EmptyState compact + 「回①导入素材」按钮；项目库底部孤儿文案 → 收进页头说明（去掉游离段落） |
| F3 驾驶舱 | dashboard.page.tsx | （审查实拍为空图表）当前代码已有 agg.total===0 EmptyState 分支——核对截图为旧版；补:mock 环境浏览器预览 1 点数据不渲染空网格属 ScoreDist 内部行为，本轮不动 ScoreDist（超范围），只确认空态分支已存在 |
| S1 MP4 折行 | export-panel.tsx | 「MP4 直出」→「MP4」（说明文案已解释 mp4 语义；分段按钮 padding 由 .ui-segment 全局控制不动） |

## 不做（超范围/已在位）
- dashboard 0 点空态：代码已有（dashboard.page.tsx agg.total===0 → EmptyState「还没有可判读的钩子点」），审查截图为旧版本渲染。
- 行为层欠账（批次2/4）：不在视觉批次。
- ui-segment 全局 padding：改 CSS 影响全部三处分段控件，风险大于收益。

## 测试契约（不可破坏）
- e2e/startup.spec.ts:36-51 批量工厂 disabled→勾选2→enabled+文案含"2"→清空 disabled
- e2e/startup.spec.ts:53-58 project-mini-pipeline 可见 + project-action-analyze 含"识别"
- e2e/export-config.spec.ts:32-41 export-mode-draft/mp4/both aria-pressed 切换 + 三段说明文案
- e2e/new-project.spec.ts / keyboard-path.spec.ts: create-project testid 存在
- data-testid 全部保留原名。

## 验证
1. pnpm --filter prototype typecheck
2. pnpm --filter prototype test（190 基线）
3. pnpm --filter prototype build
4. dev server（localhost:3000）三场景 Before/After 截图：start（工具条+行内进度）、step3 门禁、step5 导出分段
