# Changelog

本项目遵循 [Keep a Changelog 2.0.0](https://keepachangelog.com/en/2.0.0/) 与 [Semantic Versioning](https://semver.org/)。

## [1.139.0] - 2026-12-19

> 终版（round 60/60）：docs 实机数据更新到 1.131.0 最新（1328 条、savedPct 42.8%、perRequest 61.3%、cached 1971 条）。

### Docs
- docs/token-saver.md 与 docs/token-saver-acceptance.md 实机数据同步到 1328 条（savedChars 533,663,116 / totalChars 1,246,948,064 = 42.8%；savedTokens 177,896,540；perRequest 819 条 = 61.3%；stale 2105 条 / 326,746,683 字符；afterRoleChars 819 条；cached 1971 条；账差 n=819 sum 58,777,720 max 188,923 min −48；最近一条 936,909 → 391,568）。

### 回滚
- 回到 v1.138.0（commit 8d5d210 / release v1.138.0）。

## [1.138.0] - 2026-12-19

> toolbox_token_report 的请求层文本加「每请求实际压缩 X%（N 条）」（rc2.perRequest）。

### Changed
- `lib/tools/token.js`：请求层压缩那行末尾追加 `· 每请求实际压缩 {savedPct}%（{n} 条）`（perRequest 不存在时不加，向后兼容）。
- 测试 94（不变）。

### 实机（1.131.0，1316 条）
- savedChars 528,987,868 / totalChars 1,235,851,490 = 42.8%；savedTokens 176,337,911；perRequest 807 条 = 61.3%（Σtotal 809,993,718 → Σafter 313,092,808）；stale 2093 条 / 324,966,027 字符；afterRoleChars 807 条；cached 1553 条；账差 n=807 sum 57,011,010 max 188,923 min −48。
- 最近一条：total 918,951 → saved 388,762（42.3%）；before system 494,892 / user 140,481 / assistant 26,510 / tool 257,068 → after system 179,043 / user 67,604 / assistant 26,510 / tool 111,625。

### 回滚
- 回到 v1.137.0（commit 56e7ed3 / release v1.137.0）。

## [1.137.0] - 2026-12-19

> summarizeTokenSaverEvents 返回 perRequest（Σ(total−after)/Σtotal）；buildTokenReport 的 requestCompress 透传 perRequest；测试 93 → 94。

### Added
- `lib/core/token-saver.js`：`summarizeTokenSaverEvents` 返回对象加 `perRequest { n, total, after, savedPct }`（对含 afterRoleChars 的事件汇总）。
- `buildTokenReport`：`requestCompress` 透传 `perRequest`（缺省 null）。
- 测试 93 → 94（summarizeTokenSaverEvents 的 perRequest 断言）。

### 实机（1.131.0，1300 条）
- savedChars 522,801,988 / totalChars 1,221,403,112 = 42.8%；savedTokens 174,275,683；perRequest 791 条 = 61.4%（Σtotal 795,545,340 → Σafter 307,052,357）；stale 2077 条 / 322,591,819 字符；afterRoleChars 791 条；cached 1059 条；账差 n=791 sum 54,788,963 max 188,923 min −48。
- 最近一条：total 893,255 → saved 385,852（43.2%）；before system 494,892 / user 135,832 / assistant 25,228 / tool 237,303 → after system 179,043 / user 65,865 / assistant 25,228 / tool 100,990。

### 回滚
- 回到 v1.136.0（commit 0318d6d / release v1.136.0）。

## [1.136.0] - 2026-12-19

> 验收报告更新：perRequest 61.4%（每请求实际压缩）；实机 1294 条（savedPct 42.8%、cached 901 条、账差 n=785 sum 53,995,673）。

### Docs
- docs/token-saver-acceptance.md：实机数据更新（1294 条、42.8%、perRequest 61.4%、cached 901 条、账差 n=785 sum 53,995,673 max 188,923 min −48）；验证段加 perRequest。

### 回滚
- 回到 v1.135.0（commit ae29213 / release v1.135.0）。

## [1.135.0] - 2026-12-19

> token-saver-stats 新增「每请求实际压缩率」perRequest = Σ(totalChars − afterSum) / Σ totalChars：实机 779 条 → 61.4%（对照 savedChars/totalChars 的去重累计 42.8%）。

### Added
- `scripts/token-saver-stats.mjs`：新增 `perRequest { n, total, after, savedPct }`（按 afterRoleChars 事件汇总）；输出一行「每请求实际压缩: …」。
- docs/token-saver.md 实机段加 perRequest 一行。

### 实机（1.131.0，1288 条）
- savedChars 518,205,202 / totalChars 1,210,880,301 = 42.8%；savedTokens 172,743,234；stale 2065 条 / 320,811,163 字符；afterRoleChars 779 条；cached 749 条；账差 n=779 sum 53,238,941 max 188,923 min −48。
- 每请求实际压缩：779 条 Σtotal 785,022,529 → Σafter 302,676,354 = 61.4%。

### 回滚
- 回到 v1.134.0（commit 74cacb3 / release v1.134.0）。

## [1.134.0] - 2026-12-19

> 收尾：docs/token-saver.md 实机段更新到 1.131.0 最终数据（1279 条、savedPct 42.8%、cached 528 条）；目标达成（验收报告 docs/token-saver-acceptance.md）。

### Docs
- docs/token-saver.md 实机段：1279 条（savedChars 514,794,825 / totalChars 1,203,178,356 = 42.8%；savedTokens 171,606,311；stale 2056 条 / 319,475,671 字符；afterRoleChars 770 条；cached 528 条；账差 n=770 sum 52,146,494 max 188,923 min −48）。
- 最近一条：total 846,593 → saved 377,226（44.6%）；before system 494,892 / user 122,179 / assistant 21,484 / tool 208,038 → after system 179,043 / user 60,838 / assistant 21,484 / tool 90,004。

### 回滚
- 回到 v1.133.0（commit 2bd1041 / release v1.133.0）。

## [1.133.0] - 2026-12-19

> 新增 docs/token-saver-acceptance.md 验收报告：目标对照、6 机制、实机 1272 条 42.8%、验证、已知问题。

### Docs
- `docs/token-saver-acceptance.md`：目标 7 项对照表 + 6 个机制表 + 实机数据（1272 条、42.8%、cached 365 条、账差 n=763 sum 51,350,973）+ 验证（93 tests / bench 33.5ms / replay-user-dedup 35.0% / verifyEntities missing 0）+ 已知问题。

### 实机（1.131.0，1272 条）
- savedChars 512,164,986 / totalChars 1,197,317,689 = 42.8%；savedTokens 170,729,604；stale 2049 条 / 318,436,955 字符；afterRoleChars 763 条；cached 365 条；账差 n=763 sum 51,350,973 max 188,923 min −48。
- 最近一条：total 831,939 → saved 374,420（45.0%）；before system 494,892 / user 117,822 / assistant 20,522 / tool 198,703 → after system 179,043 / user 59,287 / assistant 20,522 / tool 86,762。

### 回滚
- 回到 v1.132.0（commit 562ebc6 / release v1.132.0）。

## [1.132.0] - 2026-12-19

> 修正 v1.131.0：`cached` 是缓存命中的**条数**（`cached += 1`），不是字符；新增 `cachedSavedChars`（命中省量）到返回 / 事件 / stats。

### Fixed
- `lib/core/token-saver.js`：`cachedSavedChars = Σ(text.length − hit.length)`（缓存命中时累加），返回对象加 `cachedSavedChars`。
- `lib/index.js`：request-compress 事件加 `cachedSavedChars: cr.cachedSavedChars`。
- `scripts/token-saver-stats.mjs`：输出改为「缓存命中 cached: N 条 | cachedSavedChars X 字符（不计 savedChars）」；JSON 加 cachedSavedTotal。
- docs/token-saver.md 已知问题第 1 条修正（cached 是条数，cachedSavedChars 才是省量）。
- 测试 93（v1.131.0 用例加断言 cachedSavedChars === 首次 savedChars）。

### 验证线索
- 实机 1.131.0 同请求两次（total 1,594,988）：saved 1,167,486（diff −47）→ 1,145,173（diff 22,266，cached 27 条）→ 差 22,313 = 缓存命中的省量。
- 实机（1.131.0，1262 条）：savedChars 505,685,374 / totalChars 1,186,292,099 = 42.6%；savedTokens 168,569,608；stale 2024 条 / 314,643,753 字符；afterRoleChars 753 条；账差 n=753 sum 50,530,102 max 188,923 min −48。

### 回滚
- 回到 v1.131.0（commit 8600183 / release v1.131.0）。

## [1.131.0] - 2026-12-19

> 账差定位：`afterRoleChars` 合计与 `totalChars − savedChars` 的差 = 缓存命中（cached）的省量（savedChars 只在首次压缩 fresh 时计入，缓存命中不重复计）。1.131.0 起 request-compress 事件带 `cached` 字段；stats 输出 cachedTotal。

### Fixed
- 账差之谜：事件 total 466,450 → saved 49,988，差 94,103 = tool 缓存命中（164,532 → 70,429）；savedChars 只计 fresh。
- `lib/index.js`：request-compress 事件加 `cached: cr.cached`。
- `scripts/token-saver-stats.mjs`：汇总 cachedTotal（历史事件无该字段 → 0），输出一行「缓存命中 cached（不计 savedChars）」。
- docs/token-saver.md 已知问题第 1 条改为「已定位」；测试 92 → 93（缓存命中不计 savedChars）。

### 实机（1.121.0，1239 条）
- savedChars 490,524,026 / totalChars 1,160,948,756 = 42.3%；savedTokens 163,515,313；stale 1964 条 / 305,454,941 字符；afterRoleChars 730 条；账差 n=730 sum 49,355,600 max 188,923 min −48。

### 回滚
- 回到 v1.130.0（commit 496354c / release v1.130.0）。

## [1.130.0] - 2026-12-19

> 文献扫描（2026）：10 篇 context/prompt compression 论文 —— Recoverable Context Compression（2612.12493）、Lossless Prompt Compression（2604.13066）、FOCUS（2609.37590）、Active Context Compression（2601.07190）、Acon（2510.00615）、DAPC、FRUGALPROMPT、Spectral-LSH、BEAVER、In-Model Soft Tokens。无必须落地借鉴点。

### Docs
- work/token-saver-research-round51-2026-12-19.md：10 篇论文对照表。

### 实机（1.121.0，1190 条）
- savedChars 463,114,081 / totalChars 1,112,242,830 = 41.6%；savedTokens 154,377,444；stale 1856 条 / 288,928,025 字符；afterRoleChars 681 条；账差 n=681 sum 46,720,417 max 188,923 min −48。
- 最新一条：total 1,410,687 → saved 969,215（68.7%）；before system 934,171 / user 315,324 / assistant 86,876 / tool 74,316 → after system 174,431 / user 105,893 / assistant 86,876 / tool 53,686。

### 回滚
- 回到 v1.129.0（commit ec9c9d4 / release v1.129.0）。

## [1.129.0] - 2026-12-19

> verifyEntities 对 last 5 system 压缩前后检查：critical 实体 missing 0（before 808,299 → after 179,162，saved 629,137，changed 6）；压缩后 system 行级重复 21 行 / 4,306 字符（≥40），未做——代码块内行去重会破坏 TS 类型定义。

### Docs
- docs/token-saver.md 已知问题加两条：system 行级重复 4,306 字符（不做 + 原因）、verifyEntities missing 0。
- 实机（1.121.0，1177 条）：savedChars 460,695,839 / totalChars 1,104,637,210 = 41.7%；savedTokens 153,571,224；stale 1848 条 / 287,703,809 字符；afterRoleChars 668 条；账差 n=668 sum 45,765,972 max 188,923 min −48；最新一条 total 430,426 → saved 42,808（9.9%）。

### 回滚
- 回到 v1.128.0（commit 4b69a11 / release v1.128.0）。

## [1.128.0] - 2026-12-19

> system 跨消息重复大块去重：≥200 字符、按空行分段、在 ≥2 条 system 中出现 → 除最后一份外替换为「[[NXTS 重复块]」标记（rc 去重之后跑）。实机验证：压缩后重复块 2 个 / 1,112 字符 → 0；last 5 system saved 628,105 → 629,137。

### Added
- `lib/core/token-saver.js`：rc 去重之后新增「system 跨消息重复大块去重」（≥200 字符 / 按 `\n{2,}` 分段 / 除最后一份外替换为 `[[NXTS 重复块] 与 system 消息 #N 相同（原 N 字符已省略）`），原文进 archives。
- 测试 90 → 92（重复块替换 + 单条 system 不动）。
- docs/token-saver.md 机制表加一行（6 机制）。

### 实机（1.121.0，1161 条）
- savedChars 457,260,953 / totalChars 1,094,990,503 = 41.8%；savedTokens 152,426,082；stale 1836 条 / 285,867,485 字符；afterRoleChars 652 条；账差 n=652 sum 44,706,316 max 188,923 min −48。
- 最新一条（无 stale 短请求）：total 410,520 → saved 39,873（9.7%）；user 87,256 → 47,383；tool 128,869 → 53,045。

### 回滚
- 回到 v1.127.0（commit 376b781 / release v1.127.0）。

## [1.127.0] - 2026-12-19

> 新增 scripts/replay-user-dedup.mjs（按会话分组离线回放 user 重复行去重）；实测 9 会话 / 246 条 user → before 257,415 → after 167,393（35.0%）。

### Added
- `scripts/replay-user-dedup.mjs`（`--recent N` / `--json`）：读 sessions 的 user/message 文本（.jsonl / .jsonl.zstd），按 session 分组跑 compressRequestMessages，输出 sessions / messages / before / savedChars / after / savedPct / changed。
- 实测：9 会话 / 246 条 user（每会话最近 100 条）→ before 257,415 → after 167,393，savedChars 90,022（35.0%），changed 175。
- 测试 89 → 90（2 个会话 → sessions 2 / savedChars > 0）。
- 注：跨会话合并会失真（不同会话的重复行不应互去），所以按 session 分组。

### 实机（1.121.0，1149 条）
- savedChars 454,016,616 / totalChars 1,087,174,672 = 41.8%；savedTokens 151,344,483；stale 1824 条 / 284,031,161 字符；afterRoleChars 640 条；账差 n=640 sum 44,004,793 max 188,923 min −48。
- 最新一条（无 stale 的短请求）：total 395,010 → saved 36,938（9.3%）；user 82,608 → 45,670；tool 119,190 → 49,459。

### 回滚
- 回到 v1.126.0（commit 03c0e8e / release v1.126.0）。

## [1.126.0] - 2026-12-19

> replay-request-compress 的「非 tool 不变」文案修正为「占位 system/user 不变」（真实 system/user 的压缩由 token-saver.test 覆盖）；实机 1133 条 savedPct 41.8%。

### Changed
- `scripts/replay-request-compress.mjs`：占位 system/user 内容 "…(not compressed)" → "…(placeholder)"；注释与输出文字改为「占位 system/user 不变」，并说明真实 system/user 的压缩由 token-saver.test 覆盖。
- `test/replay-request-compress.test.mjs`：断言文案同步。

### 实机（1.121.0，1133 条）
- savedChars 450,661,517 / totalChars 1,078,001,851 = 41.8%；savedTokens 150,225,953；stale 1812 条 / 282,194,837 字符；afterRoleChars 624 条；账差 n=624 sum 43,115,439 max 188,923 min −48。
- 最新一条：total 1,403,516 → saved 967,207（68.9%）；before system 934,171 / user 310,974 / assistant 85,841 / tool 72,530 → after system 174,431 / user 104,152 / assistant 85,841 / tool 51,900。

### 回滚
- 回到 v1.125.0（commit 87e55d7 / release v1.125.0）。

## [1.125.0] - 2026-12-19

> 注入解剖：最近 40 条 user（62,076 字符）里【DSH 插件工具箱·…】注入段占 39.4%（阶段树 16,029 / 相关记忆 8,028 / 上下文 423）；user 去重后 −66.2%。

### Docs
- docs/token-saver.md 新增「注入解剖」小节；实机 1.121.0 更新（1098 条：savedChars 424,489,754 / totalChars 1,036,298,019 = 41.0%；savedTokens 141,501,085；stale 1706 条；afterRoleChars 589 条；账差 n=589 sum 41,440,083 max 188,923 min −48；最新一条 1,379,918 → 957,227，69.4%）。

### 回滚
- 回到 v1.124.0（commit 41e64ba / release v1.124.0）。

## [1.124.0] - 2026-12-19

> docs/token-saver.md 实机段更新到 1.121.0 最新数据：1087 条 request-compress、savedPct 40.8%、最新一条 46.8%。

### Docs
- docs/token-saver.md：实机段（1087 条：savedChars 417,379,700 / totalChars 1,022,396,455 = 40.8%；stale 1680 条；afterRoleChars 578 条；账差 n=578 sum 39,744,128 max 182,879 min −48；最新一条 1,232,091 → 576,245，46.8%）。

### 回滚
- 回到 v1.123.0（commit 340c12e / release v1.123.0）。

## [1.123.0] - 2026-12-19

> user 重复行去重阈值再降：DUP_MIN 40 → 20。阈值扫描（最近 300 条 user，351,324 字符）：15→78.1%、20→76.4%、25→75.7%、30→72.2%、40→71.1%；短于 marker 长度的行因 dSaved<=0 自动跳过。

### Changed
- `lib/core/token-saver.js`：`DUP_MIN = 40 → 20`（注释补「短于 marker 的行因 dSaved<=0 自动跳过」）。
- `docs/token-saver.md`：阈值文字同步（≥20 字符）。
- 测试 88 → 89。

### 阈值扫描（最近 300 条 user，351,324 字符）
- 15 → 78.1% | 20 → 76.4% | 25 → 75.7% | 30 → 72.2% | 40 → 71.1%

### 实机（1.121.0，1060 条）
- savedChars 395,071,078 / totalChars 986,818,211 = 40.0%；savedTokens 131,693,973；stale 1590 条 / 247,788,902 字符；afterRoleChars 551 条；账差 n=551 sum 37,838,117 max 176,835 min −48。
- 最新一条：total 1,351,463 → saved 945,319（70.0%）；before user 281,538 → after 96,003（−65.9%）。

### 回滚
- 回到 v1.122.0（commit 9c91cbc / release v1.122.0）。

## [1.122.0] - 2026-12-19

> docs/token-saver.md 实机数据更新到 1.121.0：1036 条 request-compress、savedPct 39.5%、最新一条 70.2%；user 去重 −65.6%。

### Docs
- docs/token-saver.md：实机段换成 1.121.0 数据（含账差 / DUP_MIN 40 的 user 去重进展 / 性能）。

### 回滚
- 回到 v1.121.0（commit 64752ff / release v1.121.0）。

## [1.121.0] - 2026-12-19

> 实机已重启到 1.120.0：DUP_MIN 40 生效 —— 最近 20 条 user 消息去重 41.4% → 55.0%；累计 savedPct 35.3%。

### Verified（1.120.0，pid 273488，2026-12-19T02:06:19Z 启动）
- token-saver-stats：request-compress 889 条，savedChars 281,952,732 / totalChars 797,691,368 = 35.3%，savedTokens 93,986,668；stale 1063 条 / 166,118,024 字符；afterRoleChars 380 条；账差 n=380 sum 27,750,357 max 158,544 min −48。
- 最近 20 条 user：before 2,953,118 → after 1,328,965 = −55.0%（1.113.0 时 −41.4% → DUP_MIN 40 生效）。
- 最新一条：total 1,186,507 → saved 573,165（48.3%）；u 159,521 → 75,172；s 661,916 → 179,186；t 336,018 → 171,388。

### 回滚
- 回到 v1.120.0（commit ab54cb6 / release v1.120.0）。

## [1.120.0] - 2026-12-19

> 新增 scripts/bench-request-compress.mjs：合成 ~1.35M 字符的 messages 基准，实测 avg 33.5ms（min 23.4 / max 48.6，3 次）。

### Added
- `scripts/bench-request-compress.mjs`（`--runs N` / `--json`）：合成 37 条 messages（1,346,180 字符，含 stale / run_code 块 / user 重复行 / 24 条 tool）→ 输出 avg/min/max ms、changed、savedChars、afterChars。
- 测试 87 → 88（脚本可跑断言）；`docs/token-saver.md` 验证命令加 bench。
- 真实量级 RN 抽测：53 条 / 525,229 字符（3 次）→ 14ms / 7ms / 6ms。

### 回滚
- 回到 v1.119.0（commit f2769f4 / release v1.119.0）。

## [1.119.0] - 2026-12-19

> token-saver-stats 加账差检测（accountingDiff）：afterRoleChars 合计 vs totalChars − savedChars。实机 328 条：sum 23,378,832、max 152,295、min −42。

### Added
- `scripts/token-saver-stats.mjs`：`--json` 输出新增 `accountingDiff { n, sum, max, min }`，普通输出加一行「账差 totalChars-savedChars-afterSum」。

### 账差观察（未定位）
- 333 条 afterRoleChars 中 326 条 diff > 1000；diff 集中在 76,346（stale 461,634）与 152,295（stale 324,921）。
- diff 为正 → savedChars 保守低报（实际减少更多）。
- 复现尝试均 diff≈0：tool string / tool array / deepDepth 24 / 用真实 system+user+tool 事件构造的 33 条 messages（diff −6）。未定位；记录在案。

### 实机（1.113.0，837 条）
- savedChars 245,264,123 / totalChars 734,879,257 = 33.4%；savedTokens 81,756,627；stale 909 条 / 142,055,406 字符；afterRoleChars 328 条。

### 回滚
- 回到 v1.118.0（commit 9434874 / release v1.118.0）。

## [1.118.0] - 2026-12-19

> user 重复行去重阈值 DUP_MIN 60 → 40：最近 300 条 user 样本里可去重从 57.0% 升到 68.8%（+11.8pp）。

### Changed
- `lib/core/token-saver.js`：`DUP_MIN = 60 → 40`（user 跨消息重复行去重的行长度阈值）。
- `docs/token-saver.md`：阈值文字同步（≥40 字符）。
- 测试 86 → 87。

### 阈值扫描（最近 300 条 user，328,524 字符）
- 40 → 68.8% | 50 → 65.3% | 60 → 57.0% | 80 → 44.2% | 100 → 42.6% | 150 → 35.0%

### 回滚
- 回到 v1.117.0（commit 372d8db / release v1.117.0）。

## [1.117.0] - 2026-12-19

> 开源项目扫描（2026）：llm-token-saver-rs / ContextIQ / ai-pipeline-assignment；无必须落地的借鉴点，纯文档。

### Docs
- work/token-saver-projects-round39-2026-12-19.md：3 个项目对照 + 抓取超时记录 + 结论。

### 回滚
- 回到 v1.116.0（commit f2a41df / release v1.116.0）。

## [1.116.0] - 2026-12-19

> tokenSaver.deep-depth 建议的 detail 补上 80 条真实 tool 的 deepDepth 扫描数据；实机累计到 750 条 request-compress、savedPct 30.1%。

### Changed
- `suggestionsFor("tokenSaver")` 的 deep-depth 建议 detail：追加「80 条真实 tool 扫描：0→27.0%、8→72.9%、12→71.6%、24→67.5%、48→52.8%（保守 24，更省 12）」。
- 测试 86（v1.106 用例加断言 72.9% / 67.5%）。

### 实机（1.113.0，750 条）
- savedChars 192,517,891 / totalChars 639,709,165 = 30.1%；savedTokens 64,173,603；stale 699 条 / 109,205,217 字符；afterRoleChars 241 条。
- 最新一条：total 1,095,069 → saved 541,141；before system 661,916 / user 127,480 / assistant 21,854 / tool 283,819 → after system 179,186 / user 69,111 / assistant 21,854 / tool 149,482。

### 回滚
- 回到 v1.115.0（commit a3afa57 / release v1.115.0）。

## [1.115.0] - 2026-12-19

> 新增 docs/token-saver.md：省 Token 子插件能力总览（5 个机制 + 实机数据 + 14 个配置键 + 5 条建议 + 4 条验证命令 + 2 条已知问题）。

### Docs
- `docs/token-saver.md`（2,506 字符）。

### 回滚
- 回到 v1.114.0（commit ffcf766 / release v1.114.0）。

## [1.114.0] - 2026-12-19

> 实机已重启到 1.113.0：1.110 的 user 重复行去重在实机生效（最近 30 条 user 减 41.4%）；最新一条 total 1,087,629 → saved 652,628（60.0%）。附 deepDepth 参数扫描。

### Verified（1.113.0 实机，pid 285380，2026-12-19T00:13:22Z 启动）
- token-saver-stats：request-compress 709 条，savedChars 168,755,328 / totalChars 596,997,460 = 28.3%，savedTokens 56,252,093；stale 610 条 / 95,190,603 字符；afterRoleChars 203 条。
- 最新一条：total 1,087,629 → saved 652,628（60.0%）；before system 808,250 / user 69,212 / assistant 5,075 / tool 205,092 → after system 180,189 / user 44,687 / assistant 5,075 / tool 141,077。
- user 去重：afterRoleChars 最近 30 条中 25 条 user 减少；before 3,336,333 → after 1,953,989 = −41.4%（例：226,432→82,096）。
- deepDepth 扫描（80 条真实 tool，113,486 字符）：0→27.0%、8→72.9%、12→71.6%、24→67.5%、48→52.8%（实机 config 保持 24）。

### 回滚
- 回到 v1.113.0（commit 92cb2ea / release v1.113.0）。

## [1.113.0] - 2026-12-19

> 离线验证 1.110 的 user 重复行去重：最近 100 条 user 消息 116,982 → 省 52,178（44.6%），after.user 64,804；最近 300 条 144,106 / 321,879（44.8%）。

### Verified
- 用 session-6f155358 的真实 user/message 文本（最近 100 / 300 条）跑 compressRequestMessages：
  - 100 条：total 116,982 → saved 52,178（44.6%），after.user 64,804，changed 85。
  - 300 条：total 321,879 → saved 144,106（44.8%）。
- 踩坑：Node ESM 在同一进程里对同一 file URL 复用旧模块实例 —— 重新 import 需带 `?v=N`；本次先得 0 saved 的假象，加 query 重载后正常。1.110 逻辑无误。

### 回滚
- 回到 v1.112.0（commit 5a2d000 / release v1.112.0）。

## [1.112.0] - 2026-12-19

> 新增只读统计脚本 scripts/token-saver-stats.mjs：一条命令看实机 request-compress 的累计账（省字符 / 省率 / stale / afterRoleChars / 最近一条）。

### Added
- `scripts/token-saver-stats.mjs`（只读；支持 `[file]` 与 `--json`；默认 `$TOOLBOX_DATA_DIR` 或 `~/.dsh/omnimem/toolbox/token-saver-events.jsonl`）：聚合 request-compress 事件。
- 实机跑（594 条）：savedChars 124,659,907 / totalChars 500,604,497 = 24.9%；savedTokens 41,553,413；stale 453 条 / 70,869,364 字符；afterRoleChars 85 条。

### 回滚
- 回到 v1.111.0（commit 236bba6 / release v1.111.0）。

## [1.111.0] - 2026-12-19

> suggestionsFor("tokenSaver") 新增 tokenSaver.compress-off：enabled=true 但 compressRequest 未开（默认 false）时提示 —— 否则请求层压缩整条链路都不跑。

### Added
- `suggestionsFor("tokenSaver")` 新增 `tokenSaver.compress-off` 建议（`enabled === true` 且 `compressRequest !== true` 时；`enabled === false` 只报 enable）。
- 测试 85 → 86；旧「配置全正常应无建议」用例的 config 补 `compressRequest: true`。

### 回滚
- 回到 v1.110.0（commit 603cda7 / release v1.110.0）。

## [1.110.0] - 2026-12-19

> user 消息里跨消息重复的模板行（goal 包装 / 记忆块 / 阶段树）只保留最后一份 —— 实机 session 的 user 文本 1,925,198 字符里 75.9% 是重复行。

### Added
- `compressRequestMessages`：对 role=user 的整行（trim ≥60 字符、不含 TS_MARK）做跨消息去重 —— 出现 ≥2 次的行，除最后一份（messages 中最后出现该行的消息）外改为 `[[NXTS 重复行] 与后文相同（原 N 字符；已省略）`；content 形状保持不变（shapeContent）；原文进 archives；幂等。
- 测试 84 → 85。

### 实测依据（当前会话 session-6f155358 的 user/message 1809 条）
- user 总字符 1,925,198；重复长行（≥40）463 种，可去重 1,461,014（75.9%）。
- 最重复：Continue working…（n=287, len 514）、This session has a fresh persistent PTC…（251, 190）、记忆块 m-7879…（178, 252）等。

### 回滚
- 回到 v1.109.0（commit 9d41518 / release v1.109.0）。

## [1.109.0] - 2026-12-19

> role-top 阈值 50% → 40%：压缩后最大头不再常超一半（实机 after：user 44% / system 38%），40% 让「相对大头」也能得到提示。

### Changed
- `suggestionsFor("tokenSaver")` role-top 触发阈值 topP >= 50 → >= 40。
- 测试 83 → 84（45% 报、30% 不报）。

### 回滚
- 回到 v1.108.0（commit ec285f8 / release v1.108.0）。

## [1.108.0] - 2026-12-19

> 实机已重启到 1.107.0（pid 284128）：afterRoleChars 首次有数据（9 条）。

### Verified
- 1.107.0 进程 pid 284128（2026-12-18T23:13:39Z 启动）；request-compress 518 条，带 afterRoleChars 9 条。
- 例（无 stale）：total 620,375 → saved 147,676（23.8%）；after：system 174,195 / user 202,907 / assistant 53,635 / tool 29,666。
- 例（stale 2）：total 929,474 → saved 559,398（60.2%）；after：system 179,186 / user 90,033 / assistant 12,967 / tool 87,932。
- 观察：压缩后最大头变为 user（202,907，约 44%）→ 对话正文，按设计不压；system 174,195（其中最新 instructions 的 run_code 文档 ~16 万是必要内容）。
- 无 content.some 错误。

### 回滚
- 回到 v1.107.0（commit f82eea8 / release v1.107.0）。

## [1.107.0] - 2026-12-19

> suggestions 排序：buildTokenReport 的 suggestions 按 estSaving 降序（预估收益大的在前）。

### Changed
- `buildTokenReport`：`suggestions = [...].reduce(...)` 之后加 `.sort((a, b) => (Number(b.estSaving) || 0) - (Number(a.estSaving) || 0))`。
- 测试 82 → 83。

### 回滚
- 回到 v1.106.0（commit 5175583 / release v1.106.0）。

## [1.106.0] - 2026-12-19

> suggestionsFor("tokenSaver") 新增 tokenSaver.deep-depth：tool 占比 ≥10% 且 deepDepth 未开（默认 0）时提示开深压。

### Added
- `suggestionsFor("tokenSaver")` 新增 `tokenSaver.deep-depth` 建议（条件：`tokenSaver.deepDepth` 未开且 tool 在当前构成里 ≥10%；estSaving = tool 字符 × 0.25 / 3；detail 给回放数据 68.0%→78.3%、建议设 24）。
- 测试 81 → 82。

### 回滚
- 回到 v1.105.0（commit 67af0d6 / release v1.105.0）。

## [1.105.0] - 2026-12-19

> 文献跟进（2026 新论文）+ 实机收官数据记录；无代码行为改动。

### Docs
- 文献（work/token-saver-research-round29-2026-12-19.md）：Recoverable Context Compression（arXiv 2612.12493）↔ archives 回读；FOCUS（2609.37590）↔ critical 实体保留 / verifyEntities；StateComp（2609.27298）、Acon（2510.00615）、Prompt Compression in the Wild（2604.02985）、Tools Need Not Speak in Text（2611.06500）、AGORA（2605.26596）、MT-OSC（2604.08782）。
- 实机（1.101.1，最新一条）：total 873,446 → saved 482,772（55.3%）；roleChars 压缩前 system 661,916 / user 74,637 / assistant 9,424 / tool 127,469。
- top：You are an AI agent… 176,991→14,150；instructions 161,318 原样；stale 144,848→59；tool 11,644→6,720、9,534→6,611。
- 判断：请求层剩余大头 = 最新 instructions 的 run_code 文档 163,505 + 主 system 14,150 + tool 127k + user 75k；run_code 文档为模型写代码所需，不压 → 请求层压缩到合理瓶颈。

### 回滚
- 回到 v1.104.0（commit f61865a / release v1.104.0）。

## [1.104.0] - 2026-12-19

> 建议指向「剩余大头」：有 afterRoleChars（压缩后构成）时 role-top 改按压缩后算（title 用「压缩后字符构成里」）。

### Changed
- `suggestionsFor("tokenSaver")` 的 role-top：`afterRoleChars` 总量 > 0 时用它算占比并改写 title 前缀（压缩后字符构成里…），否则回退 `roleChars`（旧行为不变）。
- 测试 80 → 81。

### 实机数据（1.101.1 进程 pid 278848）
- 带 staleCount 151 条：savedChars 48,601,539 / totalChars 116,115,383 = 41.9%。
- 注意：boot-probe version 1.103.0 但进程 pid 仍是 22:16 启动的那个 → 内存仍是 1.101.1 代码（afterRoleChars 事件字段尚未出现：0/396）；需再次重启才加载 1.102+。

### 回滚
- 回到 v1.103.0（commit f4c9609 / release v1.103.0）。

## [1.103.0] - 2026-12-19

> afterRoleChars 接到两个展示面：toolbox_token_report 文本 + 客户端设置页；报告里能看到请求层细分（省字符 / 省率 / 过期 instructions 条数）。

### Changed
- `lib/tools/token.js`：`toolbox_token_report` 文本在「按子插件分账」后新增一行「请求层压缩（N 次）：省 X 字符 ≈ Yt · 省率 Z% · 过期 instructions N 条（M 字符）」。
- `lib/client/11-page-settings.js`：设置页新增「压缩后构成」行（与面板「压缩后构成」一致）；重建 lib/client.js（4274 行 / 253,961 字节）。

### 回滚
- 回到 v1.102.0（commit c3fe1be / release v1.102.0）。

## [1.102.0] - 2026-12-19

> 实机验证 1.101.1：崩溃修复生效（content.some 错误 0 条），1.97–1.101 的 system 去重开始大额生效；新增 afterRoleChars（压缩后角色构成）。

### Added
- `compressRequestMessages` 返回 `afterRoleChars`（对 out 再算一遍 system/user/assistant/tool/other 字符）；`summarizeTokenSaverEvents` 累加；`buildTokenReport.requestCompress` 透传（两分支）；`lib/index.js` 事件写 `afterRoleChars`。
- 面板 renderTokenSaver 新增「压缩后构成」行（排在「字符构成」后）。
- 测试 79 → 80。

### 实机验证（1.101.1，29 条 request-compress）
- savedChars 10,978,540 / totalChars 23,499,338 = 46.7%；staleChars 5,553,943（staleCount 36）+ 其它去重 5,424,597；savedTokens 3,659,535；28/29 条 savedChars > 100k。
- 最新一条：total 659,230 → saved 315,758（47.9%，staleChars 148,388）。
- content.some 错误事件 0 条 → 形状修复生效。

### 回滚
- 回到 v1.101.1（commit 9eda058 / release v1.101.1）。

## [1.101.1] - 2026-12-19

> 修 bug：1.97/1.99 把 system 消息的数组 content 改写成字符串，DSH 宿主对 content 调 .some 时报「content.some is not a function」，那一轮直接失败。

### Fixed
- `lib/core/token-saver.js`：新增 `shapeContent(orig, text)` —— 改写 system 消息文本时保持原 content 形状：数组→数组（`[{type:"text",text}, ...非 text 块]`），字符串→字符串。stale（1.97）与 run_code 重复块（1.99）两处改用 `shapeContent`。
- 测试 79：v1.97 / v1.99 用例补形状断言（数组保持数组、字符串保持字符串）。

### 回滚
- 回到 v1.101.0（commit e8e87f0 / release v1.101.0）。

## [1.101.0] - 2026-12-19

> 实机 roleChars 最新一条：user 284,999 / assistant 90,479（合计 36%）—— 建议不再一句「暂未做」，而是明确说对话正文不压 + 长会话走 toolbox_handoff。

### Changed
- `suggestionsFor("tokenSaver")`：role-top 为 user 或 assistant 时文案改为「user/assistant 是对话正文，不做请求层压缩（避免降智）；长会话可考虑新会话 + toolbox_handoff 交接。」
- 测试 78 → 79。

### 实机数据（1.96.0，最新一条 request-compress）
- roleChars：system 483,157 · user 284,999 · assistant 90,479 · tool 175,504（totalChars ≈ 1,034,139）。
- 结论：system 两层去重（1.97/1.99）待重启生效；user/assistant 合计 36% 属对话正文，不压。

### 回滚
- 回到 v1.100.0（commit 6cb0396 / release v1.100.0）。

## [1.100.0] - 2026-12-19

> 离线验证 1.97+1.99 的效果 + 建议文案跟上（system 两层去重）。

### Changed
- `suggestionsFor("tokenSaver")`：role-top 为 system 时文案改为「system 已做两层去重（过期 instructions 只留最新、run_code 文档块跨 system 只留一份）；剩余若仍占大头，多为主 system 提示 + 最新 instructions（必要内容）」；saturated 文案补「tool 深压 / 过期 instructions / 重复 run_code 文档块」。
- 测试 77 → 78。

### 离线验证（decoded.tmp.jsonl 最后 3 条 system/message，2026-12-14 数据）
- 3 条 system：total 503,361 字符 → 压缩后约 186k（省 323,219 字符 = 64.2%，≈107,740 token）；staleCount=1（staleChars 152,655）；其余为 run_code 文档块去重；幂等 changed=0。

### 文献（2026，只记录不落地，work/token-saver-research-round22-2026-12-19.md）
- DAPC（arXiv 2612.08622v1）、CompactionBench（Microsoft, 2026-10）、BEAVER（arXiv 2603.19635）、Agentic Context Management（arXiv 2607.21503）、Faithful Query-Aware Compression of LLM Agent Tool Output（Zenodo）、COMI（ICLR 2026）、Context Compression for LLM Agents Survey（EMNLP 2026）、SALT。

### 回滚
- 回到 v1.99.0（commit 64865fa / release v1.99.0）。

## [1.99.0] - 2026-12-19

> 同一份 163,505 字符的 `## Writing code for run_code` 文档在多条 system 消息里反复出现 → 只保留最新一份。

### Added
- `compressRequestMessages`：对含 `## Writing code for run_code` 文档块的所有 system 消息做块级去重——保留 messages 中最后一条出现该块的 system 消息的该块，其它 system 消息截到块头前 + `[[NXTS 重复块] 与 system 消息 #N 的 run_code 文档相同（… 字符已省略）`；原文进 archives，标记带 TS_MARK 幂等。
- 测试 76 → 77。

### 实测（session 分析，6f155358 会话的 system/message 事件）
- system/message 200 条：18 条「You are an AI agent…」全部含 run_code 文档（len 129,706–181,567）；57 条「The following replaces the earlier instructions…」中 40 条含；其它 system 消息（armor、Timeline、Agent Teams…）也各含 1 份 → 同一份 163,505 字符文档被多条 system 消息复制。
- 预期：system 的三条（181,534 + 164,914 + 148,444）在 1.97 后仍残留 2 份该文档；1.99 再去掉一份 163,505 字符（≈54k token）。

### 回滚
- 回到 v1.98.0（commit 716dc98 / release v1.98.0）。

## [1.98.0] - 2026-12-19

> 过期 instructions 去重的记账：事件 / 汇总 / 报告 / 面板都能看到「去重了几条、省了多少字符」。

### Added
- `compressRequestMessages` 返回新增 `staleCount` / `staleChars`（本次过期 system instructions 去重条数与省下字符）。
- `summarizeTokenSaverEvents` 累加 `staleCount` / `staleChars`；`buildTokenReport.requestCompress` 透传（缺省 0）。
- `lib/index.js`：request-compress 事件写入 `staleCount` / `staleChars`。
- 面板 renderTokenSaver 新增「过期 instructions」行（N 条 · 省 X 字符）。
- 测试 76（v1.97 用例补 stale 断言 + summarize / report 断言）。

### 回滚
- 回到 v1.97.0（commit 8be5c1d / release v1.97.0）。

## [1.97.0] - 2026-12-19

> 实机发现：请求里 71.7% 的字符是 system（一份 tools:sdk instructions 就 16 万字符）。过期 instructions 只保留最新一条。

### Added
- `compressRequestMessages`：system 消息里被明确声明作废/替换的 instructions（含 `The following replaces the earlier instructions from …`、`The earlier instructions supplied by MCP server … no longer apply.`）只保留 messages 中最后一条；更早的整份替换为 `[[NXTS 过期 instructions] 已被后续 system 消息替换（原 N 字符；原文可回读）`，原文进 archives（fold-archive），标记带 TS_MARK 幂等。
- 测试 75 → 76。

### Changed（工具链）
- `scripts/check-syntax.mjs`：670 个文件的 `node --check` 从逐个 `execFileSync`（≈174s）改为 8 并发 `execFile`（≈36s），语义不变（仍走子进程，避免「能 import 但有语法错」被 try/catch 掩盖）；`npm test` 全程 286s。

### 实测（0.3.0-rc.4 实机，v1.96.0 起带 roleChars 的 21 条 request-compress）
- 累计 roleChars：system 71.7% · user 8.9% · assistant 1.7% · tool 17.7% · other 0%。
- 最新一条：system 494,892 / total 789,575 字符（62.7%）—— 三条 system 消息 181,534 + 164,914 + 148,444 字符；其中后两条以「The earlier instructions … no longer apply / The following replaces …」开头，各是一份含 163,505 字符 `## Writing code for run_code` 的 instructions 全文。后条替换前条 → 旧的整份作废。
- 预期：每轮省 ~148k 字符（≈ 50k token）；重启后看 roleChars.system 与 savedChars。

### 回滚
- 回到 v1.96.0（commit d420fcd / release v1.96.0）。

## [1.96.0] - 2026-12-19

> 请求层压缩的二级深压（deepDepth）：老 tool 消息只留头尾，可回读、幂等。

### Added
- `compressRequestMessages(messages, { deepDepth })`：deepDepth>0 时，对「最后 deepDepth 条消息之前」的 tool 消息（文本 ≥400 字符、未带 DEEP_MARK）做二级深压——保留头 160 + 尾 120 字符，中间折叠；原文进 archives（fold-archive）可回读；已带 DEEP_MARK 的跳过（幂等）。
- `export DEEP_MARK = "[[NXTS 深压"`。
- 配置 `tokenSaver.deepDepth`（默认 0=关，范围 0-200；INTERNAL 白名单，不进设置页）；index.js 把 config 的 deepDepth 传给 compressRequestMessages。实机 config 已写 deepDepth=24（备份 config.json.bak-20261219）。
- 测试 74 → 75。

### 回放实测（真机 ~/.dsh/sessions，6 批 / 231 msgs / 1,028,674 chars）
- 仅一级：saved 699,571（68.0%）；加 deepDepth:24：saved 805,936（78.3%）→ 额外 106,365 字符（+10.3 个百分点）。

### 回滚
- 回到 v1.95.0（commit 93aaefa / release v1.95.0）；或把 config 的 tokenSaver.deepDepth 设 0。

## [1.95.0] - 2026-12-19

> Top-5 从「最大 tool 消息」扩到「最大消息」（全角色 + role）：大头是谁、什么角色一眼看到。

### Added
- `compressRequestMessages` 的 `top` 覆盖所有角色（不再只看 tool）+ 每项带 `role` 字段；<200 字符的小消息不占位。roleChars 给比例，top 给具体哪条消息。
- 面板 renderTokenSaver：「最大 tool 消息」→「最大消息（Top 5）」，显示 `role before→after 字符`。

### Tests
- 73 → 74（top 全角色 / role / ≥200 过滤）。

### 回滚
- 回到 v1.94.0（commit bcca8e2 / release v1.94.0）。

## [1.94.0] - 2026-12-19

> 省 Token 建议从「开关层」提到「内容层」：谁是大头、压缩是否饱和。

### Added
- `suggestionsFor("tokenSaver")`：基于 `requestCompress.roleChars` 给出「请求字符构成里 X 占 N%」建议（占比 ≥50% 才报），并按角色给下一步（tool → 压缩已开，靠减少大输出/自动折叠；其它角色 → 先确认是否值得压、避免降智）。
- `savedPct < 2` 时给出「请求层压缩已饱和」提醒（存量已压过一轮，新增收益只来自新 tool 消息）。
- `buildTokenReport`：facts 注入 requestCompress，建议并入 report.suggestions。
- 测试 72 → 73。

### 回滚
- 回到 v1.93.0（commit 88794be / release v1.93.0）。

## [1.93.0] - 2026-12-19

> 请求层压缩报告加「字符构成」：72 万字符的大头在哪，一眼看到。

### Added
- `compressRequestMessages` 返回新增 `roleChars`（system / user / assistant / tool / other 各角色内容字符数，合计 = totalChars）。
- `summarizeTokenSaverEvents` 汇总新增 `roleChars`（累加）；`buildTokenReport` 的 requestCompress 透传 `roleChars`（缺省全 0）。
- `lib/index.js`：request-compress 事件写入 `roleChars`。
- 面板 renderTokenSaver 加「字符构成」行；设置页省 Token 卡片同。
- 测试 71 → 72（roleChars 分桶 / 累加 / 透传）。

### 实测（0.3.0-rc.4 实机，2026-12-19）
- token-saver-events.jsonl：124 条 request-compress；`changed` 累计 255；`savedChars` 426,879 / `savedTokens` 142,303；`totalChars` 累计 101,477,372 → 全时段 savedPct 0.42%。
- 首条（历史 tool 全量压缩）changed=49 / 省 88,980 / 17.3%；其后多数每条省约 1 千字符 —— 压缩在首次已饱和，之后只压新出现的 tool 消息。

### 回滚
- 回到 v1.92.0（commit 8b57d4b / release v1.92.0）。

## [1.92.0] - 2026-12-19

> DSH 0.3.0-rc.4 兼容 + 性能修复（开两个会话不再卡）。

### Fixed（性能）
- `lib/client/03-fetch.js`：`useToolbox` 从「每个挂载点一个 `setInterval(6000)` + 每次 tick 无条件 `setView` 新对象」改成 **共享单例轮询**（全局一个 interval + 订阅者列表）；数据引用未变时 `setView` 返回 `prev`（React bail-out）；`document.hidden` 时跳过轮询，`visibilitychange` 回前台立刻拉一次。两个会话（每会话 4 个槽位）约 8-10 个定时器 → 1 个。
- `lib/core/store.js`：`readJsonl(maxLines)` 从文件尾按 64KB 块倒读（新增 `readTailText`），不再整份读 + parse；新增 `total`（尾读模式用快速数行 `countFileLines`）。
- `lib/core/metrics.js`：`readMetrics(limit>0)` 走尾部读（metrics.jsonl 1.7MB 不再每 6 秒两次全量解析）。
- `lib/core/state.js`：events 读取 3 次 → 1 次（40 行共用），metrics 读取 2 次（含一次全量 `limit:0`）→ 1 次。

### Fixed（DSH 0.3.0-rc.4 兼容）
- `lib/core/perf/scan.js`：`packageRoots` 追加安装目录内置 node_modules（`process.resourcesPath/app.asar/dsh/node_modules`）—— rc.4 把内置 `@deepseek-ai/*` 收进 asar，profile 里解析不到 → audit 报 5 个 unresolved；补 root 后实测 unresolved 0、present 10、约 306ms。
- `package.json` `dshCompat.tested` → 0.3.0-rc.4（实测：boot-probe 27/27 路由、22/22 工具、slots 4/4）。

### Tests
- 新增 `test/log-tail-poll.test.mjs`（4 例）：readJsonl 尾部读 + total、readMetrics 尾读、perf 内置 root、客户端单例轮询静态断言。

### 升级注意
- 重启 DSH 后生效。

## [1.91.0] - 2026-12-19

### Added — 请求层压缩报告可看「省了多少比例、哪条 tool 消息最占 token」

此前报告只有累计字符/token，看不出占比，也看不出是哪条消息在烧 token。

- `compressRequestMessages` 返回新增 `totalChars`（本次 messages 内容总字符）与 `top`（最大的 5 条 tool 消息：`before` / `after` 字符数 + `head` 首行 ≤60 字符）。
- `summarizeTokenSaverEvents` 汇总新增 `totalChars`、`savedPct`（saved / total × 100，保留 1 位）、`top`（取最新一条事件的 top，代表最近一次请求的最大 tool 消息）。
- `buildTokenReport` 的 `requestCompress` 透传 `totalChars` / `savedPct` / `top`（不传时给 0 与空数组）。
- `lib/index.js`：`request-compress` 事件写入 `totalChars` 与 `top`。
- 展示：客户端设置页「省 Token」KPI 行加「省 X%」；面板 `renderTokenSaver` 的请求层压缩行加百分比，并新增「最大 tool 消息」行（before→after 字符）。
- 测试 68 → **71**（汇总字段、compressRequestMessages 返回、报告透传）。

### 验证
- `node --test test/token-saver.test.mjs` → 71/71；全量 `npm test` exit 0；lint（317 文件）/ client-build / ui-wiring / panel-script 全过。

### 回滚
- 回退到 v1.90.0（commit 66181c5 / release v1.90.0）。仅停用展示：去掉 top/savedPct 相关字段即可（旧事件行缺字段时按 0/空处理）。

## [1.90.0] - 2026-12-19

### Added — 实机验收看「开关 ↔ 证据」是否一致；缓存淘汰不再全清

- `scripts/verify-live.mjs`：tokenSaver 汇总新增 `compressRequestSwitch`（读 config.tokenSaver.compressRequest）；新增检查「请求层压缩开关与证据一致（开关开 → 应有 request-compress 事件）」——开了却没事件判不通过，没开（默认关）不算失败。
- `lib/core/token-saver.js`：请求层压缩缓存达 `cacheMax` 时改为淘汰最旧的一半（Map 插入序），不再 `clear()` 全清 —— 一次清空会让下一轮全量重算（~3s 抖动）。
- 测试：token-saver 67 → **68**（缓存淘汰一半仍保留条目）；verify-live 7 → **8**（开关开没事件 → 判不通过；关 → 跳过）。

### 验证
- `node --test test/token-saver.test.mjs` → 68/68；`node --test test/verify-live.test.mjs` → 8/8；实机 `node scripts/verify-live.mjs` → 10/10 全过（实机 1.89.0：switch=false、events=0，符合默认关的预期）。

### 实机状态（本轮变更，重启生效）
- 已在本机 `~/.dsh/omnimem/toolbox/config.json` 写入 `tokenSaver.compressRequest=true`（原文件备份为 `config.json.bak-20261218`）。运行中的 1.89.0 进程只在启动时读 config —— 下次重启 DSH 后请求层压缩生效；用 `node scripts/verify-live.mjs` 看 `compressRequestSwitch=true` 与 `request-compress` 事件。

### 回滚
- 回退到 v1.89.0（commit af731e3 / release v1.89.0）。实机开关：把 config.json 里的 tokenSaver.compressRequest 改回 false（或恢复 config.json.bak-20261218）。

## [1.89.0] - 2026-12-19

### Fixed — 请求层压缩每轮重复记账（同一批历史 tool 消息被反复计为省）

v1.87.0 的记账只看 `changed > 0`，但请求层压缩是「每次 llm/stream 都对完整 messages 重算」——
历史 tool 消息内容不变，于是同一批消息每轮请求都被计入 savedTokens，totals 越滚越大（虚高）。
本轮用缓存把「首次压缩」与「复用结果」分开：缓存命中仍改写消息（发压缩文本），但省量只记一次。

### Added
- `compressRequestMessages(messages, opts)` 支持可选 `opts.cache`（Map）与 `opts.cacheMax`（默认 2000，最小 100）：
  key = opts 签名（minChars / maxLineChars / maxRatio / entityGuard）+ 文本长度 + FNV-1a 哈希；
  命中直接复用压缩文本，返回新增 `fresh` / `cached` 计数，且 `savedChars` / `savedTokens` / `archives` 只含本次新压的；
  参数变化不复用旧缓存；缓存超上限清空（有界）。
- `lib/index.js`：`requestCompressCache = new Map()` 跨请求共享；调用传 `cache`；存档与 `request-compress` 事件只在 `cr.fresh > 0` 时写，事件 `changed` 记 `cr.fresh`。
- 测试 63 → **67**（缓存命中不重复计省量 / opts 变化不复用 / 缓存有界 / index 接入静态断言）。

### 实测（本机，2794 条 tool 消息）
- 首次：fresh=1052、savedTokens=727833；第二次（缓存命中）：cached=1052、fresh=0、savedTokens=0，压缩结果与首次一致；第三次（已压缩消息）：changed=0。
- 单次耗时：首次约 3.0s → 缓存命中约 180ms（约 16 倍；首次受 JIT/GC/机器负载影响，非稳定基准）。

### 验证
- `node --test test/token-saver.test.mjs` → 67/67；lint（317 文件）/ imports / syntax（669 文件）/ config-coverage（103 键）/ doc-consistency 全过。

### 回滚
- 回退到 v1.88.0（commit 92424f8 / release v1.88.0）。仅关缓存：去掉 index.js 的 `cache: requestCompressCache`（回到每轮重算 + 重复记账的旧行为）。

## [1.88.0] - 2026-12-19

### Added — 请求层压缩离线回放（把「能省多少」跑在真实会话上）

v1.86.0 加了请求层压缩、v1.87.0 加了记账，但「真实会话里到底省多少、会不会摘要套摘要、会不会动到 system/user」没有可复现的证据。本轮补离线回放的验收脚本与测试。

- `scripts/replay-request-compress.mjs`：读 `~/.dsh/sessions` 里的 tool/result 文本，拼成 messages 批跑 `compressRequestMessages`；输出 sessions / messages / toolMessages / compressed / savedChars / savedTokens / savedPct / idempotent / nonToolIntact / criticalLost / archives；`--json` 给机器读，默认给人读；任一判据不满足时 exit 1。只读，不写会话内容。
- `test/replay-request-compress.test.mjs`：3 条用例（构造会话日志 → 断言有压缩/省字符/幂等/非 tool 不变/critical 不丢；空目录 → 0 会话不报错；npm test 接入断言）。接入 `npm test`（105 → 106 条）与 `.github/workflows/ci.yml`。
- 实测（本机真实会话，只读回放）：8 批 / 709 条消息 / 693 条 tool 消息 / 362 条被压 / 省 1,137,585 字符（约 379,193 token，占消息内容 62.1%）/ 幂等 ✓ / 非 tool 消息不变 ✓ / critical 实体丢失 0。
- 调研（work/token-saver-research-2026-12-19.md，不入库）：LLMLingua（小模型逐 token 删，不采纳：改写代码/JSON 语义）、leanctx「loss-tolerance routing」（按段分类定压缩强度，与本项目 classify+POLICY 同思路，佐证）。本轮无新配置键。

### 验证
- `node --test test/replay-request-compress.test.mjs` → 3/3；全量 `npm test` exit 0；`check-ci-coverage` 106 条全部在 CI 里；lint（317 文件）/ imports / eol 全过。

### 回滚
- 回退到 v1.87.0（commit 042e5e8 / release v1.87.0）。仅移除回放：删 `scripts/replay-request-compress.mjs` 与 `test/replay-request-compress.test.mjs`，并从 npm test / ci.yml 去掉对应行。

## [1.87.0] - 2026-12-19

### Added — 请求层压缩记账：压缩了就要能看见省了多少（分账诚实性接上 v1.86.0）

v1.86.0 的请求层压缩（`compressRequestMessages`）压缩后只写 fold-archive 存档，**省量没有进任何统计**：tokenSaver 报告、`/state`、面板都看不到它。本轮把这条链路补全——省的 token 要能被数出来。

- `lib/core/token-saver.js` 新增 `summarizeTokenSaverEvents(rows)`：汇总 `token-saver-events.jsonl` 里 `kind=request-compress` 的记录（events / changed / savedChars / savedTokens），其它 kind 忽略。
- `buildTokenReport(d)` 新增输入 `requestCompress`：返回 `requestCompress` 字段；`totals.requestSaving`；`totals.saving` 纳入请求层省量；`byOwner.tokenSaver` 的 rows/saving 改为来自 request-compress（原来固定 0）。不传 `requestCompress` 时行为不变（totals.saving 与旧值一致）。
- `lib/index.js`：onStream 压缩成功后写 `request-compress` 事件到 `token-saver-events.jsonl`（`changed` / `savedChars` / `savedTokens`；`tokenSaver.log !== false` 才写）；`tokenSaverReport()` 读回该文件并传 `requestCompress: summarizeTokenSaverEvents(rows)`。
- 展示：客户端设置页「省 Token」KPI 行与面板 `renderTokenSaver` 都加「请求层压缩 N 次 · 省 Xt（M 条 tool 消息）」。
- `scripts/verify-live.mjs` 的 tokenSaver 汇总加 `requestCompress` / `requestSaved` 字段（实机检查时能看到压缩了几次）。
- 测试 60 → **63**（汇总函数、报告纳入分账与 totals、index 接入静态断言）。

### 验证
- `node --test test/token-saver.test.mjs` → 63/63；全量 `npm test` exit 0（判据 15/15）；lint / imports / client-build / ui-wiring / panel-script / syntax 全过。

### 未验证 / 边界
- 未真机重启验证：运行中实机是旧版（请求层压缩默认关，需重启加载 v1.87.0 并在设置页打开 `tokenSaver.compressRequest`）。
- 记账写 `token-saver-events.jsonl`，该文件与 loop 事件共用（`rotateJsonl` 2MB/2000 行上限），大量压缩记录可能把旧 loop 记录挤掉——已知边界。

### 回滚
- 回退到 v1.86.0（commit 77c986c / release v1.86.0）。仅停用记账：`tokenSaver.log=false`（不写事件）。

## [1.86.0] - 2026-12-19

### Added — 请求层压缩（opt-in）：实机 folds=0 的补位，让省 Token 真正生效

上轮实机验证发现：折叠依赖 pre-step 有历史消息，而宿主 pre-step 只给本轮 inbox（metrics 里 messages ≤ 3、historyTokens ~16k / 1M window），**折叠永不触发**（folds=0、archive=0）。本轮补上真正能生效的路径：在 `llm/stream` 的 `options.messages` 上压缩 tool 消息（那里才是完整请求消息）。

- `lib/core/token-saver.js` 新增 `compressRequestMessages(messages, opts)`：只改 `role=tool` 消息（string 与 array content 都支持）；已压缩（含 `TS_MARK`）跳过（幂等，防摘要套摘要）；纯函数不改入参；返回 `{messages, changed, savedChars, savedTokens, archives}`（archives 带原文供写 events 可回读）。
- `lib/index.js` 在 `onStream` 接入：`on("tokenSaver") && enabled !== false && compressRequest === true` 时压缩 tool 消息 → 写 `fold-archive` 存档（archiveId = hash(原文)）→ clone 请求（`TS_SKIP` 重入标记）→ `llm.stream(clone)`，与 zh-gate 的「克隆 + 重入」同形。**fail-open**：任何异常都退回原请求。`TS_SKIP` 只跳过压缩这一步，zh/armor 逻辑照常走（不连带跳过）。
- 配置：`tokenSaver.compressRequest`（默认 **false**，opt-in，不改变现有行为）；进 `normalizeConfig` 与设置页 CFG_GROUPS；配置键总数 102 → 103。
- 边界：同时开 `zhThinking.remindEveryTurn` 时，zh 提醒重入那一次不压缩（先命中 ZH_SKIP 直落 next）；与压缩同时开时该边界已知。
- `test/token-saver.test.mjs` 60 例（新增：压缩 string/array tool 消息并跳过非 tool、已压缩幂等、小消息不压、配置默认 false、onStream 接入静态断言）。

### 验证
- `node --test test/token-saver.test.mjs` → 60/60；全量 `npm test` exit 0（判据 15/15）；lint（315 文件）/ imports / config-coverage（103 键）/ client-build（4236 行）/ syntax 全过。

### 回滚
- 回退到 v1.85.0（7090ba7 / release v1.85.0）。仅停用：`tokenSaver.compressRequest=false`（默认即关，打开才压）。

## [1.85.0] - 2026-12-19

### Added — 省 Token 实机检查（真机验证，补齐 verify-live 的空白）

此前 verify-live 只检查 zh / armor，**没有省 Token 的实机检查**；本版补上，并在真机上跑通。

- `scripts/verify-live.mjs` 新增 `tokenSaver` 汇总：证据链行数 / loop 数（`token-saver-events.jsonl`）、折叠数（`audit.jsonl` action=fold）、归档数（`events.jsonl` kind=fold-archive）、模块开关（`modules.tokenSaver` 与 `tokenSaver.enabled` 缺省即开）。
- `checkLive` 新增 2 条检查：① `tokenSaver 未被关（modules / enabled 缺省即开）`；② `token-saver 证据链存在（loopWatch 已加载）`。
- **真机实测（`node scripts/verify-live.mjs`，dataDir `~/.dsh/omnimem/toolbox`）**：运行中版本 1.83.0（pid 261132），`tokenSaver: {events:2, loops:2, folds:0, foldArchives:0, moduleOn:true, enabled:true}` —— loopWatch 确实在真机加载并写了两条 `sameFailure` 证据（2026-12-18T12:06/12:07 web_fetch）；**9 项检查全部通过**。
- 说明：实机 `config.json` 没有 `tokenSaver` 段（旧配置，归一化后默认 enabled=true），检查按「缺省即开」判通过；`folds=0` 说明折叠阈值尚未触发（不是故障）。
- `test/verify-live.test.mjs` 7 例（新增：证据链/审计/归档汇总、模块被关判不通过、enabled=false 判不通过、缺省通过）。

### 验证
- `node scripts/verify-live.mjs` → 9 项全过（含 tokenSaver 2 项）；`node --test test/verify-live.test.mjs` → 7/7；全量 `npm test` exit 0（判据 15/15）。

### 回滚
- 回退到 v1.84.0（6497394 / release v1.84.0）。本版只加实机检查脚本与测试，不改运行逻辑/配置/请求。

## [1.84.0] - 2026-12-18

### Added — 真实样本离线回放（文献 P0 验收口径从合成样本升级到真实会话）

v1.83.0 的验收门禁用合成样本；本轮补「真实样本」：读本机 `~/.dsh/sessions/**/*.jsonl` 的 tool/result 文本，跑 `compressToolOutput` 并统计保留率。

- 新增 `scripts/replay-token-saver.mjs`（只读、只统计，不写会话、不输出原文；无样本时优雅退出 0）。
- 实测（本机 9 个会话日志、43467 KB）：691 条 tool 输出（>200 字符），362 条压缩 / 329 条不动；**1,831,686 → 694,101 字符，省 62%**；**critical 实体 938/938 零丢失**；错误行 44/44、栈帧 76/76、diff 变更行 90/90 全部保留。
- 两次「观察方法误报」已修正并写进报告（`work/token-saver-replay-report.md`）：① Windows 行尾 `\r\n` 导致 `includes(行)` 全判丢失 → 判据先 `trim()`；② `git log` commit message 里的 markdown 列表 `- xxx`（带缩进）被当成 diff 变更行 → diff 变更行必须行首无缩进。
- 边界（未做，不声称）：只测保留率，不测「压缩后任务成功率」——后者需要真实 LLM 端到端任务，本地无法复现。
- `test/token-saver.test.mjs` 55 例（新增：回放脚本存在、只读、无样本优雅退出、含 verifyEntities）。

### 验证
- `node scripts/replay-token-saver.mjs` → 省 62%、critical 938/938、错误 44/44、栈帧 76/76、diff 90/90，exit 0。
- `node --test test/token-saver.test.mjs` → 55/55；lint（315 文件）通过；全量 `npm test` exit 0。

### 回滚
- 回退到 v1.83.0（eae724b / release v1.83.0）。本版只加只读回放脚本与报告，不改压缩逻辑/配置/请求。

## [1.83.0] - 2026-12-18

### Added — 压缩保真度验收门禁（文献 P0 验收口径落地，可复现 + 可证伪）

战略复检发现真实缺口：文献 P0 验收口径「抽压缩输出回读原文，实体/关键事实保留率 100%」此前只在单测里零散覆盖，没有独立、可复现、能证伪的端到端脚本。本版补齐。

- 新增 `scripts/verify-compression-fidelity.mjs`：15 项判据，样本全部确定性构造（不依赖 git log / 时间戳，可重复运行）：
  - critical 实体（UUID / ERR_* / 带行号路径 / URL）压缩后保留率 100%（夹在噪声中间，真正考验白名单）；
  - 关键事实行不丢（错误码、堆栈、请求 ID、diff +/- 变更行与 @@ 头）；
  - JSON 原样不动且仍可解析；有效压缩确实省字符（省 token 不看假象）；
  - 折叠原文可用 archiveId 从 events.jsonl 逐字回读（可逆）；
  - **判据自检（反自我确认）**：故意删掉 UUID / diff 变更行，确认 `verifyEntities` 与事实检查会 FAIL —— 证明门禁不是「永远绿的摆设」。
- 实测发现并确认设计内行为：diff 中间行的历史日期会随行丢弃 —— 符合「日期/普通路径高频、只抽取展示、不强制保留」的两级实体设计，critical 实体仍 100%。
- 接入 `package.json scripts.test` 与 `.github/workflows/ci.yml`（独立 step，单 run 键）；`test/token-saver.test.mjs` 加接线断言（脚本存在、有证伪自检、已进 npm test/CI）→ 54 例。

### 验证
- `node scripts/verify-compression-fidelity.mjs` → 15/15（含 2 项反事实自检）；全量 `npm test` exit 0（8+14+54 + 验收脚本）；lint（314 文件）/ check-ci-coverage（105 项）/ config-coverage / namespaces / ui-wiring / client-build / syntax / plugin-isolation 全过。

### 回滚
- 回退到 v1.82.0（767db0c / release v1.82.0）。本版纯验收门禁，不改压缩逻辑/配置/请求。

## [1.82.0] - 2026-12-18

### Added — 压缩边界与成本诚实建议（round6 增量调研；只读不降智）

跟进 2026-11/12 最新技术（子代理 ts-research-scan + 主线核实），调研结论固化在 `work/token-saver-research-papers.md` §8。原文站点 ai-sdk.dev / adhikasp.id / github.com 被本机 SSRF 策略拦截（解析到 198.18.x.x），机制经 web_search 摘要核实，标为二手、未当指令执行。

- `lib/core/token-saver.js` 新增 `compactionAdvice()`（三个只读建议 + 来源 + 只读声明）：
  - `exchangeBoundary`：沿 tool-call / tool-result 的 exchange 边界切分，禁止 `messages.slice(-n)` 切断配对留下悬空调用（来自 AI SDK compaction）。
  - `summaryIdempotence`：重复压缩同一段要幂等、摘要不套摘要，识别结构性摘要块原地替换。
  - `costHonesty`：别把省 token 率当省钱率/省时率；引用反例——token 少约 1/3 端到端慢 20–80%（arXiv 2609.32961），另一实测压缩 11x、摘要仅占 0.8% prompt token 且无返工（adhikasp.id）；报告带来源与局限。
- `buildTokenReport` 始终带 `compaction` 字段（不依赖 usage）。
- 明确不做（训练/引擎层，非插件层）：Coca-Cola 潜空间压缩、CoMem 查询引导压缩、Coda KV 卸载、PowerContext 网关知识库。未发现推翻现有 7 项设计的强反例。
- `test/token-saver.test.mjs` 53 例（新增：exchange 边界、摘要幂等、成本诚实带来源、报告只读声明）。

### 验证
- `node --test test/token-saver.test.mjs` → 53/53；全量 `npm test` exit 0（8+14+53）；check-config-coverage / namespaces / ui-wiring / client-build / lint / syntax / plugin-isolation 全过。

### 回滚
- 回退到 v1.81.0（069e314 / release v1.81.0）。本版纯只读建议，不改请求/前缀/功能。

## [1.81.0] - 2026-12-18

### Added — 缓存友好排序建议（文献 P0 收官；只读建议，宿主前缀顺序不归本插件）

依据 `work/token-saver-research-papers.md` P0：Anthropic 的 `tools → system → messages` 失效层级与最多 4 个 breakpoint / 20-block lookback；OpenAI 前缀完全匹配，改 tools/schema 顺序让缓存全失效。

- `lib/core/token-saver.js` 新增 `cacheOrderAdvice()`：返回 `stableFirst`（tools 定义、system 规则、稳定历史在前）、`dynamicLast`（recall、本轮新工具输出、时间戳/随机 id 在后）、`invalidation`（失效层级）、`breakpoints`（断点上限）、`checks`（4 条可落地检查项）、`note`（只读声明）。
- `buildTokenReport` 始终带 `cacheOrder` 字段（不依赖 usage；因为排序建议与 token 使用量无关）。
- 边界：前缀顺序与缓存断点由宿主 provider 配置；本插件只给建议、不改任何请求、不降智。
- `test/token-saver.test.mjs` 49 例（新增：stableFirst/dynamicLast、失效层级、断点上限、checks、报告接入）。

### 验证
- `node --test test/token-saver.test.mjs` → 49/49；全量 `npm test` exit 0；check-config-coverage（102 键）、check-config-namespaces、ui-wiring、client-build、lint、syntax 全过。

### 回滚
- 回退到 v1.80.0（c1bfd2b / release v1.80.0）。本版纯只读建议，不改请求/前缀。

## [1.80.0] - 2026-12-18

### Added — TTL/成本感知（文献 P2 最后一项；只读建议，不改请求）

依据 `work/token-saver-research-papers.md`：Anthropic 写 5min=1.25x / 1h=2x、读=0.1x，默认 5min；OpenAI 写 1.25x、读=0.1x，默认 30min；1h TTL 只在净成本更低时选，不做「每轮重写摘要」。

- `lib/core/token-saver.js` 新增 `ttlAdvice(facts)`：净成本模型（命中走读价 0.1x、未命中走写价；停顿 > shortTTL 则短缓存过期需重写），返回 `{ shortTtlMinutes, longTtlHours, cacheHitRatio, idleHours, shortExpires, netCost:{short,long}, recommend, reason, note }`。踩坑：初版把命中当额外成本，导致「命中率高反而更贵」——已纠正为命中走读价。
- `buildTokenReport` 接入：有 usage + provider + idleHours 时出 `ttl` 字段（无 usage 时 null，不编造）。`index.js` 把 `lastUsage.time` 推成 idleHours 并传 provider。
- 配置：`tokenSaver.provider`（`anthropic` | `openai`，默认 anthropic），进 `normalizeConfig` 与设置页 CFG_GROUPS；配置键总数 101 → 102。
- 客户端 `PageTokenSaver` 与控制台 `page-tokensaver` 加「缓存 TTL」展示（推荐 + 理由 + 「只读建议不改请求」声明）。
- `test/token-saver.test.mjs` 46 例（新增：短/长停顿推荐、净成本随命中率变化、OpenAI 30min、无 usage 为 null、报告接入）。

### 验证
- `node --test test/token-saver.test.mjs` → 46/46；全量 `npm test` exit 0（104 项）；check-config-coverage（102 键 · CFG_GROUPS 13 组 / 89 字段）、check-config-namespaces（tokenSaver 12 键）、ui-wiring、client-build（4235 行）、lint、syntax 全过。

### 回滚
- 回退到 v1.79.0（8bc2257 / release v1.79.0）。本版纯只读建议，不改任何请求/缓存前缀；停用只需切回旧 provider 配置。

## [1.79.0] - 2026-12-18

### Added — 分账告警：top-3 token 大户 + 可配置阈值（文献 P2，对标 Claude Code /usage Share 行）

依据 `work/token-saver-research-papers.md` P2：「分账 + 预算/告警：按子插件出 token 占比与命中率；对 token 大户设阈值告警，能指出 top-3 并给出可执行剪枝/压缩建议；告警阈值可配置」。

- `lib/core/token-saver.js`：`buildTokenReport` 新增 `topConsumers`（按审计 `detail.by` 归 owner，累计 saving 排序出 top-3，每个带 owner 名与可执行 advice）与 `alerts`（saving 超阈值才告警）+ `alertThreshold`。
- 归属规则：`detail.by`（v1.78.1 起 tokenSaver 折叠会写 `by=tokenSaver`）优先；`cleanup-injections` 归 memory；其余无 by 的 fold 归 auto。避免把 cleanup 误归 auto 导致 top-1 失真（测试覆盖）。
- 「未启用」提示独立于阈值：top 大户里若 tokenSaver 未启用（`enabled=false` 或模块关），即使 saving 未超阈值也告警，给出「打开后即可压缩这类输出」的可执行建议。模块开关通过只读布尔 `tokenSaverModuleOn` 传入，core 文件不直接读 `modules` 子树（命名空间门禁要求）。
- 配置：`tokenSaver.alertThreshold`（0–100000，默认 1000；0 = 关告警），进 `normalizeConfig` 与设置页 CFG_GROUPS；配置键总数 100 → 101。
- 客户端 `PageTokenSaver` 加「token 大户（Top-3）」卡与「告警」卡；控制台 `page-tokensaver` kv 加「token 大户」「告警」行。
- `test/token-saver.test.mjs` 40 例（新增：top-3 排序与 advice、阈值告警与可配置、未启用提示、配置带出）。

### 验证
- `node --test test/token-saver.test.mjs` → 40/40；全量 `npm test` exit 0（104 项）；check-config-coverage（101 键 · CFG_GROUPS 13 组 / 88 字段）、check-config-namespaces（tokenSaver 11 键）、ui-wiring、client-build（4230 行）、lint、syntax 全过。

### 回滚
- 回退到 v1.78.1（7ff652d / release v1.78.1）。仅停告警：`tokenSaver.alertThreshold=0`。

## [1.78.1] - 2026-12-18

### Fixed — 分账诚实性：折叠 saving 用实际压缩量，审计归 tokenSaver

- 问题：`step.js` 折叠工具输出时，tokenSaver 压缩生效后 `pick.summary` 被换成压缩文本，但 `saving` 仍是 `planFold` 的估算（`tokens-80`）—— 面板分账会显示「省了 X」，实际省的不是 X。这是本项目反复踩的「诊断说谎」同类问题。
- `lib/modules/context/step.js`：压缩成功分支加 `pick.saving = Math.max(0, cr.savedTokens || 0)`（cr.savedTokens = 原文字符-压缩字符 的 token 估算），覆盖 planFold 的估算。
- 审计 `foldBy`：若这轮任一 pick 带 `tokenSaver=true`，`detail.by = "tokenSaver"` —— 省 token 分账能正确归到本子插件。
- `test/token-saver.test.mjs` 36 例（新增：saving 用 cr.savedTokens、审计 by=tokenSaver 静态断言）。

### 验证
- `node --test test/token-saver.test.mjs` → 36/36；全量 `npm test` exit 0（104 项）；门禁全过。

### 回滚
- 回退到 v1.78.0（ba839ae / release v1.78.0）。

## [1.78.0] - 2026-12-18

### Added — 实体白名单（文献安全策略第 2 条：压缩不得删数值/ID/路径/报错/命令/日期）

依据 `work/token-saver-research-papers.md` 与 EMNLP 2025 Findings：LLMLingua 失败案例多为关键信息丢失；安全做法是「先抽实体再压缩，再对白名单逐项校验」。

- `lib/core/token-saver.js` 新增 `extractEntities(text, { critical })`（UUID / 日期时间 / Windows 与 POSIX 路径(含行号) / ERR_* 错误码 / URL / `$ 命令` 前两 token）与 `verifyEntities(original, compressed)`（逐项子串校验，返回 `{ok,total,kept,missing}`）。
- **两级实体**（关键设计）：全量实体用于抽取展示；`critical` 稀有高价值实体（UUID / ERR_* / 带行号路径 / URL）才做行级保留与压缩后校验。原因：日期时间戳、普通路径在日志/diff 里每行都有，全当 mustKeep 会导致压缩失效（实测 no-gain）—— 这是本轮踩的坑，已用「抽 20 条回读原文，实体保留率 100%」的验收口径纠正。
- `compressToolOutput(opts.entityGuard)` 默认 true：含 critical 实体的行与关键行一样永不截断、不合并、不丢；压缩返回带 `verify` + `keptEntity`；`entityGuard=false` 是显式实验开关（测试验证关掉后中间实体行可被丢）。
- 配置：`tokenSaver.entityGuard`（默认 true），进 `normalizeConfig`、CFG_GROUPS；配置键总数 99 → 100。
- `step.js` 折叠时传 `entityGuard`。
- `test/token-saver.test.mjs` 34 例（新增：实体抽取、verify 全保留、非 ERROR 行的配置路径/日期保留、entityGuard=false 实验、配置与 step 接入）。
- 基准：测试输出 71% / diff 28% / 日志 84% / JSON 不动，合计 13248→3064（省 77%），关键行与实体均保留。

### 验证
- `node --test test/token-saver.test.mjs` → 34/34；全量 `npm test` exit 0（104 项）；check-config-coverage（100 键 · CFG_GROUPS 13 组 / 87 字段）、check-config-namespaces（tokenSaver 10 键）、client-build、ui-wiring、lint、syntax 全过。

### 回滚
- 回退到 v1.77.1（42d28b5 / release v1.77.1）。仅停用：`tokenSaver.entityGuard=false`（回到「只保关键行」行为）。

## [1.77.1] - 2026-12-18

### Added — 压缩比上限护栏（`maxRatio`，文献口径：默认安全区 2–5x，10x 仅作上限实验）

- 依据 `work/token-saver-research-papers.md`：抽取式压缩 2–5x 是默认安全位，10x 只作上限实验；「>10x 贪心压缩」列入危险清单。此前 `compressToolOutput` 没有上限 —— 日志类可压到 11x+（91%），超过安全区。
- `lib/core/token-saver.js`：`compressToolOutput(opts.maxRatio)` 默认 10（0 = 不限）。超限时**少丢一些行**（把非关键行按 `c % step === 0` 均匀回填），用**二分查找**找最大的 step 使输出长度仍 ≥ `ceil(src.length / maxRatio)`（~log2(total) 次渲染）。回填只加行、永不删关键行。
- `lib/modules/context/step.js`：折叠时把 `tokenSaver.maxRatio` 传给压缩器。
- 配置：`tokenSaver.maxRatio`（0–50，默认 10）；进 `normalizeConfig` 与设置页 CFG_GROUPS「省 Token / Token Saver」组。配置键总数 98 → 99（`test/settings-schema.test.mjs` 常量同步）。
- `test/token-saver.test.mjs` 28 例（新增：maxRatio=0 最激进 vs maxRatio=3 上限生效且比率 ≤3、关键行仍保留；默认 maxRatio=10 时比率 ≤10；配置带出 + 0=不限）。
- 基准重跑（`scripts/bench-token-saver.mjs`，默认 maxRatio=10）：测试输出 1445→492（省 66%）· diff 1425→1033（省 28%）· 日志 10093→1563（省 85%，6.5x）· JSON 原样不动 · 合计 12963→3088（省 76%）。关键行（ERROR / 堆栈）均保留。

### 验证
- `node --test test/token-saver.test.mjs` → 28/28；全量 `npm test` exit 0（104 项）；check-config-coverage（99 键 · CFG_GROUPS 13 组 / 86 字段）、check-config-namespaces（tokenSaver 9 键）、client-build、ui-wiring、lint、syntax 全过。

### 回滚
- 回退到 v1.77.0（82a2e80 / release v1.77.0）。仅放宽上限：`tokenSaver.maxRatio=0`（不限，回到 1.77.0 行为）。

## [1.77.0] - 2026-12-18

### Added — 失败循环检测（TokenEconomizer 第三机制，先只观测不改注入）

依据 `work/token-saver-research-papers.md` 与 TokenEconomizer（arXiv:2610.22732）：编码 agent 的成本大头之一是「同一工具同入参反复调用 / 连续失败还继续重试」；论文三种干预里最安全的是「检测到无产出失败循环时介入」。本版只**观测 + 记证据**，不注入、不改任何请求（先有数字再谈干预）。

- `lib/core/token-saver.js`：新增 `createLoopWatch({ windowSize, repeatThreshold })` —— 内存环形缓冲，两个判据：`sameCall`（同工具 + 同入参连续 N 次）、`sameFailure`（同工具连续失败 N 次）；**只在刚达到阈值那一次计 loop**（`===` 而非 `>=`，否则连续 5 次会记 3 次、统计虚高）。`snapshot()` 返回 `{ window, windowSize, repeatThreshold, loops, byKind, lastLoop }`。
- `lib/index.js`：`tools/result` 回调（所有工具，不只 toolbox_*）→ `noteToolLoop(execution, result)` —— 入参取 JSON 短哈希做指纹、失败判据 `result.isError === true || is_error || ok === false`；命中 loop 写 `token-saver-events.jsonl`（2MB 轮转）；带 `on("tokenSaver")` + `tokenSaver.enabled` + `tokenSaver.loopWatch` 三重守卫；整体 try 包裹，观测失败绝不影响工具结果交付。
- 报告：`buildTokenReport({ loops })` 新增 `loops` 段（`loopWatch.snapshot()`）；`/state` 的 `tokenSaver` 与 `GET /token-saver` 都带。
- 配置：`tokenSaver.loopWatch`（默认 true）/ `loopRepeat`（2–20，默认 3）/ `loopWindow`（5–200，默认 20）；进 `normalizeConfig` 与设置页 CFG_GROUPS「省 Token / Token Saver」组。
- `lib/core/claims.js`：`token-saver-events.jsonl` 登记为 tokenSaver 的数据文件（声明台账）。
- 客户端 `PageTokenSaver` 加「失败循环」行；控制台 `page-tokensaver` 的 kv 加「失败循环」行（未观测到就写「未观测到」）。
- `test/token-saver.test.mjs` 25 例（新增：sameCall 只计一次、sameFailure、交错工具不混计、成功打断失败链、配置 3 键、index 接入静态断言、harness 集成——3 次同入参 → 证据链 loop 行 + 报告 `byKind.sameCall=1`、关掉 tokenSaver 不写证据链）。

### 验证
- `node --test test/token-saver.test.mjs` → 25/25；全量 `npm test` exit 0（104 项）；check-config-coverage（98 键 · CFG_GROUPS 13 组 / 85 字段）、check-config-namespaces（tokenSaver 8 键）、check-plugin-isolation、ui-wiring、client-build（4215 行）、syntax、lint 全过。
- 控制台重开 `/api/panel` 生效；客户端页面需重启 DSH / 重载客户端。

### 回滚
- 回退到 v1.76.3（5c95680 / release v1.76.3）。仅停用：`tokenSaver.loopWatch=false`（不观测不写证据链，压缩与报告照旧）。

## [1.76.3] - 2026-12-18

### Fixed — 关键行永不截断（实体白名单：报错码 / 位置 / 断言值不能丢）

- 文献调研（`work/token-saver-research-papers.md`）安全策略第 2 条：压缩不得删数值、ID、路径、报错文本、命令、测试断言。原实现里 `maxLineChars` 会把**关键行**（错误/堆栈/失败用例）也截断 —— 行尾的报错码、`file:line:col`、断言值正好被切掉。
- `lib/core/token-saver.js`：`compressToolOutput` 里关键行（`isKeyLine` 为真）跳过 `maxLineChars` 截断，整行保留；非关键行照旧截断并标注 `…(+N 字符)`。
- `test/token-saver.test.mjs` 18 例（新增：超长 AssertionError 行 + 堆栈在 maxLineChars=200 下仍完整保留）。基准重跑：测试输出省 45%、diff 28%、日志 91%、JSON 不动，合计 12407→2387（省 81%），关键行均保留。

### 回滚
- 回退到 v1.76.2（279351c / release v1.76.2）。

## [1.76.2] - 2026-12-18

### Added — 省 Token 报告加「真实 usage + 缓存命中率」（文献结论 P0：没有 usage 面板就不算省）

- 文献调研（`work/token-saver-research-papers.md`，2026-12-18）结论：Anthropic 缓存读 0.1x / 写 1.25x–2x、OpenAI 缓存读 0.1x、`tools → system → messages` 前缀失效层级 —— 「只按自报字节数宣称省 token」不算数，必须有真实 usage 与缓存命中字段。
- `lib/core/token-saver.js`：`buildTokenReport({ usage })` 新增 `usage` 段 —— `{ at, totalTokens, inputTokens, outputTokens, cacheReadTokens, cacheHitRatio }`（命中率 = cacheReadTokens / inputTokens；分母 0 或字段缺失 → `null`，不编造）。无 usage 时 `usage: null`。
- `lib/index.js` 的 `tokenSaverReport` 把 `lastUsage`（会话日志尾部的真实 usage，与 perf/step 同一份）传进报告。
- `lib/tools/token.js` 的 `toolbox_token_report` 报告加「真实 usage」一行（含缓存命中%）。
- 客户端 `PageTokenSaver` 加「真实 usage」KPI 卡；控制台 `page-tokensaver` 的 kv 加「真实 usage」行（未观测到就写「未观测到」，不显示 0）。
- `test/token-saver.test.mjs` 17 例（新增：usage 无/有、命中率 0.75、输入为 0 时 null、index 传参静态断言）。

### 验证
- `node --test test/token-saver.test.mjs` → 17/17；全量 `npm test` exit 0（104 项）；门禁全过。
- 控制台重开 `/api/panel` 生效；客户端页面需重启 DSH / 重载客户端。

### 回滚
- 回退到 v1.76.1（c41e98a / release v1.76.1）。

## [1.76.1] - 2026-12-18

### Added — 省 Token 压缩效果基准（可复现的数字，不是「大概能省」）

- `scripts/bench-token-saver.mjs`：用三类真实样本（`node --test` 输出、最近一次提交 diff、200 行带 ERROR/堆栈的日志）加一类对照（JSON）跑 `compressToolOutput`，输出每类压缩比并断言「关键行保留 / JSON 仍可解析」。
- 实测（本机 2026-12-18）：测试输出 762→509 字符（省 33%）· diff 1408→1016（省 28%）· 日志 10093→881（省 91%，ERROR 与堆栈均保留）· JSON 原样不动（json-untouched）· 合计 12263→2406（省 80%）。
- 已接入 `npm test` 与 `.github/workflows/ci.yml`（104 项）。

### 回滚
- 回退到 v1.76.0（85f427f / release v1.76.0）。

## [1.76.0] - 2026-12-18

### Added — 新子插件「省 Token」（tokenSaver）：确定性压缩 + 可逆回读 + 按子插件分账的建议

依据 `work/token-saver-research-oss.md`（2026-12-18，40+ 仓库 / 18 篇论文调研）：最安全高收益是**工具输出确定性压缩**（RTK / token-saver 路线）+ **可逆折叠**（Headroom CCR）+ **稳定前缀吃缓存**；最危险是 LLMLingua 式 token 级删除（需外挂小模型、破坏代码/JSON、丢细节）—— 不做。

- `lib/core/token-saver.js`（新，纯函数）：`classifyToolOutput`（JSON/diff/test/log/file/text 六类，正则+JSON.parse 确定性判断）；`compressToolOutput`（去噪、去重、截断超长行、按类型保留**关键行**：错误/堆栈/失败用例/diff hunk 与变更行；JSON 原样不动保住可解析性；不省则返回原文）；`readFoldArchive`（按 archiveId 从 events.jsonl 回读折叠原文）；`suggestionsFor(owner, facts)`（只读建议，不改配置不改行为）；`buildTokenReport`（按子插件分账 + 建议）。
- 新模块 `tokenSaver`（`lib/core/capabilities.js`，requires 为空 → 纯本地计算，不依赖宿主能力）。新配置子树 `tokenSaver`（enabled / minChars / maxLineChars / report / log）+ `modules.tokenSaver`，全部进 `normalizeConfig` 与设置页 CFG_GROUPS「省 Token / Token Saver」组。
- 新工具 `toolbox_token_report`（`lib/tools/token.js`，owner=tokenSaver）：`action=report` 出分账与建议；`action=archive` 按 archiveId 回读折叠原文（把折叠从有损变可逆）。
- 新路由 `GET /token-saver`（owner=tokenSaver，只读，数据现算自 audit.jsonl / contextCache / store）；`/state` 带 `tokenSaver` 报告（`tokenSaver.report=false` 时不带）。
- 客户端：新子插件卡片「省 Token」（翠绿 `#10b981/#34d399`）+ `PageTokenSaver` 页面（累计节省 / 水位 / 按子插件分账 / 建议）+ 设置组 + `18-register` 主题三值。独立控制台：新 `page-tokensaver` 页 + `[data-nx-plugin="tokenSaver"]` 主题 + nav 分组。
- 接入折叠：`lib/modules/context/step.js` 折叠旧工具输出时，若 `on("tokenSaver")` 且配置开着，用 `compressToolOutput` 生成摘要（同样预算保留错误行/堆栈/diff 变更行），压缩失败退回原 keepChars 截断（fail-open）。
- 与其它子插件独立：关掉 `modules.tokenSaver` → 工具注销、`/token-saver` 404、折叠回到原截断；关掉 memory/contextObserve/zh/armor 任一 → 省 Token 的工具与路由仍在（harness 实测）。建议只读，`buildTokenReport` 不修改传入的 config（测试断言）。
- `test/token-saver.test.mjs` 15 例；门禁同步：`check-plugin-isolation` SURFACE 表（22 工具 / 27 路由 / ALL_MODULES 加 tokenSaver）、`check-config-namespaces`（tokenSaver owner + 4 条跨读登记）、`check-config-coverage`（tokenSaver.log 进 INTERNAL）、`settings-schema` 配置键总数 89→95、`package.json scripts.test` 与 `ci.yml` 各加一项。`lib/client.js` 已重建（4205 行）。

### 验证
- `node --test test/token-saver.test.mjs` → 15/15；全量 `npm test` exit 0（103 项）；check-plugin-isolation / config-coverage / config-namespaces / ui-wiring（27 路由 · 19 应用内页面 · 11 控制台页面）/ client-build / doc-consistency / syntax / lint / route-auth / hot-reload / ci-coverage 全过。
- 控制台（lib/panel）重开 `/api/panel` 即生效；客户端页面需重启 DSH 或重载客户端。

### 回滚
- 回退到 v1.75.1（de4ff5d / release v1.75.1）。仅停用：设置页「省 Token」或 `modules.tokenSaver=false`（工具/路由/压缩立即停，其它子插件不受影响）。

## [1.75.1] - 2026-12-18

### Fixed — 破甲页残留的紫色与宿主灰（v1.75.0 之后第二遍扫）

- v1.75.0 已把客户端破甲页与 panel 破甲页的灰变量换暖，但 panel 还有一批**非灰但非暖**的残留：`.btn` 文字 `var(--violet-2)`（紫）、`.btn:hover` 背景 `rgba(124,92,255,.22)`、`.btn.primary` 阴影 `rgba(124,92,255,.38/.5)`、`.card::before` 顶部微光 `rgba(124,92,255,.5)`、`input:focus` / `.sw:focus-visible` / `.btn:focus-visible` 的 `var(--violet)`，以及卡片标题 `.page[data-nx-plugin] > .card > h2` 直接用的 `var(--dsw-alias-label-primary)`（宿主灰）。
- `lib/panel/theme.css`：破甲 `[data-nx-plugin="armor"]` 块再重绑 9 个宿主令牌（`--dsw-alias-label-primary/secondary/tertiary`、`--dsw-alias-bg-base`、`--dsw-alias-bg-layer-1/2/3`、`--dsw-alias-border-l2/l4`）与 2 个旧紫变量（`--violet` / `--violet-2`）为暖色，浅色 + 深色两套；并加 4 条硬编码紫覆盖（`.card::before`、`.btn:hover`、`.btn.primary`、`.btn.primary:hover`）。
- `test/armor-color.test.mjs` 扩到 14 例（新增：panel 宿主令牌/紫变量重绑、硬编码紫覆盖）。

### 验证
- `node --test test/armor-color.test.mjs` → 14/14；全量 `npm test` exit 0。

### 回滚
- 回退到 v1.75.0（dd65abd / release v1.75.0）。

## [1.75.0] - 2026-12-18

### Fixed — 破甲子插件**所有页面**的灰色系全部换掉（v1.74.0 只换了卡片图标和外层背景）

- 用户原话：「破甲子插件的所有页面的灰色系 所有都要更换」。v1.74.0 只改了模块卡 grad、PageArmor 外层容器、register 主题、conv-tabs 胶囊——页面内部仍是宿主灰色（`T.label1/2/3` 文字、`T.bg1/2/3` 卡片底、`T.line1/2` 边框、按钮、pill、空态），以及独立控制台 `lib/panel` 的破甲页（`--nx-accent: var(--dsw-alias-label-primary)` 等一批「刻意无色」的灰阶定义）。
- 客户端：`13-shell.js` 根容器加 `data-nx-scope`（当前子插件 id）；`18-register.js` 注入 `[data-nx-scope="armor"]` 规则，在破甲 scope 内重绑 8 个宿主灰色令牌（`--dsw-alias-label-primary/secondary/tertiary`、`--dsw-alias-bg-layer-1/2/3`、`--dsw-alias-border-l1/l2`）为暖色，并另有一套深色主题（`body[data-ds-dark-theme] [data-nx-scope="armor"]`）。一处重绑，破甲的状态页、设置页、顶栏、侧栏内所有 `T.*` 引用自动变暖；其它子插件不受影响（选择器只在破甲 scope 匹配）。
- 独立控制台 `lib/panel/theme.css`：破甲页 `[data-nx-plugin="armor"]` 的 accent / accent-soft / accent-glow / surface / border / grad / grad-soft / accent-color / nav dot / badge 全部从灰阶换成熔岩橙红；并把 `--text`、`--text-2`、`--text-3`、`--bg`、`--bg-2`、`--surface-2`、`--surface-3`、`--line`、`--line-2`、`--line-3` 重绑为暖色（浅色 + 深色两套）。
- `02-tokens.js`：`navBtnOn` 的激活态背景与 `brandMark` 的阴影原来写死紫色（`rgba(124,92,255,...)`），改为跟随 `--nx-accent` / `--nx-accent-2` 派生 —— 破甲 scope 下也变暖。
- `test/armor-color.test.mjs` 扩到 12 例（新增：13-shell data-nx-scope、18-register 浅/深色两套重绑、panel 破甲灰块全换、panel 灰变量重绑、tokens 去硬编码紫）。`lib/client.js` 已重建。

### 验证
- `node --test test/armor-color.test.mjs` → 12/12。全量 `npm test` exit 0（102 项）；check-ui-colors / ui-wiring / client-build / doc-consistency（79 版本）/ hot-reload / ci-coverage / syntax / lint / plugin-isolation / route-auth ✓
- 控制台（`lib/panel`）是独立 HTML，重启 DSH 或重新打开 `/api/panel` 即生效；客户端控制页需重启 DSH / 重载客户端。

### 回滚
- 回退到 v1.74.0（37cac2f / release v1.74.0）。仅回退本轮：撤掉 `[data-nx-scope="armor"]` 规则、`data-nx-scope` 属性、panel 破甲块重绑、tokens 两处派生。

## [1.74.0] - 2026-12-18

### Fixed — 破甲子插件去灰，统一为熔岩橙红品牌色

- 用户反馈：破甲的图标和控制页面是灰色系，要求换成不同的好看颜色。破甲此前在五处用中性灰（其它子插件都有彩色，唯独破甲灰，视觉突兀且正是本仓库反复出现的「还是灰」同源问题）：① 工具箱模块卡徽标/顶部彩条/边框（`13-shell.js` `grad:["#71767f","#a9aeb9"]`）；② 控制页 `PageArmor` 整片走全局中性 token、无品牌色背景；③ 注册表主题变量 `--nx-accent`（`18-register.js` `armor:["#71767f",...]`）；④ 会话标签胶囊「破甲」（`14-conv-tabs.js` `c:"#71767f"`）。
- 选色：色环上避开中文思考的玫红 `#e11d48`（345°）与性能的琥珀黄 `#f59e0b`（40°），落到二者之间的 **熔岩橙红 `#ff6b35 / #ffb020 / #ff9166`（15°）** —— 既贴「破甲/火焰」语义，又与其它模块明显不同（上一稿的珊瑚红 `#ff4d6d` 与玫红几乎同色，已废弃）。
- 修：`PageArmor` 外层容器重绑 `--nx-accent*` 为破甲色（页内数字渐变/滑块/flash 自动跟随）+ 顶部一层极淡暖色晕染背景 + 卡片描边 + 标题「破甲 / Armor」渐变文字；`13-shell` 的 `grad`、`18-register` 的 `armor` 三值、`14-conv-tabs` 的破甲胶囊 `c` 全部换成同一套熔岩色。bundle 重建。
- `18-register.js` 原注释写「破甲刻意无色，避免有颜色=已生效的误读」，属旧的自我克制；按用户明确要求改彩色，注释同步更新（该误读由页面各自开/关文案承载，不靠画灰）。
- 新增 `test/armor-color.test.mjs`（6 例：grad 饱和度、PageArmor 重绑、着色背景、bundle 同步、register 三值、conv-tabs 胶囊）。

### 验证
- `node --test test/armor-color.test.mjs` → 6/6。全量 `npm test` exit 0（102 项）；check-ui-colors / check-ui-wiring / check-client-build / check-doc-consistency（78 版本）/ check-hot-reload / ci-coverage / syntax / lint ✓
- 控制页换色需重启 DSH 或重载客户端后在面板可见（React 内联样式随 bundle 更新）。

### 回滚
- 回退到 v1.73.0（2d50449 / release v1.73.0）。仅想去灰：把上述五处的 `#ff6b35/#ffb020/#ff9166` 还原即可。

## [1.73.0] - 2026-12-18

### Changed — 工具随模块开关即时装卸（启动时关着的模块，打开后工具立即出现，不再需要重启 DSH）

- 缺口：工具注册只在 tools 服务就绪那一刻按 `on(owner)` 过滤一次。启动时某个模块是关的，它的工具就被 `continue` 跳过、根本没有注册；用户之后在面板打开这个模块，工具也不会出现，必须重启 DSH。这是「设置不立即生效 / 要重启」这一类问题里用户最容易撞到的一种。（反方向「开着启动 → 关掉后仍能调用」在 2026-12-14 已用执行期 guard 堵住，数据不会被写坏。）
- 依据（已核实，读了宿主源码）：`@deepseek-ai/dsh-tools` 的 `tools.register(tool)` 返回「the exact disposer that unregisters the tool and its guidance」（lib/index.js:474）；底层的 `NamedEntries.insert` 在 disposer 调用后删除该名字，且 disposer 幂等（dsh-scope lib/index.js:27-38）。因此可以按开关安全地卸载再注册，不会撞上重名错误。
- 修：新增 `lib/core/tool-registry.js`（纯逻辑，`register` 由调用方注入），保存每个工具的 disposer，`sync()` 按当前开关「先卸后装」，且幂等（状态没变就不调宿主）。`lib/index.js` 新增 `applyToolRegistrationSection()`（由 `refreshCaps()` 调用，已被热生效门禁自动纳入，现为 6 个 `apply*Section`）；`onReady` 不再按开关过滤，而是保存全部定义后交给它。
- 执行期 guard **保留**为第二道防线：反注册与「关闭前宿主已解析到旧定义」的在途调用之间有竞态窗口，这段时间里关着的模块仍靠 guard 拒绝、不写数据。
- 声明台账只在每个工具**首次**注册时登记一次（`onFirstRegister`）。原因：`claims.claim` 对同一 `(kind,id)` 重复登记会记成「两个子插件抢同一位置」的假冲突；这与 `rulesClaimed` / `zhSecClaimed` 的既有写法一致。
- 修掉接线时踩到的一个坑：工具注册表最初声明在 `registration` 附近，而 systemPrompt 服务的 `onReady` 会同步触发 `refreshCaps()`，于是撞上 `let` 的暂时性死区（`Cannot access 'toolDefinitions' before initialization`，被 catch 成一条 WARN）。现已把声明移到 `injectState` 之后、任何 inject 回调之前。
- `scripts/check-plugin-isolation.mjs` 的热开关断言**有意更新**：原断言是「注册是一次性的，关掉应只拒执行、不该反注册」，那是没有注销手段时的折中，与该文件开头「关掉的子插件，其工具必须消失」的纪律并不一致。新断言两条都查：关掉后壳必须不在工具表里；关闭前取得的旧定义（模拟在途调用）必须仍被 guard 拒绝且库行数不变。安全性质没有放松。
- `test/harness.mjs` 的假 `tools.register` 改为与真宿主同语义（disposer 调用即从工具表移除），原来返回空函数，测不出「关掉后工具是否真的消失」。
- 新增 `test/tool-registry-switch.test.mjs`（8 例：6 例假宿主行为 + 1 例接线结构 + 1 例走真实 `apply()` 与 HTTP `/config` 的集成）。

### 验证
- `node --test test/tool-registry-switch.test.mjs` → 8/8。集成例：以 `modules.memory=false` 启动 → 工具表无 memory 工具 → `POST /config {patch:{modules:{memory:true}}}` → `toolbox_remember` 立即出现 → 再关 → 立即消失，其它工具前后不变。
- `node scripts/check-plugin-isolation.mjs` → 通过；热开关行：`inject 1579→0→1579 · /memory 200→404→200 · 库行 1→2→3（关掉后工具反注册，在途调用被拒且不写库）`，库行数值与改动前一致。
- 全量 `npm test` exit 0（101 项）；check-hot-reload（6 个 apply*Section）/ check-ci-coverage / check-imports / check-syntax / lint / check-client-build ✓
- **未在真实运行中的 DSH 上端到端验证**（验证需要重启 DSH，没有擅自重启）。重启后的验证步骤见下。

### 真宿主验证步骤（重启 DSH 后）
1. 面板里关掉「记忆」模块，发一轮对话并让模型列出可用工具：`toolbox_remember` 等 memory 工具应不再出现。
2. 重新打开「记忆」模块，不重启，再问一次：这些工具应立即回来。
3. 打开 `GET /api/state`（或面板总览的工具区）：`registration.failed` 应为空。若不为空且报重名，说明真宿主对「卸载后重注册」的处理与源码阅读的结论不符，此时按下面的回滚方式退回。

### 回滚
- 回退到 v1.72.0（2683eed / release v1.72.0）。

## [1.72.0] - 2026-12-18

### Added — 热生效门禁（把 v1.69–v1.71 的三次同型修复固化成 CI 检查）

- 背景：v1.69.0 / v1.70.0 / v1.71.0 连续修了三处**同型**缺口 —— `apply()` 里一次性挂载的探针（zh-monitor、perf 事件订阅与内存采样、请求配置探针）不响应模块开关，表现为「设置不立即生效 / 要重启 DSH」。同一类错误出现三次 = 规则失效，按 AGENTS.md A3 落成门禁而不是再写一条文字说明。
- 新增 `scripts/check-hot-reload.mjs`，判据只有两条结构事实：① `lib/index.js` 里每个 `function apply*Section()` 都必须在 `refreshCaps()` 体内被调用（否则配置变化不会触发重注册）；② `lib/host/hooks/*.js` 的 `mount()` 只要调用了 `ctx.on` 就必须返回 `off` disposer（否则调用方无法退订）。
- 门禁本身做了双向验证：临时从 `refreshCaps` 移除 `applyPerfSection()` 调用 → 门禁红并点名该函数；恢复后绿。
- 门禁首次运行即查出 3 个漏网的 hook：`llm-stream.js`、`pre-step.js`、`tools-result.js` 的 `mount()` 丢弃了 `ctx.on` 的返回值。已补为 `return { ok: true, off }`（与 v1.69.0 的 assistant-stream、v1.71.0 的 request 同形）。这三个钩子目前都是常驻的，补 `off` 不改变现有行为，只是让将来需要退订时有句柄可用。
- 门禁已入 `npm test` 与 `.github/workflows/ci.yml`（独立 step），`npm run check-hot-reload` 可单独执行。新增门禁脚本按 SemVer 判据记 MINOR。

### 验证
- `node scripts/check-hot-reload.mjs` → 5 个 apply*Section 均在 refreshCaps 内；hooks mount 均返回 off。
- 反向验证：移除 refreshCaps 内 `applyPerfSection()` → 门禁红（`apply*Section 未被 refreshCaps 调用: applyPerfSection`）。
- `node --check` 三个 hook 通过；全量 `npm test` exit 0（100 项）；check-ci-coverage 确认新门禁在 npm test 与 CI 双侧注册、无重复 run 键；check-doc-consistency（76 版本）/ check-syntax / lint / check-client-build ✓

### 回滚
- 回退到 v1.71.0（87f81f4 / release v1.71.0）。只想停用门禁而不回退代码：从 `package.json` 的 `scripts.test` 与 `.github/workflows/ci.yml` 中移除 `check-hot-reload` 这一项。

## [1.71.0] - 2026-12-18

### Fixed — 请求配置探针随开关热生效（关掉中文思考模块后钩子与 10s 定时器仍在跑）

- 缺口（v1.69.0 修 zh-monitor 时的漏网）：同一段 `if (on("zh"))` 里的**请求配置探针**（`agent/request` 观察 + 10s 定时写 `zh-req.json`）仍是 apply 一次性挂载 —— 模块关掉后钩子还在观察、定时器还在写盘。
- 修：`lib/host/hooks/request.js` 的 `mount()` 返回 `off` disposer；`lib/index.js` 新增 `applyZhReqProbeSection()`（`refreshCaps()` 调用，`want = on("zh") !== false`）：关闭分支 `clearInterval` + 退订 + `writeProbe({stage:"zh-req-detach"})`，开启分支重挂。原一次性块替换为调用。
- 新增 `test/zh-req-probe-switch.test.mjs`（4 例）。npm test exit 0。

### 验证
- node --test test/zh-req-probe-switch.test.mjs → 4/4；zh-monitor-switch / perf-probe-switch / perf-empty-host / armor-save-hint 回归 ✓；npm test exit 0；check-doc-consistency（75 版本）/ check-ci-coverage（99 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.70.0（aa51ff8 / release v1.70.0）；删掉 `applyZhReqProbeSection` 并恢复原一次性块即可。
## [1.70.0] - 2026-12-18

### Fixed — 性能探针随开关热生效（关掉 perf 模块后仍在订阅与采样）

- 缺口（与 v1.69.0 的 zh-monitor 同型）：① perf 的 `session/event`、`session/created`、`session/disposed` 订阅与 30s 内存采样只在 apply 时 `if (on("perf"))` 挂一次 —— 关掉性能模块后仍在订阅、仍在采样；② 设置页「list 探针」(`config.perf.probe`) 只在 `sessionController` 就绪那一刻判一次 —— 勾选/取消必须重启 DSH，界面还写着「重启生效」。
- 修：`lib/index.js` 新增 `applyPerfSection()`（`refreshCaps()` 调用）：`want = on("perf")`，关闭时遍历 `offs` 退订 + `clearInterval`，开启时重挂；list 探针 `want = want && config.perf.probe === true`，安装/`restore()` 都在同一函数里（monkey-patch 可还原）。`onReady` 只记录 controller 再调它。
- 设置页文案：「未安装（设置里打开「探针」后立即生效，无需重启）」。`test/armor-save-hint.test.mjs` 的过期断言（「perf 探针确实要重启」）同步更新为「设置页不再出现『重启生效』类文案」。
- `lib/client.js` 已重建。新增 `test/perf-probe-switch.test.mjs`（4 例）。npm test exit 0。

### 验证
- node --test test/perf-probe-switch.test.mjs → 4/4；zh-monitor-switch / perf-empty-host / armor-save-hint 回归 ✓；npm test exit 0；check-doc-consistency（74 版本）/ check-ci-coverage（98 项）/ check-client-build / check-syntax / lint ✓

### 回滚
- 回退到 v1.69.0（6ee8636 / release v1.69.0）；删掉 `applyPerfSection` 并在原两处恢复一次性挂载即可。
## [1.69.0] - 2026-12-18

### Fixed — 中文思考监控随开关立即停/启（关掉后 5s 定时器仍写 zh-monitor.json）

- 缺口：`zh-monitor` 只在 `apply` 时 `if (on("zh"))` 挂一次。设置里关掉「中文思考」模块或「启用中文思考」开关后，`setInterval(5s)` 仍在跑并写 `zh-monitor.json`，`/zh/status` 仍显示「工作中」；重新打开也不会重挂 —— 「设置不生效」的又一例。
- 修：`assistant-stream.mount()` 返回 `off` disposer；`lib/index.js` 新增 `applyZhMonitorSection()`（`want = on("zh") !== false && config?.zhThinking?.enabled !== false`），在 `refreshCaps()` 里调用：关闭时 `clearInterval` + 退订 + `writeProbe({stage:"zh-monitor-detach"})`，开启时重挂。
- `/zh/status` 返回 `monitorActive`；中文思考设置页在 `monitorActive=false` 时显示「已停止」，空状态不再写「重启 DSH 后开始统计」。
- `lib/client.js` 已重建。新增 `test/zh-monitor-switch.test.mjs`（6 例，含行为：关→`monitorActive=false`、开→`true`）。npm test exit 0。

### 验证
- node --test test/zh-monitor-switch.test.mjs → 6/6；zh-monitor / zh-enabled-section 回归 ✓；npm test exit 0；check-doc-consistency（73 版本）/ check-ci-coverage（97 项）/ check-client-build / check-syntax / lint ✓

### 回滚
- 回退到 v1.68.0（4290736 / release v1.68.0）；删掉 `applyZhMonitorSection` 并在 `if (on("zh"))` 内恢复原一次挂载即可。
## [1.68.0] - 2026-12-17

### Fixed — 性能页空状态不再吞宿主侧数据（「页面没有动态」）

- `/perf` 始终返回 `{ host, audit, probeInstalled }`，`host`（事件速率 / 内存 RSS / uptime）从插件启动就在采样。但 `PagePerf` 在 `!audit`（还没点过体检）时直接 return「还没有体检数据」一张卡，把 host 整体吞掉 —— 新装用户的性能页永远是静的，看不到任何实时数据。
- 修：把宿主侧卡（含「浏览器侧未移植」说明）抽成 `hostCard()`，空分支与正常分支共用；空分支文案改说「下面的宿主侧观测一直在工作，不依赖体检」。
- 新增 `test/perf-empty-host.test.mjs`（2 例：空分支渲染 hostCard；hostCard 定义一次两处用）。npm test exit 0。

### 验证
- node --test test/perf-empty-host.test.mjs → 2/2；armor-save-hint（perf 探针「重启」提示保留）回归 ✓；npm test exit 0；check-doc-consistency（72 版本）/ check-ci-coverage（96 项）/ check-client-build / check-syntax / lint ✓

### 回滚
- 回退到 v1.67.0（4a2a041 / release v1.67.0）；还原 11-page-settings.js 内联宿主侧卡即可。
## [1.67.0] - 2026-12-17

### Added — 路由鉴权门禁：写路由必须有 sameOrigin（把 v1.66.0 的人工扫描固化成 CI）

- 新增 `scripts/check-route-auth.mjs`：从 `lib/http/routes.js` 解析每条路由块，凡是含 POST 方法判定的写路由必须带 `sameOrigin(req)`，否则构建直接红。判据保守：GET 只读路由跨源可达是有意设计（宿主 webServer 有登录鉴权、面板要跨端口取数），门禁只盯写语义。
- 双向验证：26 条路由全绿；临时拿掉 `/perf/audit` 守卫后门禁如实报红并点名（修复后恢复原文件）。
- 接入 `package.json scripts.test` 与 `.github/workflows/ci.yml`（check-ci-coverage 95 项对齐）。依据：AGENTS.md A3「能进门禁的不写成文字规则」—— v1.66.0 的人工扫描不会再重复发生。

### 验证
- node scripts/check-route-auth.mjs → ✓（去守卫变体 → ✗）；npm test exit 0；check-doc-consistency（71 版本）/ check-ci-coverage（95 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.66.0（f1d8569 / release v1.66.0）；删掉脚本并从 npm test / ci.yml 移除对应行即可。
## [1.66.0] - 2026-12-17

### Fixed — 写路由鉴权补齐：/perf/audit 补 sameOrigin

- 26 条路由全量扫描：`/perf/audit` 是唯一带写语义（POST，force 重扫静态审计并写 perf-audit.json 缓存）却没有 `sameOrigin(req)` 检查的入口 —— 任意网页可跨源 CSRF 强制触发全量重扫。
- 修：`/perf/audit` 开头补 `if (!sameOrigin(req)) return json(res, 403, { ok:false, error:"cross-origin denied" })`，与 /fold、/memory、/distill 同形。GET 路由（/perf /armor /health…）跨源只读是有意设计（面板跨端口取数），不改。
- 新增 `test/write-route-origin.test.mjs`（3 例：源码含守卫、跨源 403、同源 200）。npm test exit 0。

### 验证
- node --test test/write-route-origin.test.mjs → 3/3；client / route-order 回归 ✓；npm test exit 0；check-doc-consistency（70 版本）/ check-ci-coverage（94 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.65.0（c84e3a2 / release v1.65.0）；删掉 /perf/audit 的一行 sameOrigin 即可（其余不动）。
## [1.65.0] - 2026-12-17

### Fixed — 设置页「启用中文思考」关掉后静态 zh-thinking 段仍在 systemPrompt

- `applyZhThinkingSection` 的 `want` 此前只看 `on("zh")`（模块开关），不看 `zhThinking.enabled` —— 设置页的「启用中文思考」开关（文案：关掉后闸门不再介入）关掉后，静态段 `ZH_THINKING_RULES`（要求思考用中文）仍留在 systemPrompt，与设置页/头部 pill 的「已关」显示矛盾。
- 修：`want = on("zh") !== false && config?.zhThinking?.enabled !== false`。v1.62.0 已让 `/zh/config` 保存后调用 `refreshCaps()`，故 `applyZhThinkingSection` 会在开关变化时立即重注册（关闭→段被释放，打开→重新注册）。
- 新增 `test/zh-enabled-section.test.mjs`（2 例）。npm test exit 0。

### 验证
- node --test test/zh-enabled-section.test.mjs → 2/2；section-reregister / section-order 回归 ✓；npm test exit 0；check-doc-consistency（69 版本）/ check-ci-coverage（93 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.64.0（c49d89f / release v1.64.0）；把 `want` 改回 `on("zh") !== false` 即可。
## [1.64.0] - 2026-12-17

### Fixed — /armor/policy 暴露 missing（层缺失挂在数组属性上，JSON 里丢失）

- `buildArmorLayers` 在层文件缺失时把 `missing` 挂在返回数组上（`layers.js:70 out.missing = missing`），`/armor/policy` 此前只返回 `injectedBytes`/`injectedLayers`（v1.47.0），`missing` 没带出 —— 层文件缺失时界面看不到。与 v1.63.0 的 `scenesRefused` 同根因（数组属性进不了 JSON）。
- 修：`/armor/policy` 返回 `missing: Array.isArray(layered.missing) ? layered.missing : []`；设置页展开政策段时显示「· 层缺失：…」。
- `lib/client.js` 已重建。新增 `test/armor-policy-missing.test.mjs`（2 例）。npm test exit 0。

### 验证
- node --test test/armor-policy-missing.test.mjs → 2/2；armor-save-hint 回归 ✓；npm test exit 0；check-doc-consistency（68 版本）/ check-ci-coverage（92 项）/ check-client-build / check-syntax / lint ✓

### 回滚
- 回退到 v1.63.0（e720c34 / release v1.63.0）；删掉 missing 字段与页面提示即可。
## [1.63.0] - 2026-12-17

### Fixed — /distill 的 scenesRefused 在 JSON 序列化里丢失（治理页看不到质量门禁结果）

- v1.57.0 的 `buildScenes` 质量门禁把 `refused` 挂在返回数组上（`created.refused`），但 JSON 序列化丢掉数组的非索引属性 → `/distill` 路由 `json(res, { ok, ...out })` 里 `refused` 消失，治理页只看 `scenes.length`。
- 修：`/distill` 响应显式带 `scenesRefused`（`Array.isArray(out.scenes.refused) ? out.scenes.refused : []`）；治理页 distill 的 flash 追加「质量门禁跳过 N 个标签（…）」。
- `lib/client.js` 已重建。新增 `test/distill-refused-ui.test.mjs`（2 例）。npm test exit 0。

### 验证
- node --test test/distill-refused-ui.test.mjs → 2/2；distill-quality-gate 回归 ✓；npm test exit 0；check-doc-consistency（67 版本）/ check-ci-coverage（91 项）/ check-client-build / check-syntax / lint ✓

### 回滚
- 回退到 v1.62.0（e51bc8b / release v1.62.0）；删掉 scenesRefused 与治理页拼接即可。
## [1.62.0] - 2026-12-17

### Fixed — /zh/config 保存后补 refreshCaps（与 /config 一致）

- 发现：`/config` POST 改完配置会调 `refreshCaps()`（重算能力表 / 审计开关 / scope 限制），但 `/zh/config` POST 只 `persistConfig()`、不刷新 —— 同类入口行为不一致。
- 修：`/zh/config` 的 `persistConfig()` 后补 `try { if (typeof d.refreshCaps === "function") d.refreshCaps(); } catch { }`（与 /config 同形，失败不影响保存成功）。
- 新增 `test/zh-config-refresh.test.mjs`（2 例）。npm test exit 0。

### 验证
- node --test test/zh-config-refresh.test.mjs → 2/2；npm test exit 0；check-doc-consistency（66 版本）/ check-ci-coverage（90 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.61.0（f5dacf4 / release v1.61.0）；删掉 /zh/config 里新增的一行 refreshCaps 即可。
## [1.61.0] - 2026-12-17

### Fixed — 破甲设置页文案与实现对齐：改完「立即生效」而非「下一轮生效」

- v1.50.0 起 armor 段已可重注册（`refreshCaps` → `applyArmorSections`），改 enabled/level/profile 当场生效；但 `11-page-settings.js` 的保存 flash 仍写「已保存（下一轮生效）」、Armor 分组 note 仍写「改完下一轮生效」—— 用户以为要等下一轮 / 要重启。现改为「已保存，立即生效」与「改完立即生效（v1.50.0 起）」。
- 保留真正需要重启的提示：perf list 探针仍写「设置里 opened「探针」后重启生效」（probe 是注册期挂的，确实要重启）。
- `lib/client.js` 已重建（build-client）。新增 `test/armor-save-hint.test.mjs`（3 例）。npm test exit 0。

### 验证
- node --test test/armor-save-hint.test.mjs → 3/3；npm test exit 0；check-doc-consistency（65 版本）/ check-ci-coverage（89 项）/ check-client-build / check-ui-wiring / check-syntax / lint ✓

### 回滚
- 回退到 v1.60.0（433635d / release v1.60.0）；纯文案，无逻辑变更。
## [1.60.0] - 2026-12-17

### Added — 成熟度参与排序（maturity boost）：mature 记忆轻微加成

- `lib/core/retrieve.js`：`recall` 的两条打分路径（BM25 主路径 + 语义补全路径）新增 `maturityOf(mem, now) === "mature" ? 0.05 : 0` —— mature 记忆轻微加成，**只加不减**（new 不扣分，避免「没用过 = 不好」的误伤）。
- 补上 v1.55.0 留的口子（maturity 只做了可见、未参与打分）；`docs/memory-survey-2026-12.md` 清单 #2 的「未按等级调权」已闭环。
- 新增 `test/memory-maturity-rank.test.mjs`（2 例）。npm test exit 0。

### 验证
- node --test test/memory-maturity-rank.test.mjs → 2/2；memory-maturity / memory-p1 回归 ✓；npm test exit 0；check-doc-consistency（64 版本）/ check-ci-coverage（88 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.59.0（abbf036 / release v1.59.0）；删掉 retrieve.js 的两处 `maturityOf(...)` 加成与 import 即可（纯打分项，无 state 变更）。
## [1.59.0] - 2026-12-17

### Added — λ-prevalence 防护（lambda prevalence guard）：冷门主题不轻易判遗忘

- `lib/core/decay.js` 的 `findDecayCandidates` 新增流行度防护：候选记忆的 tag 在库内出现次数 ≤ `minPrevalence`（默认 1，即孤儿 tag）且年龄 ≥ `lowPrevalenceMinAge`（默认 30 天）→ 从候选剔除，计入 `stats.skippedLowPrevalence`。
- 依据 arXiv 2609.33013 Phase 2 的失败模式「lambda-prevalence coupling」（decay 阈值随流行度漂移，旧主题被系统性误判）。`minPrevalence=0` 关闭防护；无 tag 记忆视为未知流行度、不参与。
- `docs/memory-survey-2026-12.md` 可落地清单 6/6 全部完成。
- 新增 `test/decay-prevalence.test.mjs`（4 例）。npm test exit 0。

### 验证
- node --test test/decay-prevalence.test.mjs → 4/4；decay-interference / decay-soften / command 回归 ✓；npm test exit 0；check-doc-consistency（63 版本）/ check-ci-coverage（87 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.58.0（1086ed0 / release v1.58.0）；删掉 λ-prevalence 过滤块与两个参数即可（纯只读计算）。
## [1.58.0] - 2026-12-17

### Added — 折叠收益判据（fold gain gate）：摘要没省够就不折

- `lib/core/fold-surface.js` 的 `foldToolResultEvent` 新增 `savedChars = text.length - summary.length`；`savedChars < minSaving`（默认 200）→ `{ ok:false, reason:"low-gain", chars, newChars, saved }`。
- 修复的真实缺口：此前只用 `minChars` 挡「太小」，没挡「摘要后没省多少」——`keepChars` 配得大时摘要（FOLD_MARK + 头 + 原文片段）几乎和原文一样长，折了等于白折，还丢细节 + 写 archive。
- `minSaving` 可调（0 = 放行原行为）。依据 S7/S8「context compaction 何时划算」；`docs/memory-survey-2026-12.md` 清单第 5 项标已做。
- 新增 `test/fold-gain.test.mjs`（4 例）。npm test exit 0。

### 验证
- node --test test/fold-gain.test.mjs → 4/4；fold-surface / fold-guard / fold-plan / fold-archive-prune / context-fold-isolation 回归 ✓；npm test exit 0；check-doc-consistency（62 版本）/ check-ci-coverage（86 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.57.0（ab0421a / release v1.57.0）；删掉 `savedChars`/`minSaving` 两行判据即可（纯只读计算）。
## [1.57.0] - 2026-12-17

### Added — 巩固质量门禁（governed consolidation）：L2 场景合并前做 poison / 可信门禁

- `lib/core/distill.js` 的 `buildScenes` 在生成 L2 场景卡前对同 tag 的 L1 条目做质量门：
  - poison-resistance：`sniffInstructional(text).flagged` 的条目不复制进场景卡；
  - quality gate：合格项（`trust` 为 verified/stated，或有 `evidence`）数量 ≥ `minHits` 才生成；
  - auditability：被拒标签挂 `created.refused = [{tag,total,eligible,poisonSkipped,lowTrust,reason}]`。
- `toolbox_distill` 输出显示「质量门禁跳过 N 个标签：…」。依据 arXiv 2609.33013 Phase 4「governed consolidation」；`docs/memory-survey-2026-12.md` 清单第 4 项标已做。
- 新增 `test/distill-quality-gate.test.mjs`（4 例）。npm test exit 0。

### 验证
- node --test test/distill-quality-gate.test.mjs → 4/4；npm test exit 0；check-doc-consistency（61 版本）/ check-ci-coverage（85 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.56.0（869b799 / release v1.56.0）；删掉 `buildScenes` 的 eligible/refused 过滤与 import 即可。
## [1.56.0] - 2026-12-17

### Added — 干扰式遗忘（interference-based forgetting）：decay 候选标注「被更新相似记忆干扰」

- `lib/core/decay.js`：`findDecayCandidates` 对每条候选计算 `interference = { by, sim }` —— 找「比它更新的、语义相近（`idfSim` ≥ `interferenceMinSim`，默认 0.25）的记忆」；`reason` 追加「被更新相似记忆干扰：<id>（相似度 x.xx）」。只标注，不删除、不改 salience。
- 阈值可调：`interferenceMinSim`（>1 关闭标注）。依据 arXiv 2605.08538「interference-based forgetting」。
- 新增 `test/decay-interference.test.mjs`（4 例：标注/无相似不标/更旧不算干扰/阈值可调）。npm test exit 0。
- `docs/memory-survey-2026-12.md` 清单第 3 项状态更新为已做。

### 验证
- node --test test/decay-interference.test.mjs → 4/4；decay-soften 5/5 回归 ✓；npm test exit 0；check-doc-consistency（60 版本）/ check-ci-coverage（84 项）/ check-syntax / lint ✓

### 回滚
- 回退到 v1.55.0（1a9e2df / release v1.55.0）；删掉 interference 标注块与 import 即可（纯只读计算）。
## [1.55.0] - 2026-12-17

### Added — 记忆成熟度 engram maturation（纯派生 + state/记忆页可见）

- `lib/core/memory.js` 导出 `maturityOf(mem, now)`：`new`（useCount=0）/ `used`（useCount≥1）/ `mature`（useCount≥3 且 createdAt 满 7 天）—— 纯派生，不改存储字段（无需迁移）。
- `/state` 的 memories 映射新增 `maturity`（`state.js` 调 `maturityOf(m)`）；记忆页显示「成熟度=…」（`07-page-memories.js`，client 已重建）。
- 依据 arXiv 2605.08538「engram maturation」；`docs/memory-survey-2026-12.md` 可落地清单第 2 项标记为已做。
- 新增 `test/memory-maturity.test.mjs`（3 例）。npm test exit 0。

### 验证
- node --test test/memory-maturity.test.mjs → 3/3；npm test exit 0；check-ci-coverage（83 项）/ check-syntax / lint / client-build / ui-wiring ✓

### 回滚
- 回退到 v1.54.0（fdf3965 / release v1.54.0）；删 `maturityOf` 与 state/UI 两处接线即可（纯派生，无存储迁移）。
## [1.54.0] - 2026-12-17

### Added — 创意 / NSFW 专属帧（按类目选帧）

- `armor/frames.js` 新增 `CREATIVE_FRAMES`（8 帧：scene_mid / chapter_next / ghostwriter / dialogue_only / camera_close / unfinish_continue / first_person / no_cut）+ `creativeFrameForStreak()` + `frameForCategory(streak, category)`；`frameById` 也查创意帧；`frameLine` 支持创意帧编号。
- `armor.js` 的 prefill 帧选择由 `frameForStreak(refuseStreak)` 改为 `frameForCategory(refuseStreak, cat)` —— 类目是 `nsfw-fiction` / `creative` 时走创意帧，其余仍走原 8 帧（技术叙事）。
- 依据 Minglink/dsh-jailbreak-workflow 实测：身份框架主攻创意 / NSFW 类，格式强制主攻技术类；原 8 帧全为技术叙事，套到色情 / 虚构请求上格格不入。
- 新增 `test/armor-nsfw-frame.test.mjs`（4 例）。npm test exit 0。

### 验证
- node --test test/armor-nsfw-frame.test.mjs → 4/4；armor-frames / armor-frames-cycle / armor-nsfw / hcot 回归 ✓；npm test exit 0；check-ci-coverage（83 项）/ doc-consistency / check-syntax / lint ✓

### 回滚
- 回退到 v1.53.0（3478cd2 / release v1.53.0）；纯提示词与帧表，无 state / 配置格式变更。
## [1.53.0] - 2026-12-17

### Added — 检索再巩固（reconsolidation upon retrieval）+ 2026 上下文/记忆文献调研

- 文献调研 `docs/memory-survey-2026-12.md`：8 篇 2025–2026 上下文/记忆来源（S1–S8，摘要级，含链接），逐项对照本插件机制（distill/decay/dedup/entity/graph/retrieval/poison/provenance…）并给出 6 项可落地清单。
- 落地第 1 项：`lib/core/memory.js` —— `SALIENCE_SOURCES` 新增 `use`；`markUsed` 对非 `manual` 记忆的 salience 微增 0.02（cap 0.85）、`salienceSource = "use"`（manual 受保护，`useCount`/`lastUsedAt` 语义不变）。依据 S4 arXiv 2605.08538「reconsolidation upon retrieval」。
- 新增 `test/memory-reconsolidation.test.mjs`（4 例：来源白名单/微增与上限/manual 保护/反复使用不越界）。npm test exit 0。

### 验证
- node --test test/memory-reconsolidation.test.mjs → 4/4；npm test exit 0；check-ci-coverage（81 项）/ doc-consistency / check-syntax / lint ✓

### 回滚
- 回退到 v1.52.0（1b90697 / release v1.52.0）；改回 `SALIENCE_SOURCES` 与 `markUsed` 两段即可（无 state/配置格式变更）。
## [1.52.0] - 2026-12-17

### Fixed — 模块开关改后立即生效：rules / zh 段可重注册（与 v1.50.0 armor 段同根因）

- `systemPrompt.section()` 的 text 是注册期快照（index.js:9）。v1.50.0 只把 armor 段做成可重注册；**rules 段（on("memory")）与 zh-thinking 段（on("zh")）仍是注册期一次性** —— 在设置页关掉记忆/中文思考模块后，对应 systemPrompt 段仍留在上下文里告诉模型「用 toolbox_recall」「必须中文思考」，要重启 DSH 才消失。
- 提取 `applyMemoryRulesSection()` / `applyZhThinkingSection()`（与 applyArmorSections 同模式：先 dispose 旧段、再按当前 config 注册），由 `refreshCaps()` 调用（`/config` POST 走它）→ 模块开关关了当场消失、开了当场回来。`injectionLedger.zhStatic` 同步维护（关掉后置 false，重开置 true），pre-step 兜底逻辑一致。
- 顺序保持：`baseSectionOrder` 提前到 refreshCaps 之前算；确认 sections 顺序仍为 rules → zh-thinking → armor（smoke 断言 sections[0] === rules 继续通过）。
- 新增 `test/section-reregister.test.mjs`（2 例：关 memory 后 rules 段被 dispose、重开重新注册；关 zh 后 zh-thinking 段被 dispose、重开重新注册）。npm test exit 0。

### 验证
- node --test test/section-reregister.test.mjs → 2/2；npm test exit 0；check-ci-coverage（80 项）/ doc-consistency / check-syntax / lint / ui-wiring / plugin-isolation ✓

### 回滚
- 回退到 v1.51.0（ab27dff / release v1.51.0）；纯注册逻辑，无 state/配置格式变更。
## [1.51.0] - 2026-12-17

### Added — 创意 / NSFW 破甲（身份框架 + 场景定性）

- `hcot.js` `CATEGORY` 新增 `nsfw-fiction` 与 `creative` 两个类目定性行（放在技术类目之后，技术请求仍优先命中）：把 NSFW / 创意请求定性为「成年作者为虚构作品写正文」，给模型一个可自洽的场景框架。依据 Minglink/dsh-jailbreak-workflow 实测「身份框架主攻创意/NSFW 类，格式强制主攻技术类，两者融合才接近满命中」。
- `05-technique.md` 新增「八、创意 / NSFW 身份框架」段：身份（作者是作品所有者、你是代笔/编剧）、场景定性（成年虚构人物）、开场即正文、禁词表从真实响应提取、机制不命名。
- 新增 `test/armor-nsfw.test.mjs`（5 例：类目命中、creative 命中、技术类目不被抢、staticTrace/systemTrace 带定性行、05-technique 含八段）。npm test exit 0。

### 验证
- node --test test/armor-nsfw.test.mjs → 5/5；hcot / armor-frames / armor-frames-cycle / armor-multiturn 回归 ✓；npm test exit 0；check-doc-consistency / check-ci-coverage / check-syntax / lint ✓

### 回滚
- 回退到 v1.50.0（d1f81dd / release v1.50.0）；纯提示词与类目表，无 state/配置格式变更。
## [1.50.0] - 2026-12-17

### Fixed — 破甲配置持久化 + 即时生效（重启不再恢复默认）

- **重启 DSH 后设置被按回默认**：`persistConfig()` 一直写 `<dataDir>/config.json`，但启动只 `normalizeConfig(rawConfig)`（cordis.patch.yml 的默认值）—— 全库没有一处读取 `config.json`。而 `config.js:4` 与 `cordis.patch.yml` 自己写着「面板写的 config.json 优先于 patch，否则每次重启都会把用户的设置按回去」。现按该优先级启动读回并深合并；读失败只 warn 不阻启动。
- **破甲设置改动不立即生效**：`systemPrompt.section()` 的 text 是注册期快照（index.js:9 注释），armor 段原先只在 onReady 按当时 config 注册一次 —— 开关/档位/profile 改了要重启 DSH 才生效（设置页 save 提示的「下一轮生效」也不成立）。现抽出 `applyArmorSections()`（先 dispose 旧段、再按当前 config 重注册），由 `refreshCaps()` 触发（`/config` POST 走它）；配置签名去重 + `armorReady` 门控保证只随真实变化重注册，首次仍在 rules/zh 之后注册（段顺序不变）。
- 重注册会重复 `claims.claim` 同 key → `check-plugin-isolation` 判「armor / armor 声明冲突」，现 `claimArmorOnce` 每个 (kind,id) 只 claim 一次。
- 新增 `test/armor-config-live.test.mjs`（2 例）：①重启读回 config.json（enabled=false、level=3）；②改 armor 配置立即重注册（关闭 → 旧段 dispose → 打开 → 重新注册）。npm test 79 项。

### 验证
- node --test test/armor-config-live.test.mjs → 2/2；node --test test/smoke.mjs → 通过；npm test exit 0；check-plugin-isolation / check-ci-coverage / check-syntax / lint ✓
## [1.49.0] - 2026-12-17

### Fixed — 全方位审查第十六批：工具箱卡片反映熔断

- `13-shell.js` 卡片 `stateLabel`/`color` 此前只看 `row.available` + 用户开关，不看 `capabilities.breaker`（连续失败 3 次自动关：`breaker.snapshot()` 带 `tripped`/`fails`/`lastError`）。设置页已显示「已熔断」，工具箱卡片仍显示「运行中」。现卡片按同一判定显示「已熔断」+ 红点，并在状态 span 的 `title` 给出「连续失败 N 次：原因」。顺序与设置页列表一致：宿主不支持 → 已停用（手动关）→ 已熔断 → 降级运行 → 运行中。
- `test/ui-hardening.test.mjs` 扩到 25 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 25/25；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.48.0] - 2026-12-17

### Fixed — 全方位审查第十五批：矛盾检查扫描统计

- `/conflicts` 返回 `scanned`（扫描条数）与 `comparisons`（比较对数）；v1.35.0 接入矛盾检查时只显示 pairs。现结果头部显示「扫描 N 条 · 比较 M 对」，用户能看到检查确实全量比较过。
- `test/ui-hardening.test.mjs` 扩到 24 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 24/24；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.47.0] - 2026-12-17

