# ADR 0001: 成片时长的硬界与软口径

- 状态: 已接受(2026-11-11)
- 决策记录: D-S1-4(最终口径)、D-S5a(时长不是硬铁律)、D-S5b(vendor 边界,另见 docs/architecture/jianying-editor-usage.md)
- 相关提交: c50563b(0–600 拉拽条)、S5 契约软口径 warning

## 背景

成片时长(最短 `minTotal` / 最长 `maxTotal`)最初是固定常量,后经 SSOT 改造(`docs/plans/2026-11-10-s1-ssot-enforcement.md`)全部由 `electron/lib/project-config.cjs` 的 `PARAM_SCHEMA` 派生。用户在 S5 评审中明确(D-S5a):**时长不是硬铁律**——日常竖屏短剧常用 2–8 分钟,但偶尔要做更短/更长的成片,固定 120–480 会挡住合法流程。

## 决策(最终口径)

1. **硬界 0–600 秒,schema 为 SSOT**:`PARAM_SCHEMA` 中 `minTotal` / `maxTotal` 均为 `min: 0, max: 600, slider: true`(拉拽条 0–10 分钟,step 10s)。契约 `contract.cjs` 的 `validateSpec` 从 schema 派生范围做校验,越硬界报 error、挡流程。设置面板与契约共用同一份定义,不存在第二处常量。
2. **软口径 2–8 分钟(120–480 秒),只警告**:`maxTotal` 落在硬界内但超出常用口径时,`validateSpec` 返回 warning(`spec.maxTotal=… 超出常用 2–8 分钟口径(120–480 秒),请确认`),`ok` 保持 true,流程继续。软口径常量 `COMMON_TOTAL_SECONDS = { min: 120, max: 480 }` 只存在于 contract.cjs,且**只约束 maxTotal**——minTotal 由用户按需拉到 0,单独警告会变成噪音。
3. **拉拽条 0–600**:设置面板时长双端都渲染为 slider(`slider: true`),UI 可拉满整个硬界;软口径由表单下方文案提示「常用 2–8 分钟」,不做输入拦截。

## 理由:为什么 maxTotal 越软口径只警告、不挡流程

- 短剧场景存在真实的界外需求:超短预告(< 2 分钟)、多集合并长片(> 8 分钟)。硬拦会迫使用户改配置文件绕过 UI,反而失去提示意义;
- warning 走 `validateSpec` 返回值(`warnings` 数组),主进程落盘 spec 前已收集,不改 `ok`,不中断产线;用户看到提示仍可选择继续;
- 硬界(0–600)负责挡真正的坏值(负数、> 10 分钟的误操作),软口径负责提醒罕见但合法的选择——两层职责分开,互不替代。

## 影响

- `electron/lib/contract.cjs`:新增 `COMMON_TOTAL_SECONDS` 与 maxTotal 软口径 warning;硬界错误文案从 schema 派生(0–600)。
- `electron/lib/project-config.cjs`:`minTotal`/`maxTotal` schema 项 0–600、slider、step 10、hint 注明拉拽条口径。
- 测试:`contract.test.mjs`(软口径 warning、硬界 601 fail)、`fitness.test.mjs`(双端同源 0–600、默认值落界内)。
- 迁移:无数据迁移;旧 spec 的 maxTotal 若在 0–600 内原样通过,界外值按 error 处理。
