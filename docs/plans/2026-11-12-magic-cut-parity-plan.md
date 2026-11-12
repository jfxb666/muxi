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
- T8 真实跑:「当你抬头时第一季」40 集(1920x1080,单集 42–117s)→ 10 条时间线 → 剪映草稿目录 — **已完成**(`当你抬头时第一季` 多时间线草稿,10 子时间线各 1 视频轨 3–4 段)。片尾=用户模板卡(PNG→5s mp4 作 ending_dir/1.mp4,实探 1 段整段贴尾);crop 显式 1920:170:0:865;llmEnabled=false 机制兜底。
- T8 计时:全程 5.0 分钟(OCR≈4 分钟为大头,约 1100 帧@2fps,估算;probe/merge/plan/draft/verify 秒级;validate 6 轮≈78s)。警告 2 条均为预期(内容级判断 M1 不做;片尾实探 1 段≠spec 6 段按实探均分)。
- T8 收敛过程(13 跑):违规 12→6→3→1→0。途中修复 5 个提交——`71b2cd1` 解析三补(重叠落点/切人声+0.37/adjust_log)、`67cfd63` patch_plan 外科修补(不再逐轮重排,行边界零漂移)、`374ee0c` 04 新措辞与精确增量、`4752f7a` 起点守卫死代码(顺剪重叠模式恒假)、`aba4286` 轮预算 5→6(最后一轮报告永远没机会修)。
- T8 对照表(最终 plan.tsv,成片=正文+片尾 3.27s):

| 条 | 素材起点 | 素材终点 | 正文(s) | 成片(s) | 开口句 | 收口句 |
| 1 | 1.mp4@0.39 | 2.mp4@0.14 | 116.9 | 120.1 | — | 经管系大一新生 |
| 2 | 1.mp4@48.05 | 2.mp4@49.48 | 118.5 | 121.8 | — | 现在不过是欲擒故纵 |
| 3 | 1.mp4@91.67 | 3.mp4@0.04 | 122.5 | 125.8 | 快去收拾吧 | — |
| 4 | 2.mp4@29.31 | 3.mp4@51.55 | 119.3 | 122.5 | 现在不过是欲擒故纵 | — |
| 5 | 2.mp4@74.04 | 3.mp4@94.64 | 117.6 | 120.9 | 谢谢学长江硕学长 | 这个名字好像在哪里听过 |
| 6 | 3.mp4@21.28 | 4.mp4@41.43 | 117.9 | 121.2 | 喝好好吃, | 我们就可以再免费送您一杯 |
| 7 | 3.mp4@62.92 | 5.mp4@39.99 | 118.8 | 122.1 | 会的 | 你们的持水好了请慢用 |
| 8 | 4.mp4@9.50 | 6.mp4@43.07 | 122.4 | 125.6 | 时间也灵活详情百价 | 快从实招来 |
| 9 | 5.mp4@9.24 | 7.mp4@45.77 | 125.8 | 129.1 | 林洛薇你也选一杯吧 | 宿舍是四人间有空调 |
| 10 | 6.mp4@29.01 | 9.mp4@9.82 | 117.3 | 120.6 | 快从实招来 | — |

## 三、遗留与风险

- 随机抽帧(魔剪规避相似另一半)草稿形态不可表达,需重编码——如要做,进导出侧而非建稿层。
- 魔剪「高光点手动微调 UI」未对标;现有参数中心以策略词+候选池替代,是否补打点 UI 待产品决策。
- 模板库导入仅收视频的历史限制已解除:图片(png/jpg/webp/bmp)导入时用自带 ffmpeg 自动转成 5s 1080p 模板视频(等比缩进+黑边补齐),产线消费逻辑不变 — 已实测(模板卡 PNG 转换后文字/印章完整)。
- 杀软/安装包体积风险沿用 P1 结论(便携 Python +500MB)。

## 四、验证基线

- python:tools/pyenv/portable/python.exe -m unittest discover -s skills/muxi-pipeline/tests → 208 OK。
- electron:node --test electron/lib/*.test.mjs → 294 pass(+template-routes 3 = 297 含 ipc 基线 40 频道)。
- 渲染层:tsc --noEmit 0 错;rspack build exit 0(15 条既有 warning,非回归)。
