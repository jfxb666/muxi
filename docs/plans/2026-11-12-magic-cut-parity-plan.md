# 2026-11-12 原片顺剪对标计划(魔剪 magic-cut → 幕析)

> 目标:把竞品魔剪(D:\magic-cut)「原片顺剪」的核心能力补齐到幕析,保持幕析「导出剪映草稿」形态与全免费本地运行(可接 LLM)。
> 逆向方式:只读解包 asar(C:/Users/Administrator/AppData/Local/Temp/magic-cut-re/asar),未动竞品任何代码。

## 竞品结论(逆向证据摘要)
- 魔剪 1.5.3-rc.48.22,Electron;主进程 entry.js 10.8MB 混淆;utility/ 子进程 esbuild 可读。
- 本地 OCR:PP-OCR det.onnx 4.7MB + rec.onnx 10.9MB(onnxruntime-web WASM),从片尾反向逐帧扫关键词定词界;Sobel/Canny 边缘密度判碎片帧剔除。幕析 rapidocr 同源(PaddleOCR),已有 02_ocr_dir/03_merge_ocr 等价物。
- AI 高光/钩子:魔剪走云付费「魔豆」点数,无本地兜底;幕析路线 = 可接 LLM(OpenAI 兼容/Ollama 本地)+ 机制兜底,免费。
- 高光数据模型:points[{time,pointType,isAi,scoreTotal,description}] + narrations[{text,segments,duration,styleId,candidates[],poolIdx,edited}] —— 幕析目前只有片段级 plan.tsv,缺点级模型与旁白候选池。
- 策略词表已对标:customHighlightAspects/customHookAspects/endMatch(原片结尾/钩子结尾/就近钩子/第一集组合,优先级原片>钩子)/firstEpisodeExtra/avoidSimilar/videoSpeed/withNarration/narrationStyle。
- 规避相似实现:每条成片按 25~30 帧随机间隔剔除一帧,与随机倍速互不影响。
- 导出:魔剪只出 mp4(自渲染 montage),不导剪映草稿 → 「导出剪映草稿」是幕析差异化,坚持。

## 与魔剪的差距清单(本计划覆盖)
1. OCR 性能:幕析串行 2fps,160s 素材 ≈4 分钟(魔剪采样+分片)。
2. OCR crop 写死 1080x1920,其他分辨率必挂(bug3)。
3. 片头库:幕析只有片尾。
4. 比例智能转换:幕析 scale=1.0 铁律,不支持 16:9/1:1 输出。
5. 点级高光模型 + 旁白候选池。
6. 规避相似的「随机抽帧」表达(草稿格式是否支持待验证)。

## 已拍板决策(2026-11-11 用户确认)
- q1 目标比例智能转换:放宽 scale=1.0,可选 跟随素材/9:16/16:9/1:1,不符时裁切或模糊底。
- q2 片头+片尾模板库:新增片头库;片尾升级为可选模板卡;支持导入自有视频;出片各选一个或不用。
- q3 内置风格预设:用户未答(跳过),列 T7 待确认,不默认实现。

## 铁律修订
- scale=1.0 → 默认仍跟随素材(等价 scale=1.0);仅当用户显式选目标比例且素材不符时按 targetAspect 转换。
- 1 视频轨、句尾收口、Python 判据禁止 TS 重写 —— 不变。

