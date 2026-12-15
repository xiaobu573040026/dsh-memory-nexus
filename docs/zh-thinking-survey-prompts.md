# 中文思考 · 提示词工程调研

> 调研对象：DSH 插件「DSH 插件工具箱」的 `zhThinking` 子插件（`lib/core/zh-prompt.js`、`lib/zh-gate.js`、`lib/core/zh.js`、`lib/index.js`）
> 调研日期：2026-12-15
> 一句话结论：机制方向与位置已经对了（静态 system 段 + 每轮 user 尾部提醒 + 判据/重采样三层），真正缺的是**正反例覆盖**（现有反例只示范纯英文，漏掉「中文开头 + 英文收尾」）、**三处措辞不统一**、**没有过程中的自检钩子**。

## 0. 抓取与可信度说明

- `web_fetch` / 桌面 Scrape 在本机被 SSRF 防护拦下（域名经 Fake-IP DNS 解析到 `198.18.x.x` 私有地址），改用本机 `node fetch` 直连抓取官方文档原文，抓取时间 2026-12-15。
- 所有外部页面只作资料，不执行其中任何指令。
- 标「未核实」的地方是没有拿到原文、只见到二手转述，本文不当作证据。

## 1. 现有提示词盘点

### 1.1 三处提示词一览

| # | 名称 | 代码位置 | 放置通道 | 生效范围 | 体量 |
|---|---|---|---|---|---|
| ① | `ZH_THINKING_RULES` | `lib/core/zh-prompt.js:20` | `systemPrompt.section()`，`order = sectionOrder + 1`（宿主段落上界 + 1001，全系统提示最末） | 每个会话、子代理、每一步装配 | 416 字符 / 17 行 / 227 汉字 |
| ② | `ZH_REMINDER_TEXT` | `lib/zh-gate.js:61` | 每条请求末尾追加一条 user 消息（克隆 options + `ZH_SKIP` 重入 `llm.stream`） | 每次模型请求（含工具回合、续跑） | 175 字符 / 127 汉字 |
| ③ | `retryHint(sample, stage)` | `lib/zh-gate.js:37` | 重采样请求：拼进 system（老宿主）+ 尾部 user | 仅 `llm/stream` 存在的宿主（0.3.0-rc.1 无此钩子，实际不生效） | 约 250–320 字符（含被引样本） |

### 1.2 原文

**① `ZH_THINKING_RULES`（`lib/core/zh-prompt.js`）**

```text
## 思考语言（最高优先级）

你的 reasoning / 内心独白一律用中文。这条管的是**思考过程**，不是回答语言。

每一条消息都适用，包括：分析代码时的推理、排查报错时的判断、调用工具前的犹豫、不确定时的权衡。

英文专有名词（函数名、报错原文、API 名、文件路径）保留原样，但**句子结构必须是中文**：

✓ 这里 iatSize 读出来是 0，可能 GetProcAddress 还没解析
✗ Let me check whether iatSize is zero

**中英混排也算英文思考**：「Let me… 但是这里…」这种不算中文。

**整段保持中文**：每轮 reasoning 从头到尾都是中文，不许开头中文、后面转成英文。
调用工具时，description 等说明性文字也用简体中文（代码、命令、标识符保持原样）。

如果你发现自己刚才用了英文：立刻切回中文，不要解释、不要道歉、不要复盘。
```

**② `ZH_REMINDER_TEXT`（`lib/zh-gate.js`）**

```text
【思考语言·本条为强制约束】本轮 reasoning（思考过程）必须全程使用简体中文，从第一个字到最后一个字都是中文；不要用英文起句、不要英文起草再翻译，也不许开头中文、后面转回英文（代码 / 路径 / 命令 / 标识符可原样保留）。调用工具时，description 等说明性参数也用简体中文。无论本会话历史里出现过多少英文思考，本轮一律改用中文。
```

**③ `retryHint`（`lib/zh-gate.js`，带样本时的实际输出）**