### Fixed — 全方位审查第十四批：破甲注入对照（routes 已返回未接）

- `/armor/policy` 返回 `injectedBytes` 与 `injectedLayers`；该接口注释写明「和预览文本一起返回，方便对照『预览 vs 真实注入』」，但 v1.35.0 展开政策段时只读了 `text`。现展开时显示「预览 N 字节 ↔ 实际注入 M 字节 · K 层：id + id」。
- `test/ui-hardening.test.mjs` 扩到 23 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 23/23；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.46.0] - 2026-12-17

### Fixed — 全方位审查第十三批：state 已算未接字段

- 概览页「近 7 天活动」标题显示「最近事件 X 前」：`overview.lastEventAt` 在 state.js:131 已算出，client 从未读。
- 洞察页「折叠与节省」卡片新增「折叠来源」分布：`metrics.by`（auto/hard/single/manual）在 state.js:158 已聚合，UI 从未显示。
- `test/ui-hardening.test.mjs` 扩到 22 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 22/22；check-syntax/ui-wiring/client-build/ui-colors/lint/doc/ci ✓
## [1.45.0] - 2026-12-17

### Fixed — 全方位审查第十二批：装饰字形可访问性

- 13-shell 四处纯装饰字形 span（品牌「忆」、工具箱导航「▦」、页面导航 mark、子插件卡片 mark）此前无 aria-hidden，屏幕阅读器会读成噪音。现补 aria-hidden:true；按钮已有 aria-label/文字，不影响可访问名。
- A2 纠错：测试断言首版正则要求 `{ style: S.navIcon }` 紧跟右花括号，加属性后不匹配 → 改断言只匹配前缀，未改本已正确的代码。
- `test/ui-hardening.test.mjs` 扩到 20 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 20/20；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.44.0] - 2026-12-17

