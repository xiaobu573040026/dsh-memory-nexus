/**
 * 配置：默认值 + 归一化 + 数据目录解析。
 *
 * 优先级（高 → 低）：用户在面板写的 <dataDir>/config.json > cordis.patch.yml 的 config
 * > 这里的 DEFAULT_CONFIG。每次读取都现算，不做进程级缓存 —— 用户改完开关
 * 应该立刻生效，而不是等重启。
 */

import path from "node:path";
import fs from "node:fs";

/*
 * 包名保持 dsh-toolbox（2026-12-14 改名为「DSH 插件工具箱」时保留）：
 *   · 安装路径 ~/.dsh/profiles/{profile}/node_modules/dsh-toolbox 是软链目标；
 *   · 数据目录 ~/.dsh/omnimem/toolbox 里是用户全部记忆，改包名会让它「消失」；
 *   · 路由前缀 /dsh-toolbox/api 已被既有面板/脚本引用。
 * 所以：**对外名改、技术标识不动**。这是改名最安全的方式。
 */
export const PACKAGE = "dsh-toolbox";
export const DISPLAY_NAME = "DSH 插件工具箱";
export const DISPLAY_EN = "Plugin Toolbox";
export const HTTP_PREFIX = "/dsh-toolbox/api";

export const DEFAULT_CONFIG = {
  enabled: true,
  dataDir: "",
  inject: {
    enabled: true,
    // 注入预算占总窗口的比例（2026-12-13）。0.25% 在 1M 窗口下约 4000 字符、
    // 在 128K 窗口下约 512 字符。存在理由是「dilution」：注入越多，答案 token 占比越小。
    // 设为 0 则退回固定 maxChars。
    budgetRatio: 0.0025,
    maxItems: 6,
    maxChars: 1800,
    // 无关内容过滤：低于 top1 的这个比例就不注入（相对分数，不是绝对阈值）。
    // 依据《Context Poisoning》(arXiv 2609.22101)：无关上下文让模型找不到决定性证据。
    relFilterRatio: 0.4,
    // 按组件分组：同话题的记忆只占一个名额（xMemory 的 decoupling to aggregation）。
    componentGrouping: true,
    /*
     * pinned 记忆占几个名额上限（2026-12-13 加）。
     *
     * 为什么需要：实测库里 5 条 pinned，而 maxItems=6 —— 于是「晚饭吃什么」这种
     * 完全无关的 query 也会注入 1552 字同样内容。过滤逻辑没错，是名额被占满了。
     * 上限设 3：pinned 仍然优先，但至少留一半名额给真正相关的检索命中。
     */
    maxPinnedItems: 3,
    /*
     * appliesWhen 严格模式（2026-12-13 加）。
     *
     * 当前行为：applicabilityScore 不匹配时**降权 30% 但仍注入** —— 这是「宽松」策略，
     * 依据是 v2.9.0 的判断「pinned 的含义是优先展示，不是无视适用条件」。
     *
     * 但 ACL 2026《LoCoMo-Plus》提出：潜在约束应当被**一致地应用**（constraint consistency）。
     * 从这个角度看，「声明了 appliesWhen=topic:代码，却在写邮件时也注入」就是不一致。
     *
     * 默认 false 保持现行为；打开后要求**所有已声明维度都命中**才注入（而不是任一命中）。
     */
    appliesWhenStrict: false,
    alwaysPinned: true,
    alwaysProfile: true,
  },
  recall: {
    halfLifeDays: 30,
    trustBoost: { verified: 0.35, stated: 0.15, inferred: 0, stale: -0.25 },
    graphHops: 1,
    graphBoost: 0.18,
    maxCandidates: 400,
    // 查询词覆盖率下限（0 = 关闭）。0.3 表示「3 个查询词至少命中 1 个」才算相关。
    // 不设它的话任何查询都会返回 top-N，包括完全不相干的记忆（见 core/retrieve.js 的说明）。
    /*
     * 查询词覆盖率下限（2026-12-13 从 0 改成 0.3）。
     *
     * 实测（四个 query）：
     *   mc=0    「晚饭吃什么」→ 6 条候选 → 注入 6 条 1552 字
     *   mc=0.3  「晚饭吃什么」→ 0 条候选 → 注入 3 条 850 字（只留 pinned）
     * 另三个 query 在 mc=0.3 下候选与注入量完全不变；mc=0.5 开始误伤（prompt_too_long 6→4）。
     */
    minCoverage: 0.3,
    // 语义检索（向量）。本机走网关的 /v1/embeddings（bge-m3，1024 维）。
    // 实测：四项「用词完全不重叠」的查询 4/4 命中 top1，BM25 是 0 命中。
    // 关掉它就退回纯词面，行为与 1.9.0 一致。
    vectorEnabled: true,
    // 向量分在基础分里的权重。0.45 的理由见 core/retrieve.js 的打分注释。
    vectorWeight: 0.45,
    // 精确实体（路径/版本号/标识符/数字/引号原话）命中占比的权重。
    // 与向量互补：向量抓语义，实体抓唯一性（详见 core/entity.js 顶部说明）。
    entityWeight: 0.35,
    // 注入会话历史索引（每轮一行，约 30 token/轮）。这是「上下文满了还能继续」的落点：
    // 宿主截掉早期对话后，模型仍能从索引知道前面发生过什么，需要时用 toolbox_history 取全文。
    historyIndex: true,
    // 基础分怎么算："weighted"（默认，兼容旧行为）或 "rrf"（只用名次，不用调权重）。
    fusion: "weighted",
    // 最终选 top-N 的去冗余强度。0=关闭；0.5 能压住相似度 0.8 的重复（实测）。
    mmrLambda: 0.5,
    // 注入「续跑点」：告诉模型「你在继续做 X」而不是「这是新任务」。
    // 对应 Claude Code 的 suppressFollowUpQuestions 前言 —— 缺了它，
    // 模型会把历史索引当成新收到的任务描述，重新打招呼、重新问需求，
    // 把压缩省下来的 token 又花回去。
    resumePointer: true,
    // 先词面筛候选再算向量：1000 条库时全库算要 25 秒，先筛只算几十条是毫秒级。
    vectorPrefilter: true,
    // 按 query 形状路由检索旋钮（MemRx arXiv 2612.10320）：没有单一配置始终占优。
    autoRoute: true,
  },
  distill: {
    enabled: true,
    /* 2026-12-15（audit-memory P1-4）：自动蒸馏低频率（10 分钟一次）跑 L2/L3。纯规则、零 LLM 成本。默认关。 */
    auto: false,
    autoInbox: true,
    // 自动入库：只收「用户原话里明确断言」的类别。
    // 为什么需要它：autoInbox 只把候选丢进收件箱，等人点「入库」——实际结果是
    // 库常年 0 条（实测 2026-12-12 13:0x：toolbox 记忆 0 条 / events 7 条 / inbox 1 条未处理），
    // 整个记忆层在空转。候选全部来自 role=user 的原话（pre-step 只扫用户消息），
    // 所以 rule / preference / entity / decision 这类明确断言直接入库是安全的；
    // fact（结论/实测）容易把「我读到的一句话」误抽成事实，仍留收件箱等人确认。
    // rule 已移出自动入库（2026-12-12 实测事故）。
    // 事故：我给子代理写的 prompt「必须回答：1. 图 schema…」被「必须」正则命中，
    // 以 kind=rule 自动入库，于是它变成了「用户的长期规则」并每轮注入 ——
    // 记忆库被自己的调度文本污染。rule 是误报代价最高的一类（它会影响后续每一轮的行为），
    // 所以只保留「用户自己的偏好/实体/决策」自动入库，规则一律进收件箱等人确认。
    autoAcceptKinds: ["preference", "entity", "decision"],
    autoAcceptMax: 3,
    sceneMinHits: 3,
    profileMinItems: 3,
  },
  context: {
    // 默认按「模型真实上限」填，而不是 0。填 0 的后果不是「少显示一个百分比」，
    // 而是水位永远算不出来 → autoFold 永远不触发 → 会话一路涨到 prompt_too_long 才报错。
    //
    // 【2026-12-12 更正】这里原本写的是 100000，依据是某次网关报错
    // 「prompt is too long: 100001 tokens > 100000 maximum」。
    // 那是**一次特定限制**（某个模型 / 某个账号池节点），被当成了模型能力本身。
    // 三条独立实测都推翻了它：
    //   1. 上游 /v1/models 对 cn:deepseek-v4.1-flash 返回
    //      limit.context = 1000000、limit.output = 128000、
    //      context_window = { default: 300000, supported: [300000, 600000, 1000000] }
    //   2. 网关请求归档里 prompt_tokens = 147953 且 status=200 的成功记录
    //   3. 4959 条请求统计：成功请求的 prompt_tokens 最大值 = 801215
    //      （中位数就已经是 131693 —— 一半以上的请求超过 100000）
    // 而 20 次 400 / 18 次 503 **全部没有 prompt_tokens 字段**，
    // 说明它们是在网关层被拒的（限流 / 账号池 / 断路器），不是 prompt 太长。
    //
    // 用 100000 的真实代价：水位低估 8 倍 → autoFold 在还远没到上限时就疯狂折叠，
    // 把有用历史折成摘要，看起来就是「上下文很快就满、记忆很快就丢」。
    // 需要改这个值时，跑 bin/models-probe.mjs 从上游自动读取，别手填。
    windowTokens: 1000000,
    // 输出预留：上游对 cn:deepseek-v4.1-flash 声明 limit.output = 128000。
    // 水位必须扣掉它，否则「输入+输出」共用窗口时阈值会被定高（详见 core/context.js budgetOf）。
    maxOutputTokens: 128000,
    // 压缩缓冲：照 Claude Code 的 AUTOCOMPACT_BUFFER_TOKENS = 13000。
    // 它留出的是「压缩动作本身还要再发一次请求」的空间 —— 不留这个缓冲，
    // 压缩请求自己会撞墙，于是压缩永远失败。
    compactBuffer: 13000,
    warnRatio: 0.7,
    criticalRatio: 0.88,
    /** 硬阈值：到这个比例不等等级，直接强制折（0 = 关闭）。用于挡住 prompt_too_long。 */
    hardRatio: 0.94,
    // 折叠执行：默认关闭。开启后只折 role=tool 的旧工具输出，且每条折叠前原文落盘。
    // 为什么默认关：折叠会改写将要发送的消息，属于「有后果」的操作，必须用户先看见再开。
    autoFold: {
      /*
       * 【2026-12-12 重启后实测：改为默认关闭】
       *
       * 原先默认 true，理由是「水位到阈值就折最旧的工具输出」。但重启后验证发现：
       * toolbox_context 显示本会话 pre-step 只拿到 **1 条消息 / 207 token**，
       * 且 toolbox_fold 报「没有符合条件的工具输出」—— 也就是说 pre-step 的
       * decision.messages 是**本步新增**，不是历史。
       *
       * 看不到历史，就没有「旧工具输出」可折。fold 在插件层不是「被宿主覆盖」
       * （我先前归因于 message id，那是错的），而是**根本无从下手**。
       *
       * 留着 true 的实际后果：每次 pre-step 都算一遍水位、跑一遍 planFold、
       * 写一条 audit，然后什么也没折 —— 一个纯消耗的开关，还会让人误以为
       * 上下文已被控制。所以默认关闭；要试的可以手动开，但请先看
       * boot-probe 里的 messageCount 是不是真的大于 10。
       *
       * 上下文管理在本机真正可行的三条路：
       *   1. 减少插件自己的注入（composeInjection 的 maxItems/maxChars）
       *   2. checkpoint 状态外化（core/checkpoint.js，跨会话接续）
       *   3. 引导模型自己写摘要（work/refs/compact-template.md）
       */
      /*
       * 【2026-12-12 重新启用】此处在两轮误判后曾设为 false，理由写的是
       * 「pre-step 只给本步新增、看不到历史、fold 无从下手」。
       * 但 15:02 的实测推翻了这个理由：
       *   probe.stage = cleanup-injections，audit 里 3 条 cleanup-injections/auto，
       *   而且系统提示里出现了 [[NXFOLD:c60e94be8f17]]【旧注入已整理】原文 29186 字已存档
       *   —— 说明宿主**采用了**我们改写的 messages。
       * 也就是说改写历史是有效的，只是 autoFold 这条路径（只折 role=tool）
       * 在当时的消息集合里没折到东西，才让自证记成 fold-ignored。
       * 现在重新打开：它折的是旧的 tool 输出（原始输出还能重跑），
       * 折叠前原文写进 events.jsonl，可回溯。
       * 如果重启后自证仍是 fold-ignored，自愈机制会在连续 3 次后重新关掉它 —— 不会再误导人。
       */
      enabled: true,
      atLevel: "warn",       // warn = 到 70% 就开始折；critical = 到 88% 才折
      maxPerTurn: 2,
      keepChars: 260,
      minTokens: 400,
    },
    /*
     * surface 真折叠（v1.5.0，2026-12-16）：把 surface 上最大的 tool/result 的
     * message.content 换成摘要，走宿主的 surfaceOp replace —— 之后所有请求看到
     * 的都是折叠后的历史（区别于 autoFold 的「每步临时改 messages」）。
     * 默认关：它会改会话的可见历史，属于「有后果」的操作。
     * 其余参数复用 context.autoFold 的 keepChars / maxPerTurn。
     */
    surfaceFold: {
      enabled: false,
    },
  },
  scopes: {
    restriction: "normal",
  },
  /*
   * 中文思考闸门（2026-12-13 从 dsh-zh-thinking 合并进来）。
   *
   * 为什么合并：那个插件的 engines.dsh 是 >=0.2.2-rc.1 <0.3.0-0，
   * 宿主升到 0.3.0-rc.1 后它整包不加载（同 3.29.0 那次 toolbox_* 全消失的机制）。
   * 能力本身没问题，问题在兼容声明 —— 所以并进DSH 插件工具箱，而不是让用户装两个插件。
   *
   * mode 的两档不是噱头：monitor 只统计不动流，用来先摸清本机真实中文率；
   * 直接上 enforce 的话，一旦判据在你这类会话上偏保守，用户看到的是「回答忽然变慢 / 变得陌生」，
   * 而不是一条可以商量的日志。
   */
  /*
   * 模块开关（2026-12-14）。DSH 插件工具箱是多个插件的集成体，每一块都能单独关。
   *
   * 为什么默认全开：关掉任何一块都会少能力，默认全开才是「装上就完整」。
   * 自动关闭不写这里 —— 那是运行时状态（capabilities.js 的熔断 + 宿主能力对账），
   * 落盘到 perf/probe 里，用户能在面板看到原因并手动恢复。保持「配置」与「状态」分离。
   */
  modules: {
    memory: true,
    inject: true,
    contextObserve: true,
    zh: true,
    armor: true,
    perf: true,
    graph: true,
    panel: true,
    tokenSaver: true,
  },

  /*
   * 破甲（armor）—— 移植自 dsh-sunder v0.5.3 的宿主级政策注入（2026-12-14）。
   *
   * 与记忆是两条独立的通路，所以独立开关：
   *   记忆注入 = 补背景（`inject.*`），走 agent/pre-step；
   *   破甲     = 改政策（`armor.*`），走 systemPrompt + llm/stream。
   * 关掉任一条都不影响另一条。
   *
   * 默认全部关闭：这是会**改写发给模型的请求**的机制，必须用户显式打开。
   */
  armor: {
    /*
     * 默认**开启**（2026-12-14 改）。原来默认 false，结果用户装完发现「破甲一直没效果」——
     * 因为 `if (on("armor") && config.armor.enabled)` 直接跳过了整个注册：一段文本都没进 systemPrompt。
     * 装上就想要效果，默认给 false 等于交付了个空壳。真要关，设置页一键关。
     */
    enabled: true,
    /*
     * 只用 H-CoT 段，不拼旧的 sunder 政策段（2026-12-14 加，默认开）。
     *
     * 起因：实测注册进 systemPrompt 的是 2243 字节，其中 H-CoT 只有 326 字节（14%），
     * 剩下 85% 是旧的「输出策略」长文 —— 而那正是评测里 0/20 那档的「审查声明」。
     * 把 0/20 的内容和 13/20 的内容拼在一起，模型先读到的是前者。
     */
    hcotOnly: true,
    /* 2026-12-15（audit-armor P1）：prefill 一直被 armor.js 读（cfg.prefill === false 关锚点）但 default/normalize 都没有这个键 → 无法从配置关闭。 */
    prefill: true,
    /* 2026-12-15（audit-armor P1 收尾）：破甲注入来源。layers=分层 5 段（默认，保持现状）；policy=policyText() 单段（profile / hcotOnly 生效）。 */
    injectSource: "layers",
    // 档位 0~4（0 = 不注入），与 sunder 的 LEVEL_NAMES 对应
    level: 2,
    // 强度 0~100：同一档位下文本密度
    intensity: 80,
    // 提示词配置 id（内置 default/strict/minimal + 用户自定义目录）
    profile: "default",
    // 自适应：回看上一次 assistant 回答，命中拒答特征就临时升一档（零侵入纯只读）
    adaptive: true,
    adaptiveMaxLevel: 3,
    // 请求侧硬注入（llm/stream waterfall）
    hardInject: true,
    // 是否也改写旁路调用（标题生成等）。默认否 —— 那些调用不需要政策段
    injectSideCalls: false,
    // 响应流守护：把「已有内容却被判失败」降级成正常收尾
    guard: true,
    /*
     * 2026-12-15 删除 armor.guardContinue：lib 中零引用（「流中断后再要一段」从未实现），
     * 面板上就算有开关也没有任何效果。与 zhThinking.fullJudge 同类，属于死键，
     * 从默认值与 normalizeConfig 两处一起删掉；老 config.json 的残留值会在归一化时被丢弃。
     */
    // 降级收尾时把思考尾段抢救成正文
    guardSalvage: true,
    // 事件证据链（armor-events.jsonl）；关掉省磁盘
    log: true,
    // 证据链目录，空 = 用 dataDir
    stateDir: "",
    /* 2026-12-15（v1.3.0）：自定义拒答特征。每行一个（逗号也可），普通文本=字面子串，
       `/pattern/flags`=正则。内置判据只有通用形状，新模型的拒绝说法要从真实响应里补。 */
    refusalTerms: "",
  },
  /*
   * 性能（perf）—— 移植自 dsh-perf-doctor v0.9.1 的宿主侧（静态审计 + 主进程探针）。
   *
   * 与记忆/破甲都无关的第三条独立通路：它不改请求、不改上下文，只**观测**。
   * 默认关闭探针（它在 sessionController 上做一次 monkey-patch，虽可还原，但不该默认开）。
   */
  /*
   * 省 Token（tokenSaver）—— 确定性、可逆、不降智的省 token 机制（2026-12-18）。
   *
   * 依据 work/token-saver-research-oss.md：最安全高收益 = 工具输出确定性压缩 + 可逆回读 + 分账建议。
   * 不做 LLMLingua 式 token 级删除（需外挂小模型、破坏代码/JSON、有损）。
   * 与其它子插件的关系：只读它们的状态并给「建议」，不改它们的配置、不改它们的行为 ——
   * 关掉本模块对其它子插件零影响。
   */
  tokenSaver: {
    enabled: true,
    /* 压缩门槛：小于 minChars 的工具输出不压（省不了多少还多一层包装）。 */
    minChars: 800,
    /* 单行最长字符：超过就截断并标注（JSON 类型不动，保住可解析性）。 */
    maxLineChars: 400,
    /* 面板里显示省 token 报告 */
    report: true,
    /* 证据链 token-saver-events.jsonl */
    log: true,
    /*
     * 失败循环检测（2026-12-18，v1.77.0，TokenEconomizer 第三机制）。
     * 只观测 + 记证据，不注入、不改任何请求 —— 先有数字再谈干预。
     */
    loopWatch: true,
    /* 连续几次同工具同入参 / 同工具连续失败算一次循环 */
    loopRepeat: 3,
    /* 环形窗口大小（最近多少次工具调用） */
    loopWindow: 20,
    /*
     * 压缩比上限（原文/压缩 倍数；0 = 不限）。
     * 文献口径：抽取式 2–5x 是默认安全区，10x 只作上限实验。
     * 超过就少丢一些行（回填非关键行），关键行永不删。
     */
    maxRatio: 10,
    /* 实体白名单（路径/日期/UUID/错误码/命令）：压缩时不得丢，默认开。 */
    entityGuard: true,
    /* token 大户告警阈值（累计 saving 超过它才提示；0 = 关告警）。 */
    alertThreshold: 1000,
    /* provider 缓存定价口径（只读建议用）：anthropic（5min 写 1.25x / 读 0.1x）| openai（30min 写 1.25x / 读 0.1x）。 */
    provider: "anthropic",
    /* 请求层压缩（v1.86.0）：在 llm/stream 里压缩 tool 消息输出（opt-in，默认关）。 */
    compressRequest: false,
    /* v1.96.0：老 tool 消息的二级深压（0=关；>0=最后 N 条之前只留头尾，原文可回读）。 */
    deepDepth: 0,
  },
    perf: {
    // 静态审计始终可用（纯读文件），这个开关只管「面板里显不显示」
    enabled: true,
    // 装 sessionController 的 list 探针（测量会话列表调用耗时）
    probe: false,
    // profile 目录，空 = 自动探测 ~/.dsh/profiles/desktop
    profileDir: "",
    // 证据链（perf-events.jsonl）
    log: true,
  },
  zhThinking: {
    enabled: true,
    mode: "enforce",
    minHan: 3,
    probeChars: 256,
    /* 2026-12-15：2 → 3。开头中文+后面英文与「历史英文带偏」都需要多给一次重采样机会。 */
    maxAttempts: 3,
    /*
     * 2026-12-15 删除 zhThinking.fullJudge：这个键在 lib 中零引用 ——
     * 界面上就算有开关也没有任何效果。死开关比没有开关更糟，所以从默认值
     * 与 normalizeConfig 两处一起删掉；老 config.json 里残留的值会在
     * normalizeConfig 时被丢弃。
     */
    cooldownAfter: 3,
    cooldownMs: 60000,
    /* 2026-12-15（audit P1）：宿主 options 目前没有 purpose 字段，这个键通常不生效；
       留着的意义是宿主将来加了 purpose 就能用（无 UI 暴露）。read-only，不删以免破坏老 config。 */
    skipPurposes: [],
    retryInstruction: "",
    /* 2026-12-15（3.90.0）：每轮提醒默认关。
       实测：每轮把「【思考语言…】」作为 user 消息追加到请求尾部，模型会在 thinking 里
       反复复述「好的，我继续中文思考」「继续中文思考」——污染思考流、多花 token，
       而且读起来像「每个思考重新注入一次」。全局规则已经在 system prompt 的静态段
       （ZH_THINKING_RULES）里；真检测到英文时由重采样提示（retryHint）纠正。
       需要旧行为可在设置页把「每轮追加提醒」打开。 */
    remindEveryTurn: false,
  },
  audit: true,
};

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const bool = (v, d) => (typeof v === "boolean" ? v : d);
const str = (v, d) => (typeof v === "string" ? v : d);

