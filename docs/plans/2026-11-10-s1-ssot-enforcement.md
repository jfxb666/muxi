# S1 强制 SSOT + 恢复默认修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让参数中心成为真正的单一真源——contract 校验从 schema 派生默认值与范围（消除会挡死产线的范围漂移），并修复"恢复默认/预设切换"空操作。

**Architecture:** 演进式收紧，不重写。`contract.cjs` 改为 import `project-config.cjs`，按 `target` 映射从 `PARAM_SCHEMA` 派生数值默认值与 min/max；硬上限只在 schema 定义一次。预设语义改为"重置回默认再叠加预设"，由新的纯函数 `applyPresetConfig(name)` 承载，主进程 handler 调它。全部改动落在纯函数层，用现有 `node --test` 守卫。

**Tech Stack:** Node CJS（Electron 主进程 lib，纯函数不依赖 electron）、ESM `.test.mjs`（node:test + node:assert/strict）、pnpm workspace。

**Spec:** 架构演进评估（architecture-visualization / evolution-planner，2026-11-10；会话可视化 `muxi-architecture-evolution.html` + 规范图源 `muxi-current-vs-target.dot`）。S1 对应缺口 D1（SSOT 名不副实）+ 功能审计 P0（范围漂移挡死产线、恢复默认空操作）。具体设计决策见下节。

## Global Constraints

- 包管理必须 `pnpm`（`npm install` 会因 `workspace:*` 协议失败）。
- Electron lib 模块纯 CommonJS、不依赖 electron，可直接 `node --test`。
- 测试命令：`pnpm test:lib`（= `node --test "electron/lib/*.test.mjs"`）；工作目录 = `muxi/`。
- 不造数据：任何值必须来自 schema/实测，禁止硬编码假指标。
- Key 绝不进 `spec.json` / 日志 / 快照（`buildSpecOverrides` 已排除，改动不得破坏）。
- 产品铁律：句尾静音 `endPad ≥ 0.35s`；`startLead ∈ (0, 0.05]`；相邻重叠默认 ≤65%；单条 120–300s；草稿 1 视频轨/0 音频/0 文本。
- 应用身份 `app.setName('Muxi')`，配置落 `%APPDATA%/Muxi`（不改）。
- 提交风格沿用 git log：`feat|fix|test(scope): 中文描述`。
- 每个 Task 结束必须 `pnpm test:lib` 全绿再提交；小步、可逆。

## 设计决策（S1）

- **D-S1-1（派生）**：`contract.cjs` 的 `NUMERIC_DEFAULTS` 与各数值字段 min/max 一律从 `PARAM_SCHEMA`（按 `target` 映射）派生，删除自写的 `END_PAD_MIN`/`START_LEAD_MIN`/`START_LEAD_MAX` 常量。`COMMON_ENDING_SEGMENT_COUNTS`（仅警告档）保留。
- **D-S1-2（条数上限）**：`timelineCount` 合法范围改为 schema `customQuantity` 的 1–500（honoring 既有 schema；"超可用组合自动夹取"在下游产线处理）。旧契约写死 100 是 bug。
- **D-S1-3（重叠上限）**：100% 重叠语义非法，硬上限只在 schema 编码一次——`maxOverlapPct.max` 由 100 改 99；契约派生 0–99（等价旧的 `<100`）。
- **D-S1-4（开放，不在 S1 改）**：时长铁律 120–300s vs schema 允许 30–600s 的口径冲突，属产品决策，S1 不动；契约只按 schema 派生 30–600 + 关系校验 `maxTotal ≥ minTotal`。留待 S5 适应度测试时与用户确认是否把 120–300 编码为硬约束。
- **D-S1-5（预设语义）**：`applyPresetConfig(name) = normalizeProjectConfig(PRESETS[name] || PRESETS.default)`（省略 base → `{...DEFAULTS, ...preset}`）。`default` 即纯重置；`count`/`rich` 是"整组切换"而非叠加在当前值上。主进程 handler 不再传当前配置作 base。

## File Structure