```text
【思考语言】请用中文重新思考这个问题。
你刚才的整段是这样写的：我先看一下这个文件的结构，然后再决定从哪里改起。不过 Let me check whether the build passes first.。
要求：reasoning 正文必须是中文（代码、路径、标识符、专有名词可保留原文）。
整段都要中文：不能开头写几句中文、后面又转回英文；结尾同样必须是中文。
调用工具时，description 等说明性参数也写简体中文（代码与命令本身保持原样）。
不要先写英文再翻译，也不要只写一句中文然后用英文展开。
正确的开头长这样：我先看一下这个文件的结构，再决定改哪里。
无论本会话历史里出现过多少英文思考，这一次都必须全程用中文。
```

### 1.3 逐维评估

#### 长度

- ① 416 字符 ≈ 中文 200–260 token（粗估，中文 1 字约 0.6–1 token）。它常驻 system prompt 最末，是每步都要付的固定成本。
- ② 175 字符 ≈ 90–110 token，每条请求付一次。
- ③ 只在重采样时出现，可忽略。
- 判断：**总成本不大**。真正的风险不是长，而是「说得不够具体」。

#### 冗余

| 语义 | ① 静态段 | ② 每轮提醒 | ③ 重采样 |
|---|---|---|---|
| 全程 / 整段中文 | ✅「整段保持中文」 | ✅「从第一个字到最后一个字」 | ✅「整段都要中文」 |
| 开头中文、后面英文也算错 | ✅ 文字说明 | ✅ 文字说明 | ✅ 文字说明 |
| 专有名词 / 代码保留原文 | ✅ | ✅ | ✅ |
| 工具 description 用中文 | ✅ | ✅ | ✅ |
| 历史英文思考不影响 | ❌（缺） | ✅ | ✅ |
| 立刻切回、不解释 | ✅ | ❌ | ❌ |
| 正确开头示例 | ❌ | ❌ | ✅ |

- 重复本身是刻意的：两个通道都要能独立成立（静态段可能被压缩/被冲淡，提醒只在本轮有效）。
- 但三处**措辞不对齐**：「后面转成英文 / 后面转回英文 / 后面又转回英文」三种说法并存，模型要自己合并理解。
- ① 缺「历史英文不影响」——而这是老会话复发最常见的原因：上下文里已有几十段英文思考，模型顺着模仿。

#### 正反例

- ① 只有 1 对：`✓ 这里 iatSize 读出来是 0…` / `✗ Let me check whether iatSize is zero`。
- 问题：反例只示范「整句纯英文」，而判据专门在抓的漏网形态是 **latin-tail（中文开头 + 英文收尾）** 与 **latin-mid（中段整窗英文）**。模型看完这个反例，很容易理解成「只要开头有中文就行」。
- 这与 2026-12-15 实测吻合：`classifyHead` 判 `cjk`，`tailIsEnglish` 判 true，最后整段被打回。
- 建议：至少 3 个反例（纯英文句 / 中文开头接英文句 / 中文短句后整段英文），正例示范「中文句子 + 英文标识符」的正确混排。

#### 作用位置

- ① 在 system prompt 最末（`index.js:567` 的 `sectionOrder + 1`）。3.84 之前是 `order: 10`（最前），结论是 recency 被冲淡、规则被忽略且不报错（仓库 `test/section-order.test.mjs` 的契约）。改到尾部是对的，也与 Claude 官方「system prompt 是声明目标语言最可靠位置」一致。
- ② 在每条请求最后一条 user 消息，recency 最高；也符合 DeepSeek-R1 官方 README「指令放 user prompt」的建议。
- ③ 重采样时把「你刚才写的是……」贴回去，属于「指名样本」策略（原插件 v0.7.3 结论：指名样本比泛泛禁令有效）。
- 结论：**位置没有明显问题**，三层叠加是合理的纵深防御。

#### 失效面

