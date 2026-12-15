# 中文思考：社区经验调研（2026-12）

> 调研对象：X/Twitter、Reddit、Hacker News、知乎、掘金、V2EX、B站、小红书、抖音、微博等社区里关于「让模型用中文思考 / 中文推理 / 中文思维链」的经验、说法与实测。
> 目的：为DSH 插件工具箱（dsh-toolbox）的「中文思考」子插件提供外部证据、可借鉴做法与谣言甄别。
> 方法：平台内搜索 + 公开页面抓取 + 学术论文摘要核对；抓不到的正文会明确标为「仅标题/摘要」。
> 时间窗口：以 2025-06 至 2026-12 的公开内容为主。

---

## 0. 一句话结论

社区对「中文思考」其实混着三种不同诉求：**看得懂**（可读性/可审计）、**省 token**（成本）、**中文能力**（母语推理质量）。三者经常被一句「中文思考更好」捆在一起说，于是产生了大量以讹传讹。

本报告的核心判断：

1. **「中文比英文省 40% token」不是通用事实。** 它来自特定模型（Qwen 系列）、特定任务（数学/推理）、特定实验设置（英文题目 + 指定用非英语推理）的结果，被社交媒体泛化成了「中文天生省 40%」。公开实测里，GPT/Claude 的 tokenizer 下中文反而更贵（o200k 约 +12.7%，cl100k +52.3%，p50k +205%；Claude 旧 tokenizer 1.11–1.64 倍）；只有在 Qwen/DeepSeek/GLM 这类把中文词表做厚的国产 tokenizer 上，中文才可能小幅省（短文本 −3.5% 到 −7.5%；长文档场景也可能反过来 +7.8% 到 +12.3%）。
2. **强制中文思考存在准确率代价，但幅度依任务与模型。** 已有学术证据（EMNLP 2025 Findings 等）说「可读性提升、准确率下降」；中文社区的一手实测（掘金 55 条弱智吧数据集）显示英文思维链 overall 通过率 0.6909 vs 中文 0.6727，差距很小，而中文的 token 与延迟约为英文的 1/3。
3. **真正可复用的工程做法已经收敛为四件事**：首句/首词锚定、双位置注入（系统提示词末尾 + runtime-context 快照）、只读监测 + 下一次请求强化、可选的翻译兜底。社区里「提示词劝一劝」的有效率约 70%，剩下的 30% 要靠锚定指令与位置工程补。

---

## 1. 重点说法的甄别

### 1.1 说法 A：「中文比英文省 40% token」

