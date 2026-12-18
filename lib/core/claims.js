/**
 * 声明台账（Claim Ledger）—— 子插件「我占了什么」的自述表。
 *
 * 为什么需要它（2026-12-14，用户要求「多个子插件互不干扰」）：
 *   五个子插件共用同一份 systemPrompt、同一张工具表、同一张路由表、同一个 dataDir。
 *   三个以上就靠不住人肉记「谁占了哪个名字」—— 实测已经在这上面栽过两次：
 *     ① 关掉中文思考，它还在 pre-step 注入「思考必须用中文」（守卫只看静态层，没看模块开关）
 *     ② 关掉记忆，systemPrompt 还在教模型「用 toolbox_recall / toolbox_remember」（rules 段无条件注册）
 *   两次都不是「代码写错」，是「没人知道谁占了哪块地」。
 *
 * 外部先例：VS Code 的 contribution points —— 扩展在清单里声明自己贡献什么，
 *   注册表合并时按 namespace 处理；同一个 language alias 被两个扩展声明是真 bug。
 *   四条证据（2026-12-15 用 GitHub API 逐条核对过标题与状态，不是凭印象引的）：
 *     microsoft/vscode-docs#4677  "Document how declarative language feature contributions from different sources are merged"（open）
 *     microsoft/vscode-docs#2862  "Clash between two extensions using same language alias"（closed）
 *     microsoft/vscode#135965        "Same extension in different language contributions"（closed）
 *     microsoft/vscode#67829         "Clash between two extensions using same language alias"（closed）
 *   结论不是「别让两个插件声明同名」，而是「声明必须显式、可枚举、能被机器查」。
 *
 * 设计取舍：**只观测，不拦截**。
 *   拦截（claim 失败就 throw）会把一个配置错误升级成插件加载失败 ——
 *   用户看到的是「插件挂了」，真正原因却是一行名字撞车。
 *   观测则让冲突出现在 /state 的 claims.conflicts 里，由门禁脚本判失败。
 *   线上宽容、构建严格，这是两边都能接受的位置。
 *
 * 2026-12-15 补全（本体机制）：hook（谁挂了哪个宿主钩子）与 data-file（谁拥有
 *   dataDir 下哪个文件）两类之前只有类型定义、没有注册通路。现在：
 *     · 钩子模块 mount(ctx, handlers, claims) 内自注册，claims 是可选参数；
 *     · 数据文件按「owner 第一次在台账上出现」自动补登（见 DATA_FILE_OWNERS 上方注释）；
 *     · safeClaim() 统一做「有台账就记、拿不到就跳过、绝不抛错」。
 *   没有改 index.js：createClaimLedger() 会把新台账记为当前台账，钩子模块拿不到
 *   显式 claims 时走当前台账（即 apply 刚创建的那一份）；连台账都没有（独立单测）
 *   才真正跳过。
 */

/* 允许的声明类型。新增一种地貌（比如 event、storage）就在这里加一行。 */
export const CLAIM_KINDS = ["prompt-section", "tool", "route", "hook", "data-file"];

/**
 * dataDir 文件 → 拥有它的子插件（唯一名单来源，改这里就行）。
 *
 * 「拥有」= 谁写它、谁负责它的格式与轮转。多个模块共用的基础设施文件
 * （audit.jsonl / config.json / boot-probe.json）归 core。
 *
 * 只列**真正有写入点**的文件：
 *   · 历史残留 memories.jsonl.bak-* 不列（已无写入代码，只留下来给人取证）；
 *   · store.js 的 LAYOUT 里 scenes.jsonl 只有占位没有写入点（场景卡存在
 *     memories.jsonl 里 layer=L2），不列 —— 名单与实现对齐，不留空头支票。
 *
 * 登记时机：**owner 第一次在台账上声明任何东西时**自动补登它名下的数据文件。
 * 为什么不写成无条件静态声明：模块关掉后它的声明必须一并消失（隔离门禁按
 * byOwner 查「已关闭模块 0 条声明」）。而「模块开没开」唯一可验证的信号，
 * 就是它有没有在台账上出现 —— 所以随第一次声明自动补，既不漏也不多。
 */
