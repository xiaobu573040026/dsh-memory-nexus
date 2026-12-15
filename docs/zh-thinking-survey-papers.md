# 中文思考 · 文献调研（zh-thinking survey papers）

> 2026-12-15 · 文献调研，只读调研，不改代码。
> 范围：中文 vs 英文 thinking 的 token 成本与质量差、language-of-thought、CoT 语言选择、language mixing / language consistency reward。
> 方法：arXiv / ACL Anthology / Semantic Scholar / 网页检索，核对摘要与 HTML 片段；**本调研没有跑实验**。
> 结论边界：多数实验基于 2024–2025 年模型（DeepSeek-R1-Distill、Qwen2.5 等）；中文在文献中属于高资源 / hub 语言，别把低资源语言的结论直接套到中文上。

## 0. 三句话

1. 「强制用中文 / 用户语言思考」不是免费的：同行评审的实证显示它提升可读性与可监督性，但**降低答案准确率**（2505.22888）。
2. 中文不是低资源语言，而是 **hub 语言**：用中文或英文推理在数学 / 知识任务上通常不差（2505.17407）；真正的代价出现在把推理语言强制成低资源语言、或在长链数学上（2508.14828）。
3. 「中文思考更省 token」是社区说法，已有初步实证反驳；token 成本依模型 tokenizer 而异（2604.14210、TokLens）。

## 1. 证据分级（本文每条都标）

| 级别 | 含义 |
|---|---|
| A · 同行评议 | ACL / EMNLP / ICLR 等正式收录 |
| B · 预印本 / 技术报告 | arXiv、厂商技术报告；未同行评议 |
| C · 社区实测 | 博客、仓库自测；无同行评议 |
| D · 社区猜测 | 无公开证据，或已有反证 |

## 2. 文献（每条：标题 / 链接 / 年份 / 一句话结论 / 对我们的启示）

### 主题 A：强制中文（用户语言）思考的代价

#### A1. When Models Reason in Your Language: Controlling Thinking Language Comes at the Cost of Accuracy

- 链接：https://arxiv.org/abs/2505.22888 （EMNLP 2025 Findings，ACL Anthology 2025.findings-emnlp.1103）
- 年份：2025
- 级别：A
- 一句话结论：用提示词（prompt hacking）让模型用用户语言思考，会显著提高「思考语言匹配率」与可读性，但同一批模型上的**答案准确率下降**；只用 100 条样本做定向后训练能缓解这个错配，但仍有残留。
- 数字片段（论文表格，转引摘要）：1.5B 模型上 AIME 语言匹配 49.0→86.6%，准确率 4.8→2.7%；GPQA 准确率 10.5→6.9%；MGSM 准确率 28.6→21.8%。
- 对我们的启示：DSH 插件工具箱若做「强制中文思考」，必须把它写成**取舍**而不是「提升质量」；enforce / monitor + 熔断开关的设计是对的，文案不要写「无损」；长期想两全，论文给的路径是**小规模定向后训练**，不是提示词能解决的。

#### A2. Language Matters: How Do Multilingual Input and Reasoning Paths Affect Large Reasoning Models?

- 链接：https://arxiv.org/abs/2505.17407
- 年份：2025
- 级别：B
- 一句话结论：在枢纽语言（**英语与中文**）里推理，数学与知识类任务准确率可提升最多 **26.8%**；反过来，强制模型用母语（多数为非 hub 语言）推理会退化，尤其在小模型上（DeepSeek-R1-Distill-Llama-8B 上英文比母语平均高 26.8%）。
- 对我们的启示：中文本身是 hub 语言——**中文用户「用中文思考」的立足点比「所有语言都强制母语思考」稳得多**；但这是「推理语言选择」的实验，不等于「强制中文 vs 允许英文」无损。可用于支撑「中文思考不该被当成低资源语言那样一刀切」的说法。

#### A3. Long Chain-of-Thought Reasoning Across Languages

- 链接：https://arxiv.org/abs/2508.14828
- 年份：2025（v3 2026-03）
- 级别：B
- 一句话结论：随模型规模增大，**En-CoT**（英文推理）变强，但 **Target-CoT**（目标语言推理）落后，且数学这类长链任务差距更大；不过用目标语言数据微调可以反超英文基线（论文报告用约 1/20 的数据）。
- 对我们的启示：不能假定「中文思考与英文等价」；若要稳定中文思考，训练侧（目标语言 SFT / 语言一致性奖励）比提示词有效得多；长链数学场景要尤其小心。

#### A4. A Comprehensive Evaluation of Multilingual Chain-of-Thought Reasoning: Performance, Consistency, and Faithfulness Across Languages

