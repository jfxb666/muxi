# 工作清单(截至 0.0.24,2026-11-12):已完成 + 未完成

> 范围:muxi/app(幕析桌面端)+ skills/muxi-pipeline(产线)。
> 当前基线:产线 208 单测 OK / 主进程 294 pass / tsc·构建干净 / release/muxi-Setup-0.0.24.exe 已产出。

## 〇、这一版做了什么(0.0.23 → 0.0.24)

### A. 首启体验改造 P0–P3(审计 19 条全清,提交 2f978b7)
- **零配置**:便携 Python 运行环境内置打包(scripts/build-pyenv.mjs,~500MB,解释器+459MB 依赖随 extraResources 进包);示例项目随包(scripts/build-sample.mjs,自带字幕的 4 段示例素材)。装完即用,不再要求用户装 Python 3.12+6 依赖。
- **环境检测重写**(electron/lib/envcheck.cjs):同步阻塞改异步并行;删恒 pass 假项;detail 全部白话;新增剪映 11.7 加密草稿警示与内置运行环境项;每项挂修复元数据(自动修/分步指引)。
- **环境自愈**(envfix.cjs + desktop:env-fix):建文件夹、切回自带 ffmpeg、重置解释器路径一键修;修完自动复检回传。
- **生成闸门**:环境没就绪点生成会被拦,白话告知失败项;allowUnready 逃生口保留。
- **解释器热更新**:改 Python 路径免重启(main.cjs getPythonPath 每次生成重新选址)。
- **渲染层**:首启 4 步向导(体检→素材→AI 选配→出片,明示不配 AI 也能出);顶栏环境状态灯;设置页三层(新手=3 预设+3 路径项/常用/高级折叠);AI 预设 4 服务商(OpenAI兼容/DeepSeek/通义/Kimi);示例项目入口;E-7001..4 错误码白话解释。
- **全站行话清理**:S1/S2、venv、归一化、混档、写死计数等 ~35 处替换为白话(术语表 settings/plain-copy.ts 统一消费)。

### B. e2e 实证修出的 3 个真 bug
- 产线 cwd 指向被重建目录 → Windows 必现 WinError 32(pipeline-service.cjs:201 改父目录)。
- 示例素材无字幕 → OCR 空跑不通(build-sample 加 drawtext 字幕,分辨率对齐 OCR 裁切区)。
- 校验收敛链 6 项修复(71b2cd1/67cfd63/374ee0c/4752f7a/aba4286/94d8e38):04 报文措辞补齐解析、patch_plan 外科修补取代逐轮重排、起点守卫死代码、轮预算 5→6。

### C. 魔剪对标 T1–T8(计划 docs/plans/2026-11-12-magic-cut-parity-plan.md)
- T1 OCR 自适应字幕区(74860f2,derive_crop 逐位对齐三种分辨率);
- T2 OCR 分片并行(产线层就绪,UI 接线见下);
- T3 输出画幅四档:跟随素材/9:16/16:9/1:1,裁切角点实现,scale=1.0 铁律不破(80f6891);
- T4 片头/片尾模板库:产线整段贴(3726bc7)+ IPC 增删查(6a8d2c0)+ 设置页模板卡(5dd1356)+ **图片直接导入自动转 5s 模板视频**(73a995c);
- T5 旁白候选池轮换(6e0c0ce,同集不复用);
- T6 轻随机变速(98dd34a,每条 0.99~1.03 只作用正文);
- T8 真实跑通:《当你抬头时第一季》10 条时间线落剪映草稿目录,违规 12→0 十三轮收敛,对照表+计时回填计划文档(d98f3d9)。

### D. 发布
- 版本 0.0.24(7582ad9),release/muxi-Setup-0.0.24.exe 265MB,包内 python/sample/ffmpeg/asar 版本已逐项验收。

## 一、UI 未完成
> 当前基线:产线 208 单测 OK / 主进程 294 pass / tsc·构建干净 / release/muxi-Setup-0.0.24.exe 已产出。
> 已完成项见 docs/plans/2026-11-12-magic-cut-parity-plan.md(对标账)与 git log(2f978b7 首启体验、74860f2..d98f3d9 对标链)。

## 一、UI 未完成