export const DATA_FILE_OWNERS = [
  /* 记忆（distill / memory / store / embed） */
  { file: "memories.jsonl", owner: "memory", note: "记忆条目主文件（append-only；压实后每 id 只留最后一行）" },
  { file: "edges.jsonl", owner: "memory", note: "记忆关系边（toolbox_link 等写操作）" },
  { file: "events.jsonl", owner: "memory", note: "L0 对话捕获 + 折叠原文存档（[[NXFOLD:…]] 可回查；轮转 events.archive.jsonl）" },
  { file: "inbox.jsonl", owner: "memory", note: "L0 候选收件箱（轮转 inbox.archive.jsonl）" },
  { file: "profile.json", owner: "memory", note: "L3 画像（distill 全量重算）" },
  { file: "embeddings.jsonl", owner: "memory", note: "向量缓存（每行 {hash, model, vec}）" },
  { file: "scopes.json", owner: "memory", note: "作用域规则模板（toolbox_scope init 写）" },
  { file: "exports/", owner: "memory", note: "toolbox_export 导出目录（占位：目录级所有权）" },
  /* 核心基础设施 */
  { file: "audit.jsonl", owner: "core", note: "写操作审计（recordAudit；轮转 audit.archive.jsonl）" },
  { file: "config.json", owner: "core", note: "归一化后的用户配置（persistConfig）" },
  { file: "boot-probe.json", owner: "core", note: "启动探针（host/probe.js；每次 apply 累加字段）" },
  /* 中文思考 */
  { file: "zh-monitor.json", owner: "zh", note: "思考语言监控快照（5 秒刷新）" },
  { file: "zh-req.json", owner: "zh", note: "请求配置探针快照（10 秒刷新）" },
  { file: "zh-events.jsonl", owner: "zh", note: "中文思考事件流水（轮转 zh-events.1.jsonl）" },
  /* 破甲 */
  { file: "armor-events.jsonl", owner: "armor", note: "破甲证据链（轮转 armor-events.1.jsonl）" },
  /* 上下文观测 */
  { file: "metrics.jsonl", owner: "contextObserve", note: "每 turn 一行上下文水位（轮转 metrics.archive.jsonl）" },
  { file: "usage-diagnostic.json", owner: "contextObserve", note: "真实 usage 读取诊断" },
  /* 性能体检 */
  { file: "perf-events.jsonl", owner: "perf", note: "性能证据链（轮转 perf-events.1.jsonl）" },
  { file: "perf-audit.json", owner: "perf", note: "静态审计缓存" },
  /* 省 Token（v1.77.0 起写证据链） */
  { file: "token-saver-events.jsonl", owner: "tokenSaver", note: "省 token 证据链（工具输出压缩 / 失败循环检测；轮转 token-saver-events.1.jsonl）" },
];

/** 当前台账：apply 里的 createClaimLedger() 会把它设为最新一份。 */
let activeLedger = null;

/** 取当前台账（没创建过就是 null）。 */
export function getActiveClaimLedger() {
  return activeLedger;
}

/** 清空当前台账（测试用：模拟「拿不到 claims」的独立调用场景）。 */
export function clearActiveClaimLedger() {
  activeLedger = null;
}

/**
 * 安全登记：有台账就记一条，拿不到台账就静默跳过，**绝不抛错**。
 *
 * @param {object|null|undefined} claims 显式传入的台账（可选）。不传时用当前台账。
 * @param {string} owner  子插件名（memory / zh / armor / contextObserve / perf / graph / inject / core）
 * @param {string} kind   声明类型（CLAIM_KINDS 之一）
 * @param {string} id     位置标识（钩子=事件名；数据文件=文件名）
 * @param {string} [note] 说明
 * @returns {object|null} 台账返回的登记行；跳过或异常时 null
 */
export function safeClaim(claims, owner, kind, id, note) {
  try {
    const ledger = claims && typeof claims.claim === "function" ? claims : activeLedger;
    if (!ledger || typeof ledger.claim !== "function") return null;
    return ledger.claim(owner, kind, id, note);
  } catch {
    return null;
  }
}

