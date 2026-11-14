# MUXI v2.0 十小时 Loop 执行计划（Claude Design · 可无人值守迭代版）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans 或 subagent-driven-development 按任务执行。步骤用 checkbox（`- [ ]`）跟踪。
> 版本：v2.0-loop · 2026-11-15
> 配套文档：总纲 `docs/plans/2026-11-15-v2-master-plan.md`（三主线 + Skills 军火库）
> 本文档 = 把总计划拆成 **10 小时可连续执行的 Loop 任务流**：每个任务带验收标准、回滚点、进度记录位置。
> 约束：本地运行不变；每任务独立可验证、可中断、可续跑；不许跳过质量门。

---

## 〇、Loop 运行模型（怎么用这份计划）

```
读取 PROGRESS.md → 领取下一个未完成任务 → 执行(含测试) → 质量门 → 更新 PROGRESS.md → commit → 下一个
```

- **PROGRESS.md**（`docs/plans/v2-progress.md`）是唯一进度事实源：每个任务完成后立即打勾 + 写一行"做了什么/验证了什么"。
- **每次 commit** = 一个任务（或一个任务内的大步骤），message 前缀 `feat|fix|test|docs|chore(v2):`。
- **中断安全**：任何时刻停掉，重启后从 PROGRESS.md 第一个未勾任务继续，不依赖会话记忆。
- **禁止事项**：不改 store 语义（只加派生 selector）；不引入云端依赖；不跳过 typecheck/测试；UI 改动必须双主题都过。

### 质量门（每任务收尾强制，全绿才算完成）

| 门 | 命令 | 位置 | 通过标准 |
|---|---|---|---|
| 类型 | `pnpm run typecheck` | `app/` | 0 error |
| 前端测试 | `npx tsx --test tools/*.test.ts tools/*.test.mjs src/utils/*.test.ts` | `app/prototype/` | 全 pass（基线 190，只增不减） |
| 产线测试 | `python -m unittest discover -s skills/muxi-pipeline/tests -t . -p "test_runner.py"` | 仓库根 | 31+ 全 OK |
| 构建 | `pnpm run build:all`（仅里程碑任务跑） | `app/` | 成功 |
| 走查 | 浏览器 dev server 打开 `/desktop.html`，双主题切换截图 | — | 无破版、无控制台报错 |

### 全局验收标准（Definition of Done，十小时结束时的验收线）

1. **功能**：演示工程从导入→分析→打点→成片→导出 MP4 全流程跑通，中途可撤销打点、可取消任务。
2. **体验**：新工程"继续分析"≤2 次点击；失败提示含自救动作；参数有新手/进阶分层。
3. **UI**：产线状态带常驻工作台顶部，四节点可点；右栏按阶段切换为体检/打点质量/导出；全局只有一套 Toast。
4. **质量**：两套测试全绿；typecheck 0 error；双主题对比度抽查通过；`git log` 里每个任务一个 commit。
5. **交付**：master plan + 本计划 + PROGRESS.md 推送 GitHub；打一次 tag（如 `v0.0.29-loop1`），可选发 Release。

---

## 一、任务分解（按依赖排序，标注耗时与产出）

### Sprint L1 · 体验止血 + 流水线骨架（约 2.5h）

#### Task L1.1 全局 Toast 统一
**Files:**
- Modify: `app/prototype/src/components/ui/toast.tsx`（已有 Radix 封装，扩展为带类型的全局 store 版）
- Create: `app/prototype/src/stores/toast.store.ts`
- Modify: 各处自制 toast：`generate-bar.tsx`、`material-grid.tsx`、`param-panel.tsx`、`point-detail.tsx`、`marker-timeline.tsx`、`style-preset-cards.tsx`、`ending-library-panel.tsx`、`start.page.tsx`、`oneclick.store.ts`（toastMessage 字段消费处）
- Test: `app/prototype/src/utils/toast-store.test.ts`（新建）

- [ ] Step 1: 写失败测试——toast.store 入队/自动出队/同 id 去重
- [ ] Step 2: 跑测试确认 FAIL（模块不存在）
- [ ] Step 3: 实现 `toast.store.ts`：`push(message, tone: 'info'|'success'|'error')`、上限 3 条、3s 自动消失、`dismiss(id)`
- [ ] Step 4: `toast.tsx` 改为订阅 store 渲染堆叠 toast（底部居中，error 语气用 `border-status-error`）
- [ ] Step 5: 逐个替换自制 toast（每替换一处跑一次相关测试）；删除 `generate-bar.tsx` 的 `fixed bottom-loose...` 自制 div 等
- [ ] Step 6: 质量门全绿 + 浏览器验证（触发一次成功/失败 toast）
- [ ] Step 7: Commit `feat(v2): 全局统一 Toast——堆叠/语气/自动消失,替换 9 处自制实现`

