/**
 * 记忆核心：一条记忆是什么、怎么存、怎么改、怎么删、谁看得见。
 *
 * 设计取舍（都对照过外部先例，不是拍脑袋）：
 *  - **追加式 + 内存 Map（last-write-wins）**，而不是就地改 JSON。
 *    理由：JSONL 追加是唯一在「进程被杀」时也不会写坏整个库的写法；
 *    改一条就追加一条新版本，读到最后一版就是当前值。代价是文件会涨，
 *    由 store.rotateJsonl 定期归档（归档仍可查，不退化成删除）。
 *  - **软删默认**。记忆是「用户说过的话」，误删的代价远高于留一条 tombstone。
 *    硬删要显式 { hard: true }，且会写进 audit。
 *  - **信任状态四分**（verified / stated / inferred / stale）。
 *    照 dsh-auto-memory 的教训：把「我推断的」和「用户明说的」放在同一档，
 *    模型就会把推断当事实反复引用，越用越错。
 *  - **作用域四类 + 授权三档**（照 @restregular/dsh-memory 的形状）：
 *    看得见 ≠ 改得动，读与写分开授权。
 */
import path from "node:path";
import { hashOf, normText, nowIso, oneLine, clip } from "./text.js";
import { appendJsonl, ensureDir, pathsOf, readJson, readJsonl, writeJson } from "./store.js";

export const KINDS = ["fact", "preference", "rule", "procedure", "decision", "entity", "note", "scene", "profile"];
export const TRUST = ["verified", "stated", "inferred", "stale"];
export const RESTRICTIONS = ["absolute", "normal", "unrestricted"];

const KIND_ALIAS = {
  fact: "fact", facts: "fact", 事实: "fact",
  preference: "preference", pref: "preference", 偏好: "preference", 喜好: "preference",
  rule: "rule", rules: "rule", 规则: "rule", 约束: "rule", constraint: "rule",
  procedure: "procedure", how: "procedure", 流程: "procedure", 步骤: "procedure",
  decision: "decision", 决定: "decision", 决策: "decision",
  entity: "entity", 实体: "entity", 人: "entity", 项目: "entity",
  note: "note", 笔记: "note",
  scene: "scene", 场景: "scene",
  profile: "profile", 画像: "profile",
};

export function normalizeKind(value) {
  const key = String(value ?? "").trim().toLowerCase();
  return KIND_ALIAS[key] ?? (KINDS.includes(key) ? key : "fact");
}

/* 2026-12-17（v1.53.0）：新增 "use" —— 检索再巩固（markUsed）写 salience 时的来源。 */
export const SALIENCE_SOURCES = new Set(["manual", "feedback", "decay", "default", "use"]);

/** salience 的来源标记。未知值一律回落到 default（老数据没这个字段）。 */
function normalizeSalienceSource(v) {
  const s = String(v ?? "").trim();
  return SALIENCE_SOURCES.has(s) ? s : "default";
}

export function normalizeTrust(value) {
  const key = String(value ?? "").trim().toLowerCase();
  return TRUST.includes(key) ? key : "stated";
}

const HEX = "0123456789abcdef";
function newId(prefix = "m") {
  let s = "";
  for (let i = 0; i < 10; i += 1) s += HEX[Math.floor(Math.random() * 16)];
  return prefix + "-" + s;
}

export function normalizeScope(scope, fallback = "global") {
  const raw = String(scope ?? "").trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (lower === "global" || lower === "全局") return "global";
  if (lower === "project" || lower === "项目") return "project:default";
  if (lower === "session" || lower === "会话") return "session:current";
  if (/^(project|session|custom):/i.test(raw)) return raw.replace(/^(project|session|custom):/i, (m) => m.toLowerCase());
  return "custom:" + raw;
}

export function scopeKind(scope) {
  const s = String(scope ?? "");
  const i = s.indexOf(":");
  return i < 0 ? s : s.slice(0, i);
}

/** 一条记忆的展示名：作用域带类型前缀，避免不同作用域同名时看起来像同一条。 */
export function scopeLabel(scope) {
  const s = String(scope ?? "global");
  const kind = scopeKind(s);
  const zh = { global: "全局", project: "项目", session: "会话", custom: "自定义" }[kind] ?? kind;
  if (kind === "global") return zh;
  const name = s.slice(kind.length + 1) || "";
  return name ? zh + "·" + name : zh;
}

