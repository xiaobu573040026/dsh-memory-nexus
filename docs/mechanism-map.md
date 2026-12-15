# DSH 插件工具箱机制体系总图

> 2026-12-14 逐模块审查后整理。本文回答一个问题：**每一条记忆从进入到离开，经过了哪些机制、谁在什么时候能改它、出了问题怎么看出来。**
>
> 判据是「闭环」而不是「有没有这个功能」：字段 + 写入点 + **写入点覆盖主路径**，三者齐了才算闭环。

## 一、记忆生命周期

```
写入 ──→ 存续 ──→ 被召回 ──→ 被用到 ──→ 反馈 ──→ 巩固/遗忘
 │        │         │           │          │         │
 │        │         │           │          │         └─ distill(L2/L3) · decay(soften) · forget
 │        │         │           │          └─ toolbox_feedback（salience ±）
 │        │         │           └─ markUsed（useCount+1、lastUsedAt）
 │        │         └─ recall（BM25 + 向量 + 实体 + 图扩散 + 时间衰减）
 │        └─ memories.jsonl + 内存索引
 └─ toolbox_remember / captureEvent(L0) / 检查点同步
```

**状态字段**（`MemoryStore` 共 26 个字段，完整清单位于 `README.md`）：

| 字段 | 由谁写 | 作用 |
|---|---|---|
| `useCount` / `lastUsedAt` | `markUsed()` | 排序加权 + 遗忘判据 |
| `salience` | 三方共建（见第三节） | 排序权重 0.12 |
| `trust` / `evidence` | 写入时 | 排序权重（verified 0.35 / stated 0.15 / inferred 0 / stale -0.25） |
| `feedbackLog` | `toolbox_feedback` | 最近 5 条反馈，可回溯 |
| `layer` | `distill` | L1 原子 / L2 场景 / L3 画像 |
| `deleted` | `toolbox_forget` | 软删除，仍可追溯 |

## 二、机制清单与闭环状态

| 机制 | 模块 | 输入 → 输出 | 闭环 | 关闭方式 |
|---|---|---|---|---|
| 捕获 | `distill.captureEvent` | 对话事件 → `events.jsonl` + 候选 | ✅ | `distill.autoInbox` |
| 写入 | `memory.save` | 文本 → 记忆条目 | ✅ | — |
| 去重 | `dedup` | 新文本 → 合并或新建 | ✅ | — |
| 检索 | `retrieve.recall` | 查询 → 排序后的 hits | ✅ | — |
| 向量 | `embed` | 文本 → embedding | ⚠ 需 `embeddings.jsonl` | `recall.vectorEnabled` |
| 图扩散 | `graph` / `locality` | 记忆 → 相邻/同窗 | ✅ | `recall.graphHops` |
| 注入 | `policy.composeInjection` | hits → 注入包 | ✅ | `inject.enabled` |
| 使用标记 | `memory.markUsed` | 注入包 → useCount+1 | ✅（2026-12-14 补上自动注入路径） | — |
| 巩固 | `distill.buildScenes/buildProfile` | 同标签记忆 → 场景卡 / 画像 | ✅ | `distill.enabled` |
| 遗忘 | `decay.findDecayCandidates` | 候选清单 | ⚠ 只列不减 | — |
| 遗忘执行 | `toolbox_decay action=soften` | 候选 → salience 0.25 | ✅（不删除） | 默认不执行 |
| 反馈 | `toolbox_feedback` | 有用/没用 → salience ± | ✅ | — |
| 冲突 | `conflict.detectConflict` | 新记忆 → 矛盾标注 | ⚠ **只标注不裁决** | — |
| 审计 | `audit.recordAudit` | 写操作 → `audit.jsonl` | ✅ | `audit` |
| 作用域 | `scope` / `normalizeScope` | 读写范围限制 | ✅ | `scopes.restriction` |
| 上下文观测 | `usage-watch.readLatestUsage` | 会话文件 → 真实 usage | ✅（2026-12-14 修好） | — |
| 自动折叠 | `policy.planFold` | 水位 → 折叠旧工具输出 | ✅ | `context.autoFold.enabled` |
| 检查点 | `checkpoint.syncCheckpoints` | active goal → pinned 记忆 | ✅ | — |
| LLM 重排 | `rerank.llmRerank` | top-N → 重排 | ❌ **未接线**（见第五节） | 无 |
| 中文思考 | `zh` + `index.js` pre-step | reasoning → 中文约束 | ⚠ 约束非强制 | `zhThinking.enabled` |
| 声明台账 | `core/claims.js` | 子插件占位自述 → claim 行 / conflicts | ✅（2026-12-15 补 hook 与 data-file 两类） | — |
| 钩子声明 | `host/hooks/*.js` → `claims` | 5 个宿主钩子 → `hook:agent/pre-step` 等 | ✅（mount 内自注册；拿不到 claims 静默跳过） | 随模块（pre-step / llm-stream 常驻） |
| 数据文件权属 | `claims.DATA_FILE_OWNERS` | dataDir 19 项（18 文件 + exports/ 目录）→ `data-file:<名>` | ✅（owner 首次声明时自动补登） | 随模块（owner 不在台账就不补） |
| 钩子重复检测 | `host/contract.js` `findDuplicateHookOwners` | 声明行 → 重复钩子清单 | ⚠ 函数已测，尚无调用方 | — |
| 模块错误隔离 | `host/services/*` onReady try/catch | 子插件抛错 → 不向外扩散 | ⚠ 跨 onReady 成立；systemPrompt 的 memory 段未单独包（见第五节） | — |