**验收**：全站搜索 `fixed bottom` 自制 toast = 0 处；toast.store 测试 pass；双主题下 toast 可读。

#### Task L1.2 PipelineBanner 产线状态带
**Files:**
- Create: `app/prototype/src/components/oneclick/pipeline-banner.tsx`
- Create: `app/prototype/src/utils/pipeline-stage.ts`（派生 selector：从 store 状态算四节点 done/active/blocked）
- Modify: `app/prototype/src/pages/oneclick.page.tsx`（顶部插入，替代 stage 硬切的迷失感）
- Test: `app/prototype/src/utils/pipeline-stage.test.ts`

- [ ] Step 1: 写失败测试——给定 store 切片（materialDir/tags/points/selection/runPhase），selector 输出四节点状态
- [ ] Step 2: 跑测试 FAIL
- [ ] Step 3: 实现 selector：节点 = 导入/分析/打点/成片；规则：tags 非空=导入 done；analyzing=分析 active；points.length>0=打点 done；runPhase==='done'=成片 done；blocked=有失败任务
- [ ] Step 4: 实现 PipelineBanner：四节点横排，done=✓ 勾选微动效(200ms)、active=呼吸点、blocked=警示色；节点可点击→setStage 对应阶段；遵守 reduced-motion
- [ ] Step 5: oneclick.page 顶栏下挂载；测试 PASS + typecheck
- [ ] Step 6: 双主题走查 + Commit `feat(v2): 产线状态带 PipelineBanner——四节点可点/阻塞可见`

**验收**：任一时刻顶部可见全流程进度；点节点能跳阶段；测试覆盖 selector 全分支。

#### Task L1.3 项目库 Home 行式重构（E1 一键续跑）
**Files:**
- Modify: `app/prototype/src/pages/start.page.tsx`（行式列表 + 语境化按钮）
- Modify: `app/prototype/src/stores/start.store.ts`（ProjectRow 增加派生进度字段或接入 task.store）
- Test: 手动走查 + 现有测试回归

- [ ] Step 1: 工程行改行式：封面缩略 + 剧名 + 四节点迷你进度(复用 pipeline-stage selector) + 数据摘要(集数/可出条数) + 语境化按钮
- [ ] Step 2: 按钮逻辑：未分析→「分析」；分析中→「查看队列」；已分析未打点→「继续」直达 stage 2；可成片→「出片」直达 stage 3；处处 ≤2 次点击
- [ ] Step 3: 空态压缩为工具条 + 折叠的三步引导（首次才展开）
- [ ] Step 4: 质量门 + 双主题走查 + Commit `feat(v2): 项目库行式重构——迷你产线进度+语境化操作(E1)`

**验收**：从打开 app 到触发分析 ≤2 次点击；工程行一屏可判读全部状态。

#### Task L1.4 右栏职责归位 + 打点质量面板（E4）
**Files:**
- Create: `app/prototype/src/components/oneclick/marker-quality-panel.tsx`
- Modify: `app/prototype/src/pages/oneclick.page.tsx`（stage 2 右栏换装）
- Modify: `app/prototype/src/components/oneclick/param-panel.tsx`（入口迁往设置弹窗，工作台右栏不再常驻）
- Test: selector 单测（覆盖率/密度计算）

- [ ] Step 1: 写失败测试——给定 points + 集时长，算覆盖率(高亮+钩子秒数/总时长)、密度(点/10min)、低密度预警
- [ ] Step 2: 实现 marker-quality-panel：本集点数、覆盖率环、密度条、建议文案（"第 3 集钩子密度低，建议复看"）
- [ ] Step 3: stage 2 右栏挂 quality panel；ParamPanel 移入 settings-drawer 新 tab「参数中心」（弹窗已有 base/models 等 tab，加一个）
- [ ] Step 4: 质量门 + 走查 + Commit `feat(v2): 右栏=决策面板——打点质量面板(E4),参数中心入设置`

**验收**：打点完立刻看到覆盖率/密度/建议；右栏三个阶段身份固定（体检/质量/导出）。

### Sprint L2 · 钩子引擎 + 梯队输出（约 3h）