export function makeMemory(input = {}) {
  const text = normText(input.text ?? input.content ?? "");
  const at = input.createdAt && Number.isFinite(Date.parse(input.createdAt)) ? input.createdAt : nowIso();
  const scope = normalizeScope(input.scope, "global");
  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => normText(t).toLowerCase()).filter(Boolean).slice(0, 16)
    : [];
  const kind = normalizeKind(input.kind);
  return {
    id: input.id ?? newId("m"),
    text: clip(text, 4000),
    title: oneLine(input.title ?? text, 60),
    kind,
    /*
     * decisionCritical：改变这条记忆的值，会改变「正确的下一步动作」吗？（2026-12-13 加）
     *
     * 依据 DC-Bench (arXiv 2612.01503)：decision-critical 的定义是「改变它的值会改变
     * 正确的下一步动作，而任务与当前观察保持不变」。该基准实测 12 种现有方法
     * paired accuracy 最好只有 L1 57.5% / L2 27.9% —— 也就是说「能找回」和「能指导动作」
     * 是两件不同的事，而我们之前只测了前者。
     *
     * 默认从 kind 推断：rule（规则）与 decision（决策）天然是 decision-critical，
     * 其余为 false。可显式覆盖（比如一条 fact 也可能决定动作）。
     */
    /*
     * 使用反馈（2026-12-13 加）。
     *
     * 依据 arXiv 2612.10884 (DejaVuBench)：记忆驱动的自我改进「not guaranteed」，
     * 收益取决于模型能力**以及 verifier 反馈的细节与频率**。
     * 我们之前只有写入时验证（verified 需证据），没有「用完之后对不对」的反馈 ——
     * 于是「记忆让 agent 变好」永远无法证伪。
     *
     * 三个字段：
     *   usefulCount    —— 被标为「有用」的累计次数
     *   unusefulCount  —— 被标为「没用」的累计次数
     *   lastFeedbackAt —— 最后一次反馈时间
     *   feedbackLog    —— 最近 5 条反馈（含 why），用于回溯「为什么这个判断变了」
     *
     * 它不直接改检索权重，而是通过 salience 间接影响（retrieve.js 里 salience 权重 0.12）。
     * 这样只有一套排序逻辑，不引入第二个「隐式加分项」。
     */
    usefulCount: Number.isFinite(Number(input.usefulCount)) ? Number(input.usefulCount) : 0,
    unusefulCount: Number.isFinite(Number(input.unusefulCount)) ? Number(input.unusefulCount) : 0,
    lastFeedbackAt: input.lastFeedbackAt ?? null,
    feedbackLog: Array.isArray(input.feedbackLog) ? input.feedbackLog.slice(-5) : [],

    decisionCritical: input.decisionCritical !== undefined
      ? !!input.decisionCritical
      : (kind === "rule" || kind === "decision"),
    scope,
    tags,
    trust: normalizeTrust(input.trust),
    evidence: Array.isArray(input.evidence) ? input.evidence.slice(0, 8) : [],
    source: input.source && typeof input.source === "object" ? input.source : {},
    palace: input.palace && typeof input.palace === "object" ? input.palace : null,
    /*
     * appliesWhen：这条记忆「在什么条件下才适用」（2026-12-13 加）。
     * 依据《Setting, Topic, Target, and Goal》(arXiv 2612.10557)：
     *   一条偏好即使仍然有效，在 recipient/task/goal 变化时也需要不同处理。
     * 形如 { setting: [...], topic: [...], target: [...], goal: [...] }，全部可选。
     * 未声明（null）= 无条件适用（保持旧行为）。
     */
    appliesWhen: input.appliesWhen && typeof input.appliesWhen === "object"
      ? {
          setting: Array.isArray(input.appliesWhen.setting) ? input.appliesWhen.setting.slice(0, 8).map(String) : [],
          topic: Array.isArray(input.appliesWhen.topic) ? input.appliesWhen.topic.slice(0, 8).map(String) : [],
          target: Array.isArray(input.appliesWhen.target) ? input.appliesWhen.target.slice(0, 8).map(String) : [],
          goal: Array.isArray(input.appliesWhen.goal) ? input.appliesWhen.goal.slice(0, 8).map(String) : [],
        }
      : null,
    salience: Math.min(1, Math.max(0, Number(input.salience ?? 0.5) || 0.5)),
    pinned: input.pinned === true,
    createdAt: at,
    updatedAt: input.updatedAt ?? at,
    lastUsedAt: input.lastUsedAt ?? null,
    /*
     * salienceSource：谁最后动了 salience。
     *
     * 为什么需要（2026-12-14 机制审计发现）：salience 有**三个写入方** ——
     *   ① toolbox_update 手动设置（人的意志）
     *   ② toolbox_feedback 按「有没有帮上忙」调整（使用证据）
     *   ③ toolbox_decay soften 批量降权（清理策略）
     * 之前没有仲裁规则，人手动设的值会被后两个悄悄覆盖，而用户完全不知道。
     *
     * 现在：manual 的值受保护，decay 不再动它（feedback 仍可调 —— 那是更强的使用证据）。
     */
    salienceSource: normalizeSalienceSource(input.salienceSource),
    useCount: Math.max(0, Math.trunc(Number(input.useCount ?? 0) || 0)),
    supersedes: input.supersedes ?? null,
    supersededBy: input.supersededBy ?? null,
    expiresAt: input.expiresAt ?? null,
    layer: ["L1", "L2", "L3"].includes(input.layer) ? input.layer : "L1",
    hash: hashOf(text),
    deleted: input.deleted === true,
  };
}