| 文件 | 责任 | 动作 |
|---|---|---|
| `app/electron/lib/project-config.cjs` | 参数中心 schema/默认/预设/归一化 | 改 `maxOverlapPct.max` 99；新增 `applyPresetConfig` + 导出 |
| `app/electron/lib/project-config.test.mjs` | schema/预设单测 | 加 `applyPresetConfig` 测试 |
| `app/electron/lib/contract.cjs` | spec/result 契约校验 | import schema，派生默认值与范围 |
| `app/electron/lib/contract.test.mjs` | 契约单测 | 更新 timelineCount 边界；加 SSOT 一致性测试 |
| `app/electron/main.cjs` | IPC handler | project-preset handler 改调 `applyPresetConfig` |

---

### Task 1: 修复预设/恢复默认语义（applyPresetConfig）

**Files:**
- Modify: `app/electron/lib/project-config.cjs`（新增函数 + 导出，约 :188-203）
- Test: `app/electron/lib/project-config.test.mjs`（追加测试 + 顶部 import）
- Modify: `app/electron/main.cjs:30-33`（import）与 `:510-516`（handler）

**Interfaces:**
- Consumes: 既有 `PRESETS`、`normalizeProjectConfig(patch, base?)`（`project-config.cjs:124-172`）。
- Produces: `applyPresetConfig(name: string) =>NormalizedConfig`（导出）。`NormalizedConfig` = `normalizeProjectConfig` 返回的扁平 `{key: value}` 完整对象。主进程 `desktop:project-preset` handler 消费它。

- [x] **Step 1: 写失败测试**

在 `app/electron/lib/project-config.test.mjs` 顶部 import 解构（:8-11）追加 `applyPresetConfig`：

```js
const {
  GROUPS, PARAM_SCHEMA, DEFAULTS, PRESETS,
  normalizeValue, normalizeProjectConfig, buildSpecOverrides, unknownKeys,
  applyPresetConfig,
} = require('./project-config.cjs');
```

在文件末尾追加：

```js
test('applyPresetConfig: default 纯重置回 schema 默认', () => {
  const reset = applyPresetConfig('default');
  assert.deepEqual(reset, normalizeProjectConfig({}));
  assert.equal(reset.customQuantity, 20);
  assert.equal(reset.maxOverlapPct, 65);
  assert.equal(reset.preferMode, 'rich');
});

test('applyPresetConfig: count/rich 基于默认而非当前值（整组切换）', () => {
  const count = applyPresetConfig('count');
  assert.equal(count.preferMode, 'count');
  assert.equal(count.quantityMode, 'max');
  assert.equal(count.avoidSimilar, false);
  assert.equal(count.customQuantity, 20, ' unspecified 项回到默认，不继承当前值');
  const rich = applyPresetConfig('rich');
  assert.equal(rich.preferMode, 'rich');
  assert.equal(rich.firstEpisodeExtra, 3);
});

test('applyPresetConfig: 未知名回落 default', () => {
  assert.deepEqual(applyPresetConfig('bogus'), applyPresetConfig('default'));
});
```

- [x] **Step 2: 运行确认失败**

Run（工作目录 `muxi/`）: `pnpm test:lib`
Expected: FAIL —— `applyPresetConfig is not a function`（尚未导出）。

- [x] **Step 3: 实现 applyPresetConfig**

在 `app/electron/lib/project-config.cjs` 的 `unknownKeys` 函数之后（:191 后）新增：

```js
/** 预设切换：重置回 schema 默认再叠加预设（default 即纯重置）。不继承当前配置。 */
function applyPresetConfig(name) {
  const preset = PRESETS[name] || PRESETS.default;
  return normalizeProjectConfig(preset);
}
```

在 `module.exports`（:193-203）追加 `applyPresetConfig,`：

```js
module.exports = {
  GROUPS,
  PARAM_SCHEMA,
  DEFAULTS,
  PRESETS,
  SCHEMA_BY_KEY,
  normalizeValue,
  normalizeProjectConfig,
  buildSpecOverrides,
  unknownKeys,
  applyPresetConfig,
};
```

- [x] **Step 4: 运行确认通过**

Run: `pnpm test:lib`
Expected: PASS（含新增 3 个 applyPresetConfig 测试与既有用例）。

- [x] **Step 5: 主进程 handler 接线**

`app/electron/main.cjs:30-33` import 解构追加 `applyPresetConfig`：

```js
const {
  GROUPS, PARAM_SCHEMA, PRESETS,
  normalizeProjectConfig, buildSpecOverrides, unknownKeys, applyPresetConfig,
} = require('./lib/project-config.cjs');
```

把 `desktop:project-preset` handler（:510-516）改为：

