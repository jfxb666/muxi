# OneClick Studio 新 UI 实施计划(U1–U5 全量)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> 日期:2026-11-13　状态:**待用户确认(HARD-GATE:未批准不写任何产品代码)**
> **Spec(实现者必读,计划与规格一起交付):**
> - `muxi/docs/plans/2026-11-12-ui-upgrade-plan.md` — IA(§2)/IPC 映射(§4)/交互规格(§5)/验收(§8)/三段步骤(§10)/创新项(§11)/v6 产品口径(§12)
> - `muxi/docs/plans/2026-11-12-oneclick-backend-spec.md` §4 — F1–F4 冻结数据契约(已实现并验收,UI 只消费)
> - `ui-prototype/v6-原型逻辑审查-修改清单.md` — P0×2/P1×8/P2×7 共 17 项,吸收进实现验收(Task 8)
> - `muxi/app/AGENTS.md` — 执行契约(Tailwind 语义类优先/小批量/质量门)

**Goal:** 在现役 `muxi/app` 上新建 OneClick Studio 单页工作台并设为默认首页;六页退 legacy(折叠入口保留,不删文件);按 v6 口径交付 U1–U5 全量;数据层只消费不改动,仅模板缩略图与多模板组合两个已声明的后端扩点。

**Architecture:** 新增 `oneclick.page.tsx` + `stores/oneclick.store.ts` + `components/oneclick/*` 消费已冻结的 F1–F4 IPC;渲染桥 `preload.cjs`/`bridge.ts` 补 4 个方法;单页壳内三段阶段(导入与规则→识别与打点→成片预览与导出),0 跨页跳转;视觉沿用 theme.json token 不新增色板。

**Tech Stack:** Electron 33.4.11 / React 18.3.1 / zustand 4.5.7 / Tailwind 3.4.19(theme.json 派生类)/ framer-motion 12.29 / rspack 1.7.2;测试=node:test(electron/lib)+ tsx --test(prototype src/utils)+ unittest(skills/muxi-pipeline)。

## Global Constraints

1. 基底唯一 `muxi/app`;六页文件保留退 legacy;不动 F1–F4 契约、不动产线主链与剪映草稿出口(scale=1.0 铁律)。
2. 打点唯一走点级 IPC `aiPointsUpsert/aiPointsDelete`;新 UI 任何代码禁止调用 `setAiPoints`(整份覆盖会冲掉手动点)。
3. 预估 `desktop.comboEstimate({overrides})` 150ms 防抖、不落盘;白名单键=`timelineCount, customQuantity, quantityMode, minTotal, maxTotal, headRangeEpisodes, headSharePct, openPerHead, endMatch, avoidSimilar, firstEpisodeExtra`;`preferMode` 变更必须先 `setProjectConfig` 保存再重算(不参与 override)。
4. `quantityMode='max'` 时数量输入禁用(max 语义优先,timelineCount 被忽略)。
5. 网格时长只取 `durationSec`,无 probe 显示「—」,不造值。
6. 片尾≠模板:片尾接主轨正片之后(计入 120–300s、按段均分、相邻不重复、随画幅横4/竖6);模板=+1 条 Overlay 轨仅叠正片(叠加止点=片尾起点);head/tail 模板整段贴主轨最前/最末(片尾之后),收高级参数。
7. 视觉只消费 `theme.json`/`global.css` token(暖炭灰+琥珀橙 `brand-primary: hsl(38 92% 50%)`),不新增色板、不写死色值;新组件 Tailwind 语义类优先;响应式三视口 1280/980/390 无溢出,下限 1024×720。
8. 文案:全页无「魔豆/限免/剩余次数」;MP4 直出=禁用项+答疑文案(本地 ffmpeg 渲染即可实现,不需云服务器,本轮不启用);识别模态额度文案改「缓存复用 N 批 + 本次模型调用 K 次(自有 Key)/0 次(本地规则)」。
9. 不阻断:AI/预估失败不阻止生成;未配 Key 显示「未使用 LLM,已用本地规则」且按钮不禁用。
10. 测试基线不得回退(2026-11-13 已验证的环境事实):Node=`cd muxi/app && pnpm --config.verify-deps-before-run=false run test:lib`(EXIT=0,≥307;pnpm 12.11.2 的运行前校验误报 node_modules 不同步,按次禁用,本项目零新增 npm 依赖,不做 overrides 迁移);Python=`cd muxi && "tools/pyenv/.venv/Scripts/python.exe" -m unittest discover -s skills/muxi-pipeline/tests`(EXIT=0,≥218;**cwd 必须是 muxi 根**);typecheck/build 同样带 `--config.verify-deps-before-run=false`;`tsc --noEmit` 0 错;rspack build exit 0。
11. 提交纪律:git 仓库根=`muxi/`(已核实,含 app/docs/skills);开工第一步盘点既有 25 个未提交变更(2026-11-13 时点,先逐个归类:属于上一轮收尾的提交/无关的搁置),再开始本计划;每任务一提交,`git add` 仅限 `muxi/app/**`、`muxi/docs/**`、`muxi/skills/**`;不新建 git worktree;不提交 `rea/`、`release/`、`release_build/`(仓库外)。
12. 素材与 Key 不出本机;Key 不进 spec.json/日志/快照。

