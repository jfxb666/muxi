# 多时间线草稿（切点表 → 一个草稿 N 条时间线）

本文件是 `scripts/multitimeline_builder.py` 的配套说明，全部数值与结构来自剪映 11.7 实测，
不是推测。脚本只生成明文草稿，不导出、不打开剪映、不操作界面。

## 1. 草稿根与路径

| 项 | 值 | 说明 |
|---|---|---|
| 草稿根 | `D:\草稿\JianyingPro Drafts\` | 剪映「全局设置 → 草稿」自定义目录 |
| 根覆盖 | `JY_DRAFT_ROOT` | 优先级高于 spec 内 `drafts_root`；也可用 `--drafts-root` |
| skill 根 | `JY_SKILL_ROOT` | **必设**：`C:\Users\Administrator\.trae-cn\skills\jianying-editor` |
| 素材 | `D:\原素材\<日期>\<剧名>\<n>.mp4` | spec 的 `source_dir` + `source_pattern` |
| 片尾 | `D:\片尾\片尾\竖屏片尾 (n).mp4` | spec 的 `ending_dir` + `ending_pattern`；整段追加 |
| 中间产物 | spec 的 `stage_root` | 每条时间线先在这里单独生成，组装后默认删除 |

- 路径含空格（`JianyingPro Drafts`）时，命令行一律加引号。
- Python 解释器（系统无 `python` 命令，必须写全路径）：
  `C:\Users\Administrator\.codebase-cli\0.2.59\python\python.exe`
- ffmpeg：`C:\Users\Administrator\Downloads\ffmpeg-install\ffmpeg-9.0.1-essentials_build\bin\ffmpeg.exe`
  （可用 `FFMPEG_BIN` 覆盖。草稿不生成独立音频轨，也不再抽 `.m4a` 缓存）。

## 2. 多时间线真实结构

```
<草稿>/
├── draft_content.json            # 必须与主时间线 content 字节一致（sha256 相同）
├── draft_meta_info.json
├── draft_settings / draft.extra / attachment_pc_common.json
├── draft_cover.jpg / draft_virtual_store.json / key_value.json
├── timeline_layout.json          # activeTimeline + dockItems
└── Timelines/
    ├── project.json              # main_timeline_id + timelines 数组
    └── <大写UUID v4>/
        ├── draft_content.json    # 该时间线内容，content.id == 目录名
        ├── attachment_editing.json
        ├── attachment_pc_common.json
        └── common_attachment/
