---
name: jianying-editor
description: 剪映 (JianYing) AI自动化剪辑的高级封装 API。支持录屏、素材导入、字幕生成、Web 动效合成、按切点表批量生成多时间线草稿及草稿自查。当用户要按切点表建一个草稿的多条时间线、处理已加密草稿或做草稿结构自查时使用。
version: 1.1.0
metadata:
  openclaw:
    requires:
      env:
        - JY_SKILL_ROOT
      bins:
        - python3
        - ffmpeg
    primaryEnv: JY_SKILL_ROOT
    emoji: "🎬"
    homepage: https://github.com/isYangs/jianying-editor-skill
---

# JianYing Editor Skill

Use this skill when the user wants to automate video editing, generate drafts, or manipulate media assets in JianYing Pro.

Agent execution playbook: [docs/agent-playbook.md](docs/agent-playbook.md)
Minimal command SOP: [docs/minimal-command-sop.md](docs/minimal-command-sop.md)
Draft inspector CLI:
`python <SKILL_ROOT>/scripts/draft_inspector.py list --limit 20`
`python <SKILL_ROOT>/scripts/draft_inspector.py summary --name "DraftName"`
`python <SKILL_ROOT>/scripts/draft_inspector.py show --name "DraftName" --kind content --json`
For generic editing requests, always follow the "Quick Edit Runtime Template" and "Acceptance Checklist" in that playbook.

## 🚨 重要开发原则 (CRITICAL DEVELOPER RULES)
1.  **脚本位置**：**禁止在 Skill 内部目录创建剪辑脚本**。所有的剪辑逻辑实现代码（`.py` 脚本）必须存放在用户当前项目的**根目录**（或子目录，如 `scripts/`），以保持 Skill 库的纯净和可移植性。
2.  **配乐选择**：
    - **简单演示使用默认音乐**。实际项目，应优先检索并推荐 `data/cloud_music_library.csv` 中的相关曲目，或根据视频主题（如“科技”、“温暖”）进行关键词过滤。
    - 询问用户：“我发现了几首符合主题的云端音乐，要不要试试？（如：`Illuminate` - 科技感）”。

##  规则指南 (Rules)

Read the individual rule files for specific tasks and constraints:

- [rules/setup.md](rules/setup.md) - **Mandatory** initialization code for all scripts.
- [rules/core.md](rules/core.md) - Core operations: Saving, Exporting, and Draft management.
- [rules/cli.md](rules/cli.md) - CLI contracts and machine-readable output conventions.
- [rules/media.md](rules/media.md) - Importing assets & **AI Video Analysis Optimization (30m/360p)**.
- [rules/text.md](rules/text.md) - Adding Subtitles, Text, and Captions.
- [rules/keyframes.md](rules/keyframes.md) - **Advanced**: Adding Keyframe animations.
- [rules/effects.md](rules/effects.md) - Searching for and applying Filters, Effects, and Transitions.
- [rules/recording.md](rules/recording.md) - **New**: Screen Recording & Smart Zoom automation.
- [rules/web-vfx.md](rules/web-vfx.md) - Advanced: Web-to-Video generation.
- [rules/generative.md](rules/generative.md) - Chain of Thought for generative editing.
- [rules/audio-voice.md](rules/audio-voice.md) - **New**: TTS Voiceover & BGM sourcing.
- [references/multitimeline.md](references/multitimeline.md) - **New**: 切点表 → 一个草稿 N 条时间线（真实结构 / 密文约束 / 分辨率对齐 / 模板叠加 / 自查清单）

## 🎯 Agent Quick Routing

- 云端视频 + 云端音乐：`rules/media.md` + `rules/audio-voice.md` -> `examples/cloud_video_music_tts_demo.py`
- 旁白与字幕对齐：`rules/text.md` + `rules/audio-voice.md` -> `examples/cloud_video_music_tts_demo.py`
- 剪映深度思考写稿 + 曼波讲故事 1.2x + 时间线：`project.add_ai_voiceover(...)` -> `rules/audio-voice.md`
- 录屏与智能变焦：`rules/recording.md` -> `tools/recording/recorder.py` (Windows) / `tools/recording/macos_recorder.py` (macOS)
- 批量导出/无头导出：`rules/core.md` + `rules/cli.md` -> `examples/robust_auto_export.py`
- 影视解说生成：`rules/generative.md` -> `scripts/movie_commentary_builder.py`
- 切点表 → 一个草稿 N 条时间线：`references/multitimeline.md` -> `scripts/multitimeline_builder.py`
- 锁定版模板叠加（烧死元素，不是文本层）：`references/multitimeline.md` §9（builder 不生成 Overlay 轨，build 后二次注入）

## 📖 经典示例 (Examples)

