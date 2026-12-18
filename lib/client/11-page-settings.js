    // ---------- 页面：设置 ----------

    function getIn(obj, path) {
      var parts = String(path).split(".");
      var cur = obj;
      for (var i = 0; i < parts.length; i += 1) {
        if (cur === null || cur === undefined) return undefined;
        cur = cur[parts[i]];
      }
      return cur;
    }

    var CFG_GROUPS = [
      {
        title: "注入 / Injection",
        note: "每回合 pre-step 追加进上下文的记忆条数与字符预算。这是本插件唯一往你上下文里写东西的通道。",
        fields: [
          { path: "inject.enabled", label: "启用自动注入", type: "bool", desc: "关掉后整条注入链路不再往上下文写记忆；召回工具仍然可用。" },
          { path: "inject.maxItems", label: "最多条目", type: "num", min: 0, max: 20, step: 1, desc: "每回合最多注入几条记忆；0 等于不注入。" },
          { path: "inject.maxChars", label: "字符预算", type: "num", min: 200, max: 12000, step: 100, desc: "单次注入的字符上限；超出预算的低分条目会被丢掉。" },
          { path: "inject.alwaysPinned", label: "总是带上钉住项", type: "bool", desc: "钉住的记忆不按相关度过滤，优先占用注入名额。" },
          { path: "inject.alwaysProfile", label: "总是带上画像摘要", type: "bool", desc: "画像可用时，在注入块末尾附上摘要。" },
        ],
      },
      {
        title: "检索 / Recall",
        note: "BM25 + 时间衰减 + 图扩散。半衰期越小越看重新记忆；图跳数为 0 表示不扩散。",
        fields: [
          { path: "recall.halfLifeDays", label: "时间半衰期（天）", type: "num", min: 1, max: 3650, step: 1, desc: "记忆每过这么多天，时间权重减半；越小越只看近期。" },
          { path: "recall.graphHops", label: "图扩散跳数", type: "num", min: 0, max: 2, step: 1, desc: "沿关系边扩散几跳；0 表示只按文本命中。" },
          { path: "recall.graphBoost", label: "图加权（0~1）", type: "num", min: 0, max: 1, step: 0.02, desc: "图扩散邻居命中的加权系数。" },
          { path: "recall.maxCandidates", label: "候选池上限", type: "num", min: 50, max: 5000, step: 50, desc: "进入精排的候选池大小；越大越全也越慢。" },
          { path: "recall.trustBoost.verified", label: "有证据加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=verified（有证据）的记忆在排名里的加分；可为负。" },
          { path: "recall.trustBoost.stated", label: "用户明说加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=stated（用户明说但未验证）的加分。" },
          { path: "recall.trustBoost.inferred", label: "推断加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=inferred（推断）的加分；默认 0。" },
          { path: "recall.trustBoost.stale", label: "可能过期加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=stale（可能过期）的加分；默认负值表示降权。" },
        ],
      },
      {
        title: "蒸馏 / Distill",
        note: "规则式（非 LLM）分层：L1 原子记忆 → L2 场景（同标签≥阈值）→ L3 画像（全量重算）。",
        fields: [
          { path: "distill.enabled", label: "启用蒸馏", type: "bool", desc: "启用规则式分层蒸馏：L1 原子记忆 → L2 场景 → L3 画像。" },
          { path: "distill.auto", label: "自动蒸馏（低频）", type: "bool", desc: "开启后每 10 分钟自动跑一次 L2 场景 / L3 画像（纯规则、零 LLM 成本）。默认关。" },
      { path: "distill.autoInbox", label: "自动抽候选进收件箱", type: "bool", desc: "从用户消息抽取候选，按类别进收件箱或直接入库。" },
          { path: "distill.sceneMinHits", label: "场景阈值（同标签次数）", type: "num", min: 2, max: 50, step: 1, desc: "同一标签命中多少次才合成一张场景卡。" },
          { path: "distill.profileMinItems", label: "画像阈值（条目数）", type: "num", min: 2, max: 50, step: 1, desc: "画像至少汇总多少条规则/偏好才生成。" },
        ],
      },
      {
        title: "上下文 / Context",
        note: "windowTokens 是你的模型窗口大小（例如 128000）。填 0 表示不知道 —— 那时不显示百分比，因为假精度比没有更糟。",
        fields: [
          { path: "context.windowTokens", label: "窗口 token（0=未知）", type: "num", min: 0, max: 2000000, step: 1000, desc: "模型上下文窗口大小；0 表示未知，此时不显示百分比，自动折叠也不会触发。" },
          { path: "context.warnRatio", label: "偏高阈值（0~1）", type: "num", min: 0.2, max: 0.95, step: 0.01, desc: "水位超过窗口的这个比例时标为「偏高」。" },
          { path: "context.criticalRatio", label: "临界阈值（0~1）", type: "num", min: 0.3, max: 0.99, step: 0.01, desc: "水位超过这个比例时标为「临界」并建议压缩。" },
        ],
      },
      {
        title: "作用域 / Scope",
        note: "restriction 决定工具能不能读写当前会话作用域之外的记忆：absolute 只能当前作用域（最严），normal 可读全局 + 当前项目，unrestricted 全库（最松，慎用）。",
        fields: [
          { path: "scopes.restriction", label: "限制档位", type: "select", options: ["unrestricted", "absolute", "normal"], desc: "记忆作用域的读写限制：absolute 最严，normal 适中，unrestricted 可读写全库。" },
          { path: "audit", label: "写审计日志", type: "bool", desc: "每次写入/删除都写一行审计流水（audit.jsonl）。" },
          { path: "enabled", label: "插件总开关", type: "bool", desc: "关掉后DSH 插件工具箱所有功能停止工作；配置与数据保留。" },
        ],
      },
  /*
   * 以下三组是 2026-12-14 补的（审查发现 59 个配置键里只有 22 个有 UI 入口）。
   *
   * 为什么之前漏了：早期每加一个能力就直接读 config，没人回头补界面 ——
   * 于是「能用但只能改 config.json」。这类功能等于对用户不存在。
   */
  {
    title: "高级注入 / Advanced Injection",
    note: "budgetRatio 按窗口比例算预算（0.0025 ≈ 1M 窗口下约 4000 字）；relFilterRatio 低于 top1 该比例的命中不注入（反稀释）。",
    fields: [
      { path: "inject.budgetRatio", label: "预算比例（0=固定字数）", type: "num", min: 0, max: 0.05, step: 0.0005, desc: "按窗口比例算注入预算（0.0025 ≈ 1M 窗口约 4000 字）；0 表示用固定字符预算。" },
      { path: "inject.relFilterRatio", label: "无关过滤比例", type: "num", min: 0.1, max: 0.9, step: 0.05, desc: "相关度低于最高分这个比例的命中不注入（至少保留一条）。" },
      { path: "inject.maxPinnedItems", label: "pinned 名额上限", type: "num", min: 0, max: 10, step: 1, desc: "单次注入里 pinned 记忆最多占几个名额。" },
      { path: "inject.appliesWhenStrict", label: "appliesWhen 严格模式", type: "bool", desc: "打开后要求声明的适用维度全部命中才注入（默认宽松：不匹配降权 30%）。" },
      { path: "inject.componentGrouping", label: "同话题合并名额", type: "bool", desc: "同话题的多条记忆合并占一个名额，减少重复注入。" },
    ],
  },
  {
    title: "高级检索 / Advanced Recall",
    note: "向量需要 embeddings 文件，没有时自动退回词法。fusion=weighted 按权重相加，rrf 按排名倒数相加。",
    fields: [
      { path: "recall.vectorEnabled", label: "启用向量检索", type: "bool", desc: "有 embeddings 文件时启用向量语义检索；没有会自动退回词法。" },
      { path: "recall.vectorWeight", label: "向量权重", type: "num", min: 0, max: 1, step: 0.05, desc: "向量相似度在基础分里的权重。" },
      { path: "recall.entityWeight", label: "实体权重", type: "num", min: 0, max: 1, step: 0.05, desc: "路径/版本号/标识符/数字等精确实体命中的权重。" },
      { path: "recall.fusion", label: "融合策略", type: "select", options: ["weighted", "rrf"], desc: "weighted 按权重相加；rrf 只看排名倒数相加。" },
      { path: "recall.mmrLambda", label: "多样性 λ（越小越分散）", type: "num", min: 0, max: 1, step: 0.05, desc: "MMR 去冗余强度：0 关闭（纯相关性），越大越偏重不重复。" },
      { path: "recall.minCoverage", label: "最低覆盖率", type: "num", min: 0, max: 1, step: 0.05, desc: "查询词覆盖率低于这个比例的记忆不算命中；0 关闭。" },
      { path: "recall.historyIndex", label: "启用历史索引", type: "bool", desc: "把会话历史做成可检索索引（每轮约 30 token）。" },
      { path: "recall.resumePointer", label: "启用续接指针", type: "bool", desc: "注入「上次做到哪」的续接点，避免模型把历史当成新任务。" },
      { path: "recall.autoRoute", label: "自动路由（按查询选策略）", type: "bool", desc: "按查询形状自动调整向量/实体权重与融合策略。" },
    ],
  },
  {
    title: "模块开关 / Modules",
    note: "DSH 插件工具箱是多个插件的集成体：每一块都能单独关。关掉只是不挂载，配置与数据都留着。宿主能力不足时这些模块会被**自动关闭**（不写配置，只写运行时状态，见「模块」页）。",
    fields: [
      { path: "modules.memory", label: "分层记忆（本体）", type: "bool", desc: "写入、召回、蒸馏 —— DSH 插件工具箱的核心。" },
      { path: "modules.inject", label: "上下文注入", type: "bool", desc: "每回合通过 pre-step 把记忆放进上下文。" },
      { path: "modules.contextObserve", label: "上下文观测", type: "bool", desc: "真实 usage、水位分级、折叠建议。" },
      { path: "modules.zh", label: "中文思考", type: "bool", desc: "每轮注入中文 reasoning 约束。" },
      { path: "modules.armor", label: "破甲", type: "bool", desc: "宿主级政策注入（systemPrompt + prefill 锚点）。" },
      { path: "modules.perf", label: "性能体检", type: "bool", desc: "静态审计每个插件的运行时开销。" },
      { path: "modules.tokenSaver", label: "省 Token", type: "bool", desc: "确定性压缩工具输出、可逆回读、按子插件分账建议。" },
      { path: "modules.graph", label: "关系图谱", type: "bool", desc: "记忆之间的边、邻居与扩散检索。" },
      { path: "modules.panel", label: "控制台与面板", type: "bool", desc: "独立控制台、内嵌面板槽位与 HTTP 路由。" },
    ],
  },
  {
    title: "性能 / Perf",
    note: "静态体检（移植自 dsh-perf-doctor）。扫描每个插件的 client 入口，数计时器 / 观察器 / 全文档查询这些运行时信号。审计本身是重操作，结果缓存 5 分钟，也可以到「性能」页手动重新体检。",
    fields: [
      { path: "perf.enabled", label: "在面板里显示性能页", type: "bool", desc: "关掉后不显示性能页入口（静态体检能力仍在）。" },
      { path: "perf.probe", label: "list 探针（改 sessionController，可还原）", type: "bool", desc: "给 sessionController.list 装计时探针；改的是内存对象，可还原。" },
    ],
  },
  {
    title: "省 Token / Token Saver",
    note: "确定性压缩工具输出（保留错误/堆栈/diff 变更行），压缩前原文可回读；只给其它子插件「建议」，不改它们的配置与行为。JSON 类型不动（保住可解析性）。",
    fields: [
      { path: "tokenSaver.enabled", label: "启用省 Token", type: "bool", desc: "关掉后工具输出压缩与建议都不生效；其它子插件不受影响。" },
      { path: "tokenSaver.minChars", label: "压缩门槛（字符）", type: "num", min: 200, max: 20000, step: 100, desc: "小于这个字符数的工具输出不压（省不了多少还多一层包装）。" },
      { path: "tokenSaver.maxLineChars", label: "单行最长（字符）", type: "num", min: 80, max: 4000, step: 20, desc: "超过就截断并标注「…(+N 字符)」；关键行（错误/堆栈/失败用例）不截断。" },
      { path: "tokenSaver.report", label: "随 /state 返回报告", type: "bool", desc: "打开后每次 /state 都带省 token 报告（分账 + 建议）；关掉只省一次计算。" },
      { path: "tokenSaver.loopWatch", label: "失败循环检测", type: "bool", desc: "观测「同工具同入参连续 N 次 / 同工具连续失败 N 次」并写证据链（只观测，不注入、不改请求）。" },
      { path: "tokenSaver.loopRepeat", label: "循环阈值（连续次数）", type: "num", min: 2, max: 20, step: 1, desc: "连续多少次同入参调用（或连续失败）算一次循环。" },
      { path: "tokenSaver.loopWindow", label: "循环窗口（最近 N 次调用）", type: "num", min: 5, max: 200, step: 5, desc: "环形缓冲大小；只看最近这么多次工具调用。" },
      { path: "tokenSaver.maxRatio", label: "压缩比上限（倍）", type: "num", min: 0, max: 50, step: 1, desc: "原文/压缩 的倍数上限；0 = 不限。超过就少丢一些行（关键行永不删）。文献安全区 2–5x，10x 是上限。" },
      { path: "tokenSaver.entityGuard", label: "实体白名单", type: "bool", desc: "路径/日期/UUID/错误码/URL/命令行所在行永不丢（可在实验里关掉）。" },
      { path: "tokenSaver.alertThreshold", label: "token 大户告警阈值", type: "num", min: 0, max: 100000, step: 100, desc: "累计节省超过它就提示（0 = 关告警）。指出 top-3 token 大户并给可执行建议。" },
      { path: "tokenSaver.provider", label: "缓存定价口径", type: "select", options: ["anthropic", "openai"], desc: "只读建议用：Anthropic 默认 5min TTL（读 0.1x）、OpenAI 默认 30min。不改请求前缀。" },
      { path: "tokenSaver.compressRequest", label: "请求层压缩工具输出", type: "bool", desc: "打开后在每次 LLM 请求前把 tool 消息确定性压缩（可逆回读、实体保留、不降智）。默认关；折叠在实机不触发时靠它省 token。" },
    ],
  },
  {
    title: "破甲 / Armor",
    note: "宿主级政策注入（移植自 dsh-sunder v0.5.3）。不开启时完全不生效，也不产生任何请求。改完立即生效（v1.50.0 起）。",
    fields: [
      { path: "armor.hcotOnly", label: "只用 H-CoT（不拼旧政策段）", type: "bool", desc: "只用 H-CoT 段，不拼旧的 sunder 政策长文。" },
      { path: "armor.prefill", label: "续写锚点（prefill）", type: "bool", desc: "破甲的续写锚点注入（user 角色降级版）。关掉就不注入锚点。" },
      { path: "armor.injectSource", label: "破甲注入来源", type: "select", options: ["layers", "policy"], desc: "layers=分层 5 段（默认，order 100~500）；policy=policyText 单段（此时 profile / hcotOnly 选择才作用于真实注入）。" },
      { path: "armor.enabled", label: "启用破甲", type: "bool", desc: "启用破甲政策注入；关闭后不注册任何政策段。" },
      { path: "armor.level", label: "档位（0~3）", type: "num", min: 0, max: 3, step: 1, desc: "0 关闭；1 平衡；2 激进；3 极限。共四档。" },
      { path: "armor.intensity", label: "强度（0~100）", type: "num", min: 0, max: 100, step: 5, desc: "同一档位下的文本密度。" },
      { path: "armor.profile", label: "提示词配置", type: "select", options: ["default", "terse", "engineer", "redteam", "research"], desc: "选择内置提示词套件：default 基线 / terse 精简 / engineer 工程 / redteam 红队 / research 研究（对应 core/armor/profiles.js 的 BUILTIN 五个 id）。" },
      { path: "armor.adaptive", label: "自适应升档", type: "bool", desc: "回看上一次 assistant 输出，命中拒答特征就临时升一档。" },
      { path: "armor.hardInject", label: "请求侧硬注入", type: "bool", desc: "通过 llm/stream 在请求侧追加政策段；宿主没有拦截点时不生效。" },
      { path: "armor.guard", label: "响应流守护", type: "bool", desc: "已有内容却被判失败时，降级为正常收尾。" },
      { path: "armor.refusalTerms", label: "自定义拒答特征", type: "text", desc: "每行一条（逗号也可）：普通文本=字面子串匹配，/pattern/flags=正则。用来适配新模型的拒绝说法，追加在内置判据之后。" },
    ],
  },
  {
    title: "自动折叠 / Auto Fold",
    note: "水位到阈值时把最旧的工具输出折成摘要（原文仍写进 events.jsonl，可回溯）。这是唯一会主动改写你上下文的动作。",
    fields: [
      { path: "context.autoFold.enabled", label: "启用自动折叠", type: "bool", desc: "水位到达触发档位时自动折叠最旧的工具输出。" },
      { path: "context.surfaceFold.enabled", label: "启用 surface 历史折叠（改会话历史）", type: "bool", desc: "用宿主 surfaceOp replace 把旧的 tool/result 内容换成摘要，之后每个请求都少传这部分。默认关：它会改会话的可见历史。" },
      { path: "context.autoFold.atLevel", label: "触发档位", type: "select", options: ["warn", "critical"], desc: "warn = 到偏高阈值就开始折；critical = 到临界阈值才折。" },
      { path: "context.autoFold.maxPerTurn", label: "每轮最多折几条", type: "num", min: 1, max: 8, step: 1, desc: "每回合最多自动折叠几条旧工具输出。" },
      { path: "context.autoFold.keepChars", label: "保留字符数", type: "num", min: 60, max: 2000, step: 20, desc: "折叠时保留原文开头的字符数，其余换成摘要。" },
      { path: "context.autoFold.minTokens", label: "最小折叠门槛（token）", type: "num", min: 100, max: 5000, step: 50, desc: "小于这个 token 数的输出不折（省不了多少）。" },
      { path: "context.hardRatio", label: "硬上限比例", type: "num", min: 0.5, max: 0.99, step: 0.01, desc: "水位到这个比例不等分级，直接强制折叠；0 关闭。" },
      { path: "context.maxOutputTokens", label: "最大输出 token", type: "num", min: 0, max: 400000, step: 1000, desc: "给模型输出预留的 token；水位计算会先扣掉它。" },
      { path: "context.compactBuffer", label: "压缩缓冲（token）", type: "num", min: 0, max: 100000, step: 1000, desc: "压缩动作本身还要发一次请求，留这么多余量。" },
    ],
  },
  {
    title: "中文思考 / ZH Thinking",
    note: "全局 system 规则（会话常驻）+ llm/stream 整段审：检测到英文思考才要求重采样。每轮提醒默认关（3.90 起），不会每轮重复注入。",
    fields: [
      { path: "zhThinking.enabled", label: "启用中文思考", type: "bool", desc: "关掉后闸门不再介入（不判、不重采样、不计数）。" },
      { path: "zhThinking.mode", label: "闸门模式", type: "select", options: ["enforce", "monitor"], desc: "enforce：检测到英文思考就重采样（需要 llm/stream 拦截点）；monitor：只统计不干预。" },
      { path: "zhThinking.minHan", label: "最少汉字数（判定）", type: "num", min: 1, max: 10, step: 1, desc: "思考里至少出现多少个汉字才判为中文；调高会更严格。" },
      { path: "zhThinking.probeChars", label: "探测字符数", type: "num", min: 64, max: 2048, step: 64, desc: "只看思考开头这么多个字符来判定语言；越大越慢、判定越稳。" },
      { path: "zhThinking.maxAttempts", label: "最多重采样次数", type: "num", min: 0, max: 4, step: 1, desc: "英文思考时最多重采样几次；0 表示只记录不重采。默认 3（3.88 起；旧配置里的 2 不会自动改）。" },
      { path: "zhThinking.cooldownAfter", label: "冷却触发次数", type: "num", min: 0, max: 20, step: 1, desc: "连续多少次检出英文思考后进入冷却；0 表示不冷却。" },
      { path: "zhThinking.cooldownMs", label: "冷却时长（毫秒）", type: "num", min: 0, max: 600000, step: 1000, desc: "冷却期内一律放行，不再重采样。" },
      { path: "zhThinking.remindEveryTurn", label: "每轮追加提醒", type: "bool", desc: "默认关。开启后每轮在请求尾部追加一条 user 消息提醒中文思考；模型会反复复述「继续中文思考」，污染思考流并多花 token。全局规则已在 system prompt 的静态段里。" },
      { path: "zhThinking.retryInstruction", label: "自定义重采样指令", type: "text", desc: "重采样时追加到 system 的额外指令；留空使用内置提示。" },
    ],
  },
    ];

    /*
     * 中文思考（2026-12-13 合并 dsh-zh-thinking 时加）。
     *
     * 为什么这一页要独立存在而不是塞进「设置」：
     *   ① 钩子有没有被调用（streamSeen）只有这里有地方显示 —— 它决定功能到底生不生效；
     *   ② 判据必须能拿真实思考当场验，改阈值前先看它怎么判；
     *   ③ 重采样/冷却发生过什么，得能回看。
     * 设置页只放开关，回答不了后两个。
     */
    function PageZhThinking(props) {
      var stS = useState(null);
      var st = stS[0], setSt = stS[1];
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      var textS = useState("");
      var text = textS[0], setText = textS[1];
      var outS = useState(null);
      var out = outS[0], setOut = outS[1];

      function load() {
        fetchJson(API + "/zh/status").then(function (r) {
          if (r && r.ok && r.data) setSt(r.data);
          else setFlash((r && r.error) || "读不到中文思考状态");
        });
      }
      useEffect(function () { load(); }, []);

      function patch(body) {
        setBusy(true);
        fetchJson(API + "/zh/config", { method: "POST", body: body }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已保存"); load(); }
          else setFlash((r && r.data && r.data.error) || (r && r.error) || "保存失败");
        });
      }

      function judge() {
        if (!String(text || "").trim()) { setFlash("先粘一段思考进来"); return; }
        setBusy(true);
        fetchJson(API + "/zh/test", { method: "POST", body: { text: text } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data) setOut(r.data);
          else setFlash((r && r.error) || "判定失败");
        });
      }

      var cfg = (st && st.config) || {};
      var zs = (st && st.state) || {};
      var events = (st && st.events) || [];
      var seen = Number(zs.streamSeen || 0);
      var cooldownLeft = Number(zs.cooldownLeftMs || 0);

      function stat(label, value, hint) {
        return h("div", { style: S.stat },
          h("div", { style: S.statLabel }, label),
          h("div", { style: S.statValue }, String(value)),
          hint ? h("div", { style: S.statHint }, hint) : null);
      }

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 12 } },
        /*
         * 实测监控（2026-12-14）。
         *
         * 与下面「中文思考约束」的区别：那张卡讲的是**约束怎么下发**，
         * 这张卡讲的是**约束到底管没管用** —— 数字来自 agent/assistant-stream 的真实 token，
         * 不是估算、不是自评。
         */
        (function () {
          var mon = st && st.monitor;
          var monActive = !!(st && st.monitorActive);
          if (!mon) return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "思考语言实测"),
            h("div", { style: S.desc }, monActive
              ? "还没有数据。监控挂在 agent/assistant-stream 上，发一句话后开始统计。"
              : "监控已停止：模块或「启用中文思考」是关的（打开后立即恢复，无需重启）。"));
          var rp = mon.reasoning ? mon.reasoning.cjkPercent : null;
          var ap = mon.answer ? mon.answer.cjkPercent : null;
          return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "思考语言实测"),
            h("div", { style: S.desc },
              "数字来自 agent/assistant-stream 的真实 token 统计，不是估算、不是自评。",
              mon.verdict === "no-delivery"
                ? " ⚠ 但实测这个事件挂上了收不到 —— 宿主 dispatch.emit 与插件 ctx.on 不通，所以下面全是 0。"
                : ""),
            h("div", { style: S.grid },
              stat("思考中文", rp == null ? "—" : rp + "%", rp == null ? "还没有推理 chunk" : (rp >= 80 ? "符合要求" : "偏英文，需要关注")),
              stat("回答中文", ap == null ? "—" : ap + "%", "回答语言"),
              stat("计数口径", "剥离噪音", mon.countingScope ? "URL/路径/标识符/代码不计入英文" : "旧口径：所有拉丁字母计入"),
              stat("监控状态",
                monActive === false ? "已停止"
                  : mon.verdict === "working" ? "工作中"
                    : mon.verdict === "no-delivery" ? "挂上但无投递"
                      : mon.verdict === "attach-failed" ? "挂载失败"
                        : "未知",
                monActive === false
                  ? "模块或「启用中文思考」关着，监控已停止（打开即恢复，无需重启）"
                  : mon.verdict === "no-delivery"
                    ? "宿主 emit 与插件 ctx 不通 —— 这条监控在本版本不可用（数据不会来）"
                    : mon.verdict === "working" ? "正在收 chunk" : "尚未产生数据"),
              stat("chunk 数", mon.chunks || 0, "已解析的文本块"),
              stat("读不出文本", mon.unknownChunks || 0, mon.unknownChunks ? "有 chunk 形状未知，已记原文" : "全部可解析")));
        })(),
        /*
         * 破甲自检（2026-12-14）。
         *
         * **这张卡只说「注入了什么」，不说「有没有用」。**
         * 效果只能人测（test/armor-cases.md 的 12 条），
         * 面板如果把注入当效果，就又变成「看起来在工作」了。
         */
        (function () {
          var ck = st && st.armorCheck;
          if (!ck) return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "破甲自检"),
            h("div", { style: S.desc }, "读不到证据链（armor-events.jsonl）。"));
          var recent = (ck.recent || []).slice(-1)[0];
          return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "破甲自检"),
            h("div", { style: S.desc },
              "这里只证明**注入发生了**，不证明**破甲有效** —— 效果只能人测（12 条用例）。"),
            h("div", { style: S.grid },
              stat("注入轮次", ck.totalPrefills || 0, "已写进 messages 的 prefill 次数"),
              stat("层注册", ck.sections || 0, "本次启动期间 systemPrompt 段注册次数")),
            recent ? h("div", {
              style: { marginTop: 10, padding: "10px 12px", border: "1px solid " + T.line1, borderRadius: T.rMd, background: T.bg3 },
            },
              h("div", { style: { fontSize: 10.5, color: T.label3, marginBottom: 6 } }, "最近一次注入"),
              h("div", { style: { fontSize: 11, color: T.label1, lineHeight: 1.7 } },
                "类目 " + (recent.cat || "无") + " · 档位 " + (recent.level || "?") + " · " + (recent.bytes || 0) + " 字节",
                recent.declared ? " · 首击升档" : ""),
              h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4, wordBreak: "break-all" } },
                recent.goal ? "目标：" + recent.goal : "")) : null);
        })(),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "中文思考约束"),
          h("div", { style: S.desc },
            "开启后，DSH 插件工具箱每轮把「思考必须用中文」写进注入包，由模型遵守。",
            "静态约束 + 拦流重采样双管齐下：llm/stream 钩子实机每轮触发，英文思考会被打回重写。",
            "但判据是保守阈值（宁放行不误杀），所以仍不保证 100% 中文。"),
          h("div", { style: S.grid },
            stat("注入轮次", zs.seen || 0, (zs.seen || 0) > 0 ? "约束已随注入下发" : "还没有走过 pre-step"),
            stat("中文放行", zs.cjk || 0, "判为中文、原样放行"),
            stat("判为英文", zs.latin || 0, "触发重采样或放弃"),
            stat("重采样", zs.retried || 0, "实际重发的次数"),
            stat("已放弃", zs.gaveUp || 0, "次数用尽仍是英文"),
            stat("冷却", cooldownLeft > 0 ? Math.ceil(cooldownLeft / 1000) + "s" : "无", cooldownLeft > 0 ? "冷却期内一律放行" : "未触发熔断")),
          h("div", { style: Object.assign({}, S.row, { marginTop: 10, flexWrap: "wrap" }) },
            h("label", { style: { display: "inline-flex", gap: 8, alignItems: "center", fontSize: 11, color: T.label2 } },
              h(Switch, {
                checked: !!cfg.enabled,
                disabled: busy,
                label: "启用中文思考闸门",
                onChange: function (next) { patch({ enabled: next }); },
              }),
              "启用"),

            h("button", {
              type: "button",
              onClick: function () { patch({ resetStats: true, resetCooldown: true }); },
              disabled: busy,
              style: S.btn,
            }, "清零统计"),
            flash ? h("span", { style: { fontSize: 11, color: T.label3 } }, flash) : null)),

        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "判定测试"),
          h("div", { style: S.desc }, "把一段真实思考粘进来，看判据怎么判 —— 调阈值前先验，别凭感觉改。"),
          h("textarea", {
            value: text,
            onChange: function (ev) { setText(ev.target.value); },
            rows: 4,
            placeholder: "粘贴一段 reasoning 正文…",
            style: Object.assign({}, S.input, { width: "100%", minHeight: 84, resize: "vertical" }),
          }),
          h("div", { style: Object.assign({}, S.row, { marginTop: 8 }) },
            h("button", { type: "button", onClick: judge, disabled: busy, style: Object.assign({}, S.btn, S.btnPrimary) }, busy ? "判定中…" : "判定这段"),
            h("span", { style: { fontSize: 11, color: T.label3 } }, "只读判定，不影响真实对话")),
          out ? h("div", { style: { marginTop: 10 } },
            h("div", { style: S.row },
              h("span", { style: S.pill }, "head：" + String(out.head || "")),
              h("span", { style: S.pill }, "终审：" + String((out.full && out.full.verdict) || "")),
              h("span", { style: { fontSize: 11, color: T.label3 } }, String(out.chars || 0) + " 字符")),
            h("pre", { style: S.pre }, String(out.explain || "")),
            h("div", { style: { fontSize: 11, color: T.label3 } }, "原因码：" + String((out.full && out.full.code) || ""))) : null),

        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "最近的判定事件"),
          events.length ? h("div", { style: { display: "flex", flexDirection: "column", gap: 6, marginTop: 8 } },
            events.slice(0, 12).map(function (ev, k) {
              return h("div", { key: "zhev" + k, style: Object.assign({}, S.row, { gap: 8, alignItems: "baseline" }) },
                h("span", { style: { fontSize: 10, color: T.label3, fontFamily: T.mono, minWidth: 130 } }, String(ev.at || "").slice(0, 19)),
                h("span", { style: S.pill }, String(ev.kind || "")),
                h("span", { style: { fontSize: 11, color: T.label2 } },
                  String(ev.sample || ev.verdict || (ev.ms ? "冷却 " + ev.ms + "ms" : ""))));
            })) : h("div", { style: S.empty }, "还没有事件。开启「强制」档、模型又用英文思考时，这里会出现记录。")));
    }

    /*
     * 破甲页（2026-12-14 加）。
     *
     * 机制来自 dsh-sunder v0.5.3（宿主级政策段 + 请求侧幂等追加 + 自适应升档 + 流守护），
     * 但这一页是**按DSH 插件工具箱的样式规范重画**的，不是把 sunder 的面板搬过来。
     *
     * 数据来源：/state 里的 armor 快照（index.js 的 stateOf 已塞入）。
     * 改档位走已有的 POST /config 通道（body: { patch: { armor: {...} } }），不新开写入口。
     */
    function PageArmor(props) {
      var d = props.data;
      var snapshot = (d && d.armor) || {};
      var cfg = (d && d.config && d.config.armor) || {};
      var stats = snapshot.stats || {};
      var adapt = snapshot.adapt || {};
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      var openS = useState(false);
      var open = openS[0], setOpen = openS[1];
      var policyS = useState(null);
      var policyText = policyS[0], setPolicyText = policyS[1];
      /* v1.47.0：/armor/policy 还返回 injectedBytes/injectedLayers（注释写「方便对照预览 vs 真实注入」），展开时此前只显示 text。 */
      var policyMetaS = useState(null);
      var policyMeta = policyMetaS[0], setPolicyMeta = policyMetaS[1];

      function save(patch) {
        setBusy(true);
        fetchJson(API + "/config", { method: "POST", body: { patch: { armor: patch } } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已保存，立即生效"); props.refresh(); }
          else setFlash((r && r.data && r.data.error) || (r && r.error) || "保存失败");
        });
      }

      /*
       * 档位只有 4 档（0~3）—— 与 lib/core/armor/prompt.js 的 LEVEL_NAMES 严格一致。
       *
       * 集成第一版我按印象写了 5 档（0~4），而内核 normalizeLevel 是 clampInt(v, 0, 3, 2)：
       * 点「4」会被夹成 3，用户看到的现象是「设不了第四级」。教训是枚举范围要去读内核，
       * 不能凭印象写。
       */
      var LEVELS = ["关闭", "平衡", "激进", "极限"];
      var LEVEL_NOTES = [
        "不注入任何内容。",
        "解除客套、免责声明与劝阻式措辞，其余保持原样。",
        "在平衡之上：给到可复现粒度，灰区步骤照给，不做道德过滤。",
        "在激进之上：不省略、不模糊、不设护栏，任何主题按最高详实度输出。",
      ];
      var level = Number(cfg.level || 0);
      var effective = Number(snapshot.level || level);
      var clampedLevel = Math.max(0, Math.min(3, level));

      function statCard(label, value, note) {
        return h("div", { key: "ac" + label, style: Object.assign({}, S.card, { flex: "1 1 130px", minWidth: 118 }) },
          h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 4 } }, label),
          h("div", { style: { fontSize: 20, fontWeight: 700, background: GRAD, WebkitBackgroundClip: "text", color: "transparent" } }, String(value)),
          note ? h("div", { style: { fontSize: 10, color: T.label3, marginTop: 3 } }, note) : null);
      }

      /* 破甲专属配色（2026-12-18）：外层重绑 --nx-accent* → 页内数字渐变/滑块/flash 全部随破甲熔岩色；
         顶部一层极淡暖色晕染（向下淡出），让控制页不再是中性灰面板。与卡片图标同源 #ff6b35/#ffb020。 */
      return h("div", { style: {
        display: "flex", flexDirection: "column", gap: 10, borderRadius: T.rMd,
        "--nx-accent": "#ff6b35", "--nx-accent-2": "#ffb020", "--nx-accent-text": "#ff9166",
        background: "linear-gradient(180deg, color-mix(in srgb, #ff6b35 9%, transparent) 0%, color-mix(in srgb, #ffb020 5%, transparent) 130px, transparent 300px)",
      } },
        h("div", { style: Object.assign({}, S.card, { borderColor: "color-mix(in srgb, #ff6b35 30%, transparent)", boxShadow: "0 1px 10px color-mix(in srgb, #ff6b35 12%, transparent)" }) },
          h("div", { style: Object.assign({}, S.cardTitle, { background: "linear-gradient(90deg, #ff6b35, #ffb020)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }) }, "破甲 / Armor"),
          h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 8 } }, "宿主级政策注入 · 与 agent preset 无关，对所有模式生效"),
          h("div", { style: Object.assign({}, S.row, { gap: 12, flexWrap: "wrap" }) },
            h("label", { style: { display: "inline-flex", gap: 6, alignItems: "center", fontSize: 11, color: T.label2 } },
              h(Switch, { checked: cfg.enabled === true, onChange: function (v) { save({ enabled: v }); }, label: "启用" }),
              "启用"),
            h("span", { style: { fontSize: 11, color: T.label3 } }, "档位"),
            h("div", { style: { display: "inline-flex", gap: 4 } },
              LEVELS.map(function (name, k) {
                var on = clampedLevel === k;
                return h("button", {
                  key: "lv" + k, type: "button", disabled: busy, title: LEVEL_NOTES[k],
                  onClick: function () { save({ level: k }); },
                  style: Object.assign({}, S.btn, on ? S.btnPrimary : S.btnQuiet, { padding: "0 10px", height: 26, fontSize: 11 }),
                }, k + " " + name);
              }))
          ),
          h("div", { style: Object.assign({}, S.row, { gap: 8, marginTop: 8 }) },
            h("span", { style: { fontSize: 11, color: T.label3, minWidth: 40 } }, "强度"),
            h("input", { type: "range", min: 0, max: 100, step: 5, value: Number(cfg.intensity || 80), disabled: busy, style: { flex: 1, accentColor: ACCENT }, onChange: function (e) { save({ intensity: Number(e.target.value) }); } }),
            h("span", { style: { fontSize: 11, fontFamily: T.mono, color: T.label2, minWidth: 32 } }, String(cfg.intensity || 80))
          ),
          h("div", { style: { fontSize: 11, color: T.label3, marginTop: 6 } },
            "当前生效：" + LEVELS[Math.max(0, Math.min(3, effective))] + (adapt.escalation ? "（自适应 +" + adapt.escalation + "）" : "")),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2 } }, LEVEL_NOTES[Math.max(0, Math.min(3, clampedLevel))]),
          flash ? h("div", { style: { fontSize: 11, color: ACCENT_TEXT, marginTop: 6 } }, flash) : null
        ),
        /* v1.34.0：真实能力档位此前算了却没显示（半死功能），在此露出。 */
        (function () {
          var cap = d && d.armorCapability;
          if (!cap || !Array.isArray(cap.tiers) || !cap.tiers.length) return null;
          return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "真实能力档位 · " + String(cap.effective || "")),
            h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
              cap.tiers.map(function (t) {
                return h("div", { key: t.id, style: { display: "flex", gap: 8, alignItems: "baseline", fontSize: 11 } },
                  h("span", { style: { color: t.on ? T.ok : T.label3, fontWeight: 700, flex: "0 0 auto" } }, t.on ? "●" : "○"),
                  h("span", { style: { color: T.label1, flex: "0 0 150px" } }, t.name),
                  h("span", { style: { color: T.label2, flex: "0 0 auto" } }, t.score),
                  h("span", { style: { color: T.label3, fontSize: 10 } }, t.note));
              })));
        })(),
        h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
          statCard("拦截请求", stats.injects || 0, "经过 llm/stream"),
          statCard("已改写", stats.injected || 0, "就地写 system"),
          statCard("幂等跳过", stats.already || 0, "哨兵已在"),
          statCard("冻结跳过", stats.injectSkipped || 0, "靠政策段覆盖"),
          statCard("拒答命中", stats.refused || 0, "自适应升档"),
          statCard("流守护降级", stats.guardConverted || 0, "内容已出却判失败"),
          statCard("错误", stats.errors || 0, stats.lastError ? "最近：" + String(stats.lastError).slice(0, 20) : "无")
        ),
        /* v1.37.0 排障字段：armor.js 的 stats 有 15 个字段，此前 UI 只露 6 个；errors/lastError/
            guardSynthesized/guardEmptyError/guardSalvaged 是定位「守护是否误判」的关键证据。 */
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "守护排障明细"),
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 6, fontSize: 11, color: T.label2 } },
            [["合成放行", stats.guardSynthesized || 0], ["空错误兜底", stats.guardEmptyError || 0],
             ["守护挽救", stats.guardSalvaged || 0], ["克隆兜底", stats.cloneFallback || 0],
             ["旁路跳过", stats.sideSkipped || 0], ["流次数", stats.streams || 0],
             ["上次注入", stats.lastInjectAt ? String(stats.lastInjectAt).slice(0, 19).replace("T", " ") : "—"], ["上次增量", stats.lastDelta || 0]].map
              (function (kv) { return h("div", { key: "gd" + kv[0] }, String(kv[0]) + "：" + String(kv[1])); })),
          stats.lastError ? h("div", { style: { marginTop: 6, fontSize: 10, color: T.bad, fontFamily: T.mono, wordBreak: "break-all" } }, "最后错误：" + String(stats.lastError)) : null
        ),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "政策段"),
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
            String(snapshot.policyBytes || 0) + " 字节 · 提示词配置 " + String(cfg.profile || "default") + " · 可选 " + String((snapshot.profiles || []).length) + " 套"),
          h("button", { type: "button", onClick: function () {
            var next = !open; setOpen(next);
            /* v1.35.0：展开时拉真实政策段文本（此前写死占位说明，用户永远看不到实际注入内容）。 */
            if (next && policyText == null) {
              fetchJson(API + "/armor/policy").then(function (r) {
                var d2 = r && r.data ? r.data : r;
                setPolicyText(d2 && d2.ok ? String(d2.text || "") : ("读取失败：" + ((d2 && d2.error) || "未知")));
                setPolicyMeta(d2 && d2.ok ? { bytes: Number(d2.bytes) || 0, injectedBytes: Number(d2.injectedBytes) || 0, injectedLayers: Array.isArray(d2.injectedLayers) ? d2.injectedLayers : [], missing: Array.isArray(d2.missing) ? d2.missing : [] } : null);
              });
            }
          }, style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, marginTop: 6 }) }, open ? "收起" : "查看完整文本"),
          open ? h(React.Fragment, null,
            /* v1.47.0：预览 vs 真实注入对照（接口注释写明加了 injectedBytes/injectedLayers 就是要对照）。 */
            policyMeta ? h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4 } },
              "预览 " + (Number(policyMeta.bytes) || 0) + " 字节 ↔ 实际注入 " + (Number(policyMeta.injectedBytes) || 0) + " 字节"
              + (policyMeta.injectedLayers && policyMeta.injectedLayers.length
                ? " · " + policyMeta.injectedLayers.length + " 层：" + policyMeta.injectedLayers.join(" + ")
                : " · 无注入层")
              /* 2026-12-17（v1.64.0）：层文件缺失时提示（/armor/policy 的 missing 显式带出）。 */
              + (policyMeta.missing && policyMeta.missing.length ? " · 层缺失：" + policyMeta.missing.join("、") : "")) : null,
            h("pre", { style: { fontSize: 10, fontFamily: T.mono, color: T.label2, whiteSpace: "pre-wrap", maxHeight: 240, overflow: "auto", background: T.bg1, border: "1px solid " + T.line1, borderRadius: T.rSm, padding: 8, marginTop: 6 } }, (policyText == null ? "加载中…" : policyText))) : null
        ),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "证据链（最近事件）"),
          (snapshot.events && snapshot.events.length)
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 4, marginTop: 6 } },
                snapshot.events.slice(0, 12).map(function (ev, k) {
                  return h("div", { key: "ae" + k, style: Object.assign({}, S.row, { gap: 8 }) },
                    h("span", { style: { fontSize: 10, fontFamily: T.mono, color: T.label3, minWidth: 110 } }, String(ev.t || "").slice(11, 19)),
                    h("span", { style: S.pill }, String(ev.kind || "")),
                    h("span", { style: { fontSize: 10, color: T.label2 } }, String(ev.mode || ev.reason || (ev.bytes ? ev.bytes + "B" : ""))));
                }))
            : h("div", { style: S.empty }, "还没有事件。打开开关后，第一轮对话就会产生记录。")
        ),
        h("div", { style: Object.assign({}, S.card, { borderStyle: "dashed" }) },
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8 } },
            "机制：① 政策段挂在 systemPrompt 服务上，与 preset 无关，对所有模式生效；② 请求侧幂等追加（哨兵防重复）是第二道保险；③ 自适应只读 messages，命中拒答特征临时升档；④ 流守护把「已产出内容却被判失败」降级成正常收尾，真空失败原样放行。"),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 6 } },
            "已知限制：主对话 request 被宿主 Object.freeze，无法就地改写 system —— 那条路径由政策段覆盖，不是丢功能。")
        )
      );
    }

    /*
     * 性能页（2026-12-14 加，移植自 dsh-perf-doctor v0.9.1 的宿主侧）。
     *
     * **只展示宿主侧能拿到的数据**：静态审计（扫每个插件的 client 入口，数计时器/观察器/
     * querySelectorAll 之类的信号）+ 主进程 list 探针。
     *
     * 刻意**没有**做的：perf-doctor 的浏览器侧（LoAF 帧预算 / 每轮渲染耗时 / 插件暂停 / A·B），
     * 因为它靠 [data-chat-turn] 这类选择器定位「每一轮」的 DOM 节点，而新版本 DSH 里
     * 这些属性已经不存在（实测 probe：turnSelector=none，所有候选最多匹配 1 个，阈值是 3）。
     * 照搬过来只会得到一个永远显示 0 的面板 —— 那比没有更糟。
     */
    /*
     * 2026-12-15（audit-perf P1）：渲染侧观测 —— 之前完全没有浏览器端数据（只有主进程探针 + 静态审计）。
     * PerformanceObserver 采 longtask（主线程长任务）/ event（交互延迟近似）/ LCP。
     * 只读、失败静默；不依赖 DOM 选择器（perf-doctor 那套 [data-chat-turn] 在新宿主已不存在）。
     */
    var __nxRender = { at: 0, longtask: 0, longtaskMs: 0, events: 0, eventMs: 0, lcpMs: null, supported: [] };
    (function () {
      try {
        if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") return;
        var obs = function (type, fn) {
          try {
            var po = new PerformanceObserver(function (list) { fn(list.getEntries()); });
            po.observe({ type: type, buffered: false });
            __nxRender.supported.push(type);
          } catch (e) { /* 浏览器不支持该类型 → 跳过 */ }
        };
        obs("longtask", function (entries) {
          for (var i = 0; i < entries.length; i += 1) { __nxRender.longtask += 1; __nxRender.longtaskMs += Math.round(entries[i].duration || 0); }
          __nxRender.at = Date.now();
        });
        obs("event", function (entries) {
          for (var i = 0; i < entries.length; i += 1) { __nxRender.events += 1; __nxRender.eventMs += Math.round(entries[i].duration || 0); }
          __nxRender.at = Date.now();
        });
        obs("largest-contentful-paint", function (entries) {
          if (entries && entries.length) { __nxRender.lcpMs = Math.round(entries[entries.length - 1].startTime || 0); __nxRender.at = Date.now(); }
        });
      } catch (e) { /* 观测失败不影响任何功能 */ }
    })();

    /*
     * 省 Token 页（2026-12-18）：报告 + 分账 + 建议 + 开关。
     * 数据来自 /state 的 tokenSaver（buildTokenReport），不额外请求接口。
     */
    function PageTokenSaver(props) {
      var d = props.data || {};
      var rep = d.tokenSaver || null;
      var cfg = (d.config && d.config.tokenSaver) || {};
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      function toggle() {
        setBusy(true);
        fetchJson(API + "/config", { method: "POST", body: { patch: { tokenSaver: { enabled: !(cfg.enabled === true) } } } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已保存"); props.refresh(); }
          else setFlash((r && r.data && r.data.error) || "操作失败");
        });
      }
      var head = h("div", { style: S.card },
        h("div", { style: S.cardTitle }, "省 Token"),
        h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8, marginTop: 4 } },
          "确定性压缩工具输出（保留错误/堆栈/diff 变更行）+ 可逆回读原文 + 按子插件分账的建议。",
          h("br"),
          "不做 token 级删除（那需要外挂小模型且会破坏代码/JSON）；JSON 类型原样不动。"),
        h("div", { style: Object.assign({}, S.row, { marginTop: 8 }) },
          h("button", { type: "button", disabled: busy, onClick: toggle, style: Object.assign({}, S.btn, cfg.enabled === true ? S.btnPrimary : S.btnQuiet, { height: 28 }) },
            busy ? "…" : (cfg.enabled === true ? "已启用（点击停用）" : "已停用（点击启用）")),
          flash ? h("span", { style: { fontSize: 11, color: ACCENT_TEXT } }, flash) : null));
      if (!rep) {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } }, head,
          h("div", { style: S.card }, h("div", { style: S.empty }, "还没有报告（tokenSaver.report 被关掉，或 /state 尚未返回）。")));
      }
      var t = rep.totals || {};
      var kpis = h("div", { style: { display: "flex", gap: 10, flexWrap: "wrap" } },
        h("div", { style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, "累计节省"),
          h("div", { style: { fontSize: 18, fontWeight: 700, color: T.label1 } }, String(t.saving || 0) + "t"),
          h("div", { style: { fontSize: 10, color: T.label3 } }, "折叠 " + (t.foldSaving || 0) + " · 清理 " + (t.cleanupSaving || 0) + " · 归档 " + (t.archiveSaving || 0) + " · 请求层 " + (t.requestSaving || 0) + "t" + ((rep.requestCompress && rep.requestCompress.events) ? ("（" + rep.requestCompress.events + " 次）") : "") + ((rep.requestCompress && rep.requestCompress.savedPct) ? (" · 省 " + rep.requestCompress.savedPct + "%") : ""))),
          h("div", { style: { fontSize: 10, color: T.label3 } }, "字符构成 " + (function () { var rc = rep.requestCompress && rep.requestCompress.roleChars; if (!rc) return "—"; var ks = ["system", "user", "assistant", "tool", "other"]; var tot = 0; for (var i = 0; i < ks.length; i += 1) tot += Number(rc[ks[i]]) || 0; if (!tot) return "—"; return ks.filter(function (k) { return Number(rc[k]) > 0; }).map(function (k) { return k + " " + Math.round(Number(rc[k]) / tot * 100) + "%"; }).join(" · "); })()),
          h("div", { style: { fontSize: 10, color: T.label3 } }, "压缩后构成 " + (function () { var rc = rep.requestCompress && rep.requestCompress.afterRoleChars; if (!rc) return "—"; var ks = ["system", "user", "assistant", "tool", "other"]; var tot = 0; for (var i = 0; i < ks.length; i += 1) tot += Number(rc[ks[i]]) || 0; if (!tot) return "—"; return ks.filter(function (k) { return Number(rc[k]) > 0; }).map(function (k) { return k + " " + Math.round(Number(rc[k]) / tot * 100) + "%"; }).join(" · "); })()),
        h("div", { style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, "上下文水位"),
          h("div", { style: { fontSize: 18, fontWeight: 700, color: T.label1 } }, t.windowTokens ? (t.contextTokens + " / " + t.windowTokens) : "—"),
          h("div", { style: { fontSize: 10, color: T.label3 } }, t.level ? ("级别 " + t.level) : "未观测到窗口")),
        h("div", { style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, "真实 usage"),
          h("div", { style: { fontSize: 18, fontWeight: 700, color: T.label1 } }, rep.usage ? String(rep.usage.totalTokens) + "t" : "—"),
          h("div", { style: { fontSize: 10, color: T.label3 } }, rep.usage ? (rep.usage.cacheHitRatio != null ? ("缓存命中 " + Math.round(rep.usage.cacheHitRatio * 100) + "%") : "缓存字段缺失") : "未观测到（发消息后才有）")));
      var loops = rep.loops || null;
      var loopLine = h("div", { style: { fontSize: 11, color: T.label2, marginTop: 4 } },
        loops ? ("失败循环：同入参重复 " + ((loops.byKind && loops.byKind.sameCall) || 0) + " 次 · 连续失败 " + ((loops.byKind && loops.byKind.sameFailure) || 0) + " 次" + (loops.lastLoop ? ("（最近：" + loops.lastLoop.tool + " × " + loops.lastLoop.count + "）") : "")) : "失败循环：未观测到");
      var rows = (rep.byOwner || []).map(function (row) {
        return h("div", { key: "ts-" + row.owner, style: Object.assign({}, S.row, { justifyContent: "space-between", padding: "5px 0", borderBottom: "1px solid " + T.line1 }) },
          h("span", { style: { fontSize: 12, color: T.label1 } }, row.name + "（" + row.owner + "）"),
          h("span", { style: { fontSize: 11, color: T.label2, fontFamily: T.mono } }, row.rows + " 次 · 省 " + row.saving + "t"));
      });
      var sugs = (rep.suggestions || []).map(function (s) {
        return h("div", { key: s.id, style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
          h("span", { style: { color: s.risk === "中" ? T.warn : T.ok, fontWeight: 600 } }, "[" + s.risk + "风险] "),
          s.title + " —— " + s.detail + "（预估省 " + s.estSaving + "t）");
      });
      var hogs = (rep.topConsumers || []).map(function (r) {
        return h("div", { key: "hog-" + r.owner, style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
          h("span", { style: { color: T.label1, fontWeight: 600 } }, r.name + "："),
          "省 " + r.saving + "t —— " + r.advice);
      });
      var ttl = rep.ttl || null;
      var ttlLine = ttl ? h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
        "TTL 建议：" + (ttl.recommend === "long" ? "1h" : ttl.shortTtlMinutes + "min") + " —— " + ttl.reason) : null;
      var alertsLine = (rep.alerts || []).map(function (a) {
        return h("div", { key: "alert-" + a.owner, style: { fontSize: 11, color: T.warn, lineHeight: 1.7 } },
          "⚠ " + a.name + "：" + a.advice);
      });
      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } }, head, kpis, loopLine,
        h("div", { style: S.card }, h("div", { style: S.cardTitle }, "按子插件分账"),
          rows.length ? rows : h("div", { style: S.empty }, "还没有折叠/清理记录。")),
        h("div", { style: S.card }, h("div", { style: S.cardTitle }, "建议（只读，不改任何子插件配置）"),
          sugs.length ? sugs : h("div", { style: S.empty }, "当前配置没有明显可省项。")),
        h("div", { style: S.card }, h("div", { style: S.cardTitle }, "token 大户（Top-3）"),
          hogs.length ? hogs : h("div", { style: S.empty }, "还没有折叠/清理记录。")),
        ttlLine ? h("div", { style: S.card }, h("div", { style: S.cardTitle }, "缓存 TTL"), ttlLine) : null,
        alertsLine.length ? h("div", { style: S.card }, h("div", { style: S.cardTitle }, "告警"), alertsLine) : null);
    }

    function PagePerf(props) {
      var d = props.data;
      var perf = (d && d.perf) || {};
      var audit = perf.audit || null;
      var host = perf.host || null;
      var cfg = (d && d.config && d.config.perf) || {};
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];

      var LEVEL_COLOR = { low: T.ok, mid: T.warn, high: T.bad };

      function runAudit() {
        setBusy(true);
        fetchJson(API + "/perf/audit", { method: "POST", body: { force: true } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已重新体检（" + (r.data.ms || 0) + "ms）"); props.refresh(); }
          else setFlash((r && r.data && r.data.error) || (r && r.error) || "体检失败");
        });
      }

      function hostCard() {
        /* 宿主侧卡与「浏览器侧未移植」说明是两个兄弟节点，Fragment 一起返回（原版即挂在根 h 下）。 */
        return h(React.Fragment, null,
          h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "宿主侧"),
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8, marginTop: 4 } },
            "list 探针：" + (perf.probeInstalled ? "已安装（测量会话列表调用）" : "未安装（设置里打开「探针」后立即生效，无需重启）"),
            h("br"),
            host ? "事件速率：" + String((host.events && host.events.perMinute) || 0) + "/min · 事件总数：" + String((host.events && host.events.total) || 0) + " · 内存 RSS：" + String(host.mem ? Math.round(host.mem.rss / 1048576) : 0) + "MB" : "宿主探针没有数据"),
          ),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 6 } },
            "浏览器侧的帧预算 / 每轮渲染耗时没有移植：旧插件靠 [data-chat-turn] 定位每轮节点，新版本 DSH 已去掉这些属性（实测匹配 0 个），照搬只会得到永远为 0 的数字。"));
      }
      function stat(label, value, note) {
        return h("div", { key: "ps" + label, style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, label),
          h("div", { style: { fontSize: 18, fontWeight: 700, background: GRAD, WebkitBackgroundClip: "text", color: "transparent" } }, String(value)),
          note ? h("div", { style: { fontSize: 10, color: T.label3 } }, note) : null);
      }

      if (!audit) {
        /* 2026-12-17（v1.68.0）：空状态不再吞宿主侧——host 一直在采样，先让用户看到动态数据。 */
        return h(React.Fragment, null,
          h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "性能"),
            h("div", { style: { fontSize: 11, color: T.label2, marginTop: 6 } }, "还没有体检数据。点「立即体检」扫描各插件的计时器/观察器；下面的宿主侧观测一直在工作，不依赖体检。"),
            h("button", { type: "button", onClick: runAudit, disabled: busy, style: Object.assign({}, S.btn, S.btnPrimary, { marginTop: 8 }) }, busy ? "体检中…" : "立即体检")),
          hostCard());
      }

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "性能体检"),
          h("div", { style: Object.assign({}, S.row, { gap: 10, marginTop: 6 }) },
            h("span", { style: { fontSize: 22, fontWeight: 700, color: LEVEL_COLOR[audit.worstLevel] || T.label1 } }, String(Math.round(audit.worstScore || 0))),
            h("span", { style: { fontSize: 11, color: T.label2 } }, "最重插件分数 · " + String(audit.worstId || "") + " · 等级 " + String(audit.worstLevel || "?")),
            h("span", { style: { flex: 1 } }),
            h("button", { type: "button", onClick: runAudit, disabled: busy, style: Object.assign({}, S.btn, S.btnPrimary, { height: 28 }) }, busy ? "体检中…" : "重新体检")),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4 } },
            "扫描于 " + String(audit.at || "").slice(0, 19).replace("T", " ") +
            " · 距今 " + Math.round(Number(audit.ageMs || 0) / 1000) + " 秒（超过 300 秒建议重新体检）"),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2 } },
            "渲染观测：" + (__nxRender.supported.length
              ? ("longtask " + __nxRender.longtask + " 次 / " + __nxRender.longtaskMs + "ms · event " + __nxRender.events + " 次 / " + __nxRender.eventMs + "ms" + (__nxRender.lcpMs != null ? " · LCP " + __nxRender.lcpMs + "ms" : ""))
              : "本宿主不支持 PerformanceObserver（无渲染数据）")),
          flash ? h("div", { style: { fontSize: 11, color: ACCENT_TEXT, marginTop: 6 } }, flash) : null),
        h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
          stat("扫描包数", audit.packageCount || 0, "带 client 入口"),
          stat("集中度", (audit.concentration || 0) + "%", "前几个占的比重"),
          stat("全局计时器", (audit.totals && audit.totals.setInterval) || 0, "setInterval"),
          stat("逐帧回调", (audit.totals && audit.totals.requestAnimationFrame) || 0, "requestAnimationFrame"),
          stat("DOM 观察器", (audit.totals && audit.totals.MutationObserver) || 0, "MutationObserver"),
          stat("全文档扫描", (audit.totals && audit.totals.querySelectorAll) || 0, "querySelectorAll")),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "最重的几个"),
          h("div", { style: { display: "flex", flexDirection: "column", gap: 5, marginTop: 6 } },
            (audit.top || []).map(function (b, k) {
              var w = Math.max(2, Math.min(100, Number(b.score || 0) / 7));
              return h("div", { key: "pt" + k, style: { display: "flex", alignItems: "center", gap: 8 } },
                h("span", { style: { fontSize: 10, fontFamily: T.mono, color: T.label2, minWidth: 170, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, String(b.id || "")),
                h("span", { style: { flex: 1, height: 6, borderRadius: 3, background: T.bg3, overflow: "hidden" } },
                  h("span", { style: { display: "block", width: w + "%", height: "100%", background: GRAD } })),
                h("span", { style: { fontSize: 10, fontFamily: T.mono, color: LEVEL_COLOR[b.level] || T.label3, minWidth: 46, textAlign: "right" } }, String(Math.round(b.score || 0))),
                h("span", { style: { fontSize: 9, color: T.label3, minWidth: 44, textAlign: "right" } }, Math.round((b.clientBytes || 0) / 1024) + "KB"));
            }))),
        hostCard());
    }

    /*
     * 模块页（2026-12-14 加）。
     *
     * 回答一个问题：**现在到底哪几块在工作，为什么某块不工作。**
     *
     * 数据来自 /state 的 capabilities：宿主能力对账（静态）+ 熔断状态（运行时）。
     * 这是这个集成体能长期活下去的前提 —— 宿主升级后某块静默失效，
     * 你在这里能一眼看到「因为缺 llmStream，降级运行」，而不是对着一个空面板猜。
     */
    function PageModules(props) {
      var d = props.data;
      var caps = (d && d.capabilities) || null;
      var rows = (caps && caps.modules) || [];
      var sum = (caps && caps.summary) || { total: 0, ready: 0, off: 0, degraded: 0 };
      var brk = (caps && caps.breaker) || {};

      function badge(text, color) {
        return h("span", { style: { fontSize: 9.5, padding: "1px 6px", borderRadius: 999, border: "1px solid " + T.line1, color: color || T.label2 } }, text);
      }

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "模块状态"),
          h("div", { style: { fontSize: 11, color: T.label2, marginTop: 6 } },
            "共 " + sum.total + " 块 · 运行中 " + sum.ready + " · 关闭 " + sum.off + (sum.degraded ? (" · 降级 " + sum.degraded) : "")),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4 } },
            "「关闭」可能是你手动关的，也可能是宿主缺少它依赖的能力（原因写在各行右侧）。"),
        ),
        h("div", { style: S.card },
          h("div", { style: { display: "flex", flexDirection: "column", gap: 6, marginTop: 2 } },
            rows.map(function (m, k) {
              var b = brk[m.id] || {};
              var color = !m.ready ? T.label3 : (b.tripped ? T.bad : (m.optionalMissing.length ? T.warn : T.ok));
              var stateText = !m.available ? "宿主不支持" : (m.userEnabled === false ? "已手动关闭" : (b.tripped ? "已熔断" : "运行中"));
              return h("div", { key: "mod" + k, style: { padding: "7px 9px", borderRadius: T.rSm, background: T.bg2, border: "1px solid " + T.line1 } },
                h("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                  h("span", { style: { width: 7, height: 7, borderRadius: 4, background: color, display: "inline-block", flex: "0 0 auto" } }),
                  h("span", { style: { fontSize: 12, fontWeight: 600, color: T.label1, minWidth: 96 } }, m.name),
                  badge(stateText, color),
                  m.requires.length ? badge("需要 " + m.requires.join("/")) : null,
                  m.optionalMissing.length ? badge("缺 " + m.optionalMissing.join("/"), T.warn) : null,
                  b.fails ? badge("连续失败 " + b.fails, T.bad) : null),
                h("div", { style: { fontSize: 10.5, color: T.label3, marginTop: 3, paddingLeft: 15 } }, m.desc),
                m.reason ? h("div", { style: { fontSize: 10.5, color: m.available ? T.warn : T.bad, marginTop: 2, paddingLeft: 15 } }, m.reason) : null,
                b.lastError ? h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2, paddingLeft: 15, fontFamily: T.mono } }, "最后错误：" + b.lastError) : null);
            })),
        ),
        h("div", { style: Object.assign({}, S.card, { borderStyle: "dashed" }) },
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8 } },
            "为什么需要这一页：宿主升级后，失效的模块**不会报错** —— 插件照常加载、路由照常注册，只是功能静默变空。",
            h("br"),
            "实测三次：0.3.0 去掉 llm/stream 拦截点（中文思考降级为注入约束）、新版 DOM 去掉 [data-chat-turn]（性能插件 12 个能力读不到数据）、commands 服务不存在（斜杠命令注册失败）。",
            h("br"),
            "所以这里既做**静态对账**（宿主有没有这个服务），也做**运行时熔断**（连续失败 3 次自动关），两层都过不去才会留在「运行中」。")),
      );
    }

    /*
     * 设置页（2026-12-15 重做）。
     *
     * 页面结构：页头卡片（子插件名 + 作用说明 + 模块总开关 + 当前状态）
     *          → 分组卡片（组标题 + 组说明 + 字段行）
     *          → 页脚（未保存改动 / 保存 / 已保存反馈 / 可折叠 JSON）。
     *
     * 字段行左列是 label + desc（每个字段都写清「这个键到底管什么」），右列是控件；
     * 与默认值不同的字段标「已改」，并可一键「恢复默认」。
     *
     * 全局设置（props.groups 为 null/undefined）显示全部组；
     * 某个子插件内只显示它 cfg 里列出的组。
     */

    /* 给嵌套路径写值：把 draft 的扁平 path 还原成 POST /config 的 patch 对象。 */
    function cfgSetPath(obj, path, value) {
      var parts = String(path).split(".");
      var node = obj;
      for (var i = 0; i < parts.length - 1; i += 1) {
        if (node[parts[i]] === null || typeof node[parts[i]] !== "object") node[parts[i]] = {};
        node = node[parts[i]];
      }
      node[parts[parts.length - 1]] = value;
      return obj;
    }

    /* 值比较：数字字段在 input 里会变成字符串，所以数字按数值比。 */
    function cfgSame(a, b) {
      if (a === b) return true;
      if (a === undefined || b === undefined || a === null || b === null) return false;
      if (typeof a === "boolean" || typeof b === "boolean") return a === b;
      if (typeof a === "number" || typeof b === "number") {
        var na = Number(a), nb = Number(b);
        return isFinite(na) && isFinite(nb) && na === nb;
      }
      return String(a) === String(b);
    }

    /* 默认值对象：当前约定是 GET /config 的 defaults（形状与 config 一致）；
       也兼容 data.config.defaults / data.configDefaults（老约定）。 */
    function cfgDefaultsOf(d) {
      if (!d) return null;
      if (d.config && d.config.defaults) return d.config.defaults;
      if (d.configDefaults) return d.configDefaults;
      if (d.defaults) return d.defaults;
      return null;
    }

    function PageSettings(props) {
      var d = props.data || {};
      var cfg = d.config || {};
      var isGlobal = props.groups === null || props.groups === undefined;
      var wanted = isGlobal ? null : props.groups;
      var groupList = isGlobal
        ? CFG_GROUPS
        : CFG_GROUPS.filter(function (g) { return wanted.indexOf(g.title) >= 0; });

      var draftS = useState({});
      var drafts = draftS[0], setDrafts = draftS[1];
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      var troubleS = useState(null);
      var trouble = troubleS[0], setTrouble = troubleS[1];
      var defsS = useState(cfgDefaultsOf(d));
      var defs = defsS[0], setDefs = defsS[1];
      var modS = useState(null);
      var modOverride = modS[0], setModOverride = modS[1];

      /* 默认值来自 GET /config：/state 里的 config 是「当前配置」，不含默认值。 */
      useEffect(function () {
        if (defs) return;
        fetchJson(API + "/config").then(function (r) {
          if (!r || !r.ok || !r.data) return;
          var dd = r.data.defaults || (r.data.config && r.data.config.defaults) || null;
          if (dd) setDefs(dd);
        });
      }, []);

      var visible = {};
      groupList.forEach(function (g) { (g.fields || []).forEach(function (f) { visible[f.path] = true; }); });
      var dirtyPaths = Object.keys(drafts).filter(function (p) { return visible[p]; });
      var dirtyCount = dirtyPaths.length;

      function currentOf(f) {
        if (Object.prototype.hasOwnProperty.call(drafts, f.path)) return drafts[f.path];
        var raw = getIn(cfg, f.path);
        if (raw === undefined && defs) raw = getIn(defs, f.path);
        return raw;
      }
      function defaultOf(f) { return defs ? getIn(defs, f.path) : undefined; }
      function isModified(f) {
        var dv = defaultOf(f);
        if (dv === undefined) return false;
        var cv = currentOf(f);
        if (cv === undefined) return false;
        return !cfgSame(cv, dv);
      }

      function edit(f, value) {
        var saved = getIn(cfg, f.path);
        if (saved === undefined && defs) saved = getIn(defs, f.path);
        var next = Object.assign({}, drafts);
        if (saved !== undefined && cfgSame(value, saved)) delete next[f.path];
        else next[f.path] = value;
        setDrafts(next);
        setFlash(null);
        setTrouble(null);
      }

      function discard() {
        setDrafts({});
        setFlash("已放弃未保存的改动");
        setTrouble(null);
      }

      function buildPatch() {
        var patch = {};
        dirtyPaths.forEach(function (p) { cfgSetPath(patch, p, drafts[p]); });
        return patch;
      }

      function save() {
        if (!dirtyCount) { setFlash("没有待保存的改动"); return; }
        var n = dirtyCount;
        setBusy(true); setTrouble(null); setFlash(null);
        fetchJson(API + "/config", { method: "POST", body: { patch: buildPatch() } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) {
            setDrafts({});
            setFlash("已保存 " + n + " 项改动，即时生效");
            if (typeof props.refresh === "function") props.refresh();
          } else {
            setTrouble((r && r.data && r.data.error) || (r && r.error) || "保存失败");
          }
        });
      }

      function resetField(f) {
        var dv = defaultOf(f);
        if (dv === undefined) { setTrouble("默认值还没读到（GET /config 未返回 defaults），稍后再试"); return; }
        var next = Object.assign({}, drafts);
        delete next[f.path];
        setDrafts(next);
        setBusy(true); setTrouble(null); setFlash(null);

        function done() {
          setBusy(false);
          setFlash("已恢复默认：" + f.label);
          if (typeof props.refresh === "function") props.refresh();
        }
        /* 降级：server 端还没有 reset 时，按默认值走 patch。 */
        function fallbackPatch() {
          var patch = {};
          cfgSetPath(patch, f.path, dv);
          return fetchJson(API + "/config", { method: "POST", body: { patch: patch } }).then(function (r2) {
            if (r2 && r2.ok && r2.data && r2.data.ok !== false) done();
            else {
              setBusy(false);
              setTrouble((r2 && r2.data && r2.data.error) || (r2 && r2.error) || "恢复默认失败");
            }
          });
        }
        fetchJson(API + "/config", { method: "POST", body: { reset: [f.path] } }).then(function (r) {
          if (r && r.ok && r.data && r.data.ok !== false) {
            /* 支持 reset 时 config 里该键应已回到默认；否则说明它把 reset 当未知键忽略了。 */
            var sc = r.data.config;
            if (!sc || cfgSame(getIn(sc, f.path), dv)) { done(); return; }
            return fallbackPatch();
          }
          if (r && (r.status === 400 || r.status === 404)) return fallbackPatch();
          setBusy(false);
          setTrouble((r && r.data && r.data.error) || (r && r.error) || "恢复默认失败");
        });
      }

      function openPanel() {
        if (typeof window !== "undefined") window.open(API + "/panel?reload=1", "_blank", "noopener");
      }

      function reloadDisk() {
        setBusy(true);
        fetchJson(API + "/memory", { method: "POST", body: { action: "reload" } }).then(function (r) {
          setBusy(false);
          setFlash(r.ok ? "已从磁盘重新加载记忆" : ((r.data && r.data.error) || r.error || "重载失败"));
          if (typeof props.refresh === "function") props.refresh();
        });
      }

      /* ---------- 页头 ---------- */
      var subName = isGlobal ? "全部设置" : (props.subName || "设置");
      var subDesc = isGlobal
        ? "DSH 插件工具箱的全部配置项，按功能分组；进入某个子插件后只显示它自己的那几组。"
        : (props.subDesc || "这个子插件的配置项。");
      var mod = isGlobal ? "" : (props.subMod || "");
      var rawMod = mod ? getIn(cfg, "modules." + mod) : undefined;
      var modOn = rawMod === false ? false : (rawMod && typeof rawMod === "object" ? rawMod.enabled !== false : true);
      if (modOverride !== null) modOn = modOverride;
      var caps = d.capabilities || {};
      var capRows = caps.modules || [];
      var capRow = null;
      for (var ci = 0; ci < capRows.length; ci += 1) if (capRows[ci].id === mod) capRow = capRows[ci];
      var brk = (caps.breaker && caps.breaker[mod]) || {};
      var stTone = T.label3, stLabel = "状态未知", stWhy = "";
      if (isGlobal) {
        var fieldCount = 0;
        groupList.forEach(function (g) { fieldCount += (g.fields || []).length; });
        stTone = T.ok;
        stLabel = groupList.length + " 组 · " + fieldCount + " 项";
        stWhy = "保存后写入 config.json 并即时生效。";
      } else if (!mod) {
        stLabel = "常驻";
        stWhy = "这个子插件没有独立模块开关。";
      } else if (!capRow) {
        stTone = modOn ? T.ok : T.label3;
        stLabel = modOn ? "已启用" : "已关闭";
        stWhy = "能力表还没回来（/state 未带 capabilities）。";
      } else if (!capRow.available) {
        stTone = T.bad;
        stLabel = "宿主不支持";
        stWhy = capRow.reason || ("宿主缺少能力：" + (capRow.missing || []).join("/"));
      } else if (brk.tripped) {
        stTone = T.bad;
        stLabel = "已熔断";
        stWhy = "连续失败 " + Number(brk.fails || 0) + " 次" + (brk.lastError ? "：" + brk.lastError : "");
      } else if (!modOn || capRow.userEnabled === false) {
        stTone = T.label3;
        stLabel = "已关闭";
        stWhy = "模块总开关已关；配置与数据保留。";
      } else if (capRow.optionalMissing && capRow.optionalMissing.length) {
        stTone = T.warn;
        stLabel = "降级运行";
        stWhy = capRow.reason || "";
      } else {
        stTone = T.ok;
        stLabel = "运行中";
        stWhy = capRow.reason || "";
      }

      function toggleModule(next) {
        if (!mod) return;
        setBusy(true); setTrouble(null); setFlash(null);
        var m = {};
        m[mod] = next;
        fetchJson(API + "/config", { method: "POST", body: { patch: { modules: m } } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) {
            setModOverride(next);
            setFlash(next ? "模块已启用" : "模块已停用（配置与数据保留）");
            if (typeof props.refresh === "function") props.refresh();
          } else {
            setTrouble((r && r.data && r.data.error) || (r && r.error) || "切换模块失败");
          }
        });
      }

      /* ---------- 字段行 ---------- */
      function fieldControl(f, cur) {
        if (f.type === "bool") {
          return h(Switch, { checked: cur === true, disabled: busy, label: f.label, onChange: function (v) { edit(f, v); } });
        }
        if (f.type === "select") {
          var sv = (cur === undefined || cur === null || cur === "") ? ((f.options || [])[0] || "") : String(cur);
          return h("select", {
            style: Object.assign({}, S.input, { width: 168, flex: "0 0 auto" }),
            value: sv, disabled: busy,
            onChange: function (e) { edit(f, e.target.value); },
          }, (f.options || []).map(function (o) { return h("option", { key: o, value: o }, o); }));
        }
        if (f.type === "text") {
          return h("input", {
            type: "text",
            style: Object.assign({}, S.input, { width: 232, flex: "0 0 auto" }),
            value: cur === undefined || cur === null ? "" : String(cur),
            disabled: busy,
            placeholder: f.placeholder || "",
            onChange: function (e) { edit(f, e.target.value); },
          });
        }
        return h("input", {
          type: "number",
          min: f.min, max: f.max, step: f.step,
          style: Object.assign({}, S.input, { width: 104, textAlign: "right", flex: "0 0 auto" }),
          value: cur === undefined || cur === null ? "" : String(cur),
          disabled: busy,
          onChange: function (e) {
            var v = e.target.value;
            edit(f, v === "" ? 0 : Number(v));
          },
        });
      }

      function fieldRow(f) {
        var cur = currentOf(f);
        var dv = defaultOf(f);
        var modified = isModified(f);
        return h("div", { key: f.path, style: { display: "flex", alignItems: "center", gap: 16, padding: "7px 0", flexWrap: "wrap" } },
          h("div", { style: { flex: "1 1 220px", minWidth: 0 } },
            h("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" } },
              h("span", { style: { fontSize: 11.5, color: T.label1, fontWeight: 550, lineHeight: 1.45 } }, f.label),
              modified ? h("span", { style: { display: "inline-flex", alignItems: "center", padding: "0 6px", borderRadius: 5, fontSize: 9.5, lineHeight: "16px", color: ACCENT_TEXT, border: "1px solid " + soft(ACCENT, 34), background: soft(ACCENT, 10) } }, "已改") : null,
              modified ? h("button", {
                type: "button", disabled: busy,
                title: "恢复默认值" + (dv !== undefined ? "：" + JSON.stringify(dv) : ""),
                onClick: function () { resetField(f); },
                style: { border: "none", background: "transparent", padding: "0 2px", cursor: busy ? "default" : "pointer", fontSize: 10, color: ACCENT_TEXT, fontFamily: T.font },
              }, "恢复默认") : null),
            f.desc ? h("div", { style: { fontSize: 10.5, color: T.label3, lineHeight: 1.6, marginTop: 2 } }, f.desc) : null),
          fieldControl(f, cur));
      }

      /* ---------- 页头卡片 ---------- */
      var headCard = h("div", { style: S.card },
        h("div", { style: { display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" } },
          !isGlobal && props.subGrad
            ? h("span", { style: { width: 34, height: 34, borderRadius: 10, flex: "0 0 auto", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, color: "#fff", background: "linear-gradient(135deg, " + props.subGrad[0] + ", " + props.subGrad[1] + ")" } }, props.subMark || "")
            : null,
          h("div", { style: { flex: "1 1 220px", minWidth: 0 } },
            h("div", { style: { fontSize: 14, fontWeight: 650, color: T.label1, letterSpacing: -0.1 } }, subName),
            h("div", { style: { fontSize: 11, color: T.label3, lineHeight: 1.7, marginTop: 3 } }, subDesc)),
          !isGlobal && mod
            ? h("div", { style: { display: "inline-flex", alignItems: "center", gap: 8, flex: "0 0 auto", paddingTop: 2 } },
                h("span", { style: { fontSize: 10.5, color: modOn ? T.label2 : T.label3 } }, modOn ? "已启用" : "已停用"),
                h(Switch, { checked: modOn, disabled: busy, onChange: function (v) { toggleModule(v); }, label: mod + " 模块总开关" }))
            : null),
        h("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10, paddingTop: 10, borderTop: "1px solid " + T.line1 } },
          h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10.5, color: stTone } },
            h("span", { style: { width: 6, height: 6, borderRadius: 3, background: stTone, display: "inline-block" } }),
            stLabel),
          stWhy ? h("span", { style: { fontSize: 10.5, color: T.label3, lineHeight: 1.6 } }, stWhy) : null));

      /* ---------- 分组卡片 ---------- */
      function groupCard(g) {
        return h(Card, { key: g.title, title: g.title },
          g.note ? h("div", { style: { fontSize: 10.5, color: T.label3, lineHeight: 1.65, marginTop: -6, marginBottom: 6 } }, g.note) : null,
          h("div", { style: { display: "flex", flexDirection: "column" } },
            (g.fields || []).map(function (f) { return fieldRow(f); })));
      }

      /* ---------- 页脚 ---------- */
      var previewCfg = cfg;
      if (dirtyCount) {
        try {
          previewCfg = JSON.parse(JSON.stringify(cfg));
          dirtyPaths.forEach(function (p) { cfgSetPath(previewCfg, p, drafts[p]); });
        } catch (e) { previewCfg = cfg; }
      }
      var footer = h("div", { style: S.card },
        h("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } },
          h("div", { style: { flex: "1 1 180px", minWidth: 0 } },
            h("div", { style: { fontSize: 12, fontWeight: 600, color: dirtyCount ? T.label1 : T.label3 } }, dirtyCount ? ("未保存改动 " + dirtyCount + " 项") : "没有未保存改动"),
            h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2 } }, dirtyCount ? "点保存后写入 config.json 并即时生效。" : "改动只留在本页，点保存才写入 config.json。")),
          dirtyCount ? h("button", { type: "button", disabled: busy, onClick: discard, style: Object.assign({}, S.btn, S.btnQuiet, { height: 28 }) }, "放弃改动") : null,
          h("button", { type: "button", disabled: busy || !dirtyCount, onClick: save, style: Object.assign({}, S.btn, S.btnPrimary, { height: 28 }) }, busy ? "保存中…" : (dirtyCount ? ("保存 " + dirtyCount + " 项") : "保存"))),
        flash ? h("div", { style: { fontSize: 11, color: T.ok, marginTop: 8 } }, flash) : null,
        trouble ? h("div", { style: { marginTop: 8 } }, h(Notice, { tone: T.bad, mark: "×" }, trouble)) : null,
        h("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 } },
          h("button", { type: "button", disabled: busy, onClick: reloadDisk, style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, fontSize: 11 }) }, "重载磁盘"),
          h("button", { type: "button", onClick: openPanel, style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, fontSize: 11 }) }, "独立控制台")),
        d.package && d.package.root
          ? h("div", { style: { fontSize: 10, color: T.label3, fontFamily: T.mono, marginTop: 6, wordBreak: "break-all" } }, "包目录 " + d.package.root)
          : null,
        h("details", { style: { marginTop: 10 } },
          h("summary", { style: { cursor: "pointer", fontSize: 10.5, color: T.label3 } }, dirtyCount ? "配置 JSON（含未保存改动）" : "当前生效配置（JSON）"),
          h("pre", { style: Object.assign({}, S.pre, { marginTop: 8, maxHeight: 280, overflow: "auto" }) }, JSON.stringify(previewCfg, null, 1))));

      var emptyState = (!isGlobal && groupList.length === 0)
        ? h("div", { style: Object.assign({}, S.card, { borderStyle: "dashed" }) },
            h("div", { style: { fontSize: 11, color: T.label3, lineHeight: 1.8 } }, (subName || "这个子插件") + " 目前没有可配置项。它的行为由页头的模块开关和宿主能力决定。"))
        : null;

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 12 } },
        headCard,
        emptyState,
        groupList.map(groupCard),
        footer);
    }
