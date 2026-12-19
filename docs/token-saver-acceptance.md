# 省 Token 子插件（tokenSaver）— 验收报告

> 2026-12-19 · v1.133.0。数据口径：实机 `~/.dsh/omnimem/toolbox/token-saver-events.jsonl`（1.131.0 进程，pid 287768，2026-12-19T06:46:24Z 启动）。

## 目标对照

| 目标要求 | 证据 | 状态 |
|---|---|---|
| 新增「省 token」子插件 | `lib/core/token-saver.js` + 14 个 `tokenSaver.*` 配置键 + 独立 owner | 完成 |
| 独立、互不干扰 | 压缩只在请求 hook 里改 messages（带 TS_SKIP 防二次处理）；只读写 `tokenSaver.*` 配置；其它子插件不动 | 完成 |
| 可向其它子插件传达省 token 建议 | `suggestionsFor()` 5 条建议（memory / armor / zh / contextObserve / tokenSaver），`toolbox_token_report` 只读展示 | 完成 |
| 不影响功能、不降智 | 关键行 / 实体保留；verifyEntities missing 0；原文进 archives 可回读；再次运行幂等 | 完成 |
| 爬取开源项目与文献 | round 22 / 29 / 39 / 51 四条笔记（10+ 项目、10 篇 2026 论文） | 完成 |
| 逐步验证迭代 | 1.88 → 1.132 共 45 个版本；测试 93 | 完成 |
| 每轮全量测试 + GitHub 交付模板 v2 发版 | 每轮 npm test 15/15；commit → 回填 delivery-log → 推送 → tag → release（assets: tgz + docs zip） | 完成 |

## 机制（请求层，6 个）

| 机制 | 版本 | 做什么 | 幂等标记 |
|---|---|---|---|
| tool 输出压缩 | 1.88+ | 行级确定性压缩（关键行 / 实体保留、原文进 archives） | `[[NXTS ` |
| deepDepth 深压 | 1.96 | 「最后 N 条之前」的 tool 只留头 160 + 尾 120（≥400 字符才处理；`tokenSaver.deepDepth`，实机 24） | `[[NXTS 深压` |
| 过期 instructions 去重 | 1.97 | 被后续 system 替换 / 作废的 instructions 只留最新 | `[[NXTS 过期 instructions]` |
| run_code 文档块去重 | 1.99 | 同一份 163,505 字符 `## Writing code for run_code` 只留最新一份 | `[[NXTS 重复块]` |
| user 重复行去重 | 1.110 / 1.118 / 1.123 | user 消息间相同的行只留最后一份（DUP_MIN 60→40→20） | `[[NXTS 重复行]` |
| system 重复大块去重 | 1.128 | ≥200 字符（按空行分段）跨 system 重复块只留最后一份 | `[[NXTS 重复块]` |

## 实机数据（1.131.0，1328 条 request-compress）

- savedChars **533,663,116** / totalChars **1,246,948,064** = **42.8%**；savedTokens 177,896,540。
- 每请求实际压缩（perRequest = Σ(totalChars − afterSum)/ΣtotalChars）：819 条 Σtotal 821,090,292 → Σafter 317,747,424 = **61.3%**。
- stale 2105 条 / 326,746,683 字符；afterRoleChars 819 条；cached 1971 条；账差 n=819 sum 58,777,720 max 188,923 min −48。
- 最近一条：total 936,909 → saved 391,568（41.8%）；before system 494,892 / user 144,838 / assistant 27,625 / tool 269,554 → after system 179,043 / user 69,155 / assistant 27,625 / tool 116,813。
- user 去重进展：1.113.0 −41.4% → 1.120.0 −55.0% → 1.121.0 −65.9%。

## 验证

- `node --test test/token-saver.test.mjs`：93/93。
- `node scripts/bench-request-compress.mjs --json`：合成 1,346,180 字符 → avg 33.5ms（min 23.4 / max 48.6）。
- `node scripts/replay-user-dedup.mjs --recent 100 --json`：9 会话 / 246 条 user → savedPct 35.0%。
- verifyEntities（last 5 system 压缩前后）：missing 0。
- `node scripts/token-saver-stats.mjs`：本报告数据来源。

## 已知问题（见 docs/token-saver.md）

- 账差 = 缓存命中省量（cached 是条数，cachedSavedChars 是省量；1.132.0）。
- system 行级重复 4,306 字符（≥40）：不做（代码块内行去重会破坏 TS 类型定义）。
- 压缩后 system ≥200 字符重复块：1.128.0 之后为 0。