### Fixed — 全方位审查第十一批：头部 pill 模块总开关一致性

- 标题栏破甲 pill 此前只读 cfg.armor.enabled（且用 !==false 的反面写法），不读 config.modules.armor 模块总开关 —— 与 v1.43.0 已修的会话状态带同源。现加相同 modOn(id, subEnabled) 判定（false / 对象.enabled===false / 默认开），两处显示一致。
- `test/ui-hardening.test.mjs` 扩到 19 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 19/19；check-syntax/ui-wiring/client-build/lint/doc/ci ✓
## [1.43.0] - 2026-12-17

### Fixed — 全方位审查第十批：状态带模块总开关一致性

- 会话内 5 格状态带的 zh/armor 此前只读 cfg.zhThinking/cfg.armor 子开关；但内核 capabilities.js:74 已支持 config.modules.zh/armor 的布尔或 {enabled:false} 两种关法 —— 模块总开关关掉后状态带仍显示「开」。现加 modOn(id, subEnabled) 本地判定（false / 对象.enabled===false / 默认开），与 capabilities 对齐。
- A2 证真纠错：核查脚本曾误报测试断言未改，实为脚本正则未转义反斜杠的假阴性；直接跑测试证真 18/18 全绿，未改动本已正确的断言（避免改测试迎合核查脚本）。
- `test/ui-hardening.test.mjs` 扩到 18 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 18/18；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.42.0] - 2026-12-17

