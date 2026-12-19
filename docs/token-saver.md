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

所有改写保持 content 形状（string / array，v1.101.1）、原文进 archives（可回读）、再次运行幂等。

## 实机（1.121.0 进程，pid 290296，2026-12-19T04:34:07Z 启动）

- request-compress 1036 条：savedChars 378,410,464 / totalChars 958,993,865 = 39.5%；savedTokens 126,139,983；stale 1525 条 / 237,714,406 字符；afterRoleChars 527 条；账差 n=527 sum 36,148,022 max 170,791 min −48。
- 最新一条：total 1,337,047 → saved 938,237（70.2%）；after: system 174,431 / user 93,467 / assistant 72,536 / tool 42,122（before user 271,920 → −65.6%）。
- user 去重（DUP_MIN 40）：1.113.0 时 −41.4% → 1.120.0 时 −55.0% → 现在 −65.6%。
- deepDepth 扫描（80 条真实 tool，113,486 字符）：0→27.0%、8→72.9%、12→71.6%、24→67.5%、48→52.8%（实机 config 保持 24）。
- 性能：bench-request-compress 合成 1.35M 字符 avg 33.5ms；真实 53 条 / 525k 字符 6–14ms。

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
