# v2.0 Loop 进度（唯一事实源）
> 约定：完成一个任务 → [ ] 改 [x]，并在「记录」表加一行（时间/任务/验证/commit）。

## 状态板
### W1 体验止血 + 流水线骨架
- [x] W1.1 全局 Toast 统一
- [x] W1.2 PipelineBanner 产线状态带
- [x] W1.3 项目库行式重构（E1）
- [x] W1.4 右栏决策面板 + 打点质量面板（E4）
- [x] W1.5 EmptyState 空态统一
- [x] W1.6 产线语义 token + 卡片体系统一
### W2 钩子引擎 + 梯队输出
- [x] W2.1 钩子数据模型 hook_type/hook_score
- [x] W2.2 LLM 钩子链 v1（规则兜底）
- [x] W2.3 打点工位可视化升级
- [x] W2.4 三梯队输出
- [x] W2.5 悬念卡点结尾 v1
- [x] W2.6 黄金 3 秒重剪 v1
### W3 驾驶舱 + 变体工厂
- [x] W3.1 数据驾驶舱 v1
- [x] W3.2 变体工厂 v1
- [x] W3.3 体验收尾 E2/E3/E5
- [x] W3.4 成片工位升级
- [x] W3.5 任务中心增强
### W4 平台出包 + 数据回流
- [x] W4.1 平台适配出包
- [x] W4.2 封面帧选择器
- [x] W4.3 投放回流 MVP
- [x] W4.4 回流评分接入排序
- [x] W4.5 LLM 成本仪表盘
### W5 结构库 + 智能升级
- [x] W5.1 爆款结构库 v1
- [x] W5.2 评分模型数据化
- [ ] W5.3 多剧批量工厂
- [ ] W5.4 A/B 实验对比
### W6 工程质量 + 体验加固
- [ ] W6.1 Playwright E2E
- [ ] W6.2 性能加固（虚拟化）
- [ ] W6.3 错误边界与自愈
- [ ] W6.4 无障碍与对比度复检
- [ ] W6.5 自动更新提示 + 版本公告
### W7 终验 + 发版
- [ ] W7.1 全量回归 + 设计审计
- [ ] W7.2 打包 + 冒烟
- [ ] W7.3 Release + 文档