## Review Focus

1. **点级与整份覆盖并存**:时间轴任何改动只产生 upsert/delete;期望 provider_id/prompt_hash 与其它点不丢 → Task 4 `oneclick-points.test.ts` 断言调用序列不含 setAiPoints + Task 13 手测第 3 项。
2. **max 模式与数量并给**:切「最大数量」后数量输入禁用、预估不变 → Task 5 `oneclick-estimate.test.ts::maxModeDisablesCount`。
3. **预估假生效**:偏好未保存不触发重算或如实标注;150ms 防抖不叠加定时器 → Task 5 防抖序列测试 + v6 清单 P1-3。
4. **切工程残留**(v6 P0-1):选新剧/换演示集后阶段 2/3 的点、预览、导出态全部清空 → Task 3 store reducer 测试。
5. **三视口可达**(v6 P1-7):1280/980/390 无溢出、右栏加长可滚动、模态可达 → Task 8 手测清单 + Task 13 复核。

## File Structure

```
muxi/app/prototype/src/
  pages/oneclick.page.tsx                    # 新:页面容器/三段 stage/状态编排
  stores/oneclick.store.ts                   # 新:单页态(stage/project/points/paramsOverrides/estimate/run)
  components/oneclick/
    oneclick-topbar.tsx                      # 品牌条+剧名+预估摘要+legacy 折叠入口(sticky 毛玻璃)
    material-grid.tsx                        # 左栏:选剧/空态双卡/分集打标网格/覆盖图
    marker-timeline.tsx                      # 中栏:播放器+连续时间轴黄◆紫◆+打点工具栏
    point-detail.tsx                         # 点详情/换旁白/改写/断点理由/钩子类型
    draft-preview.tsx                        # 结构预览:Overlay 止点=片尾起点
    compose-grid.tsx                         # 阶段3:勾选/双视图/badges/排序/搜索/保存视图/模拟播放
    param-panel.tsx                          # 右栏:规则分组投影(消费 PARAM_SCHEMA)+视觉增强卡
    estimate-bar.tsx                         # 实时预估条(S1+S2 分解)
    ai-config-modal.tsx                      # AI 识别配置模态(无魔豆口径)
    export-panel.tsx                         # 阶段3右栏常驻导出区
    generate-bar.tsx                         # 一键生成/五阶段进度/结果态
    style-preset-cards.tsx                   # T7 风格预设卡
    ending-library-panel.tsx                 # 片尾库管理(承接 library.page 语义)
  utils/
    oneclick-material.ts/.test.ts            # 网格行投影/演示数据集常量
    oneclick-points.ts/.test.ts              # 点乐观更新 reducer/旁白轮换/拖动换算
    oneclick-estimate.ts/.test.ts            # 150ms 防抖/白名单过滤/S1+S2 投影/max 禁用
    oneclick-compose.ts/.test.ts             # 勾选→spec 投影/命名 token+去重预览
    ending-split.ts/.test.ts                 # 片尾均分(余数从第1条起)/相邻不重复/越界标黄
    style-presets.ts/.test.ts                # T7 预设包→两键映射
    shortcuts.ts/.test.ts                    # 全局快捷键/输入框互斥
  desktop/bridge.ts                          # 修改:+4 方法与返回类型
muxi/app/electron/
  preload.cjs                                # 修改:+materialTags/aiPointsUpsert/aiPointsDelete;comboEstimate(+overrides)
  lib/template-thumb.cjs(+.test.mjs)         # 新:模板缩略图抽帧纯函数
  lib/ipc/<模板路由文件>(grep 'desktop:template-list' 定位)  # 修改:导入时出缩略图/list 返回 thumbPath
  lib/contract.cjs                           # 修改:+head_templates/tail_templates 字段校验
  lib/ipc/pipeline-routes.cjs                # 修改:spec 白名单 +2 字段
muxi/skills/muxi-pipeline/
  auto_planner.py(resolve_templates)         # 修改:接受多模板数组按行轮换
  tests/test_templates.py                    # 修改:RED 用例(轮换/剔除/回退)
muxi/skills/jianying-editor/scripts/core/multitimeline_core.py  # build_clips 下游零改动或按需
prototype/src/data/app.json                 # 修改:entryPage→"oneclick"
prototype/src/desktop/index.tsx             # 修改:PAGE_IDS +oneclick/默认页
```

