# 幕析 MUXI

<p align="center">
  <img src="app/build/icon.png" width="120" alt="MUXI">
</p>

**短剧切片工作台** —— 把一部短剧的分集 MP4,自动切成 20 条 2~5 分钟的成片切点,并直接生成可打开的**剪映草稿**。v2.0 起覆盖「打点 → 组合 → 出片 → 平台出包 → 回流 → 迭代」数据闭环。

> 私人仓库 · 全本地推理 · 0 API Token(LLM 可选)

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

## v2.0 新功能(2026-11-16)

| 模块 | 能力 |
|---|---|
| 钩子引擎 | 打点带 hook_type(冲突/悬念/反转/名场面/情绪)+ 0~100 强度;LLM 分类(无 key 规则兜底) |
| 三梯队输出 | 冲量 / 稳健 / 测试 自动分层;悬念卡点结尾;黄金 3 秒重剪 |
| 变体工厂 | 一条组合一键生成最多 12 个开头×结尾变体 |
| 数据驾驶舱 | 投放回流 / LLM 成本 / A/B 显著性 / 产线状态四卡一屏 |
| 平台出包 | 抖音/视频号/快手规格校验 + 标题话题模板 + 封面帧选择器 |
| 智能升级 | 四题材爆款结构库;评分权重随回流样本进化;多剧批量工厂 |
| 工程质量 | Playwright E2E 21 用例;240 行虚拟化;崩溃自愈;双主题对比度 ≥4.5:1;自动更新提示 |

双主题(经典琥珀 / 深海蓝)截图与设计审计:[docs/reports/v2-final/](docs/reports/v2-final/) · 更新日志:[CHANGELOG-v0.1.0.md](docs/reports/v2-final/CHANGELOG-v0.1.0.md)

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
Python  297(排条判据/编排/模板抠图/legacy 拆分/无字幕回退/钩子链/结构库/评分模型/A/B)
Node    414(协议/契约/环境检测/编排服务/媒体协议/草稿巡检/窗口状态/更新服务)
渲染层   363(store/选择器/换算/动效/对比度审计)
e2e     21(Playwright:启动/新建/打点撤销/导出/性能/键盘/崩溃恢复)
```

## 状态

| 里程碑 | 状态 |
|---|---|
| M1 最窄真链路 | ✅ |
| M2 换真数据(删演示) | ✅ |
| M3 模板接真素材 | ✅ |
| M4 打包收尾 | ✅ |
| 真素材验收 | ✅ 2026-11-09 全链走通 |
| v2.0(34 任务) | ✅ 2026-11-16 全勾,发布 v0.1.0 |

私人项目,未设开源许可证。
