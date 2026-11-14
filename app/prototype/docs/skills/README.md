# 设计技能原文存档

本目录存放本次 UI 升级所依据的三套设计技能的**原文快照**（2026-11-15 抓取），
供后续开发时对照方法论，不作为运行时依赖。

## 来源

| 文件 | 来源仓库 | 抓取路径 |
|---|---|---|
| `taste-skill.SKILL.md` | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | `skills/taste-skill/SKILL.md` |
| `ui-design-brain.SKILL.md` | [carmahhawwari/ui-design-brain](https://github.com/carmahhawwari/ui-design-brain) | `SKILL.md` |
| `impeccable.SKILL.md` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | `.dsh/skills/impeccable/SKILL.md` |
| `impeccable-craft-floor.md` | 同上 | `.dsh/skills/impeccable/reference/craft-floor.md` |
| `impeccable-operate.md` | 同上 | `.dsh/skills/impeccable/reference/operate.md` |

## 说明

- 版权归各自原作者，此处仅为内部开发参考的快照副本；使用前请查阅原仓库的 LICENSE。
- 这三套技能是**方法论**（设计规则清单），不是代码依赖——MUXI 的 UI 实现完全基于
  自有的 `theme.json` token 桥 + `global.css` `.ui-*` 原语体系。
- 规则到代码的落地映射见上级目录的 `ui-upgrade-plan-v2.md`。
- 另两个被提及的工具 **shadcn-ui MCP** 与 **Design Token Bridge MCP** 未安装：
  前者以 Radix 原语 + `.ui-*` 全状态组件原生替代，后者即 `tailwind.config.ts`
  读取 `theme.json` 的现有 token 管线（本次已扩展 `type-hook` 与
  `brand-primary-hover` 两个语义 token）。