- 链接：https://arxiv.org/abs/2510.09555 （EACL 2026 Findings）
- 年份：2025
- 级别：A
- 一句话结论：大推理模型在推理时有**强语言偏好**，思考语言不同性能差异显著；标准提示下的显式语言指令经常失败，模型默认用英语（低资源语言尤甚）；跨语言思维链的忠实度也存疑。
- 对我们的启示：**单靠 system prompt 一句「请用中文思考」不可靠**——需要流上拦截 / 兜底与诊断（这也与插件的实测「首句是强预测因子」一致）。

### 主题 B：language mixing / language consistency reward

#### B1. The Impact of Language Mixing on Bilingual LLM Reasoning

- 链接：https://arxiv.org/abs/2507.15849 （EMNLP 2025 main；ACL Anthology 2025.emnlp-main.1654）
- 年份：2025
- 级别：A
- 一句话结论：RLVR 训练会触发语言混合；双语模型绝大多数混合是**切到英文**，且随题目难度上升；**抑制 DeepSeek-R1 的语言混合反而降低准确率**——语言混合是策略性推理行为，不只是「不听话」。
- 对我们的启示：把中英夹杂一律当成「不听话」整段丢弃重采样，可能损伤推理；应区分「整段英文主导」与「中文思路里夹杂英文术语」，后者要放行（现有 FULL_HAN_GUARD=200 正是这个方向）。

#### B2. DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning

- 链接：https://arxiv.org/abs/2501.12948
- 年份：2025
- 级别：B（厂商技术报告；后发表于 Nature）
- 一句话结论：论文观察到 CoT 存在语言混合，于是引入 **language consistency reward**（目标语言词占 CoT 的比例）；官方附录消融说这会**轻微降低部分 benchmark 表现**，但为了人类可读性 / 产品体验仍然采用。
- 对我们的启示：连官方加「语言一致性奖励」都承认有轻微性能代价——可读性与准确率的权衡真实存在，不是评测噪声；我们的文档/文案应如实标注这个 trade-off。

#### B3. Think Natively: Unlocking Multilingual Reasoning with Consistency-Enhanced Reinforcement Learning

- 链接：https://arxiv.org/abs/2510.07300 （ACL 2026）
- 年份：2025（ACL 2026）
- 级别：A
- 一句话结论：用 **Language Consistency reward + Cross-lingual Thinking Alignment reward** 做 RL（GRPO），让非英语输入下的思考与回答都保持输入语言，并提升多语言推理。
- 对我们的启示：这是「中文思考」在**训练侧**的可行路线（奖励而非提示词）；插件层做不了这件事，但可以作为「若未来有机会微调模型」的参考。

#### B4. Hidden Language Consistency Phenomena in Reasoning LLMs

- 链接：https://arxiv.org/abs/2608.08447
- 年份：2026
- 级别：B
- 一句话结论：多语言推理模型通常只按最终答案对不对来评估，**不检查思考与回答是否保持预期语言**；这种遗漏掩盖了随任务难度出现的语言一致性行为。
- 对我们的启示：评估中文思考不能只看答案准确率，还要单独统计「思考语言一致率」与「回答语言一致率」（插件已有语言判据，正好能提供这两项指标）。

### 主题 C：language-of-thought 与 CoT 语言选择

#### C1. Language of Thought Shapes Output Diversity in Large Language Models

- 链接：https://arxiv.org/abs/2601.11227 （ACL 2026 long，ACL Anthology 2026.acl-long.628）
- 年份：2026
- 级别：A
- 一句话结论：控制模型思考时用的语言（**language of thought**）是输出多样性的一个**结构化来源**；论文比较了多语言思考下的「单语言采样」与「混合语言采样」，发现思考语言会影响输出的多样性。
- 对我们的启示：固定中文思考可能让输出多样性收窄——如果任务要多样性，混合语言采样可能是更好的选择；这一点值得写进「已知代价」而非只讲可读性收益。

#### C2. The Semantic Hub Hypothesis: Language Models Share Semantic Representations Across Languages and Modalities

- 链接：https://arxiv.org/abs/2411.04986
- 年份：2024
- 级别：B
- 一句话结论：语言模型跨语言 / 跨模态学习一个**共享语义表征空间**，通常由枢纽语言（常见为英语）主导。
- 对我们的启示：为「英语推理强、▲中文也是 hub」提供机制解释；也解释为何强制换语言会让推理动态变化——这是共享表征与表层语言之间的错配。

#### C3. What Does Post-Training Change in Multilingual Reasoning?

