# 中文思考（zhThinking）现状审计

审计对象：`dsh-toolbox` v3.88.0（main 分支，2026-12-15）  
审计方式：静态读代码 + 运行时数据快照 + 复跑单测；不联网。  
审计范围：`lib/zh-gate.js`、`lib/core/zh.js`、`lib/core/zh-prompt.js`、`lib/core/zh-monitor.js`、`lib/core/config.js`（zhThinking 段）、`lib/index.js`（zh 装配）、`lib/http/routes.js`（zh 三条路由）、`lib/modules/context/step.js`（pre-step 降级）、`test/zh.test.mjs`、`test/zh-order.test.mjs`、`README.md`、`CHANGELOG.md`。

## 1. 现状清单

| # | 机制 | 位置（文件:行 / 符号） | 解决什么问题 | 是否生效证据 |
|---|---|---|---|---|
| 1 | 静态 systemPrompt 约束 `ZH_THINKING_RULES` | `lib/core/zh-prompt.js:20-38`；注册 `lib/index.js:551-580`（`order = sectionOrder + 1`，全系统提示最末） | 不依赖任何钩子的兜底；写明整段中文、工具 `description` 用中文、中英混排也算英文思考 | `test/zh-order.test.mjs` 断言 order 最大；`test/zh.test.mjs` 断言含 `description`；README:175-196 记录 3.87 订正 |
| 2 | 每轮尾部提醒 `ZH_REMINDER_TEXT` | `lib/zh-gate.js:61-65`；`withTrailingMessage` 68-78；`hasReminder` 81-87；调用 315-321 | 修「静态段 recency 被冲淡」「老会话历史英文带偏」：每条请求最后补一条 user 消息 | `zh-monitor.json` 的 `lastSample` 可见提醒原文；`zh-events.jsonl` 23:13:44 样本写明「last message from user is literally the reminder text」；测试断言 `messages` 含「【思考语言」 |
| 3 | 整段审查 `probeStream` + `chunkKind` | `lib/zh-gate.js:128-143`（`chunkKind`）、213-256（`probeStream`）、156（`TAIL_WINDOW=360`） | 旧版见到首个汉字就放行 → 现在等 reasoning 块 `block-end`（或可见输出 / EOF）后整段判；同时修「`block-start(reasoning)` 被当可见输出」导致英文检不到 | `test/zh.test.mjs` 3 条「宿主 chunk 协议」+ 3 条「整段审」用例；`zh-events.jsonl` 有 `latin-mid` / `latin-tail` 判定记录 |
| 4 | 判据 `judgeReasoning`（四段式） | `lib/zh-gate.js:182-202`；`tailIsEnglish` 168-180；底层 `lib/core/zh.js`：`stripNoise` 47-64、`analyze` 67-85、`classifyHead` 107-136、`headCode` 145-164、`englishLineScan` 172-204、`englishRunScan` 215-221、`fullStats` 237-296；阈值 `zh.js:29-38`（`MIN_HEAD_EVIDENCE=48`、`FULL_HAN_GUARD=200`、`minHan=3`、`probeChars=256`） | 整段可审；代码块尾 / 英文引用不误伤（200 汉字护栏等） | 32 条单测覆盖判据与阈值；其中「整段审」5 条为 3.88 回归 |
| 5 | 重采样（enforce）与冷却 | `lib/zh-gate.js:339-419`；重采样 341-366；冷却 327-333、401-412；`retryHint` 37-51 | 英文 → 丢弃整段、附指令重发；最多 `maxAttempts` 次；连续 `cooldownAfter` 次判英 → 冷却 `cooldownMs`，冷却期一律放行 | `zh-events.jsonl` 17 条 retry（23:13:44–23:47:05，全部 attempt=1；verdict：latin 2 / latin-mid 14 / latin-tail 1）；`zh-monitor.json` reasoning cjk 39467 / latin 53509 |
| 6 | 监控 `zh-monitor` | `lib/core/zh-monitor.js:48-176`；挂载 `lib/index.js:593-629`（agent/assistant-stream，5 秒写 `zh-monitor.json`） | token 级 cjk/latin 计数快照，让「思考到底用什么语言」可量化 | `zh-monitor.json`：attached=true, frames=16850, chunks=12385, unknownChunks=4465, verdict=working |
| 7 | 配置与归一化 `zhThinking` | `lib/core/config.js:300-317`（默认）、454-466（normalize）；读取 `lib/zh-gate.js:285-297/335/349/387-412` | 9 个键：enabled、mode、minHan、probeChars、maxAttempts、cooldownAfter、cooldownMs、skipPurposes、retryInstruction | `test/zh.test.mjs` 2 条配置用例；`/zh/config` GET/POST 有测试 |
| 8 | pre-step 降级注入 | `lib/modules/context/step.js:843-853` | 宿主没有 systemPrompt 时补 74 字短版；静态层已覆盖（`injectionLedger.zhStatic`）时不重复说第二遍 | 代码门控三条件；当前 0.3 宿主静态段注册成功，默认不走此分支 |
| 9 | HTTP 路由与诊断出口 | `lib/http/routes.js:687-731` `/zh/status`、734-758 `/zh/config`、761-782 `/zh/test`；`zh-events.jsonl`（`lib/index.js:758-766`，rotate 1200 行）；`zhState`（`lib/index.js:753-757`） | 状态 / 配置 / 判定测试（`explain` 三行结论） | `test/zh.test.mjs` 2 条「接线」用例通过；外部直连 HTTP 返回 401（宿主 webServer 鉴权，非插件） |
| 10 | 测试 | `test/zh.test.mjs` 32 条 + `test/zh-order.test.mjs` 2 条 | 锁判据阈值与顺序契约 | 本次复跑 `node --test test/zh.test.mjs`：tests 32 / pass 32 / fail 0（exit 0） |
| 11 | 文档 | `README.md:147-252` 中文思考章节；`CHANGELOG.md:9-46`（3.88.0） | 机制说明、三档、与旧版差别 | 与代码有若干处漂移，见缺口 G13 |