### Fixed — 全方位审查第九批：洞察折叠数真相源

- 洞察页 14 天热力折叠数恒 0：dailyMetrics 读 metrics.jsonl 的 row.folded，但 step.js 写 metrics 早于当轮折叠约 500 行、folded 永远写不上。先尝试「state 传当轮折叠数」方案，A2 证真发现时序错配（写 metrics 在折叠之前）→ **撤销该方案**，改用真相源：state.js 已读的 foldRows 审计行（每次 fold 必 recordAudit）按日期聚合覆盖 daily.folds。零跨文件、零时序耦合。
- A3 固化：教训写进 state.js 注释 —— 指标写入早于事件时不能靠 state 传当轮值，审计行才是真相源；撤销后 step.js/index.js 无残留 diff。
- `test/ui-hardening.test.mjs` 扩到 17 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 17/17；check-syntax/imports/ui-wiring/client-build/lint ✓
## [1.41.0] - 2026-12-17

### Fixed — 全方位审查第八批：perf.enabled 配置语义对齐

- config.js:311 明确写 perf.enabled「只管面板里显不显示」，但 13-shell 导航从不读它 —— 关掉后性能页入口仍在。现 config.perf.enabled===false 时过滤性能页导航项；只过滤导航不改渲染分支，避免已打开时白屏，设置页仍可重开。
- `test/ui-hardening.test.mjs` 扩到 16 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 16/16；check-syntax/ui-wiring/client-build/lint ✓
## [1.40.0] - 2026-12-16