```js
  ipcMain.handle('desktop:project-preset', (_event, name) => {
    const clean = applyPresetConfig(name);
    getStore().patch({ project: clean });
    ensureProjectJson(workDirOf());
    return projectResponse();
  });
```

- [x] **Step 6: 冒烟验证 handler**

Run: `pnpm electron:dev`（起 dev 窗口）→ 设置页先把"指定条数"改成 33 → 点预设"默认"。
Expected: 指定条数回到 20（旧行为会停在 33）；点"数量优先"→ preferMode=count 且其余高级项回默认。验证后关掉 dev。
（若无法起 GUI，至少确认 `pnpm test:lib` 全绿 + handler 代码已替换为 `applyPresetConfig(name)`。）

- [x] **Step 7: 提交**

```bash
git add app/electron/lib/project-config.cjs app/electron/lib/project-config.test.mjs app/electron/main.cjs
git commit -m "fix(参数中心): 预设重置回默认再叠加，修复恢复默认空操作"
```

---

### Task 2: 强制 SSOT（contract 从 schema 派生默认值与范围）

**Files:**
- Modify: `app/electron/lib/project-config.cjs:106`（maxOverlapPct.max 100→99）
- Modify: `app/electron/lib/contract.cjs:18-37`（常量→派生）与 `:107-135`（范围校验）
- Test: `app/electron/lib/contract.test.mjs`（更新 :155-163；追加 SSOT 一致性测试）

**Interfaces:**
- Consumes: `PARAM_SCHEMA`（`project-config.cjs` 导出），每项 `{key,type,target,default,min,max,step}`。
- Produces: `validateSpec(spec)` 行为不变（返回 `{ok,errors,warnings,spec}`），但数值默认值与范围来自 schema；`NUMERIC_DEFAULTS` 仍导出（现为派生值）。

- [x] **Step 1: 写失败测试**

`app/electron/lib/contract.test.mjs` 顶部（:1-3 后）追加：

```js
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PARAM_SCHEMA } = require('./project-config.cjs');
const NUMERIC_BY_TARGET = new Map(
  PARAM_SCHEMA.filter((p) => p.target && p.type === 'number').map((p) => [p.target, p]),
);
```

把既有 timelineCount 边界测试（:155-163）整段替换为：

```js
test('validateSpec: timelineCount 0 / 3.5 / 501 → fail;1 / 500 → pass（范围来自 schema）', () => {
  for (const bad of [0, 3.5, 501, -5]) {
    const r = validateSpec({ ...baseSpec(), timelineCount: bad });
    assert.equal(r.ok, false, `timelineCount=${bad} 应 fail`);
    assert.ok(r.errors.some((e) => e.includes('timelineCount')));
  }
  assert.equal(validateSpec({ ...baseSpec(), timelineCount: 1 }).ok, true);
  assert.equal(validateSpec({ ...baseSpec(), timelineCount: 500 }).ok, true);
});
```

在文件末尾追加 SSOT 一致性测试：

```js
test('SSOT: validateSpec 补的默认值逐字段 === schema 默认值', () => {
  const r = validateSpec(minSpec());
  assert.equal(r.ok, true);
  for (const field of ['timelineCount', 'minTotal', 'maxTotal', 'maxOverlapPct', 'endPad', 'startLead', 'endingSegmentCount']) {
    assert.equal(r.spec[field], NUMERIC_BY_TARGET.get(field).default, `${field} 默认值必须来自 schema`);
  }
});

test('SSOT: 非关系数值字段 schema 上界通过、上界+step 失败', () => {
  for (const field of ['timelineCount', 'maxOverlapPct', 'endPad', 'startLead', 'endingSegmentCount']) {
    const item = NUMERIC_BY_TARGET.get(field);
    const step = item.step || 1;
    assert.equal(validateSpec({ ...baseSpec(), [field]: item.max }).ok, true, `${field}=${item.max} 应通过`);
    assert.equal(validateSpec({ ...baseSpec(), [field]: item.max + step }).ok, false, `${field}=${item.max + step} 应失败`);
  }
});
```

- [x] **Step 2: 运行确认失败**

Run: `pnpm test:lib`
Expected: FAIL —— `timelineCount=500 应 pass` 失败（旧契约写死 100）；`maxOverlapPct=100 应通过` 失败（schema 旧 max=100 但旧契约拒绝 100）。