**机制之间的分工**：静态段（1）+ 每轮提醒（2）负责「说」；`probeStream`（3）与判据（4）负责「判」；重采样（5）负责「纠正」；监控（6）负责「看」。当前宿主 0.3 的 `llm/stream` 钩子每轮都会调用（3.87/3.88 已订正早期「零触发」的结论），所以 5 是真正在跑的主路径（`zh-events` 有 17 条 retry 为证）。

## 2. token 经济学

**口径**：本机没有接入真实 tokenizer，按「汉字 ≈ 1 token，ASCII / 标点 ≈ 0.3 token」粗估；不含消息封装（role/source 等结构字段，每条约再加 10–20 token）。

| 项 | 字符数 | 汉字数 | 粗估 token | 出现频率 |
|---|---:|---:|---:|---|
| `ZH_REMINDER_TEXT` | 175 | 127 | ≈ 141（127 + 48×0.3） | 每条 `llm.stream` 请求追加 1 条 user 消息 |
| `ZH_THINKING_RULES` | 416（17 行） | 227 | ≈ 284（227 + 189×0.3） | 全系统提示常驻段，每轮随 system prompt 发送 |
| `retryHint` 固定部分 | 232 | 179 | ≈ 223 | 每次重采样 1 次；加被引样本（≤120 字）后 ≈ 330–350 |
| pre-step 短版（降级才用） | 74 | ≈ 60 | ≈ 70 | 仅 `zhStatic=false` 时每轮 1 条 |

### 每条请求的额外开销

- **常态**：每请求 ≈ 141 token（提醒）+ ≈ 284 token（静态段，能否被 prompt cache 摊薄取决于宿主缓存策略，本仓库未验证）≈ **425 token/请求**。1000 步会话约 42.5 万 token。
- **触发重采样**：丢弃当次整段 reasoning（已计费）+ 重发请求（输入重计）+ 再生成 + `retryHint`（≈330–350 token）。`maxAttempts=3` → 最坏约 3 倍思考成本。
- **冷却期**（`state.cooldownUntil` 未过）：仍然带提醒，不重采样（`zh-gate.js:327-333`）。
- **实测规模**：2026-12-14 23:46 快照 frames 16850 / chunks 12385；`zh-events.jsonl` 33 分钟内 17 次重采样（约每 2 分钟 1 次；其中 14 次由 `latin-mid` 触发）。
- **缺口**：没有任何「中文 vs 英文思考谁更省 token、是否降智」的基准；用户目标「省 token 且不降智」目前只是提示词里的口号，没有量化验证。