/**
 * 目录里的全部记忆 + 关系 + 作用域授权，读进内存一份。
 *
 * 一次性载入而不是每次读文件：检索要扫全量算 BM25，读盘会让每次召回都变成
 * 几十毫秒的 IO。文件体积由 **compactJsonl 压实**守住（同 id 只留最后一行），
 * 而不是 rotateJsonl —— 后者会把这批记忆搬进 archive，等于丢活数据。
 *
 * 【2026-12-13 修】这句原来写的是「文件上限由 rotateJsonl 守住（默认 4 MB / 留 3000 行）」，
 * 但 memories 根本不在轮转列表里（轮转列表是 events/audit/inbox/metrics）——
 * 因为轮转会把活记忆搬走。注释与实现不符，实测 34 条记忆胀成 130 行 / 556 KB。
 */
export class MemoryStore {
  constructor(dataDir) {
    this.dataDir = ensureDir(dataDir);
    this.files = pathsOf(dataDir);
    this.map = new Map();
    this.edgeList = [];
    /* 运行时由 config.scopes.restriction 覆盖（2026-12-15 接上；null = 用 scopes.json 里的值）。 */
    this.scopeRestriction = null;
    this.scopesFile = readJson(this.files.scopes, null) ?? {
      defaults: { bind: ["global", "project"], access: "read" },
      rules: {},
      restriction: "normal",
    };
    this.counters = { readSkipped: 0, duplicateDropped: 0 };
    /** 变更计数：检索索引靠它判断「要不要重建」，比每次比对全量内容便宜得多。 */
    this.rev = 0;
    /** 上次看到的文件 mtime（多进程共享检测用）。 */
    this._mtime = 0;
    /** 上次 stat 的时间（节流：热路径上每步都 stat 是浪费）。 */
    this._lastStatAt = 0;
    this.reload();
  }

  /**
   * 文件被别人改过就重载。
   *
   * 为什么必须有它（2026-12-12 实测）：toolbox 现在是**多进程共享一个库**——
   * 宿主插件、MCP server（Cursor / Claude Code）、CLI、LLM 抽取器都会写。
   * 但 MemoryStore 在构造时 reload 一次就再也不看磁盘，于是：
   * 抽取器刚写入 7 条，宿主调 toolbox_scan_memories 仍然只看到 3 条；
   * 用 MCP 记住的事，要重启 DSH 才出现在注入里。
   * 这不是「最终一致」，这是「除非重启否则不一致」——对记忆库是致命的。
   *
   * 节流 800ms：热路径每步 stat 一次文件太浪费，而 800ms 的陈旧窗口
   * 对「人读一眼」的场景完全够用。
   */
  reloadIfChanged() {
    // 时间点快照是「那一刻的只读视图」，绝不能因为磁盘变了就被 reload 成当前状态 ——
    // 否则 asOf 查询的结果会随之后的写入被悄悄改掉，而调用方以为看到的是历史。
    if (this._isSnapshot) return false;
    const now = Date.now();
    if (now - this._lastStatAt < 800) return false;
    this._lastStatAt = now;
    try {
      const st = fs.statSync(this.files.memories);
      if (st.mtimeMs === this._mtime) return false;
      this._mtime = st.mtimeMs;
      this.reload();
      return true;
    } catch {
      return false; // 文件还不存在（首次启动）或读不到，保持现状
    }
  }

