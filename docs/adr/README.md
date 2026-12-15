# 架构决策记录（ADR）

> 为什么要有：这套插件里有大量「看起来是 bug、其实是刻意」的设计（冲突不裁决、遗忘不删除、台账不拦截）。
> 这些决策此前只散落在代码注释里，新人第一反应是「这是不是没做完」。ADR 把它们变成可查询的记录。

格式：状态 / 背景 / 决策 / 理由 / 后果 / 替代方案。每条不超过一屏。

| 编号 | 决策 | 状态 |
|---|---|---|
| [ADR-001](ADR-001-claim-ledger-observe-only.md) | 声明台账只观测不拦截 | 已采纳 |
| [ADR-002](ADR-002-conflict-annotate-only.md) | 记忆冲突只标注不裁决 | 已采纳 |
| [ADR-003](ADR-003-decay-list-not-delete.md) | 遗忘只列候选不自动删除 | 已采纳 |
| [ADR-004](ADR-004-injection-static-first.md) | 注入静态优先、动态兜底 | 已采纳 |
| [ADR-005](ADR-005-config-registry-not-rename.md) | 配置不重命名，用登记表管归属 | 已采纳 |
| [ADR-006](ADR-006-single-composition-root.md) | 装配集中在 composition 层 | 已采纳 |

## 什么时候要写新的

满足任一即写：

1. 这个决定**看起来像 bug**（别人会想「是不是没做完」）
2. 有被否决的替代方案，而否决理由不是显然的
3. 决定会约束未来的改动（不是一次性的实现细节）