## 3. 缺口清单（按影响排序）

### G1（高）· 关掉 `modules.zh` 仍可能被闸门拦
`onStream` 只在 `!on("zh") && !on("armor")` 时短路（`lib/index.js:831`）；而 `zhHandler` 内部只检查 `zhThinking.enabled`（`lib/zh-gate.js:285-294`），不检查模块开关。当 `modules.zh=false`、`armor` 开、`zhThinking.enabled=true`（默认）时：每轮提醒照样追加、英文照样重采样。与仓库自己的模块隔离原则（`lib/index.js:869-877`）相悖。  
证据：静态推演（`on("zh")` 只在静态段 / pre-step / onStream 短路处出现，不在 `zhHandler` 内）。

### G2（高）· `classifyHead` 没有按 `probeChars` 截窗
注释与面板文案（`lib/client.js:1995`「只看思考开头这么多个字符」）说只审开头，但 `lib/core/zh.js:107-136` 直接 `analyze(text)` 全文；`judgeReasoning` 传的是整段 text（`lib/zh-gate.js:191`）。后果：全文任意处凑够 3 个汉字，head 就判 `cjk`；`probeChars` 只在 `cleanLength >= probeChars` 分支里起窗口作用。`head` 阶段的「开头」语义已经漂移（实际由 full / tail / mid 兜底）。

### G3（高）· `streamSeen` 被自身重入放大
`lib/index.js:832` 在瀑布入口无条件 `zhState.streamSeen += 1`；「每轮提醒」克隆请求（`zh-gate.js:315-321`）与重采样请求（`zh-gate.js:360-361`）都会再次经过 `onStream`（`ZH_SKIP` 要到 `zhHandler` 里才拦，晚于自增）。所以 `streamSeen` ≥ 实际请求数，一次英文重采样可能 +2～4。README:237 仍把它当「钩子被调用过几次」的判据，会失真。

### G4（高）· `latin-mid` 占重采样的 82%，事件却不记命中窗口 — ✅ v1.21.0：judgeReasoningDetail 返回命中窗口（latin-mid 的 window 取命中 seg 前 200 字），retry 事件记 window 可人工核对
`zh-events.jsonl` 17 条 retry 中 14 条 `verdict=latin-mid`（82%）、2 条 latin、1 条 latin-tail。事件里的 `sample` 对 mid 取的是 `p.text` 开头 160 字（`zh-gate.js:389`，只有 latin-tail 才取末尾），而 14 条样本开头都是中文 —— 无法核对中段窗口到底命中了什么，是否有误伤（大段英文引用、URL、表格等）。`latin-mid` 判据是「任意 360 字窗 fullStats=latin」（`zh-gate.js:195-200`）。建议先抽样 20 条人工复核误伤率。

### G5（高/中）· 跨会话状态耦合
`zhState` 是进程级单例（`lib/index.js:753-757`）：`streak`、`cooldownUntil` 全局共享。A 会话连判 3 次英文 → 全进程 60 秒冷却（B 会话 / 子智能体也不再重采样，`zh-gate.js:329-333`、401-412）；任意一次 `cjk` 又把全局 `streak` 清零（`zh-gate.js:414`）。本机当前同时跑着 6 个 `zh-survey` 子智能体，正是会互相污染的场景。

### G6（中）· 无 benchmark，「省 token 不降智」无证据
全仓库没有 zh 相关的 token / 质量对比（grep benchmark 只命中记忆检索的 bench-memory 等）。现有证据只有 32 条判据单测 + `zh-events` 的次数统计，回答不了「中文思考到底省没省 token、质量掉没掉」。