- [x] **Step 3a: schema 编码重叠硬上限**

`app/electron/lib/project-config.cjs:106` 把 `max: 100` 改 `max: 99`：

```js
  { key: 'maxOverlapPct', group: '高级', label: '最大重叠率', type: 'number', default: 65, min: 0, max: 99, step: 1, unit: '%',
    advanced: true, target: 'maxOverlapPct' },
```

- [x] **Step 3b: contract 派生默认值与范围**

`app/electron/lib/contract.cjs` 把 :18-37（`NUMERIC_DEFAULTS` 起到 `START_LEAD_MAX`）整段替换为：

```js
const { PARAM_SCHEMA } = require('./project-config.cjs');

/** 数值 target 字段 → schema 项（单一真源；默认值与范围都从这里取） */
const SCHEMA_BY_TARGET = new Map(
  PARAM_SCHEMA.filter((p) => p.target && p.type === 'number').map((p) => [p.target, p]),
);

const NUMERIC_FIELDS = [
  'timelineCount', 'minTotal', 'maxTotal', 'maxOverlapPct', 'endPad', 'startLead', 'endingSegmentCount',
];

/** spec 数值字段缺省默认值：逐字段取自 schema，不再各写一份 */
const NUMERIC_DEFAULTS = Object.fromEntries(
  NUMERIC_FIELDS.map((f) => [f, SCHEMA_BY_TARGET.get(f).default]),
);

/** 片尾段数常用档(横屏 4 段 / 竖屏 6 段);档外给警告不挡流程 */
const COMMON_ENDING_SEGMENT_COUNTS = new Set([2, 4, 6, 8]);
```

把 :107-135（解构 `numbers` 之后到 endingSegmentCount 警告结束）的范围校验整段替换为：

```js
  const { timelineCount, minTotal, maxTotal, maxOverlapPct, endPad, startLead, endingSegmentCount } =
    numbers;

  const rangeOf = (f) => SCHEMA_BY_TARGET.get(f);

  const tc = rangeOf('timelineCount');
  if (!Number.isInteger(timelineCount) || timelineCount < tc.min || timelineCount > tc.max) {
    errors.push(`spec.timelineCount 必须是 ${tc.min}–${tc.max} 的整数`);
  }
  const mi = rangeOf('minTotal');
  if (minTotal < mi.min || minTotal > mi.max) {
    errors.push(`spec.minTotal 必须在 ${mi.min}–${mi.max} 秒`);
  }
  if (maxTotal < minTotal) {
    errors.push('spec.maxTotal 必须 ≥ minTotal(总时长上限不能小于下限)');
  }
  const mo = rangeOf('maxOverlapPct');
  if (maxOverlapPct < mo.min || maxOverlapPct > mo.max) {
    errors.push(`spec.maxOverlapPct 必须满足 ${mo.min} ≤ maxOverlapPct ≤ ${mo.max}`);
  }
  const ep = rangeOf('endPad');
  if (endPad < ep.min || endPad > ep.max) {
    errors.push(`spec.endPad 必须在 ${ep.min}–${ep.max} 秒(硬约束下限:句尾至少 0.35s 静音)`);
  }
  const sl = rangeOf('startLead');
  if (startLead < sl.min || startLead > sl.max) {
    errors.push(`spec.startLead 必须在 [${sl.min}, ${sl.max}] 区间(硬约束:起点偏差上限)`);
  }
  const es = rangeOf('endingSegmentCount');
  if (!Number.isInteger(endingSegmentCount) || endingSegmentCount < es.min || endingSegmentCount > es.max) {
    errors.push(`spec.endingSegmentCount 必须是 ${es.min}–${es.max} 的整数`);
  } else if (!COMMON_ENDING_SEGMENT_COUNTS.has(endingSegmentCount)) {
    warnings.push(
      `spec.endingSegmentCount=${endingSegmentCount} 不在常用档 {2, 4, 6, 8}(横屏 4 段 / 竖屏 6 段),请确认`,
    );
  }
```

- [x] **Step 4: 运行确认通过**

Run: `pnpm test:lib`
Expected: PASS —— 全部既有用例 + 新 SSOT 一致性测试绿。特别确认：`maxOverlapPct 100 → fail`（既有 :165-173）仍绿；`endPad 0.35 pass / 0.2 fail`、`startLead 0 fail / 0.05 pass`、`endingSegmentCount 5 → warn` 均绿。