---

### Task 1 · 渲染桥补齐(全部 UI 任务的前置)

**Files:** Modify `muxi/app/electron/preload.cjs:71-78`(AI/预估方法区);Modify `muxi/app/prototype/src/desktop/bridge.ts`(类型区追加,:340 后先补读 desktop 对象本体)。

**Interfaces(Produces,后续任务按此消费):**
- `desktop.materialTags(): Promise<MaterialTagsResult>`,`MaterialTagsResult = { ok: boolean; episodes: Array<{ episode: number; durationSec: number | null; highlightCount: number; hookCount: number; pointCount: number; points: Array<{ point_id: string; type: 'highlight' | 'hook'; start_ms: number; end_ms: number; score: number }> }>; totalPoints: number; generatedAt: string; reason?: string }`(对齐 backend-spec §4 F3)
- `desktop.aiPointsUpsert(point: Record<string, unknown>): Promise<{ ok: boolean; pointId: string; points: AiPoint[] }>`
- `desktop.aiPointsDelete(pointId: string): Promise<{ ok: boolean; removed: boolean; points: AiPoint[] }>`
- `desktop.comboEstimate(overrides?: Record<string, unknown>): Promise<ComboEstimateResult>`(旧无参调用继续合法)

- [ ] Step 1: preload.cjs 加 3 个方法 + comboEstimate 透传 `{ overrides }`;bridge.ts 加 `AiPoint`/`MaterialTagsResult`/`ComboEstimateResult` 类型与 desktop 对象方法签名
- [ ] Step 2: `node --check electron/preload.cjs` 通过
- [ ] Step 3: `cd muxi/app && pnpm run typecheck` 0 错
- [ ] Step 4: `cd muxi/app && pnpm run test:lib` 全绿(频道基准 43 不变,渲染桥只是暴露)
- [ ] Step 5: `pnpm run electron:dev` DevTools 手测 `window.desktop.materialTags()` 返回 `{ok:false,reason}` 或真数据;commit `feat(ui): expose point-level/material-tags/estimate IPC to renderer`

### Task 2 · U1 页面壳 + 默认首页切换 + legacy 折叠

**Files:** Create `pages/oneclick.page.tsx`、`stores/oneclick.store.ts`、`components/oneclick/oneclick-topbar.tsx`;Modify `src/data/app.json`(entryPage→"oneclick")、`src/desktop/index.tsx`(PAGE_IDS 加 'oneclick'、PAGE_COMPONENT、PAGE_LABEL:'工作台'、useState 初始 'oneclick')。

**Interfaces:** Produces `useOneclickStore`(zustand):`{ stage: 1|2|3; projectName: string; materialDir: string; setStage(s): void; loadProject(dir, name): void; resetProjectState(): void }` — reset 清 points/estimate/compose/export 全部态(v6 P0-1 的钉子,Task 3 测试)。oneclick.page 自带品牌条;`desktop/index.tsx` 的 DesktopTopbar 保持只挂 start。

- [ ] Step 1: 壳实现(三段布局骨架+空态+品牌条+legacy 折叠入口)
- [ ] Step 2: `cd muxi/app && pnpm run typecheck && pnpm run build:prototype` exit 0
- [ ] Step 3: `pnpm run electron:dev` 手测:默认落工作台;legacy 折叠展开可见六页且可进入;六页内跳转不破;grep 全 src 无被破坏的 navigateTo('start') 硬链
- [ ] Step 4: commit `feat(oneclick): page shell as default entry, six pages to legacy`

### Task 3 · U2 左栏:选剧/导入三通道/分集网格/分析(F3+F2)