## 记录
| 时间 | 任务 | 验证 | commit |
|---|---|---|---|
| 2026-11-15 | W1.1 全局 Toast 统一 | store 6 测试（3s 自动出队/上限 3/去重/tone 默认）+ 全套 196 pass；typecheck 0 err；产线 31 OK；浏览器走查双主题（classic-amber 对比度 10.78:1、error 红边/success 绿边/底部居中 max3 堆叠；deep-ocean 自适应深蓝底正常）；9 处自制 toast 全部并入统一通道 | 133d3f8 |
| 2026-11-15 | W1.2 PipelineBanner 产线状态带 | selector 7 测试（空工程全 blocked/analyzing active/points done/runPhase done/失败标记/targetStage 焦点）+ 全套 203 pass；typecheck 0 err；产线 31 OK；实机走查双主题（active 6.91:1 / blocked 7.03:1）、空工程 blocked 分支、done/active 可点 disabled 正确；u-breath 呼吸点 reduced-motion 降级常亮 | b8f1baf |
| 2026-11-15 | W1.3 项目库行式重构 | 行状态 selector 5 测试（四态按钮/stage 越界）+ 全套 208 pass；typecheck 0 err；产线 31 OK；浏览器走查双主题（classic-amber/deep-ocean 空态+工具条+折叠引导首启展开）；修正分析任务 label=剧名 使「分析中/查看队列」可达；listEpisodes 探测补 adopt:false 防串目录 | 86cbd2a |
| 2026-11-15 | W1.4 右栏决策面板+打点质量 | 质量 selector 5 测试（去重覆盖/密度/预警/空数据）+ 全套 213 pass；typecheck 0 err；产线 31 OK；stage2 右栏挂 MarkerQualityPanel（覆盖率环/密度条/低密度建议）；设置抽屉新增「参数中心」tab 承载 ParamPanel；浏览器双主题走查空态如实（待探测不显示假 0%） | cc5cd31 |
| 2026-11-15 | W1.5 EmptyState 空态统一 | EmptyState 增强（compact/secondaryAction/collapsible）+ 4 处接入：项目库/任务中心/片尾库/组合网格（组合网格补「去打点」主操作）；全套 213 pass；typecheck 0 err；产线 31 OK；浏览器走查双主题空态可读、组合网格空态点「去打点」真回 stage2 | 8603928 |
| 2026-11-15 | W1.6 产线语义 token + 卡片体系统一 | 卡片统一玻璃卡（u-glass 一级边框，WorkflowGuideCard 并入）；首屏 .u-stagger 60ms 阶梯进场挂项目库 main（reduced-motion 降级 fade）；全套 213 pass；typecheck 0 err；产线 31 OK；浏览器走查双主题（classic-amber 正文 15.96:1 / caption 6.49:1；deep-ocean 正文 17.07:1 / caption 7.03:1，均 ≥4.5:1），渐变标题/主按钮/空态/工作台玻璃卡双主题正常 | 45516c0 |
| 2026-11-15 | W2.1 钩子数据模型 hook_type/hook_score | point-store 测试先行新增 4 测试（新字段透传/旧数据缺字段 undefined 不落 key/越界收敛 0~100/自由文本兼容非字符串丢弃）+ point-store 9 pass；bridge.ts AiPoint 增 hook_score?: number、hook_type 收敛 HookType 枚举\|string；oneclick-points.test fixture 改 'suspense'+hook_score 断言；全套 213 pass；typecheck 0 err；产线 31 OK | e7a6495 |
| 2026-11-15 | W2.2 LLM 钩子链 v1（规则兜底） | HookChainTest 11 测试（五类文本分类/无命中保守兜底/规则候选带枚举+分+理由/prompt 五选一契约/模型 payload 归一（自由文本→枚举、0-1→0-100、缺省推导）/坏 JSON 重试恰 1 次/失败批回退规则候选端到端）全绿；产线 31 OK；全套 212（3 个 jianying-editor import error 为干净树上已存在，与本任务无关）；无 key 全流程可用（规则分），有 key 点带类型/分数/理由 | 63b5e81 |
| 2026-11-15 | W2.3 打点工位可视化升级 | marker-visual 6 测试（10s 桶分轨计数/跨桶归起点/枚举徽章/自由文本 hook-other/强度分档/常量）+ 全套 219 pass；typecheck 0 err；产线 31 OK；浏览器双主题走查（URL hydration 注入 4 点进 stage2）：图例/双轨热度条（高光琥珀、钩子紫→深海青绿随主题换色）、悬念徽章 hook-suspense、强度环 92/100、理由行、结尾担当高亮均正确；role 切换在无桥环境按设计 toast 拦截不落盘 | 18f2135 |
| 2026-11-15 | W2.4 三梯队输出 | hook-tiers 9 测试（阈值边界/钳位/comboTier 开头抬升/排序稳定不变异/计数补零）+ 全套 228 pass；typecheck 0 err；产线 31 OK；浏览器双主题走查（URL hydration 注入 8 组合进 stage3）：tier 排序 surge(1,4,6)→steady(2,3,7)→probe(5,8) 稳定、卡片三色徽章随主题换色（classic-amber 琥珀/紫/橙，deep-ocean 蓝/青绿/橙），本批摘要「8 条 · 总时长 20 分钟 · 预计转码约 12 分钟 冲量3 稳健3 测试2」正确；classic-amber status-warning 与 brand-primary 撞色已去冲突 | 337a10a |
| 2026-11-15 | W2.5 悬念卡点结尾 v1 | 产线 test_cliffhanger 7 测试先行（TDD 红→绿）：未解决冲突止点（hook_type=conflict 或理由/描述命中未解决冲突词）→ endMs 卡在钩子收束前 1.5s（钳位保 0.5s 画面、不产零窗口）；无标注 7 用例全旧行为；自由文本中文理由命中；endHookScore/startHookScore 透传（W2.4 梯队真实数据源）；estimate+plan 落盘带 endingHook；corrections 增 ending_fix 供 04 终审 end_max 复核（run_pipeline 透传、auto_planner merge 忽略未知键不回归）；组合行「卡点结尾」徽章（type-hook 语义色）双主题走查 classic-amber 紫 4.72:1 / deep-ocean 青绿 10.6:1，8 卡 4 卡点正确；typecheck 0 err；全套 228 pass；产线 31 OK | d38645e |
| 2026-11-15 | W2.6 黄金 3 秒重剪 v1 | 产线 test_golden_cut 14 测试先行（TDD 红→绿）：goldenCut 开 → 组合开头前置到钩子点起剪（conflict 优先→分高→更早），时长守恒 [minTotal,maxTotal]，越界/重叠超限/无更早钩子保持原切法；start_fix 同步钩子秒；estimate+plan 落盘带 goldenOpen；build_plan 注入 texts 两预设（title 剧名 + hook_bottom 悬念问句，取 ai_highlight 最高分钩子生成「……？」，无标注通用兜底），关闭/缺省零文本轨；export-panel 增「黄金3秒重剪」开/关（默认开，PARAM_SCHEMA goldenCut boolean default true target null，演示集 toast 拦截），组合卡增「黄金3秒」徽章；render_mp4 无需改动（plan.tsv 绝对秒天然携带重剪窗口）；typecheck 0 err；全套 228 pass；产线 31 OK + 全量 262 OK；双主题走查开/关切换正常（classic-amber 琥珀选中 / deep-ocean 蓝选中），无新增控制台报错 | 8eee9ed |
| 2026-11-15 | W3.1 数据驾驶舱 v1 | dashboard-data 7 测试先行（TDD 红→绿）：评分数组→10 桶直方图（左闭右开/越界收敛 0-100/NaN null 非法不计/空集全零），tierAggregate 只计 hook 点、冲量占比四舍五入；TierBoard 三列卡片流按 W2.4 tierOfScore 分列、同列强度分降序、空档「暂无」如实；ScoreDist SVG 10 桶直方图先图后数（柱顶常驻数值标签）+ 55/75 虚线 + 图例文字 + aria-label 全量数据，色觉无障碍不只靠色相；desktop 壳 PAGE_IDS/PAGE_COMPONENT/PAGE_LABEL 注册 dashboard（auto-entry 生成 /dashboard.html），项目库工具栏 + 工作台顶栏入口按钮；顺手修复 jsx-dev-runtime 对 Fragment 误加 data-source-* 触发的 key 假警报；typecheck 0 err；全套 235 pass；产线 31 OK；浏览器双主题走查（注入 9 钩子点）：总数 9/冲量占比 43%、直方图桶计数正确、梯队 3/2/2 排序正确、classic-amber 琥珀 rgb(245,159,10) / deep-ocean 蓝 rgb(73,113,243) 双主题可读，无新增控制台报错 | 4704561 |
| 2026-11-15 | W3.2 变体工厂 v1 | variant-factory 21 测试先行（TDD 红→绿）：1 点×3 开头×2 结尾→6 变体、-V1..-V6 按开头主序命名、总上限 12（4×4=16→12）、变体继承旁白/endType=hook/goldenOpen/variantOf、防查重三层（候选内部/与 existing/与 base 时序）、无效窗口跳过（同集 endMs≤startMs 跳过、跨集 endEpisode≥startEpisode 有效）、limit≤0 不产出、纯函数不变异入参、pickOpenings/pickEndings 组内分降序+标记担当优先（修复先截断后排序缺陷）；store 增 addVariants 动作（不改既有状态语义：变体追加进 estimate.combos、勾选并入 selection、入 composeUndo 撤销栈、toast 反馈）；bridge ComboItem 增 variantOf/variantLabel；compose-grid 增「生成变体」按钮（生成锁/演示集禁用）+「变体」筛选 chip + 搜索命中 -V 标签 + 变体徽章；typecheck 0 err；全套 241 pass（+21→6，仅增不减）；产线 31 OK；浏览器双主题走查（iframe mock-bridge 注入 5 钩子点+2 组合）：点生成变体→3 变体 -V1..-V3 入网格并入勾选（已选择 3/5）、本批摘要/导出区「本次合成 3 条」联动、变体筛选 chip 只显 3 变体、搜索 -V2 精准命中、重复点击防查重不再新增、撤销恢复原勾选；变体徽章 status-success 语义色双主题（classic-amber rgb(46,184,96) / deep-ocean rgb(49,196,127)）对比度达标 | e255e57 |
| 2026-11-15 | W3.3 体验收尾 E2/E3/E5 | plain-copy selfHelpFor 8 测试 + param-tiers 6 测试先行（TDD 红→绿 14/14）：E3 错误→{人话,自救动作}映射（ffmpeg/ffprobe/运行组件→一键配置 envFix 成功后自动重跑；key 无效/未配置/401→去设置；E-7001→去设置目录、E-7002→一键配置、E-7003/4→重试生成；未知错误只解释不乱指）；E2 progressStageText「分析中 · 第 3/12 集」接入 generate-bar（OCR 按批/其余按集）与任务中心（分析按集/产线按批，0 进度显 0/12、无总数只显阶段、越界收敛）；E5 参数分层 7 组（新手 3 组默认露出[每条时长/出片数量/整体偏好]+进阶 3 组[片头/片尾/相似控制]+专家 1 组[特殊规则]折叠，11 键全覆盖不增不减不改语义，折叠组显示项数，徽章 brand-primary/中性双态）；generate-bar 错误卡自救按钮（一键配置/去设置/重试生成 testid self-help-*）；typecheck 0 err；全套 270 pass（+14 仅增不减）；产线 31 OK；双主题走查（iframe mock-bridge 导入真实工程进 stage3）：错误卡人话文案+自救按钮、envFix 调用→成功 toast→自动重跑、任务中心「识别字幕 · 第 3/12 集 · 25%」、参数 7 组新手默认展开/点击片头设置展开、徽章双主题（novice classic-amber 琥珀 / deep-ocean 蓝 rgb(73,113,243)）、错误卡边框/按钮双主题对比度达标 | de4306a |
| 2026-11-15 | W3.4 成片工位升级 | combo-table 12 测试先行（TDD，逻辑自 compose-grid 逐字抽取即绿并钉住契约）：composeTableRows 搜索(序号/分集/旁白/变体)/筛选(全部/钩子/原片/变体)/排序(默认/时长降序/起始集升降/梯队冲量优先)/手动顺序(移动过排前其余按排序)联动；batchDigest 只统计勾选集(条数/总时长/预计转码 0.6×/梯队三档分布,空集 encodeMin=1)；coverFramePlan 同集 3s 内合并抽帧;frameKey episode:整秒。compose-grid 重写为表格视图：行=封面帧(previewResolve→mediaUrl video 定格组合起点,mediaUrl 不可用时 E{n} 占位如实降级)+序号+分集区间+时长+梯队徽章+结尾/变体/卡点/黄金3秒标签+旁白摘要+勾选(行点击与 checkbox 双通道)；顶部「本批摘要」常驻(勾选集驱动,生成中也不消失)；搜索/筛选/排序/拖拽排序/撤销/智能挑10条/生成变体/存视图全保留；compose-preview 紧凑化为单行(▶ 点播才展开主画面,看—选—排一屏完成)；export-panel 增梯队摘要行与表格同源 batchDigest。typecheck 0 err；全套 283 pass(+13 仅增不减)；产线 31 OK；双主题走查(iframe mock-bridge 真实导入 4 组合进 stage3)：勾选 2 条→摘要「2 条已选·总时长 7 分钟·预计转码约 4 分钟 冲量1 稳健1」与导出区摘要同步、钩子筛选 2 行、搜索「雨夜」1 行精准命中、tier 排序冲量→稳健→测试、全选 4 条 15 分钟、拖拽 #4→首位 + 撤销恢复、预览行 ▶ 展开/收起、封面帧 4 video 挂载；梯队徽章双主题(classic-amber 冲量琥珀 rgb(245,159,10)/稳健紫/测试橙、deep-ocean 冲量蓝 rgb(73,113,243))；无新增控制台报错(仅既有 key 警告与 mock 协议 CSP 噪音) | 600f62e |
| 2026-11-15 | W3.5 任务中心增强 | task-queue.test.mjs 7 测试 + task-view.test.ts 6 测试先行（TDD 红→绿）：并发度 2 时第三个任务必须排队（红测暴露 task-queue 并发 bug——running Map 按 kind 计数,同 kind 覆写导致 running.size 恒≤1,每次 enqueue 都拿槽）；修复=运行集改 Set 按任务个体计数、cancel(kind) 广播 abort 全部同 kind 运行任务、isRunning(kind) 兼容无参全查；取消运行中走 Abort/取消排队直接结算 canceled、跨 kind 不互斥语义钉住。task-view 纯视图模型：四态徽章（运行中/排队中 phase=queued/失败/已取消,语义类名）、同 label 聚合子任务树（children 新→旧、行头取最新运行中非排队子任务、行级 canRetry=任一失败/canCancel=任一运行）、cancelTargets 只收运行中 id。task-center 重写：队列摘要「N 个任务 · 运行中 M」常驻 + 全部取消（无运行任务禁用,实测 disabled）；聚合行展开看各子任务阶段/进度/失败原因（chevron 折叠,单任务行无箭头）；失败行「一键重试」（分析→setStage(1)+muxi:analyze 实测触发、产线→setStage(3)）+ message 透传；移除/清空已完成语义保留。typecheck 0 err；前端全套 289 pass(+6 仅增不减)；产线 31 OK；electron lib 358/359（唯一失败为干净树上既有 ipc-routes 频道基准 43→44 未同步,非本任务引入,已核实 60b768a 起即失败）。浏览器走查：注入 6 任务 3 部剧→3 行聚合、剧A 2 子任务展开显示「识别字幕/排队中」各自徽章与失败原因、失败/已完成/已取消徽章双主题（classic-amber 失败 rgb(235,132,132)/成功 rgb(46,184,96)、deep-ocean 成功 rgb(49,196,127)/取消 rgb(147,158,180)）、一键重试点击后回 stage1+关抽屉、移除单行、清空已完成只留 running、全部取消空跑禁用、空态 EmptyState 正常；运行中徽章/进度条由单测覆盖（浏览器无 desktop 桥无法驱动真实 progress 事件,persisted running 按设计归一为失败） | 863d44d |
| 2026-11-15 | W4.2 封面帧选择器 | cover-overlay.test.mjs 8 测试先行（TDD）：三模板归一化布局盒 0~1 不越界、未知模板回落默认不拦、coverTexts 剥 # 话题、coverFileName 序号补零、缺帧/非法序号拒绝。cover-overlay.cjs 纯函数：COVER_TEMPLATES（title-top/title-center/title-bottom）+buildCoverPlan（组合+帧+模板→落盘计划）。platform-pack-routes：出包时组合携带 coverFrame(data URL)+coverTemplate → 解码落 <packRoot>/covers/NN_cover.png,item.cover 回路径,结果附 coverCount/coverPlans;单张封面失败不拦出包。cover-picker.tsx：复用 sampleFrames 抽 12 帧,9:16 帧网格+模板三选+叠加预览（布局与主进程同域）+确认回传;export-panel：选封面按钮（自动跳下一条未选组合,可重选）+已选封面摘要+payload 注入 coverFrame/coverTemplate+结果行显示封面路径。typecheck 0 err；前端全套 298 pass(仅增不减)；产线 31 OK；electron lib 377/378（唯一失败仍为既有频道基准）。浏览器走查（dev 模板临时 mock 桥,走查后移除）：抽帧 12 张→选帧 #3/#4/#6→模板切换布局实时变（center 40% 24px/bottom 8% 20px/top 6%）→确认后「已选封面:#1、#2、#3 · 全部已选」→出包 3 条全部带 covers/NN_cover.png 路径;修复模板 top 类名笔误(top:[6%]→top-[6%]);双主题截图入 docs/reports/v2-w4/ | 9b3a853 |
| 2026-11-15 | W4.3 投放回流 MVP | perf-store 9 测试先行（TDD）：表头别名（素材名称/广告素材名称/素材/创意名称；消耗/总消耗/花费/消费；点击率/ctr；转化数/转化量/转化）、数字清洗剥 ¥%千分位、坏行跳过（无素材名/消耗非数字）、同名合并消耗加权 CTR、落盘 perf/perf.json、损坏文件如实 ok:false。perf-reflux 4 测试：点描述↔报表名双向子串+剥集数核心词匹配、无匹配如实 null、多命中取消耗最高、部分命中不污染。RefluxPanel 驾驶舱第三卡：导入报表（粘贴 CSV 或选文件）→perf-import IPC→表格真实消耗/CTR/转化+汇总行（N 素材·总消耗·加权 CTR·转化）+空态/错误态；坏行静默跳过。typecheck 0 err；前端 302 pass(+4)；产线 31 OK；electron lib 386/387（唯一失败仍为既有频道基准）。浏览器走查（mock 桥,走查后移除）：导入含坏行 CSV→3 行正确（12,345.60→12.3k、千分位/％号清洗、加权 CTR 3.42%、转化 146）、无桥空态如实；双主题截图 docs/reports/v2-w4/w43-*.jpg | 6606ea8 |
| 2026-11-15 | W4.4 回流评分接入排序 | hook-tiers 4 测试先行（TDD 红→绿）：perfLiftedScore（CTR/基准 1.5% 每倍 ±20 分、钳位 0-100、非法 CTR 原分）、perfConfidence（spend/(spend+250) 半饱和）、perfWeightedTierScore（置信×加成分+(1-置信)×规则分；无回流/总消耗 0 → 规则分）；tier-perf 6 测试：命中回流按加权分归档、无回流保持规则分、同档按加权分降序、纯函数不变异、开关关全规则分（perf 列仍挂）、高光点不参与；perf-store 镜像 2 测试同口径。TierBoard 卡片显示回流加权分+回流列（消耗/CTR/转化），dashboard.page 载入 perfList 传 TierBoard + 「按回流浮动梯队」开关（默认开）。typecheck 0 err；前端 312 pass(+10)；产线 31 OK；electron lib 388/389（唯一失败仍为既有频道基准）。浏览器走查（mock 桥,走查后移除）：E01 规则 60→回流 99 上探冲量、E02 规则 70→CTR 0.3% 下压测试 55、E03 62→65 稳健、E04 无回流保持 79；开关关→全按规则分回流列仍在；双主题截图 docs/reports/v2-w4/w44-*.jpg | d98b0bf |
| 2026-11-15 | W4.5 LLM 成本仪表盘 | llm-meter 6 测试先行（TDD 红→绿）：estimateCost 单价表计价/未知模型 null/负数 null、recordLlmUsage 按剧+累计落账（坏字段按 0、调用照记、不抛）、loadLlmUsage 缺失/损坏 ok:false、llmUsageSummary 本剧/累计/单剧每千 tok 均价。llm_hooks 埋点：call_api 捕获真实 usage（prompt/completion tokens）→ 模块级 LAST_USAGE → usage_stats（模型没回 usage 时按批次数保守记录,耗时实测）→ ai_status.json 增 usage_* 五字段（write_outputs 合并,不影响既有键）。desktop:ai-analyze 结算后 recordLlmUsage 落账（仅 used 时）,新增 desktop:llm-usage-summary 查询;账本落 userData/llm-usage.json。LlmCostPanel 驾驶舱第四卡：本剧/累计费用·tokens·调用次数·批次·耗时·均价,未知模型如实「—」,无账空态。typecheck 0 err；前端 312 pass；产线 31 OK + 全量 262 OK；electron lib 394/395（唯一失败仍为既有频道基准）。端到端冒烟：mock call_api 注入 usage→ai_status.json 落 usage_model/prompt/completion/duration/batches 全正确。浏览器走查（mock 桥,走查后移除）：本剧 ¥0.2536/101k tok/6 批/3m7s、累计 ¥0.7231/286k tok/17 批/9m2s、均价 ¥0.0025/千tok 正确；双主题截图 docs/reports/v2-w4/w45-*.jpg | 0b0767a |
| 2026-11-16 | W5.2 评分模型数据化 | 产线 test_weight_model 26 测试先行（TDD 红→绿）：fitWeightTable 按题材回流样本拟合「题材×钩子类型」权重（先验=structure_lib.hook_weight_of 线性偏置 × CTR 乘数（实测 CTR/基准 1.5，钳 0.05~6），消耗半饱和收缩 spend/(spend+250) 不冒进，钳位 0.1~1.6；无样本=纯先验默认权重；未知题材先验 0 钳 WEIGHT_MIN 不归零）；collect_samples 双向子串+剥集数核心词匹配 perf 回流（坏行预过滤，多命中取消耗最高）；加权分=钳 0~100(规则分×权重)；原子落盘 work/perf/structure_weights.json；apply_weight_model 烘焙 hook_weight/hook_score_weighted 进 ai_highlight 钩子点+权重摘要入 ai_status（try/except 只告警不阻断出片）；无 genre/空白/auto 如实不拟合走旧路。验收：≥20 回流样本 ctrRatio 与真实 CTR pearson>0.95、大消耗样本可推翻先验排序。combo_planner 透传 hook_score_weighted/hook_weight，组合带 endHookScoreWeighted（缺省回退规则分），estimate+plan 落盘携带。前端镜像 weight-model.ts 10 测试同口径（含跨语言对账：ctr2.4/spend300→reversal 1.3273=shrink 300/550）；tier-perf 基础分优先取加权分（+4 测试：加权+回流浮动、无回流直用加权、无加权回退规则分、越界钳位）；bridge AiPoint/ComboItem 增字段。typecheck 0 err；前端 327 pass(+14 仅增不减)；产线 31 OK + 全量 297 OK(+26)；electron lib 394/395（唯一失败仍为既有频道基准）。端到端 CLI 冒烟：perf 回流(E01_你竟然是总裁 spend3000 ctr4.5)→拟合 reversal 1.6→烘焙 95×1.6→100 落盘→estimate/plan 透传全链路贯通（SMOKE OK） | 9725115 |
| 2026-11-16 | W5.1 爆款结构库 v1 | 产线 test_structure_lib 9 测试先行（TDD 红→绿）：四题材（逆袭/赘婿/甜宠/复仇）hook_sequence 六拍全枚举 + cliffhanger_beats 四槽位（early/mid/late/finale+hook_type+why）、未知题材/别名/空值安全回落「通用」、structure_summary 展示友好、hook_weight_of 线性偏置（同分结尾候选排序,不改分数/配额/可用性）、坏点占位 0 分。structure_lib.py + structures.json（四题材+通用先验）；combo_planner build_combos 可选 genre 偏置,estimate/plan 落盘带 structure 摘要（题材/开场建议/钩子序列/卡点建议）；--override 与 PARAM_SCHEMA 增 genre（auto=不指定=旧行为）。前端：param-tiers 新手层增「题材结构」组、oneclick-estimate 白名单增 genre（11→12 键,测试同步）、StructurePanel 挂 stage1 右栏「题材结构建议」卡（空态引导/无桥如实/题材态三态）。typecheck 0 err；前端 313 pass(+1)；产线 31 OK + 全量 271 OK(+9)；electron lib 394/395（唯一失败仍为既有频道基准）。端到端 CLI 冒烟：genre=逆袭 estimate 带 structure 块、bias 排序正确（SMOKE OK）。浏览器走查（mock 桥,走查后移除）：选题材→面板出「题材结构·逆袭」+开场 3 秒建议+钩子序列 chips（冲突→反转→冲突→名场面→反转→悬念）+四卡点建议,切甜宠即时换内容,回不指定恢复空态,预估请求携带 genre 且组合预估随题材变化（12→18 条）；双主题截图 docs/reports/v2-w5/ | f0e4425 |