- [x] **Step 5: 提交**

```bash
git add app/electron/lib/project-config.cjs app/electron/lib/contract.cjs app/electron/lib/contract.test.mjs
git commit -m "fix(契约): validateSpec 从 schema 派生默认值与范围，消除 SSOT 漂移"
```

---

## 验收（S1 整体）

- `pnpm test:lib` 全绿（含新增 SSOT 一致性 + applyPresetConfig 测试）。
- 设置页"指定条数"设 101–500 不再被契约误挡；"最大重叠率"上限 99，100 非法。
- 点预设"默认"真重置；"数量优先/丰富度优先"整组切换。
- `buildSpecOverrides` 仍排除 Key（既有测试 `project-config.test.mjs:73` 绿）。
- 未触碰时长铁律 120–300 口径（D-S1-4 留待 S5 决策）。

## 后续切片路线图（各自独立成 plan，just-in-time 细化）

> 按 scope-check：每片跨独立子系统、各自产出可工作可测软件，故分开写 plan。到达该切片时再用 writing-plans 细化到 bite-sized TDD。

- **S2 清除渲染层造数据（React，低风险）**：`snapshot.store.ts:70-74,102-112` 假路径/假指标 → 新增主进程 bridge 读产线真快照（`artifacts.cjs` + `run_pipeline` 快照产物），面板只读真数据；`settings-drawer.tsx` 桩真接线或移除（绿色假成功改 warning）。需先设计快照读取 IPC 契约。UI 实现用 superun-ui-expert skill。验证：无硬编码 `D:\JianYingPro`；指标来自磁盘。
- **S3 workspace 边界（低风险，用户已决策保留云备选）**：`business/`（空）与 `lib/api-client-react`（Supabase 休眠）**保留作未来云空间备选**，但标记 `dormant-future`（README + 守卫使其不混入活跃构建路径），明确活跃面 = prototype + components。验证：`pnpm install/typecheck/build` 绿；活跃边界文档化。
- **S4 拆 main.cjs（Electron，中风险）**：847 行/37 IPC → `lib/ipc/*-routes.cjs` 分组（config/media/ai/pipeline/project），main 仅 bootstrap+注册，沿用现有纯 lib 模式。验证：现有单测 + IPC 往返冒烟，行为对齐。
- **S5 边界隔离 + 架构适应度测试（Python+治理，中风险）**：隔离 jianying-editor MUXI-used 建稿子集 vs vendored-unused；加口径/铁律适应度测试（应用名=Muxi、产物文件名、schema↔契约一致、轨道结构 1/0/0、scale=1.0）；轻量 ADR 记录关键决策；顺带决 D-S1-4 时长铁律。验证：适应度测试绿。
- **S6 打包发布（electron-builder，低风险；图标已锁定）**：应用图标 = 用户提供的 MUXI logo，已落 `app/build/icon.png`(512×512) 并在 `electron-builder.yml` 显式 `icon: build/icon.png`（Windows 由 builder 自动 png→ico；显式指向 png 是为避免候选顺序回落到遗留旧 `build/icon.ico`）。本切片细化成打包计划时，图标为首要任务：目视校验 win-unpacked exe / Setup 安装包 / 任务栏图标为新 logo；遗留旧 icon.ico 由新 png 再生成多尺寸 ico 原地替换（窗口图标行指向它，不删除文件）；刷新 m3m4 T23 过期口径（appId/productName 以现 yml `com.muxi.desktop`/`幕析` 为准）；nsis+dir 构建冒烟。验证：产物图标目视为新 logo + 安装包可起。

## Self-Review（作者自查）

- **Spec 覆盖**：D1→Task2；恢复默认空操作→Task1；范围漂移（条数/重叠）→Task2 D-S1-2/3。时长铁律口径明确排除（D-S1-4），无遗漏沉默。
- **占位扫描**：无 TBD/TODO；所有代码步给出实际代码。
- **类型一致**：`applyPresetConfig(name)` 返回 `normalizeProjectConfig` 同构对象；`SCHEMA_BY_TARGET`/`NUMERIC_BY_TARGET` 均按 `target` 映射、`type==='number'` 过滤，命名一致；`validateSpec` 签名不变。
- **测试先于实现**：Task1/Task2 均先写失败测试再实现；Task2 明确更新被旧 bug 编码的 timelineCount 测试。