#### Task L2.1 钩子数据模型升级
**Files:**
- Modify: `app/prototype/src/desktop/bridge.ts`（AiPoint 增 `hook_type?`, `hook_score?`）
- Modify: `app/electron/lib/point-store.cjs`（字段透传）
- Modify: `skills/muxi-pipeline/llm_hooks.py`（LLM 链输出 hook_type/hook_score；无 LLM key 时规则分兜底）
- Test: `skills/muxi-pipeline/tests/` 增 hook 分类用例；point-store 测试增字段用例

- [ ] Step 1: 产线测试先行——hook 分类函数：冲突开场/身份反转/悬念提问/情感暴击/视觉奇观 → type + 0-100 分
- [ ] Step 2: 实现 llm_hooks 升级（prompt 增输出字段；解析容错；规则兜底：开场 3s 内有冲突词→hook_score≥70）
- [ ] Step 3: bridge/point-store 字段透传 + 前端类型同步
- [ ] Step 4: 两套测试绿 + Commit `feat(v2): 钩子数据模型——hook_type+hook_score,规则兜底`

**验收**：打点数据含钩子类型与分数；无 API key 时走规则兜底不报错。

#### Task L2.2 打点工位可视化升级
**Files:**
- Modify: `app/prototype/src/components/oneclick/marker-timeline.tsx`（双轨图例+热度条）
- Modify: `app/prototype/src/components/oneclick/point-detail.tsx`（类型徽章+强度分+「作为开头/结尾」标记）

- [ ] Step 1: 时间轴上方加钩子/高光双轨图例 + 密度热度条（按 10s 桶统计）
- [ ] Step 2: 点详情卡：hook_type 徽章色 + hook_score 环 + 开头/结尾快捷标记按钮
- [ ] Step 3: 质量门 + 双主题走查 + Commit `feat(v2): 打点工位——双轨热度条+钩子徽章+首尾标记`

**验收**：3 秒内能看出哪段钩子密；点详情能标"作为开头"。

#### Task L2.3 三梯队输出（冲量/稳健/测试）
**Files:**
- Create: `app/prototype/src/utils/hook-tiers.ts`（评分→梯队归档）
- Modify: `app/prototype/src/components/oneclick/compose-grid.tsx`（每行梯队徽章）
- Modify: `app/prototype/src/components/oneclick/generate-bar.tsx`（本批摘要：条数/总时长/预计转码时间）
- Test: `app/prototype/src/utils/hook-tiers.test.ts`

- [ ] Step 1: 写失败测试——score≥75→冲量、55-74→稳健、<55→测试；并列时按开头钩子分优先
- [ ] Step 2: 实现 hook-tiers + 组合行徽章（三色：brand-primary/type-hook/status-warning）
- [ ] Step 3: generate-bar 成功摘要按梯队分组显示
- [ ] Step 4: 质量门 + Commit `feat(v2): 三梯队输出——冲量/稳健/测试徽章+本批摘要`

**验收**：20 条组合一屏按梯队排好，先测哪条一目了然。

#### Task L2.4 悬念卡点结尾 v1
**Files:**
- Modify: `skills/muxi-pipeline/combo_planner.py`（结尾卡点：优先选 cliffhanger 点前 1-2s 收尾）
- Modify: `app/prototype/src/desktop/bridge.ts`（组合结果带 `endingHook?: string`）
- Test: 产线测试增卡点用例

- [ ] Step 1: 产线测试先行——给定事件链，结尾应卡在"未解决冲突"点前
- [ ] Step 2: combo_planner 实现规则版卡点（复用钩子标注；无标注时保持旧行为）
- [ ] Step 3: 前端组合行显示"卡点结尾"标记
- [ ] Step 4: 测试绿 + Commit `feat(v2): 悬念卡点结尾 v1——规则版 cliffhanger 收尾`

**验收**：产线测试覆盖卡点场景；组合行可见结尾类型。

### Sprint L3 · 数据驾驶舱 + 变体工厂（约 2.5h）

#### Task L3.1 数据驾驶舱页
**Files:**
- Create: `app/prototype/src/pages/dashboard.page.tsx`
- Create: `app/prototype/src/components/dashboard/tier-board.tsx`（素材梯队看板）
- Create: `app/prototype/src/components/dashboard/score-dist.tsx`（钩子评分分布直方图）
- Modify: 路由注册（`app/prototype/src/core/navigation` 或 desktop 路由表）+ 工作台入口按钮
- Test: 图表数据归一化单测