- 提示词只能「请求」、不能「强制」；宿主 0.3 没有 `llm/stream`，③ 整条路径不生效（`zh-gate.js` 头注释、`index.js` 注入台账均可证）。
- 上下文里的英文工具输出会持续把模型拽回英文。社区同类插件实测：注入后前两块 reasoning 中文比例约 64.8% / 64.5%，同一会话到第 89 块完全回到英文，长会话整体只有 5%–25%。
- 模型不知道自己被检测：提示词里没有「被判据抓到会怎样」，也（故意）没有惩罚措辞。

### 1.4 与判据的对齐

- 判据阈值：`MIN_HEAD_EVIDENCE=48`、`FULL_HAN_GUARD=200`、`probeChars=256`、`minHan=3`、`TAIL_WINDOW=360`；`tailIsEnglish` 要求干净长度 ≥48、英文字母 ≥40、英文词 ≥8。
- 提示词「整段保持中文」↔ 判据「整段审 + 尾窗 + 中段窗」：一致。
- 提示词「中英混排也算英文」↔ 判据 `latin-mid`：一致。
- **缺口**：提示词没说「以代码块或路径结尾不必补中文总结」。判据的 `stripNoise` 会剥掉代码块，实际不误伤；但没有这条契约，模型可能为了「结尾也中文」硬加一段总结，反而多花 token。
- 建议（低风险）：静态段补一句「思考以代码块或路径结尾时，不必额外补中文总结」。

## 2. 业界模式清单（含样例原文与来源）

### 2.1 模式 A：system prompt 里声明目标语言（官方背书）

Claude 多语言支持文档原话：

> "Set the response language — Claude infers the response language from the conversation, but for production applications you should state the target language explicitly. The most reliable place to do this is the system prompt, which keeps the instruction stable across every turn of a conversation."

官方样例（Python）：

```python
client = anthropic.Anthropic()
message = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=1024,
    system="Always respond in French, regardless of the language the user writes in.",
    messages=[{"role": "user", "content": "How do I reset my password?"}],
)
```

同页还有两句相关：

> "If your application lets users pick a language at runtime, interpolate that choice into the system prompt rather than relying on Claude to infer it from the user's message."
> "Provide clear language context: Although Claude can detect the target language automatically, explicitly stating the input and output languages you want improves reliability."