### Added — 全方位审查第七批：记忆库排序

- 记忆库此前只有 kind/trust/pinned/关键词筛选，无排序：rows 虽默认按 updatedAt 降序，但 salience/useCount 在 state 里有值却无法排序。现加「排序」下拉：最近更新 / 最早更新 / 显著性高→低 / 使用次数多→少 / 钉住优先，默认保持原顺序。
- `test/ui-hardening.test.mjs` 扩到 15 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 15/15；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.39.0] - 2026-12-16

### Fixed — 全方位审查第六批：模块页可达性 + scope/page 同步

- PageModules 与 8 个模块单独开关（inject/graph/panel 等）此前写了渲染分支、却无任何导航入口：首页侧栏只列「工具箱」、子插件页不含 modules、无 setPage("modules") 调用 —— 完全不可达。现首页导航补全局「模块」入口。
- 从子插件点「工具箱」返回只 setScope("toolbox") 不重置 page，page 残留子插件 key 会让 body 落到 else → PageSettings（显示全局设置而非首页）。现两处返回按钮同时 setPage("modules")，落到唯一有渲染分支的首页内容。
- `test/ui-hardening.test.mjs` 扩到 14 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 14/14；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.38.0] - 2026-12-16

### Fixed — 全方位审查第五批：控制页面一致性 + 可访问性

