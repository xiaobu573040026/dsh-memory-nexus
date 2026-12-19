# 交付记录

> 每版一行。回退方式：`npm i dsh-toolbox@<旧版本>` / 用对应 release 的 tgz 附件安装 / `git checkout v<旧版本>`。

| 版本 | 日期 | 判定 | 变更要点 | commit | release | 回退到 |
|---|---|---|---|---|---|---|
| 1.0.0 | 2026-12-15 | 首版 | DSH 插件工具箱（dsh-toolbox）首个公开版本：5 子插件 + 21 toolbox_* 工具 + 25 路由 + 87 配置键 | 3a18649 | v1.0.0 | — |
| 1.0.1 | 2026-12-15 | PATCH | verify-live 版本阈值 1.0.0；数据目录文档修正；本机旧 nexus 数据合并进 toolbox | 141006d | v1.0.1 | 1.0.0 |
| 1.1.0 | 2026-12-15 | MINOR | 破甲 05-technique 增补「格式强制」段（学自 Minglink/dsh-jailbreak-workflow）；新增 docs/jailbreak-workflow-study.md 拆解报告 | 68da5b8 | v1.1.0 | 1.0.1 |
| 1.1.1 | 2026-12-15 | PATCH | 修 toolbox_context 读不到 contextCache（跨 apply 实例共享槽 globalThis.__DSH_TOOLBOX_CONTEXT_CACHE__）；新增 test/context-cache.test.mjs | 226364e | v1.1.1 | 1.1.0 |
| 1.2.0 | 2026-12-15 | MINOR | 破甲 05-technique 增补「七、帧矩阵（8 帧轮换）」8 帧模板（学自 jbwf） | eed5a16 | v1.2.0 | 1.1.1 |
| 1.3.0 | 2026-12-15 | MINOR | 破甲新增配置键 armor.refusalTerms：可配置拒答特征（字面/正则）→ isRefusal + refuseStreak + 升档判定；设置页 text 字段；配置键 87→88 | a2298b5 | v1.3.0 | 1.2.0 |
| 1.3.1 | 2026-12-15 | PATCH | sessionIdFromPayload 补 payload.agent.id 候选（修 session-probe 恒 no-sid）；3 个漏接测试接入 npm test/CI；check-ci-coverage 加「test/*.test.mjs 必须接入」判据（52→56 项） | 46b18a6 | v1.3.1 | 1.3.0 |
| 1.139.0 | 2026-12-19 | MINOR | 终版（round 60/60）：docs 实机数据同步到 1328 条（42.8%、perRequest 61.3%、cached 1971 条） | 9436867 | v1.139.0 | 1.138.0 |
| 1.138.0 | 2026-12-19 | MINOR | toolbox_token_report 请求层文本加「每请求实际压缩 X%（N 条）」；实机 1316 条 42.8% | 8d5d210 | v1.138.0 | 1.137.0 |
| 1.137.0 | 2026-12-19 | MINOR | summarizeTokenSaverEvents 返回 perRequest + buildTokenReport 透传；94 测试；实机 1300 条 42.8% | 56e7ed3 | v1.137.0 | 1.136.0 |
| 1.136.0 | 2026-12-19 | MINOR | 验收报告更新（perRequest 61.4%；实机 1294 条、42.8%、cached 901 条） | 0318d6d | v1.136.0 | 1.135.0 |
| 1.135.0 | 2026-12-19 | MINOR | stats 加 perRequest 每请求实际压缩率（779 条 → 61.4%；去重累计 42.8%） | ae29213 | v1.135.0 | 1.134.0 |
| 1.134.0 | 2026-12-19 | MINOR | 收尾：docs/token-saver.md 实机段更新到 1.131.0 最终（1279 条、42.8%、cached 528 条） | 74cacb3 | v1.134.0 | 1.133.0 |
| 1.133.0 | 2026-12-19 | MINOR | 新增 docs/token-saver-acceptance.md 验收报告（12 项对照、6 机制、实机 42.8%） | 2bd1041 | v1.133.0 | 1.132.0 |
| 1.132.0 | 2026-12-19 | MINOR | cached 是条数；新增 cachedSavedChars（命中省量）到返回/事件/stats；实机 1262 条 42.6% | 562ebc6 | v1.132.0 | 1.131.0 |
| 1.131.0 | 2026-12-19 | MINOR | 账差定位 = cached 省量；事件加 cached 字段；stats cachedTotal；93 测试 | 8600183 | v1.131.0 | 1.130.0 |
| 1.130.0 | 2026-12-19 | MINOR | 2026 文献扫描 10 篇（无必须落地借鉴点）；实机 1190 条 41.6% | 496354c | v1.130.0 | 1.129.0 |
| 1.129.0 | 2026-12-19 | MINOR | verifyEntities last 5 system missing 0；system 行级重复 4,306 不做；实机 1177 条 41.7% | ec9c9d4 | v1.129.0 | 1.128.0 |
| 1.128.0 | 2026-12-19 | MINOR | system 跨消息重复大块去重（≥200 字符；实机重复块 1,112 字符 → 0）；92 测试 | 4b69a11 | v1.128.0 | 1.127.0 |
| 1.127.0 | 2026-12-19 | MINOR | 新增 scripts/replay-user-dedup.mjs（按会话分组；9 会话 246 条 user → 35.0%）；90 测试 | 376b781 | v1.127.0 | 1.126.0 |
| 1.126.0 | 2026-12-19 | MINOR | replay 文案修正（占位 system/user 不变）；实机 1133 条 41.8% | 03c0e8e | v1.126.0 | 1.125.0 |
| 1.125.0 | 2026-12-19 | MINOR | 注入解剖（40 条 user 的注入段 39.4%）；实机 1098 条 41.0%；docs 更新 | 87e55d7 | v1.125.0 | 1.124.0 |
| 1.124.0 | 2026-12-19 | MINOR | docs/token-saver.md 实机段更新到 1.121.0 最新（1087 条、40.8%、最新一条 46.8%） | 41e64ba | v1.124.0 | 1.123.0 |
| 1.123.0 | 2026-12-19 | MINOR | DUP_MIN 40→20（短行重复也去重）；实机 40.0%；89 测试 | 340c12e | v1.123.0 | 1.122.0 |
| 1.122.0 | 2026-12-19 | MINOR | docs/token-saver.md 实机数据更新到 1.121.0（1036 条、39.5%、最新 70.2%、user −65.6%） | 9c91cbc | v1.122.0 | 1.121.0 |
| 1.121.0 | 2026-12-19 | MINOR | 实机 1.120.0 验证：DUP_MIN 40 生效（最近 20 条 user −55.0%，前值 −41.4%）；累计 savedPct 35.3% | 64752ff | v1.121.0 | 1.120.0 |
| 1.120.0 | 2026-12-19 | MINOR | 新增 scripts/bench-request-compress.mjs 性能基准（合成 1.35M→33.5ms；真实 53 条 525k→6-14ms）；88 测试 | ab54cb6 | v1.120.0 | 1.119.0 |
| 1.119.0 | 2026-12-19 | MINOR | token-saver-stats 加 accountingDiff 账差检测；账差观察（未定位）；实机 33.4% | f2769f4 | v1.119.0 | 1.118.0 |
| 1.118.0 | 2026-12-19 | MINOR | DUP_MIN 60→40（user 重复行去重阈值；300 条样本 57.0%→68.8%）；docs 同步；87 测试 | 9434874 | v1.118.0 | 1.117.0 |
| 1.117.0 | 2026-12-19 | MINOR | 2026 开源项目扫描（llm-token-saver-rs / ContextIQ / ai-pipeline-assignment）；无必须落地借鉴点 | 372d8db | v1.117.0 | 1.116.0 |
| 1.116.0 | 2026-12-19 | MINOR | deep-depth 建议 detail 加 deepDepth 扫描数据；实机 750 条 savedPct 30.1% | f2a41df | v1.116.0 | 1.115.0 |
| 1.115.0 | 2026-12-19 | MINOR | 新增 docs/token-saver.md 能力总览（5 机制 / 实机数据 / 配置 / 建议 / 验证命令 / 已知问题） | a3afa57 | v1.115.0 | 1.114.0 |
| 1.114.0 | 2026-12-19 | MINOR | 实机 1.113.0 验证：user 去重生效（−41.4%）；最新一条省 60.0%；deepDepth 参数扫描（24→67.5%）；纯文档 | ffcf766 | v1.114.0 | 1.113.0 |
| 1.113.0 | 2026-12-19 | MINOR | 离线验证 1.110 user 去重（100 条 user 省 44.6%）；ESM 同 URL 缓存坑（需 ?v=N 重载） | 92cb2ea | v1.113.0 | 1.112.0 |
| 1.112.0 | 2026-12-19 | MINOR | 新增 scripts/token-saver-stats.mjs 只读统计脚本（实机 594 条：savedPct 24.9%，stale 453 条） | 5a2d000 | v1.112.0 | 1.111.0 |
| 1.111.0 | 2026-12-19 | MINOR | suggestionsFor tokenSaver 新增 compress-off 建议（enabled=true 且 compressRequest 默认 false）；86 测试 | 236bba6 | v1.111.0 | 1.110.0 |
| 1.110.0 | 2026-12-19 | MINOR | user 跨消息重复长行去重（≥60 字符、只留最后一份、shapeContent/archives/幂等）；85 测试 | 603cda7 | v1.110.0 | 1.109.0 |
| 1.109.0 | 2026-12-19 | MINOR | role-top 阈值 50%→40%（after 实测 user 44%/system 38%）；84 测试 | 9d41518 | v1.109.0 | 1.108.0 |
| 1.108.0 | 2026-12-19 | MINOR | 实机 1.107.0 验证：afterRoleChars 首次有数据（9 条）；压缩后最大头变 user；纯文档 | ec285f8 | v1.108.0 | 1.107.0 |
| 1.107.0 | 2026-12-19 | MINOR | buildTokenReport.suggestions 按 estSaving 降序；83 测试 | f82eea8 | v1.107.0 | 1.106.0 |
| 1.106.0 | 2026-12-19 | MINOR | suggestionsFor tokenSaver 新增 deep-depth 建议（tool ≥10% 且 deepDepth 未开）；82 测试 | 5175583 | v1.106.0 | 1.105.0 |
| 1.105.0 | 2026-12-19 | MINOR | 文献跟进（2026 新论文 8 篇）+ 实机收官数据（最新一条省 55.3%）；纯文档 | 67af0d6 | v1.105.0 | 1.104.0 |
| 1.104.0 | 2026-12-19 | MINOR | role-top 建议优先按 afterRoleChars 算（压缩后构成），无则回退 roleChars；81 测试 | f61865a | v1.104.0 | 1.103.0 |
| 1.103.0 | 2026-12-19 | MINOR | afterRoleChars 接展示面：token_report 文本请求层细分 + 设置页「压缩后构成」行（重建 client bundle） | f4c9609 | v1.103.0 | 1.102.0 |
| 1.102.0 | 2026-12-19 | MINOR | 实机验证 1.101.1（savedPct 46.7%，content.some 0）；afterRoleChars 压缩后角色构成（compress/summarize/report/事件/面板） | c3fe1be | v1.102.0 | 1.101.1 |
| 1.101.1 | 2026-12-19 | PATCH | 修 content.some：system 改写保持 content 数组形状（shapeContent）；v1.97/v1.99 用例补形状断言；79 测试 | 9eda058 | v1.101.1 | 1.101.0 |
| 1.101.0 | 2026-12-19 | MINOR | user/assistant 大头建议：对话正文不压 + 长会话 toolbox_handoff；实机 roleChars user 285k/assistant 90k | e8e87f0 | v1.101.0 | 1.100.0 |
| 1.100.0 | 2026-12-19 | MINOR | 离线验证 1.97+1.99（3 条 system 省 64.2%）；system 巨头建议文案更新；78 测试 | 6cb0396 | v1.100.0 | 1.99.0 |
| 1.99.0 | 2026-12-19 | MINOR | run_code 文档块（163,505 字符）跨 system 消息去重，只保留最新一份（截到块头+标记/archives/幂等）| 64865fa | v1.99.0 | 1.98.0 |
| 1.98.0 | 2026-12-19 | MINOR | 过期 instructions 去重记账：compress 返回/summarize/报告/事件/面板加 staleCount、staleChars | 716dc98 | v1.98.0 | 1.97.0 |
| 1.97.0 | 2026-12-19 | MINOR | system 过期 instructions 只保留最新一条（tools:sdk/MCP，一份 16 万字符）→ 替换为标记 + archives 回读 + 幂等；check-syntax 8 并发 174s→36s | 8be5c1d | v1.97.0 | 1.96.0 |
| 1.96.0 | 2026-12-19 | MINOR | 二级深压 tokenSaver.deepDepth（老 tool 消息只留头尾，可回读、幂等）；回放 68.0%→78.3%；实机 config=24 | d420fcd | v1.96.0 | 1.95.0 |
| 1.95.0 | 2026-12-19 | MINOR | Top-5 扩到全角色 + role 字段 + ≥200 字符过滤；面板「最大消息（Top 5）」 | 93aaefa | v1.95.0 | 1.94.0 |
| 1.94.0 | 2026-12-19 | MINOR | 省 Token 建议升级：roleChars 大头建议 + savedPct<2 饱和提醒（buildTokenReport facts 注入 requestCompress）| bcca8e2 | v1.94.0 | 1.93.0 |
| 1.93.0 | 2026-12-19 | MINOR | 请求层压缩报告加字符构成 roleChars（事件/汇总/报告/面板/设置页）；实机 124 次累计省 142,303 token（savedPct 0.42%，首次 17.3%）| 88794be | v1.93.0 | 1.92.0 |
| 1.92.0 | 2026-12-19 | MINOR | DSH 0.3.0-rc.4 兼容 + 性能修复：客户端轮询单例 + 引用比较 + 隐藏停轮询；readJsonl 尾部读；/state 合并读；perf 内置 node_modules（unresolved 5→0） | 5c050ef | v1.92.0 | 1.91.0 |
| 1.91.0 | 2026-12-19 | MINOR | 请求层压缩报告可看占比（savedPct）+ 最大 5 条 tool 消息（top before/after/head）；事件带 totalChars/top；面板与设置页显示 + 71 测试 | 93d9ae5 | v1.91.0 | 1.90.0 |
| 1.90.0 | 2026-12-19 | MINOR | verify-live 请求层压缩开关↔证据检查 + 缓存淘汰半批（不再 clear 全清）+ 68/8 测试；实机 config 打开 compressRequest（重启生效） | 66181c5 | v1.90.0 | 1.89.0 |
| 1.89.0 | 2026-12-19 | MINOR | 请求层压缩缓存 + 去重记账（同一批历史 tool 不重复计省；2794 条命中 ~180ms）+ 67 测试 | af731e3 | v1.89.0 | 1.88.0 |
| 1.88.0 | 2026-12-19 | MINOR | 请求层压缩离线回放（replay-request-compress 脚本 + 3 测试，真实会话省 62.1%/幂等/实体 0 丢失；接入 npm test 106 条 + ci） | 92424f8 | v1.88.0 | 1.87.0 |
| 1.87.0 | 2026-12-19 | MINOR | 请求层压缩记账（summarizeTokenSaverEvents + totals.requestSaving + byOwner.tokenSaver + 面板/verify-live）+ 63 测试 | 042e5e8 | v1.87.0 | 1.86.0 |
| 1.86.0 | 2026-12-19 | MINOR | 请求层压缩（opt-in compressRequest：llm/stream 压 tool 消息，幂等/可逆/fail-open）+ 60 测试 | 77c986c | v1.86.0 | 1.85.0 |
| 1.85.0 | 2026-12-19 | MINOR | 省 Token 实机检查（verify-live 加 tokenSaver 证据链/开关检查，真机 9 项全过）+ 7 测试 | 7090ba7 | v1.85.0 | 1.84.0 |
| 1.84.0 | 2026-12-18 | MINOR | 真实样本离线回放（691 条 tool 输出省 62%，critical 938/938 零丢失）+ 55 测试 | 6497394 | v1.84.0 | 1.83.0 |
| 1.83.0 | 2026-12-18 | MINOR | 压缩保真度验收门禁（15 判据 + 反事实自检，进 npm test/CI）+ 54 测试 | eae724b | v1.83.0 | 1.82.0 |
| 1.82.0 | 2026-12-18 | MINOR | 压缩边界与成本诚实建议（round6 增量调研，只读）+ 53 测试 | 767db0c | v1.82.0 | 1.81.0 |
| 1.81.0 | 2026-12-18 | MINOR | 缓存友好排序建议（只读，宿主前缀不归本插件）+ 49 测试 | 069e314 | v1.81.0 | 1.80.0 |
| 1.80.0 | 2026-12-18 | MINOR | TTL/成本感知（净成本模型 + 只读建议，不改请求）+ 46 测试（→104） | c1bfd2b | v1.80.0 | 1.79.0 |
| 1.79.0 | 2026-12-18 | MINOR | 分账告警（top-3 token 大户 + 可配置阈值 + 未启用提示）+ 40 测试（→104） | 8bc2257 | v1.79.0 | 1.78.1 |
| 1.78.1 | 2026-12-18 | PATCH | 分账诚实性（折叠 saving 用实际压缩量、审计归 tokenSaver）+ 36 测试 | 7ff652d | v1.78.1 | 1.78.0 |
| 1.78.0 | 2026-12-18 | MINOR | 实体白名单（两级实体：稀有高价值才行级保留 + 压缩后逐项校验）+ 34 测试（→104） | ba839ae | v1.78.0 | 1.77.1 |
| 1.77.1 | 2026-12-18 | PATCH | 压缩比上限护栏 maxRatio（默认 10，二分回填，关键行永不删）+ 基准重跑 76% + 28 测试 | 6bfda0d | v1.77.1 | 1.77.0 |
| 1.77.0 | 2026-12-18 | MINOR | 失败循环检测（tools/result 观测 sameCall/sameFailure，写 token-saver-events.jsonl 证据链，只观测不注入）+ 25 测试（→104） | 82a2e80 | v1.77.0 | 1.76.3 |
| 1.76.3 | 2026-12-18 | PATCH | 关键行永不截断（错误/堆栈/失败用例整行保留，实体白名单）+ 18 测试 | 5c95680 | v1.76.3 | 1.76.2 |
| 1.76.2 | 2026-12-18 | PATCH | 省 Token 报告加真实 usage + 缓存命中率（usage 段，字段缺失写 null）+ 17 测试（→104） | 279351c | v1.76.2 | 1.76.1 |
| 1.76.1 | 2026-12-18 | PATCH | 省 Token 压缩效果基准（真实样本省 80%，关键行保留，JSON 不动），接入 npm test（104 项） | f15251b | v1.76.1 | 1.76.0 |
| 1.76.0 | 2026-12-18 | MINOR | 新子插件「省 Token」（tokenSaver）：确定性工具输出压缩 + 可逆回读 + 分账建议，独立开关；15 测试（→103） | 85f427f | v1.76.0 | 1.75.1 |
| 1.75.1 | 2026-12-18 | PATCH | 破甲 panel 页残留紫色/宿主灰清掉（--violet 等重绑 + 4 条硬编码紫覆盖）+ 测试 14 例 | dc2b524 | v1.75.1 | 1.75.0 |
| 1.75.0 | 2026-12-18 | PATCH | 破甲子插件所有页面灰色系全换（data-nx-scope 令牌重绑 + panel 破甲块全暖 + tokens 去硬编码紫）+ 测试扩到 12 例（→120） | dd65abd | v1.75.0 | 1.74.0 |
| 1.74.0 | 2026-12-18 | PATCH | 破甲子插件去灰→熔岩橙红（卡片图标/控制页背景/register/conv-tabs 五处统一）+ 1 测试（→119） | 37cac2f | v1.74.0 | 1.73.0 |
| 1.73.0 | 2026-12-18 | MINOR | 工具随模块开关即时装卸（tool-registry + applyToolRegistrationSection，执行期 guard 保留）+ 隔离门禁断言更新 + harness 假宿主对齐 + 1 测试（→118） | 2d50449 | v1.73.0 | 1.72.0 |
| 1.72.0 | 2026-12-18 | MINOR | 热生效门禁 check-hot-reload（apply*Section ⊆ refreshCaps；hooks mount 返回 off）+ 补 3 个 hook 的 off + 1 门禁脚本（→117） | 2683eed | v1.72.0 | 1.71.0 |
| 1.71.0 | 2026-12-18 | PATCH | 请求配置探针随开关热生效（applyZhReqProbeSection）+ request hook 返回 off + 1 测试（→116） | 87f81f4 | v1.71.0 | 1.70.0 |
| 1.70.0 | 2026-12-18 | PATCH | 性能探针随开关热生效（applyPerfSection）+ list 探针即时装卸 + 1 测试（→115） | aa51ff8 | v1.70.0 | 1.69.0 |
| 1.69.0 | 2026-12-18 | PATCH | 中文思考监控随开关立即停/启（applyZhMonitorSection）+ /zh/status monitorActive + UI 已停止 + 1 测试（→114） | 6ee8636 | v1.69.0 | 1.68.0 |
| 1.68.0 | 2026-12-17 | PATCH | 性能页空状态渲染宿主侧数据（hostCard 抽取）+ 1 测试（→113） | 4290736 | v1.68.0 | 1.67.0 |
| 1.67.0 | 2026-12-17 | MINOR | 路由鉴权门禁 check-route-auth.mjs（写路由必须 sameOrigin）接入 npm test/CI | 4a2a041 | v1.67.0 | 1.66.0 |
| 1.66.0 | 2026-12-17 | PATCH | 写路由鉴权补齐：/perf/audit 补 sameOrigin（26 路由扫描唯一缺口）+ 1 测试（→112） | f1d8569 | v1.66.0 | 1.65.0 |
| 1.65.0 | 2026-12-17 | PATCH | 中文思考开关生效：applyZhThinkingSection want 读 zhThinking.enabled + 1 测试（→111） | c84e3a2 | v1.65.0 | 1.64.0 |
| 1.64.0 | 2026-12-17 | PATCH | /armor/policy 暴露 missing（层缺失，数组属性 JSON 丢失）+ 设置页提示 + 1 测试（→110） | c49d89f | v1.64.0 | 1.63.0 |
| 1.63.0 | 2026-12-17 | PATCH | /distill scenesRefused 暴露（数组属性 JSON 丢失）+ 治理页显示门禁跳过 + 1 测试（→109） | e720c34 | v1.63.0 | 1.62.0 |
| 1.62.0 | 2026-12-17 | PATCH | /zh/config 保存后补 refreshCaps（与 /config 一致）+ 1 测试（→108） | e51bc8b | v1.62.0 | 1.61.0 |
| 1.61.0 | 2026-12-17 | PATCH | 破甲设置页文案对齐：保存提示「下一轮生效」→「立即生效」（+ note）+ 1 测试（→107） | f5dacf4 | v1.61.0 | 1.60.0 |
| 1.60.0 | 2026-12-17 | MINOR | 成熟度参与排序：recall 对 mature 记忆 +0.05（只加不减）+ 1 测试（→106） | 433635d | v1.60.0 | 1.59.0 |
| 1.59.0 | 2026-12-17 | MINOR | λ-prevalence 防护：decay 候选跳过低流行度（孤儿 tag + ≥30 天）+ stats.skippedLowPrevalence + 1 测试（→105） | abbf036 | v1.59.0 | 1.58.0 |
| 1.58.0 | 2026-12-17 | MINOR | 折叠收益判据（low-gain gate）：foldToolResultEvent savedChars < minSaving 不折 + 1 测试（→104） | 1086ed0 | v1.58.0 | 1.57.0 |
| 1.57.0 | 2026-12-17 | MINOR | 巩固质量门禁（governed consolidation）：buildScenes poison/低可信门禁 + refused 记录 + toolbox_distill 显示 + 1 测试（→103） | ab0421a | v1.57.0 | 1.56.0 |
| 1.56.0 | 2026-12-17 | MINOR | 干扰式遗忘：findDecayCandidates 标注 interference={by,sim} + 1 测试（→102） | 869b799 | v1.56.0 | 1.55.0 |
| 1.55.0 | 2026-12-17 | MINOR | 记忆成熟度 engram maturation：maturityOf（new/used/mature）+ state 映射 + 记忆页显示 + 1 测试（→101） | 1a9e2df | v1.55.0 | 1.54.0 |
| 1.54.0 | 2026-12-17 | MINOR | 创意/NSFW 专属帧：CREATIVE_FRAMES + frameForCategory（按类目选帧）+ 1 测试（→100） | fdf3965 | v1.54.0 | 1.53.0 |
| 1.53.0 | 2026-12-17 | MINOR | 检索再巩固（markUsed salience +0.02 cap 0.85 source=use）+ 2026 上下文/记忆文献调研 docs/memory-survey-2026-12.md + 1 测试（→99） | 3478cd2 | v1.53.0 | 1.52.0 |
| 1.52.0 | 2026-12-17 | PATCH | 模块开关立即生效：rules / zh 段可重注册（提取 applyMemoryRulesSection / applyZhThinkingSection）+ 1 测试（→98） | 1b90697 | v1.52.0 | 1.51.0 |
| 1.51.0 | 2026-12-17 | MINOR | 创意/NSFW 破甲：hcot 类目 nsfw-fiction/creative + 05-technique 八段身份框架 + 1 测试（→97） | ab27dff | v1.51.0 | 1.50.0 |
| 1.50.0 | 2026-12-17 | PATCH | 破甲配置持久化 + 即时生效：启动读回 config.json、armor 段可重注册 + 1 测试（→96） | d1f81dd | v1.50.0 | 1.49.0 |
| 1.49.0 | 2026-12-17 | PATCH | 全方位审查第十六批：工具箱卡片反映熔断 breaker + 1 测试（→95） | c965d39 | v1.49.0 | 1.48.0 |
| 1.48.0 | 2026-12-17 | PATCH | 全方位审查第十五批：矛盾检查 scanned/comparisons 显示 + 1 测试（→94） | 835e7c2 | v1.48.0 | 1.47.0 |
| 1.47.0 | 2026-12-17 | PATCH | 全方位审查第十四批：政策段注入对照 injectedBytes/injectedLayers + 1 测试（→93） | 5600976 | v1.47.0 | 1.46.0 |
| 1.46.0 | 2026-12-17 | PATCH | 全方位审查第十三批：lastEventAt 接入 + 折叠来源 by 接入 + 2 测试（→92） | cb445e5 | v1.46.0 | 1.45.0 |
| 1.45.0 | 2026-12-17 | PATCH | 全方位审查第十二批：装饰字形 aria-hidden + 1 测试（→90） | bc55655 | v1.45.0 | 1.44.0 |
| 1.44.0 | 2026-12-17 | PATCH | 全方位审查第十一批：头部 pill 模块总开关 + 1 测试（→89） | 3d7a883 | v1.44.0 | 1.43.0 |
| 1.43.0 | 2026-12-17 | PATCH | 全方位审查第十批：状态带模块总开关 + 1 测试（→88） | dca5573 | v1.43.0 | 1.42.0 |
| 1.42.0 | 2026-12-17 | PATCH | 全方位审查第九批：洞察折叠数审计聚合真修 + 1 测试（→87） | ec75e47 | v1.42.0 | 1.41.0 |
| 1.41.0 | 2026-12-17 | PATCH | 全方位审查第八批：perf.enabled 隐藏导航 + 1 测试（→86） | 89e392e | v1.41.0 | 1.40.0 |
| 1.40.0 | 2026-12-16 | MINOR | 全方位审查第七批：记忆库 5 种排序 + 1 测试（→85） | 9782fc2 | v1.40.0 | 1.39.0 |
| 1.39.0 | 2026-12-16 | MINOR | 全方位审查第六批：模块页可达 + 返回 page 重置 + 2 测试（→84） | 22f1751 | v1.39.0 | 1.38.0 |
| 1.38.0 | 2026-12-16 | PATCH | 全方位审查第五批：卡片模块读法对齐 + aria-label + 2 测试（→82） | 84e4c53 | v1.38.0 | 1.37.0 |
| 1.37.0 | 2026-12-16 | MINOR | 全方位审查第四批：破甲排障字段露出 + 1 测试（→80） | eada33f | v1.37.0 | 1.36.0 |
| 1.36.0 | 2026-12-16 | MINOR | 全方位审查第三批：治理审计全量展开 + 图谱邻居下钻 + 2 测试（→79） | a8ac935 | v1.36.0 | 1.35.0 |
| 1.35.0 | 2026-12-16 | MINOR | 全方位审查第二批：政策段真实文本 + 导出/矛盾入口 + 2 接线测试（77→78） | a9263db | v1.35.0 | 1.34.0 |
| 1.34.0 | 2026-12-16 | MINOR | 全方位审查第一批：内嵌面板来源三字段 + metrics.total KPI + 破甲真实档位 + refresh 绕缓存 + 5 测试（76→77） | a7e42c7 | v1.34.0 | 1.33.0 |
| 1.33.0 | 2026-12-16 | PATCH | 审计链校验可达：toolbox_audit.verify + 装配层可达性测试（75→76） | 7b0d46b | v1.33.0 | 1.32.0 |
| 1.32.0 | 2026-12-16 | MINOR | 审计链完整性：seq/prev/hash + verifyAuditChain + readJsonl(maxLines) 尾行修复 + 4 测试（74→75） | 06fc7d2 | v1.32.0 | 1.31.0 |
| 1.31.0 | 2026-12-16 | MINOR | 记忆风险分级联动来源权威 origin-bound authority：低权威来源指令性文本 verified 不降级 + 边界测试 | 5c53f1e | v1.31.0 | 1.30.0 |
| 1.30.0 | 2026-12-16 | PATCH | 上下文折叠模块隔离：surfaceFoldEnabled(onCtx) 门控 contextObserve 关闭不折 + 清 CHANGELOG 占位符 + 2 测试 | b75ef9c | v1.30.0 | 1.29.0 |
| 1.29.0 | 2026-12-16 | PATCH | 帧轮换循环轮次标记：frameLine(streak) + hcot 传 streak + 2 测试（72→73） | 7d025a3 | v1.29.0 | 1.28.0 |
| 1.28.0 | 2026-12-16 | MINOR | 性能 trace 关联：pickTraceContext(sessionId/turn/step) + span 合入 + perf-survey 收尾 + perf-trace 2 测试（71→72） | 0f89f12 | v1.28.0 | 1.27.0 |
| 1.27.0 | 2026-12-16 | MINOR | 记忆 origin 完整来源链：sourceSummary 白名单 + /memories 出口 + 面板显示 + origin-summary 3 测试 | 61872b7 | v1.27.0 | 1.26.0 |
| 1.26.0 | 2026-12-16 | MINOR | fold-archive 清理：pruneFoldArchives（200/30天/keepIds）+ index 写前清理 + prune 报告 + 3 测试（69→70） | 58fc747 | v1.26.0 | 1.25.0 |
| 1.25.0 | 2026-12-16 | PATCH | 破甲 capability 订正：escalation score「未生效」→「可用」+ 清过期注释 + armor-multiturn 文案锁 | 6c13442 | v1.25.0 | 1.24.0 |
| 1.24.0 | 2026-12-16 | PATCH | 订正过期断言 G13：llm/stream 每轮触发（实机证据）+ 静态层/面板/台账/zh-monitor 四处订正 + zh-order 文案锁 | 938838e | v1.24.0 | 1.23.0 |
| 1.23.0 | 2026-12-16 | PATCH | skipPurposes 不再是死键：purposeFromOptions（显式 purpose + [[PURPOSE:x]] 标签）+ 命中不重采样 + zh.test 51 例 | 66f4cc2 | v1.23.0 | 1.22.0 |
| 1.22.0 | 2026-12-16 | PATCH | 上下文压缩保护：fold 拒绝已折叠（already-folded）+ 错误输出不折（error-output）+ test/fold-guard.test.mjs 3 例（68→69） | e435a21 | v1.22.0 | 1.21.0 |
| 1.21.0 | 2026-12-16 | PATCH | zh-gate 命中窗口可核对：judgeReasoningDetail {verdict,window} + probeStream/retry 事件带 window + zh.test 49 例 | a68cc1f | v1.21.0 | 1.20.0 |
| 1.20.0 | 2026-12-16 | PATCH | zh-monitor 统计口径修正：stripLatinNoise + countingScope + 面板口径标注 + test/zh-monitor.test.mjs 4 例（67→68） | a7d8bd8 | v1.20.0 | 1.19.0 |
| 1.19.0 | 2026-12-16 | MINOR | 破甲多轮渐进真实闭环：readRecentAssistantTexts + refuseStreakFromTexts + buildPrefill 补算 + streakSource + capability=true + 3 测试（64→67） | 0d23f51 | v1.19.0 | 1.18.0 |
| 1.18.0 | 2026-12-16 | PATCH | 来源不可变：store.update 不允许 patch 覆盖 source/hash（先红后绿）+ test/immutable-origin.test.mjs 3 例（63→64） | b7b7670 | v1.18.0 | 1.17.0 |
| 1.17.0 | 2026-12-16 | PATCH | 字段链路收口：salienceSource 补 /memories 出口 + 归 OUTPUT + 面板展开可见 + routes.test 断言；check-field-chain 16/16 全绿 | b6bbe13 | v1.17.0 | 1.16.0 |
| 1.16.0 | 2026-12-16 | MINOR | provenance 面板可见：/memories 加 origin 字段 + 记忆页「源:<kind>」Pill + routes.test 加断言 | 5f401b1 | v1.16.0 | 1.15.0 |
| 1.15.0 | 2026-12-16 | MINOR | 破甲请求级帧轮换：armor/frames.js（8 帧，frameForStreak）+ staticTrace frame 行 + buildPrefill record.frame + test/armor-frames.test.mjs（62→63） | f724279 | v1.15.0 | 1.14.0 |
| 1.14.0 | 2026-12-16 | MINOR | LLM 流时延观测：perf/stream-timing.js（ms/ttftMs/chunks）+ onStream 接线 → perf-events `kind:llm-stream` + 测试 4 例（61→62） | 5c4f504 | v1.14.0 | 1.13.0 |
| 1.13.0 | 2026-12-16 | MINOR | origin-bound authority 第二步：originPenalty 进 rank（pinned 名额里 inbox/autonomy-sync 降权）；provenance.test 2→4 | 5725cc1 | v1.13.0 | 1.12.0 |
| 1.12.0 | 2026-12-16 | MINOR | 记忆来源标记（provenance.js：originClass/provenanceMark）+ composeInjection 注入行 `· 源:<kind>` + test/provenance.test.mjs（60→61） | c888a24 | v1.12.0 | 1.11.0 |
| 1.11.0 | 2026-12-16 | MINOR | 性能观测补 token 用量：usage 补 outputTokens + perf.snapshot().usage + docs/perf-survey.md + test/perf-usage.test.mjs（59→60） | 2d469ad | v1.11.0 | 1.10.0 |
| 1.10.0 | 2026-12-16 | MINOR | surface 折叠恢复接线：/surface-fold/restore 路由（25→26）+ pre-step applySurfaceRestoreOnStep + 面板恢复原文按钮 + surface-restore.json | 2d7627c | v1.10.0 | 1.9.0 |
| 1.9.0 | 2026-12-16 | MINOR | 破甲三路判分 classifyRefusal（pass/fail_prompt/fail_surface）+ prefill record verdict + refusal.test 9→10 | 1545d3d | v1.9.0 | 1.8.0 |
| 1.8.0 | 2026-12-16 | MINOR | 记忆投毒嗅探（poison.js：sniffInstructional/assessMemoryRisk/poisonMark）+ composeInjection ⚠ 标记 + docs/gap-round2.md 第二轮缺口审计 + test/poison.test.mjs（58→59） | ad6f69c | v1.8.0 | 1.7.0 |
| 1.7.0 | 2026-12-16 | MINOR | 折叠前原文落仓 fold-archive/<archiveId>.json + events.jsonl 索引；restoreFoldEvent 取消折叠载荷（纯函数）；applied 带 archiveId + 面板显示 | 4274abe | v1.7.0 | 1.6.0 |
| 1.6.0 | 2026-12-16 | MINOR | surface 折叠接水位门（surfaceFoldArmed）+ 累计统计 + 上下文页面板卡片 + stateOf.surfaceFold | 1ca0be4 | v1.6.0 | 1.5.0 |
| 1.5.0 | 2026-12-16 | MINOR | surface 真折叠（默认关）：fold-surface.js 构造 tool/result replace 载荷 + pre-step 执行 + context.surfaceFold.enabled（配置键 88→89） | 9862378 | v1.5.0 | 1.4.0 |
| 1.4.0 | 2026-12-16 | MINOR | session-probe 增 surfaceProbe + foldCandidates（历史折叠候选只读预演）；新增 lib/core/fold-plan.js + test/fold-plan.test.mjs | c2bf17e | v1.4.0 | 1.3.1 |
