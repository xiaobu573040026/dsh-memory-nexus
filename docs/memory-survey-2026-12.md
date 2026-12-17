# 上下文 / 记忆 2026 文献调研（v1.53.0）

> 2026-12-17 · 目标②「上下文+记忆：检索并消化新技术文献，形成可落地改进」。
> 检索方式：research（多源）+ scholar 检索（arxiv/OpenAlex）。
> 诚实边界：**本轮只读了 arXiv 摘要页（abstract）**，未读全文；结论为线索级，数字均为对方自报，未在本机复验。

## 1. 本轮来源

| 编号 | 文献 / 来源 | 链接 | 类型 |
|---|---|---|---|
| S1 | The Epistemics of Agent Memory: Measuring, and Governing, the Consolidation Decision in Long-Horizon LLM Agents | [arXiv 2609.33013](https://arxiv.org/abs/2609.33013) | 论文（巩固决策的测量与治理） |
| S2 | A Survey of Agent Memory in the Second Half: Towards Self-Evolving and Long-Horizon Agents | [arXiv 2602.06052](https://arxiv.org/abs/2602.06052) | 综述 |
| S3 | Memory for Autonomous LLM Agents: Mechanisms, Evaluation, and Emerging Frontiers | [arXiv 2603.07670](https://arxiv.org/abs/2603.07670) | 综述 |
| S4 | Human-Inspired Memory Architecture for LLM Agents | [arXiv 2605.08538](https://arxiv.org/abs/2605.08538) | 论文（六认知机制 + 实测） |
| S5 | CompactionRL: Reinforcement Learning with Context Compaction for Long-Horizon Agents | [arXiv 2607.05378](https://arxiv.org/abs/2607.05378) | 论文（训练期压缩） |
| S6 | From Recall to Forgetting: Benchmarking Long-Term Memory for Personalized Agents | [ACL 2026 Findings](https://doi.org/10.18653/v1/2026.findings-acl.1337) | 基准（已在 `decay.js` 引用） |
| S7 | When Does Context Compaction Pay in Long-Horizon Agents? | [RS preprint](https://doi.org/10.21203/rs.3.rs-11487641/v2) | 论文（压缩何时划算，仅题录） |
| S8 | Context Compaction for Long-Horizon LLM Agents: A Survey | [Zenodo](https://doi.org/10.5281/zenodo.23248703) | 综述（仅题录） |

## 2. 各篇要点（摘要级）

### S1 巩固决策的「测量」与「治理」
- 四阶段研究；核心转折：从「记住多少」转向「**巩固决策好不好**」，再转向「这些决策可不可信」。
- Phase 2：在 token 预算下学习「何时把经验提升、提升到哪一级抽象层」；报告 +22.7% 任务成功与 7× 压缩；同时暴露两类失败：**degenerate-forgetting**（退化式遗忘）与 **λ-prevalence coupling**（阈值随流行度漂移）。
- Phase 3：ConsolidationBench —— by-construction 的 oracle 基准，三轴评分；指出检索系统能记住信息却在「跨层迁移」上得零分。
- Phase 4：「governed consolidation」= 巩固决策包裹 **poison-resistance、reversibility、auditability** + quality gate；治理与质量分数统计上可区分（r²=0.43）。

### S2 综述：第二半场 = 自演化 + 长程
- 记忆三维：substrate（参数/外存）、cognitive mechanism（sensory/working/episodic/semantic/procedural）、subject（user-centric / agent-centric）。
- 短期记忆门控「感知到什么、抽象成什么」，长期记忆把它们固化成可复用知识/技能 —— 自演化闭环。

### S3 综述：write–manage–read 环
- 三维分类：temporal scope / representational substrate / control policy。
- 五机制族：context-resident compression、retrieval-augmented stores、reflective self-improvement、hierarchical virtual context、policy-learned management。

### S4 生物学启发六机制 + 实测
- 六机制：sleep-phase consolidation、interference-based forgetting、engram maturation、**reconsolidation upon retrieval**、entity knowledge graphs、hybrid multi-cue retrieval。
- 实测（对方自报）：dedup-based consolidation 在 13K issues 数据集达 97.2% retention precision、58% 存储缩减；LongMemEval 200K token 预算下与 raw retrieval 相当（70.1% vs 71.2%，95% CI 重叠）；S-tier（50 sessions）上 dedup consolidation 给偏好回忆 +13.3pp。

### S5 CompactionRL（训练期压缩）
- 把 context compaction 纳入 RL 训练（联合任务执行 + 摘要生成）；GLM-4.5-Air 在 SWE-bench Verified 66.4%、Terminal-Bench 2.0 26.2%。
- **不适用本插件**：我们不训练模型，只做宿主侧注入与折叠 —— 只取「压缩前后要一起评估」的评测思路。

## 3. 对照我们的机制（已核实代码）

| 文献机制 | 我们现状 | 判定 / 本轮处置 |
|---|---|---|
| reconsolidation upon retrieval（S4） | `markUsed` 只写 `lastUsedAt`/`useCount`；salience 从不为「被检索/使用」调整 | **本轮补**：非 manual 的 salience 每次 markUsed +0.02（上限 0.85），`salienceSource` 记 `use`；manual 不被覆盖 |
| sleep-phase consolidation（S4/S2） | `distill.js` L0→L1→L2→L3 + `decay.js` 候选列表 | 已有（不自动删，交人判断） |
| interference-based forgetting（S4） | `dedup.js` 近重复合并 + `conflict.js` 矛盾标注 | 部分：**没有「同主题高相似旧记忆被干扰降权」** |
| engram maturation（S4） | 无 maturity 概念（有 useCount/salience/lastUsedAt） | 未做（候选） |
| entity knowledge graphs（S4） | `entity.js` + `graph.js` + graphHops 扩散 | 已有 |
| hybrid multi-cue retrieval（S4） | BM25 + 向量槽 + 实体 + 图扩散 + 时间衰减 + RRF/weighted | 已有 |
| 巩固决策质量度量 / ConsolidationBench（S1） | 无集中度量（有 audit / 证据链） | 未做（候选） |
| governed consolidation：poison-resistance / reversibility / auditability（S1） | `provenance.js` / `poison.js` / audit.jsonl / 折叠归档可恢复 | 部分 |
| context compaction 收益判据（S7/S8 题录） | `fold-plan.js` + fold-target 门控 + metrics 折叠统计 | 部分（未读全文，待读） |
| 训练期压缩 CompactionRL（S5） | 不适用 | 明确不做 |

## 4. 可落地清单

| # | 改进 | 依据 | 状态 |
|---|---|---|---|
| 1 | **检索再巩固**：`markUsed` 对非 manual 的 salience 微增（+0.02/次，cap 0.85，source=use）；manual 受保护 | S4 | ✅ **v1.53.0 已做**（`test/memory-reconsolidation.test.mjs` 4 例） |
| 2 | engram maturation：派生 maturity 等级（基于 useCount/年龄）| S4 | ✅ **v1.55.0 已做**（`maturityOf` + /state + 记忆页）；**v1.60.0 已接入排序**（recall 对 mature +0.05，只加不减） |
| 3 | 干扰式遗忘：同主题高相似但不重复的旧记忆在 decay 候选中标「被干扰」 | S4 | ✅ **v1.56.0 已做**（`findDecayCandidates` → `interference={by,sim}`，idfSim≥0.25） |
| 4 | 巩固质量门禁：合并/蒸馏前检查证据、来源、可回退性（governed consolidation） | S1 | ✅ **v1.57.0 已做**（`buildScenes` poison/可信门禁 + `created.refused`） |
| 5 | 折叠收益判据：fold 前算「节省 token vs 摘要成本」，收益不足不折 | S7/S8 | ✅ **v1.58.0 已做**（`foldToolResultEvent` → `low-gain`，savedChars < minSaving 默认 200） |
| 6 | λ-prevalence 防护：decay 阈值随新主题流行度自适应 | S1 | ✅ **v1.59.0 已做**（`minPrevalence` 默认 1 + `lowPrevalenceMinAge` 默认 30；`stats.skippedLowPrevalence`） |

## 5. 本轮落地说明（v1.53.0）

- 改动：`lib/core/memory.js`
  - `SALIENCE_SOURCES` 新增 `use`。
  - `markUsed`：非 `manual` 且 salience < 0.85 时 `salience += 0.02`（cap 0.85）、`salienceSource = "use"`；`useCount`/`lastUsedAt` 原语义不变。
- 反证条件：若实测发现「salience 微增」让老旧/无关记忆挤掉相关候选（排序回归），则回退该段并改由 `useCount` 单独承担。
- 测试：`test/memory-reconsolidation.test.mjs`（4 例）。

## 6. 来源说明

- 以上 S1–S8 链接见第 1 节表格；数字均来自各自摘要，未复验。
- 检索工具：`research`（多源）与 `scholar`（arxiv / OpenAlex）；全文抓取未成功（PDF 通道不可用），只完成摘要级阅读。