| 环节 | 来源 | 说法 | 可信度 |
|---|---|---|---|
| 源头候选 1 | [Reddit r/LocalLLaMA 帖](https://www.reddit.com/r/LocalLLaMA/comments/1min2c3/qwen3_uses_40_fewer_tokens_when_reasoning_in/) | 标题即《Qwen3 Uses 40% Fewer Tokens When Reasoning in Chinese vs English》，发帖人 u/PastaBlizzard，约 1 年前 | **存疑**：仅标题与摘要可读（正文被 Reddit 403 挡住，未获取）；单一社区帖，未独立复现 |
| 源头候选 2 | [EfficientXLang 论文（arXiv:2507.00246）](https://arxiv.org/abs/2507.00246) | 非英语推理「减少 token 且保持准确率」；三种开源推理模型、四个数学数据集、七种语言 | **可信**（论文）；但它是「英文题目 + 明确要求用目标语言推理」的实验设置，不是「中文天生省 token」 |
| 传播放大 1 | [X @joejanizek，2026-01-10](https://x.com/joejanizek/status/2010054491937353929) | 「AI agent coding tip: make your LLM think in Chinese to save reasoning tokens… You can save around 20-40% on reasoning tokens with this」；又称「Claude models actually think in a language agnostic space」 | **存疑**：个人轶事；论据写的是 Qwen 2.5 32B Instruct，结论却套到 Claude 上，模型与结论不匹配 |
| 传播放大 2 | [观察者网风闻《中文思考让大模型少走 40% 的弯路》](https://user.guancha.cn/main/content?id=1591459) | 「汉字信息密度是英文的 2.5 倍以上」「单个汉字 Token 转换率低至 0.6」「千问模型做数学题，中文推理比英文省整整 40% Token」 | **营销夸大**：评论区帖子，标题为小编所加；无出处、无实验细节、无数据表 |
| 传播放大 3 | [机器之心 / 36kr 报道，2025-12-03](https://eu.36kr.com/en/p/3579563285969799) | DeepSeek V3.2 英文提问仍用中文思考；评论区多认为「汉字信息密度高」；引 EfficientXLang「非英语推理降 20–40% token」 | **可信**（媒体报道）：事实部分有截图与广泛报道；「省 40%」是转述论文，不是独立实测 |
| 反证 1 | [arXiv:2604.14210，2026-04-06](https://arxiv.org/abs/2604.14210) | 用 SWE-bench Lite 实证：中文的效率优势**未观察到**；MiniMax-2.7 中文 token 成本高 1.28 倍，GLM-5 反而中文更省；**所有测试模型中文提示的成功率普遍低于英文** | **可信**（学术论文，作者自述为初步研究） |
| 反证 2 | [markhuang.ai《Chinese vs. English Tokens: Tests Across Six LLM Tokenizers》，2026-04-07](https://markhuang.ai/blog/chinese-token-myth) | 24 对短文本 × 6 个 tokenizer：o200k_base 中文 +12.7%、cl100k_base +52.3%、p50k_base +205%；Qwen2.5-7B −5.0%、DeepSeek-V2 −3.5%、GLM-4 −7.5% | **可信**：公开方法、CSV、SHA-256 锁定词表；结论是「字符少 ≠ token 少，取决于文本与 tokenizer」 |
| 反证 3 | [极客公园《AI 大模型的「中文税」》，2026-05-06](https://www.geekpark.net/news/363717) | 22 段平行文本 × 5 个 tokenizer：Claude/GPT 中文贵 1.11–1.64 倍；Qwen/DeepSeek 中文反而便宜（DeepSeek 最低 0.65×）；Opus 4.7 新 tokenizer 英文涨 1.24–1.63 倍、中文几乎不变 | **可信**：有方法、有分组数据、可复现；作者自测但披露充分 |
| 反证 4 | [X @ReignSwords，2026-12-09](https://x.com/ReignSwords/status/2130557304550617576) | 亲手用 tiktoken 测：同一句中文 29 字 = 23 token，英文 90 字母 = 19 token；长段中文 64 字 = 56 token，英文 188 字母 = 40 token；o200k 比 cl100k 对中文省 28% | **可信**（小样本但可复现）；结论「别为了省 token 把中文提示词硬翻成英文」 |
| 反证 5 | [V2EX 帖 1197899](https://www.v2ex.com/t/1197899) | 用户 MrLonely 用中英双语 × Claude/Grok/Gemini/ChatGPT 共八段对话实测：旧模型英文有明显优势；现代模型基本打平；只有国产模型（DeepSeek、Qwen）分词器对中文优化才可能省；Claude 的英文结论仍认为中文更费 | **存疑**（个人自测，有对照设计但样本小），方向与论文/媒体实测一致 |

**甄别结论**：把「省 40%」当通用结论是**营销夸大/以讹传讹**。正确表述必须带三个限定：

- **模型/分词器**：国产 tokenizer（Qwen/DeepSeek/GLM）中文才可能省；GPT/Claude tokenizer 中文通常更贵。
- **语言对与任务**：中文 vs 英文、推理 vs 编码/对话，结果不同；编码任务上中文没有优势，成功率还更低。
- **实验设置**：EfficientXLang 是「英文题目 + 强制目标语言推理」，不是「中文提示词天然便宜」。

### 1.2 说法 B：「中文思考会降低准确率」

| 来源 | 说法 | 可信度 |
|---|---|---|
| [arXiv:2505.22888（EMNLP 2025 Findings）](https://arxiv.org/abs/2505.22888) | 强制用用户语言推理「提升可读性与可监督性，但降低答案准确率」 | **可信**（论文）；转引自本地 `work/dsh-zh-thinking/ARCHIVE.md`，未逐篇核对原文 |
| [arXiv:2505.17407](https://arxiv.org/abs/2505.17407)、[arXiv:2508.14828](https://arxiv.org/abs/2508.14828) | 被约束同语言推理性能下降，低资源语言更明显；数学类长链任务差距更大 | **可信**（论文）；同为转引，未逐篇核对 |
| [掘金实测，2026-03-11](https://juejin.cn/post/7615828193681457186) | Qwen3.5-35B-A3B，55 条弱智吧数据集：英文思维链 overall 0.6909 vs 中文 0.6727（英文略高）；中文 char_f1 0.2080 vs 英文 0.1910（中文更高） | **存疑**（单模型、单数据集、gpt-5.4 当评委），但提供了可复现脚本与原始统计 |

**甄别结论**：代价存在，但在这组中文社区实测里幅度很小（overall 差 1.8 个百分点），而且中文在 token 与延迟上约为英文的 1/3。不能据此说「代价很小」，也不能说「中文思考一定降智」——**必须按模型与任务实测**。

### 1.3 说法 C：「Claude 内部其实在用中文思考」

| 来源 | 说法 | 可信度 |
|---|---|---|
| [抖音视频《claude能用中文提问吗》，2026-05-14](https://www.douyin.com/shipin/7639580967031769134) | 称开发者社区爆出截图：Claude Opus 4.7 内部思考出现中文；旧版 4.6 全英文，4.7 中英夹杂 | **存疑**：短视频二手转述，未给出原始截图与可复现证据；「内部语言」与「输出语言」是两件事，容易混为一谈 |
| [X @joejanizek](https://x.com/joejanizek/status/2010054491937353929) | 「Claude models actually think in a language agnostic space」 | **存疑**：个人断言，无论文或官方来源支撑 |

**甄别结论**：这类说法目前只能算「传闻」。社区里没有可复现的第一手证据；把它当作「Claude 支持中文思考」的论据是不成立的。

### 1.4 说法 D：「文言文更省 token」

| 来源 | 说法 | 可信度 |
|---|---|---|
| [极客公园，2026-05-06](https://www.geekpark.net/news/363717) | 古文样本的 cn/en 比值全线低于 1，token 数比英文翻译还少；但「省在编码端，模型推理负担没减轻」 | **可信**（有实测数据） |
| [ABMedia《用文言文和 AI 對話能省 Token 嗎？》，2026-03-27](https://abmedia.io/classical-chinese-wenyan-ai-token-saving-myth-debunked) | 实测结论：美国模型用英文最省、中国模型用现代汉语最省；国产模型中文比英文便宜约 20%；文言文思维链质量下降、更易越狱 | **可信**（媒体汇总 + 社区实测）；「文言文更易越狱」一项未给论文出处，属**存疑** |

**甄别结论**：文言文是「好 meme，不是好工程策略」。编码端可能省 token，但推理质量与安全风险都要另算。

### 1.5 说法 E：「DeepSeek 英文提问也用中文思考」

| 来源 | 说法 | 可信度 |
|---|---|---|
| [机器之心 / 36kr，2025-12-03](https://eu.36kr.com/en/p/3579563285969799) | DeepSeek V3.2 即使用英文提问，thinking 过程仍会切回中文；海外研究者惊讶 | **可信**：有截图与广泛报道 |
| [CodeWhale issue #683，2026-05-05](https://github.com/Hmbown/CodeWhale/issues/683) | 贡献者解释：DeepSeek V4 的 `reasoning_content` 默认英文，因为模型 base prompt 全是英文写的，建立了英文「思考语境」；其他厂商能做到中文思维链，通常是在系统提示里明确加了指令 | **可信**（官方仓库 issue 的维护者回答） |

**甄别结论**：模型「自发用中文思考」与「被系统提示要求用中文思考」是两条不同路径；社区经验更支持后者是可控的工程手段。

---

## 2. 分平台来源清单

### 2.1 X / Twitter

#### 来源 X-1：@joejanizek，2026-01-10
- 链接：https://x.com/joejanizek/status/2010054491937353929
- 说法（原文摘录）：「AI agent coding tip: make your LLM think in Chinese to save reasoning tokens. Claude models actually think in a language agnostic space, so it still performs equally well. You can save around 20-40% on reasoning tokens with this」；来源标注为「Qwen 2.5 32B Instruct switching mid-stream to Chinese characters」
- 可信度：**存疑**。理由：个人轶事；声称 Claude 语言无关，论据却来自 Qwen；20–40% 与论文数字混用。
- 可借鉴：把「省 token」当作「多模型、多任务下的经验区间」，不要当承诺；如果要在产品里写，必须写清「仅推理 token、模型相关」。

#### 来源 X-2：@ReignSwords，2026-12-09
- 链接：https://x.com/ReignSwords/status/2130557304550617576
- 说法：中文 29 字 = 23 token，英文 90 字母 = 19 token；长段中文 64 字 = 56 token，英文 188 字母 = 40 token；旧 cl100k 下同一句中文 32 token，新 o200k 23 token（省 28%）；178 万字日志 105 万 vs 132 万 token。结论：别为了省 token 把中文提示词硬翻英文；tiktoken 只适用于 OpenAI 模型。
- 可信度：**可信**（小样本，但给出可复现代码与明细分段）。
- 可借鉴：把「先确认模型用哪套 tokenizer」作为成本评估的第一步；给用户一个三行核账脚本（见 §4.6）。

### 2.2 Reddit

#### 来源 R-1：r/LocalLLaMA 帖《Qwen3 Uses 40% Fewer Tokens When Reasoning in Chinese vs English》
- 链接：https://www.reddit.com/r/LocalLLaMA/comments/1min2c3/qwen3_uses_40_fewer_tokens_when_reasoning_in/
- 说法：标题即结论；发帖人 u/PastaBlizzard，约 1 年前。
- 可信度：**存疑**。正文被 Reddit 403 拦截，未获取；单一社区帖，未见独立复现。
- 可借鉴：作为「40%」说法的传播起点记录在案；不要把它当论文引用。

### 2.3 Hacker News

#### 来源 H-1：HN 讨论《Claude Opus 4.7's new tokenizer: 1.47x on English, 1.01x on Chinese》，2026-04-16
- 链接：https://www.claudecodecamp.com/p/i-measured-claude-4-7-s-new-tokenizer-here-s-what-it-costs-you
- HN 检索情况：Algolia 检索到该文讨论（4 分、2 条评论，2026-04-16）；原文链接如下。
- 说法：Opus 4.7 新 tokenizer 对英文是 1.47×、对中文是 1.01×，即「涨价几乎只发生在英文上」。
- 可信度：**可信**（与极客公园的 1.24–1.63× / 1.000× 数据互相印证）。
- 可借鉴：tokenizer 换代会改变中英文的相对成本；给「中文思考」做成本说明时，必须绑定模型版本。

### 2.4 知乎

#### 来源 Z-1：《语言锚定：让 LLM 全程中文思考的系统方法》
- 链接：https://zhuanlan.zhihu.com/p/2032032901248836308
- 说法（关键数据）：
  - 纯 prompt 约束（system prompt 加 4 条语言规则）中文保持率约 **70%**；
  - 翻译 16 个工具描述文件（约 450 行）后约 **85%**；
  - 翻译 50+ 个源文件的英文注释后 **95%+**；
  - 再加一条 7 行锚定指令后「极大概率全程中文」，验证发生在第 1013 轮对话（作者称可查 handoff 记录）；
  - 机制解释：自回归 token 预测下，第一个主动输出语言决定整场思维惯性；引用 Contextual Inertia（arXiv:2603.04783）与 Cognitive Inertia（arXiv:2503.01307）。
- 可信度：**存疑偏可信**。有实验过程、剂量曲线与开源参考实现（`github.com/fkyah3/opencode-fkyah3`，commit `1f2e3203f`，45 个文件变更）；但属个人实验，未第三方复现。
- 可借鉴：**这是本次调研里最完整的「怎么让模型稳定用中文思考」方法论**，核心提示词原文见 §4.1。

### 2.5 掘金

#### 来源 J-1：《Qwen3.5系列模型中文输入思维链输出英文的解决方案与效果分析》，2026-03-11
- 链接：https://juejin.cn/post/7615828193681457186
- 说法：
  - 问题：Qwen3.5 中文 prompt 的 `thinking` 部分输出英文；
  - 方案：修改 `chat_template.jinja` 第 152 行，把 `{{- ' thinking\n' }}` 改为 `{{- ' thinking\n首先' }}`，让第一个思考 token 就是中文；
  - 实测（Qwen3.5-35B-A3B，55 条弱智吧数据集，gpt-5.4 当评委）：英文思维链 `overall_good_rate` 0.6909 vs 中文 0.6727；中文 `avg_char_f1` 0.2080 vs 英文 0.1910；平均总 token 中文 524.6 vs 英文 1530.3（英文约 2.92 倍）；平均延迟 4326ms vs 12798ms（英文约 2.96 倍）；英文 reasoning 字符数约为中文的 7.3 倍。
- 可信度：**存疑偏可信**。有代码与完整统计口径；但单模型、单数据集、评委模型单一，不能外推到所有模型。
- 可借鉴：**「首词强制」比「全文要求」更省事**——在可控 chat template 里把第一个思考词钉成中文，成本几乎为零。见 §4.2。

### 2.6 V2EX

#### 来源 V-1：《咨询 skill 使用中文英文区别大吗》，2026-03-13，14 条回复
- 链接：https://www.v2ex.com/t/1197899
- 说法（用户 MrLonely 的实测结论）：
  - 旧模型（GPT-4、Opus 3.5）英文有明显优势；
  - 更现代的模型中文基本打平（分词器做了语言平权）；
  - 只有国产模型（DeepSeek、Qwen）在分词器上对中文做了加强，才可能省 token；
  - Claude 的英文对话结论仍认为中文更费 token。
- 可信度：**存疑**（个人自测，样本小）；但方向与学术论文、极客公园、markhuang 的实测一致。
- 可借鉴：「不加定语地说中文省 token 是错误结论」——这句可直接作为产品文案的边界。

### 2.7 GitHub

#### 来源 G-1：CodeWhale issue #683《如何强制让模型推理的时候是特定语言的思考链路，而不是默认英文》，2026-05-05
- 链接：https://github.com/Hmbown/CodeWhale/issues/683
- 说法：
  - 提问者：改了记忆，thinking 仍英文；别的厂商怎么做中文输出的？
  - 维护者回答：DeepSeek V4 的 `reasoning_content` 默认英文，因为 base prompt 全英文；其他厂商通常在系统提示里明确加指令。给三种方案：`memory.md` 加一行、`AGENTS.md` 加「## 语言要求」、首条消息直接要求；并提到 PR #597 加「语言镜像」指令。
  - 另一位贡献者反对：不建议官方默认提示词加这类要求，补丁会越来越臃肿、不稳定；放在用户本地 `memory.md` 更好。
- 可信度：**可信**（官方仓库 issue，维护者与贡献者公开讨论）。
- 可借鉴：三条提示词原文见 §4.3；「把语言要求放在用户可控的记忆/项目文件里，而不是硬编码进产品默认提示词」是重要的工程边界。

#### 来源 G-2：DevilSpiderX/dsh-chinese-thinking
- 链接：https://github.com/DevilSpiderX/dsh-chinese-thinking
- 说法（设计）：默认模式**不发起任何额外模型请求**；用系统提示词末尾的精简规则劝导主模型直接用中文思考；同时向 runtime-context 快照注册一条搭车提醒（随快照刷新反复出现在消息尾部）；一旦检测到仍用英文思考，下一次请求自动追加强化规则；翻译只作为可选严格兜底。
- 成本披露：默认模式约 120 token/请求（静态前缀，通常可被 provider 缓存）+ 快照提醒约 40 token；检测到不遵从时追加约 60 token。
- 可信度：**可信**（作者公开设计、成本与实现细节）；但项目仅 1 star，采用度低，属参考实现而非社区共识。
- 可借鉴：**双位置注入 + 只读监测强化**，见 §4.4。

#### 来源 G-3：yingjian666/dsh-zh-thinking（26 stars）
- 链接：https://github.com/yingjian666/dsh-zh-thinking
- 说法：注入系统提示词强制简体中文思考；逻辑只有 73 行、不压缩不混淆；参考 `wodongx123/dsh-language-control`。特别提到官方在 0.2.2-rc.1 修复「全局约束失效」bug（全局与项目 AGENTS.md 分开字节预算），对很多人来说插件不再是必需品。
- 可信度：**可信**（代码透明、作者主动披露官方修复）。
- 可借鉴：**先检查宿主是否已修；能用官方机制就不要叠插件**。这条对DSH 插件工具箱同样成立：语言约束优先走 systemPrompt 段落，而不是额外拦截。

### 2.8 B站

#### 来源 B-1：《【DSH插件】中文思考：让 AI 把推理过程写成中文》
- 链接：http://www.bilibili.com/video/av117508040365675
- 说法：项目演示视频，介绍「中文思考」插件让 AI 把推理过程写成中文。
- 可信度：**可信但非独立评测**（项目自身演示）。
- 可借鉴：社区传播主要靠「演示视频 + 截图」，说明这个需求的可见度来自「看得懂思考」而不是「省 token」。

### 2.9 小红书 / 抖音 / 微博

#### 来源 S-1：抖音《claude能用中文提问吗》，2026-05-14
- 链接：https://www.douyin.com/shipin/7639580967031769134
- 说法（摘要）：称 Claude Opus 4.7 内部思考日记出现中文字样；旧版 4.6 全英文，新版 4.7 中英夹杂；称「AI 自己承认这是内部推理泄露」。
- 可信度：**存疑**（短视频二手转述；无原始截图出处；把「内部推理文本」与「模型内部语言」混为一谈）。
- 可借鉴：可作为「社区误读样本」，提醒产品文案不要把「模型内部语言」当成可观测事实。

#### 来源 S-2：小红书《几个方法教你重新唤醒DeepSeek的灵性》
- 链接：https://www.xiaohongshu.com/explore/69e32e97000000001a02feb1
- 说法：仅标题可见（正文未获取）；从标题看是 DeepSeek 提示词技巧分享（「重新唤醒灵性」类提示词）。
- 可信度：**存疑**（仅标题/摘要可读，正文未获取；属经验分享，无实测）。
- 可借鉴：这类内容说明「中文提示词技巧」在小红书有稳定受众，但可信度低，不适合作为工程依据。

#### 来源 S-3：微博
- 检索结果：未检索到直接讨论「中文思考/token 效率」的高相关微博；命中的是「微博智搜接入 DeepSeek」「大模型 2026 谁在领跑」等泛 AI 内容。
- 可信度：不适用。
- 说明：微博内容对搜索引擎开放度低，本次检索**未能覆盖**有价值的微博讨论，属调研局限。

### 2.10 媒体与论文

| 来源 | 关键说法 | 可信度 |
|---|---|---|
| [极客公园《AI 大模型的「中文税」》，2026-05-06](https://www.geekpark.net/news/363717) | 22 段平行文本 × 5 个 tokenizer：Claude/GPT 中文贵 1.11–1.64×；Qwen/DeepSeek 中文便宜（DeepSeek 0.65×）；Opus 4.7 英文涨、中文不动；文言文编码省但推理负担不减 | **可信** |
| [机器之心 / 36kr，2025-12-03](https://eu.36kr.com/en/p/3579563285969799) | DeepSeek V3.2 英文提问仍用中文思考；引 EfficientXLang「非英语推理降 20–40% token」 | **可信**（事实部分）；「20–40%」为论文转述 |
| [arXiv:2604.14210，2026-04-06](https://arxiv.org/abs/2604.14210) | 中文在 coding 任务上不更省 token；成功率普遍低于英文；模型相关（GLM-5 中文更省、MiniMax 更贵） | **可信**（初步研究，作者自述局限） |
| [arXiv:2507.00246（EfficientXLang）](https://arxiv.org/abs/2507.00246) | 非英语推理减少 token 且保持准确率；收益取决于模型多语言强度 | **可信** |
| [markhuang.ai，2026-04-07](https://markhuang.ai/blog/chinese-token-myth) | 六 tokenizer 实测：GPT 系列中文更贵，国产模型中文略省；字符少不等于 token 少 | **可信** |
| [ABMedia，2026-03-27](https://abmedia.io/classical-chinese-wenyan-ai-token-saving-myth-debunked) | 文言文省 token 是 meme；美国模型英文最省、中国模型现代汉语最省 | **可信**（媒体汇总） |

---

## 3. 社区经验的共同点与分歧

### 3.1 三个共识

1. **「请用中文思考」写进提示词，只能拿到约 70% 的保持率**（知乎语言锚定；本地 dsh-zh-thinking 的实测也把「提示词劝」与「流内拦」分开）。首句/首词才是强预测因子。
2. **省 token 的效果高度依赖 tokenizer 与模型**：GPT/Claude 的中文通常更贵，Qwen/DeepSeek/GLM 才可能省；「中文省 40%」是特定实验的放大版。
3. **默认不要翻译、不要重采样**：社区里更被认可的方案是「让主模型直接用中文」，翻译兜底只作为可选硬保证；重采样会把一次请求变成两次，成本和延迟都翻倍。

### 3.2 两个分歧

1. **提示词放哪里**：CodeWhale 维护者主张放官方默认提示词（并提交 PR #597「语言镜像」）；贡献者 lloydzhou 反对，主张放用户本地 `memory.md`，避免默认提示词越来越臃肿。DSH 插件工具箱需要自己选边：更稳妥的做法是「默认关闭、用户可开，且放在可审计的位置」。
2. **要不要拦截英文**：小智（dsh-zh-thinking）走「扣住开头 → 判语言 → 英文整段 abort → 带样本重采样」；DevilSpiderX 走「只读监测 → 下一次请求追加约 60 token 强化规则」。前者强制力更强但成本与误杀风险更高；后者更省、更温和，但需要下一轮才生效。

---

## 4. 可借鉴做法与提示词原文

### 4.1 语言锚定：7 行核心指令（知乎）

来源：https://zhuanlan.zhihu.com/p/2032032901248836308

```text
## 语言锚定（硬性要求）
收到用户的第一条消息后，在执行任何操作或开始推理之前，
你必须先用中文写一段简短总结：
1. 用户要你做什么
2. 你计划用什么步骤完成
3. 你还缺什么信息
这段中文是你的第一个输出。完成这段输出后才能开始执行具体任务。
```

配套的语言规则（作者在阶段一使用，约 70% 保持率；原文明确列出两条，后两条为按「4 条语言规则」的上下文概括）：

```text
所有推理必须使用中文
禁止在推理中使用英文
工具调用前后的思考也必须使用中文
最终回答的语言跟随用户提问的语言
```

**为什么有效**：作者的解释是「主动输出 vs 被动理解」——读中文输入不会改变思维语言，写中文输出会把模型对齐到中文 token 空间；第一个主动输出语言决定整场会话的思维惯性。

### 4.2 首词强制：Qwen3.5 的 chat_template 改法（掘金）

来源：https://juejin.cn/post/7615828193681457186

```jinja
{# 改动点节选示意（原文还包在 add_generation_prompt 条件内） #}
{{- '<|im_start|>assistant\n' }}
{%- if enable_thinking is defined and enable_thinking is false %}
{{- ' thinking\n\n</think>\n\n' }}
{%- else %}
{{- ' thinking\n首先' }}
{%- endif %}
```

把思考段的第一个词钉成「首先」，模型从第一个 token 就进入中文轨迹。适用于**可控 chat template 的部署侧**（vLLM / 自托管）；客户端侧等价做法是在系统提示里要求「思考的第一个词必须是中文，禁止 Let me / I need / The user / We should 起句」。

### 4.3 三条「让模型用中文思考」的提示词（CodeWhale issue）

来源：https://github.com/Hmbown/CodeWhale/issues/683

方案一（推荐，用户记忆文件 `~/.deepseek/memory.md`）：

```text
请始终用中文进行思考推理（reasoning）和回复，包括思维链部分。
```

方案二（项目级 `AGENTS.md`）：

```text
## 语言要求
请用中文思考和回答，thinking 过程也用中文。
```

方案三（每次对话开头）：

```text
请用中文思考（包括reasoning部分）并用中文回答。
```

**社区分歧**：维护者认为这能解决「thinking 英文」；贡献者 lloydzhou 认为不该塞进官方默认提示词——「为了不同功能加补丁，后面越来越臃肿、越来越不稳定」。

### 4.4 双位置注入 + 只读监测强化（DevilSpiderX）

来源：https://github.com/DevilSpiderX/dsh-chinese-thinking

设计要点（作者自述，默认模式零额外模型请求）：

1. **系统提示词末尾段落**（约 10250 排序，位于 persona-suffix 之后）：规则明确三件事——从第一个思考 token 起就用简体中文；禁止 `Let me… / I need… / The user… / We should…` 这类英文起句；只约束思考语言，最终回答仍跟随用户提问语言；代码、路径、标识符保持原文。
2. **runtime-context 快照搭车提醒**：向 `ctx.systemPrompt.context()` 注册一条短提醒，进入「Current runtime context…」快照；长会话里系统提示被历史稀释，快照提醒更靠近当前 token；检测到英文思考后切换为强化版措辞（文本变化触发一次新快照，立即生效）。
3. **不遵从监测**：监听 `llm/stream`，只读检查每个 reasoning block 前约 160 字符；判据是「至少 5 个自然语言英文词 + 句末标点 + 汉字占比很低」才判违规；不修改当前输出，下一次请求追加强化规则（约 60 token）；之后保持强化状态直到重启。
4. **可选翻译层**（`translate: true`）：只翻英文块、只翻自然语言（路径/标识符/命令不参与比例）、合批、优先低价路由、失败回退原文。

### 4.5 流内拦截 + 重采样（小智 / dsh-zh-thinking，本地已有）

来源：`work/dsh-zh-thinking/ARCHIVE.md`；已合并进DSH 插件工具箱的 `docs/zh-thinking-merge.md`

做法：在 `llm/stream` 上扣住开头少量 chunk（probeChars=256）→ 判定语言 → 中文放行 / 英文整段丢弃（abort 上游）→ 带被判样本重采样一次 → 失败放行（fail-open）。判据阈值（MIN_HEAD_EVIDENCE=48、FULL_HAN_GUARD=200、双判据 字符占比≥0.5 且 行占比≥0.7 且 字母≥100）是在 19,360 条真实 reasoning 上标定的，**不要顺手调数字**。

这是本次调研中强制力最强的方案，也是唯一有「747 块真实中文思考回放、误杀 0.13%」证据的方案；但成本是英文触发时多一次请求。社区另一派（DevilSpiderX）认为「检测→下一次强化」更划算。

### 4.6 三行 token 核账脚本（X @ReignSwords）

来源：https://x.com/ReignSwords/status/2130557304550617576

```python
import tiktoken
enc = tiktoken.get_encoding("o200k_base")
print(len(enc.encode("你的文本")))
```

配套提醒：**tiktoken 只认 OpenAI 的模型**，拿它估 Claude/Qwen 的账，数字再精确也是假的。

---

## 5. Top 5 可落地借鉴

### 5.1 首句/首词锚定（最高优先级）

- 做法：在系统提示词里要求「收到第一条消息后，先用中文写任务理解 + 执行计划 + 信息缺口」，或把思考段的第一个词钉成中文。
- 依据：知乎语言锚定（70% → 极大概率全程）、dsh-zh-yayan 的 n=190/74 首句强预测、掘金 chat_template 实测。
- 成本：7 行文本 / 一个模板词；不增加请求。

### 5.2 双位置注入

- 做法：系统提示词末尾（recency 最强）放主规则；runtime-context 快照放一条固定短提醒。
- 依据：DevilSpiderX 的成本与设计披露；长会话系统提示被历史稀释是社区共识。
- 成本：约 120 + 40 token/请求，静态前缀通常可被 provider 缓存。

### 5.3 只读监测 + 下一次请求强化（而不是立刻重采样）

- 做法：监听 reasoning block 前约 160 字符，只读判定；判违规后不打断当前输出，下一次请求追加约 60 token 强化规则；默认不翻译、不 abort。
- 依据：DevilSpiderX 的设计；小智的实测也显示「提示词先把首句拉成中文后，闸门几乎不触发」（真机 retry 率 7.28% → 0.31% → 0）。
- 好处：比「丢弃 + 重采样」省一次请求，误杀风险更低；代价是违规当轮不改。

### 5.4 首词强制（部署侧）

- 做法：在可控 chat template 里把 `thinking` 段的第一个词设为中文（如「首先」）；或客户端侧要求「思考必须以中文词开头，禁止英文起句」。
- 依据：掘金 Qwen3.5 实测（改一行模板，思考即变中文）。
- 注意：只在能改 chat template 的部署里可用；API 用户只能用提示词等价物。

### 5.5 成本披露与分模型核账

- 做法：在 UI/文档里写清「中文思考的 token 节省只在国产 tokenizer 上成立（约 3%–8%），在 GPT/Claude tokenizer 上反而更贵（12%–64%）；准确率代价未量化」；提供三行 tiktoken 核账脚本，提醒 Claude/Qwen 不适用。
- 依据：markhuang、极客公园、arXiv 2604.14210、V2EX 自测、ReignSwords。
- 好处：避免把「省 token」当成卖点后被用户实测打脸；也与DSH 插件工具箱 `docs/zh-thinking-merge.md` 的「诚实披露」风格一致。

---

## 6. 对DSH 插件工具箱中文思考子插件的三条建议

1. **默认只做「提示词 + 快照提醒」，把流内拦截降为可选**。社区证据显示：提示词 + 首句锚定已能覆盖绝大多数场景；拦截/重采样的收益在提示词生效后接近零（小智真机 retry 率 0.31% → 0），但成本和误杀风险是实打实的。
2. **把「检测到英文」当成强化触发条件，而不是 abort 条件**。默认路径：只读监测 → 下一次请求追加约 60 token 强化规则；只有用户显式开启「强制」时才走 abort/重采样。
3. **在设置页写清成本与边界**：中文 token 节省依赖模型 tokenizer；准确率代价未测；不要宣传「省 40%」。同时保留「关闭」开关，并说明与 AGENTS.md 全局约束的关系（宿主 0.2.2-rc.1 起已修复全局指令被项目指令挤掉的 bug）。

---

## 7. 检索方法与局限

### 7.1 检索范围

- 平台：X/Twitter、Reddit、Hacker News、知乎、掘金、V2EX、B站、小红书、抖音、微博；补充：arXiv、GitHub、极客公园、36kr/机器之心、ABMedia、观察者网风闻、markhuang.ai。
- 关键词（中英）：中文思考 提示词、AI 思考用中文、thinking language 中文、省 token 中文思考、reasoning 中文 prompt、DeepSeek 思考中文、中文 token 效率、中文思维链、语言锚定、chat_template 中文、Qwen3 40% fewer tokens 等。

### 7.2 未获取正文 / 可信度受限的来源

| 来源 | 情况 |
|---|---|
| Reddit r/LocalLLaMA 40% 帖 | 正文 403，仅标题与搜索摘要；未独立复现 |
| 知乎《万字干货｜AI Token 消耗深度认知》 | 仅标题，未读正文 |
| 小红书《几个方法教你重新唤醒DeepSeek的灵性》 | 仅标题/摘要，正文未获取 |
| 微博相关讨论 | 未检索到高相关内容；平台内容对搜索引擎开放度低 |
| arXiv:2505.22888 / 2505.17407 / 2508.14828 | 转引自本地 ARCHIVE.md，未逐篇核对原文 |
| 抖音《claude能用中文提问吗》 | 仅摘要，视频内容未逐帧核对 |

### 7.3 可信度分级标准

- **可信**：有方法、有数据、可复现；或学术论文 / 官方仓库 / 有署名的媒体实测。
- **存疑**：单一来源、样本小、个人轶事、无法复现，或论据与结论不匹配。
- **营销夸大**：无出处、以讹传讹、把特定模型/任务的结论泛化成通用结论、标题党。

---

## 8. 参考链接速查

- X：https://x.com/joejanizek/status/2010054491937353929 ；https://x.com/ReignSwords/status/2130557304550617576
- Reddit：https://www.reddit.com/r/LocalLLaMA/comments/1min2c3/qwen3_uses_40_fewer_tokens_when_reasoning_in/
- HN：https://news.ycombinator.com/（Algolia 检索）；原文 https://www.claudecodecamp.com/p/i-measured-claude-4-7-s-new-tokenizer-here-s-what-it-costs-you
- 知乎：https://zhuanlan.zhihu.com/p/2032032901248836308
- 掘金：https://juejin.cn/post/7615828193681457186
- V2EX：https://www.v2ex.com/t/1197899
- GitHub：https://github.com/Hmbown/CodeWhale/issues/683 ；https://github.com/DevilSpiderX/dsh-chinese-thinking ；https://github.com/yingjian666/dsh-zh-thinking
- B站：http://www.bilibili.com/video/av117508040365675
- 抖音：https://www.douyin.com/shipin/7639580967031769134
- 小红书：https://www.xiaohongshu.com/explore/69e32e97000000001a02feb1
- 极客公园：https://www.geekpark.net/news/363717
- 36kr：https://eu.36kr.com/en/p/3579563285969799
- ABMedia：https://abmedia.io/classical-chinese-wenyan-ai-token-saving-myth-debunked
- 观察者网：https://user.guancha.cn/main/content?id=1591459
- markhuang.ai：https://markhuang.ai/blog/chinese-token-myth
- arXiv：https://arxiv.org/abs/2604.14210 ；https://arxiv.org/abs/2507.00246 ；https://arxiv.org/abs/2505.22888

---

*调研人：zh-survey-community · 2026-12-15 · 仅代表公开社区材料，不构成对任何模型能力的最终结论。*