```

`Timelines/project.json`：

```json
{
  "config": {"color_space": 0, "hdr_vivid": false, "mixed_track_mode_on": false,
             "render_index_track_mode_on": false, "use_float_render": false},
  "create_time": 1793774496000000,
  "id": "<主时间线 UUID>",
  "main_timeline_id": "<主时间线 UUID>",
  "timelines": [
    {"create_time": 1793774496000000, "id": "<UUID>", "is_marked_delete": false,
     "name": "时间线01", "update_time": 1793774496000000}
  ],
  "update_time": 1793774496000000,
  "version": 0
}
```

`timeline_layout.json`：

```json
{
  "activeTimeline": "<主时间线 UUID>",
  "dockItems": [{"dockIndex": 0, "ratio": 1,
                 "timelineIds": ["<UUID>", "..."],
                 "timelineNames": ["时间线01", "..."]}],
  "layoutOrientation": 1
}
```

硬性规则（脚本 `verify` 逐条校验）：

1. UUID 必须是大写 v4（`8-4-4-4-12`），大小写不一致剪映会丢标签页。
2. `content.id` 与所在目录名一致；主时间线 content 的 `id` 也等于 `main_timeline_id`。
3. 根 `draft_content.json` = 主时间线 content 的字节拷贝（不能是另一份序列化结果）。
4. `project.json` 的 `timelines` id 集合与 `timeline_layout.json` 的 `dockItems[0].timelineIds`
   必须完全一致，数量也要等于切点表行数。
5. `main_timeline_id` 与 `activeTimeline` 都指向时间线01。
6. `create_time/update_time` 用微秒级时间戳（`int(time.time()) * 1e6`），每条 +1s 递增。
7. 时间线目录下的附件（`attachment_editing.json` / `attachment_pc_common.json` /
   `common_attachment/`）从主时间线目录复制；`common_attachment/attachment_id_mapping.json` 要删掉。

## 3. 明文 / 密文硬约束（最重要）

- 脚本只能操作**明文** content：文件首字符是 `{`。`verify` 用这个判据，不依赖扩展名。
- 剪映 11.7 打开并保存后，`draft_content.json` 变成 AES 密文（实测：时间线02 空壳
  1172 B 密文），**脚本无法再注入**；强行写会损坏项目。
- 明文窗口只有「脚本产出 → 用户首次打开」这一段；用户首次打开并保存时剪映会二次加密，
  之后任何修改都只能**整份重建**，不能局部改。
- 因此产线固定为：

  ```
  脚本生成明文草稿  →  用户剪映打开（首次加密）  →  之后只读不改
  ```

- 对已加密草稿的唯一正确动作：**重建新草稿**。旧草稿先整体重命名备份（`_bak_<名称>_<时间戳>`），
  自查通过后再由用户决定是否删除。脚本永不删除用户草稿。
- 剪映会在草稿目录生成 `.backup/`、`*.load.bak`（加载前明文）、`*.close.bak`（关闭后密文）、
  `template-2.tmp`；一次性构建完成后这些都不是我们需要的产物。

## 3b. 缩放规则：全片 100%（硬规则）

> **用户长期规则（2026-11 起）：草稿里所有视频片段（含片尾）`clip.scale` 必须严格 `1.0`、`clip.transform` 必须 `(0, 0)`。禁止 `1.5 / 2.25 / 0.667 / 1.02` 等任何非 1.0 缩放值。**

### 判定依据：100% = 原生像素 1:1（不是「适应画布」）

1. **库注释**：`pyJianYingDraft` 的 `ClipSettings` 默认 `scale=1.0`、`transform=(0,0)`，注释写明「1.0 为不缩放」（`vendor/pyJianYingDraft/segment.py`）。缩放是叠在素材原始像素上的乘数，画布不会自动适配素材。
2. **溢出裁切实测**：1922×1080 素材配 1920×1080 画布、`scale=1.0` 时会横向溢出 2px 并被居中裁掉 1px；若是「适应画布」则不会溢出。
3. **实测 scale 集合**：混档素材（720p 正片 + 480p 正片 + 1080p 片尾）在 1280×720 画布下，构建期 verify 记录到 `{0.667, 1.0, 1.5}`。只有与画布同尺寸的素材才是 1.0 满屏，其余必须缩放，证明 1.0 不是等比适配。

结论：要全片 1.0 且满屏、无黑边、无裁切，**画布必须等于所有素材的原生分辨率**。

### 混档素材标准做法（唯一正确路径）

1. **定画布**：取素材主流原生分辨率（如 1280×720@30）。画布只由 spec 的 `canvas` 决定，不由素材或缩放值反推。
2. **建副本目录**：在剧素材目录下建 `_norm<宽x高>\`（片尾用 `_norm<宽x高>_ends\`），只处理被切点实际引用到的集。
3. **一次性归一化转码**：`libx264 / CRF ≤18 / preset medium / yuv420p / -vf scale=W:H:flags=lanczos,setsar=1 / -c:a copy`（原音频直通）。
4. **校验**：ffprobe 确认副本 `W×H` 与画布一致、视频流时长与原片差 ≤0.05s（实测 0.000s），切点无需换算；**原素材不改、不删、不移动**。
5. **建稿引用副本**：spec 的 `source_dir` / `ending_dir` 指向 `_norm*` 目录，`fit: {}`；落盘全部 `scale=1.0`、`transform=(0,0)`。
6. **验收**：画布 N/N 一致、全部视频片段 scale 严格 1.0、transform (0,0)、源片越界 0、满屏无黑边无裁切。

### 违规路径（默认关闭）

`fit.per_clip`（按源片高度缩放）、`fit.ending_scale`（片尾缩到画布高）、`fit.base_height`、`fit.scale` 都属于显式违规配置：加载 spec 时打印醒目 `[WARN][违反用户规则]`，`build_timeline` 仍强制写 1.0/(0,0) 不采纳这些值，`verify` 必然判失败（任何一段 scale≠1.0 直接 exit 非 0）。**不要用它们替代归一化。**

## 4. 参数化 builder 要点

| 参数 | spec 字段 | 说明 |
|---|---|---|
| 画布 | `canvas.width/height` | 取素材主流原生分辨率（如 1280×720 横屏 / 1080×1920 竖屏）；只由 spec 决定，不由素材或缩放反推 |
| fps | `fps` | 30 / 60 可切（`--fps` 覆盖）；实测两种都可用 |
| 前贴 | `preroll` | 同一文件两段：`in_s → cut_s → out_s`，放外层=所有行共用，放行内=仅该行 |
| 正片 | `rows[].start/end` | `{file, at_s}`；跨文件时中间文件整段导入，不做裁剪 |
| 片尾 | `rows[].ending` | 整段追加（source 0 + 全长），接主轨末端，**不裁剪** |
| 缩放 | `fit: {}`（默认，唯一合规值） | 落盘恒为 `scale=1.0`、`transform=(0,0)`；`per_clip/ending_scale/base_height/scale` 已默认关闭且 verify 必失败 |
| 原声 | 无开关（硬规则） | **音频随视频片段走**：视频片段保留自身音频，不静音、不分离音轨；时间线音频轨 0 条 |
| 转场 | 无 | 硬切，不生成转场 |
| 文本 | `texts` | 空 = 零文本轨（保留原片烧死字幕）；见第 5 节 |

缩放落盘细节：

- `build_timeline` 对每个视频片段（含片尾）无条件写
  `ClipSettings(scale_x=1.0, scale_y=1.0, transform_x=0.0, transform_y=0.0)`，不读 `fit`、不做任何乘算。
- 画布只取 spec 的 `canvas`，保存后强制回写 `canvas_config`，不由首个素材或缩放值反推。
- 混档素材一律先按 §3b 做 `_norm<宽x高>` 副本；不要用 `fit` 硬凑满屏。

时间轴细节：

- 主轨游标用**整数微秒**，取「片段实际写入的 `target_timerange.start + duration`」，
  不用 float 秒累加。原因：`safe_tim(float)` 会 `int(秒*1e6)` 截断，逐段累加会攒出
  1µs 级重叠（实测 tl15：`266435999` vs `266436000`，直接 `SegmentOverlap` 报错）。
- 音频随视频片段走：视频轨上每个片段自带原声，**不额外生成独立音频轨**，
  因此时间线只有 1 条视频轨、0 条音频轨，也就不存在音频轨空隙/重叠问题。
  （唯一例外：启用锁定版模板叠加时多 1 条 `Overlay` 视频轨、0 音频轨，见第 9 节。）

## 5. 可选文本层（本次产线为 0 层）

默认 `texts: []`，即**零文本轨**，保留原片烧死字幕。

> ⚠ **纠正（1108 实测）**：锁定版模板不是文本层。剧名、平台标（「热播短剧」/「热播漫剧」）、红章、
> 免责声明在锁定版里是**烧死在画面内的固定元素**，不能做成可编辑文本；只有**可编辑版**才是文本层。
> 锁定版一律按第 9 节做图像叠加。本节 preset（`badge` / `disclaimer` / `title`）只适用于可编辑文本版，
> 不要拿它复刻锁定版。

需要叠加可编辑文本时按下面实测值：

| preset | 位置（1080×1920） | 字号 | 颜色 / 描边 | 作用域 |
|---|---|---|---|---|
| `hook_bottom` | 居中，顶边 75.4% | 65px | `#FFE24A`，黑描边 5px | 每条 3s 黄字钩子 |
| `hook_top` | 居中，顶边 9% | 65px | 同上 | 顶部款钩子 |
| `title` | 居中，顶边 88% | 44.6px | 白字，黑描边 2px，宽上限 700px | 剧名标题（避开平台 UI） |
| `badge` | 右上 x=86.5% y=1.7% | 48px | 金字 `#FFD700` + 深红底 `#901810` | 角标「热播漫剧」 |
| `location` | 左上 x=8.6% y=6.7% | 100px | 白字黑边 | 地点标签 |
| `disclaimer` | 左 x=2.5% y=29%，竖排 | 47px | 白字黑边 | 免责声明 |
| `ai_label` | 居中 96% | 36px | 白字 | AI 标注 |
| `subtitle` | 居中，顶边 66% | 63px | 白字黑边 4px | 与烧死字幕冲突，一般不用 |

换算（1080×1920 实测经验值，样式 `size` 不是像素）：
`size_units = px / 6.0`，`stroke_width = px * 10`（`width=40 ≈ 4px`）。

每个 preset 走独立文本轨（`Text_<preset>`），同刻多条文本不会 `SegmentOverlap`。
文本层是否启用随项目决定，写进 spec 的 `texts` 或某一行 `row.texts` 即可。

## 6. 自查清单（脚本化，逐条布尔输出）

`build` 结束后自动跑；也可单独 `verify` 只读复跑。

结构项：

- [ ] `root_equals_main`：根 content 与主时间线 content sha256 相同
- [ ] `ids_set_consistent`：两份清单 id 集合一致
- [ ] `ids_uppercase`：所有 id 大写
- [ ] `timeline_dirs_match_manifest`：`Timelines/` 下 uuid 目录与清单一一对应
- [ ] `main_timeline_id_ok` / `active_timeline_ok`：均为主时间线
- [ ] `all_plaintext`：全部 content 仍是明文（未被剪映加密）
- [ ] `timeline_count_ok`：时间线条数 == 切点表行数

每条时间线：

- [ ] 时长与预期偏差 ≤ 1.5s
- [ ] 段数（片段个数）与切点表展开一致
- [ ] 片尾衔接点 = 主轨末端，片尾 source 起点 0、全长不裁剪
- [ ] 视频轨零空隙、零重叠（整数微秒判定）
- [ ] **音频轨段数为 0**（`audio_tracks_zero`；音频随视频片段走，出现独立音频轨即 FAIL）
- [ ] 文本轨数 = 配置的层数（默认 0）
- [ ] 画布与 fps 与 spec 一致
- [ ] 全部视频片段（含片尾）scale 严格 1.0、transform (0,0)：`scale_violations` / `transform_violations` 为空，`scale_values == [1.0]`

启用模板叠加时（第 9 节）附加断言：

- [ ] `track_count == 2`：`VideoTrack` 1 条 + `Overlay` 1 条
- [ ] Overlay 轨恰 1 条、叠加片段恰 1 个
- [ ] 叠加 `target_timerange.start == 0`，止点精确等于片尾段起点
- [ ] 时间线总 `duration` 与注入前完全一致
- [ ] 主轨每个片段的 `material_id` / `target_timerange` / `source_timerange` / `scale` / `transform`
      与注入前基线逐项一致
- [ ] `materials.audios == 0`、音频轨 0、文本轨 0
- [ ] 根 `draft_content.json` 与主时间线 content 字节一致（sha256 / MD5 同值）

## 7. 交付格式

回复用户时只给这几样，不导出、不生成额外报告文件：

1. N 行表（默认 15，1108 批量为 20）：`时间线号 | 时长 | 段数 | 片尾衔接点 | 偏差`（`verify` 直接打印）
2. 总容量（总时长/分钟）
3. 归一化做法（画布尺寸、`_norm<宽x高>` 副本目录、转码参数、时长校验结果）
4. 自查结论（PASS/FAIL 布尔项汇总）
5. 需要用户打开剪映肉眼确认的点（见下）

## 8. 命名规范

- 草稿名：`<日期>-<剧名>-原创-<简称>`，例：`1105-领证当晚，婆家盯上了我的四套房-原创-达`
- 时间线名：1108 批量产线实测为 `-1 … -20`（`spec.timeline_name_pattern: "-{n}"`）；
  早期草稿还用过 `时间线01 …` 和 `<草稿名>-1 …` 两种写法，均以 spec 为准
- 时间线数必须 == 切点表行数：实测曾有 20 行草稿出现 21 条时间线（多出 `时间线21`），
  `timeline_count_ok` 必须拦住
- 时间线序号与切点表行号一一对应：第 i 行 → 第 i 条时间线（`-{i}` 或 `时间线{i:02d}`）

## 9. 模板叠加（锁定版，剪映 11.7 实测）

模板是**烧死在画面里的固定元素预设**（剧名、平台标「热播短剧」/「热播漫剧」、
免责声明「AI生成纯属虚构，无不良引导」、红章等）。**锁定版不可编辑、不能做成文本层；
可编辑版才是文本层。** 模板只叠在**正片**上，从 0 秒到片尾段起点；**片尾段不加任何模板元素**。

> `scripts/multitimeline_builder.py` 目前不生成 Overlay 轨；本节的注入是在 `build` 之后二次补做的，
> 脚本按项目规则放在项目根目录，不写进 skill。剪映保存后 content 变密文，注入只能发生在明文阶段。

### 9.1 先探测素材，再选路线（不要直接叠）

模板素材实测为 **h264 / yuv420p、没有 alpha 的整幅视频**（纯黑底 + 元素烧死）：

| 文件 | 分辨率 | 帧率 | 时长 | pix_fmt |
|---|---|---|---|---|
| `D:\模板\1.mp4` | 1920×1080 | 30fps | 480.833s | yuv420p |
| `D:\模板\2.mp4` | 1080×1922 | 30fps | 360.333s | yuv420p |
| `D:\模板\3.mp4` | 1920×1080 | 30fps | 360.733s | yuv420p |

```powershell
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,pix_fmt,r_frame_rate,duration -of csv=p=0 "D:\模板\1.mp4"
```

再抽 2–3 帧确认底色（背景像素占比、最大亮度）。判断三条路：

- **带 alpha** → 可直接当叠加素材；
- **纯色底（黑）可抠** → 亮度阈值抠图转 RGBA PNG（实测：亮度 `20→60` 线性映射 alpha）；
- **不带透明底的整幅画面** → **不能直接叠**（会整幅遮住正片），必须如实回报用户，不要硬做。

### 9.2 注入字段（照这个结构写）

每条时间线新增一条独立视频轨，`type:"video"`、`name:"Overlay"`；叠加片段放最上层。
11.7 的 **track 对象本身没有 `render_index` 字段**，层级写在片段上：

- 主轨每个片段：`render_index == 0`、`track_render_index == 0`
- 叠加片段：`render_index == 1`、`track_render_index == 1`

素材与片段：

- `materials.videos` 增一条 `type:"photo"`：`width/height` = PNG 尺寸，`path` 指向 PNG，
  `duration` = 该条正片时长；其余字段按现有 photo 素材复制，只换 id/path/尺寸/时长。
- `materials.speeds` 增一条 `type:"speed"`、`speed:1.0`；片段 `extra_material_refs` 指向它。
- 片段 `target_timerange = 0 → 正片时长`、`source_timerange = 0 → 正片时长`；
  `clip.scale=(1.0,1.0)`、`clip.transform=(0,0)`、`clip.alpha=1.0`、`speed=1.0`。
- 模板时长长于最长正片时**不需要循环或定格尾帧**；每条只取自己正片的时长。

### 9.3 尺寸归一化

模板尺寸与画布不一致时**等比缩放 + 透明留边**，不裁内容、不拉伸。实测两种：

- 1920×1080 模板 → 1878×1080 画布：等比缩到宽 1878，上下各 **12px** 透明；
- 1080×1922 模板 → 1080×1920 画布：等比缩到 **1079×1920**，左右各 **0.5px** 透明。

产出 PNG 实测为 `rgba`：`overlay_1080x1920.png`、`overlay_1878x1080.png`。

### 9.4 幂等

脚本先移除已存在的 `Overlay` 轨及其独占的 photo/speed 素材，再注入；同一 spec 连跑两次，
轨数、片段数、时间码与主轨基线不变。不要用“追加”写法，否则第二次会多出一条 Overlay 轨。

### 9.5 注入后逐条断言

> `scripts/verify_draft.py` 目前只校验主轨结构，不识别 Overlay；以下断言由注入脚本自带，
> 或按本节手工复核。

- 轨数 = 2（`VideoTrack` 1 + `Overlay` 1），Overlay 轨恰 1 条；
- 叠加片段恰 1 个，起点 = 0，止点精确等于片尾段起点；
- 时间线总时长与注入前一致；
- 主轨片段的 `material_id` / `target_timerange` / `source_timerange` / `scale` / `transform`
  与注入前基线逐项一致；
- 无音频素材、无音频轨、无文本轨；
- 根 `draft_content.json` 与主时间线 content 字节一致（sha256 / MD5 同值）。

实测：1108《沈总的掌心宠》20 条中 19 条可从明文 `.bak` 复核，**轨数 / Overlay 片段数 /
叠加起止 / 总时长 / 音频 0 / 文本 0 全部满足**；主轨与“注入前基线”的逐项对比需依赖注入脚本
自带的基线快照，无法从 `.bak` 事后反推。第 1 条 `.bak` 已被剪映覆盖成密文，无法复核。
第 9 条实测结构：6 个正片段 + 1 个片尾段，Overlay 段 `0–183102000µs`，
片尾起点 `183102000µs`，总时长 `185969000µs`，`materials.videos` 8 条（含 1 条 photo）、
`materials.audios` 0。

### 9.6 版式不通用，必须实测

- 横屏模板：剧名左上 + 红章右上 + 免责右下横排；
- 竖屏模板实测：剧名顶部居中 + 免责左侧竖排 + 「热播短剧」底部居中，**没有红章**。
- 颜色也要实测：一次蓝白渐变，一次 `#FADA3E` + 深红描边。不要按横屏版式套竖屏。

### 9.7 已知坑

| 现象 | 结论 |
|---|---|
| 印章贴画面最右边、看起来少 1–2px | 模板自身就裁掉了，不是叠加时的裁切错误 |
| 第 0 帧模板元素就是全亮 | 模板开头可能有极轻微淡入动画，静态 PNG 复现不了 |
| 免责文字带与居中烧死字幕带轻微交叠 | 竖向可能重叠，必须检查横向是否分离 |
| 摸字段结构时建的探针草稿 | 放独立 `_scratch` 目录，不要动正式草稿 |
| 正式草稿里的 `_bak_` 备份 | 不确定时不要删；剪映的 `draft_content.json.bak` / `.load.bak` 可作明文基线，但不是交付物 |

## 只能靠打开剪映肉眼确认的项

脚本无法覆盖，必须人工看：

1. 底部时间线标签页是否正常显示 N 条、名称是否对；
2. 片尾衔接处是否跳帧/闪黑（片尾与正片同为 1.0 同尺寸；若跳帧多为素材本身帧不连续或衔接点差一帧）；
3. 正片是否真的满屏、无黑边、无裁切（应满足：所有素材与画布同尺寸 + `scale=1.0`）；
4. 原声是否与画面同步（脚本只保证时长对齐，不保证内容正确）；
5. 文本层（如启用）位置/字号在真机上的观感。
