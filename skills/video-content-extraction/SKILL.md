---
name: video-content-extraction
version: "1.0.0"
display_name: 视频内容识别与字幕提取
display_name_en: Video Content Extraction
description_zh: 视频内容识别与字幕/剧情提取 Skill。当用户发来一个视频文件（抖音/短剧/录屏/网剧等 mp4/mov/mkv），让我"看、分析、识别、梳理剧情、提取字幕、写解说/分镜脚本"时使用。核心能力：ffmpeg 抽帧 + OCR 提取内嵌字幕 + 剧情梳理。
description_en: A skill for extracting subtitles and storylines from video files (mp4/mov/mkv). Use when the user asks to "watch/analyze/identify/extract subtitles" from a video, such as TikTok short dramas, screen recordings, or web series. Core capabilities include ffmpeg frame extraction, OCR subtitle extraction, and plot summarization.
description: >
  视频内容识别与字幕/剧情提取Skill。当用户发来一个视频文件（抖音/短剧/录屏/网剧等 .mp4/.mov/.mkv），
  让我"看、分析、识别、梳理剧情、提取字幕、写解说/分镜脚本"时使用。核心能力：ffmpeg抽帧 + OCR提取内嵌字幕 + 剧情梳理。
  触发词：看视频、分析视频、识别视频、提取字幕、视频讲什么、短剧剧情、网剧分析、视频转文字、看这个视频。
  本技能沉淀自真实踩坑：抖音短链反爬无法直读、旧模型Read读图不支持（WorkBuddy的Read可直接读图+读字幕）、ffmpeg缺失、whisper模型下载连环失败、OCR的onnxruntime段错误、OpenCV中文路径、抖音录屏结构等。
agent_created: true
---

# 视频内容识别与字幕提取（video-content-extraction）

## 一、核心结论（先看这个，别从头踩坑）

1. **链接（抖音短链等）基本无法直接读**：反爬/风控，WebFetch 只能拿到「请在 App 内观看」错误页。→ 让用户**下载成视频文件（mp4）**再处理。
2. **读图优先，别一上来就 OCR**：**WorkBuddy 的 Read 工具支持直接读图**（多模态），可逐帧看画面 + 直接读屏幕上烧制的字幕。→ **首选「ffmpeg 抽帧 + Read 读图」**，OCR 只作为"帧数太多、要批量提字幕"时的加速手段。⛔ 无论哪种方式，**绝不允许凭标题/常识脑补视频内容**（本坑真实发生：曾编造过假剧情）。
3. **【用户硬性要求 2026-10-06】分析视频必须先提音频做语音转录，作为理解剧情的主通道**——用户原话："你用音频提取啊，以后我让你分析视频就也是要这样，提取音频，来了解整个剧情。"→ 标准动作：`ffmpeg -vn -ac 1 -ar 16000 -c:a pcm_s16le out.wav` 提音轨 → faster-whisper 转录（带时间戳 segments）→ 再用抽帧读图补画面/字幕信息。**不要只靠抽帧读烧录字幕**（会漏句，2026-10-06 实测 1fps 抽帧漏了"你一定要收留他们""会上门求助""日后大有出息"等整句）。
   - ⚠️ **本机 ASR 故障现状（2026-10-06 实测）**：① faster-whisper 1.2.1 已装，但推理即 `0xC0000005` 原生崩溃（换 tiny/base、int8/float32、cpu_threads=1、关 VAD 均崩）；② openai-whisper 装了但 `torch/c10.dll` 初始化失败（WinError 1114）。→ **临时降级方案**：烧录字幕的视频，用 `fps=2` 密抽帧 + Read 读图逐句抄字幕（字幕=配音原文，比 ASR 更准，但必须 2fps 以上才不漏句）。**待修**：重装 torch CPU 版或换 whisper.cpp / FunASR / vosk 后，切回音频转录主通道。
4. **视频可能是「App 录屏 + 循环播放」**：正片嵌界面中间、字幕固定在某一水平线、末尾可能重复第二遍。OCR 前必须先「probe 探帧」摸清结构。
5. **OCR 环境两个真实坑（2026-09 实测）**：① `imageio-ffmpeg` 在清华源上**找不到**（会让整条 pip 命令失败）——系统已有 ffmpeg 时**直接跳过它**；② `onnxruntime`（1.30）**import 即段错误（Segmentation fault）**，加环境变量 `OMP_NUM_THREADS=1 KMP_DUPLICATE_LIB_OK=TRUE` 后恢复正常。RapidOCR 依赖 onnxruntime，故**跑 OCR 脚本务必带这两个变量**。
6. **抽帧读图的实用技巧**：需要"看过渡/看节奏"时，用 `ffmpeg -ss <t> -t <dur> -vf "fps=1/5,scale=640:-1"` 取稀疏帧；字幕要看清就 `crop` 出标题/字幕区再 `scale` 放大 4×；只想快速看版本/水印可只 `crop` 顶部标题条。

## 二、标准工作流（6 步）

