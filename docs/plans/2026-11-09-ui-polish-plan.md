# UI 整体优化实施计划(幕析,A 路线已确认)

> 2026-11-09。范围:全六页 + 共享组件。原则:升级 `.ui-*` token 不推翻体系;暗色单主题;动效=反馈≤250ms;零假数据;产线/lib 逻辑零改动。

## W1 基础层 + 共享组件 + 动效基建(单代理,保证一致性)

1. **token 升级**(global.css/tailwind.config.ts/theme.json):
   - 面板三层微调提对比(surface-base/raised/elevated);文字主色提亮到 WCAG AA(正文对比 ≥4.5:1)
   - 字号阶梯 12/13/14/16/20;圆角 token:`--r-sm:8px --r-md:12px --r-lg:16px`(卡片 12、弹层 16、控件 8)
   - 字体栈:`"Segoe UI Variable", "Microsoft YaHei UI", system-ui, sans-serif`;等宽继续 font-mono
   - 暗色细滚动条(::-webkit-scrollbar 8px,thumb raised 色);`:focus-visible` 统一 2px 品牌色焦点环
2. **Radix 重包**(A 路线,`pnpm --filter prototype add radix-ui`):
   - `ui/toast.tsx` → Radix Toast(保留现有调用签名!页面零改动);`draft-modal`、`settings-drawer`、`template-import`、`compose-preview` 弹层 → Radix Dialog(焦点圈定/Esc/aria)
   - `.ui-*` 类名全部保留,只换内部实现
3. **标准化四组件**(新文件,供 W2 页面用):
   - `ui/pipeline-progress.tsx`(阶段中文+百分比+current/total,平滑插值)、`ui/status-dot.tsx`(pass/warn/fail 三态)、`ui/path-text.tsx`(等宽截断+title)、`ui/empty-state.tsx`(icon+标题+说明+可选动作)
4. **动效基建**:`ui/motion.ts` 预设(pageTransition/ListItem stagger/spring 进度/pop 弹层,全部 ≤250ms;`useReducedMotion` 降级);desktop/index.tsx 页面切换挂 AnimatePresence
5. 验证:typecheck/build/渲染层 29 测试绿;commit `feat(ui): 基础层——token/Radix 重包/标准化组件/动效基建`

## W2 六页打磨(3 代理 × 2 页,W1 的 spec 为准)

- 组 1:start + library(开始页卡片网格/片尾库表格)
- 组 2:import + understand(导入向导/探测表/台词表)
- 组 3:cut + settings(切点表/汇总条/设置页三块)
- 每页:套 EmptyState/StatusDot/PipelineProgress/PathText;表格走规范;动效用 W1 预设;不造数据
- 每代理:typecheck + 渲染层测试绿后 commit

## W3 动效过场 + 评审 + 收尾

- 联合评审(设计一致性/无障碍/回归)→ 修复 → 六页截图自查清单写报告 → 重打安装包(dir,nsis 若镜像可用)

## 验收清单

- Node 218 / 渲染层 ≥29 / typecheck / build 绿,警告与基线一致
- `.ui-*` 类签名不破坏;零假数据;键盘 Tab 走查全部弹层;`prefers-reduced-motion` 降级
- 产线/lib 零改动(测试数不变证明)