/**
 * 显式登记数据文件所有权（补充入口；正常情况下由 owner 首次声明自动补登）。
 * 只登记 `owners` 里列出的 owner（不传=全部），返回新登记的条数。
 */
export function declareDataFileClaims(claims, owners) {
  try {
    const ledger = claims && typeof claims.claim === "function" ? claims : activeLedger;
    if (!ledger || typeof ledger.claim !== "function") return 0;
    const allow = Array.isArray(owners) && owners.length ? new Set(owners.map(String)) : null;
    const have = new Set((ledger.list ? ledger.list() : []).filter((r) => r.kind === "data-file").map((r) => r.id));
    let added = 0;
    for (const d of DATA_FILE_OWNERS) {
      if (allow && !allow.has(d.owner)) continue;
      if (have.has(d.file)) continue;
      ledger.claim(d.owner, "data-file", d.file, d.note);
      added += 1;
    }
    return added;
  } catch {
    return 0;
  }
}

export function createClaimLedger() {
  /** 全部声明，按登记顺序。 */
  const rows = [];
  /** 冲突：同一 (kind, id) 被不止一个 owner 声明。 */
  const conflicts = [];
  /** 首次占位：(kind, id) -> row。 */
  const first = new Map();
  /** 自动补登防重入（owner 声明 → 补 data-file 声明 → 回到 claim 时不再递归）。 */
  let seeding = false;

  function keyOf(kind, id) { return String(kind) + "\u0000" + String(id); }

  /* 把 owner 名下的数据文件补进台账（已登记过的跳过）。 */
  function seedDataFiles(owner) {
    if (seeding) return;
    seeding = true;
    try {
      for (const d of DATA_FILE_OWNERS) {
        if (d.owner !== owner) continue;
        if (first.has(keyOf("data-file", d.file))) continue;
        claim(owner, "data-file", d.file, d.note);
      }
    } finally {
      seeding = false;
    }
  }

  function claim(owner, kind, id, note) {
    const row = {
      owner: String(owner || "unknown"),
      kind: String(kind || "unknown"),
      id: String(id || ""),
      note: note ? String(note) : "",
      dupOf: null,
    };
    const k = keyOf(row.kind, row.id);
    const prev = first.get(k);
    if (prev) {
      row.dupOf = prev.owner;
      conflicts.push({
        kind: row.kind,
        id: row.id,
        owners: [prev.owner, row.owner],
        why: "同一位置被两个子插件声明",
      });
    } else {
      first.set(k, row);
    }
    rows.push(row);
    /* owner 第一次在台账上出现 → 把它拥有的数据文件一并登记。 */
    if (row.kind !== "data-file" && !row.dupOf) seedDataFiles(row.owner);
    return row;
  }

  function byOwnerOf() {
    const out = {};
    for (const r of rows) {
      if (!out[r.owner]) out[r.owner] = [];
      out[r.owner].push(r.kind + ":" + r.id);
    }
    return out;
  }

  const ledger = {
    /**
     * 登记一次占位。
     * owner：子插件名（memory / zh / armor / context / perf / panel / core）。
     * 返回登记行；重复时带 dupOf（第一次占位的 owner），且冲突表里多一条。
     */
    claim,

    /** 全部声明（拷贝，外部改不到内部）。 */
    list() { return rows.map((r) => ({ ...r })); },

    /** 冲突清单。构建期为空才算过。 */
    conflicts() { return conflicts.map((c) => ({ ...c, owners: c.owners.slice() })); },

    /** 按 owner 归类，给 /state 与面板用。 */
    byOwner() { return byOwnerOf(); },

    /** 汇总：总条数、各 kind 条数、冲突条数、按 owner 归类。一眼看出「谁占了多少地」。 */
    summary() {
      const counts = {};
      for (const r of rows) counts[r.kind] = (counts[r.kind] || 0) + 1;
      return { total: rows.length, counts, conflicts: conflicts.length, byOwner: byOwnerOf() };
    },
  };

  /* 最新创建的一份就是「当前台账」：钩子模块与数据文件自注册的落点。 */
  activeLedger = ledger;
  return ledger;
}
