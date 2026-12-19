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
| user 重复行去重 | 1.110 | user 消息间完全相同的长行（≥40 字符）只保留最后一份 | `[[NXTS 重复行]` |

所有改写保持 content 形状（string / array，v1.101.1）、原文进 archives（可回读）、再次运行幂等。

## 实机（1.113.0 进程，pid 285380，2026-12-19T00:13:22Z 启动）

- request-compress 709 条：savedChars 168,755,328 / totalChars 596,997,460 = 28.3%；savedTokens 56,252,093；stale 610 条 / 95,190,603 字符；afterRoleChars 203 条。
- 最新一条：total 1,087,629 → saved 652,628（60.0%）；after: system 180,189 / user 44,687 / assistant 5,075 / tool 141,077。
- user 去重：afterRoleChars 最近 30 条中 25 条 user 减少；before 3,336,333 → after 1,953,989 = −41.4%（例：226,432→82,096）。
- deepDepth 扫描（80 条真实 tool，113,486 字符）：0→27.0%、8→72.9%、12→71.6%、24→67.5%、48→52.8%（实机 config 保持 24）。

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

- `afterRoleChars` 合计与 `totalChars − savedChars` 在含 stale / run_code 块压缩的事件上有差（11,755~121,113），原因未定位；`totalChars == sum(roleChars)` 一致。
- `replay-request-compress` 的 nonToolIntact 只覆盖它构造的占位 system/user（短字符串），真实 system/user 的压缩由 token-saver.test 的用例覆盖。