**Files:** Create `components/oneclick/material-grid.tsx`、`utils/oneclick-material.ts`、`utils/oneclick-material.test.ts`;Modify `stores/oneclick.store.ts`、`pages/oneclick.page.tsx`。

**Interfaces:** Consumes Task 1 materialTags、Task 2 store。Produces `gridRowsFromTags(tags: MaterialTagsResult): GridRow[]`(durationSec null→「—」)、`DEMO_DATASETS`(三套演示集常量:当你抬头时 6/12 已分析、蓝芯机甲 12/12、热干面 0/12;渲染态演示,真实路径指向示例项目素材)。空态双卡=选文件夹(pickDirectory)/体验演示素材;导入三通道=拖拽 dropzone(getPathForFile,drop 处理器内同步调)/选择文件夹/粘贴路径;分析按钮=aiAnalyze()→「复用 N 批,新分析 M 批」/「本次 0 次模型调用」/未配 Key「未使用 LLM,已用本地规则」。

- [ ] Step 1: RED — `npx tsx --test src/utils/oneclick-material.test.ts`(gridRows null 时长/演示集切换/reset 清态)必须失败
- [ ] Step 2: GREEN 实现纯函数与组件接线
- [ ] Step 3: 测试转绿;`pnpm run build:prototype` exit 0
- [ ] Step 4: 手测:选真实目录→网格与 material-tags 一致;切剧旧态清空(P0-1)
- [ ] Step 5: commit `feat(oneclick): material grid + analyze with incremental hints`

### Task 4 · U2 中栏:播放器+时间轴打点+点详情(F1)

**Files:** Create `components/oneclick/marker-timeline.tsx`、`point-detail.tsx`、`utils/oneclick-points.ts`、`utils/oneclick-points.test.ts`;Modify `stores/oneclick.store.ts`。

**Interfaces:** Consumes Task 1 aiPointsUpsert/aiPointsDelete、getAiPoints()、mediaUrl(播放器复用 `components/video-preview.tsx`)。Produces `applyPointUpsert(points, point): AiPoint[]`/`applyPointRemove(points, id): AiPoint[]`(乐观更新纯 reducer,失败由调用层回退快照)、`cycleNarration(point, dir): { index: number; text: string }`(循环 narration_candidates,写 assigned_narration)、`msFromRatio(ratio: number, durationMs: number): number`。

**交互(§5.1/5.2 写死):** 工具栏切高光/钩子;点空白=当前秒加默认类型点;拖已有点=改 start_ms/end_ms;右键=删;每高光点「换一句 N/M」;textarea 直改 assigned_narration;点详情显示 description/end_point_reason/hook_type;全部点级 IPC 乐观更新,失败回滚+toast;禁调 setAiPoints。

- [ ] Step 1: RED(applyPointUpsert 覆盖同 point_id 不重复/applyPointRemove 按 id/cycleNarration 循环 3 候选/调用序列断言不含 setAiPoints)
- [ ] Step 2: GREEN;测试转绿;build exit 0
- [ ] Step 3: 手测:加/拖/删点即时上屏;provider_id/prompt_hash 不变(对照 work/ai_highlight.json);换旁白写入 assigned_narration
- [ ] Step 4: commit `feat(oneclick): timeline marking with point-level IPC`

### Task 5 · U3 右栏:参数投影+预估条(F4)+AI 识别配置模态

**Files:** Create `components/oneclick/param-panel.tsx`、`estimate-bar.tsx`、`ai-config-modal.tsx`、`utils/oneclick-estimate.ts`、`utils/oneclick-estimate.test.ts`;Modify `stores/oneclick.store.ts`。

**Interfaces:** Consumes Task 1 comboEstimate(overrides)、getProjectConfig/setProjectConfig。Produces `debouncedEstimate(fn, 150)`(带 cancel,重复触发不叠加定时器)、`filterOverrides(patch): Record<string, unknown>`(白名单 11 键,preferMode 剔除)、`maxModeDisablesCount(quantityMode): boolean`、`estimateSummary(result): { total: number; s1: number; s2: number; lines: string[] }`(S1=高光-钩子+高光-原片结尾,S2=第一集额外,合计=预估 N;N=0 给可操作提示不显假数字)。