Refer to these for complete workflows:
- [examples/my_first_vlog.py](examples/my_first_vlog.py) - A complete vlog creation demo with background music and animated text.
- [examples/simple_clip_demo.py](examples/simple_clip_demo.py) - Quick-start tutorial for basic cutting and track management.
- [examples/compound_clip_demo.py](examples/compound_clip_demo.py) - **New**: Professional nested project (Compound Clip) automation.
- [examples/cloud_video_music_tts_demo.py](examples/cloud_video_music_tts_demo.py) - Cloud video + cloud BGM + TTS/subtitle alignment.
- [examples/web_to_video_intro_demo.py](examples/web_to_video_intro_demo.py) - Web-to-Video intro demo (HTML animation -> timeline clip).
- [examples/robust_auto_export.py](examples/robust_auto_export.py) - Stable export workflow and failure handling.
- [examples/auto_exposure_align_demo.py](examples/auto_exposure_align_demo.py) - CV-assisted exposure alignment workflow.
- [examples/video_transcribe_and_match.py](examples/video_transcribe_and_match.py) - **Advanced**: AI-driven workflow (Transcribe Video -> Match B-Roll via AI semantics -> Assemble Draft).

## 🧠 提示词与集成工具 (Prompts & Integrated Tools)

Use these templates and scripts for complex tasks:
- **Asset Search**: Find filters, transitions, and animations by Chinese/English name:
  ```bash
  python <SKILL_ROOT>/scripts/asset_search.py "复古" -c filters
  ```
- **Movie Commentary Builder**: Generate 60s commentary videos from a storyboard JSON:
  ```bash
  python <SKILL_ROOT>/scripts/movie_commentary_builder.py --video "video.mp4" --json "storyboard.json"
  ```
- **Sync Native Assets**: Import your favorited/played BGM from JianYing App to the Skill:
  ```bash
  python <SKILL_ROOT>/scripts/sync_jy_assets.py
  ```
- **README to Tutorial**: Convert a project's README.md into a full installation tutorial video script:
  - Read prompt: `prompts/readme_to_tutorial.md`
  - Inject content into `{{README_CONTENT}}` variable
- **Screen Recorder & Smart Zoom**: Record your screen and auto-apply zoom keyframes:
  ```bash
  python <SKILL_ROOT>/tools/recording/recorder.py
  # Or apply zoom to existing video:
  python <SKILL_ROOT>/scripts/jy_wrapper.py apply-zoom --name "Project" --video "v.mp4" --json "e.json"
  ```
- **Auto Exporter**: Headless export of a draft to MP4/SRT:
  ```bash
  python <SKILL_ROOT>/scripts/auto_exporter.py "DraftName" "output.mp4" --res 1080 --fps 60
  # For SRT only:
  python <SKILL_ROOT>/scripts/jy_wrapper.py export-srt --name "DraftName"
  ```
- **Template Clone & Replacer**: 安全克隆模板并批量替换物料 (防止损坏原模板):
  ```bash
  # 克隆模板生成新项目
  python <SKILL_ROOT>/scripts/jy_wrapper.py clone --template "酒店模板" --name "客户A_副本"
  ```
- **API Validator**: Run a quick diagnostic of your environment:
  ```bash
  python <SKILL_ROOT>/scripts/api_validator.py
  ```

## 🚀 快速开始示例

```python
import os
import sys

# 1. 环境初始化 (必须同步到脚本开头)
current_dir = os.path.dirname(os.path.abspath(__file__))
env_root = os.getenv("JY_SKILL_ROOT", "").strip()
# 探测 Skill 路径 (支持 Antigravity, Trae, Claude 等)
skill_root = next((p for p in [
    env_root,
    os.path.join(current_dir, ".agent", "skills", "jianying-editor"),
    os.path.join(current_dir, ".trae", "skills", "jianying-editor"),
    os.path.join(current_dir, ".claude", "skills", "jianying-editor"),
    os.path.join(current_dir, "skills", "jianying-editor"),
    os.path.abspath(".agent/skills/jianying-editor"),
    os.path.abspath(".trae/skills/jianying-editor"),
    os.path.abspath(".claude/skills/jianying-editor"),
    os.path.dirname(current_dir) # 如果在 examples/ 目录下
] if p and os.path.exists(os.path.join(p, "scripts", "jy_wrapper.py"))), None)

if not skill_root: raise ImportError("Could not find jianying-editor skill root.")
sys.path.insert(0, os.path.join(skill_root, "scripts"))
from jy_wrapper import JyProject

if __name__ == "__main__":
    project = JyProject("My Video Project")
    assets_dir = os.path.join(skill_root, "assets")

    # 2. 导入视频与配乐
    project.add_media_safe(os.path.join(assets_dir, "video.mp4"), "0s")
    project.add_media_safe(os.path.join(assets_dir, "audio.mp3"), "0s", track_name="Audio")

    # 3. 添加带动画的标题
    project.add_text_simple("剪映自动化开启", start_time="1s", duration="3s", anim_in="复古打字机")

    project.save()
```