- 链接：https://arxiv.org/abs/2609.37104
- 年份：2026
- 级别：B
- 一句话结论：后训练会改变多语言推理的失败模式；「能解出题但无法用用户语言给出完整解答」会从性能差异变成**可达性壁垒**，需要按训练阶段定位瓶颈。
- 对我们的启示：若未来在训练侧修中文思考，要先分清瓶颈在「思考语言」还是「回答语言」；不要只报单一准确率。

#### C4. SwitchXL-Think: Pick Any Language of Thought: A Cold-Start Recipe for Switchable Reasoning Languages in LLMs

- 链接：https://arxiv.org/abs/2612.15396
- 年份：2026
- 级别：B
- 一句话结论：只需要 4,000 个并行 prompt × 5 种提示语言 × 5 种推理语言（约 10 万条）微调 3B / 7B 模型，就能让模型按需切换「思考语言」。
- 对我们的启示：切换思考语言是**可以用少量数据学到**的能力——提示词只是最便宜的闸门；这为「插件之外的长线方案」提供了低成本冷启动配方。

### 主题 D：中文 vs 英文的 token 成本

#### D1. Chinese Language Is Not More Efficient Than English in Vibe Coding: A Preliminary Study on Token Cost and Problem-Solving Rate

- 链接：https://arxiv.org/abs/2604.14210
- 年份：2026
- 级别：B（初步研究；作者自述模型数与 benchmark 范围有限）
- 一句话结论：社区流传的「中文 prompt 比英文省 40% token」**不成立**：token 成本因模型而异（MiniMax-2.7 上中文 1.28 倍；GLM-5 上中文反而略少），且中文 prompt 的解题成功率**普遍更低**。
- 对我们的启示：不要用「省 token」当强制中文或点赞中文的理由；成本必须用自家模型的 tokenizer 实测（也需要注意 reasoning token 与输出 token 分开算）。

#### D2. TokLens: A Multilingual Lens on Tokenizer Quality for LLMs

- 链接：https://aclanthology.org/2026.acl-srw.18/
- 年份：2026（ACL 2026 SRW）
- 级别：A
- 一句话结论：跨语言的 tokenizer 质量差异很大：英语约 4.3–5.2 字符 / token，而**中文在多数 tokenizer 上 characters-per-token 低于 1.0**（平均每个汉字超过 1 个 token）。
- 对我们的启示：按字符数计，中文通常比英文更费 token；「中文比英文省 token」的直觉很可能来自「一汉字=一意思」的误判，而不是实测。

### 主题 E：语言控制的机制与边界

#### E1. LINGUAMAP: Which Layers of LLMs Speak Your Language

- 链接：https://proceedings.iclr.cc/paper_files/paper/2026/file/00295cede6e1600d344b5cd6d9fd4640-Paper-Conference.pdf
- 年份：2026（ICLR 2026）
- 级别：A
- 一句话结论：语言一致性/任务性能随层与提示类型变化；在代码切换（code-switched）提示下语言一致性会崩塌（如 Qwen3-32B 只有 6–11%）。
- 对我们的启示：语言控制是脆弱的、逐层的；一次提示或单点规则不可能保证全程中文——需要流上持续判定（与插件思路一致）。

#### E2. Cross-lingual Collapse: How Language-Centric Foundation Models Shape Reasoning in Large Language Models（v3 改名：When Verifiable Rewards Switch the Language: Cross-lingual Collapse in Chain-of-Thought）

- 链接：https://arxiv.org/abs/2506.05850
- 年份：2025（v1 2025-06；v3 2026-02）
- 级别：B
- 一句话结论：在 RLVR 训练中系统研究「跨语言崩塌」——以语言为中心的基座模型在可验证奖励下会改变推理语言，并出现性能-保真度取舍（据摘要片段）。
- 对我们的启示：任何奖励 / 强制语言信号都可能产生副作用；如果做训练侧的中文思考，必须监控跨语言的能力崩塌，而不只看目标语言的百分比。

## 3. 明确只是社区猜测 / 无证据（与文献分开）