  reload() {
    const { rows, skipped } = readJsonl(this.files.memories);
    this.counters.readSkipped = skipped;
    this.map.clear();
    for (const row of rows) {
      if (!row || typeof row.id !== "string") continue;
      const mem = makeMemory(row);
      mem.updatedAt = row.updatedAt ?? mem.updatedAt;
      this.map.set(mem.id, mem);
    }
    const edges = readJsonl(this.files.edges);
    this.edgeList = edges.rows.filter((e) => e && typeof e.from === "string" && typeof e.to === "string");
    return this;
  }

  /**
   * 时间点快照：重建「asOf 那一刻」的库状态。
   *
   * 为什么需要它（2026-12-12 补，对应 Zep/Graphiti 的 bi-temporal）：
   * 我们的存储本来就是追加式的 —— 同一个 id 改一次就多一行，历史全在文件里。
   * 但 reload() 用 Map 覆盖，只留最后一版，于是「上周这个决定是什么」这类问题
   * 在本机根本答不出来，只能看到当前值。
   *
   * 这里不新建存储、不加字段，直接按 updatedAt 过滤原始行取每 id 的最后一版：
   *  - 只取 updatedAt <= asOf 的行（那一刻之后发生的修改不可见）
   *  - 再按 id 取最后一行（同一时刻内仍以最后写入为准）
   * 代价是一次全文件扫描，所以只在显式查询时用，不进热路径。
   */
  atTime(asOf) {
    const ts = Date.parse(String(asOf ?? ""));
    if (!Number.isFinite(ts)) return null;
    const { rows } = readJsonl(this.files.memories);
    const latest = new Map();
    for (const row of rows) {
      if (!row || typeof row.id !== "string") continue;
      const at = Date.parse(String(row.updatedAt ?? row.createdAt ?? ""));
      if (!Number.isFinite(at) || at > ts) continue;
      latest.set(row.id, row);
    }
    const out = new Map();
    for (const [id, row] of latest) out.set(id, makeMemory(row));
    const snap = Object.create(MemoryStore.prototype);
    snap.dataDir = this.dataDir;
    snap.files = this.files;
    snap.map = out;
    snap.edgeList = this.edgeList;
    snap.scopesFile = this.scopesFile;
    snap.counters = { readSkipped: 0, duplicateDropped: 0 };
    snap.rev = this.rev;
    snap._isSnapshot = true;   // 见 reloadIfChanged：快照不跟随磁盘变化
    return snap;
  }

  /** 活的（未删、未过期、未被取代）记忆。 */
  live(now = Date.now()) {
    this.reloadIfChanged();
    /*
     * 结果缓存（2026-12-13 性能实测）。
     * live() 被大量调用：recall 每条候选要查、findNearDuplicate 每次写入要遍历全库、
     * 面板每个区块要数条数。1000 条时每次重建数组 + 逐条判 deleted/supersededBy/expiresAt，
     * 单次约 0.1ms —— 但 findNearDuplicate 一次写入就调它一遍，累积起来成了 14ms 的瓶颈。
     *
     * 缓存键是 (rev, now 的 500ms 桶)：
     *   rev 保证写操作后立刻失效（不会读到旧数据）；
     *   500ms 桶保证 expiresAt 的过期判断不会因为缓存而推迟太久。
     */
    const bucket = Math.floor(now / 500);
    if (this._liveCache && this._liveRev === (this.rev ?? 0) && this._liveBucket === bucket) {
      return this._liveCache;
    }
    const out = [];
    for (const mem of this.map.values()) {
      if (mem.deleted) continue;
      if (mem.supersededBy) continue;
      if (mem.expiresAt && Date.parse(mem.expiresAt) < now) continue;
      out.push(mem);
    }
    this._liveCache = out;
    this._liveRev = this.rev ?? 0;
    this._liveBucket = bucket;
    return out;
  }

  all(includeDeleted = false) {
    this.reloadIfChanged();
    return includeDeleted ? [...this.map.values()] : this.live();
  }

  get(id) {
    this.reloadIfChanged();
    const mem = this.map.get(String(id ?? ""));
    return mem && !mem.deleted ? mem : null;
  }

  /** 去重：同 scope 下正文规范化后相同，就算同一条。 */
  findByHash(hash, scope) {
    for (const mem of this.map.values()) {
      if (mem.deleted || mem.hash !== hash) continue;
      if (scope && mem.scope !== scope) continue;
      return mem;
    }
    return null;
  }