- [ ] Step 1: 写失败测试——评分数组→直方图 10 桶归一化；梯队统计聚合
- [ ] Step 2: 实现两块看板（纯 CSS/SVG 条形，遵守 dataviz 原则：先图后数、色觉无障碍、双主题）
- [ ] Step 3: 挂路由 + 项目库/工作台入口
- [ ] Step 4: 质量门 + Commit `feat(v2): 数据驾驶舱 v1——梯队看板+评分分布`

**验收**：打开驾驶舱 3 秒看出"这批素材冲量潜力"；双主题可读。

#### Task L3.2 变体工厂 v1
**Files:**
- Create: `app/prototype/src/utils/variant-factory.ts`（同剧情点 × 多开头/结尾组合枚举）
- Modify: `app/prototype/src/components/oneclick/compose-grid.tsx`（"生成变体"入口）
- Test: `app/prototype/src/utils/variant-factory.test.ts`

- [ ] Step 1: 写失败测试——1 剧情点 × 3 开头 × 2 结尾 → 6 变体，命名带 -V1..V6，去重
- [ ] Step 2: 实现枚举 + 上限保护（单点 ≤12 变体）
- [ ] Step 3: 组合网格加"生成变体"按钮，变体入队导出
- [ ] Step 4: 质量门 + Commit `feat(v2): 变体工厂 v1——开头×结尾组合防查重`

**验收**：一条剧情点能批量出 ≤12 个变体并进入导出队列。

#### Task L3.3 E2/E3/E5 体验收尾
**Files:**
- Modify: `generate-bar.tsx` / `task-center.tsx`（进度显示"第几集/哪一阶段"+可取消可重试）
- Modify: `pipeline-routes.cjs` / `envfix.cjs` 错误映射表（技术错误→人话+自救动作）
- Modify: `param-panel.tsx`（参数分层：新手 3 项 / 进阶 / 专家，默认即最优）
- Test: 错误映射单测

- [ ] Step 1: 错误映射表测试先行（ffmpeg 缺失→"点此一键配置"；key 无效→"去设置检查"）
- [ ] Step 2: 进度条带阶段文案（"分析中·第 3/12 集"）+ 失败重试按钮
- [ ] Step 3: 参数面板分层折叠，新手默认只露 3 项
- [ ] Step 4: 质量门 + Commit `feat(v2): 体验收尾——人话报错(E3)+阶段进度(E2)+参数分层(E5)`

**验收**：非技术用户看到错误能自己点按钮解决；进度不再只有百分比。

### Sprint L4 · 回流 MVP + 发版（约 2h）

#### Task L4.1 投放数据回流 MVP（手工报表）
**Files:**
- Create: `app/electron/lib/perf-store.cjs`（素材投放效果存取，落工程目录 perf.json）
- Create: `app/prototype/src/components/dashboard/reflux-panel.tsx`（导入 CSV→按素材名匹配→展示消耗/CTR）
- Modify: `system-routes.cjs`（IPC：perf-import / perf-list）
- Test: perf-store 单测 + CSV 解析单测

- [ ] Step 1: perf-store 测试先行（存取、按名匹配、坏行跳过）
- [ ] Step 2: IPC + CSV 导入 UI + 驾驶舱回流面板
- [ ] Step 3: 回流分数并入 hook-tiers 排序权重（有数据的素材优先）
- [ ] Step 4: 质量门 + Commit `feat(v2): 投放回流 MVP——手工报表导入+素材评分`

**验收**：导入一份平台 CSV 后，梯队看板出现真实消耗/CTR 列。

#### Task L4.2 里程碑验证 + 打包发版
- [ ] Step 1: 全量回归：typecheck + 190+ 测试 + 31+ 产线测试 + `pnpm run build:all`
- [ ] Step 2: 双主题三端走查（项目库/工作台/驾驶舱），截图留档 `docs/reports/`
- [ ] Step 3: `node scripts/package-win.mjs` 打包（版本号 bump 到 0.0.29）
- [ ] Step 4: 安装包冒烟：装上后建工程→导出一条 MP4
- [ ] Step 5: git tag `v0.0.29-loop1` + GitHub Release（网络恢复时）
- [ ] Step 6: Commit `chore(v2): loop1 里程碑——回归+打包 0.0.29`

**验收**：安装包可装可用；全流程真人走通一遍。

---

## 二、Loop Prompt（贴给每个执行会话的开场白，直接复制可用）