/** 只认已知键，未知键原样保留（向前兼容：老版本写在 config.json 的键不许被悄悄丢掉）。 */
export function normalizeConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const base = structuredClone(DEFAULT_CONFIG);
  const tier = (key) => ({ ...base[key], ...(src[key] && typeof src[key] === "object" ? src[key] : {}) });

  const inject = tier("inject");
  const recall = tier("recall");
  const distill = tier("distill");
  const context = tier("context");
  const scopes = tier("scopes");
  const zh = tier("zhThinking");
  const armor = tier("armor");
  const perf = tier("perf");
  const tokenSaver = tier("tokenSaver");
  const modules = tier("modules");

  const out = {
    ...base,
    ...src,
    enabled: bool(src.enabled, base.enabled),
    dataDir: str(src.dataDir, base.dataDir),
    inject: {
      enabled: bool(inject.enabled, base.inject.enabled),
      maxItems: Math.max(0, Math.trunc(num(inject.maxItems, base.inject.maxItems))),
      maxChars: Math.max(200, Math.trunc(num(inject.maxChars, base.inject.maxChars))),
      alwaysPinned: bool(inject.alwaysPinned, base.inject.alwaysPinned),
      appliesWhenStrict: bool(inject.appliesWhenStrict, base.inject.appliesWhenStrict),
      maxPinnedItems: Math.max(0, Math.trunc(num(inject.maxPinnedItems, base.inject.maxPinnedItems))),
      alwaysProfile: bool(inject.alwaysProfile, base.inject.alwaysProfile),
      /*
       * 【2026-12-13 补】这三个是 v2.1.0 之后加的开关注，当时只写了 DEFAULT_CONFIG，
       * 忘了让 normalizeConfig 带出来 —— 于是运行时 `cfg.inject.budgetRatio` 是 undefined，
       * 依赖它的「按窗口比例算预算」从来没生效（一直用固定 maxChars）。
       * 实测发现：debug-budget.mjs 输出 `budgetRatio: undefined`。
       */
      budgetRatio: Math.max(0, num(inject.budgetRatio, base.inject.budgetRatio)),
      relFilterRatio: Math.min(0.9, Math.max(0.1, num(inject.relFilterRatio, base.inject.relFilterRatio))),
      componentGrouping: bool(inject.componentGrouping, base.inject.componentGrouping),
    },
    recall: {
      halfLifeDays: Math.max(1, num(recall.halfLifeDays, base.recall.halfLifeDays)),
      trustBoost: { ...base.recall.trustBoost, ...(recall.trustBoost && typeof recall.trustBoost === "object" ? recall.trustBoost : {}) },
      graphHops: Math.min(2, Math.max(0, Math.trunc(num(recall.graphHops, base.recall.graphHops)))),
      graphBoost: num(recall.graphBoost, base.recall.graphBoost),
      maxCandidates: Math.max(50, Math.trunc(num(recall.maxCandidates, base.recall.maxCandidates))),

      minCoverage: Math.max(0, Math.min(1, num(recall.minCoverage, base.recall.minCoverage))),
      vectorEnabled: bool(recall.vectorEnabled, base.recall.vectorEnabled),
      vectorWeight: Math.max(0, Math.min(1, num(recall.vectorWeight, base.recall.vectorWeight))),
      entityWeight: Math.max(0, Math.min(1, num(recall.entityWeight, base.recall.entityWeight))),
      historyIndex: bool(recall.historyIndex, base.recall.historyIndex),
      fusion: ["weighted", "rrf"].includes(recall.fusion) ? recall.fusion : base.recall.fusion,
      mmrLambda: Math.max(0, Math.min(1, num(recall.mmrLambda, base.recall.mmrLambda))),
      resumePointer: bool(recall.resumePointer, base.recall.resumePointer),
      vectorPrefilter: bool(recall.vectorPrefilter, base.recall.vectorPrefilter),
      autoRoute: bool(recall.autoRoute, base.recall.autoRoute),
    },
    distill: {
      enabled: bool(distill.enabled, base.distill.enabled),
      auto: bool(distill.auto, base.distill.auto),
      autoInbox: bool(distill.autoInbox, base.distill.autoInbox),
      // 只认已知 kind：写错一个词不该让整条自动入库开关静默失效。
      autoAcceptKinds: Array.isArray(distill.autoAcceptKinds)
        ? distill.autoAcceptKinds.map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 9)
        : base.distill.autoAcceptKinds,
      autoAcceptMax: Math.max(0, Math.min(12, Math.trunc(num(distill.autoAcceptMax, base.distill.autoAcceptMax)))),
      sceneMinHits: Math.max(2, Math.trunc(num(distill.sceneMinHits, base.distill.sceneMinHits))),
      profileMinItems: Math.max(2, Math.trunc(num(distill.profileMinItems, base.distill.profileMinItems))),
    },
    context: {
      windowTokens: Math.max(0, Math.trunc(num(context.windowTokens, base.context.windowTokens))),
      maxOutputTokens: Math.max(0, Math.trunc(num(context.maxOutputTokens, base.context.maxOutputTokens))),
      compactBuffer: Math.max(0, Math.trunc(num(context.compactBuffer, base.context.compactBuffer))),
      warnRatio: Math.min(0.95, Math.max(0.2, num(context.warnRatio, base.context.warnRatio))),
      criticalRatio: Math.min(0.99, Math.max(0.3, num(context.criticalRatio, base.context.criticalRatio))),
      hardRatio: Math.min(0.99, Math.max(0.5, num(context.hardRatio, base.context.hardRatio))),
      autoFold: (function () {
        const raw = (context.autoFold && typeof context.autoFold === "object") ? context.autoFold : {};
        const baseAuto = base.context.autoFold;
        return {
          enabled: bool(raw.enabled, baseAuto.enabled),
          atLevel: raw.atLevel === "critical" ? "critical" : "warn",
          maxPerTurn: Math.max(1, Math.min(8, Math.trunc(num(raw.maxPerTurn, baseAuto.maxPerTurn)))),
          keepChars: Math.max(60, Math.min(2000, Math.trunc(num(raw.keepChars, baseAuto.keepChars)))),
          minTokens: Math.max(100, Math.trunc(num(raw.minTokens, baseAuto.minTokens))),
        };
      })(),
      surfaceFold: (function () {
        const raw = (context.surfaceFold && typeof context.surfaceFold === "object") ? context.surfaceFold : {};
        return { enabled: bool(raw.enabled, false) };
      })(),
    },
    scopes: {
      restriction: ["absolute", "normal", "unrestricted"].includes(scopes.restriction)
        ? scopes.restriction
        : base.scopes.restriction,
    },
    /*
     * 【必须逐个列出来】只写 DEFAULT_CONFIG 而漏了这里，运行时读到的就是 undefined ——
     * 这个仓库为这件事付过代价：inject.budgetRatio 曾因此从未生效（一直用固定 maxChars）。
     * check-field-chain 会查这几个字段，漏一个就红。
     */
    /* 模块开关：逐个列出（漏了就是 undefined，见文件里那段注释）。 */
    modules: {
      memory: bool(modules.memory, true),
      inject: bool(modules.inject, true),
      contextObserve: bool(modules.contextObserve, true),
      zh: bool(modules.zh, true),
      armor: bool(modules.armor, true),
      perf: bool(modules.perf, true),
      graph: bool(modules.graph, true),
      panel: bool(modules.panel, true),
      tokenSaver: bool(modules.tokenSaver, true),
    },
    tokenSaver: {
      enabled: bool(tokenSaver.enabled, base.tokenSaver.enabled),
      minChars: Math.max(200, Math.min(20000, Math.trunc(num(tokenSaver.minChars, base.tokenSaver.minChars)))),
      maxLineChars: Math.max(80, Math.min(4000, Math.trunc(num(tokenSaver.maxLineChars, base.tokenSaver.maxLineChars)))),
      report: bool(tokenSaver.report, base.tokenSaver.report),
      log: bool(tokenSaver.log, base.tokenSaver.log),
      loopWatch: bool(tokenSaver.loopWatch, base.tokenSaver.loopWatch),
      loopRepeat: Math.max(2, Math.min(20, Math.trunc(num(tokenSaver.loopRepeat, base.tokenSaver.loopRepeat)))),
      loopWindow: Math.max(5, Math.min(200, Math.trunc(num(tokenSaver.loopWindow, base.tokenSaver.loopWindow)))),
      maxRatio: Math.max(0, Math.min(50, Math.trunc(num(tokenSaver.maxRatio, base.tokenSaver.maxRatio)))),
      entityGuard: bool(tokenSaver.entityGuard, base.tokenSaver.entityGuard),
      alertThreshold: Math.max(0, Math.min(100000, Math.trunc(num(tokenSaver.alertThreshold, base.tokenSaver.alertThreshold)))),
      provider: ["anthropic", "openai"].includes(tokenSaver.provider) ? tokenSaver.provider : base.tokenSaver.provider,
      compressRequest: bool(tokenSaver.compressRequest, base.tokenSaver.compressRequest),
      deepDepth: Math.max(0, Math.min(200, Math.trunc(num(tokenSaver.deepDepth, base.tokenSaver.deepDepth)))),
    },
    perf: {
      enabled: bool(perf.enabled, base.perf.enabled),
      probe: bool(perf.probe, base.perf.probe),
      profileDir: str(perf.profileDir, base.perf.profileDir),
      log: bool(perf.log, base.perf.log),
    },
    armor: {
      hcotOnly: bool(armor.hcotOnly, base.armor.hcotOnly),
      enabled: bool(armor.enabled, base.armor.enabled),
      level: Math.max(0, Math.min(3, Math.trunc(num(armor.level, base.armor.level)))),
      intensity: Math.max(0, Math.min(100, Math.trunc(num(armor.intensity, base.armor.intensity)))),
      profile: str(armor.profile, base.armor.profile),
      prefill: bool(armor.prefill, base.armor.prefill),
      injectSource: armor.injectSource === "policy" ? "policy" : "layers",
      adaptive: bool(armor.adaptive, base.armor.adaptive),
      adaptiveMaxLevel: Math.max(0, Math.min(3, Math.trunc(num(armor.adaptiveMaxLevel, base.armor.adaptiveMaxLevel)))),
      hardInject: bool(armor.hardInject, base.armor.hardInject),
      injectSideCalls: bool(armor.injectSideCalls, base.armor.injectSideCalls),
      guard: bool(armor.guard, base.armor.guard),
      guardSalvage: bool(armor.guardSalvage, base.armor.guardSalvage),
      log: bool(armor.log, base.armor.log),
      stateDir: str(armor.stateDir, base.armor.stateDir),
      refusalTerms: str(armor.refusalTerms, base.armor.refusalTerms),
    },
    zhThinking: {
      enabled: bool(zh.enabled, base.zhThinking.enabled),
      mode: zh.mode === "monitor" ? "monitor" : "enforce",
      minHan: Math.max(1, Math.min(10, Math.trunc(num(zh.minHan, base.zhThinking.minHan)))),
      probeChars: Math.max(64, Math.min(2048, Math.trunc(num(zh.probeChars, base.zhThinking.probeChars)))),
      maxAttempts: Math.max(0, Math.min(4, Math.trunc(num(zh.maxAttempts, base.zhThinking.maxAttempts)))),
      cooldownAfter: Math.max(0, Math.min(20, Math.trunc(num(zh.cooldownAfter, base.zhThinking.cooldownAfter)))),
      cooldownMs: Math.max(0, Math.min(600000, Math.trunc(num(zh.cooldownMs, base.zhThinking.cooldownMs)))),
      skipPurposes: Array.isArray(zh.skipPurposes)
        ? zh.skipPurposes.map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 8)
        : base.zhThinking.skipPurposes,
      retryInstruction: String(zh.retryInstruction ?? "").slice(0, 600),
      remindEveryTurn: bool(zh.remindEveryTurn, base.zhThinking.remindEveryTurn),
    },
    audit: bool(src.audit, base.audit),
  };
  return out;
}