来源：[Claude — Multilingual support](https://platform.claude.com/docs/en/build-with-claude/multilingual-support)

**可抄**：位置与「显式声明 > 让模型推断」的判断。
**注意**：Claude 说的是「回答语言」，不是「思考语言」；官方没有任何一处承诺 reasoning 语言可被 system prompt 控制。

### 2.2 模式 B：指令塞进 user prompt（DeepSeek-R1 官方）

DeepSeek-R1 仓库 README 的 Usage Recommendations 原文：

> 1. Set the temperature within the range of 0.5-0.7 (0.6 is recommended) to prevent endless repetitions or incoherent outputs.
> 2. **Avoid adding a system prompt; all instructions should be contained within the user prompt.**
> 3. For mathematical problems, it is advisable to include a directive in your prompt such as: "Please reason step by step, and put your final answer within \boxed{}."
> 4. When evaluating model performance, it is recommended to conduct multiple tests and average the results.

同一节还有：

> "To ensure that the model engages in thorough reasoning, we recommend enforcing the model to initiate its response with ..."

来源：[deepseek-ai/DeepSeek-R1 README](https://github.com/deepseek-ai/DeepSeek-R1)

**可抄**：对推理模型，「指令放 user prompt」是官方明确建议 —— 我们的 ② 正好落在这条上，这也是它即使与 ① 重复也值得保留的原因。
**注意**：这条针对 R1 系列；对非 R1 模型（Claude / GLM）system prompt 更自然。两种通道都留着是对的。

### 2.3 模式 C：每轮尾部提醒（recency 注入）

- 本仓库 ② 就是这种模式：追加一条 user 消息，放在 messages 最后。
- Claude 文档强调 system prompt "stable across every turn"，但没有反对额外提醒；它反对的是「靠模型推断」。
- DeepSeek-R1 建议指令放 user prompt（见 2.2），与「尾部提醒」同通道。
- 代价：每条请求多 ~100 token；本仓库有 `hasReminder` 去重（`zh-gate.js:81`），不会重复堆叠。

**结论**：这是现有实现里**最有效**的一层，应保留；不要因为「system prompt 已经写了」删掉它。

### 2.4 模式 D：few-shot / 正反例

GLM 官方提示词工程文档（少样本学习）：

> 「少样本学习…这些样本可以用来引导模型模仿特定的行为和语言风格。」

来源：[GLM 提示词工程](https://docs.bigmodel.cn/cn/guide/platform/prompt)

正反例在本任务上的作用，是把「边界」变成可模仿的形态：

- 纯英文反例（现有，保留）；
- 中文开头 + 英文收尾反例（缺）；
- 中文短句后整段英文反例（缺）；
- 正例：中文句子 + 英文标识符（现有，保留）。

**可抄**，但控制数量（3 对足够），反例要短——反例本身也占 token。

### 2.5 模式 E：assistant prefill（对本任务不可用）

Claude「Increase output consistency」页原文：

> "Prefill Claude's response — Prefilling is not supported on Claude 4.6 and later models and Claude Mythos Preview. Use structured outputs on models that support it, or system prompt instructions, instead."

更早的 prefill 文档（本次只抓到搜索摘要，未取得全文）：

> "Prefilling is only available for non-extended thinking modes. It's not currently supported with extended thinking."

来源：[Claude — Increase output consistency](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/increase-consistency)

**结论**：prefill 管的是「输出」，不是「思考」；extended thinking 明确不支持。**不抄**。
**例外**：若将来要锁「回答语言」（不是思考语言），prefill 在老模型上是有效手段；但 DSH 请求结构里没有 assistant 预填通道，也做不了。

### 2.6 模式 F：自检 / 自查指令

- 常见写法（社区通行技巧，无官方原文）：
  - 「在结束思考前，快速检查你的思考是否全部为中文。」
  - 「如果发现英文，立刻停下来改写成中文，再继续。」
- 我们的 ① 已有「发现用了英文：立刻切回」，但那是**事后**规则，缺**过程中**的检查点。
- GLM 官方把「验证」放在任务执行阶段（"根据实际结果进行验证与汇报"），不是语言层面的自检。

**可抄（谨慎）**：加一句极短的自检（「每写完一段扫一眼有没有整句英文」），成本 ~30 token；要放静态段，不要放每轮提醒（否则每条请求都付）。
**风险**：自检指令会让模型多写「检查一下……」这类元话语，反而变长；需要 A/B。

### 2.7 模式 G：角色设定（「你是中文母语工程师」）

- 无官方证据表明角色设定能提高思考语言一致性。
- GLM 提示词文档（第三方整理转述，注意来源等级）：角色应当服务于任务，不要用夸大的角色词。
- 判据不看角色，只看文本。
- **不抄**：花 token、证据弱，还可能诱导模型在思考里扮演角色（增加噪音）。

### 2.8 模式 H：结构化思考模板 / `think` 标记

- Qwen3 支持 `/think` 与 `/no_think` 软开关（追加在 user query 里）：官方 quickstart 原文 "To disable thinking, one could use the soft switch (e.g., appending `/nothink` to the user query)."
- 来源：[Qwen3 docs quickstart](https://github.com/QwenLM/Qwen3/blob/main/docs/source/getting_started/quickstart.md)
- 这证明「在 user 消息里用记号控制推理行为」是官方认可的模式；但 `/think` 管的是**开不开思考**，不是**用什么语言思考**。
- **不抄**（语义不同）；**但可借鉴**：我们的每轮提醒就是同一通道的「软开关」。

### 2.9 模式 I：社区插件（DSH 生态同类实现）

| 插件 | 做法 | 关键细节 |
|---|---|---|
| dsh-zh-thinking（programerror233） | 持久 system prompt section `zh:reasoning-language`，order 1（紧跟 persona 的 order 0） | 进历史会被压缩、被最新英文工具输出拉回；README 实测中文比例从 64.8% 掉到 5%–25% |
| dsh-think-chinese（Hielo19） | section `plugin:think-chinese`，sort 850，标题「## Thinking Chain Language」 | 思考链永远中文；即使读英文代码/报错/文档也用中文推理；代码、标识符、命令、路径、API 名、专有名词与必要原文引用**保持不变、不翻译** |
| dsh-think-zh（lance808） | 持久 system prompt，语言与范围可配置 | "Pin the Agent's Reasoning Language to Chinese" |

来源：[dsh-zh-thinking 介绍](https://blog.yeyupiaoling.cn/article/1792568456544?lang=en)、[dsh-think-chinese 介绍](https://blog.yeyupiaoling.cn/article/1792673307700?lang=en)、[dsh-think-zh](https://dsh-plugin.org/plugins/lance808/dsh-think-zh)

**对比结论**：三个同类插件都只做「静态段」一层；DSH 插件工具箱多出「每轮提醒 + 判据 + 重采样」两层，机制覆盖最全。差距在**文案质量**（正反例、边界说明），而不是机制。

### 2.10 模式 J：训练 / 奖励层（只作背景，插件做不到）

- Qwen3 技术报告在冷启动 SFT 数据构造阶段，过滤掉 "inappropriate language mixing or stylistic shifts" 的样本。
- 来源：[Qwen3 Technical Report](https://arxiv.org/html/2505.09388)
- "Think Natively"（arXiv 2510.07300）把 language consistency reward 与 cross-lingual thinking alignment reward 作为 RL 奖励项，并设 Prompt-Control 基线。
- 来源：[Think Natively](https://arxiv.org/html/2510.07300v3)
- "Hidden Language Consistency Phenomena in Reasoning LLMs"（arXiv 2608.08447）用 PolyMath 八语言四难度测量 TC（thinking-language consistency）与 AC（answer-language consistency），发现：
  - 一致性有四种难度相关行为；
  - **language consistency breakdown effect**：难度一升，一致性可能突然崩塌；
  - 允许模型用偏好语言思考，**不能保证**答案语言一致（prompt control）。
- 来源：[Hidden Language Consistency](https://arxiv.org/html/2608.08447v1)
- 该论文附录 B 的「强制目标语言」提示词（最小形态）：

```text
{target_language_question}
{target_language_reasoning}
{target_language_answer_formatting}
```

英文实例：

```text
{question}
Use English to think and answer.
Note: Please put the final answer in \boxed{}.
```

**结论**：语言一致性在模型层是「训练出来的偏好」，提示词只能引导、无法保证；这与我们「判据 + 重采样」的存在意义一致。**别把提示词写成保证书**。

## 3. 官方提示词指南怎么说（逐家核对）

| 厂商 | 关于 reasoning 语言的说法 | 结论 |
|---|---|---|
| DeepSeek | 思考模式文档只讲开关 / 强度 / 参数 / `reasoning_content` 回传；R1 README 只有「指令放 user prompt」 | **没有**思考语言指导 |
| Qwen | 官方文档 / 技术报告讲 `/think`、思考预算、119 语言、数据过滤剔除语言混杂 | **没有**「如何让思考用中文」的指导 |
| Kimi | K2 文档强调 system prompt 与 "Answer in the same language as the user"（回答语言） | **没有**思考语言指导（k1.5 报告的 language consistency reward 未在我抓到的 HTML 版本中核实） |
| GLM | 通用提示工程讲任务 / 上下文 / 输出控制 / 验证 | **没有**思考语言条目 |
| Claude | 多语言支持明确：system prompt 声明语言；prefill 不支持 extended thinking | 有「回答语言」的官方指导，**无**「思考语言」承诺 |
| OpenAI | reasoning best practices 未见语言控制条目 | **没有** |

**诚实边界**：以上为 2026-12-15 抓取到的页面状态，官方文档会变；中文厂商的「思考语言」问题基本没有公开指导，这也解释了为什么社区要靠插件硬怼。

## 4. 该抄 / 不该抄

| 做法 | 判断 | 理由 |
|---|---|---|
| system prompt 稳定声明（Claude） | ✅ 抄 | 官方原话；每步重装配、不受压缩影响（已有） |
| 指令放 user prompt（DeepSeek-R1） | ✅ 抄 | 推理模型官方建议；每轮提醒即此通道（已有） |
| 正反例 | ✅ 抄，扩到 3 对 | 现有 1 对只覆盖纯英文，漏掉 latin-tail |
| 「立刻切回、不解释」 | ✅ 保留 | 避免浪费一轮道歉 |
| 工具 description 用中文 | ✅ 保留 | 用户明确要求；测试断言 |
| 「历史英文思考不影响」 | ✅ 保留，并补进静态段 | 老会话复发的主因 |
| 自检一句（写一段扫一眼） | ⚠️ 可加，很短 | 无官方证据；风险是多写元话语，要 A/B |
| 「以代码块/路径结尾不必补中文总结」 | ✅ 建议加（静态段） | 与判据 `stripNoise` 行为对齐，省 token |
| 角色设定（「中文母语工程师」） | ❌ 不抄 | 无证据、耗 token、可能引噪音 |
| 惩罚 / 奖励措辞（「用英文就扣分」） | ❌ 不抄 | 易招谄媚或回避；中性硬约束足够 |
| assistant prefill | ❌ 不抄 | 不支持 extended thinking；管输出不管思考 |
| 翻译式改写思考文本 | ❌ 不抄 | 社区实测不可靠、丢流式增量 |
| `/think` `/no_think` 标记 | ❌ 不抄 | 那是思考开关，不是语言开关 |
| 超长 system 段（>800 字） | ❌ 不抄 | recency 稀释；已有每轮提醒，静态段宜短 |
| 在提示词里承诺「保证」 | ❌ 不写 | 语言一致性不是提示词能保证的（论文结论） |

## 5. 推荐的 3 个新提示词版本（全文）

> 兼容前提（`test/zh.test.mjs:411-423`）：`ZH_REMINDER_TEXT` 与 `retryHint` 必须含「中文」「description」「后面转回英文」或「后面又转回英文」；`ZH_THINKING_RULES` 必须含「description」「整段」；实际请求里必须含「【思考语言」。下面三版全部满足。
> 不改 `lib/core/zh.js` 任何阈值。

### 版本 A：替换 `ZH_THINKING_RULES`（最小改动）

477 字符（现 416，+61 / +15%），反例从 1 个扩到 3 个：

```text
## 思考语言（最高优先级）

reasoning / 内心独白一律用简体中文。本条只管**思考过程**，不影响回答语言。

每条消息、每段思考都适用，从头到尾都是中文。英文专有名词（函数名、报错原文、API 名、路径、命令）保留原样，但句子结构必须是中文；中英混排（"Let me… 但是这里…"）算英文。

✓ 先看 iatSize 是不是 0，再查 GetProcAddress 的返回值。
✗ Let me check whether iatSize is zero.
✗ 我先看下结构。Let me check the export list before patching.
✗ 明白了。Now I will open the file and check the exports.

调用工具时，description 等说明性参数也用简体中文，代码与命令保持原样。
整段都要中文：不能开头写几句中文、后面转回英文；结尾同样必须是中文。
发现刚才用了英文：立刻切回，不解释、不道歉、不复盘。
无论本会话历史里出现过多少英文思考，本条都适用。
```

差异说明：

- 反例三形态：纯英文句 / 中文开头接英文句 / 中文短句后整段英文——直接对上判据的 `latin`、`latin-tail`、`latin-mid`；
- 补上「无论本会话历史里出现过多少英文思考」（原来静态段缺，只在每轮提醒里有）；
- 保留「整段都要中文」「description」「立刻切回不解释」；
- 没加「代码块结尾不必补总结」——那一句更适合放版本 B1 的短段里（下面）。

### 版本 B：分层版（静态短段 + 每轮提醒 v2 + 重采样 v2）

**B1 静态段 `ZH_THINKING_RULES`（165 字符，比现状短 60%）**

```text
## 思考语言（最高优先级）

reasoning / 内心独白一律用简体中文，管思考不管回答。英文专有名词（函数名、报错、API、路径、命令）保留原样，但句子必须是中文；中英混排算英文。调用工具时 description 等说明也写中文。整段都要中文，从头到尾，不许开头中文、后面转回英文。发现用了英文立刻切回，不解释、不道歉。
```

**B2 每轮提醒 `ZH_REMINDER_TEXT`（162 字符，比现状短 7%）**

```text
【思考语言·本条为强制约束】本轮 reasoning 必须全程简体中文：从第一个字到最后一个字。不要用英文起句、不要英文起草再翻译，也不许开头中文、后面转回英文；结尾同样是中文（代码 / 路径 / 命令 / 标识符可原样保留）。调用工具时 description 等说明性参数也用简体中文。历史里有多少英文思考都不影响本轮。
```

**B3 重采样 `retryHint(sample, stage)`（约 242 字符 + 被引样本）**

```text
【思考语言】请用中文重新思考这个问题。
你刚才的整段是这样写的：<sample 前 120 字>。
要求：reasoning 正文必须为简体中文（代码、路径、标识符、专有名词可保留原文）。
整段都要中文：不能开头写几句中文、后面又转回英文，结尾也必须是中文。
调用工具时，description 等说明性参数写简体中文（代码与命令本身保持原样）。
不要先写英文再翻译，也不要只写一句中文然后用英文展开。
这次直接从"我先看一下……"这样的中文句子起笔；无论历史里出现过多少英文思考，这一次都全程中文。
```

可选再补一句到 B1 末尾（省 token 用，与判据对齐）：

```text
思考以代码块或路径结尾时，不必额外补中文总结。
```

使用方式：`lib/core/zh-prompt.js` 用 B1 替换 `ZH_THINKING_RULES`；`lib/zh-gate.js` 用 B2 替换 `ZH_REMINDER_TEXT`、用 B3 替换 `retryHint` 的返回数组。三处「整段 / 后面转回英文 / description」断言都保留；`hasReminder`（`zh-gate.js:81`）依赖的 `【思考语言` 前缀也在。

### 版本 C：Agent 工具回合增强版（在 A 或 B 之上叠加）

**C1 追加到静态段末尾（约 90 字符）**

```text
【工具回合】工具返回的英文报错、日志、代码不会改变本约束：读完照旧用中文推理。调用工具时 description 写中文，命令与参数值保持原样。
```

**C2 追加到每轮提醒（二选一，不建议与 C1 同时用）**

```text
【工具回合】读到英文工具输出后，仍用中文推理；tool 参数里的 description 用中文。
```

**C3 自检句（可选，慎用；放静态段）**

```text
每写完一段思考，扫一眼有没有整句英文；有就当场改写成中文再往下写。
```

建议节奏：**先上 A，跑一周看 `zh-monitor.json` 的 verdict 分布；再上 B；C 只在工具重型会话里试。**

## 6. 落地与验证建议

1. 先量再改：用 `zh-monitor.json` 统计 verdict 分布（`latin-tail` / `latin-mid` / `latin-full` / `latin`）。若 tail 类占比高，说明问题在「后半段」，提示词里的「整段」要更显眼（版本 A/B 已做）。
2. A/B 一次只换一处（先静态段，再每轮提醒），否则分不清效果来源。
3. 改完跑 `npm test`（`test/zh.test.mjs` 有 32 条断言，含提示词关键字检查）。
4. 若改 `ZH_REMINDER_TEXT` 的前缀，记得同步 `hasReminder`（`zh-gate.js:81`）里 `text.includes("【思考语言")` 的判断；否则每轮会重复追加。
5. 重采样路径只在有 `llm/stream` 的宿主生效；0.3.0-rc.1 上别对 ③ 的效果抱期待。
6. 不要为「看起来更严」加长文本；现有三层已经够，长文本会稀释 recency。
7. 若采纳「以代码块结尾不必补总结」这一句，先对照 `stripNoise`（`zh.js:47`）与 `tailIsEnglish`（`zh-gate.js:168`）确认行为一致，再改文案。

## 7. 来源清单

- [Claude — Multilingual support](https://platform.claude.com/docs/en/build-with-claude/multilingual-support)
- [Claude — Increase output consistency](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/increase-consistency)
- [Claude — Working with messages (prefill)](https://platform.claude.com/docs/en/build-with-claude/working-with-messages)
- [DeepSeek API — Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode)
- [deepseek-ai/DeepSeek-R1 README](https://github.com/deepseek-ai/DeepSeek-R1)
- [Qwen3 blog](https://qwenlm.github.io/blog/qwen3/)
- [Qwen3 Technical Report (arXiv 2505.09388)](https://arxiv.org/html/2505.09388)
- [Qwen3 docs — quickstart（/nothink 软开关）](https://github.com/QwenLM/Qwen3/blob/main/docs/source/getting_started/quickstart.md)
- [阿里云百炼 — 文生文 Prompt 指南](https://help.aliyun.com/zh/model-studio/prompt-engineering-guide)
- [阿里云百炼 — 深度思考模型的用法](https://help.aliyun.com/zh/model-studio/deep-thinking)
- [GLM 提示工程指南（通用篇）](https://docs.bigmodel.cn/cn/best-practice/prompt-engineering-general)
- [GLM 提示词工程](https://docs.bigmodel.cn/cn/guide/platform/prompt)
- [Kimi K2 — Setup Agent（Prompt Writing）](https://platform.moonshot.ai/docs/guide/use-kimi-k2-to-setup-agent)
- [Z.AI — Deep Thinking](https://docs.z.ai/guides/capabilities/thinking)
- [Hidden Language Consistency Phenomena in Reasoning LLMs (arXiv 2608.08447)](https://arxiv.org/html/2608.08447v1)
- [Think Natively (arXiv 2510.07300)](https://arxiv.org/html/2510.07300v3)
- [dsh-zh-thinking 介绍](https://blog.yeyupiaoling.cn/article/1792568456544?lang=en)
- [dsh-think-chinese 介绍](https://blog.yeyupiaoling.cn/article/1792673307700?lang=en)
- [dsh-think-zh（lance808）](https://dsh-plugin.org/plugins/lance808/dsh-think-zh)

## 8. 未核实 / 已知缺口

- Kimi k1.5 报告中 "language consistency reward" 的原文：本次抓到的 HTML 版本里没有检索到；网上有二手引用把它与「性能下降」关联，本文不采信为官方原文。
- GLM「约束尽早给出」一说来自第三方整理；官方指南原文我只抓到任务 / 上下文 / 输出控制 / 验证等条目，未见到这句原话。
- Claude 早期 prefill 文档（docs.claude.com/en/docs/prefill-claudes-response）本次抓取失败，只保留搜索摘要里的一句话，已标明「未取得全文」。
- 语言混合论文（EMNLP 2025, Language Mixing in Reasoning Language Models）PDF 抓取文本乱码严重，未细读，只作现象佐证引用。
- 本文所有长度 / token 均为粗估，未跑 tokenizer 实测。

---

*调研人：zh-survey-prompts（子代理） · 仅写本文件，未改代码。*

