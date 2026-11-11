# magic-cut 对标计划表(执行记录版)

> 生成:2026-11-12。基准:魔剪(magic-cut)1.5.3-rc.48.22 的「原片顺剪」;只读逆向(Asar 解包),未触碰其代码。
> 用户决策(m00627):q1 放宽 scale=1.0 做目标比例智能转换;q2 片头+片尾模板库;q3 内置风格预设=未答复,不实现。

## 一、对标对照表(魔剪能力 ↔ 幕析现状)

| 能力 | 魔剪实现 | 幕析现状 | 状态 |
| --- | --- | --- | --- |
| 单部剧批量出片 | 原片顺剪,组合个数(高光-钩子 3/原片-钩子 2) | timelineCount + quantityMode(custom/max) | 已有 |
| 开头/结尾判据 | 云 AI 高光/钩子(魔豆点数,无本地兜底) | LLM 语义分析 + 机制兜底(llmEnabled=false 照常出片) | 已有,差异化=免费本地可跑 |
| 钩子结尾/就近钩子 | 优先就近钩子,片头时间轴最近点 | endMatch / customHookAspects / firstEpisodeExtra | 已有 |
| 规避相似 | 随机倍速 + 随机抽帧(25~30 帧剔一帧) | T6 轻随机倍速(0.99~1.03,只作用正文段);随机抽帧=草稿形态不可表达,判出局 | 部分(如实标注) |
| 旁白 | narration(5s 默认,styleId) | withNarration + narrationStyle + T5 候选池轮换(candidates[]) | 已有 |
| 点级数据模型 | points[{scoreTotal,description,isAi}] + overlays | llm_hooks points_from_model 同构(1:1 字段) | 已有 |
| 片头/片尾模板 | 贴片库(前贴/后贴) | T4 模板库(tools/template-library/{head,tail}/,IPC+设置页模板卡) | 本次新增 |
| 输出比例 | 蒙太奇自渲染任意比例 | T3 orientation(follow/9:16/16:9/1:1,建稿层居中裁切) | 本次新增 |
| 出口形态 | mp4 自渲染(不进剪映) | 剪映草稿(draft_content.json,可继续精剪) | 差异化,保持 |
| OCR | PP-OCR onnx(本地,WASM) | RapidOCR(同源 PaddleOCR,本地) | 已有 |
| 定帧(钩子截图作结尾贴) | 有 | 无 | 未排期 |
| 手动标记点 UI | 时间轴打点 | 无(参数中心策略词代替) | 未排期 |

## 二、任务账(T1–T8)

- T1 OCR 自适应 crop(derive_crop+clamp+显式越界收敛)— 已提交 74860f2。**追加:probe_size 缺 import json,真实跑触发后修复并补 ProbeSizeTest(08bf975)。**
- T2 OCR 分片并行(ThreadPoolExecutor,单分片失败串行重试)— 74860f2。
- T3 输出画幅策略(orientation 四档,apply_aspect_crop 写 crop 角点,scale=1.0 不破)— 80f6891。
- T4 片头/片尾模板库:产线层(head/tail_template 整段贴,缺失降级 warning)3726bc7;接线 bug 修复(camel→snake)98dd34a;主进程 IPC(list/import/delete 白名单)6a8d2c0;设置页模板卡(常用层,导入/删除/守卫)子代理交付。
- T5 旁白候选池轮换(combo 层游标循环 candidates)— 6e0c0ce。
- T6 轻随机变速(video_speed=random,seg.speed 原位变更保 refs)— 98dd34a。
- T7 内置风格预设 — **待确认,未实现**(q3 未答复,不当许可)。
- T8 真实跑:「当你抬头时第一季」40 集(1920x1080,单集 42–117s)→ 10 条时间线 → 剪映草稿目录;片尾=用户模板卡(PNG→5s mp4 作 ending_dir/1.mp4,实探 1 段整段贴尾);crop 显式 1920:170:0:865(ep2 40s 帧实测字幕带 y≈81–93%);llmEnabled=false 机制兜底。运行中,计时/对照数字待回填。

## 三、遗留与风险

- 随机抽帧(魔剪规避相似另一半)草稿形态不可表达,需重编码——如要做,进导出侧而非建稿层。
- 魔剪「高光点手动微调 UI」未对标;现有参数中心以策略词+候选池替代,是否补打点 UI 待产品决策。
- 模板库导入仅收视频;PNG 模板卡需先转视频(T8 用 ffmpeg loop 5s 已验证此路径),「图片直接导入」未排期。
- 杀软/安装包体积风险沿用 P1 结论(便携 Python +500MB)。

## 四、验证基线

- python:tools/pyenv/portable/python.exe -m unittest discover -s skills/muxi-pipeline/tests → 192 OK。
- electron:node --test electron/lib/*.test.mjs → 294 pass(+template-routes 3 = 297 含 ipc 基线 40 频道)。
- 渲染层:tsc --noEmit 0 错;rspack build exit 0(15 条既有 warning,非回归)。
