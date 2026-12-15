# DSH 插件工具箱 · 与小智（dsh-zh-thinking）对照 + doctor 自检报告

生成时间: 2026-12-13 08:25:32 UTC
对照对象: dsh-zh-thinking v0.13.2（工作副本 work/dsh-zh-thinking）
DSH 插件工具箱版本: 3.29.0

## doctor 实测输出（验证「我们的东西真的进了请求」）

```
DSH 插件工具箱 doctor —— 检查「我们的东西有没有真的进到模型请求里」
特征串（从源码读）：规则 4 条 · 注入标记「【DSH 插件工具箱·用户画像（规则优先）】」

session-32e58ef0-390d-4097-afce-0a416c3a0c91/session.v4.jsonl.zstd  (11888 行 · 39 个 request/header)
  [OK] 系统提示小节  system/message 里找到 4 条规则特征串（真的进了请求）
  [OK] 记忆注入  消息里出现 12 次「【DSH 插件工具箱·用户画像（规则优先）】」
  [i]  工具调用   本会话共 1175 次（工具清单本身不落日志，故不做「到没到」的判定）

[OK] 系统提示小节与记忆注入都确认抵达真实请求
```

## 三处落地

| 项 | 小智的做法 | DSH 插件工具箱落地 | 测试 |
|---|---|---|---|
| section order | 运行时探测宿主上界 +1000 | `resolveSectionOrder()` | 7/7 |
| 斜杠命令 | `/zh-thinking [status\|on\|off]` | `/toolbox [status\|on\|off\|decay]` | 8/8 |
| 自检 | 去真实请求里搜特征串 | `bin/doctor.mjs` | 本报告 |

## 判据陷阱（差点误报）

第一版 doctor 去 `request/header` 找规则 → 报「没找到」。
实际 `request/header.data` 只有 `{config, reason}`，是请求元数据；
系统提示的真身在 `system/message` 行。

> **教训：「在哪个字段里找」必须实测，不能按字段名猜。**

## 没抄的部分

`llm/stream` 强制重采样（token 成本翻倍，DSH 插件工具箱没有「必须这样」的判据）、
`dryRun` 观察模式、`whyCode` 原因码 —— 后两者记进待办，单独一版做。