### 1. OCR 分片数未进设置页(性能大头,接线即得)
- 产线已支持分片并行:skills/muxi-pipeline/run_pipeline.py:218 `ocr_shards` 参数(>1 时 ThreadPoolExecutor 并行,单分片失败串行重试)。
- 但 app/electron/lib/project-config.cjs 的 PARAM_SCHEMA 与设置页都没有这项 → 10 集真实跑走的是单分片,OCR ≈4 分钟/5 分钟总耗时,是最大耗时项。4 分片预期 2–4 倍提速。
- 落点:project-config.cjs PARAM_SCHEMA 加 ocrShards(默认 4,滑条 1–8)+ daily-panel 或 expert-panel 一行 + pipeline-routes.cjs 透传 spec。
- 风险:分片数超过 CPU 核数无收益;onnx/cv2 每分片各一份内存。

### 2. 高光点手动打点 UI(魔剪对标缺口,需产品决策)
- 魔剪有 points 数据模型(pointType/isAi/scoreTotal/description)+ 手动微调 UI;幕析现为「策略词 + 旁白候选池」替代,用户不能在时间轴上手动加/改高光点。
- 若做:数据模型落 snapshot(points 数组已预留 version:2 形态可参考)、UI 落 ai-workbench/compose-preview 的时间轴打点。**先决策再排期**。

### 3. T7 内置风格预设(待确认,未实现)
- 原计划项;当时未获确认,按「不当许可」跳过。
- 若做:新手层加风格预设卡(如 打脸逆袭/身份揭露 等预设包,一键填 customHighlightAspects/customHookAspects),落点 novice-panel + PARAM_SCHEMA。

### 4. 模板体验增强(可选,未排期)
- 模板卡现在只列文件名,无缩略图/时长预览(需要抽帧生成预览图,落点 template-routes 导入时顺带出缩略图)。
- 多模板组合策略:魔剪支持「高光-钩子 3/原片-钩子 2」这类组合个数与跨片混剪(自定义钩子前贴+自定义结尾后贴);幕析单剧顺剪每次只用一个 head/tail 模板。做混剪模式才需要。

## 二、功能/产线未完成

### 5. 内容级 AI 高光(开头爆点/结尾悬念智能判断)
- 本期定位是机制级排条(字幕/语音几何);llmEnabled 接口已留(skills/muxi-pipeline/llm_hooks.py,不配 AI 走兜底),但高光「点」的选择仍非内容理解。
- 真做要扩 llm_hooks 的点级输出(分数+描述+置信度)并接 validate 重排;建议在分片并行落地、OCR 提速之后再上(高光候选越多 LLM 越贵)。

### 6. 随机抽帧规避相似(产品形态受限)
- 魔剪的另一半规避手段:25–30 帧随机间隔剔一帧(幕析已有轻随机变速 videoSpeed=random 这一半)。
- 剪映草稿形态表达不了逐帧剔除,必须重编码出 mp4 → 要做只能进「导出侧」(草稿之外再产直发 mp4),属新产品形态,未排期。

## 三、验证/发布未完成(发版前必做)

### 7. 干净机器安装实测
- 验收标准(审计 P1 承诺):**装完 10 分钟内产出第一份剪映草稿,全程不看文档**。
- 开发机已验证包内 payload(portable python / sample-project / ffmpeg 都在),但「零环境干净机」这一步没跑过——需要一台没装过 Python/剪映的机器装 muxi-Setup-0.0.24.exe 走一遍。
- 顺带验证首启向导 4 步、示例项目一键试跑、生成闸门文案。

### 8. 杀软误报与代码签名
- 265MB 安装包 + 内置 python.exe 大概率触发误报(未签名)。已有证书就签名;没有就先走加白申诉。
- latest.yml 已生成但无更新服务器(electron-builder publish=never),自动更新渠道未定——0.0.24 仍走手动分发。

## 四、已知风险(不在计划,但要知道)

- OCR 2fps 耗时随剧长线性增长;长剧(>30 集)建议先出分片设置再做。
- 素材没有内封字幕时 crop 自动定位无效(OCR 空 → 合并报「没有 OCR 结果」);真实素材跑批前先抽一帧确认字幕带位置,必要时显式 spec.crop(10 集实测用 1920:170:0:865)。
- 打包脚本 win-unpacked 清理在句柄占用时偶发 EPERM,重跑即过(脚本已有 3 次重试兜底);0.0.24 打包时实测出现过一次。
- e2e driver(Temp/muxi-e2e/driver-drama.cjs)在开发机临时目录,不是仓库资产;要把 10 集跑批固化为可复现脚本,需把它收编进 app/scripts/ 并参数化素材路径。