**右栏分组(§12,键全为 PARAM_SCHEMA 现有键):** 片头设置(headRangeEpisodes/headSharePct/openPerHead)/片尾设置(片尾·接尾开关+endMatch+结尾来源回退说明)/数量与偏好(quantityMode/customQuantity/preferMode/avoidSimilar;preferMode 控件旁标「保存后生效」,变更→先 setProjectConfig 再重算)/特殊规则(firstEpisodeExtra+优先级说明);高级收敛 3 项(headTemplate/tailTemplate/quantityMode 回显)。控件由 PARAM_SCHEMA 投影(label/options/min/max/unit/hint 直接消费),不复制常量。AI 识别模态(§10 阶段2):识别方式(全片精看 LLM/台词快扫本地)/范围数量/识别范围=未识别集/语言/清理记忆/旁白开关与位置/预计消耗(无魔豆口径)/逐批进度。

- [ ] Step 1: RED(防抖序列 cancel/白名单过滤 preferMode 剔除/max 禁用/S1+S2 合计=N)
- [ ] Step 2: GREEN;测试转绿;build exit 0
- [ ] Step 3: 手测:拖滑块 150ms 内预估变;对照 work/project.json mtime 确认预估不落盘;N=0 提示
- [ ] Step 4: commit `feat(oneclick): param panel with live combo estimate`

### Task 6 · U4 阶段3:成片预览+常驻导出区+生成条

**Files:** Create `components/oneclick/draft-preview.tsx`、`compose-grid.tsx`、`export-panel.tsx`、`generate-bar.tsx`、`utils/oneclick-compose.ts`、`utils/oneclick-compose.test.ts`;Modify `stores/oneclick.store.ts`。

**Interfaces:** Consumes Task 1 pipelineRun/pipelineCancel/onProgress/openPath、pipelineArtifacts()。Produces `composeSelectionToSpec(state): DesktopPipelineSpec`(jobId=crypto.randomUUID、draftName=命名 token 结果、勾选集→timelineCount/customQuantity)、`applyNamingToken(template, titles, seen): string[]`(去重后缀+三条实时预览)、`stageFromProgress(ev: TaskProgressEvent): 'probe'|'ocr'|'ai'|'plan'|'draft'|null`。

**导出区(§12 常驻右栏):** 导出方式 seg[剪映草稿(默认)/MP4 直出·未启用(禁用+答疑)]/保存至草稿库路径+打开目录/作品名称+命名 token+去重+三条预览/合成数量/结构摘要(主轨[片头模板?+正片+片尾?+片尾模板?]、Overlay 止点=片尾起点)/警告清单(真实来源=pipeline result.warnings 与 preflight,不造假常量)/[合成并导出草稿]→五阶段进度→结果态(草稿路径+打开目录+失败 stage 白话)。勾选网格:高光开头/钩子结尾/原片结尾 badges+剧集 tag+时长;全选/半选;草稿结构预览与控件联动(§5.7)。

- [ ] Step 1: RED(spec 组装/命名去重)
- [ ] Step 2: GREEN;测试转绿;build exit 0
- [ ] Step 3: 手测:示例项目全链(勾选→合成→进度→结果路径可打开);取消与失败态可用(v6 P1-5)
- [ ] Step 4: commit `feat(oneclick): stage-3 preview, export panel and generate bar`

### Task 7 · 设置抽屉完整性(§5.8 防事实废弃)

**Files:** Create `components/oneclick/ending-library-panel.tsx`、`utils/ending-split.ts`、`utils/ending-split.test.ts`;Modify `components/settings-drawer.tsx`(工作台内挂载:Key/素材目录/模板管理/片尾库管理四项全可达)。

**Interfaces:** Consumes getLlmKeyMasked/setLlmKey/llmTest/checkDirectory/templateList/templateImport/templateDelete/listEpisodes/probeDirectory。Produces `splitEndings(probes: Array<{ path: string; durationSec: number }>, segmentCount: number): Array<{ path: string; durationSec: number; warn: boolean }>`(按段数均分、余数从第 1 条起依次多分、同片尾不相邻分配、<1s/>15s 标黄不阻断)。

- [ ] Step 1: RED(均分余数/相邻约束/越界标黄)
- [ ] Step 2: GREEN;测试转绿;build exit 0
- [ ] Step 3: 手测:抽屉四项逐项可达且语义与六页版对齐(片尾库导入→探测→均分→分配)
- [ ] Step 4: commit `feat(oneclick): settings drawer parity for key/dir/template/ending-library`

### Task 8 · v5 创新项 + v6 清单 17 项收敛