```text
你在 MUXI 仓库（E:\claude workspace\MUXI\muxi）执行 v2.0 十小时迭代计划。

先读三份文件，再动手：
1. docs/plans/2026-11-15-v2-loop-execution-plan.md —— 任务分解与验收标准（唯一任务来源）
2. docs/plans/v2-progress.md —— 进度事实源：找到第一个未勾选任务，从它继续
3. app/AGENTS.md —— 工程约束（Tailwind 语义类优先、prototype/business 边界、质量门）

执行规则：
- 一次只做一个任务；做完立即在 v2-progress.md 打勾并写一行验证记录，然后 commit。
- 每个任务收尾必须过质量门：pnpm run typecheck（app/）；
  npx tsx --test tools/*.test.ts tools/*.test.mjs src/utils/*.test.ts（app/prototype/）；
  python -m unittest discover -s skills/muxi-pipeline/tests -t . -p "test_runner.py"（仓库根）。
  任何一项红了你都不得进入下一个任务，先修到绿。
- 严格 TDD：能写测试的先写测试看它失败，再实现。UI 改动必须双主题（classic-amber / deep-ocean）都走查。
- 不确定的设计决策，选计划里写的默认；计划没写的，选保守方案并在 progress 里记录取舍。
- 不改 store 状态语义、不引入新依赖、不 push 到 GitHub 除非任务明确要求。
- 卡住超过 15 分钟：回滚本任务改动（git checkout -- . && git clean -fd），在 progress 里记录"跳过+原因"，继续下一个任务。不许死磕。

当前时间预算：10 小时。按 Sprint L1→L4 顺序执行；若时间过半还没进 L3，把 L3.2 变体工厂和 L4.1 回流降级为"只写测试与骨架"，优先保 L1/L2 全部落地 + L4.2 打包发版。

开始：读 v2-progress.md，报告你将执行的第一个任务，然后直接开工。
```

### Loop Prompt 使用说明
- **新会话冷启动**：贴上面的 prompt 即可，不需要携带历史。
- **每 2 小时检查点**：人工看一眼 `v2-progress.md` + `git log --oneline`，确认任务流没偏。
- **并行度**：L1.1/L1.2 可并行（不同文件）；L2 系列依赖 L2.1 数据模型先行；其余按序。
- **升级路径**：若 10 小时后仍有意犹未尽的项，进入 master plan 的 Sprint 3/4（平台出包、结构库、成本仪表盘）。

---

## 三、补充进总计划的内容（本轮评审新增）

1. **进度事实源制度**：新增 `docs/plans/v2-progress.md`，所有任务状态以它为准（下节给模板）。
2. **回滚纪律**：单任务卡死 15 分钟即回滚跳过，避免 Loop 空转——这是长时无人值守最重要的保险。
3. **降级路径**：时间不够时明确砍什么（L3.2/L4.1 降级为骨架），保什么（L1/L2 + 发版）。
4. **验收量化**：每个任务都有可机器验证的验收（测试名/命令/搜索条件），不靠"看起来好了"。
5. **发版锚点**：loop1 结束打 tag v0.0.29，形成"计划→执行→验收→发布"完整闭环。

## 四、v2-progress.md 模板（执行时创建）

```markdown
# v2.0 Loop 进度（唯一事实源）
> 约定：完成一个任务 → 把 [ ] 改 [x]，并在「记录」表加一行（时间/任务/验证方式/commit）。

## 状态板
- [ ] L1.1 全局 Toast 统一
- [ ] L1.2 PipelineBanner 产线状态带
- [ ] L1.3 项目库行式重构（E1）
- [ ] L1.4 右栏职责归位 + 打点质量面板（E4）
- [ ] L2.1 钩子数据模型 hook_type/hook_score
- [ ] L2.2 打点工位可视化升级
- [ ] L2.3 三梯队输出
- [ ] L2.4 悬念卡点结尾 v1
- [ ] L3.1 数据驾驶舱 v1
- [ ] L3.2 变体工厂 v1
- [ ] L3.3 体验收尾 E2/E3/E5
- [ ] L4.1 投放回流 MVP
- [ ] L4.2 里程碑验证 + 打包发版 v0.0.29

## 记录
| 时间 | 任务 | 验证 | commit |
|---|---|---|---|
<!-- 每完成一个任务加一行，例如：
| 11-15 14:00 | L1.1 | toast-store.test 9 pass + typecheck 0 err + 双主题走查 | abc1234 |
-->

## 跳过/降级记录
<!-- 例：L3.2 因时间过半降级为测试+骨架，理由… -->
```