  save(input) {
    const draft = makeMemory(input);
    const dup = this.findByHash(draft.hash, draft.scope);
    if (dup && !input.force) {
      const merged = {
        ...dup,
        tags: [...new Set([...(dup.tags ?? []), ...draft.tags])],
        salience: Math.min(1, Math.max(dup.salience, draft.salience)),
        pinned: dup.pinned || draft.pinned,
        evidence: [...(dup.evidence ?? []), ...draft.evidence].slice(0, 8),
        updatedAt: nowIso(),
        duplicateHits: (dup.duplicateHits ?? 0) + 1,
      };
      appendJsonl(this.files.memories, merged);
      this.map.set(merged.id, merged);
      this.rev += 1;
      this.counters.duplicateDropped += 1;
      return { memory: merged, created: false };
    }
    appendJsonl(this.files.memories, draft);
    this.map.set(draft.id, draft);
    this.rev += 1;
    return { memory: draft, created: true };
  }

  update(id, patch = {}) {
    const cur = this.get(id);
    if (!cur) return null;
    const next = {
      ...cur,
      ...patch,
      /* v1.18.0（origin-bound authority）：来源是不可变审计字段，任何 patch 都改不了。
       * 否则一条 verified/ui 记忆可被工具 update 成任意 source，溯源就失去意义。 */
      source: cur.source,
      id: cur.id,
      createdAt: cur.createdAt,
      updatedAt: nowIso(),
    };
    /* v1.18.0：hash 不接受外部传入；patch.text 下面重算，没带 text 就保留原 hash。 */
    next.hash = cur.hash;
    if (patch.text !== undefined) {
      next.text = clip(normText(patch.text), 4000);
      next.title = oneLine(patch.title ?? next.text, 60);
      next.hash = hashOf(next.text);
    }
    if (patch.kind !== undefined) next.kind = normalizeKind(patch.kind);
    if (patch.trust !== undefined) next.trust = normalizeTrust(patch.trust);
    if (patch.scope !== undefined) next.scope = normalizeScope(patch.scope, cur.scope);
    if (patch.tags !== undefined) {
      next.tags = (Array.isArray(patch.tags) ? patch.tags : []).map((t) => normText(t).toLowerCase()).filter(Boolean).slice(0, 16);
    }
    appendJsonl(this.files.memories, next);
    this.map.set(next.id, next);
    this.rev += 1;
    return next;
  }

  /** 软删（默认）或硬删。硬删只从内存摘掉并写 tombstone，历史行仍在归档里 —— 可审计。 */
  forget(id, { hard = false } = {}) {
    const cur = this.get(id);
    if (!cur) return null;
    const row = { ...cur, deleted: true, deletedAt: nowIso(), updatedAt: nowIso(), hard: hard === true };
    appendJsonl(this.files.memories, row);
    this.map.set(cur.id, row);
    this.rev += 1;
    if (hard) {
      // 关系也要一起清，否则图上会留下悬空的边
      this.edgeList = this.edgeList.filter((e) => e.from !== id && e.to !== id);
      writeJson(this.files.edges, this.edgeList);
    }
    return row;
  }

  markUsed(ids) {
    const at = nowIso();
    for (const id of ids ?? []) {
      const cur = this.get(id);
      if (!cur) continue;
      /* 2026-12-15（audit-memory P1）：原来连 updatedAt 一起写 now → 每次自动注入（每轮 markUsed）都让 mem 看起来刚更新，
         fresh = exp(-daysSince(updatedAt)/halfLife) 恒等于 1 → 时间衰减只对没人用过的生效。只写 lastUsedAt。 */
      const next = { ...cur, lastUsedAt: at, useCount: (cur.useCount ?? 0) + 1 };
      /* 2026-12-17（v1.53.0）：检索再巩固（reconsolidation upon retrieval，arXiv 2605.08538）。
         被取回的记忆会被重新巩固 —— 非 manual 的 salience 微增 0.02（上限 0.85），source 记 "use"。
         manual（人的意志）不被覆盖；useCount 仍按原有语义 +1。 */
      if (cur.salienceSource !== "manual" && Number(cur.salience ?? 0.5) < 0.85) {
        next.salience = Math.min(0.85, Number(cur.salience ?? 0.5) + 0.02);
        next.salienceSource = "use";
      }
      appendJsonl(this.files.memories, next);
      this.map.set(id, next);
    }
    if ((ids ?? []).length) {
      this.rev += 1;
    }
  }

  /* ------------------------------------------------------------ 关系 */