### G7（中）· `zh-monitor` 统计口径失真 — ✅ v1.20.0 已修口径（拉丁噪音剥离 + countingScope），仍是字符比非 token 比
快照 `reasoning.cjk=39467, latin=53509, cjkPercent=42`：按字符数，且把代码 / 路径 / 标识符里的拉丁字母全部算进 latin，不能当「42% 中文思考」。`answer.cjk=0, answer.latin=0`（0.3 chunk 形状下取不到正文文本）；`unknownChunks=4465 / 16850 帧 = 26.5%`（`lastUnknownShape` 是 `{"type":"block-start","index":0,"blockType":"reasoning"}`，结构 chunk 没被计 text）。

### G8（中）· 配置残留与默认值不迁移
运行时 `config.json`：`zhThinking.maxAttempts=2`（3.88 新默认 3 只在 `DEFAULT_CONFIG`，已有配置不会被覆盖）；`zhThinking.fullJudge=true` 是已删死键（3.88 已从 DEFAULT_CONFIG 与 normalizeConfig 移除，但磁盘仍在）。用户实际生效的是 `maxAttempts=2`，不是 README 说的 3。

### G9（中）· `skipPurposes` 半死键 — ✅ v1.23.0：purposeFromOptions 读显式 purpose 与 [[PURPOSE:x]] 标签，skipPurposes 不再永远不命中
宿主 request 没有 `purpose` 字段（0.3 payload 键：provider/model/reasoningEffort/messages/toolHistory/tools/sessionId/signal）→ `options.purpose` 为 undefined → `zh-gate.js:293-294` 的 `skipPurposes` 永不命中。

### G10（中）· 降级短版与静态段的去重依赖运行时台账
`step.js:843-853` 用 `injectionLedger.zhStatic` 决定是否补 74 字短版。静态段注册失败（catch）时 `zhStatic` 保持 false → 补短版（合理兜底）；但 `zhStatic` 是 apply 级闭包、每进程一份，宿主热重载后若静态段没重新注册会误以为已覆盖。影响面小，记备查。

### G11（低）· `hasReminder` 匹配过宽
只看最后一条 user 消息内容是否包含「【思考语言」（`zh-gate.js:81-87`）。用户自己打这句、或别的注入也含这句 → 会认为已加而不加；反之，历史里上一轮提醒若被宿主保留但最后一条不是 user → 又加一次（历史越长累计越多，token 线性上升）。

### G12（低）· 400000 字符上限
`probeStream` 的 text 只在 `< MAX_TEXT` 时拼接（`zh-gate.js:215, 249-250`），超出部分 `dropped` 只计数、不参与判定；尾部 / 中段判据只看到前 40 万字符。极长 reasoning 时可能漏判尾部。

### G13（低）· 文档 / 注释过期 — ✅ v1.24.0：四处过期注释订正（index 静态层定位 / 面板文案 / llm-stream safeClaim / zh-monitor 头部），实机 llmStream=true、zh-req.calls>0 为证
`lib/host/hooks/llm-stream.js:6`「0.3.0-rc.1 声明存在但零触发点」；`lib/core/zh-monitor.js:4-18` 仍说「0.3.0-rc.1 没有 llm/stream、能观测不能纠正」；`lib/http/routes.js:704`「闸门已废，恒 0」；`lib/index.js:576` claims 文案「order 10」（实际是 `sectionOrder+1`，排最末）。

### G14（低）· 外部脚本直读 `/zh/status` 得 401
本次 `Invoke-WebRequest http://127.0.0.1:65080/dsh-toolbox/api/zh/status` 返回 401（宿主 webServer 鉴权）；面板 / harness 同源带凭据可读（接线测试 2 条通过）。可观测性收口在宿主鉴权下，非插件缺陷，但脚本排查需要凭据。

### G15（信息）· 事件文件只覆盖 retry
`zh-events.jsonl` 17 条全是 `kind=retry`（enforce 模式且没进冷却、没有 monitorLatin / gaveUp / cooldown 事件）；monitor 档与冷却路径缺实际样本。

## 4. 可落地改进清单

