# v5 五步工作台落地实施计划（2026-11-18）

依据：`prototype-v5/DESIGN.md`（视觉唯一治理依据）+ `prototype-v5/设计说明书.md`（§4.1 门禁矩阵、§8 落地映射，已核验 muxi/app 现状）。

UI 风格决策：**采用新 Control Room 主题**（theme.json 新增 `control-room` 并设为默认），旧 `classic-amber`/`deep-ocean` 保留可切回。

## 现状基线（已核验）

- `OneclickStage = 1|2|3`（导入 / 识别打点 / 成片导出）；五节点流程卡 `CockpitFlow` 已存在（大卡形态，非吸顶步骤轨）。
- 识别闭环已通：`MaterialGrid.runAnalyze`（台词预处理 → aiAnalyze → 刷新 tags），`muxi:analyze` 全局事件触发，进度经 `desktop:progress` 进 task.store。
- 参数面板 `ParamPanel`（组合预估/结构建议/风格预设/规则组）挂在阶段 1 右栏；导出 `ExportPanel` 挂在阶段 3 右栏。
- 持久化：主进程 config（projectCurrent.stage 钳 1..3）+ URL 参数 hydration + 旧页重定向 LEGACY_STAGE。
- 版本 0.4.0（app）/ 0.2.0（prototype）。

## 任务分解（每任务一提交）

### T1 Stage 模型 1..5
- `oneclick.store.ts`：`OneclickStage = 1..5`，注释更新（①素材 ②识别 ③高光 ④组合 ⑤导出）。
- `shortcuts.ts`：`stage-1..5`；打点 h/k/Delete 移到 stage 3；组合撤销 stage 4/5；预览播放 stage 4。
- `desktop/index.tsx`：`projectCurrent.stage` 钳 1..5；旧持久值映射 {1→1, 2→3, 3→4}；旧页重定向 import→1 / understand→3 / cut→4。
- `pipeline-stage.ts`：focusIndex 按五步映射（1→素材 2→分析 3→打点 4→成片 5→导出）；`pipeline-stage.test.ts` 同步。
- `oneclick.page.tsx` HELP_ROWS 1..5。

### T2 吸顶五步步骤轨（替代 CockpitFlow）
- 新建 `components/oneclick/workflow-stepsbar.tsx`：工程名 + 五步编号圆（22px，done=✓ / current=青实心 / next=灰）+ 1px 连接线 + 「可点击跳步」提示；sticky 吸顶；全部可点（§4.1：门禁只作用于页内，不在步骤轨）。
- `oneclick.page.tsx` 用步骤轨替换 CockpitFlow 卡；删除 `cockpit-flow.tsx`（能力由步骤轨 + 各步页承接）。
- sticky top 与 `OneclickTopbar` 实高对齐。

### T3 ② AI 识别页（新）
- 新建 `components/oneclick/recognize-step.tsx`：
  - 主区：识别范围卡（全部 N 集 / 增量青条「已识别 M 集不重复处理」，数据来自 analyzeResult 批次）、策略卡（推荐默认 / 自定义开 AiConfigModal）、产物预期卡、进行中进度卡（第 N/M 批 + 取消）。
  - 右栏：本地识别卡（无调用费用、批次缓存信息）、工程信息卡（剧名/集数）。
  - 吸底：[开始识别]（门禁：已导入、非演示集、未在跑）→ 复用 `muxi:analyze`；演示集给 [去高光预览] 演示路径。
- 自动承接（§4 规则）：仅本页发起且仍停留时，识别成功完成 → `setStage(3)` + Toast；后台完成只 Toast 不跳页。
- `ParamPanel` 移除「AI 识别配置」按钮（识别配置归②）。

### T4 ③④⑤ 重排 + 门禁矩阵
- stage1：主区 MaterialGrid；右栏换轻量「工程信息摘要 + 识别预期」卡（ParamPanel 移走）；吸底 [开始 AI 识别] → setStage(2)。
- stage3（原 2）：打点工作区原样；footer 改「用这版打点去组合」→ setStage(4)。
- stage4（新）：主区 ComposePreview + ComposeGrid；右栏 ParamPanel（策略归位④）；吸底 [去导出]（门禁 combos>0）；无点空态 + 回③ ghost。
- stage5（原 3）：主区 ExportPanel（手风琴）；右栏导出摘要卡；吸底 GenerateBar；无组合空态回④。
- 门禁文案按 §4.1 矩阵逐条落地。

### T5 项目库直达卡 + Control Room 主题
- `start.page.tsx`：主功能直达卡「原片顺剪」（五步预告 + 进入按钮），继续卡沿用最近工程置顶（A-3）。
- `theme.json`：新增 `control-room`（墨蓝黑三级表面 + 信号青 #2dd4bf + 语义色），`defaultTheme` 指向它。

### T6 术语统一 + 版本 0.5.0
- 用户可见文案：「分析」→「AI 识别」、「打点」→「高光」入口语境、「成片」→「组合」、阶段一/二序号 → ①②③④⑤；data-testid 不改。
- 版本：app/package.json 与 prototype/package.json 同步 0.5.0（minor：流程结构改版）。

### T7 验收
- `pnpm typecheck`、`pnpm --filter prototype test`、`pnpm build:prototype` 全绿；修复所有回归。

### T8 打包 + 上传
- `pnpm package:win`（后台运行）。
- 提交并 push origin（用户已明确要求上传 GitHub）。

## 明确不做（YAGNI）
- 不引入路由库；不新增交付/复盘顶层页（沿用 dashboard，留 P2）。
- 不动主进程 IPC 契约；不迁移 business 包。
- 不改原型 HTML（prototype-v5 是规格，不是代码源）。