**Files:** Create `utils/shortcuts.ts`(+test)、`utils/smart-pick.ts`(+test);Modify `compose-grid.tsx`(拖拽排序/移除所选+撤销/模拟播放×20 自动清理/搜索/结尾类型筛选/四排序/保存视图 localStorage)、`material-grid.tsx`(分集覆盖图:8 色相环+实心=高光/斜纹=钩子双编码+直接标签)、`oneclick-topbar.tsx`(sticky+毛玻璃)、`pages/oneclick.page.tsx`(快捷键注册/? 帮助模态/预览色相偏移 ±25°)。

**快捷键:** 1/2/3 切段、空格播放、H/K 播放头加点、Del 删点、Ctrl+Z 撤销、Esc 关闭、? 帮助;输入框聚焦时不生效(测试钉互斥);模态打开时仅 Esc 生效。

**v6 清单落点:** P0-1 切工程清态(Task 3 已钉,验收)P0-2 识别模态集数/批数/调用次数单位统一 P1-1 生成中锁定=分析中/运行中/合成中禁用交互面清单 P1-2 结尾优先级单一文案(0.7 基准只出现一处)P1-3 演示参数加「演示数据,不参与预估」标注 P1-4 命名预览=落地结果路径(Task 6)P1-5 导出取消+失败态(Task 6)P1-6 警告清单真实来源(Task 6)P1-7 三视口 P1-8 未启用项标「未启用」(MP4 等)P2×7(Esc 吞键/token 边界截断/集条混用统一/额度文案清零/v5 残留 key 清理/exCount 与预估改主从/其余逐项)。

- [ ] Step 1: 单测红绿(shortcuts 互斥/smart-pick)
- [ ] Step 2: build exit 0
- [ ] Step 3: 手测:三视口 1280/980/390 无溢出无运行时错误;快捷键×模态互斥;模拟播放切场景自动停止;重复操作不累积定时器/监听
- [ ] Step 4: commit `feat(oneclick): v5 innovations + v6 checklist absorption`

### Task 9 · U5a 模板缩略图(electron 扩点一)

**Files:** Create `muxi/app/electron/lib/template-thumb.cjs`+`template-thumb.test.mjs`;Modify 模板 IPC 路由文件(**先 `grep -rn "desktop:template-list" muxi/app/electron/lib` 定位**);Modify `components/settings/template-card.tsx`(或 oneclick 模板卡)消费 thumbPath。

**Interfaces:** Produces `buildThumbCmd(srcPath: string, outPath: string): string[]`(ffmpeg -ss 1 -i src -frames:v 1 -vf scale=160:-2 out.png;1s 失败回退 0s)、`thumbPathFor(templatePath: string): string`(同目录 thumb/<name>.png)。templateList 返回体加 `thumbPath?: string`(导入时顺带生成,失败不阻断=E-1304,UI 无图回退文件名图标)。

- [ ] Step 1: RED:node --test(命令行构造/路径推导/失败返回 null)必须失败
- [ ] Step 2: GREEN 纯函数+路由接线;`pnpm run test:lib` 全绿 ≥307
- [ ] Step 3: 手测:导入一个模板→缩略图出现;人为坏文件→不阻断
- [ ] Step 4: commit `feat(templates): import-time thumbnail generation`

### Task 10 · U5b T7 风格预设

**Files:** Create `utils/style-presets.ts`(+test)、`components/oneclick/style-preset-cards.tsx`;Modify `param-panel.tsx`(预设卡区)。

**Interfaces:** Produces `STYLE_PRESETS: Array<{ id: string; name: string; customHighlightAspects: string; customHookAspects: string }>`(首发包:打脸逆袭/身份揭露/甜宠误会/复仇爽感,文案写进常量);`applyPreset(p): { customHighlightAspects: string; customHookAspects: string }`。点卡=写两键→setProjectConfig 保存→重算预估(与 preferMode 同一保存语义);不新增 PARAM_SCHEMA 键(§12)。

- [ ] Step 1: RED(映射/预设覆盖手填两键/一键清除回退)
- [ ] Step 2: GREEN;build exit 0
- [ ] Step 3: 手测:选预设→设置页 expert 面板两键同步变化
- [ ] Step 4: commit `feat(oneclick): T7 style preset cards`

### Task 11 · U5c 定帧结尾贴