```
1. 拿文件(用户给mp4，非链接) → 2. 探测环境(which ffmpeg) → 3. 提音轨 wav(ffmpeg -vn)
→ 4. 音频转录(faster-whisper，带时间戳 segments) ← 用户硬性要求，剧情理解主通道
→ 5. ffmpeg 抽帧(关键段密、全片稀) → 6. Read 逐帧读图(看画面+校字幕)
→ 7. 合并字幕/剧情 → 写解说/脚本
```
> **用户要求音频转录必做**；抽帧读图用来补画面信息、校对 ASR 错字。本机 ASR 崩溃期间，降级为 `fps=2` 密抽帧抄烧录字幕（见核心结论第 3 条）。

### Step 1 — 拿文件
- 让用户提供本地视频文件绝对路径（如 `D:\电脑桌面\网剧.mp4`）。
- `ls -la` 确认存在 + 大小。

### Step 2 — 探测环境
```bash
VP="/c/Users/Administrator/.trae-cn/skills/video-content-extraction/.venv/Scripts/python.exe"
"$VP" -c "import cv2" 2>&1   # 大概率没有
which ffmpeg                 # 大概率没有
```

### Step 3 — 备好 ffmpeg（与 OCR 依赖）
- **先查系统 ffmpeg**：`which ffmpeg`。有就直接用（本机示例 `C:/Users/Administrator/Downloads/ffmpeg-install/ffmpeg-9.0.1-essentials_build/bin/ffmpeg`），**跳过 imageio-ffmpeg**（它在清华源上常找不到，会拖垮整条 pip 命令）。
- 无系统 ffmpeg 时再装：`pip install -i https://pypi.tuna.tsinghua.edu.cn/simple/ imageio-ffmpeg`；路径用 `import imageio_ffmpeg; imageio_ffmpeg.get_ffmpeg_exe()` 拿。
- 需要 OCR 兜底时再装：`pip install -i https://pypi.tuna.tsinghua.edu.cn/simple/ rapidocr-onnxruntime numpy opencv-python-headless pillow`。
- **pip 一律走清华源** `-i https://pypi.tuna.tsinghua.edu.cn/simple/`（默认源超时）。
- ⚠️ **跑 OCR 前必须设置** `OMP_NUM_THREADS=1 KMP_DUPLICATE_LIB_OK=TRUE`，否则 `onnxruntime` import 段错误（Windows 实测）。

### Step 4 — probe 探帧（关键！先摸清结构再全量 OCR）
- 先取几个时间点（如每 20s 一帧）**全图 OCR**，判断：
  - 是否 App 录屏（画面里有固定 UI：点赞数、作者、标题）
  - 字幕在哪一条水平线（抖音竖屏录屏常固定在中下部，如 y≈515，**不是底部**）
  - 正片时长 / 是否循环
- 代码要点：**OpenCV imread 不认中文路径**，必须用 `np.fromfile + imdecode`：
```python
import cv2, numpy as np
img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
```

### Step 5 — 全量抽帧 + OCR 字幕
```bash
# 每秒抽 2 帧（10 分钟约 1200 帧，够用）
ff -y -i src -vf "fps=2,scale=432:-1" -q:v 3 out_%04d.jpg
```
- OCR 只裁**字幕行区域**并放大 2x（提升识别率），过滤 UI 干扰。
- RapidOCR 用法（新版返回两个值 `result, elapse`，result 每项 `[box, text, score]`）：
```python
from rapidocr_onnxruntime import RapidOCR
eng = RapidOCR()
res, _ = eng(crop_img)   # res: list of [box, text, score]
```

### Step 6 — 读字幕 → 修正错字 → 梳理剧情
- OCR 结果按时间戳排序，修正常见错字（人名、谐音、竖排误读）。
- 识别循环点（字幕从某处开始重复 → 正片实际时长更短）。
- 输出：完整字幕（带时间轴）+ 剧情脉络（分段），再按需写解说/分镜脚本。

## 三、踩坑清单（含解法，逐个对照）

