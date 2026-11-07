# 字幕还原（2fps 抽帧 + RapidOCR + 合并）

烧录硬字幕无法直接提 srt，只能抽帧 OCR。本剧 39 个文件、26:52，实测结果 **1118 段字幕**。

## 1. 先定位字幕带（不要盲猜 crop）

用 `video-content-extraction/scripts/01_probe.py` 或自己抽 2–3 帧看：

```powershell
& $FF -y -v error -ss 10 -i src.mp4 -frames:v 1 probe.png
```

- 本剧 1080×1882 竖屏，字幕压在画面偏下，中心 y≈1291 ⇒ `crop=1080:260:0:1200`。
- 横屏实测 `crop=1920:200:0:870`（1920×1080，字幕带在画面下部）；换剧必须重新抽帧定位，不要套用。
- 字幕带错了的典型现象：OCR 返回 0 条，或只识别到人名/标题。
- 部分帧本来就没字幕（空镜、反应镜头），OCR 空返回属正常，不要据此调参数。

## 2. 为什么必须 2fps

1fps 会整句漏掉（实测漏"你一定要收留他们""会上门求助"这类短句）。2fps = 每 0.5s 一帧，一句字幕至少命中 2 帧；再用"连续同文合并"还原成段。

## 3. 环境（复用 video-content-extraction，不新建 venv）

```powershell
$VP = "C:\Users\Administrator\.trae-cn\skills\video-content-extraction\.venv\Scripts\python.exe"
$env:OMP_NUM_THREADS="1"; $env:KMP_DUPLICATE_LIB_OK="TRUE"
```

- 缺这两个变量：`import onnxruntime` 直接段错误（exit 139）。
- onnxruntime 必须是 **1.20.1**（1.30 纯 import 就崩）。

## 4. OCR 提速（0.95s/帧 → 0.05–0.13s/帧，约 10 倍）

改 `C:\Users\Administrator\.trae-cn\skills\video-content-extraction\.venv\Lib\site-packages\rapidocr_onnxruntime\config.yaml`：

```yaml
use_angle_cls: false          # 字幕是横排，不需要方向分类
limit_side_len: 960           # 原 736
limit_type: max               # 原 min —— min 会把 1080×260 放大到 3057×736，单帧 0.95s
```

> 这是**共享 venv** 的配置。改前记下原值；本 skill 不再重复修改，只在这里记录结论。

## 5. 并行踩坑（本机真实发生）

> ⚠ **1108 起口径：默认彻底串行单进程**。下表"双前台进程"是早期应急手段，已不推荐；
> 只有确认机器空闲时才可临时用 2 路，跑完立即恢复串行。ffmpeg 抽帧与 OCR 也不要同时开多路，
> 实测会把 CPU/内存打满、机器卡死。

| 现象 | 原因 | 解法 |
|---|---|---|
| `Start-Process -NoNewWindow -RedirectStandardOutput` 启的 worker 全空日志、进程消失 | Shell 调用结束时清理进程树 | 改成**同一消息里发两条前台 Shell 调用**（`--part 0 --parts 2` / `--part 1 --parts 2`，timeout 600000） |
| 后台任务里 `ocr_part0.txt` 始终 0 字节，part3–5 有内容 | 写入静默丢失，未定位 | 跑之前清空 `ocr_part*.txt`，先单进程跑 1 个文件验证（写 20 行左右）再上双进程 |
| 抽帧目录残留 | 换参数重跑 | 每个文件 OCR 完 `shutil.rmtree`，脚本已内置 |

## 6. 合并规则（写死在 `03_merge_ocr.py`）

1. 按（文件号, 时间）排序；
2. 同文件相邻文本相同 → 同一段；间隔 **≤1.0s** 继续延长，>1.0s 另起一段；
3. 每段首尾各外扩 **0.25s**，不越过文件边界；
4. 输出 `timeline.txt`（文件内相对秒，带 `=== 文件 N.mp4 (时长, 累计起点) ===` 头）+ `subs_abs.tsv`（绝对秒）。

参数别乱改：merge_gap 调大 → 跨句粘在一起；调小 → 一句拆成 3 段，切点会切在字中间。

## 7. OCR 错字修正清单（本剧实测，逐条替换后再梳理剧情）

| OCR 输出 | 正确 | 说明 |
|---|---|---|
| 陡走了 | 走了 | 多字 |
| 法陪 | 去陪 | 谐音 |
| 罗数 | 岁数 | 谐音 |
| 项自 | 项目 | 形近 |
| 册删 | 已删 | 形近 |
| 膜着脸 | 抹着脸 | 形近 |
| 联搁 | 耽搁 | 谐音 |
| 谣丽 | （网暴文案开头，无实义） | 人名误识，按上下文删除 |
| 策师 | 策划师 | 漏字 |

人名一律以正片台词为准，先核对再统一：**魏佳（女主）/ 邵志刚（新郎）/ 马贵香（婆婆）/ 张玉芬（大嫂，台词多作"玉芬"）/ 罗莉 / 陶律师 / 杜总 / 顾女士 / 何经理 / 表姨 / 老孙**。

## 8. 质量抽查（必做）

从 `timeline.txt` 随机抽 5 个时间点，用 ffmpeg 截该秒画面 Read 读图，核对：
- 该秒是否真有这句字幕；
- 时间码是否偏移（偏移 >0.5s 说明 fps 或合并参数错了）。

## 9. 输出样例

```
=== 文件 19.mp4 (35.40, 800.70) ===
[0.0-1.5] 这里9月18是不是你去年生日
[24.9-26.4] 3860元母婴护理中心
[27.4-28.9] 刷的我的副卡
[30.6-31.8] 嫂子那晚不舒服
[31.6-32.7] 我陪她检查
```

## 10. 非中文剧：绕过 `has_cjk`

`02_ocr_dir.py` 默认只保留含中文的 OCR 行（`has_cjk`），英文/数字/拼音台词会被**全部过滤**，
表现为整剧 `timeline.txt` 只有 0 行或零星几条。英文剧加 `--allow-latin`：

```powershell
& $VP scripts\02_ocr_dir.py --dir "D:\原素材\...\英文剧" --work "$env:TEMP\sd1108en" --crop "1920:200:0:870" --fps 2 --allow-latin
```

`03_merge_ocr.py` 的同文合并逻辑与语言无关，合并后照常用 `subs_abs.tsv`；英文台词进
`plan.tsv` 的 `open` / `endq` 列时保持原文，不要机翻后再判唯一性。