## 三、仲裁规则：谁有权改 `salience`

三个写入方，之前**没有优先级**，人手动设的值会被后面悄悄覆盖。现在按证据强度排序：

| 来源 | 标记 | 谁能覆盖它 | 理由 |
|---|---|---|---|
| 人手动（`toolbox_update`） | `salienceSource: "manual"` | **只有人自己** | 人的意志优先于任何启发式 |
| 使用反馈（`toolbox_feedback`） | `"feedback"` | 人手动 | 真实的使用证据比启发式强 |
| 清理策略（`toolbox_decay soften`） | `"decay"` | 反馈、手动 | 最弱的证据，只能做批量兜底 |
| 默认 | `"default"` | 任何 | 从没被任何人设定过 |

**实现**：`toolbox_decay` 的 soften 跳过 `salienceSource === "manual"` 的条目（有测试守住）。

## 四、可观测性：怎么知道机制在工作

| 想知道 | 看哪里 |
|---|---|
| 插件是否加载、路由是否齐全 | `~/.dsh/omnimem/toolbox/boot-probe.json` |
| 每轮上下文多大、水位如何 | `~/.dsh/omnimem/toolbox/metrics.jsonl` |
| 真实 usage 读没读到、卡在哪一步 | `~/.dsh/omnimem/toolbox/usage-diagnostic.json` |
| 谁改了什么、为什么删 | `~/.dsh/omnimem/toolbox/audit.jsonl` + `toolbox_audit` |
| 某条记忆完整状态 | `toolbox_trace`（含组追踪与风险分级） |
| 记忆到底有没有用 | `node scripts/bench-memory.mjs`（命中率/精确率/噪声） |
| 谁占了哪块地（段 / 工具 / 路由 / 钩子 / 数据文件） | `/state` 返回的 `claims`：`summary.counts`、`byOwner`、`conflicts` |

## 四之二、破甲（armor）—— 2026-12-14 从 dsh-sunder v0.5.3 集成

**它是第二条独立通路**：记忆注入补背景（走 `agent/pre-step`），破甲改政策（走 `systemPrompt` + `llm/stream`）。关掉任一条不影响另一条。

