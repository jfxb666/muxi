# jianying-editor 使用清单

> 状态: vendored 技能包,只读消费。决策依据: D-S5b —— 边界治理只做「使用清单 + 守卫测试」,不动 vendored 文件。
> 守卫测试: `electron/lib/boundary.test.mjs`(清单漂移即测试失败)。

## 包定位

`skills/jianying-editor` 是 vendored 的剪映草稿技能包(上游第三方,不跟随本仓库重构),提供:

- `scripts/multitimeline_builder.py` —— 多时间线建稿/校验器,产线 build 与 verify 两个子进程都调它;
- `scripts/vendor/pyJianYingDraft` —— 剪映草稿格式库(draft_content 生成、DRAFT_META_TEMPLATE 明文模板);
- `references/multitimeline.md` —— 多时间线草稿规范(锁定版),muxi-pipeline 各步的口径来源。

## 消费面(冻结清单)

### 1. Python 产线 `skills/muxi-pipeline`

恰好 5 个文件消费,多一个即违反清单(由 boundary.test.mjs 断言):

| 文件 | 用法 |
| --- | --- |
| `run_pipeline.py` | ``_JY_SKILL_ROOT = _SKILLS_DIR / "jianying-editor"``,`_BUILDER = _JY_SKILL_ROOT / "scripts" / "multitimeline_builder.py"`;以子进程调 builder 的 `build`(建稿)与 `verify`(校验)两步 |
| `auto_planner.py` | 写出 `spec_draft.json`(multitimeline_builder 的草稿 spec 输入) |
| `legacy_split.py` | 取 `jianying-editor/scripts/vendor/pyJianYingDraft` 的 `DRAFT_META_TEMPLATE` 明文 meta 模板(8.9 等旧版剪映兼容拆分) |
| `inject_overlay.py` | 按 `references/multitimeline.md` §9.2 注入字段 / §9.4 幂等 / §9.5 注入后断言,往草稿注入字幕/贴片层 |
| `template_extract.py` | 按 `references/multitimeline.md` §9.1–9.3(锁定版,逐字对齐)提取模板草稿 |

### 2. Electron 主进程 `electron/lib`

- `draft-inspect.cjs` —— 草稿目录巡检,识别 multitimeline 形态草稿(status `multitimeline`),字段口径来自 `references/multitimeline.md`(纯知识引用,无 import);
- `artifacts.cjs` —— 注释口径说明 `spec_draft.json` 是 multitimeline_builder 的草稿 spec。

### 3. 打包分发 `electron-builder.yml`

`extraResources` 把 `../skills/jianying-editor` 整包复制到 `<resources>/app-root/skills/jianying-editor`,与 `muxi-pipeline` 同构落盘;打包态 `REPO_ROOT = process.resourcesPath/app-root`(见 `electron/main.cjs`),run_pipeline 的相对路径在包内不变。

## 活跃面零引用

前端活跃面(`prototype/src`、`components`)对 `jianying-editor` / `pyJianYingDraft` 的 specifier 引用必须为零——前端只能通过 desktop bridge 拿产线结果(如 draft-inspect 的 status 映射),不得直接 import vendor 包内容。由 `boundary.test.mjs` 断言;若未来确需接线,先更新本清单与守卫测试,再讨论是否把消费下沉到 `electron/lib` 或 `business`。

## 维护约定

- vendored 包内容不改(升级走整体替换并回归产线 verify);
- 新增 Python 消费方 / 包内关键模块依赖变化时,同步更新本清单与 `electron/lib/boundary.test.mjs` 的 `VENDOR_MANIFEST`;
- 纯注释/文案提及不算消费面(如 bridge.ts 的 jianyingVersion 状态展示),不进清单。
