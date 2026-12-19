# 省 Token 子插件（tokenSaver）— 能力总览

> 生成于 2026-12-19（v1.114.0 后）。只写事实与可复现命令；数据口径：实机 `~/.dsh/omnimem/toolbox/token-saver-events.jsonl`。

## 做什么

请求层（每次 LLM 请求前对 messages 做确定性、可回读的压缩）：

| 机制 | 版本 | 做什么 | 幂等标记 |
|---|---|---|---|
| tool 输出压缩 | 1.88+ | 对 role=tool 的文本做行级确定性压缩（关键行 / 实体保留、原文进 archives） | `[[NXTS ` |
| deepDepth 深压 | 1.96 | 「最后 N 条消息之前」的 tool 只留头 160 + 尾 120 字符（≥400 字符才处理）；opt-in（`tokenSaver.deepDepth`） | `[[NXTS 深压` |
| 过期 instructions 去重 | 1.97 | 被后续 system 消息替换 / 作废的 instructions 只保留最新一条，其它整条换成标记 | `[[NXTS 过期 instructions]` |
| run_code 文档块去重 | 1.99 | 同一份 163,505 字符的 `## Writing code for run_code` 在多条 system 里各带一份 → 只保留最新一份 | `[[NXTS 重复块]` |
| user 重复行去重 | 1.110 | user 消息间完全相同的长行（≥20 字符）只保留最后一份 | `[[NXTS 重复行]` |
| system 重复大块去重 | 1.128 | system 消息间 ≥200 字符的重复块（按空行分段）除最后一份外替换（rc 去重后仍残留的 Windows-MCP 说明 267+845 字符） | `[[NXTS 重复块]` |

所有改写保持 content 形状（string / array，v1.101.1）、原文进 archives（可回读）、再次运行幂等。

## 实机（1.131.0 进程，pid 287768，2026-12-19T06:46:24Z 启动；1328 条）

- request-compress 1328 条：savedChars 533,663,116 / totalChars 1,246,948,064 = 42.8%；savedTokens 177,896,540；stale 2105 条 / 326,746,683 字符；afterRoleChars 819 条；cached 1971 条；账差 n=819 sum 58,777,720 max 188,923 min −48。
- 每请求实际压缩（perRequest = Σ(totalChars − afterSum)/ΣtotalChars）：819 条 Σtotal 821,090,292 → Σafter 317,747,424 = 61.3%。
- 最近一条：total 936,909 → saved 391,568（41.8%）；before system 494,892 / user 144,838 / assistant 27,625 / tool 269,554 → after system 179,043 / user 69,155 / assistant 27,625 / tool 116,813。
- user 去重进展：1.113.0 −41.4% → 1.120.0 −55.0% → 1.121.0 −65.9%。
- deepDepth 扫描（80 条真实 tool，113,486 字符）：0→27.0%、8→72.9%、12→71.6%、24→67.5%、48→52.8%（实机 config 保持 24）。
- 性能：bench-request-compress 合成 1.35M 字符 avg 33.5ms；真实 53 条 / 525k 字符 6–14ms。

## 注入解剖（user 消息里的工具箱注入段）

- 最近 40 条 user（62,076 字符）里【DSH 插件工具箱·…】注入段 27 个、共 24,480 字符 = 39.4%。
  - 【阶段树】16,029 · 【相关记忆】8,028 · 【相关记忆与上下文】423。
- 这些段同样受 1.110/1.123 的 user 重复行去重（DUP_MIN 20）影响：after.user 100,707 vs before 298,150 = −66.2%。

## 配置（tokenSaver.*，实机 14 个键）

`enabled` · `compressRequest`（默认 false）· `deepDepth`（0；实机 24）· `minChars` · `maxLineChars` · `maxRatio` · `entityGuard` · `report` · `log` · `loopWatch` · `loopRepeat` · `loopWindow` · `alertThreshold` · `provider`

## 建议（suggestionsFor，按 estSaving 降序）

- `tokenSaver.enable`（enabled !== true）
- `tokenSaver.compress-off`（enabled=true 但 compressRequest !== true）
- `tokenSaver.role-top`（最大角色占比 ≥40%，优先用 afterRoleChars 算）
- `tokenSaver.saturated`（savedPct < 2）
- `tokenSaver.deep-depth`（deepDepth 未开且 tool ≥10%）

## 工具

- `toolbox_token_report`：report（分账 + 建议） / archive（按 archiveId 回读原文）
- `toolbox_fold`：折叠旧工具输出

## 验证命令

- `node scripts/token-saver-stats.mjs [--json]` — 实机 request-compress 累计账
- `node scripts/replay-request-compress.mjs` — 离线回放（幂等 / critical / nonToolIntact）
- `node --test test/token-saver.test.mjs` — 86 例单元测试
- `node scripts/bench-request-compress.mjs [--json]` — 请求层压缩性能基准（合成 ~1.35M 字符：avg ~33ms）
- `node scripts/verify-live.mjs` — 实机证据链检查

## 已知问题

- `afterRoleChars` 合计与 `totalChars − savedChars` 的差 = **缓存命中消息的省量**（1.131.0 定位，1.132.0 修正）：`savedChars` 只在首次压缩（fresh）时计入，缓存命中不重复计；`cached` 是命中**条数**，`cachedSavedChars` 才是省量（1.132.0 加，事件带）；`totalChars` 每次请求都计 → savedChars 是「去重后的累计省量」，savedPct 会低报。
- `replay-request-compress` 的 nonToolIntact 只覆盖它构造的占位 system/user（短字符串），真实 system/user 的压缩由 token-saver.test 的用例覆盖。
- 压缩后 system 仍有 21 行 / 4,306 字符行级重复（≥40 字符：18× 127 字符 MCP JSDoc + status 类型定义行）——**不做**：代码块内行去重会破坏 TypeScript 类型定义（不降智优先）。
- verifyEntities 对 last 5 system 压缩前后检查：missing 0（before 808,299 → after 179,162；saved 629,137；changed 6）。