| 层 | 实现 | 作用 | 失效时 |
|---|---|---|---|
| ① 政策段 | `ctx.inject(["systemPrompt"])` → `sctx.systemPrompt.section({name:"dsh-toolbox:armor", order, text})` | **host 级**，与 agent preset 无关 → 对所有模式生效 | 注册失败只少一个能力 |
| ② 请求侧幂等追加 | `llm/stream` 里 `joinSystem(options.system, runtimeText)` | 第二道保险：绕过 systemPrompt 的路径也会被补上 | `joinSystem` 带哨兵，已含就跳过 |
| ③ 自适应升档 | `inspectMessages(messages)` —— **只读** | 命中拒答特征 → 临时 +1 档；连续 3 次干净 → 回落 | 检测异常只记事件 |
| ④ 响应流守护 | `guardStream(stream)` | 「已有内容却被判失败」→ 降级成正常收尾；真空失败原样放行 | 非可迭代原样返回 |

**四条硬约束（改代码前先读）**：

1. **只追加，不删除不替换** —— 任何一层都不许改写既有指令；
2. **fail-open** —— 任何一层出错都退化成「什么都不做」，绝不让会话起不来；
3. **零第三方依赖** —— 只 import `node:fs` / `node:path`；
4. **主对话的 request 被宿主 `Object.freeze()`** —— 就地写 `system` 必然失败，那条路径由**政策段**覆盖（不是丢功能）。

**为什么合并进同一个 `llm/stream` 监听器**：宿主侧 Cordis 支持多监听，但测试 harness 的 `handlers` 是 `Map<event, handler>` —— 注册第二个会覆盖第一个（实测症状：中文思考的 `streamSeen` 不再增长、接线测试变红）。合并后只有一个入口，两种环境行为一致。顺序：破甲注入 → 中文思考处理流 → 破甲守护终态。

**移植边界（无损 ≠ 照搬）**：

| 保留原样 | 按DSH 插件工具箱重写 |
|---|---|
| `lib/core/armor/prompt.js`（档位/提示词/joinSystem/自检/预算） | 配置：走 `config.armor.*`（13 个键，100% 有 UI），不维护第二套 `state/config.json` |
| `lib/core/armor/profiles.js`（多提示词） | 证据链：`<dataDir>/armor-events.jsonl`（带回转），与 `audit.jsonl` 并列 |
| `lib/core/armor/detect.js`（拒答检测） | 路由：`/dsh-toolbox/api/armor` + `/armor/policy` |
| `lib/core/armor/guard.js`（流守护原语） | UI：内嵌面板「破甲」页 + 独立控制台「破甲」页，按DSH 插件工具箱样式规范重画 |
| — | 命令：**不注册** `/sunder`（宿主 `commands` 服务在本版本不可用） |

## 五、已知未完成项（诚实清单）