| # | 坑 | 现象 | 解法 |
|---|---|---|---|
| 1 | 抖音短链反爬 | WebFetch 返回「请在 App 内观看」 | 让用户下载 mp4 本地处理 |
| 2 | Read 读图"不支持"（旧模型） | 返回 does not support images | **WorkBuddy 的 Read 可直读图**：抽帧后直接 Read，看图 + 读字幕；帧极多时再上 OCR |
| 3 | 系统无 ffmpeg | `which ffmpeg` 空 | pip 装 imageio-ffmpeg，用 `get_ffmpeg_exe()`；有系统 ffmpeg 就直接用 |
| 4 | pip 默认源超时 | 装包卡死/超时 | 加 `-i 清华源` |
| 5 | whisper 模型下载失败 | 代理502 / Xet 401 / SSL超时 / 直连26KB/s | 放弃转录，改 OCR；见下方 whisper 专项 |
| 6 | curl 写中文路径乱码 | 写入 `董洋` 变 `¶­Ñó` 失败 | 用 Python(urllib/requests) 下载 |
| 7 | OpenCV imread 中文路径失败 | 返回 None | np.fromfile + cv2.imdecode |
| 8 | 抖音录屏结构 | 正片嵌中间、字幕在 y≈515、末尾循环 | 先 probe 探帧定位，再全量 OCR |
| 9 | RapidOCR 返回结构变化 | 新版返回 (res, elapse) 二元组 | 解包两个值；res 项是 [box,text,score] |
| 10 | onnxruntime import 段错误 | `import onnxruntime` 直接 Segmentation fault（exit 139） | 先设 `OMP_NUM_THREADS=1 KMP_DUPLICATE_LIB_OK=TRUE`；⚠️ 2026-09-29 复测：**环境变量已救不了**（1.30 纯 import 仍 139），**降级 `pip install onnxruntime==1.20.1 --force-reinstall` 实测恢复**（1.23.2 报 DLL 初始化失败，不要用） |
| 11 | imageio-ffmpeg 装不上 | 清华源 `No matching distribution found for imageio-ffmpeg`，拖垮整条 pip | 有系统 ffmpeg 就不装它；其余包单独装 |
| 12 | venv 路径写死 | 旧笔记 `董洋\...\p14` 在本机不存在 | 路径随机器变，用 `<user>\.workbuddy\binaries\python\envs\default` |

### whisper 语音转录专项（能不走就不走）
踩坑全记录：`HF_ENDPOINT=hf-mirror.com` 下模型文件走 Xet 协议 401 → `HF_HUB_DISABLE_XET=1` → LFS 重定向到 CDN 后 SSL 握手超时 → curl 走代理能下(206)但中文路径乱码 → Python 直连只有 26KB/s（460MB 需数小时）。
**结论**：模型 460MB + 网络受限，成本远高于 OCR。**除非视频没有内嵌字幕**，否则一律 OCR。真需要转录时：小文件走代理 curl，model.bin 用 Python 断点续传 + 走代理。

## 四、自带脚本（scripts/）

skill 已内置两个参数化脚本，改好路径/参数直接跑：

| 脚本 | 作用 | 用法 |
|---|---|---|
| `scripts/01_probe.py` | 探帧定位字幕行 + 摸清视频结构 | `python 01_probe.py <视频路径>` |
| `scripts/02_extract.py` | 抽帧 + OCR 提字幕一步到位 | `python 02_extract.py <视频路径> [输出目录]` |

- 跑之前按 01_probe 的结果，改 `02_extract.py` 顶部的 `CROP_TOP/CROP_BOTTOM`。
- 运行 Python 用下方「环境速查」里的 .venv 解释器。
- 依赖包若缺失，按 Step 3 命令重装（走清华源）。

## 五、环境速查（本机 2026-09 实测可用）

- **系统已有 ffmpeg**：`C:/Users/Administrator/Downloads/ffmpeg-install/ffmpeg-9.0.1-essentials_build/bin/ffmpeg`（换机器先 `which ffmpeg` 确认）。
- **Python venv**：`C:\Users\Administrator\.trae-cn\skills\video-content-extraction\.venv\Scripts\python.exe`（Python 3.12.8，未开 system-site-packages）
  - 调用：`& "C:\Users\Administrator\.trae-cn\skills\video-content-extraction\.venv\Scripts\python.exe" scripts\01_probe.py <视频路径>`（或先 `.\.venv\Scripts\Activate.ps1`）
  - 已装：rapidocr-onnxruntime 1.2.3、**onnxruntime 1.20.1（1.30 段错误已降级）**、numpy 2.5.4、opencv-python-headless 5.0.0、pillow 13.0、imageio-ffmpeg 0.8.1（脚本 `import imageio_ffmpeg` 取 ffmpeg 路径，**必须装**）。
  - 创建：该基础解释器（`.codebase-cli\0.2.59\python`）**没有 venv 模块**，用 `python -m virtualenv --python <同路径> .venv` 创建。
- **pip**：同目录 `pip.exe`，一律加 `-i https://pypi.tuna.tsinghua.edu.cn/simple/`。
- **跑 OCR 必带**：`OMP_NUM_THREADS=1 KMP_DUPLICATE_LIB_OK=TRUE`（否则 onnxruntime 段错误）。
- **抽帧工作区**：任意自建目录，如 `C:/Users/Administrator/Desktop/视频拉片/frames/`。
- 读图路线不需要 Python：`ffmpeg 抽帧` → 直接 `Read` 图片即可。

## 六、产出物链条（本项目实际产出，供复用）

视频 → ①完整字幕修正版.md（带时间轴）→ ②剧情脉络 → ③欧美风分镜脚本.md → ④可视化 Storyboard.html → ⑤完整分镜脚本.docx（含每镜中文 AI 生图提示词 + 结尾钩子）→ ⑥ImageGen 实跑验证关键镜头。
- 分镜脚本 Word 用 python-docx 生成，蓝白商务风，提示词段落加浅蓝底纹。
- 生图走 ImageGen（约 5–10 积分/张），**批量前必须先列清单+积分预算让用户确认**。
