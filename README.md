# 幕析 MUXI

<p align="center">
  <img src="app/build/icon.png" width="120" alt="MUXI">
</p>

**短剧切片工具** —— 把一部短剧的分集 MP4,自动切成 20 条 2~5 分钟的成片切点,并直接生成可打开的**剪映草稿**。

> 私人仓库 · 全本地推理 · 0 API Token

## 它做什么

```
短剧分集 MP4(40~50 集,横/竖屏)
   │
   ▼
① 探测 ──────── ffprobe 逐集时长/分辨率/帧率
② OCR 字幕 ──── 2fps 裁带抽帧 + RapidOCR(串行,~1.2s/帧)
③ 合并 ──────── 跨集字幕时间线归并
④ 排条 ──────── 音频包络句界 + 约束求解(20 条 / 2~5 分钟 / 相邻重叠 ≤65%)
⑤ 终审 ──────── 04_validate(--audio):止点静音 ≥0.35s、不越下一句开口、唯一性…
⑥ 建稿 ──────── pyJianYingDraft 多时间线草稿(11.x)+ 8.9 legacy 单草稿拆分
⑦ 快照 ──────── 明文快照 + plan.tsv,改稿 = 整份重建
```

**硬约束全部机制化**:所有片段 `scale=1.0`、1 视频轨/0 音频轨/0 文本轨、结尾必须落在句尾(人声收口后 ≥0.35s 静音)、片尾按段数均分且相邻不重复、模板只叠正片不占字幕带。

## 界面(六页)

开始 → 导入(真探测 + 产线真跑)→ 理解(真台词表/候选卡)→ 剪辑(真切点表+真实片源播放)→ 片尾库(真目录导入)→ 设置(环境检测 / 草稿检查 / ffmpeg·Python 路径)。

## 真素材首跑(2026-11-09)

51 集横屏 1080p / 33.2 分钟:全链 87 分钟走通,OCR 3,986 帧,内存峰值 808MB,产线 0 API Token,抓获 7 个真缺陷并全部修复。

📊 数据报告:[docs/report-2026-11-09.html](docs/report-2026-11-09.html)(自包含单页,下载后浏览器打开)

## 快速开始

```powershell
cd app
# Electron 二进制走 npmmirror(国内)
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
pnpm install

# Python 产线环境(venv,锁版本)
..\tools\pyenv\.venv\Scripts\python.exe -m pip install -r requirements.txt   # 或按 01-启动说明 手动建

# 开发
pnpm electron:dev

# 打包(nsis 安装包 + 便携目录)
pnpm exec electron-builder --win
```

- ffmpeg/ffprobe:放 `tools\ffmpeg\bin\`(设置页也可手动指定)
- Python 产线:`tools\pyenv\.venv`(设置页可指定其他解释器)
- 剪映:草稿写入「全局设置→草稿位置」;8.9 会把打开保存过的草稿加密(设置页→草稿检查 可复核)

## 架构

```
app\electron          主进程:窗口 / IPC / ffprobe·ffmpeg 子进程 / Python 子进程
app\prototype         渲染层:React + Tailwind(zustand,六页,零假数据)
skills\muxi-pipeline  产线:探测 → OCR → 排条(auto_planner)→ 终审 → 建稿 → 快照
skills\jianying-editor  建稿内核(pyJianYingDraft vendor)+ 8.9 legacy 拆分
tools\ffmpeg\bin      ffmpeg / ffprobe(6.x,不依赖系统 PATH)
```

- 渲染层不读盘:所有本地能力走 `window.desktop.*`(IPC 白名单)
- 产线算法不重写:排条判据直接复用 `04_validate_plan.py` 的实测函数(零漂移)
- 主进程 ↔ Python:spec.json 输入 / result.json 输出 / stdout `PROGRESS` 行进度

## 测试

```
Python  139(排条判据/编排/模板抠图/legacy 拆分/无字幕回退)
Node    230(协议/契约/环境检测/编排服务/媒体协议/草稿巡检/窗口状态)
渲染层   38(换算/句分布/动效预设)
e2e     22(合成素材全链:抠图/注入/幂等/快照)
```

## 状态

| 里程碑 | 状态 |
|---|---|
| M1 最窄真链路 | ✅ |
| M2 换真数据(删演示) | ✅ |
| M3 模板接真素材 | ✅ |
| M4 打包收尾 | ✅ |
| 真素材验收 | ◐ 机制全通 · 时长收尾 1 项 |

私人项目,未设开源许可证。