| 项 | 状态 | 说明 |
|---|---|---|
| `rerank.llmRerank` | **未接线** | 102 行代码，靠 HTTP 调本地 LLM（写死端口 7863 + env），**零引用、从未验证**。设计意图是 `toolbox_recall rerank=llm` 的 opt-in，但没实现。开启前必须先确认端点可用，否则每轮 recall 会多等超时。 |
| 冲突检测 | **只标注不裁决** | 刻意设计：记忆不该替人做决定（见 `docs/` 里关于「显式指令 > 系统注入」的实测）。`toolbox_link` 的 `contradicts` 关系让矛盾**可见**，而不是偷偷选一边。 |
| 中文思考 | **约束非强制** | 0.3.0 宿主没有可用的拦流钩子（实测 12 个候选钩子名全不触发），所以只能每轮注入强约束文本。是「提醒」不是「强制」。 |
| 遗忘 | **只列不减** | `toolbox_decay` 默认只列候选。`soften` 需要显式 `confirm`。自动删除被认为代价过大（一条「没被召回」可能只是还没遇到场景）。 |
| 错误隔离 · systemPrompt onReady | **未修**（没有 index.js 权限） | `lib/index.js` 513–516 的 memory 规则段没有自己的 try/catch，只靠 498–680 的外层 try；它抛错会跳到 678 行的 catch，让 532 行起的 zh 段（含监控、请求探针）与 635 行起的 armor 段整段不注册。建议补丁：把 `on("memory") !== false` 块包成与 zh 段同形的 try/catch（行号以 2026-12-15 00:40 工作副本为准；补丁原文见交付报告）。 |
| 错误隔离 · tools onReady | **未修**（没有 index.js 权限） | `buildToolDefinitions`（现 825–828 行）一次装配 5 个模块的 21 个工具，任一模块的工厂抛错 → 全部工具都不注册，同回调里的 `mountToolsResult(tctx, ...)`（现 864 行）也不挂。建议在 `lib/tools/index.js` 里按 `create*Tools` 逐个 try/catch，失败只丢该模块的工具。 |
| 错误隔离 · 适配器静默吞错 | **未修**（只报告） | 5 个 `host/services/*.js` 的 `try { h.onReady(...) } catch {}` 让 onReady 异常完全没有日志：隔离成立，但故障不可诊断。建议在 catch 里 `ctx.logger?.warn?.(...)`。 |
| 钩子声明的显式接线 | 可选 | 现在靠「`createClaimLedger()` 记当前台账 + `safeClaim` 兜底」，**不改 index.js 也能落账**（实测全开 75 条：5 段 + 21 工具 + 25 路由 + 5 钩子 + 19 数据文件）。若想显式，5 处 `mount*(ctx, {...})` 可加第三参 `claims`（`safeClaim` 会优先用它）。 |
| 钩子重复检测接入门禁 | **未接** | `findDuplicateHookOwners()` 已有单测；`scripts/check-plugin-isolation.mjs` 还没调用它（脚本由 lead 统一改）。 |
| 数据文件名单的自动校验 | **未做** | `DATA_FILE_OWNERS` 靠人工维护：新增 dataDir 文件若忘登记，没有门禁能发现。建议以后把代码里 `path.join(dataDir, "…")` 的字面量与表对账。 |

## 六、2026-12-14 审查修复记录

| 问题 | 根因 | 修法 |
|---|---|---|
| **会话卡死**（全局，所有会话一起卡） | `findSessionFile` 对最多 6 个候选调 `buildTurnIndex`，而它**全量解压**（33MB → 上百 MB 字符串），`step()` 是同步函数 → 阻塞事件循环 | 改用纯元数据启发式（mtime + size），零解压。耗时从「数秒~数十秒」降到 **16ms** |
| 上下文数字恒为 0 | ① `sessionsRoot` 依赖 `process.env.USERPROFILE`（Electron env 不完整）② `readLatestUsage` 只读尾部 256KB，尾部堆满工具输出时找不到 usage | ① `os.homedir()` 兜底 ② 尾部逐步扩大（256KB→32MB，找到就停）。实测读到 **240776** |
| 自动注入的记忆「不算被使用」 | `markUsed` 只被 `toolbox_recall` 调用，主通道（每轮自动注入）从不记录 → 反被列为遗忘候选 | 注入后对 `pack.items` 调 `markUsed` |
| `salience` 三方争抢无仲裁 | 三个写入方没有优先级，人手动设的值会被悄悄覆盖 | 加 `salienceSource` 字段 + 仲裁规则（第三节） |
| 检查工具自身算错字段数 | `check-doc-consistency` 里 `indexOf("\\n}")` 双重转义永远找不到 → 兜底截 4000 字符 → 少算 2 个字段（26 数成 24），逼着 README 写错 | 修转义 + 兜底扩到 8000 |

## 七、一条贯穿原则

> **闭环 = 字段 + 写入点 + 写入点覆盖主路径。**
>
> 三个条件缺一个，功能就等于不存在：
> - 缺字段 → 无从记录；
> - 缺写入点 → 字段永远是默认值；
> - **写入点不覆盖主路径 → 最常用那条路上永远是默认值**（`useCount` 就是这么坏掉的）。