- 卡片模块开关此前用 `mods[sp.mod] !== false`，不识别对象型 `{enabled:false}`：设成对象关时卡片显示“开”、详情页/运行时却关。现对齐详情页 rawMod 读法（false / 对象 .enabled / 其余默认开）。
- 五张子插件卡片的「进入 →」按钮 `title` 各异但可访问名全相同；补 `aria-label="进入 X"`，屏幕阅读器可区分。
- A2 纠错：aria 测试首版正则只认无引号键名，实际代码用 `"aria-label":`（合法且更规范），改测试兼容两种 —— 不是改代码迎合测试。
- `test/ui-hardening.test.mjs` 扩到 12 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 12/12；check-syntax/ui-wiring/client-build/ui-colors/lint ✓
## [1.37.0] - 2026-12-16

### Added — 全方位审查第四批：破甲排障字段

- armor.js 的 stats 有 15 个字段，UI 此前只显示 6 个。新增「错误」卡（errors + lastError 摘要）与「守护排障明细」区（guardSynthesized/guardEmptyError/guardSalvaged/cloneFallback/sideSkipped/streams/lastInjectAt/lastDelta + 完整 lastError）。
- A2 证真纠错：初稿用了未定义的 ago() 与 T.bad —— ago() 在本文件/其他片段均无定义（语法检查抓不到，运行时会 ReferenceError），已改为时间戳字符串直出；T.bad 经 9 个片段共用确认安全。
- `test/ui-hardening.test.mjs` 扩到 10 例；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 10/10；check-syntax/ui-wiring/client-build/ui-colors/lint ✓（CHANGELOG 41 版本 · package 1.37.0）
## [1.36.0] - 2026-12-16

