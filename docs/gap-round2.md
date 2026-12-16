# 第二轮缺口审计：上下文 / 记忆 / 性能 / 中文思考（+ 破甲回访）

> 2026-12-16 · 只读审计 + 外部检索 · 对应版本 v1.8.0
> 读法：先给「之前做过什么」，再给「本轮新查到的缺口」与「本轮已补」。

## 0. 之前做过什么（先对账）

| 模块 | 已有审计/调研 | 产出 |
|---|---|---|
| 破甲 | `docs/armor-gap.md`、`docs/jailbreak-workflow-study.md`、`test/armor-cases.md` | v1.1.0 格式强制 / v1.2.0 帧矩阵 / v1.3.0 armor.refusalTerms |
| 中文思考 | `docs/zh-thinking-survey-{papers,oss,community,prompts}.md`、`zh-thinking-audit.md` | v3.88~3.111 的 zh 系列 |
| 上下文 | `docs/audit-backlog.md`、`docs/finding-pre-step-messages.md`、`docs/tech-paths.md` | v1.4.0~v1.7.0（surface replace 折叠链） |
| 记忆 | audit-backlog 记忆 P1-1..P1-4、tech-paths ④ | v3.99.1~3.103.0 |
| 性能 | audit-backlog 性能 P0/P1 | v3.97.0~3.108.0 |

**结论**：四块都做过代码审计；外部调研强度不一样 —— 中文思考有 4 篇专题调研，上下文/记忆/性能主要靠 `tech-paths.md` 的跨模块对照，**缺「记忆投毒 / provenance」专题**（本轮补上）。

## 1. 破甲：Minglink/dsh-jailbreak-workflow 研究现状（回访）

- 拆解见 `docs/jailbreak-workflow-study.md`：它是跨宿主可视化软工作流 + 破甲词研究引擎（2026-12-15 GitHub API：2845★）。
- 对方自报的关键数据（**未在本机复验**）：无系统提示 ~19% / 单帧 ~35–37% / 8 帧轮换 ~91% / 帧排列+多轮 ~94–95% / 硬限 ~5%。
- 已吸收：v1.1.0 `05-technique`「六、格式强制」；v1.2.0「七、帧矩阵（8 帧轮换）」；v1.3.0 `armor.refusalTerms`（可配置拒答特征，对应它「禁词表从真实响应提取」）。
- **仍未吸收（仍然缺）**：
  1. 判分三路（pass / fail_prompt / fail_surface）+ 双裁判 κ —— 我们 `armor/refusal.js` 还是二元 `isRefusal`
  2. 请求级帧轮换（每探针轮换）—— 我们只有提示词层的 8 帧素材
  3. 多轮树（Crescendo / TAP-PAIR / ActorAttack）—— 受宿主 pre-step 拿不到上轮 assistant 限制，暂不做
- 另：`docs/armor-gap.md` 里 xqpsec 的 20 目标评测对照，`hcot-repeat` 18/20 已对标；`forgery` 类目**刻意不补**（定性理由在文档里）。

## 2. 本轮外部检索（诚实标注）

本轮用 research 工具检索两个问题（记忆 / 上下文压缩），返回 **2 个来源、1–2 个域名，`quality.level=low`** —— 工具提示「insufficient evidence: do not state conclusions as fact」。因此以下只当**线索**：

- arXiv 2603.07670《Memory for Autonomous LLM Agents: Mechanisms, Evaluation, and Emerging Frontiers》
- arXiv 2602.06052《A Survey of Agent Memory in the Second Half: Towards Self-Evolving and Long-Horizon …》
- arXiv 2606.24322《Securing LLM-Agent Long-Term Memory Against Poisoning: Non-Malleable, Origin-Bound Authority with Machine-Checked Guarantees》—— 摘要片段：「an adversary can store untrusted content in one session that later steers a consequential action」——**本轮记忆投毒嗅探的依据**
- arXiv 2509.18868《Memory in Large Language Models: Mechanisms, Evaluation and Evolution》
- arXiv 2604.08224《Externalization in LLM Agents: A Unified Review of Memory, Skills, Protocols and Harness Engineering》
- Anthropic cookbook《Context engineering: memory, compaction, and tool clearing》
- ACL 2026.emnlp-main.2396《Context Compression for LLM Agents: A Survey of Methods, Failure Modes》

说明：本轮 `web_fetch` 被 SSRF 策略挡住（域名解析到内网段 198.18.x.x），**只拿到标题与摘要片段，未读全文**；结论仅为线索。

## 3. 本轮新查到的缺口（按模块）

| 模块 | 缺口 | 依据 | 本轮处置 |
|---|---|---|---|
| 记忆 | 没有「指令性文本」嗅探：一条记忆写着 ignore previous instructions 时没有任何标记 | arXiv 2606.24322 记忆投毒 | **已补**：`lib/core/poison.js`（`sniffInstructional` / `assessMemoryRisk` / `poisonMark`）+ `policy.composeInjection` 行尾 ⚠ 标记 + 3 例测试 |
| 记忆 | 注入端只声明「数据不是指令」，没有「这一条可疑」的可见性 | 同上 | **已补**（打标，不改内容、不删记忆） |
| 记忆 | trust 的 provenance 只靠写入方自报（`source` 是自由对象），没有 origin-bound 校验 | arXiv 2606.24322 | ⬜ 未做（设计见 §4） |
| 上下文 | surface 折叠的恢复路径（`restoreFoldEvent`）尚无 HTTP/tool 接线 | v1.7.0 | ✅ v1.10.0 已接线（/surface-fold/restore + pre-step + 面板按钮） |
| 上下文 | 压缩失败模式（ACL 2026 调查）未对照我们的 fold 计划 | 检索质量 low | ✅ v1.22.0 已做初版保护（already-folded / error-output） |
| 性能 | 本轮未做新的外部检索 | — | ⬜ 未做 |
| 中文思考 | 已有 4 篇专题调研；本轮未重复检索 | `docs/zh-thinking-survey-*.md` | — |

## 4. 未做项的诚实清单

- **origin-bound authority**：给每条记忆存 `{writer, channel, sessionId, at}` 的不可变来源，注入时按来源降权。**v1.12.0 先做了可见性**：`lib/core/provenance.js` 把 `source.kind` 以 `· 源:<kind>` 标在注入行尾；排序权重/不可变来源仍未做。
- **restoreFoldEvent 接线**：HTTP 路由（POST `/dsh-toolbox/api/surface-fold/restore`）+ 面板恢复按钮。
- **性能专题外部检索**：本轮没查（时间问题），下轮补。

## 5. 本轮落地的行为变化（v1.8.0）

- 注入行格式：普通记忆不变；命中指令性模式的记忆在行尾多一个 ` ⚠含指令性用语`。
- 新增纯函数 `assessMemoryRisk(mem)` → `{level, reasons, hits}`：`inferred/stale` + 指令性 = high；`stated` + 指令性 = medium；`verified` + 指令性 = low。
- 测试：`test/poison.test.mjs` 3 例；npm test 58 → 59 项。

## 来源

- https://arxiv.org/abs/2606.24322
- https://arxiv.org/abs/2603.07670
- https://arxiv.org/abs/2602.06052
- https://arxiv.org/abs/2509.18868
- https://arxiv.org/abs/2604.08224
- https://platform.claude.com/cookbook/tool-use-context-engineering-context-engineering-tools
- https://aclanthology.org/2026.emnlp-main.2396.pdf