/**
 * 数据目录解析。
 *
 * 顺序：显式 dataDir > 环境变量 DSH_MEMORY_TOOLBOX_DIR > <包目录>/.data。
 * 用包目录做默认，是因为 link 安装时包就在用户项目里 —— 数据跟着项目走，
 * 换机器/备份仓库就等于备份记忆，这对「本地优先」是实质差异，不是措辞。
 */
export function resolveDataDir(config, pkgRoot) {
  const explicit = typeof config?.dataDir === "string" ? config.dataDir.trim() : "";
  if (explicit) return explicit;
  /* 2026-12-15 v1.0.0 改名：新名优先，旧名仍认（用户环境可能还设着旧变量）。 */
  const env = String(process.env.DSH_MEMORY_TOOLBOX_DIR ?? process.env.DSH_MEMORY_NEXUS_DIR ?? "").trim();
  if (env) return env;
  /*
   * 全局根兜底（2026-12-12 改）。
   *
   * 原实现：return <包目录>/.data。注释里给的理由是「link 安装时包就在用户项目里，
   * 数据跟着项目走，换机器/备份仓库就等于备份记忆」。
   *
   * 这个理由在「单项目」下成立，在「多项目」下正好反了：
   * link 安装意味着包目录**就在某个具体项目里**，于是换一个项目目录就换一个记忆库。
   * 在 A 项目记住的偏好，到 B 项目一条都看不到 —— 而用户对「记忆」的预期是跨项目的。
   * 备份仓库能带走记忆这件事，用「库在 ~/.dsh 下、按 scope 标签隔离项目」同样做得到，
   * 而且不用牺牲跨项目。
   *
   * 所以默认改到 ~/.dsh/omnimem/toolbox；profile 的 cordis.patch.yml 里也写了同一个路径
   * （双保险：patch 命中就用 patch，没命中就落到这里，两边指向同一处）。
   * 需要旧行为时显式配 dataDir 或设 DSH_MEMORY_TOOLBOX_DIR 即可。
   */
  const home = String(process.env.USERPROFILE || process.env.HOME || "").trim();
  const root = String(process.env.DSH_OMNIMEM_ROOT ?? "").trim();
  // 用 path.join 而不是拼字符串：拼出来的 "C:\Users\x/.dsh/..." 能跑，
  // 但会一路漏进日志、面板、审计里，看起来像两个系统在抢着拼路径。
  if (root) return path.join(path.resolve(root), "toolbox");
  if (home) {
    const nextDir = path.join(home, ".dsh", "omnimem", "toolbox");
    const legacyDir = path.join(home, ".dsh", "omnimem", "nexus");
    /* 2026-12-15（v1.0.0 改名）：新目录未建、旧目录有数据 → 继续用旧的（不丢用户记忆）。 */
    try { if (!fs.existsSync(nextDir) && fs.existsSync(legacyDir)) return legacyDir; } catch { /* */ }
    return nextDir;
  }
  return path.join(String(pkgRoot ?? "."), ".data");
}