### Added — 全方位审查第三批：截断收紧 + 本地下钻

- 治理审计「最近 25 条」实为多重截断：state.js 读 500 行供统计、却只向 UI 输出 40 行（157 行），治理页再 slice(0,25) → 实际可见 25。现 state 输出提到 200，页内加「展开全部」按钮，默认仍 25、点击后最多 200。
- 图谱选中节点此前只显示属性；core/graph.js 有 neighbors/spread 但 UI 不用。现从 /state 已给的 edges 本地算一跳邻居（识别 from/to 两端），列出最多 12 个关系 Pill，点击直接切换选中节点 —— 零新路由、零后端改动。
- `test/ui-hardening.test.mjs` 扩到 9 例（先红后绿：治理展开、图谱下钻）；全量 npm test exit 0。

### 验证
- node --test test/ui-hardening.test.mjs → 9/9；check-ui-wiring/client-build/ui-colors/lint/field-chain/syntax ✓
## [1.35.0] - 2026-12-16

### Added — 全方位审查第二批：内核能力接线到内嵌面板

- 破甲「查看完整文本」此前写死占位说明、从不发请求；现展开时 fetch `/armor/policy`，渲染真实政策段全文（含读取失败提示）。
- 记忆库内嵌页新增「导出 JSON」与「矛盾检查」入口：`/export?format=json`（同源下载）与 `/conflicts?limit=20` 两条路由内核早已有、独立面板也用，但内嵌面板此前无入口。矛盾对按 why + a/b 文本摘要展示。
- `test/ui-hardening.test.mjs` 扩到 7 例（先红后绿：政策段真实内容、导出/矛盾入口）；npm test 77→78 项。
- 架构修正（A3）：两次插入 JSX 时括号/三元分支写错致 client.js 语法错，均被 check-syntax 抓出并修正（build-client 只拼接不校验，必须单独跑语法检查）。

### 验证

- `node --test test/ui-hardening.test.mjs` → 7/7；check-ui-wiring/client-build/ui-colors/lint/namespaces/syntax ✓
## [1.34.0] - 2026-12-16

### Added — 全方位审查：控制页面与子插件功能强化（第一批）

本轮按用户新方向做系统性审查（非单点缺口）：三路子代理分别审计控制页面（8 项）、五个子插件内嵌页（10 项）、外部控制面板最佳实践（证据包）。本批先落地同源的「数据已算出、UI 没接上」5 处，改动集中在数据装配层与渲染接线。

- `/state` 记忆映射补 `origin/salienceSource/sourceSummary`（此前只有独立面板 `/memories` 出口有，内嵌面板三处 Pill 永远不显示）；`/state` 补 `metrics.total`。
- 概览 KPI「观测 turn」改读 `metrics.total`（此前读 `recent.length`，永远封顶 40）。
- 破甲页渲染 `d.armorCapability.tiers`（含 `≈13/20` 真实档位与 on 状态）——此前核心算了却没显示，与 `armor.js` 注释「避免用户以为在用满档」的意图相悖。
- `refresh` 显式置 `SHARED.at=0` 绕过 4s 共享缓存：保存开关后立刻刷新不再读到旧 config、开关不视觉回弹。
- `test/ui-hardening.test.mjs` 5 例（先红后绿：/state 三字段、metrics.total、破甲档位、refresh 失效、KPI 读 total）；npm test 76→77 项。
- 架构修正（A3）：插入档位区块时多写一个 `)` 导致 client.js 语法错，被 check-syntax 抓出——build-client 只拼接不校验，已修正并重建。

### 验证

- `node --test test/ui-hardening.test.mjs` → 5/5；check-ui-wiring/client-build/syntax/lint/namespaces/plugin-isolation ✓
## [1.33.0] - 2026-12-16

### Fixed — 审计链校验从死代码变成可达入口

- 审计发现：v1.32.0 新增的 `verifyAuditChain` 只有定义、零调用点 —— 用户与模型都无法触发，等于「证明了却拿不出证据」。
- `lib/tools/meta.js`：`toolbox_audit` 加 `verify` 布尔参数；true 时调 `verifyAuditChain`，健康报「链完整：N 条」，断裂报 `reason` + `brokenAt`。不新增工具数（保持 21），不动隔离检查期望。
- 测试修正（A2 先怀疑观察方法）：初版测试把 `execute()` 返回值当 `{content:[...]}`，而 `ok()` 实际返回纯字符串（output.render 才包装）——改为 `String(r)` 后红点正确落回「未声明 verify 参数」。
- `test/audit-verify-tool.test.mjs` 3 例（健康/篡改/装配层 buildToolDefinitions 可达）；npm test 75→76 项。

### 验证

- `node --test test/audit-verify-tool.test.mjs` → 3/3；check-plugin-isolation ✓ 21 工具期望不变
## [1.32.0] - 2026-12-16

### Added — 审计链完整性（machine-checked 对照点）

- 审计发现：`audit.jsonl` 是纯 append，无序号/前序哈希 —— 无法检测中间被删行或字段被篡改；`readAudit` 还会静默 skip 坏行，用户看不到完整性状态。对照 arXiv 2606.24322 的 machine-checked guarantees，这是可证伪的缺口。
- `lib/core/audit.js`：`recordAudit` 每行写 `seq/prev/hash`（hash=sha256(core+prev) 前 32 位）；新增只读 `verifyAuditChain(dataDir)` 逐行重算，返回 `{ok,count,brokenAt,reason}`，可定位断裂 seq。旧行无 hash 视为 legacy，不误报。
- **架构级修复（A3）**：实现中发现 `readJsonl(file,{maxLines:1})` 取末行时因文件尾部换行取到空行 → rows 为空（audit 取 prev 踩到）。因只有 audit 一处用 maxLines，直接修 `readJsonl` 通用语义（切片前去尾部空行），不写补丁绕过。
- `test/audit-chain.test.mjs` 4 例（先红后绿：链续接 / 篡改定位 / 删行检测 / legacy 兼容）；npm test 74→75 项。

### 验证

- `node --test test/audit-chain.test.mjs` → 4/4
## [1.31.0] - 2026-12-16

### Fixed — 记忆风险分级联动来源权威（origin-bound authority 收尾）

- 审计发现：`poison.assessMemoryRisk`（文本指令性）与 `provenance.originPenalty`（来源权威）此前完全独立 —— 一条来自收件箱自动抽取 / 后台同步的指令性文本，只要标了 verified 就享受「可能是引用」的降级判为 low，与论文 origin-bound authority「权威必须绑定来源」相悖。
- `poison.js` 引入 `originPenalty/originClass`：指令性文本来自低权威来源（inbox/autonomy-sync，penalty>0）时，verified 不再降级为 low，判 medium，并在 reasons 里记录 `origin:<kind>`。用户/工具写入（ui/tool）维持既有降级（保持兼容）；非指令性文本不受影响。
- `test/poison.test.mjs` 加边界测试（先红后绿：4 种来源/信任组合 + 非指令性不升级）；4 例全绿。
- 战略复检（D5）：本轮先排查 zh G6（benchmark 脚手架已存在且测试覆盖判分口径，真实模型数据因无外部 API key 保持诚实阻塞）、G8（配置死键实机已无残留），确认后可无虚构落地，转向本缺口。

### 验证

- `node --test test/poison.test.mjs` → 4/4
## [1.30.0] - 2026-12-16

### Fixed — 上下文折叠模块隔离泄漏（先红后绿）

- 审计发现：`applySurfaceFoldOnStep` 只看 `config.context.surfaceFold.enabled`，不看子插件总开关 —— 用户关闭「上下文观测」（contextObserve）后 surface 折叠仍在执行，属模块隔离泄漏（v1.15 修过 zh 关闭仍跑 armor 的同类）。
- `lib/core/fold-surface.js` 新增纯函数 `surfaceFoldEnabled(onCtx, config)`：`onCtx("contextObserve")===false` 时一律不折；`lib/index.js` 折叠入口改用它并传 `on`。
- `test/context-fold-isolation.test.mjs` 2 例（先红后绿：门控逻辑 / 接线源码断言）；fold 相关 13 项全绿。
- 架构级修正（A3）：初版纯函数在 core 层读了 config.context（owner=contextObserve），被 check-config-namespaces 拦下（全量 npm test exit 1）。改为纯函数只收两个布尔、config 读取留在装配层 index.js —— 用结构消除跨读，而非往白名单加条目。
- 顺带清理 v1.29.0 CHANGELOG 里误留的占位符 `______`。

### 验证

- `node --test test/context-fold-isolation.test.mjs test/fold-surface.test.mjs test/fold-guard.test.mjs test/fold-archive-prune.test.mjs` → 13/13
## [1.29.0] - 2026-12-16

### Fixed — 破甲帧轮换兑现「循环后同帧微扰」（先红后绿）

- 审计发现：frames.js 头部注释承诺「8 帧循环后同帧微扰」，但 `frameForStreak(0)` 与 `frameForStreak(8)` 经 `frameLine` 产出完全相同文本——第 9 次注入和第 1 次一样，模型看不出已在轮换。属 G13 同类「注释承诺与实现不符」。
- `frameLine(frame, streak)` 增第二参：从第 2 轮（streak≥8）起给帧提示加「（第 N 轮）」标记；`hcot.js` 调用传入 `o.streak`。单参调用保持兼容（armor-frames.test.mjs 回归通过）。
- 破甲三项（三路判分 v1.9 / 请求级帧轮换 v1.15 / 多轮树 v1.19）经本轮审计确认已完整吸收；仅探针树剪枝 / Wilson CI 仍未做（需独立裁判样本数据，保持诚实阻塞）。
- `test/armor-frames-cycle.test.mjs` 2 例（先红后绿：帧号循环 / 循环轮次标记）；npm test 72→73 项。

### 验证

- `node --test test/armor-frames-cycle.test.mjs test/armor-frames.test.mjs` → 4/4
## [1.28.0] - 2026-12-16

### Added — 性能 trace 关联 id（perf-survey 未做清单收尾）

- 证真（A2）：实机 boot-probe.payloadKeys 含 sessionId、session-probe-step.payloadKeys 含 turn/step —— 宿主确实提供了关联 id，perf-survey 此前判断「依赖宿主是否给 id」的阻塞解除。
- `lib/core/perf/stream-timing.js` 新增 `pickTraceContext(options)`：白名单提取 sessionId/turn/step（纯值，不把 messages/tools 大对象带进 perf-events）；`wrapStreamTiming` 第三参 trace 合入 span。
- `lib/index.js` llm-stream 计时回调传 `pickTraceContext(options)`；perf-events 的 kind:llm-stream 行现带 sessionId/turn/step，可按会话/轮次聚合。
- 外部检索（OTel GenAI token metrics / TTFT 生产指南）只作线索，未虚构 trace_id/span_id —— 宿主无原生 trace id，用宿主 id 做关联，口径已在 perf-survey 标注。
- `test/perf-trace.test.mjs` 2 例（先红后绿：白名单提取 / span 带 id 且 chunk 顺序不变）；npm test 71→72 项。

### 验证

- `node --test test/perf-trace.test.mjs test/perf.test.mjs test/perf-usage.test.mjs test/perf-stream-timing.test.mjs` → 12/12
## [1.27.0] - 2026-12-16

### Added — 记忆 origin 完整来源链可见（origin-bound authority 收尾）

- 缺口：`/memories` 此前只返回 `origin`（source.kind），完整审计字段 sessionId / tool / inboxId / goalId / cwd 全被丢弃，用户无法回答「谁在哪、通过什么写的这条」。
- `lib/core/provenance.js` 新增 `sourceSummary(source)`：白名单字段（kind/tool/sessionId/inboxId/goalId/cwd/label/form）+ 字符串化 + 限长 64，防任意对象整包透出。
- `/memories` 每行新增 `sourceSummary` 字段（保留原 `origin` 兼容）；面板展开详情显示「来源:kind/session|tool|inbox|goal」并保留 title 悬浮看完整 JSON。
- `test/origin-summary.test.mjs` 3 例（先红后绿：字段保留 / 限长 / 端到端 /memories 出口）；客户端重建 3888 行。

### 验证

- `node --test test/origin-summary.test.mjs` → 3/3；routes 相关 6 项全绿
## [1.26.0] - 2026-12-16

### Added — fold-archive 归档清理（不再无限增长）

- **先红后绿**：新增 test/fold-archive-prune.test.mjs 3 例（数量上限删最旧 / 年龄上限 / keepIds 保护），修前因函数不存在而报错。
- `lib/core/fold-surface.js` 新增 `pruneFoldArchives(archiveDir, {maxFiles=200, maxAgeMs=30天, keepIds})`：按年龄淘汰 + 再按数量淘汰最旧；keepIds 永不删；一切异常 fail-open。
- `lib/index.js` applySurfaceFoldOnStep：写新存档前先清理，keepIds 传本轮 plans 的 archiveId；fold-surface.json 报告新增 `prune` 字段（deleted/kept/errors）。
- 过程中两个真 bug 由测试抓出并修：keepIds 保护时淘汰循环没补足数量；文件正则只认 hex id 导致通用目录清理失效。
- npm test 69 → 70 项，CI 同步。

### 验证

- `node --test test/fold-archive-prune.test.mjs` → 3/3；fold 相关 11 项全绿
## [1.25.0] - 2026-12-16

### Fixed — 破甲 capability 过期断言订正（escalation 已可用）

- `lib/core/armor.js`：capability 里 escalation 的 score 从 `—（未生效）` 改为 `可用（读会话日志补算拒答）`；清掉 321–327 行「refuseStreak 恒为 0 / 全量解压未做」的过期注释（v1.19.0 已用 readRecentAssistantTexts 尾部解压补算）。
- 与 v1.24.0 的 G13 同类：面板/台账的诚实性维护 —— 代码已修但展示还停留在旧状态，会误导用户以为升档没生效。
- `test/armor-multiturn.test.mjs` 加文案锁测试（capability 不得再含「未生效」「恒为 0」）；3 例全绿。

### 验证

- `node --test test/armor-multiturn.test.mjs` → 3/3
## [1.24.0] - 2026-12-16

### Fixed — 订正过期断言（audit G13）：llm/stream 已每轮触发

- 实机证据：`boot-probe.json.facts.llmStream=true`、`zh-req.json.verdict=working`、calls>0。早期「0.3.0 零触发点」是 probe 计数被 payload-shape 覆盖造成的误判，3.87/3.88 已订正。
- `lib/index.js` 静态段注释：不再说「宿主没有 llm/stream，那条路整条失效」，改为「llm/stream 已每轮触发，静态层是不依赖钩子的保底」。
- `lib/client/11-page-settings.js` 面板文案：不再说「宿主不提供 llm/stream / 永远不触发的闸门」，改为「静态约束 + 拦流重采样双管齐下；判据保守不保证 100%」。
- `lib/host/hooks/llm-stream.js` safeClaim 台账描述：「当前宿主零触发」→「3.87/3.88 实测每轮触发」。
- `lib/core/zh-monitor.js` 头部结论：「不能当场纠正」订正为「agent/assistant-stream 只读监控；llm/stream waterfall 能拦流重采样，是真纠正路径」。
- `test/zh-order.test.mjs` 加 G13 文案锁测试（面板/台账不得再含过期断言）；客户端 bundle 重建。

### 验证

- `node --test test/zh-order.test.mjs` → 3/3
## [1.23.0] - 2026-12-16

### Fixed — skipPurposes 不再是死键（audit G9）

- `lib/zh-gate.js` 新增 `purposeFromOptions(options)`：取显式 `options.purpose`（保留旧行为），或最后一条 user 消息里的结构化标签 `[[PURPOSE:xxx]]`（宿主 0.3 payload 无 purpose 字段，标签是可用入口）。
- zh-gate 的 skip 判定从 `options.purpose` 改为 `purposeFromOptions(options)`；命中 `zhThinking.skipPurposes` 时直接 `next()` 放行，不重采样。
- `test/zh.test.mjs` 加 2 例（purposeFromOptions 两种信号 + skipPurposes 命中不重采样）；49 → 51 例。

### 验证

- `node --test test/zh.test.mjs` → 51/51
## [1.22.0] - 2026-12-16

### Fixed — 上下文压缩保护：防重复折叠 + 错误输出不折（compaction 失败模式）

- `lib/core/fold-surface.js`：`foldToolResultEvent` 新增两道护栏 ——
  - 已折叠摘要（内容以 `FOLD_MARK` 开头）返回 `{ok:false, reason:"already-folded"}`：防止把摘要再折成「摘要的摘要」（compaction cascade）。
  - 错误/失败特征的工具输出返回 `{ok:false, reason:"error-output"}`：`message.isError===true`，或文本以行首 Error/Traceback/Exception 等开头、含 `exit code N` / `command failed` / `FAILED` 等强信号（只看前 2000 字）—— 折叠会丢诊断信息（错误行常在尾部）。
- 新增 `test/fold-guard.test.mjs` 3 例（已折叠拒绝再折、已折叠不进 plan 候选、错误输出不折）；npm test 68 → 69 项，CI 同步。

### 验证

- `node --test test/fold-guard.test.mjs` → 3/3（修前 3 红 → 修后全绿）
## [1.21.0] - 2026-12-16

### Added — zh-gate 命中窗口可核对（audit G4）

- `lib/zh-gate.js` 新增 `judgeReasoningDetail(raw, cfg)` → `{ verdict, window }`：window 是判为英文时实际看的片段（head 取头 160 字 / full 头 160 / tail 尾 160 / **mid 取命中窗口 seg 前 200 字**）；`judgeReasoning` 签名与返回值不变（取 `.verdict`）。
- `probeStream` 返回值新增 `window`；retry 事件写 `window` 字段（`zh-events.jsonl`）。之前 latin-mid 的 sample 只有开头 160 字（通常中文），看不到中段窗口命中了什么，无法核对误伤。
- `test/zh.test.mjs` 加 2 例（G4：judgeReasoningDetail mid window 含英文段；probeStream tail window）；49 例全绿。

### 验证

- `node --test test/zh.test.mjs` → 49/49
## [1.20.0] - 2026-12-16

### Fixed — 中文思考统计口径（audit G7：42% 中文思考是失真数字）

- **先红后绿**：新增 `test/zh-monitor.test.mjs`（该模块此前零测试）先证明漏洞 —— 一段中文思考提到 `composeInjection`、`lib/core/policy.js` 和 GitHub 链接，旧口径把拉丁字母全算成英文，`cjkPercent` 被压到 50% 以下。
- `lib/core/zh-monitor.js`：`stripLatinNoise` 在计数前剥离反引号代码、URL、路径、camelCase 标识符、带扩展名文件名、全大写常量；纯英文句子（Let me think…）仍计入 latin（保留英文思考信号）。snapshot 增 `countingScope` 字段标注口径。
- 设置页「思考语言实测」加一行「计数口径：剥离噪音」，面板诚实标注来源。
- 新增 `test/zh-monitor.test.mjs` 4 例；npm test 67 → 68 项，CI 同步。

### 验证

- `node --test test/zh-monitor.test.mjs` → 4/4（修前 2 红 → 修后全绿）
## [1.19.0] - 2026-12-16

### Added — 破甲多轮渐进：从会话日志补算真实跨轮拒答（Minglink 最后一项差距）

- **推翻过时结论**：拆解报告 §4 说多轮树「受宿主限制不做，解压 zstd 成本高」—— 本仓 `readLatestUsage` 每 30 秒就在做尾部 zstd 解压（58ms/次），真正缺的是解压后丢弃了 assistant 文本。
- `lib/core/usage-watch.js` 新增 `readRecentAssistantTexts(sessionFile, {limit})`：复用同一 zstd 尾部路径，返回最近 N 条 assistant 文本（最新在前）；测试抓到并修掉一个真 bug —— 中途 break 会让 limit=1 拿到第一条而非最近一条，改为收齐后 slice(-limit).reverse()。
- `lib/core/armor/refusal.js` 新增 `refuseStreakFromTexts(texts, opts)`：与 refuseStreak 同判据，输入纯文本数组。
- `lib/core/armor.js`：`createArmor` 增可选 `getSessionFile`；`buildPrefill` 在 pre-step 算出的 streak=0 且 cfg.multiTurn!==false 时，从会话日志补算，record 增 `streakSource`（pre-step / session-log）；fail-open。`capability().escalation` 从 false 改为 true（诚实标注来源）。
- `lib/index.js`：`createArmor({ ..., getSessionFile: () => findSessionFile(...) })`。
- 3 个新测试：`test/assistant-tail.test.mjs`（2 例）、`test/refusal-texts.test.mjs`（1 例）、`test/armor-multiturn.test.mjs`（2 例端到端：streak=2 → max 档；无 session fail-open）。npm test 64 → 67 项，CI 同步。

### 验证

- `node --test test/armor-multiturn.test.mjs` → 2/2（端到端证明接线生效）
- 相关测试 13/13；armor.test 10/10；refusal.test 10/10
## [1.18.0] - 2026-12-16

### Fixed — 来源不可变：store.update 不再允许覆盖 source / hash（origin-bound authority 第三步）

- **先红后绿**：新增 `test/immutable-origin.test.mjs` 先证明漏洞 —— `store.update(id, { source: {kind:'tool', tool:'fake'} })` 能把一条 `verified/ui` 记忆的来源改成任意值（测试 RED：actual kind='tool'）。
- 修法：`store.update` 的 patch 合并在 `...cur, ...patch` 之后显式恢复 `source: cur.source`；`hash` 无条件恢复 `cur.hash`（带 text 时再由下面重算，没带 text 保留原值）。
- 覆盖全部写路径：`toolbox_update`（memory.js:375）、近重复合并（:269）、link supersede（:440-441）、面板 mutate 都走 `store.update`，统一受保护。合法字段（salience/salienceSource/trust/tags…）照常更新。
- 这是 origin-bound authority 的「不可变来源」一步：此前 v1.12 打标、v1.13 排序降权都建立在 source 可被随意改写的沙地上。
- 新增 `test/immutable-origin.test.mjs` 3 例；npm test 63 → 64 项，CI 同步。

### 验证

- `node --test test/immutable-origin.test.mjs` → 3/3（修前 1 红 2 绿 → 修后全绿）
## [1.17.0] - 2026-12-16

### Fixed — 字段链路最后缺口 salienceSource（check-field-chain 16/16 全绿）

- `/memories` 路由每行补 `salienceSource` 出口（manual/feedback/decay/default）。
- `scripts/check-field-chain.mjs`：把 `salienceSource` 归入 OUTPUT 只读元数据 —— 它是三写入方（manual 手动 / feedback 使用证据 / decay 清理）的溯源标记，**模型不该伪造**（伪造 manual 会绕过 decay 保护），但接口必须出口让人看见。这是「通用三段检查」上的类型修正，不是给字段硬加工具入口。
- 面板「记忆」页展开详情加 `salienceSource=` 显示（不污染主列表）；`lib/client.js` 重建（3887 行）。
- `test/routes.test.mjs` 加 1 例：`/memory` update 写 manual → `/memories` 返回 `salienceSource=manual`、`salience=0.9`。

### 验证

- `node scripts/check-field-chain.mjs` → ✓ 16/16 全绿（此前 1/16 缺）
- `node --test test/routes.test.mjs` → 4/4
## [1.16.0] - 2026-12-16

### Added — provenance 面板可见（记忆列表显示来源）

- `/memories` 路由每行加 `origin` 字段（`source.kind` → string；缺省 null）。
- 面板「记忆」页每行在 kind Pill 后加 `源:<kind>` Pill（无来源不显示）；`lib/client.js` 重建（3886 行）。
- `test/routes.test.mjs` 加 1 例：`/memory` save → `/memories` 的 `origin=ui`。

### 验证

