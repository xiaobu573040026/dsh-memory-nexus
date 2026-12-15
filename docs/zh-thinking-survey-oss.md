# 中文思考 · 开源工程（OSS）调研

> 调研时间：2026-12-15 ｜ 方式：GitHub 搜索 + 多引擎搜索摘要
> 范围：DSH（DeepSeekRuntime）中文思考插件生态、提示词工程仓库、DeepSeek-R1/V3 思考语言相关 issue 与研究。
> 取材限制：本机 DNS 把 github.com 解析到 198.18.x 私有地址，web_fetch 被 SSRF 防护拦截，无法直接读 README 全文；下文的实现思路与 star 数均取自搜索摘要快照（2026-12-15），可能有滞后。凡未见明确 star 的写「未显示」。

## 速览

| 项目 | 星标 | 一句话思路 |
|---|---|---|
| Len7183/DSH-Think-zh | ⭐55 | 设置里切「思考语言」档位，最上层 system prompt 注入 |
| yingjian666/dsh-zh-thinking | ⭐26 | `ctx.systemPrompt.section()` 注入中文思考规则，零依赖 |
| Max-Null/dsh-chinese-thinking | ⭐14 | 一个固定 system-prompt section，主会话+子代理都用中文 |
| xiaobu573040026/dsh-zh-thinking（原版·已归档） | ⭐3 | 在 `llm/stream` 拦流：判语言→英文丢弃→带指令重采样 |
| ArthurZhu1992/dsh-zh-yayan | 未显示 | 「第一句必须含中文」正则判据 + 全量审计实证 |
| xia-sc/dsh-language-policy | ⭐0 | 把中文策略钉在 system prompt 最末尾 |
| programerror233/dsh-zh-thinking | ⭐0 | 常驻 system prompt section，不进历史、不被压缩丢弃 |
| jide315/dsh-reasoning-language | ⭐1 | 选 reasoning 语言 + 默认展开思考行 |
| wuaisaber/dsh-think-zh-plus | ⭐2 | 中文推理 section + Web UI 自动展开 Think 行 |
| Emck/tirol-dsh-language-set | ⭐1 | 回复语言 / 思考语言分别控制 |
| chjinhuu/dsh-zh-thinking | ⭐1 | system prompt 与 per-step 快照两侧注入提醒 |
| filek-mu/dsh-thinking-zh | ⭐1 | 把思考内容自动翻译成中文（Bing），原文保留 |
| YoakeLight/dsh-thinking-zh | ⭐0 | 注入规则 + 每轮追加中文锚点 |
| f/awesome-chatgpt-prompts | ⭐127k | 提示词合集（CC0） |
| x1xhlol/system-prompts-and-models-of-ai-tools | ⭐14.4 万 | 商业 AI 工具系统提示词合集 |

---

## 一、DSH 中文思考插件：系统提示词注入类

这一类的共同点：不碰模型输出，只在 system prompt / 每轮提醒里加「用简体中文思考」。实现成本低，但只有提示词层的约束力。

### 1. Len7183/DSH-Think-zh ⭐55

- 链接：https://github.com/Len7183/DSH-Think-zh
- 活跃度：v1.1.1（2026-10）；1.1.0 加入「思考语言」设置项、per-turn 幂等修复、开关解耦。
- 实现思路：在「设置 → 通用设置 → 思考语言」切档（简体中文 / 默认英文）。简体中文档注入三条中文强制条款（思考语言 + 覆盖范围 + 回复语言）；默认英文档只留回复条款、思考语言交还模型。指令放 system prompt 最上层 **order -1000000**（宿主内置最小的是 harness 身份段 -1000）之前。回复语言跟随提问语言，代码与标识符保持原文。
- 可取之处：① 用户可以切档而不是硬锁；② 「order 最上层」= 位置即权重；③ 思考语言与回复语言解耦，且明确「代码/标识符保持原文」。
- 不适用之处：纯提示词，作者自己声明「无法在程序上 100% 锁死，模型是否遵守超出插件控制范围」；没有运行时校验与重采样。

### 2. yingjian666/dsh-zh-thinking ⭐26