## 约束(For agentic workers)
- D:\magic-cut 与解包目录只读;不新增 npm/pip 依赖(Python 侧用现有 rapidocr_onnxruntime)。
- TDD:先写/改测试,红了再实现,绿了 commit;每个 Task 独立 commit,commit message 用 git commit -F <文件>(win_bash 里 heredoc 组 message 会报 outside repository)。
- 测试:cd muxi/app && node --test electron/lib/*.test.mjs(glob 形式;目录形式会假红);prototype 类型检查用 node_modules/.bin/tsc --noEmit(从仓库根 npx tsc 会命中假桩)。
- 主进程契约改动必须同步 contract.cjs + ipc-routes.test.mjs 基线。

## File Structure(预计触点)
- muxi/skills/muxi-pipeline/run_pipeline.py —— 产线编排(ocr 并行/crop 派生/新 spec 注入)
- muxi/skills/muxi-pipeline/02_ocr_dir.py —— crop 参数派生
- muxi/skills/muxi-pipeline/multitimeline_builder.py —— 比例转换/片头段/抽帧
- muxi/skills/muxi-pipeline/inject_overlay.py —— scale 落点(:212)
- muxi/skills/muxi-pipeline/auto_planner.py —— points 元数据/旁白候选
- muxi/app/electron/lib/pipeline-service.cjs —— spec 组装
- muxi/app/electron/lib/project-config.cjs —— PARAM_SCHEMA 新参数
- muxi/app/electron/lib/contract.cjs —— spec 校验
- muxi/app/prototype/src/... —— 成片画幅选择器、片头/片尾库管理、快照片段卡
- muxi/tools/templates/{intro,ending}/ —— 模板库落地(video.mp4 + meta.json)
- muxi/app/scripts/build-sample.mjs —— 示例项目带片头样例

## Tasks(按依赖排序)

### T0 存量修复提交(前置,e2e 绿后立即做)
- [x] pipeline-service.cjs:201 cwd 改 path.dirname(spec.workDir)(修 Windows 自锁 WinError 32;HEAD~1 就有,存量 bug)
- [x] build-sample.mjs 字幕改 textfile= 方案(text= 内联中文在 Windows spawnSync 丢编码渲染豆腐块;唯一可行组合=textfile 相对路径(cwd 指文本目录)+ fontfile=C\:/Windows/Fonts/msyh.ttc);样本已重生成,OCR 验收 9 字符 score 0.80
- 步骤:第 6 跑 e2e(后台 job win-bash-7432a714839e4abb)全绿 → node --test electron/lib/*.test.mjs 全绿 → commit(sample 重生成一并入库)
- 验收:e2e 出草稿成功 + 全部测试绿 + 新提交

### T1 OCR 自适应 crop(修 bug3)
- 现状:02_ocr_dir.py:60 与 run_pipeline.py:58 默认 crop 写死 "1080:260:0:1200",非 1080x1920 素材必挂(width 越界)。
- 方案:00_probe.tsv 已知分辨率 → crop 默认按比例派生(高 13.5%、y 62.5% 起,与现 1080x1920 值等比);spec.crop 显式给出时以显式为准;crop 超界时 clamp 并 warn。
- TDD:02_ocr_dir.py 抽出 derive_crop(w,h) 纯函数 + 单测;run_pipeline 注入派生值。
- 验收:720x1280 素材产线不再报 crop 错误;1080x1920 回归一致。

### T2 OCR 分片并行(修 bug4,对标魔剪性能)
- 现状:02_ocr_dir.py 串行 2fps,160s ≈ 320 帧 ≈ 4 分钟;脚本已支持 --part/--parts 分片但产线没并行。
- 方案:run_pipeline.py 的 ocr 步骤拉起 N=min(os.cpu_count(),4) 个并发子进程各跑 --part i/N;全部退出码 0 后进 merge;单分片失败重试一次,再失败整体 fail。
- TDD:产线层补 ocr 并发编排测试(mock 子进程计数与聚合);真机 e2e 计时对比。
- 验收:OCR 步骤耗时 ≤ 原来 1/2;合并结果与串行等价。

### T3 目标比例智能转换(q1 已拍板)
- PARAM_SCHEMA 新增 targetAspect:'follow'|'9:16'|'16:9'|'1:1'(默认 follow,label「成片画幅」)、aspectFit:'crop'|'blur'(默认 crop,label「超出部分」)。
- 建稿层:multitimeline_builder.py 在 targetAspect!=follow 且与素材比例不符时转换(裁切=居中裁到目标比例;模糊底=等比缩放+高斯模糊底填充);inject_overlay.py:212 scale 写死 1.0 改为读 spec 派生值,follow 时仍 1.0(回归安全);字幕/贴片坐标按目标画布计算。
- TDD:builder 单测(9:16 素材→16:9 目标的画布与裁切参数断言);contract.cjs 校验;e2e 16:9 用例。
- 验收:选 16:9 出草稿,剪映画布 16:9、字幕位置正确;follow 行为与现状一致。

### T4 片头+片尾模板库(q2 已拍板)
- 数据:muxi/tools/templates/{intro,ending}/ 每模板一目录(video.mp4+meta.json{name,duration});设置页新增「片头/片尾库」管理(列表+导入自有视频+设默认)。
- PARAM_SCHEMA:introVideo(路径或空)、introMode:'none'|'each'|'first'(默认 none;each=每条都贴,first=仅第一集);endingVideo 升级为模板卡选择。
- 建稿层:intro 段作为独立片段拼在正片前(1 视频轨内追加;句尾收口只约束正片段;不加转场,留给用户)。
- 样例:build-sample.mjs 生成 3s 片头样例入模板库。
- TDD:contract 校验;builder 单测(intro 插入位置/时长);e2e 带 intro 出草稿。
- 验收:选片头模板出草稿,剪映轨道首段=片头,正片句尾收口不受影响;不选=行为不变。

### T5 高光点数据模型+旁白候选池(对标魔剪点级模型)
- 方案(免费路线):auto_planner.py 输出增加 points 元数据(每片段:aspect 来源、score、一句话 description——LLM 模式由 LLM 生成,机制模式用模板句);旁白候选池=每条旁白生成 3 候选(LLM 一次生成 3 版/机制模板 3 变体),入 plan.json,快照面板可切换;快照 schema 加 points[]。
- UI:快照面板片段卡显示 description+评分;旁白候选点击切换。
- TDD:auto_planner 单测(points 字段完整性);快照 schema 测试;UI 手测截图。
- 验收:每条片段有 description+score;旁白可切 3 候选;不接 LLM 时 3 个机制候选可用。

### T6 随机抽帧规避相似(对标魔剪 25~30 帧随机剔一帧)
- 风险:剪映草稿「抽帧」无现成字段,先做零成本实验确认草稿 JSON 是否支持(倍速已确认支持);魔剪是渲染时剔除,我们草稿形态只能表达为预切割或倍速近似。
- 方案:①草稿支持→builder 直出;②不支持→降级为「同段不同随机偏移起点」(avoidSimilar 已有随机性)+可选微倍速扰动 0.95~1.05。
- TDD:实验结论写回本计划;按结论补 builder 单测。
- 验收:两成片肉眼可辨差异;草稿在剪映正常加载。

### T7 内置风格预设(q3 未答,待确认后排期,不实现)
- 草案(仅记录):预设=参数打包(旁白风格+钩子方向+结尾策略),如「强钩子快节奏」「平稳叙述」「情绪反差」。用户确认后再拆任务。

### T8 验收与交付
- 干净虚拟机全流程(安装包 → 10 分钟首片,含片头模板+16:9 用例)。
- 对照表:幕析 vs 魔剪逐功能标注(已有/本次补齐/差异化不补),写入 spark-output/audit 总览附录。
- e2e 计时报告(OCR 并行前后)。

## 排期建议
T0(当天)→ T1+T2(并行,1 天)→ T3(1 天)→ T4(1 天)→ T5(1–2 天)→ T6(0.5–1 天探索)→ T8(半天);T7 待确认。