| 说法 | 状态 | 依据 |
|---|---|---|
| 「中文思考比英文省 40% token」 | **社区说法，已被初步实证反驳** | 2604.14210：token 成本模型相关，且中文成功率更低；TokLens：中文 CPT<1.0 |
| 「在 system prompt 里加一句『用中文思考』就稳定生效」 | 社区经验；**无系统实证**，且与反证一致 | 2505.22888 说标准提示下模型普遍难以遵从指定思考语言；2510.09555 说显式指令常失败 |
| 「强制中文思考能提升质量 / 更懂中文」 | **无证据** | 未见受控支持；2505.22888、2508.14828、2501.12948 显示准确率代价或能力差距 |
| 「language consistency reward 会提升推理能力」 | **无证据**；已有轻微负面证据 | 2501.12948 附录消融：轻微降低部分 benchmark 表现 |
| 「模型内部一定在用英语思考（language-of-thought 的强说法）」 | **无直接证据** | 只能从行为推断；2411.04986 的支持的是「共享语义空间」而非「内部语言可被读成英语」 |
| 「中文是低资源语言，所以中文思考必然更差」 | **不对** | 2505.17407：中文是 hub 语言；2508.14828 的落后是 Target-CoT 相对 En-CoT，不等于中文劣于英文 |
| 「语言混合只是不听话，干掉就好」 | **已被反证** | 2507.15849：抑制 DeepSeek-R1 的语言混合会降低准确率，混合是策略性行为 |

## 4. Top 5 可落地结论

1. **把「强制中文思考」定位为可读性 / 可监督性优先的取舍功能**，默认保留开关（enforce / monitor）与失败熔断，不对外承诺「准确率不降」。依据：2505.22888（准确率下降）、2508.14828（Target-CoT 落后）、2501.12948（官方承认轻微代价）。
2. **闸门只拦「整段英文主导」的开头，不要拦「中文思路 + 英文术语」**。依据：2507.15849（语言混合有推理价值）；现有设计（probeChars=256、FULL_HAN_GUARD=200、fail-open）与文献方向一致，不要顺手调阈值。
3. **上线前做固定 A/B**：中文强制 vs 允许英文，同一套中文任务（MMLU 中文子集 / CMMLU / MATH-500 / MGSM），同时报准确率、思考语言匹配率、token 数、延迟；不要只报「首句中文率」。依据：2505.22888 的 Match↑/Acc↓ 同时报告才是正确口径；2608.08447 指出只看答案会漏掉语言一致性失效。
4. **想无损，走训练侧而不是提示词**：目标语言数据 SFT（2508.14828 报告用约 1/20 数据反超英文基线）、language consistency + cross-lingual alignment 的 RL（2510.07300）、少量并行数据冷启动（2612.15396）、100 条定向后训练（2505.22888）。插件层只能做闸门，补不了模型能力。
5. **营销口径改用可核实的事实**：不要去讲「中文更省 token」（2604.14210 已反证）或「中文更聪明」（无证据）；可以讲的是「可读、可审、可开关」，以及「中文本身是 hub 语言，中文思考的代价小于低资源语言」（2505.17407）。

## 5. 还没搞清楚的 / 本调研的边界

- 本调研没有做任何实验；以上结论全部来自公开文献与摘要片段，不是本机实测。
- 多数实验对象是 2024–2025 年模型（DeepSeek-R1-Distill、Qwen2.5 等）；2026 年的新模型（Qwen3 等）是否仍成立未知。
- 2505.17407 的 26.8% 是「hub 语言 vs 非 hub 母语」的对比数字，不是「中文 vs 英文」的直接对比。
- 部分结论来自检索摘要 / HTML 片段（尤其 2505.22888 的表格数字、2604.14210 的结论）；正式引用前应复读原文。
- 关于「中文思考 vs 英文思考」在**智能体工具调用 / 代码任务**上的影响，目前没找到直接的高质量论文（2604.14210 是 vibe coding 的初步研究，样本有限）——这是空白，别当成已证明。
- 「language-of-thought」在认知科学里的原义（Fodor 假说）没有纳入；本文只覆盖 LLM 推理语言这一层。

## 6. 参考链接汇总

- 2505.22888 — https://arxiv.org/abs/2505.22888
- 2505.17407 — https://arxiv.org/abs/2505.17407
- 2508.14828 — https://arxiv.org/abs/2508.14828
- 2510.09555 — https://arxiv.org/abs/2510.09555
- 2507.15849 — https://arxiv.org/abs/2507.15849
- 2501.12948 — https://arxiv.org/abs/2501.12948
- 2510.07300 — https://arxiv.org/abs/2510.07300
- 2608.08447 — https://arxiv.org/abs/2608.08447
- 2601.11227 — https://arxiv.org/abs/2601.11227
- 2411.04986 — https://arxiv.org/abs/2411.04986
- 2609.37104 — https://arxiv.org/abs/2609.37104
- 2612.15396 — https://arxiv.org/abs/2612.15396
- 2604.14210 — https://arxiv.org/abs/2604.14210
- TokLens — https://aclanthology.org/2026.acl-srw.18/
- LINGUAMAP — https://proceedings.iclr.cc/paper_files/paper/2026/file/00295cede6e1600d344b5cd6d9fd4640-Paper-Conference.pdf
- 2506.05850 — https://arxiv.org/abs/2506.05850
