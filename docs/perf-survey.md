# 性能专题调研：外部线索 + 对照我们的 perf 模块（v1.11.0）

> 2026-12-16 · 外部检索为线索级（quality=low）；对照表用本仓 `lib/core/perf.js` 的实际字段。

## 1. 本轮检索到了什么（只拿到标题/摘要片段，未读全文）

| 来源 | 类型 | 线索 |
|---|---|---|
| [open-telemetry/semantic-conventions-genai · client-invoke-agent.md](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/client-invoke-agent.md) | 标准草案 | agent 调用类的 span 属性约定 |
| [open-telemetry/semantic-conventions-genai · gen-ai-agent-spans.md](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-agent-spans.md) | 标准草案 | agent span 的层级/属性 |
| [9io.ai · OpenTelemetry LLM tracing: the GenAI conventions for apps and agents](https://9io.ai/blog/opentelemetry-llm-tracing) | 社区文章 | 把 GenAI 约定落到应用/agent 的实践 |
| [telemetry.dev · GenAI Span Attributes for LLM Tracing](https://telemetry.dev/docs/reference/span-attributes) | 参考表 | span 属性速查 |

检索工具（research）两问均返回 `quality.level=low`（2 来源 / 1–2 域名，`insufficient evidence: do not state conclusions as fact`），所以**这里只当线索**，不当作已经读过的规范细节。

## 2. 对照我们的 perf 模块（现状 → 缺口）

| 维度 | OTel GenAI 约定里通常有的（线索） | 我们（v1.10.0 前） | 判定 |
|---|---|---|---|
| token usage（input / output / cache） | `gen_ai.usage.input_tokens` / `output_tokens` 一类 | `usage-watch.readLatestUsage` 只有 `totalTokens / inputTokens / cacheReadTokens`，**没有 outputTokens** | ❌ **缺口，本轮补** |
| 快照里带 usage | span/metric 属性 | `perf.snapshot()` 没有 usage 字段 | ❌ **缺口，本轮补** |
| 时延（duration） | `gen_ai.client.operation.duration` 一类 | 没有 LLM 请求时延指标（只有 list 探针的耗时与事件速率） | ✅ v1.14.0 已做：`perf/stream-timing.js` 在 llm/stream 包流计时（ms / ttftMs / chunks → perf-events.jsonl kind:llm-stream） |
| trace / span 关联 | trace_id / span_id | 没有跨事件关联 id（perf-events 只有时间戳 + kind） | ✅ v1.28.0 已做：pickTraceContext 带 sessionId/turn/step（无原生 trace_id，用宿主 id 聚合） |
| 内存 / 事件速率 | — | ✅ 已有：memSeries、eventRate、list 探针、审计缓存 | — |

## 3. 本轮已补（v1.11.0）

- `lib/core/usage-watch.js`：`readUsageFromTail` 的 latest 增 `outputTokens`（`u.outputTokens` 有限时）。
- `lib/core/perf.js`：`createPerf` 增可选 `getUsage`；`snapshot()` 返回 `usage`（默认 null）。
- `lib/index.js`：`createPerf({ ..., getUsage: () => lastUsage })` —— `lastUsage` 本就在 step.js 里写（真实 usage）。
- 新增 `test/perf-usage.test.mjs` 2 例（zstd 帧 → outputTokens；snapshot.usage 注入/未注入）。

## 4. 未做（诚实清单）

- ~~LLM 请求时延~~ → v1.14.0 已做（wrapStreamTiming：透明包装、fail-open、错误原样抛回）。
- ~~trace/span id 关联~~ → v1.28.0 已做：实机 boot-probe.payloadKeys 含 sessionId、session-probe-step.payloadKeys 含 turn/step，宿主确实给了；wrapStreamTiming 第三参 pickTraceContext 白名单提取 sessionId/turn/step 合入 span → perf-events 可做 trace 聚合。

## 来源

- https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/client-invoke-agent.md
- https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-agent-spans.md
- https://9io.ai/blog/opentelemetry-llm-tracing
- https://telemetry.dev/docs/reference/span-attributes