  link(from, to, rel = "related", weight = 0.6) {
    if (!this.get(from) || !this.get(to)) return null;
    const rels = ["related", "supersedes", "depends", "part-of", "contradicts"];
    const r = rels.includes(rel) ? rel : "related";
    const exists = this.edgeList.find((e) => e.from === from && e.to === to && e.rel === r);
    if (exists) return exists;
    const edge = { id: newId("e"), from, to, rel: r, weight: Math.min(1, Math.max(0, Number(weight) || 0.6)), at: nowIso() };
    appendJsonl(this.files.edges, edge);
    this.edgeList.push(edge);
    this.rev += 1;
    return edge;
  }

  unlink(edgeId) {
    const before = this.edgeList.length;
    this.edgeList = this.edgeList.filter((e) => e.id !== edgeId);
    if (this.edgeList.length === before) return false;
    writeJson(this.files.edges, this.edgeList);
    return true;
  }

  edgesOf(id) {
    return this.edgeList.filter((e) => e.from === id || e.to === id);
  }

  /* ------------------------------------------------------------ 作用域授权 */

  saveScopes(next) {
    this.scopesFile = next;
    writeJson(this.files.scopes, next);
    return this.scopesFile;
  }

  scopeRule(scope) {
    const rules = this.scopesFile?.rules ?? {};
    return rules[scope] ?? null;
  }

  /**
   * 可见/可写判定。
   *  - restriction = absolute：域外一律不可见
   *  - normal（默认）：域外不可见正文，但会给索引（作用域 + 条数 + id + 摘要印象）
   *  - unrestricted：不设白名单
   */
  /** 由 index.js 从 config.scopes.restriction 同步（2026-12-15）。 */
  setScopeRestriction(v) { this.scopeRestriction = v || null; }

  accessOf(scope, mode = "read") {
    const restriction = this.scopeRestriction ?? this.scopesFile?.restriction ?? "normal";
    if (restriction === "unrestricted") return { visible: true, writable: true, restriction };
    /*
     * 【2026-12-13 修】默认 access 从 "read" 改为 "write"。
     *
     * 原因：原先默认只读，于是 toolbox_scope 检查 global 的写权限返回「拒绝」，
     * 但 toolbox_remember 写全局实际是能成功的 —— 检查接口和执行接口不一致。
     * 而「全局记忆可写」是本项目明确的设计（跨项目共享的前提）。
     * 所以把默认改对，让检查结果与实际行为一致。
     *
     * 想限制成只读的用户可以在 scopes.json 里显式写 access: "read"。
     */
    const defaults = this.scopesFile?.defaults ?? { bind: ["global", "project"], access: "write" };
    const rule = this.scopeRule(scope);
    const kind = scopeKind(scope);
    const bound = rule?.bind === true || (rule?.bind !== false && (defaults.bind ?? []).includes(kind));
    const access = rule?.access ?? defaults.access ?? "read";
    const visible = bound || rule?.bind === true;
    const writable = visible && (access === "write" || restriction === "unrestricted");
    return { visible, writable, restriction, bound, access };
  }

  writeScopesTemplate() {
    const out = { ...(this.scopesFile ?? {}) };
    out.defaults ??= { bind: ["global", "project"], access: "write" };
    out.rules ??= {};
    out.restriction ??= "normal";
    return out;
  }
}

/** 目录 + 记忆量的一句话概况，给 CLI 与面板顶部用。 */
export function describeStore(store) {
  const live = store.all();
  const byScope = {};
  for (const m of live) byScope[m.scope] = (byScope[m.scope] ?? 0) + 1;
  return {
    dataDir: store.dataDir,
    total: live.length,
    byScope,
    edges: store.edgeList.length,
    readSkipped: store.counters.readSkipped,
    memoryFile: path.basename(store.files.memories),
  };
}

/**
 * 记忆成熟度（engram maturation，2026-12-17，v1.55.0）。
 * 依据：arXiv 2605.08538 的 engram maturation —— 记忆被反复取用后从新生走向成熟。
 * 纯派生（不改存储字段、无需迁移）：
 *   new    useCount === 0
 *   used   useCount >= 1 但未达 mature
 *   mature useCount >= 3 且 createdAt 满 7 天
 */
export function maturityOf(mem, now = Date.now()) {
  const uses = Number(mem && mem.useCount) || 0;
  if (uses <= 0) return "new";
  const t = Date.parse(String((mem && mem.createdAt) || ""));
  const ageDays = Number.isFinite(t) ? (now - t) / 86400000 : 0;
  if (uses >= 3 && ageDays >= 7) return "mature";
  return "used";
}