## 🛠️ 初始化与项目规范 (Initialization & Project Rules)

在初始化 `JyProject` 时，请务必根据主视频素材的比例设置分辨率。**默认值为横屏 (1920x1080)**。

### 🚨 脚本存放位置规范
**禁止在 Skill 安装目录下创建你的业务剪辑脚本**。
- **正确做法**：将你的剪辑 Python 脚本放在项目的根目录。
- **原因**：Skill 目录应该只包含工具集源码，便于后续 `git pull` 升级。业务代码混入会导致版本管理混乱。

## 🖥️ 本机运行环境（Trae 安装备注）

- Python 解释器（系统无 `python` 命令，必须写全路径）：
  `C:\Users\Administrator\.codebase-cli\0.2.59\python\python.exe`（3.12.8）
- 第三方依赖目录（已安装 requirements.txt 全部包，通过 site-packages 的 `jianying_editor_deps.pth` 挂载）：
  `C:\Users\Administrator\venvs\jianying-editor\lib`
- 运行任何脚本前必须设置环境变量：
  `JY_SKILL_ROOT=C:\Users\Administrator\.trae-cn\skills\jianying-editor`
- 剪映草稿根目录（用户在剪映「全局设置 → 草稿」中自定义，已确认存在）：
  `D:\草稿\JianyingPro Drafts`
  （脚本默认已指向该目录；如换机器或换路径，请设 `JY_DRAFT_ROOT` 覆盖，优先级高于其它变量）
- 抽帧/时长探测依赖 ffmpeg/ffprobe：
  `C:\Users\Administrator\Downloads\ffmpeg-install\ffmpeg-9.0.1-essentials_build\bin`
- 已知上游缺陷：`scripts/jy_wrapper.py` 的 `export_video()` 在 Windows 分支为空（原文件直接语法错误、无法 import），本地已最小修复为返回 `not_implemented`。Windows 导出请改用 `scripts/auto_exporter.py <草稿名> <输出.mp4>`。

## 🎞️ 多时间线草稿（切点表 → N 条时间线）

一个草稿里放 N 条时间线，每条 = 可选前贴 + 连续正片 + 整段片尾。完整结构、实测数值与
自查清单见 [references/multitimeline.md](references/multitimeline.md)；spec 样例见
[assets/multitimeline_spec.example.json](assets/multitimeline_spec.example.json)。

切点表写成 spec JSON（`drafts_root / source_dir / ending_dir / rows` 必填），然后：

```bash
python <SKILL_ROOT>/scripts/multitimeline_builder.py plan   --spec spec.json   # 只读预估
python <SKILL_ROOT>/scripts/multitimeline_builder.py build  --spec spec.json   # 生成 + 自动自查
python <SKILL_ROOT>/scripts/multitimeline_builder.py verify --spec spec.json   # 只读复检
```

```bash
python "<SKILL_ROOT>/scripts/multitimeline_builder.py" build --spec "spec.json" \
  --drafts-root "D:\草稿\JianyingPro Drafts" --fps 60
```

必读硬约束：

1. 草稿根 `D:\草稿\JianyingPro Drafts\`（`JY_DRAFT_ROOT` 可覆盖），`JY_SKILL_ROOT` 必设；
   路径含空格必须引号。
2. 多时间线 = `Timelines/project.json` + `timeline_layout.json` + `Timelines/<大写UUID v4>/draft_content.json`；
   根 `draft_content.json` 必须与主时间线**字节一致**，两份清单 id 集合完全一致，id 全大写。
3. 只能写明文草稿。剪映 11.7 保存后 content 变 AES 密文，脚本无法注入；对已加密草稿唯一正确
   动作是**重建新草稿**（旧的重命名备份，脚本从不删除用户草稿）。
4. 主轨游标用整数微秒（实际写入片段末端），避免 float 秒累加的 1µs 级重叠；音频逐段抽取到独立
   音轨并补静音，否则 AAC 延迟导致音轨比视频短。
5. 画布与素材尺寸不一致时按 `fit.base_height` 等比放大（1080×1882 → `1920/1882=1.020191`），
   片尾保持 1.0；硬切、不生成转场；`texts: []` 即零文本层。
6. 锁定版模板叠加（剧名 / 平台标 / 免责声明）见 [references/multitimeline.md §9](references/multitimeline.md)：
   独立 `Overlay` 视频轨，只覆盖正片 `0 → 片尾段起点`，**片尾不加模板**；锁定版不能做成文本层。
   叠加后轨数为 2（主轨 + Overlay），其余结构断言不变。

交付只给：N 行表（时间线号/时长/段数/片尾衔接点/偏差）、总容量、分辨率对齐做法、自查布尔结论，
以及需要人工肉眼确认的项。不要导出、不要额外生成报告文件。