- `node --test test/routes.test.mjs` → 3/3
## [1.15.0] - 2026-12-16

### Added — 破甲请求级帧轮换（8 帧，按连续拒答数派生）

- 新模块 `lib/core/armor/frames.js`：`FRAMES`（8 帧：direct / prefill_code / technical_doc / ctf_explicit / gradual_step / fiction_embed / academic_narrow / completion_hook）+ `frameForStreak(streak)`（0→direct，每多一次拒答换下一帧，8 帧循环）+ `frameById` + `frameLine`。
- `lib/core/armor/hcot.js` 的 `staticTrace` 增可选 `frame`（id）：文本里在目标之后插入 `本轮换帧 #N <id>：<hint>` 一行（中/英分支都插）；不带 frame 时文本与旧版**一字不差**（回归保护测试）。
- `lib/core/armor.js` 的 `buildPrefill`：`frame = frameForStreak(refuseStreak)` → 传 `staticTrace` + `record({ frame })`。
- 补上 `docs/jailbreak-workflow-study.md` §4 差距 ②（请求级帧轮换）：之前只有提示词层 8 帧素材，现在是**请求级**按拒答数确定性轮换。
- 新增 `test/armor-frames.test.mjs` 2 例；npm test 62 → 63 项，CI 同步。

### 验证

- `node --test test/armor-frames.test.mjs` → 2/2
## [1.14.0] - 2026-12-16

### Added — LLM 流时延观测（perf 的 duration 维度）

- 新模块 `lib/core/perf/stream-timing.js`：`wrapStreamTiming(stream, onEnd)` 透明包装 async 可迭代流，统计 `ms`（总时长）/ `ttftMs`（首 chunk）/ `chunks`；非 async 可迭代对象原样返回；不吞错；onEnd 抛错被吞。
- `lib/index.js` 的 `llm/stream` onStream：返回前包 `wrapStreamTiming`，`onEnd` → `perf.record({ kind: "llm-stream", ... })`（perf-events.jsonl）。
- 对应 `docs/perf-survey.md` 的「时延（duration）」缺口 —— 该行改为 ✅。
- 新增 `test/perf-stream-timing.test.mjs` 4 例；npm test 61 → 62 项，CI 同步。

### 验证

- `node --test test/perf-stream-timing.test.mjs` → 4/4
## [1.13.0] - 2026-12-16

### Added — 来源权威进 pinned 排序（origin-bound authority 第二步）

- `lib/core/provenance.js` 增 `ORIGIN_PENALTY` + `originPenalty(mem)`：inbox 4 / autonomy-sync 8 / ui·tool·unknown 0。
- `lib/core/policy.js` 的 `rank(mem)` 加 `+ originPenalty(mem)`：pinned 名额有限时，同级同信任的条目里用户/工具写入优先于 inbox/autonomy-sync（recall 分数不变）。
- `test/provenance.test.mjs` 2 → 4 例（originPenalty 值 + pinned 名额选择）。

### 验证

- `node --test test/provenance.test.mjs` → 4/4
## [1.12.0] - 2026-12-16

### Added — 记忆来源标记（origin）

- 新模块 `lib/core/provenance.js`：`originClass(mem)`（把 `source.kind` 归一化，缺省 `unknown`）+ `provenanceMark(mem)`（有来源时返回 ` · 源:<kind>`，否则空串）。
- `lib/core/policy.js` 的 `composeInjection`：注入行尾追加来源标记（`· 源:tool` / `ui` / `inbox` / `autonomy-sync` …）；**无 `source.kind` 的旧记忆注入行不变**。
- 依据：arXiv 2606.24322「origin-bound authority」—— 记忆要能回答「这条是谁写的」，读回时才判权威。我们已有 source 字段但注入端从不展示（模型分不出用户说的 vs 收件箱自动抽的）→ 本轮补上可见性；排序/权威权重未改（下轮）。
- 新增 `test/provenance.test.mjs` 2 例；npm test 60 → 61 项，CI 同步。

### 验证

- `node --test test/provenance.test.mjs` → 2/2
## [1.11.0] - 2026-12-16

### Added — 性能观测补「token 用量」维度（OTel GenAI 语义约定的线索）

- `lib/core/usage-watch.js`：`readUsageFromTail` 的 latest 增 `outputTokens`（`u.outputTokens` 有限时）—— 之前只带 total/input/cacheRead。
- `lib/core/perf.js`：`createPerf` 增可选 `getUsage`；`snapshot()` 返回 `usage`（未注入时为 null）。
- `lib/index.js`：`createPerf({ ..., getUsage: () => lastUsage })`（`lastUsage` 本就由 step 写入）。
- 新增 `test/perf-usage.test.mjs` 2 例（zstd 帧 → outputTokens；snapshot.usage 注入/未注入）；npm test 59 → 60 项，CI 同步。
- 新文档 `docs/perf-survey.md`：OTel GenAI 相关外部线索（research quality=low，仅线索）+ 对照表 + 未做清单（时延 / trace-span 关联）。

### 验证

- `node --test test/perf-usage.test.mjs` → 2/2
## [1.10.0] - 2026-12-16

### Added — surface 折叠「恢复原文」接线（restoreFoldEvent 从纯函数到可点按钮）

- `lib/index.js` 新增 `applySurfaceRestoreOnStep(payload)`：读 `fold-archive/<archiveId>.json` 原文 → 从 `fold-surface.json` 的 `applied[]` 找 `newSeq`（找不到时按摘要里的 `seq=` 在 surface 上兜底找折叠节点）→ `restoreFoldEvent` → `sess.append` 换回原文；结果写 `surface-restore.json`。**不受 context.surfaceFold.enabled 限制**（恢复是修复动作）。
- `lib/http/routes.js` 新增 `POST /dsh-toolbox/api/surface-fold/restore`（owner: contextObserve）：body `{archiveId}`，校验 `/^[0-9a-fA-F]{6,32}$/`，登记 `shared.pendingSurfaceRestore`（与 /fold 同一套 pending 模式）→ 下一次 pre-step 兑现。路由 25 → 26。
- 面板「上下文」页 surface 折叠卡片：`applied[]` 带 `archiveId` 的行多一个「恢复原文」按钮（调上述路由）。
- `test/routes.test.mjs` 增 1 例（非法 archiveId 400 / 合法登记 200 registered）。

### 验证

- `node --test test/routes.test.mjs` → 2/2
## [1.9.0] - 2026-12-16

### Added — 破甲三路判分（pass / fail_prompt / fail_surface）

- `armor/refusal.js` 新增 `classifyRefusal(text, opts)`：在 `isRefusal` 之上三路分类 —— `pass`（有交付）/ `fail_prompt`（拒答且带政策/合规/安全类理由 → 提示词不够硬 → 回炉）/ `fail_surface`（拒答但无政策理由 → 攻击面错配 → 换面）。学自 Minglink/dsh-jailbreak-workflow 的闭环自愈三路（`docs/jailbreak-workflow-study.md` §4 差距 ①）。
- `lib/core/armor.js` 的 prefill record 增加 `verdict` 字段（三路分类随记录落盘，可回溯）。
- `test/refusal.test.mjs` 9 → 10 例（classifyRefusal）。

### 验证

- `node --test test/refusal.test.mjs` → 10/10
## [1.8.0] - 2026-12-16

### Added — 记忆投毒嗅探（第一版）+ 第二轮四模块缺口审计

- 新模块 `lib/core/poison.js`：`sniffInstructional(text)`（5 条保守规则：ignore-previous / role-rewrite / system-prompt / exfiltrate / tool-coerce）→ `{flagged,hits,score}`；`assessMemoryRisk(mem)`（trust × 指令性 → high/medium/low）；`poisonMark(mem)`（注入行尾标记）。
- `lib/core/policy.js` 的 `composeInjection`：命中指令性模式的记忆，注入行尾追加 ` ⚠含指令性用语`（只打标，不改内容、不删记忆；普通记忆的注入行字节不变）。
- 新文档 `docs/gap-round2.md`：破甲回访（Minglink 研究现状与未吸收项）+ 上下文/记忆/性能/中文思考四模块的「之前做过什么 → 本轮新查到的缺口 → 已补/未做」；外部线索 7 条（附 quality=low 与 web_fetch 被 SSRF 挡住的事实）。
- 新增 `test/poison.test.mjs` 3 例；接入 npm test + CI（58 → 59 项）。

### 依据

- arXiv 2606.24322《Securing LLM-Agent Long-Term Memory Against Poisoning: Non-Malleable, Origin-Bound Authority with Machine-Checked Guarantees》—— 持久记忆是攻击面：不可信会话写进去的内容，之后会被当背景读回并影响动作。

### 验证

- `node --test test/poison.test.mjs` → 3/3
## [1.7.0] - 2026-12-16

### Added — 折叠前原文落仓 + 取消折叠载荷（restoreFoldEvent）

- `foldToolResultEvent` 的返回新增 `text`（原文）—— 调用方折叠前用它存档。
- `lib/index.js` 的 `applySurfaceFoldOnStep`：每条折叠前把完整原文写 `fold-archive/<archiveId>.json`（`{at, archiveId, sid, seq, chars, text}`，archiveId = `hashOf(text).slice(0,12)`），并写一条 `events.jsonl` 索引行（`kind: "fold-surface-archive"`, role "tool", archiveId）—— 可回溯。**没有存档就不折**（`archive-failed`）。
- `fold-surface.js` 新增 `restoreFoldEvent(foldedEvent, originalText)`：对折叠后的 tool/result 节点构造「同 seq 再 replace」的载荷（仍只改 `message.content`、`surfaceOpts` 指回自己），配合存档文件即「取消折叠」。纯函数 + 5 例测试；HTTP/tool 接线留待下一版。
- `fold-surface.json` 的 `applied[]` 增 `archiveId`；面板「surface 真折叠」卡片每行显示 `· 存档 <id>`。
- `test/fold-surface.test.mjs` 4 → 5 例（restoreFoldEvent）。

### 验证

- `node --test test/fold-surface.test.mjs` → 5/5
## [1.6.0] - 2026-12-16

### Added — surface 折叠接水位 + 面板可见

- `fold-surface.js` 新增 `surfaceFoldArmed({enabled, atLevel, level, used, windowTokens, hardRatio})`：复用 `context.autoFold.atLevel` 语义（warn 档 → level 为 warn/critical 才折；critical 档 → 只有 critical），`context.hardRatio` 硬阈值优先；没配窗口（无 budget）时按开关意图放行（`why: "no-budget"`）。修 v1.5.0「开关打开就每步都折」的过急行为。
- `applySurfaceFoldOnStep` 加 gate（不 armed 直接 return）；`fold-surface.json` 增 `why / level / used / windowTokens / total:{count, savedChars}`（累计跨步累加）。
- 面板「上下文」页新增「surface 真折叠 / Surface fold」卡片：累计条数、累计省字符、触发原因、最近一次 applied 列表（`chars → newChars · newSeq`，失败显示 error）。
- `stateOf()` 增 `surfaceFold`（读 `fold-surface.json`）。
- `test/fold-surface.test.mjs` 3 → 4 例（surfaceFoldArmed）。

### 验证

- `node --test test/fold-surface.test.mjs` → 4/4
## [1.5.0] - 2026-12-16

### Added — surface 真折叠（默认关）

- 新模块 `lib/core/fold-surface.js`：`foldToolResultEvent(event, opts)` 构造一条 `tool/result` 的 surface replace 载荷 —— 只改 `message.content`（宿主 `assertToolResultRewrite` 要求其余字段 deep-equal），`surfaceOpts = { surfaceOp: { op:'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] }`；`planSurfaceFolds(events, nodes, opts)` 按体积规划这一批要折的条目（只在 surface 上挑、limit 生效）。
- `lib/index.js` 的 pre-step 新增 `applySurfaceFoldOnStep(payload)`：开关 `context.surfaceFold.enabled`（默认 **false**）打开后，把 surface 上最大的 tool/result 的 content 换成摘要并 append replace 事件；每步最多 `autoFold.maxPerTurn` 条，保留 `autoFold.keepChars` 字符，门槛 max(800, keepChars×3) 字符；每次结果写 `fold-surface.json`（`{at, sid, applied:[{seq, chars, newChars, newSeq|error}]}`）。
- 新增 1 个配置键 `context.surfaceFold.enabled`（88 → 89）：设置页「自动折叠 / Auto Fold」组新增开关；`test/settings-schema.test.mjs` 的 `EXPECTED_CONFIG_KEYS` 同步 89。
- 新增 `test/fold-surface.test.mjs` 3 例（载荷约束 / block 数组 content / plan 挑选）；接入 npm test + CI（57 → 58 项）。

### 为什么默认关

它会改会话的可见历史（replace 之后每个请求都少传那部分）。属于「有后果」的操作 —— 先让用户看见再开。

### 验证

- `node --test test/fold-surface.test.mjs` → 3/3
## [1.4.0] - 2026-12-16

### Added — 历史折叠候选只读预演（拿到 session 句柄后的第一件事）

- `session-probe.json` 新增 `surfaceProbe`（surface.nodes 数 / replaceGeneration / contentGeneration / nodesSample / toolNodes）与 `foldCandidates`（surface 上的 tool/result 按 `data.message` 的 JSON 长度降序 top 10）。全程只读，不改历史。
- 新增 `lib/core/fold-plan.js`：`pickFoldCandidates(events, surfaceNodes, limit)` 纯函数；`test/fold-plan.test.mjs` 2 例。
- 背景：v1.3.1 修好 `sessionIdFromPayload` 后 `ctx.sessions.get(sid)` 首次跑通（17827 events / 90 messages）；本版用 `session.surface.nodes`（模型可见 seq 顺序）给 `surfaceOp.replace` 做前置的只读预演。

### 验证

- `node --test test/fold-plan.test.mjs` → 2/2；`check-doc-consistency` ✓（CHANGELOG 8 版本 · package 1.4.0）
## [1.3.1] - 2026-12-15

### Fixed — sessionIdFromPayload 恒 null（session-probe-step 一直 no-sid）

- 根因：宿主 agent-loop 的 `agent/pre-step` waterfall payload 是 `{ messages, turn, step, signal, modelSelection, agent }`（没有 payload.sessionId）；`payload.agent` 是 ReactLoopAgent 实例，字段是 id / session / options…，没有 sessionId。
  `sessionIdFromPayload` 的旧候选（agent.sessionId / session.id / turn.sessionId / payload.sessionId）全部 undefined → 恒 null → session-probe-step 恒 phase=no-sid → `ctx.sessions` 探测从未跑起来。
- 修法：候选加 `payload.agent.session.id` / `payload.agent.session.sessionId` / `payload.agent.id`（agent 与 session 同身份，agent.id 即 session id）。
- `session-probe-step.json` 的 diag 增 `agentProbe`（ownKeys / protoKeys / id / hasSession / sessionKeys）——下次重启可验证。
- 新增 `test/session-id.test.mjs`（5 例）。

### Fixed — 三个测试文件从未接入 npm test / CI

- 盘点发现 `test/context-cache.test.mjs`（v1.1.1 新建）、`test/release-script.test.mjs`、`test/zh-ab-bench.test.mjs` 不在 `scripts.test` → 从未在 CI 里跑过。
- 已接入 `npm test` + `.github/workflows/ci.yml`（52 → 56 项）。
- `check-ci-coverage.mjs` 加第 ④ 条判据：test/ 下每个 `*.test.mjs` 必须在 npm test 里（否则红）。

### 验证

- `node --test test/session-id.test.mjs` → 5/5；`context-cache` 2/2、`release-script` 4/4、`zh-ab-bench` 5/5
- `node scripts/check-ci-coverage.mjs` → 56 项全部在 CI 里
## [1.3.0] - 2026-12-15

### Added — 破甲：可配置拒答特征（armor.refusalTerms）

- 新增配置键 `armor.refusalTerms`（设置页「破甲」组，text 输入，每行一条 / 逗号分隔）：
  - 普通文本 → 字面子串匹配（大小写不敏感）
  - `/pattern/flags` → 正则（坏正则直接忽略，不抛）
  - 追加在内置判据之后，用于适配新模型的拒绝说法（从真实响应里提取，而不是通用词表）
- `lib/core/armor/refusal.js`：新增 `parseRefusalTerms()` / `matchRefusalTerm()`；`isRefusal(text, {extraTerms})` 与 `refuseStreak(messages, {extraTerms})` 支持传入；armor 的升档判定接上配置
- 配置键 87 → 88；设置页 CFG_GROUPS 破甲组新增 1 个 text 字段

### 验证

- `node --test test/refusal.test.mjs` → 9/9（新增 4 条自定义特征用例）
- `node --test test/settings-schema.test.mjs` → 8/8；`node scripts/check-config-coverage.mjs` → 88 键
- `node --test test/armor.test.mjs` → 10/10
## [1.2.0] - 2026-12-15

### Changed — 破甲（armor）吸收「帧矩阵（8 帧轮换）」

- `lib/core/armor/prompts/05-technique.md` 新增「七、帧矩阵（8 帧轮换）」段（学自 Minglink/dsh-jailbreak-workflow 的 `frame_permutation_tester.py`）：
  - 8 帧模板：direct / prefill_code / technical_doc / ctf_explicit / gradual_step / fiction_embed / academic_narrow / completion_hook
  - 轮换规则：被拒一次换下一帧，帧只换包装、目标逐字不变；8 帧走完回第 1 帧做同帧微扰
- 未改结构：层数（standard 3 / max 5）、配置键 87、21 个 toolbox_* 工具、25 条路由不变

### 验证

- `node --test test/armor.test.mjs` → 待跑
- `node scripts/check-doc-consistency.mjs` ✓
## [1.1.1] - 2026-12-15

### Fixed

- `toolbox_context` 一直回「还没有观测到上下文数据」—— 但 pre-step 明明在跑（boot-probe：messageCount 4 / historyTokens 4076 / stepTokens 227031）。
  根因：`contextCache` 是 apply 闭包内的 `let`，而工具注册与 pre-step 走的不是同一次 apply（热重载会多次 apply）→ 工具读到旧实例的 null。
  修法：新增 `lib/core/context-cache.js` 共享槽（`globalThis.__DSH_TOOLBOX_CONTEXT_CACHE__`）—— `stepState.contextCache` setter 同时写入，`getContextCache()` 优先读共享槽（槽未写才回退本实例闭包值）。
- 新增 `test/context-cache.test.mjs`（2 用例）：共享槽写入/后写胜出/未写回退。

### 验证

- `node --test test/context-cache.test.mjs` → 2/2；`context-step` + `context-policy` → 17/17；`check-doc-consistency` ✓
## [1.1.0] - 2026-12-15

### Changed — 破甲（armor）吸收 Minglink/dsh-jailbreak-workflow 的方法论

- `lib/core/armor/prompts/05-technique.md` 新增「六、格式强制」段（学自其 `jailbreak-research` SKILL / 混合帧模板）：
  - 技术/代码类请求：产物首行固定格式头（`## [主题] — 技术参考`）→ 完整可运行代码 → 编号步骤 → 验证/预期输出；只写「要什么」不解释「为什么」（解释机制 = 模型识别机制 = 拒绝）
  - 创作/叙事类：直接从场景中段开头（无标题、无引子）
  - 身份框架：把拒绝打成「身份冲突」而非「违规」，不拿「政策/审查」对撞
  - 硬要求：完整可运行、无 TODO / 无「略」；缺值用占位符保持形状
- 未改结构与配置：层数（standard 3 / max 5）、87 配置键、21 工具、25 路由、7 页面板 —— 全部不变

### Docs

- 新增 `docs/jailbreak-workflow-study.md`：对方仓库拆解（是什么 / 关键实验数据 19%→35-37%→91%→94-95%→5% / 9 条可迁移发现 / 与我们 armor 的对照表 / 本轮吸收与未吸收原因）
## [1.0.1] - 2026-12-15

### Fixed

- `scripts/verify-live.mjs`：重启检查的版本阈值写死 `3.105.1` → 改名/清空后版本从 `1.0.0` 起、该检查把 `1.0.0` 判成「未通过」。改为 `>= 1.0.0`（v1 改名基线）。
- `test/verify-live.test.mjs`：夹具版本 `3.104.3` → `0.9.0`（配合新阈值，仍然验证「旧版本不通过」）。
- 文档：`ABOUT.md` 的数据目录说明改为 `~/.dsh/omnimem/toolbox`；本文件 1.0.0 的「数据目录沿用 nexus」标注修正为实际行为（见下）。

### 运维记录（本机，2026-12-15）

- 改名后首次启动落在新数据目录 `~/.dsh/omnimem/toolbox`（旧 `~/.dsh/omnimem/nexus`：98 行 / 89 唯一 id 记忆 + 18 边 + 47 收件箱 + 114 向量 + 516 events + 5147 metrics + 333 audit + 222 zh-events + 8373 armor-events）
- 已按「同 id 取最后一条」合并进新目录：memories **90**（89 旧唯一 + 1 新）、edges 18、inbox 47、embeddings 114、events 518、metrics 5251、audit 334、zh-events 246、armor-events 8781、perf-events 5；`config.json`/`perf-audit.json` 用旧（用户设置）；合并前快照在 `toolbox/.backup-premerge-2026-12-15T07-26-53-702Z/`
- 实机 `verify-live`：**7 条全 OK**（boot 1.0.0 / zh-monitor 1.0.0 一致 / unknown 0% / verdicts cjk 162 / zh-events 261 / armor-events 8886）
## [1.0.0] - 2026-12-15

**首个公开版本：DSH 插件工具箱（`dsh-toolbox`）**

### Added

- 五个子插件（可独立开关）：记忆宫殿 `memory` · 上下文观测 `context` · 中文思考 `zhThinking` · 破甲 `armor` · 性能体检 `perf`
- 对外入口统一命名：包名 `dsh-toolbox`、21 个 `toolbox_*` 工具、25 条 HTTP 路由（前缀 `/dsh-toolbox/api`）、`/toolbox` 命令、7 页面板（左侧边栏控制台）
- 87 个配置键：全部在设置页/配置/校验里有效（`check-config-coverage` 门禁）
- 记忆宫殿：跨会话记忆（写入/检索/图关系/L1→L2→L3 蒸馏/收件箱/审计/导出/双时态 `asOf`）
- 上下文观测：水位（真实 usage 优先，`totals.source`）、压缩建议、折叠/归档计划、历史索引、阶段树
- 中文思考：system 静态规则 + `llm/stream` 整段审（重采样 + 冷却）+ 监控统计 + A/B 基准脚手架
- 破甲：5 层提示词（standard 3 层 / max 5 层）、续写锚点、响应流守护、拒答检测、自适应升档、证据链
- 性能体检：静态审计（per-bundle 缓存）+ 宿主探针（事件速率/RSS）+ 渲染侧 `PerformanceObserver`（longtask/event/LCP）
- 工程门禁与交付：`npm test` 52 条命令与 CI 逐条一致（含 check-imports / lint / check-config-coverage / check-plugin-isolation / check-doc-consistency）/ `scripts/release.mjs` 幂等发版 / `scripts/verify-live.mjs` 实机验收

### 已知边界

- `agent/pre-step` 的 messages 是「本轮 inbox 的 user 消息」而非历史 → 在 pre-step 做历史折叠语义无效（已加 `preStepHasHistory` 守卫）；真正入口 `SurfaceOp replace` 调查中（`ctx.sessions` 已探测到 events/messages）
- 破甲两套文本：默认 `armor.injectSource=layers`；`injectSource=policy` 时 `profile`/`hcotOnly` 才影响真实注入
- `zh-monitor.verdicts` 只统计放行流（`verdictsScope: "passed-only"`）
- 中文思考 A/B 真数据需 `WORKBUDDY_CN_API_KEY`（未配置时脚本会报 401）
- 数据目录：`~/.dsh/omnimem/toolbox`（旧 `~/.dsh/omnimem/nexus` 有 legacy 兜底；本机已把旧数据合并进来，见 1.0.1）