- 链接：https://github.com/yingjian666/dsh-zh-thinking
- 活跃度：v0.1.2；零外部依赖，任意本地目录 link 即装。
- 实现思路：启动时调用 `ctx.systemPrompt.section(...)`，在 persona 之后插入「必须用简体中文思考」的规则段。工程上做了两件事：零第三方 import（规避 link 挂载到 node_modules 树之外时依赖解析失败导致整棵插件树 fatal）；修了 `peerDependencies ^0.1.6-alpha.1` 的 semver 坑（上界被展开成 `<0.2.0-0`，排除 0.2.0 预发布 → 插件被静默禁用）。
- 可取之处：① 零依赖 link 安装是 DSH 插件的正确姿势；② 兼容边界的踩坑记录（上界写到下一个大版本）；③ systemPrompt.section 的注册方式与DSH 插件工具箱 ZH_THINKING_RULES 同构。
- 不适用之处：只注入不改流；长会话是否漂移没有量化。

### 3. Max-Null/dsh-chinese-thinking ⭐14

- 链接：https://github.com/Max-Null/dsh-chinese-thinking
- 活跃度：npm 3 个版本；属 @max-null/* 系列（SSID 桌面体验的一环）。
- 实现思路：一个固定 system-prompt section，让主会话与每个子代理都「reason in Simplified Chinese and reply in Chinese」，无论用户用什么语言。
- 可取之处：① 一个 section 同时覆盖主会话和子代理；② 「one-line fix」的极简取向。
- 不适用之处：硬性锁中文（无视用户语言），对多语言用户不友好；提示词层局限不变。

### 4. xia-sc/dsh-language-policy ⭐0

- 链接：https://github.com/xia-sc/dsh-language-policy
- 活跃度：v0.1.1，host-only bundle，约 8 天前更新。
- 实现思路：`apply()` 里向 `ctx.systemPrompt` 注册 section，把内置的简体中文语言策略**追加到系统提示词最末尾**。它给了一个很关键的机制解释：`AGENTS.md` 是以 user 角色 `<system-reminder>` 注入的，框架文案明确它只是 guidance、不覆盖 system/developer/user 指令，且 baseline 只在会话开始注入一次，长对话里会被稀释到很远。
- 可取之处：① 把「为什么 AGENTS.md 压不住」讲清楚了；② 末尾注入 = recency 最强位置，是对DSH 插件工具箱「每请求尾部 user 提醒」的 system 侧补充。
- 不适用之处：只提示词层；没有给出 A/B 效果数据。

### 5. programerror233/dsh-zh-thinking ⭐0

- 链接：https://github.com/programerror233/dsh-zh-thinking
- 实现思路：注册**常驻** system prompt section（「不进历史、不被压缩丢弃」），对所有会话、工作区、子代理生效。
- 关键数据（其 README）：注入后前两块 reasoning 的中文字符占比约 64.8% / 64.5%，但同一会话跑到第 89 块完全回到英文，长会话整体只有 5%–25%。
- 可取之处：① 常驻 section 的「不进历史、不被压缩丢弃」是相比 AGENTS.md 的实质改进；② 诚实公布了长会话衰减数据——这恰好是「只靠 system prompt 不够」的反证。
- 不适用之处：提示词层天花板（它自己的数据就是证据）。

### 6. ArthurZhu1992/dsh-zh-yayan（雅言）

- 链接：https://github.com/ArthurZhu1992/dsh-zh-yayan
- 活跃度：2026-11-18 创建、2026-11-19 最新提交；v1.1.2 在 dsh 0.2.2-rc.5 上实测 L5。
- 实现思路：放弃「英文黑名单枚举」，改用可判定的正则——**第一句必须包含中文字符（U+4E00–U+9FFF）**。对 `~/.dsh/sessions` 全部 280 个会话目录（264 个含 reasoning）做全量审计：首句中文时整段英文主导仅 1.1%，首句英文时 81.1%（n=190/74）。section 是全局作用域，子智能体、团队、后台任务都覆盖。
- 可取之处：① 这是「首句定生死」的独立第二份实证（DSH 插件工具箱合并的「小智」用 n=190/74 的同一组数据）；② 正则化判据比枚举黑名单可维护；③ 全局作用域覆盖 AgentTeams/子代理。
- 不适用之处：仍只是提示词层（「起笔即中文」），没有运行时强制。

### 7. ArthurZhu1992/dsh-lang-rule

- 链接：https://github.com/ArthurZhu1992/dsh-lang-rule
- 实现思路：只做提示词层，`ctx.systemPrompt.section()` 注入中文铁律；内部推理与可见回复一律简体中文；**代码、命令、路径、API 名、报错原文保持英文**；唯一例外是用户明确要求其他语言。全局作用域覆盖子智能体、AgentTeams、Agency expert、后台任务。
- 可取之处：「代码/标识符保持原文」的例外条款值得直接抄进DSH 插件工具箱 ZH_THINKING_RULES，避免误伤工程语义。
- 不适用之处：只提示词。

### 8. 其余同类（速记）

| 项目 | 星标 | 实现思路 | 可取 / 不适用 |
|---|---|---|---|
| [wuaisaber/dsh-think-zh-plus](https://github.com/wuaisaber/dsh-think-zh-plus) | ⭐2 | system-prompt section + Web UI 自动展开每个 Think 行 | 语言与可见性一起解决 / 只提示词 |
| [jide315/dsh-reasoning-language](https://github.com/jide315/dsh-reasoning-language) | ⭐1 | 选 reasoning 语言（简体中文等）+ 默认展开思考行 | 语言可配置、默认可读 / 只提示词 |
| [Emck/tirol-dsh-language-set](https://github.com/Emck/tirol-dsh-language-set) | ⭐1 | system prompt 注入，回复语言与思考语言**分别**控制 | 两维解耦 / 只提示词 |
| [chjinhuu/dsh-zh-thinking](https://github.com/chjinhuu/dsh-zh-thinking) | ⭐1 | 在 system prompt 与 per-step runtime snapshot 两侧注入中文提醒 | 贴近每步运行时 / 只提示词 |
| [filek-mu/dsh-thinking-zh](https://github.com/filek-mu/dsh-thinking-zh) | ⭐1 | 把展开的思考内容自动翻译成简体中文（Bing），原文保留 | 不改模型行为、只改展示 / 外部依赖+延迟+失真 |
| [minutiae3/dsh-thinking-zh](https://github.com/minutiae3/dsh-thinking-zh) | ⭐1 | Force the model's internal reasoning to Simplified Chinese | 同类 / 资料少 |
| [YoakeLight/dsh-thinking-zh](https://github.com/YoakeLight/dsh-thinking-zh) | ⭐0 | 注入「用简体中文思考」规则 + **每轮追加中文锚点** | 每轮锚点对抗漂移 / 每轮追加有 token 成本 |
| [diwangace/dsh-zh-thinking](https://github.com/diwangace/dsh-zh-thinking) | ⭐3 | dsh-zh-thinking 的一个 fork（1 commit） | — |
| [qingying012/dsh-chinese-thinking](https://github.com/qingying012/dsh-chinese-thinking) | 未显示 | 全局 system-prompt 策略，主会话+所有子代理 | 全局覆盖 / 只提示词 |
| [GongYuanCaiJi/dsh-chinese-thinking](https://github.com/GongYuanCaiJi/dsh-chinese-thinking) | 未显示 | 移植自 superpowers-zh 的「中文思考预设」，system-prompt section | 提示词素材来自中文技能 / 提示词较长 |
| [liangzz1998/dsh-thinking-language](https://github.com/liangzz1998/dsh-thinking-language) | 未显示 | 仅见于 awesome-dsh-plugin 的 plugins.json 条目 | 未进一步核实 |

---

## 二、流拦截 / 运行时强制：小智原版 dsh-zh-thinking（已归档）

- 链接：https://github.com/xiaobu573040026/dsh-zh-thinking
- 状态：⭐3，**2026-12-13 归档**，最后版本 v0.13.3（代码同 v0.13.2），MIT，只读可 fork。
- 实现思路（唯一做「判语言 → 丢弃 → 重采样」闭环的）：
  ```
  扣住开头少量 chunk（probeChars 默认 256）
    → 判定语言
    → 中文：放行，下游逐 chunk 同未安装时
    → 英文：丢弃整段（abort 上游），带硬指令重采样
    → 判不出 / 预算用尽：放行（fail-open）
  ```
- 判据常量：MIN_HEAD_EVIDENCE 48、FULL_HAN_GUARD 200、probeChars 256；块尾双判据（字符占比 ≥0.5 且 行占比 ≥0.7 且 字母 ≥100）；句段判据（enChars ≥150 且 ratio ≥0.4，仅汉字 <100 时）。
- 实测：747 块真实中文思考回放误杀 **0.13%**（1 条）；真英文召回 6/6 短句 + 1256 字符长段；3 个真实块 × 7 种切法判定一致；真机 retry 率 7.28% → 4.48% → 0.31% → **0**（v0.11.0 起）；201 项测试全绿；按 apply 版本分段统计 47,004 行事件。
- 可取之处：① 判据阈值有真实语料标定（不是拍脑袋）；② fail-open（失败放行）+ 熔断冷却；③ 可观测（streamSeen 探针，能看出「接了没生效」）；④ 归档文的「未验证」一节最诚实：**强制中文的准确率代价从未测过**，并引了 EMNLP 2025 Findings (arXiv:2505.22888)、arXiv:2505.17407、arXiv:2508.14828——「force models to reason in the user's language improve readability and oversight but reduce answer accuracy」。
- 不适用之处：① 声明 `engines.dsh: >=0.2.2-rc.1 <0.3.0-0`，宿主升 0.3.x 后会被拒载（DSH 插件工具箱合并时就是因为这个整体失效）；② 只判开头（中段靠 360 字窗整段审）；③ 已归档不维护。

---

## 三、提示词工程 / 中文提示词仓库

| 项目 | 星标 | 要点 | 可取 / 不适用 |
|---|---|---|---|
| [f/awesome-chatgpt-prompts](https://github.com/f/awesome-chatgpt-prompts) | ⭐127k | CC0，prompts.chat 的上游合集 | 语言约束的常见写法可参考 / 面向单轮聊天，不适合推理链控制 |
| [x1xhlol/system-prompts-and-models-of-ai-tools](https://github.com/x1xhlol/system-prompts-and-models-of-ai-tools) | ⭐14.4 万 | 收录 Cursor、Devin、Claude Code、Windsurf 等商业工具的系统提示词 | 可观察生产级 prompt 的结构与语气 / 与中文思考不直接相关 |
| superpowers-zh | ⭐7.6k | obra/superpowers 的汉化 + 中文技能集（20 个） | 「中文文档/中文 code review/中文提交规范」的 prompt 素材 / 不解决语言漂移 |
| [CHENJIAMIAN/awesome-chatgpt-prompts-zh-CN](https://github.com/CHENJIAMIAN/awesome-chatgpt-prompts-zh-CN) | 未显示 | 2169 条提示词的中文翻译 | 中文语料 / 质量参差 |
| [Vipuser2023/chatgpt-prompts-chinese](https://github.com/Vipuser2023/chatgpt-prompts-chinese)、[Haoskyfog/chatgpt-prompts-chinese](https://github.com/Haoskyfog/chatgpt-prompts-chinese)、PlexPt/awesome-chatgpt-prompts-zh | 未显示 | 同类中文翻译版（5000+ 条等） | 同上 / 同上 |
| [ontonous/Opencode_CN](https://github.com/ontonous/Opencode_CN) | 未显示 | OpenCode 中文本地化分支：系统提示词、工具描述、智能体定义全面中文化 | 「让 AI 用中文思考而不只是界面汉化」的整库改法 / 与 DSH 插件模型不同 |

---

## 四、DeepSeek-R1/V3 思考语言相关的 issue 与实证

| 来源 | 内容 |
|---|---|
| [deepseek-ai/DeepSeek-R1#110](https://github.com/deepseek-ai/DeepSeek-R1/issues/110) | Language Confusion（英文提问出现中文） |
| [deepseek-ai/DeepSeek-R1#863](https://github.com/deepseek-ai/DeepSeek-R1/issues/863) | 【实证研究】50 次受控实验定位「中文 CoT 触发」，含根因分析——英文 prompt 下静默出现中文 reasoning |
| [deepseek-ai/DeepSeek-V3#1642](https://github.com/deepseek-ai/DeepSeek-V3/issues/1642) | 英文会话里偶尔回中文 |
| [CherryHQ/cherry-studio#2864](https://github.com/CherryHQ/cherry-studio/issues/2864) | RAG 之后 R1 的 thinking 经常转中文（即使对话是英文） |
| [AbuAnsari-06/deepseek-cot-language-investigation](https://github.com/AbuAnsari-06/deepseek-cot-language-investigation) | 对 #863 的复现工程（50 次控制实验 + 正式报告） |
| [DeepSeek-R1 Thoughtology (arXiv:2504.07128)](https://ar5iv.labs.arxiv.org/html/2504.07128) | 英文提问 vs 中文提问时推理更长/更短、文化价值取向不同 |
| Qlarify Labs《Reasoning model mixes languages on non-English/Chinese queries》 | R1 论文自己承认混语言 |
| ICLR 2026《Language Confusion Gate》 | 语言感知解码（模型自蒸馏）研究 |

> 共同结论：语言漂移是模型侧行为，提示词只能「影响」不能「锁死」；所以DSH 插件工具箱「提示词 + 流拦截 + 重采样」的双层设计方向是对的。

---

## 五、Top 5 可落地借鉴（面向DSH 插件工具箱 zh-gate）

| # | 借鉴点 | 来源 | 落到DSH 插件工具箱 |
|---|---|---|---|
| 1 | **「位置即权重」：把语言策略钉在 prompt 最上/最末** | xia-sc 的「钉在 system prompt 最末尾」；Len7183 的 order -1000000 | 现有 ZH_THINKING_RULES 是 order 11201（靠后）。可评估在 systemPrompt 段里加「末尾锚点」，同时保留每请求的 ZH_REMINDER_TEXT user 提醒——两层并存，而不是二选一 |
| 2 | **首句判据正则化 + 第二份实证** | ArthurZhu1992/dsh-zh-yayan（第一句必须含 U+4E00–U+9FFF；n=190/74 → 首句中文 1.1% 英文主导 vs 首句英文 81.1%） | 与 lib/core/zh.js 的 classifyHead / MIN_HEAD_EVIDENCE 交叉验证；把「不枚举黑名单」的正则化判据作为阈值回归的第二数据源 |
| 3 | **思考语言 / 回复语言两维解耦 + 设置档位** | Len7183 的「思考语言」设置项；Emck 的两维控制；jide315 的 reasoning 语言选择 | 把 zhThinking.mode 从 enforce/monitor 扩成「思考语言」选项；ZH_THINKING_RULES 里写明「回复语言跟随提问，代码/标识符保持原文」 |
| 4 | **常驻 section 之外要每轮锚点** | programerror233 的长会话实测（前两块 64.8% → 第 89 块回英文，整会话 5%–25%）；YoakeLight 每轮锚点；chjinhuu per-step 快照 | 现有「每条请求尾部 user 提醒」方向正确，不要只靠静态 system 段；可参考 chjinhuu 把提醒贴近每步 snapshot |
| 5 | **诚实的成本验证 + fail-open/熔断** | 小智归档文档「准确率代价从未测量」+ 3 篇论文；fail-open、熔断冷却、streamSeen 探针 | 下一迭代用 MMMLU 中文子集 / MATH-500 做「允许英文 vs 强制中文」A/B，写进发布门禁；保留 fail-open 与冷却 |

**另外两条可抄的小料**：① 「代码/命令/路径/API 名/报错原文保持英文」（dsh-lang-rule 的例外条款）应写进 ZH_THINKING_RULES；② 「默认展开思考行」（jide315 / wuaisaber）是中文思考的可见性配套，可作 UI 选项。

---

## 六、调研缺口（诚实）

1. GitHub 页面抓取被本机 SSRF 防护拦截，无法读 README 全文；实现思路是搜索摘要级，**未逐字核对**。
2. star 数来自搜索摘要快照（2026-12-15），可能滞后或与当前不一致（例如 yingjian666 有的渠道显示 23，有的显示 26）。
3. 「开源工程」里唯一做运行时强制的（小智）已归档；其余全部是提示词层。市场上没有「第二家」做流拦截重采样，这一点与小智归档文的自查（106 个同类条目无一做）一致。
4. 本调研没有做任何 A/B；准确率与 token 的代价数字都必须靠DSH 插件工具箱自己做评测补上。