**口径(已核代码):** PARAM_SCHEMA 已有 endFreeze(结尾定格,默认 false,risk「开启会偏离草稿结构铁律」)与 frontSticker(前贴 none/custom/ai)。本任务=右栏「视觉增强」卡暴露 videoSpeed/endFreeze/frontSticker 三键+如实 risk 文案;开启 endFreeze 时导出区结构摘要加「结尾定格」标注。

**开放检查点(实施前确认):** 「定帧结尾贴」唯一出处是 U5 行;若用户本意是「结尾贴自定义贴纸图片」(而非定格参数上屏),stop 并以 ask_user_question 复核,不自行扩产线。

- [ ] Step 1: 改 param-panel(三键控件+risk 文案)
- [ ] Step 2: build exit 0;手测:开关→project.json 键变化→spec 透传;commit `feat(oneclick): visual enhancement card (endFreeze/frontSticker)`

### Task 12 · U5d 多模板组合(唯一 Python 扩点)

**语义(定死):** 每位置(head/tail)可多选模板按出片序轮换:`spec.head_templates = [p1, p2, …]`(JSON 数组);轮换=按 plan.tsv 行号 no % len 取用;单文件缺失剔除+warning;全缺回退 "";单值字段 head_template/tail_template 保持兼容(优先读数组)。UI=模板管理多选+顺序即配比(「高光-钩子 3/原片-钩子 2」以同一模板重复出现表达);预估 N 不受模板影响(模板不参与组合数)。

**Files:** Modify `muxi/skills/muxi-pipeline/auto_planner.py`(resolve_templates :731/:927)、`muxi/skills/jianying-editor/scripts/core/multitimeline_core.py`(:128-129/:175/:210,若 resolve_templates 回写单值字段则零改动)、`muxi/skills/muxi-pipeline/tests/test_templates.py`、`muxi/app/electron/lib/contract.cjs:100`、`muxi/app/electron/lib/ipc/pipeline-routes.cjs:23`(白名单+head_templates/tail_templates)、模板管理 UI(多选)。

- [ ] Step 1: RED:test_templates.py 新 3 用例(数组轮换 no%len/缺文件剔除+warning/全缺回退"")
- [ ] Step 2: `cd muxi/app && python -m unittest skills.muxi-pipeline.tests 内 test_templates` 必须失败
- [ ] Step 3: GREEN:resolve_templates 接受数组→轮换结果回写单值字段(下游 build_clips 零改动);unittest 全套 ≥218
- [ ] Step 4: contract.cjs 校验循环+白名单+2 字段;`pnpm run test:lib` ≥307
- [ ] Step 5: UI 多选→build exit 0;手测:两模板→10 条时间线交替出现
- [ ] Step 6: commit `feat(templates): multi-template rotation for head/tail`

### Task 13 · 全量回归+验收+两段式评审

- [ ] Step 1: 四线全绿:test:lib(≥307)/unittest discover(≥218)/typecheck 0 错/build exit 0
- [ ] Step 2: 手测验收(ui-upgrade-plan §8+§10/11/12 验收+v6 17 项):≤5 次应用内动作冷启动到出片、0 跨页跳转、legacy 折叠可达、网格/点级/预估/生成/导出/抽屉全项
- [ ] Step 3: 真素材回归:示例项目+一部真实短剧跑通,违规 0,对齐 T8 基线
- [ ] Step 4: 两段式评审(子代理):①规格符合度 ②代码质量;Critical 修复后重跑
- [ ] Step 5: 交付摘要:验收证据+遗留清单

---

## 自审记录(self-review)

- **Spec 覆盖**:§2 IA=Task 2-7;§4 IPC=Task 1-6;§5 交互=Task 3-7;§8 验收=Task 13;§10 三段=Task 2/4-6 布局;§11 创新=Task 8;§12 口径=Task 5/6/10;U5 四项=Task 9-12;v6 17 项=Task 8。无缺口。
- **步骤单一性**:UI 无页面级测试框架,验证=typecheck/build/手测;纯逻辑全部下沉 utils 带 tsx --test RED/GREEN;无 TBD 行。
- **类型一致**:MaterialTagsResult/AiPoint/ComboEstimateResult 于 Task 1 定义,Task 3-6 消费同名;useOneclickStore 字段 Task 2 定义,Task 3-8 同名扩展。
- **Review Focus** 五行均有钉住测试/验收(Task 3/4/5/8/13)。
- **比例**:计划为说明性文字+签名,无函数体转写;长度与 spec 相称。