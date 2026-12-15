# 宿主钩子对照（DSH 0.3.0-rc.1）

> 手工维护。自动生成的兼容报告见 [`compat-report.md`](compat-report.md)。
> 本表来自 2026-12-14 对宿主 asar 的事件目录提取 + 触发点验证。

宿主版本来源：`~/.dsh/dsh-runtimes/dsh-primary-runtime/runtime.json` 的 `desktopVersion` = **0.3.0-rc.1**。

## DSH 插件工具箱用到的钩子

| 钩子 | mode | 0.3.0-rc.1 状态 | 用途 |
|---|---|---|---|
| `agent/pre-step` | waterfall | 可用 | 记忆注入、破甲 prefill 锚点、上下文折叠 |
| `agent/request` | waterfall | 可用 | 请求配置观测（payload 仅 turn/step/signal；`next()` 才给完整 config） |
| `agent/assistant-stream` | emit | 可用 | 中文思考监控（回调签名是 `(carrier, name, payload)` 三参数） |
| `tools/result` | emit | 可用 | 工具调用统计 |
| `llm/stream` | waterfall | **声明存在但不触发** | 破甲请求侧注入 / 中文思考强制重采样 |

## `llm/stream` 的三路验证

1. 宿主 API 目录里有定义：`{ name: "llm/stream", mode: "waterfall", signature: "'llm/stream'(this: LlmRuntime, options, next)" }`
2. 全 asar（232MB）搜 `waterfall("llm/stream"` —— **零命中**，没有触发点
3. 同服务的 `llm/adapters-updated` 在同一会话触发 **6 次**，排除「llm 事件总线走不到插件 ctx」

结论：不是名字写错，是这个版本没接线。插件保留 handler 作为未来兼容 —— 宿主一旦接线，
`hostFacts.llmStream` 会自动翻成 true（handler 内已埋探测），能力矩阵随之刷新。

## 已确认不可用的宿主能力

- `llm/stream` 的强制重采样（依赖流式拦截）
- 跨轮拒答计数（`agent/pre-step` 的 messages 只含本轮，`inbox.claim(target, turn)`，没有上一轮 assistant）