| 优先级 | 项 | 做法 | 理由 | 风险 |
|---|---|---|---|---|
| P0 | 修 `modules.zh` 泄漏 | `zhHandler` 的 deps 加模块开关；或 `onStream` 改为 `on("zh")` 才调 `zhHandler`、armor 单独走 `armorNext` | 关掉子插件不该还在强制重采样 | 低；加回归：`modules.zh=false + armor=true + zhThinking.enabled=true` 不得注入 / 重采样 |
| P0 | `probeChars` 真截窗 | `judgeReasoning` 里 `classifyHead(text.slice(0, cfg.probeChars), opts)`（或 `classifyHead` 内部 slice），补边界用例 | 让配置语义 = 注释语义 | 中：会改变 head 判定结果（「开头英文后面中文」可能多打回）；先跑已有 32 条 |
| P0 | `streamSeen` 只在非 skip 请求计数 | 把自增移到 `zhHandler` 的 `ZH_SKIP` 检查之后，或另设 `calls` 计数 | 诊断数字要能信 | 低 |
| P0 | mid 事件记窗口 | `record()` 加 `windowStart` / `windowEnd` / 窗口文本 120 字 | 82% 触发路径现在无法复核 | 低 |
| P0 | `streak` / 冷却按会话分桶 | 用 `options.sessionId` 分桶（Map，限 50 个，带清理） | 防止一个会话把全体带进冷却 | 中：要定义「同一会话」和清理策略 |
| P1 | 补 benchmark | 固定 10 题 × 中 / 英提示，记录 reasoning token、总 token、正确率 | 用户目标「省 token 不降智」需要数字 | 成本：要真跑模型 |
| P1 | 修 `zh-monitor` 口径 | 按 reasoning block 的 `judgeReasoning` 结果计数；answer 用正确的 chunk 字段；排除三反引号 / 路径 | 42% 会被误读 | 低 |
| P1 | 配置迁移提示 | 对 `maxAttempts=2` 的旧配置在面板提示「新默认 3」；`fullJudge` 显示为已移除 | 新默认对老用户不生效 | 低 |
| P1 | `skipPurposes` 处理 | 标注「当前宿主无 purpose 字段，暂不生效」或删除 | 不再留半死键 | 低 |
| P2 | 更新过期注释 / README | `llm-stream.js` 头部、`zh-monitor.js` 头部、`routes.js:704`、`index.js:576`、README:237 | 防误读 | 无 |
| P2 | `hasReminder` 收紧 | 只认自己插入的 `source.kind === "toolbox-zh"` | 防误判 & 重复 | 低 |
| P2 | `MAX_TEXT` 处理 | 超限时记 warning，并对尾部单独判定 | 极端长推理漏判 | 低 |

## 5. 证据快照（本次审计读取）

- 复跑：`node --test test/zh.test.mjs` → tests 32 / pass 32 / fail 0（exit 0，2026-12-15）。
- `zh-monitor.json`（`~/.dsh/omnimem/toolbox`，t=2026-12-14T23:46:55Z）：version 3.88.0，attached true，frames 16850，chunks 12385，unknownChunks 4465，reasoning {cjk 39467, latin 53509, cjkPercent 42}，answer {cjk 0, latin 0}，verdict working，lastUnknownShape `{"type":"block-start","index":0,"blockType":"reasoning"}`。
- `zh-events.jsonl`：17 条，全部 `kind=retry`、`attempt=1`；verdict：latin 2 / latin-mid 14 / latin-tail 1；时间 2026-12-14T23:13:44Z → 23:47:05Z。
- `config.json` 的 zhThinking：enabled true, mode enforce, minHan 3, probeChars 256, maxAttempts 2, fullJudge true（已删残留）, cooldownAfter 3, cooldownMs 60000, skipPurposes [], retryInstruction ""。
- `boot-probe.json`：version 3.88.0，stage `llm-stream-detected`，at 2026-12-14T23:40:31Z；`zhThinking` 计数全 0（那是 payload-shape 阶段的旧快照；probe 是合并写，不自动清）。
- 测试文件条数：`zh.test.mjs` 32 条；`zh-order.test.mjs` 2 条。
