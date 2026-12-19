/**
 * 省 Token（tokenSaver）—— 确定性、可逆、不降智的省 token 机制。
 *
 * 依据 work/token-saver-research-oss.md（2026-12-18，40+ 仓库 / 18 篇论文调研）：
 *   ① 省 token 四条路线：输入压缩（有损）/ 工具输出压缩（确定性可逆）/ 上下文管理 / 缓存计费。
 *   ② 最安全高收益 = 工具输出确定性压缩（RTK、token-saver 的路线）+ 可逆折叠（Headroom CCR）
 *      + 稳定前缀吃 prompt caching（Anthropic 读 0.1x）。
 *   ③ 最危险 = LLMLingua 式 token 级删除（需外挂小模型、破坏代码/JSON、丢细节）—— 不做。
 *   ④ 2026 年爆火项目（caveman / RTK / Headroom / context-mode）全部走工具输出侧，不是提示词侧。
 *
 * 三条纪律：
 *   ① 纯函数优先（classify / compress / suggest 不读配置、不碰磁盘），可穷举单测；
 *   ② fail-open：压缩失败就返回原文，绝不静默丢信息；
 *   ③ 可逆：压缩前原文必须能按 archiveId 回读（fold-archive 已经在 events.jsonl 里）。
 */
import path from "node:path";
import { readJsonl } from "./store.js";

/** 折叠存档在 events.jsonl 里的 kind（与 step.js 写的一致）。 */
export const ARCHIVE_KIND = "fold-archive";

/** 压缩结果的行标记：可 grep、可识别（与 [[NXFOLD 同风格）。 */
export const TS_MARK = "[[NXTS";
/** v1.96.0：二级深压的标记（老 tool 消息只留头尾）。 */
export const DEEP_MARK = "[[NXTS 深压";

/** 关键行特征（错误/失败/堆栈）—— 任何类型都保留。 */
const KEY_LINE = [
  /\b(?:Error|TypeError|ReferenceError|SyntaxError|RangeError|AssertionError|Exception|Traceback)\b/,
  /\bexit code [1-9]\d*\b/i,
  /\b(?:FAILED|FAILURE|FAIL)\b/,
  /^\s*[✗✖✘×]\s/,
  /\b(?:at\s+\S+\s*\(.*:\d+:\d+\))/,
  /^\s*at\s+\S+/,
];

/** 噪声行特征（进度条 / spinner / 纯空白 / 分隔线）。 */
const NOISE_LINE = [
  /^\s*$/,
  /^[-=~_*#]{4,}\s*$/,
  /^\s*\[?[=#>-]{6,}[\]>]?\s*\d{0,3}%?\s*$/,
  /^\s*[|/\\-]\s*$/,
];

/** 类型 → 保留策略（只调这几个数，规则在 compressLines 里）。 */
const POLICY = {
  test: { keepHead: 3, keepTail: 12, keepContext: 0 },
  diff: { keepHead: 4, keepTail: 4, keepContext: 0 },
  log: { keepHead: 3, keepTail: 8, keepContext: 0 },
  file: { keepHead: 6, keepTail: 6, keepContext: 0 },
  json: { keepHead: 0, keepTail: 0, keepContext: 0 },
  text: { keepHead: 4, keepTail: 6, keepContext: 0 },
};

function isKeyLine(line) {
  for (const re of KEY_LINE) if (re.test(line)) return true;
  return false;
}

function isNoiseLine(line) {
  for (const re of NOISE_LINE) if (re.test(line)) return true;
  return false;
}

/** 把 \r 覆盖的行只保留最后一段（进度条常见：\r10% \r50% \r100%）。 */
function normalizeLines(text) {
  const raw = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  for (const line of raw) {
    const parts = line.split("\r").filter((s) => s.length > 0);
    out.push(parts.length ? parts[parts.length - 1] : "");
  }
  return out;
}

/**
 * 按内容特征分类。只做确定性判断（正则/JSON.parse），不猜语义。
 * @returns {{"type": string, reason: string}}
 */
/**
 * 实体白名单（文献安全策略第 2 条）。
 * 只抽「高价值、可在原文中逐字定位」的实体：UUID / 日期时间 / 文件路径(含行号) /
 * 错误码(ERR_ASSERTION 之类) / URL / 命令行($ 开头)。不抽所有数字 —— 那会让校验误报。
 * @returns {string[]} 去重后的实体字符串（都是原文子串）
 */
/* 全量实体（展示/抽取用，含高频的日期时间戳）。 */
const ENTITY_PATTERNS = [
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g,
  /\b[A-Za-z]:\\[^\s]+?(?=[\s,;]|$)/g,
  /\/(?:[\w.\-]+\/)*[\w.\-]+\.(?:js|mjs|ts|tsx|json|yaml|yml|py|log|txt|md|conf|ini|sh)(?::\d+(?::\d+)?)?/g,
  /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g,
  /https?:\/\/[^\s)]+/g,
];
/*
 * 稀有高价值实体（行级保留 + 压缩后校验）。
 * 关键：日期时间戳、普通路径**不**进这里 —— 它们在日志/diff 里每行都有，
 * 全当 mustKeep 会让压缩失效（no-gain）。只保「丢了就找不到证据」的：
 * UUID / ERR_* 错误码 / 带行号的路径 / URL / 命令行。
 */
const CRITICAL_ENTITY_PATTERNS = [
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g,
  /\/[\w.\-/]+\.(?:js|mjs|ts|tsx|json|yaml|yml|py|log|txt|md):\d+(?::\d+)?/g,
  /https?:\/\/[^\s)]+/g,
];

export function extractEntities(text, { critical = false } = {}) {
  const s = String(text ?? "");
  if (!s) return [];
  const out = new Set();
  for (const re of (critical ? CRITICAL_ENTITY_PATTERNS : ENTITY_PATTERNS)) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) { if (m[0]) out.add(m[0]); }
  }
  /* 命令行：取 $ 后的前两个 token（如 "npm test"），仅在全量模式（避免通用命令全保）。 */
  if (!critical) for (const line of s.split("\n")) {
    const cmd = line.match(/^\s*\$\s+(\S+\s+\S+)/);
    if (cmd) out.add(cmd[1]);
  }
  return [...out];
}

/**
 * 逐项校验：原文的实体是否都在压缩文本里（子串匹配）。
 * @returns {{ok:boolean,total:number,kept:number,missing:string[]}}
 */
export function verifyEntities(original, compressed) {
  const entities = extractEntities(original, { critical: true });
  const text = String(compressed ?? "");
  const missing = entities.filter((e) => !text.includes(e));
  return { ok: missing.length === 0, total: entities.length, kept: entities.length - missing.length, missing };
}

export function classifyToolOutput(text) {
  const s = String(text ?? "");
  const t = s.trim();
  if (!t) return { type: "text", reason: "empty" };
  if ((t.startsWith("{") || t.startsWith("[")) && t.length < 2000000) {
    try { JSON.parse(t); return { type: "json", reason: "json-parse-ok" }; } catch { /* 不是 JSON */ }
  }
  if (/^(diff --git |@@ -\d+,\d+ \+\d+,\d+ @@)/m.test(s)) return { type: "diff", reason: "hunk" };
  if (/\b(?:Test Files|Tests:|test result:|# pass|# fail|passing|failing)\b/.test(s) || /^\s*[✔✓✖✗]\s/m.test(s)) {
    return { type: "test", reason: "test-summary" };
  }
  if (/^\s*(?:\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|\[?(?:ERROR|WARN|WARNING|INFO|DEBUG|FATAL)\]?)/m.test(s)) {
    return { type: "log", reason: "level-or-timestamp" };
  }
  if (/\b(?:import |export |function |class |const |let |def |public |private )\b/.test(s) && /[{}();]/.test(s)) {
    return { type: "file", reason: "code-shape" };
  }
  return { type: "text", reason: "fallback" };
}

/**
 * 确定性压缩：按行去噪、去重、截断超长行、按类型保留关键行与头尾。
 * 不删关键行（错误/堆栈/失败用例），不改写任何行的内容（只截断超长行并标注）。
 *
 * @param {{maxLines?: number, maxLineChars?: number, minChars?: number, maxRatio?: number, entityGuard?: boolean}} [opts]
 * @returns {{ok: boolean, type: string, original: number, compressed: number, savedChars: number, savedTokens: number, keptKey: number, dropped: number, text: string, reason?: string}}
 */
export function compressToolOutput(text, opts = {}) {
  const src = String(text ?? "");
  const maxLineChars = Math.max(80, Math.trunc(Number(opts.maxLineChars) || 400));
  const minChars = Math.max(200, Math.trunc(Number(opts.minChars) || 800));
  const cls = classifyToolOutput(src);
  const type = cls.type;
  if (type === "json") return { ok: false, type, original: src.length, compressed: src.length, savedChars: 0, savedTokens: 0, keptKey: 0, dropped: 0, text: src, reason: "json-untouched" };
  if (src.length < minChars) return { ok: false, type, original: src.length, compressed: src.length, savedChars: 0, savedTokens: 0, keptKey: 0, dropped: 0, text: src, reason: "too-small" };
  const policy = POLICY[type] || POLICY.text;
  const lines = normalizeLines(src);
  /* 1) 去重 + 去噪 + 截断超长行（关键行 / 含实体行永远保留、不截断、不合并） */
  const entityGuard = opts.entityGuard !== false;
  const seen = new Map();
  const kept = [];
  let dropped = 0;
  let keptKey = 0;
  let keptEntity = 0;
  for (const raw of lines) {
    if (isNoiseLine(raw)) { dropped += 1; continue; }
    const key = isKeyLine(raw);
    if (key) keptKey += 1;
    const hasEntity = entityGuard && extractEntities(raw, { critical: true }).length > 0;
    if (hasEntity) keptEntity += 1;
    const mustKeep = key || hasEntity;
    /* 关键行 / 实体行永不截断 —— 截断会丢行尾的报错码 / 路径行号 / 日期 / 断言值。 */
    let line = (!mustKeep && raw.length > maxLineChars) ? raw.slice(0, maxLineChars) + " …(+" + (raw.length - maxLineChars) + " 字符)" : raw;
    if (!mustKeep) {
      const n = (seen.get(raw) || 0) + 1;
      seen.set(raw, n);
      if (n > 1) { dropped += 1; continue; }
    }
    kept.push({ line, key, mustKeep });
  }
  /* 2) 按类型筛选：保留 关键行 + 头 keepHead + 尾 keepTail；其余丢弃（记数） */
  const total = kept.length;
  let keep = new Set();
  for (let i = 0; i < Math.min(policy.keepHead, total); i += 1) keep.add(i);
  for (let i = Math.max(0, total - policy.keepTail); i < total; i += 1) keep.add(i);
  for (let i = 0; i < total; i += 1) if (kept[i].mustKeep) keep.add(i);
  /* diff 特殊：所有 +/- 变更行与 @@ 头都保留 */
  if (type === "diff") {
    for (let i = 0; i < total; i += 1) {
      const l = kept[i].line;
      if (/^(@@|diff --git|index |--- |\+\+\+ )/.test(l) || /^[+-](?![+-])/.test(l)) keep.add(i);
    }
  }
  /* 渲染：按 keep 集合生成正文（被丢弃的连续段折成一行「… (省略 N 行)」）。 */
  function render(keepSet) {
    const lines = [];
    let skippedRun = 0;
    for (let i = 0; i < total; i += 1) {
      if (keepSet.has(i)) {
        if (skippedRun > 0) { lines.push("… (省略 " + skippedRun + " 行)"); skippedRun = 0; }
        lines.push(kept[i].line);
      } else { skippedRun += 1; }
    }
    if (skippedRun > 0) lines.push("… (省略 " + skippedRun + " 行)");
    return lines.join("\n");
  }
  function wrap(body) {
    const header = TS_MARK + " 压缩 " + type + "] 原文 " + src.length + " → " + body.length + " 字符（- " + Math.max(0, src.length - body.length) + "），关键行 " + keptKey + " 条" + (keptEntity ? "、实体行 " + keptEntity + " 条" : "") + "已保留。原文可按 archiveId 回读。";
    return header + "\n" + body;
  }
  let body = render(keep);
  let out = wrap(body);
  /*
   * 压缩比上限护栏（v1.77.1）：文献口径 —— 抽取式 2–5x 是默认安全区，10x 只作上限实验。
   * 超过 maxRatio 就少丢一些行（把非关键行按均匀间隔回填），直到比率 ≤ 上限；
   * maxRatio=0 表示不限（最激进）。回填只加行、永不删关键行。
   */
  const maxRatio = opts.maxRatio === undefined ? 10 : Math.max(0, Number(opts.maxRatio) || 0);
  if (maxRatio > 0 && out.length > 0 && src.length / out.length > maxRatio) {
    const needLen = Math.ceil(src.length / maxRatio);
    /*
     * 二分找「最大的 step」使 out 长度仍 ≥ needLen（step 越大保留越少）。
     * step=1 全部保留；step>未保留行数 等于不补行（最狠）。单调：step 越大 out 越短。
     * 每次 render 是 O(total)，二分 ~log2(total) 次 —— 只在超限时才走。
     */
    let lo = 1;
    let hi = total;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const expanded = new Set(keep);
      let c = 0;
      for (let i = 0; i < total; i += 1) {
        if (keep.has(i)) continue;
        c += 1;
        if (c % mid === 0) expanded.add(i);
      }
      const candBody = render(expanded);
      const candOut = wrap(candBody);
      if (candOut.length >= needLen) { keep = expanded; body = candBody; out = candOut; lo = mid + 1; }
      else hi = mid - 1;
    }
  }
  if (out.length >= src.length) {
    return { ok: false, type, original: src.length, compressed: out.length, savedChars: 0, savedTokens: 0, keptKey, keptEntity, dropped, verify: verifyEntities(src, src), text: src, reason: "no-gain" };
  }
  return {
    ok: true, type, original: src.length, compressed: out.length,
    savedChars: src.length - out.length,
    savedTokens: Math.max(0, Math.round((src.length - out.length) / 3)),
    keptKey, keptEntity, dropped,
    verify: verifyEntities(src, out),
    text: out, reason: "ok",
  };
}

/**
 * 按 archiveId 回读折叠原文（可逆折叠，Headroom CCR 思路）。
 * events.jsonl 里 kind=fold-archive 的行带 archiveId；返回最新一条匹配。
 * @returns {{"ok": boolean, archiveId: string, text?: string, chars?: number, at?: string, error?: string}}
 */
/**
 * 请求层压缩（v1.86.0；opt-in，默认关）。
 *
 * 为什么需要：实机验证发现 folds=0 —— 折叠依赖「pre-step 有历史消息」，而宿主 pre-step 只给本轮 inbox，
 * 折叠永不触发。llm/stream 的 options.messages 才是完整请求消息；在这里压缩 tool 输出才能真正省 token。
 *
 * 约束：只改 role=tool 消息；已压缩（含 TS_MARK）跳过（幂等）；确定性可逆（archives 返回原文供写 events）；
 * 不改非 tool 消息、不改结构、不改顺序；纯函数（不修改入参）。
 * @returns {{messages: Array, changed: number, savedChars: number, savedTokens: number, archives: Array<{original:string,text:string}>}}
 */
/*
 * 32 位 FNV-1a 字符串哈希（只用于请求层压缩缓存的 key，不用于安全场景）。
 * v1.89.0：缓存命中让「每次 llm/stream 都重跑压缩」的 ~310ms 开销只剩首次。
 */
function fnv1a32(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/* v1.101.1：保持 content 形状。DSH 宿主会对数组 content 调 .some()；把 system 的 content 从数组写成字符串会让
 * 宿主抛「content.some is not a function」。所以替换文本时保留原来的形状：数组仍是数组（只留 text 块 + 非 text 块）。 */
function shapeContent(orig, text) {
  if (Array.isArray(orig)) {
    const rest = orig.filter((b) => !(b && b.type === "text"));
    return [{ type: "text", text }].concat(rest);
  }
  return text;
}
export function compressRequestMessages(messages, opts = {}) {
  const list = Array.isArray(messages) ? messages : [];
  const minChars = Math.max(200, Math.trunc(Number(opts.minChars) || 800));
  const callOpts = { minChars, maxLineChars: opts.maxLineChars, maxRatio: opts.maxRatio, entityGuard: opts.entityGuard };
  let changed = 0, savedChars = 0, savedTokens = 0, fresh = 0, cached = 0, cachedSavedChars = 0;
  const archives = [];
  /* v1.89.0 缓存：opts 变化（minChars/maxLineChars/maxRatio/entityGuard）不复用旧结果；cacheMax 有界。 */
  const cache = opts.cache && typeof opts.cache.get === "function" && typeof opts.cache.set === "function" ? opts.cache : null;
  const cacheMax = Math.max(100, Math.trunc(Number(opts.cacheMax) || 2000));
  const sig = [minChars, opts.maxLineChars ?? "", opts.maxRatio ?? "", opts.entityGuard !== false ? 1 : 0].join("|");
  const one = (text) => {
    if (typeof text !== "string" || text.includes(TS_MARK)) return null;
    const key = sig + "|" + text.length + "|" + fnv1a32(text);
    if (cache) {
      const hit = cache.get(key);
      /* 缓存命中：消息仍被改写（返回压缩文本），但省量已记过账 —— 不重复计 savedChars/savedTokens/archives。 */
      if (hit) { changed += 1; cached += 1; cachedSavedChars += Math.max(0, text.length - hit.length); return hit; }
    }
    const r = compressToolOutput(text, callOpts);
    if (!r.ok) return null;
    changed += 1; fresh += 1; savedChars += r.savedChars; savedTokens += r.savedTokens;
    archives.push({ original: text, text: r.text });
    if (cache) {
      /* v1.90.0：达上限淘汰最旧的一半（Map 插入序），不再 clear() 全清 —— 一次清空会让下一轮全量重算（~3s 抖动）。 */
      if (cache.size >= cacheMax) {
        let n = Math.ceil(cacheMax / 2);
        for (const k of cache.keys()) { cache.delete(k); n -= 1; if (n <= 0) break; }
      }
      cache.set(key, r.text);
    }
    return r.text;
  };
  const out = list.map((m) => {
    if (!m || m.role !== "tool") return m;
    if (typeof m.content === "string") {
      const next = one(m.content);
      return next === null ? m : Object.assign({}, m, { content: next });
    }
    if (Array.isArray(m.content)) {
      let touched = false;
      const blocks = m.content.map((b) => {
        if (!b || b.type !== "text" || typeof b.text !== "string") return b;
        const next = one(b.text);
        if (next === null) return b;
        touched = true;
        return Object.assign({}, b, { text: next });
      });
      return touched ? Object.assign({}, m, { content: blocks }) : m;
    }
    return m;
  });
    /* v1.96.0：老 tool 消息的二级深压（opt-in，deepDepth>0）。
   * 只对「最后 deepDepth 条消息之前」的 tool 消息、文本 ≥400 字符且未带 DEEP_MARK 的：
   * 保留头 160 字符 + 尾 120 字符，中间折叠；原文进 archives（fold-archive 可回读）。
   * 幂等：深压后的文本含 DEEP_MARK，再跑直接跳过。 */
  const deepDepth = Math.max(0, Math.min(list.length, Math.trunc(Number(opts.deepDepth) || 0)));
  if (deepDepth > 0 && out.length > deepDepth) {
    const deepLimit = out.length - deepDepth;
    for (let i = 0; i < deepLimit; i += 1) {
      const m = out[i];
      if (!m || m.role !== "tool" || typeof m.content !== "string") continue;
      const txt = m.content;
      if (txt.length < 400 || txt.includes(DEEP_MARK)) continue;
      const head = txt.slice(0, 160);
      const tail = txt.slice(-120);
      const reduced = DEEP_MARK + " 原文 " + txt.length + " 字符（只留头尾；原文可按 archiveId 回读）]\n" + head + "\n…（省略 " + Math.max(0, txt.length - head.length - tail.length) + " 字符）…\n" + tail;
      if (reduced.length >= txt.length - 40) continue;
      const dSaved = txt.length - reduced.length;
      out[i] = Object.assign({}, m, { content: reduced });
      changed += 1;
      fresh += 1;
      savedChars += dSaved;
      savedTokens += Math.max(0, Math.round(dSaved / 3));
      archives.push({ original: txt, text: reduced });
    }
  }
    /* v1.97.0：system 里的「过期 instructions」只保留最新一条。
   * DSH 会把 tools:sdk / MCP 的新 instructions 整份作为 system 消息追加（一份 15 万字符），
   * 旧的被明确声明为「replaces / no longer apply」却还占着每轮请求。
   * 判定：文本含 "The following replaces the earlier instructions from " 或 "The earlier instructions supplied by MCP server ... no longer apply."；
   * 只保留 messages 中最后一条匹配的，更早的替换为一行标记（原文进 archives，可回读）；标记带 TS_MARK 幂等。 */
  const STALE_RE = /The following replaces the earlier instructions from |The earlier instructions supplied by MCP server [^\n]*no longer apply\./;
  const sysText = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b && b.type === "text" && typeof b.text === "string" ? b.text : "")).join("\n") : "";
  let staleCount = 0, staleChars = 0;
  const staleIdx = [];
  for (let i = 0; i < out.length; i += 1) {
    const m = out[i];
    if (!m || m.role !== "system") continue;
    const t = sysText(m.content);
    if (STALE_RE.test(t)) staleIdx.push(i);
  }
  if (staleIdx.length > 1) {
    const keep = staleIdx[staleIdx.length - 1];
    for (const i of staleIdx) {
      if (i === keep) continue;
      const m = out[i];
      const txt = sysText(m.content);
      if (txt.includes(TS_MARK)) continue;
      const marker = TS_MARK + " 过期 instructions] 已被后续 system 消息替换（原 " + txt.length + " 字符；原文可回读）";
      const dSaved = txt.length - marker.length;
      if (dSaved <= 0) continue;
      out[i] = Object.assign({}, m, { content: shapeContent(m.content, marker) });
      changed += 1;
      fresh += 1;
      savedChars += dSaved;
      savedTokens += Math.max(0, Math.round(dSaved / 3));
      staleCount += 1;
      staleChars += dSaved;
      archives.push({ original: txt, text: marker });
    }
  }
    /* v1.99.0：`## Writing code for run_code` 文档块（≈16 万字符）每条 system 消息都附一份 —— 只留最新一份。
   * 实机 session 分析：system/message 200 条里 18/18 条「You are an AI agent…」都带该块（hasRunCode=1），
   * 57 条「replaces earlier instructions」里 40 条带 —— 同一份 163,505 字符文档被多条 system 消息复制。
   * 保留 messages 中最后一条含该块的 system 的该块，其它 system 截到块头 + 标记；原文进 archives，幂等。 */
  const RC_HEAD = "## Writing code for run_code";
  const rcHits = [];
  for (let i = 0; i < out.length; i += 1) {
    const m = out[i];
    if (!m || m.role !== "system") continue;
    const t = sysText(m.content);
    const pos = t.indexOf(RC_HEAD);
    if (pos >= 0) rcHits.push({ i, pos });
  }
  if (rcHits.length > 1) {
    const keep = rcHits[rcHits.length - 1].i;
    for (const h of rcHits) {
      if (h.i === keep) continue;
      const m = out[h.i];
      const t = sysText(m.content);
      if (t.includes("[[NXTS 重复块")) continue;
      const head = t.slice(0, h.pos).trimEnd();
      const blockLen = t.length - h.pos;
      if (blockLen < 1000) continue;
      const marker = TS_MARK + " 重复块] 与 system 消息 #" + keep + " 的 run_code 文档相同（" + blockLen + " 字符已省略）";
      const reduced = (head ? head + "\n" : "") + marker;
      const dSaved = t.length - reduced.length;
      if (dSaved <= 0) continue;
      out[h.i] = Object.assign({}, m, { content: shapeContent(m.content, reduced) });
      changed += 1;
      fresh += 1;
      savedChars += dSaved;
      savedTokens += Math.max(0, Math.round(dSaved / 3));
      archives.push({ original: t, text: reduced });
    }
  }
  /* v1.128.0：system 跨消息重复大块去重（≥200 字符，按空行分段；除最后一份外替换为标记）。
   * 实机：rc 去重后仍有 Windows-MCP 说明块（267 + 845 字符）在两条 system 中重复（共 1,112 字符）。 */
  {
    const blkCount = new Map();
    for (let i = 0; i < out.length; i += 1) {
      const m = out[i];
      if (!m || m.role !== "system") continue;
      const t = sysText(m.content);
      for (const b of t.split(/\n{2,}/)) {
        const k = b.trim();
        if (k.length < 200 || k.includes(TS_MARK)) continue;
        blkCount.set(k, (blkCount.get(k) || 0) + 1);
      }
    }
    for (const [k, cnt] of blkCount) {
      if (cnt < 2) continue;
      const hits = [];
      for (let i = 0; i < out.length; i += 1) {
        const m = out[i];
        if (!m || m.role !== "system") continue;
        if (sysText(m.content).includes(k)) hits.push(i);
      }
      if (hits.length < 2) continue;
      const keep = hits[hits.length - 1];
      for (const i of hits) {
        if (i === keep) continue;
        const m = out[i];
        const t = sysText(m.content);
        const marker = TS_MARK + " 重复块] 与 system 消息 #" + keep + " 相同（" + k.length + " 字符已省略）";
        const reduced = t.split(k).join(marker);
        if (reduced === t) continue;
        const dSaved = t.length - reduced.length;
        if (dSaved <= 0) continue;
        out[i] = Object.assign({}, m, { content: shapeContent(m.content, reduced) });
        changed += 1; fresh += 1; savedChars += dSaved; savedTokens += Math.max(0, Math.round(dSaved / 3));
        archives.push({ original: t, text: reduced });
      }
    }
  }

  /* v1.91.0：给报告看的分布信息 —— 本次 messages 内容总字符 + 最大的 5 条 tool 消息（压缩前/后字符 + 首行线索）。 */
  const textLen = (c) => typeof c === "string" ? c.length : Array.isArray(c) ? c.reduce((s, b) => s + (b && b.type === "text" && typeof b.text === "string" ? b.text.length : 0), 0) : 0;
  const headOf = (c) => {
    const s = typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b && b.type === "text" && typeof b.text === "string" ? b.text : "")).join("\n") : "";
    return String(s).split("\n")[0].slice(0, 60);
  };
  let totalChars = 0;
  /* v1.93.0：按角色的字符构成（system/user/assistant/tool/other）—— 回答「72 万字符的大头在哪」。 */
  const roleChars = { system: 0, user: 0, assistant: 0, tool: 0, other: 0 };
  for (const m of list) {
    if (!m || typeof m !== "object") continue;
    const n = textLen(m.content);
    totalChars += n;
    const role = m.role === "system" || m.role === "user" || m.role === "assistant" || m.role === "tool" ? m.role : "other";
    roleChars[role] += n;
  }
  /* v1.110.0：user 消息里跨消息重复的整行模板（goal 包装 / 记忆块 / 阶段树）只保留最后一份。
   * 只处理 trim 后 ≥20 字符、且不含 TS_MARK 的行（短于 marker 的行因 dSaved<=0 自动跳过）；出现在 ≥2 条 user 消息时，非最后出现的位置改为一行标记。
   * 原文进 archives；再跑幂等（标记行被排除统计）。 */
  const DUP_MIN = 20;
  const dupCount = new Map();
  const dupLast = new Map();
  for (let i = 0; i < out.length; i += 1) {
    const m = out[i];
    if (!m || m.role !== "user") continue;
    const t = sysText(m.content);
    for (const ln of t.split("\n")) {
      const k = ln.trim();
      if (k.length < DUP_MIN || k.includes(TS_MARK)) continue;
      dupCount.set(k, (dupCount.get(k) || 0) + 1);
      if (!dupLast.has(k) || i > dupLast.get(k)) dupLast.set(k, i);
    }
  }
  const dupSet = new Set();
  for (const [k, c] of dupCount) if (c >= 2) dupSet.add(k);
  if (dupSet.size) {
    for (let i = 0; i < out.length; i += 1) {
      const m = out[i];
      if (!m || m.role !== "user") continue;
      const t = sysText(m.content);
      let hit = false;
      const nl = t.split("\n").map((ln) => {
        const k = ln.trim();
        if (k.length < DUP_MIN || k.includes(TS_MARK) || !dupSet.has(k) || dupLast.get(k) === i) return ln;
        hit = true;
        return TS_MARK + " 重复行] 与后文相同（原 " + k.length + " 字符；已省略）";
      });
      if (!hit) continue;
      const nt = nl.join("\n");
      const nc = shapeContent(m.content, nt);
      const dSaved = textLen(m.content) - textLen(nc);
      if (dSaved <= 0) continue;
      out[i] = Object.assign({}, m, { content: nc });
      changed += 1;
      fresh += 1;
      savedChars += dSaved;
      savedTokens += Math.max(0, Math.round(dSaved / 3));
      archives.push({ original: t, text: nt });
    }
  }
    /* v1.102.0：压缩后角色构成（对 out 再算一遍）—— 面板/报告能直接看到「483k → 剩多少」。 */
  const afterRoleChars = { system: 0, user: 0, assistant: 0, tool: 0, other: 0 };
  for (const m of out) {
    if (!m || typeof m !== "object") continue;
    const n = textLen(m.content);
    const role = m.role === "system" || m.role === "user" || m.role === "assistant" || m.role === "tool" ? m.role : "other";
    afterRoleChars[role] += n;
  }
    /* v1.95.0：top 覆盖所有角色（不再只看 tool）并带 role 字段；<200 字符的小消息不占位。 */
  const top = list.map((m, i) => ({ m, i })).filter((x) => x.m && typeof x.m === "object" && textLen(x.m.content) >= 200)
    .map((x) => ({ role: typeof x.m.role === "string" ? x.m.role : "?", before: textLen(x.m.content), after: textLen(out[x.i] && out[x.i].content), head: headOf(x.m.content) }))
    .sort((a, b) => b.before - a.before).slice(0, 5);
  return { messages: out, changed, savedChars, savedTokens, fresh, cached, cachedSavedChars, archives, totalChars, top, roleChars, afterRoleChars, staleCount, staleChars };
}

export function readFoldArchive(dataDir, archiveId, opts = {}) {
  const id = String(archiveId ?? "").trim();
  if (!id) return { ok: false, archiveId: id, error: "archiveId 为空" };
  const file = path.join(dataDir, "events.jsonl");
  const { rows } = readJsonl(file, { maxLines: Math.max(0, Number(opts.maxLines) || 0) });
  let hit = null;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const r = rows[i];
    if (r && r.kind === ARCHIVE_KIND && String(r.archiveId ?? "") === id) { hit = r; break; }
  }
  if (!hit) return { ok: false, archiveId: id, error: "events.jsonl 里没有这个 archiveId（可能已被轮转，或 id 拼错）" };
  return { ok: true, archiveId: id, text: String(hit.text ?? ""), chars: Number(hit.chars) || String(hit.text ?? "").length, at: hit.at || null, sessionId: hit.sessionId || null };
}

/* ---------- 失败循环检测（TokenEconomizer 第三机制，先只读不改注入） ---------- */

/**
 * 失败循环监视器（2026-12-18，v1.77.0）。
 *
 * 依据 work/token-saver-research-papers.md 与 TokenEconomizer（arXiv:2610.22732）：
 * 编码 agent 的成本大头之一是「同一工具同入参反复调用 / 连续失败还继续重试」——
 * 论文三种干预里最安全的一种是「检测到无产出失败循环时介入」。
 *
 * 本版只**观测 + 记证据**，不注入、不改任何请求（先有数字再谈干预）：
 *   · sameCall    —— 同一工具 + 同一入参连续 repeatThreshold 次；
 *   · sameFailure —— 同一工具连续失败 repeatThreshold 次。
 * 两个判据都只在「刚达到阈值」那一刻计一次 loop（=== 而不是 >=），
 * 否则连续 5 次会记 3 次 loop，统计虚高。
 *
 * 纯内存环形缓冲，不落盘、不读配置（调用方决定何时 note、是否写证据链）。
 */
/**
 * TTL / 成本感知（文献 P2，只读建议，不改任何请求）。
 *
 * 官方价格（2026-12-18，归一化基础输入价 = 1）：
 *   Anthropic：写 5min=1.25x / 1h=2x，读=0.1x，默认 TTL 5min；
 *   OpenAI：写 1.25x，读=0.1x，默认 TTL 30min（12h 选项写 2.5x）。
 * 净成本模型（一次缓存周期）：
 *   short = 写_short + 命中率 × 读价；若停顿 > shortTTL 则再付一次写_short（缓存过期重写）；
 *   long  = 写_long  + 命中率 × 读价（1h TTL 覆盖 ≤1h 停顿，不重写）。
 * 推荐：long 净成本 < short 净成本 → "long"，否则 "short"。
 * @returns {object|null} 无 inputTokens 时返回 null（不编造）
 */
export function ttlAdvice(facts = {}) {
  const input = Number(facts.inputTokens) || 0;
  if (!input) return null;
  const provider = String(facts.provider || "anthropic").toLowerCase();
  const isOpenAI = provider === "openai";
  const shortMin = isOpenAI ? 30 : 5;
  const longHours = 1;
  const writeShort = isOpenAI ? 1.25 : 1.25;
  const writeLong = isOpenAI ? 2.5 : 2;
  const readPrice = 0.1;
  const cached = Math.max(0, Math.min(input, Number(facts.cacheReadTokens) || 0));
  const hitRatio = input > 0 ? Math.round((cached / input) * 1000) / 1000 : 0;
  const idleH = Math.max(0, Number(facts.idleHours) || 0);
  const shortExpires = idleH * 60 > shortMin;
  /* 归一化到 input=1：命中部分走读价 0.1x，未命中部分走写价（首次写缓存）；
   * 命中率越高 → 读价占比越高 → 净成本越低（符合直觉）。
   * 停顿 > shortTTL 时短缓存过期，多付一次「未命中部分的写价」。 */
  const readCost = hitRatio * readPrice;
  const missWriteShort = (1 - hitRatio) * writeShort;
  const missWriteLong = (1 - hitRatio) * writeLong;
  const netShort = (missWriteShort + (shortExpires ? missWriteShort : 0) + readCost) * input;
  const netLong = (missWriteLong + readCost) * input;
  const recommend = netLong < netShort ? "long" : "short";
  const reason = recommend === "long"
    ? "停顿 " + Math.round(idleH * 60) + "min > " + shortMin + "min TTL，短缓存过期需重写；1h TTL（写 " + writeLong + "x）净成本更低。"
    : "停顿 " + Math.round(idleH * 60) + "min ≤ " + shortMin + "min TTL，默认 " + shortMin + "min（写 " + writeShort + "x、读 " + readPrice + "x）已够，1h TTL 写 " + writeLong + "x 更贵。";
  return {
    provider, shortTtlMinutes: shortMin, longTtlHours: longHours,
    cacheHitRatio: hitRatio, idleHours: idleH, shortExpires,
    netCost: { short: Math.round(netShort), long: Math.round(netLong) },
    recommend, reason,
    note: "只读建议：本插件不改请求前缀/断点；TTL 由宿主 provider 配置。",
  };
}

/**
 * 缓存友好排序建议（文献 P0，只读；前缀顺序由宿主管，本插件不改请求）。
 * Anthropic tools→system→messages 失效层级；最多 4 个 breakpoint、20-block lookback。
 * OpenAI 前缀完全匹配，改 tools/schema 顺序会让缓存全失效。
 */
export function cacheOrderAdvice() {
  return {
    stableFirst: [
      "tools 定义（顺序与 schema 保持逐字节稳定）",
      "system 规则（长期不变的政策/记忆快照）",
      "稳定历史（已确认不再修改的旧轮次）",
    ],
    dynamicLast: [
      "memory recall（每轮按查询变化的注入块）",
      "本轮新工具输出（最易变，放最后）",
      "时间戳 / 随机 id（会打断前缀匹配）",
    ],
    invalidation: "失效层级 tools → system → messages：任一层变动，该层及其后缓存全失效。",
    breakpoints: "Anthropic 最多 4 个显式 breakpoint（含自动缓存占 1 个）、20-block lookback；断点放静态块尾部。",
    checks: [
      "tools 顺序与 schema 不变（不新增/删除工具时不改定义顺序）",
      "system 文本无每轮变化的时间戳/随机 id",
      "动态 recall / 工具输出放消息尾部，不进稳定前缀",
      "生成式摘要/自动 full compact 不默认开启（会毁前缀缓存）",
    ],
    note: "只读建议：前缀顺序与缓存断点由宿主 provider 配置，本插件不改任何请求。",
  };
}

/**
 * 压缩边界 + 成本诚实建议（2026-11/12 新调研；只读，不改请求、不降智）。
 * 来源经 web_search 摘要核实（原文站点被本地 SSRF 策略拦截，未直读）：
 *  - ai-sdk.dev/docs/ai-sdk-core/compaction：沿 exchange 边界切分，避免切断 tool-call/result 配对。
 *  - adhikasp.id 113 次压缩实测：上下文缩 11x、摘要仅占 0.8% prompt token、无返工。
 *  - arXiv 2609.32961：token 少 1/3 可能慢 20–80%（省 token ≠ 省钱/省时）。
 */
export function compactionAdvice() {
  return {
    exchangeBoundary: {
      rule: "沿 tool-call / tool-result 的 exchange 边界切分，配对两半必须同去同留。",
      why: "直接 messages.slice(-n) 会切在 assistant tool-call 与其 tool-result 之间，留下悬空调用；压缩/折叠时按完整 exchange 为单位取舍。",
      check: "折叠旧轮次后检查：每个保留的 tool-call 都有对应 result；无悬空配对。",
    },
    summaryIdempotence: {
      rule: "重复压缩同一段摘要要幂等，不把旧摘要再叠一层新摘要。",
      why: "多轮自动 compaction 若把上次摘要当普通文本再压，会出现摘要套摘要（信息逐轮衰减）。应识别摘要块并原地替换。",
      check: " compressing 已摘要内容时复用原摘要块，而非在其上追加；TS_MARK 结构性摘要块可被识别。",
    },
    costHonesty: {
      rule: "别把省 token 率当成省钱率/省时率；报告同时给出净成本口径与局限。",
      why: "实测：token 少约 1/3 但端到端慢 20–80%（Terminal-Bench/Qwen；arXiv 2609.32961）；压缩不是越快越省。另 113 次压缩实测缩 11x、摘要仅占 0.8% prompt token，说明适度压缩安全但收益口径要看真实 usage。",
      sources: [
        "https://arxiv.org/html/2609.32961v1（Beyond Token Savings: A Systematic Study of Context Compression in LLM Agents）",
        "https://adhikasp.id/posts/does-context-compaction-hurt-the-agent/（113 次压缩实测）",
        "https://ai-sdk.dev/docs/ai-sdk-core/compaction（exchange 边界切分）",
      ],
    },
    note: "只读建议：压缩策略/请求改写由宿主负责，本插件不改请求、不降智；切分边界建议供折叠流程参考。",
  };
}

export function createLoopWatch({ windowSize = 20, repeatThreshold = 3 } = {}) {
  const win = Math.max(2, Math.min(200, Math.trunc(Number(windowSize) || 20)));
  const thr = Math.max(2, Math.min(20, Math.trunc(Number(repeatThreshold) || 3)));
  const buf = [];
  let loops = 0;
  let lastLoop = null;
  const byKind = { sameCall: 0, sameFailure: 0 };

  /** 记一次工具结果；命中循环判据返回 loop 事件，否则返回 null。 */
  function note({ tool, key, failed, at } = {}) {
    const row = {
      tool: String(tool || ""),
      key: String(key || ""),
      failed: failed === true,
      at: at || null,
    };
    if (!row.tool) return null;
    buf.push(row);
    if (buf.length > win) buf.shift();
    /* 判据 1：同 tool + 同入参连续 N 次（无产出重复调用）。 */
    let sameCall = 0;
    for (let i = buf.length - 1; i >= 0; i -= 1) {
      if (buf[i].tool === row.tool && buf[i].key === row.key) sameCall += 1;
      else break;
    }
    if (sameCall === thr) {
      loops += 1;
      byKind.sameCall += 1;
      lastLoop = { kind: "sameCall", tool: row.tool, key: row.key, count: sameCall, at: row.at };
      return lastLoop;
    }
    /* 判据 2：同 tool 连续失败 N 次。 */
    let sameFail = 0;
    for (let i = buf.length - 1; i >= 0; i -= 1) {
      if (buf[i].tool === row.tool && buf[i].failed) sameFail += 1;
      else break;
    }
    if (sameFail === thr) {
      loops += 1;
      byKind.sameFailure += 1;
      lastLoop = { kind: "sameFailure", tool: row.tool, key: row.key, count: sameFail, at: row.at };
      return lastLoop;
    }
    return null;
  }

  function snapshot() {
    return {
      window: buf.length,
      windowSize: win,
      repeatThreshold: thr,
      loops,
      byKind: { sameCall: byKind.sameCall, sameFailure: byKind.sameFailure },
      lastLoop,
    };
  }

  function reset() { buf.length = 0; }

  return { note, snapshot, reset };
}

/* ---------- 分账 + 建议（只读，不改任何子插件的行为） ---------- */

const OWNER_NAME = { memory: "记忆宫殿", contextObserve: "上下文观测", zh: "中文思考", armor: "破甲", perf: "性能体检", graph: "关系图谱", inject: "上下文注入", core: "工具箱核心", tokenSaver: "省 Token" };

/**
 * 各子插件的「省 token 建议」—— 纯函数，只读配置事实，不改配置、不改行为。
 * 每条建议都给出依据与预估收益；风险标注「低/中」，中风险的建议默认不自动执行。
 */
export function suggestionsFor(owner, facts = {}) {
  const cfg = facts.config || {};
  const out = [];
  const push = (id, title, detail, estSaving, risk) => out.push({ id, owner, title, detail, estSaving, risk: risk || "低" });
  if (owner === "memory") {
    const maxChars = Number(cfg?.inject?.maxChars) || 0;
    if (maxChars > 2400) push("memory.inject-maxChars", "注入字符预算偏大", "inject.maxChars=" + maxChars + "，每轮都进上下文；降到 1200~1800 仍能覆盖 top-k 记忆。", Math.round((maxChars - 1500) / 3), "低");
    if ((Number(cfg?.inject?.maxItems) || 0) > 8) push("memory.inject-maxItems", "注入条数偏多", "inject.maxItems=" + cfg.inject.maxItems + "；超过 8 条时低分条目基本是噪声。", 200, "低");
    if (cfg?.inject?.alwaysProfile === true) push("memory.always-profile", "画像摘要恒注入", "画像摘要每轮都进上下文；不常改画像时可只保留「按需召回」。", 120, "低");
  }
  if (owner === "armor") {
    const level = Number(cfg?.armor?.level) || 0;
    if (level >= 2) push("armor.level", "破甲档位高 → 政策段长", "armor.level=" + level + " 时每轮政策段最长；确认当前任务需要该档位，否则降到 1 可省一段。", 300, "中");
  }
  if (owner === "zh") {
    if (cfg?.zhThinking?.remindEveryTurn === true) push("zh.remind-every-turn", "每轮重复提醒", "zhThinking.remindEveryTurn=true 会每轮追加一条 user 提醒（模型还会复述，双重浪费）。全局规则已覆盖时建议关。", 80, "低");
  }
  if (owner === "contextObserve") {
    const af = cfg?.context?.autoFold;
    if (af && af.enabled !== true) push("context.autofold", "自动折叠未开", "水位到阈值时不会自动折叠旧工具输出；打开后每轮可省数百 token（原文仍写 events.jsonl 可回读）。", 400, "低");
  }
  if (owner === "tokenSaver") {
    if (cfg?.tokenSaver?.enabled !== true) push("tokenSaver.enable", "省 Token 未开", "打开后可对工具输出做确定性压缩并回读原文。", 0, "低");
    /* v1.111.0：enabled=true 但 compressRequest 未开（默认 false）——请求层压缩整条链路都不会跑。 */
    if (cfg?.tokenSaver?.enabled === true && cfg?.tokenSaver?.compressRequest !== true) push("tokenSaver.compress-off", "请求层压缩未开（compressRequest 默认关）", "tokenSaver.compressRequest 默认 false：tool 输出压缩、过期 instructions 去重、run_code 文档块去重、user 重复行去重都不会跑。打开后每次请求前确定性处理（原文可回读、实体保留），实测 savedPct 可达 40~60%。", 0, "低");
    /* v1.94.0：按 roleChars 给大头建议 + 压缩饱和提醒（把「省 token 建议」从开关层提到内容层）。 */
    const rc = facts.requestCompress;
    if (rc && Number(rc.events) > 0) {
      /* v1.104.0：有 afterRoleChars（压缩后构成）时按压缩后算 —— 建议要指向「剩余大头」；没有就沿用压缩前。 */
      const af = rc.afterRoleChars;
      const useAfter = !!(af && typeof af === "object" && ["system", "user", "assistant", "tool", "other"].reduce((a, k) => a + (Number(af[k]) || 0), 0) > 0);
      const ch = useAfter ? af : rc.roleChars;
      if (ch && typeof ch === "object") {
        const ks = ["system", "user", "assistant", "tool", "other"];
        let tot = 0;
        for (const k of ks) tot += Number(ch[k]) || 0;
        if (tot > 0) {
          let topK = ks[0], topP = -1;
          for (const k of ks) { const pc = Math.round((Number(ch[k]) || 0) / tot * 100); if (pc > topP) { topP = pc; topK = k; } }
          if (topP >= 40) push("tokenSaver.role-top", (useAfter ? "压缩后字符构成里 " : "请求字符构成里 ") + topK + " 占 " + topP + "%", "最近 " + rc.events + " 次请求里最大头是 " + topK + "（" + topP + "%）；" + (topK === "tool" ? "tool 压缩已开，剩余收益靠减少大输出 / 自动折叠。" : topK === "system" ? "system 已做两层去重（过期 instructions 只留最新、run_code 文档块跨 system 只留一份）；剩余若仍占大头，多为主 system 提示 + 最新 instructions（必要内容）。" : topK === "user" || topK === "assistant" ? "user/assistant 是对话正文，不做请求层压缩（避免降智）；长会话可考虑新会话 + toolbox_handoff 交接。" : "该角色暂未做请求层压缩，先确认是否值得压（避免降智）。"), 0, "低");
          /* v1.106.0：deepDepth（1.96）没开、但 tool 占比仍大 → 提示开「旧 tool 消息深压」。 */
          if (!Number(cfg?.tokenSaver?.deepDepth)) {
            const toolPc = Math.round((Number(ch.tool) || 0) / tot * 100);
            if (toolPc >= 10) push("tokenSaver.deep-depth", "可开 deepDepth 深压旧 tool 消息", "tool 占" + (useAfter ? "压缩后" : "请求") + "字符 " + toolPc + "%，而 tokenSaver.deepDepth 未开（默认 0）：把「最后 N 条之前」的 tool 消息只留头 160 + 尾 120 字符（≥400 字符才处理、原文进 archives 可回读）。回放实测 68.0%→78.3%（+10.3pp）；80 条真实 tool 扫描：0→27.0%、8→72.9%、12→71.6%、24→67.5%、48→52.8%（保守 24，更省 12）。", Math.round((Number(ch.tool) || 0) * 0.25 / 3), "低");
          }
        }
      }
      if (Number(rc.savedPct) < 2) push("tokenSaver.saturated", "请求层压缩已饱和（savedPct " + (Number(rc.savedPct) || 0) + "%）", "存量已经被压过一轮（tool 深压 / 过期 instructions / 重复 run_code 文档块）；新增收益只来自新出现的 tool 消息；下一步可开 contextObserve 自动折叠或减少大工具输出。", 0, "低");
    }
  }
  return out;
}

/**
 * 省 token 总报告：按子插件分账 + 建议 + 真实 usage（来自会话日志的 usage 记录）。
 * @param {{config: object, auditRows: Array, metricsRows: Array, contextCache: object|null, memoryCount: number, usage?: object|null, loops?: object|null}} d
 */
/**
 * 汇总 token-saver-events.jsonl 里的请求层压缩记录（v1.87.0）。
 * 用途：请求层压缩省了多少要能看见（进报告 totals/分账），不写就成了空转。
 * @param {Array<object>} rows  evidence 行（kind=request-compress）
 * @returns {{events:number, changed:number, savedChars:number, savedTokens:number}}
 */
export function summarizeTokenSaverEvents(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let events = 0, changed = 0, savedChars = 0, savedTokens = 0, totalChars = 0, staleCount = 0, staleChars = 0, prN = 0, prTotal = 0, prAfter = 0;
  /* v1.91.0：top 取最新一条事件（最近一次请求的最大 tool 消息）；savedPct = 省字符 / 本次 messages 内容总字符。 */
  let top = [];
  const roleChars = { system: 0, user: 0, assistant: 0, tool: 0, other: 0 };
  const afterRoleChars = { system: 0, user: 0, assistant: 0, tool: 0, other: 0 };
  for (const r of list) {
    if (!r || r.kind !== "request-compress") continue;
    events += 1;
    changed += Number(r.changed) || 0;
    savedChars += Number(r.savedChars) || 0;
    savedTokens += Number(r.savedTokens) || 0;
    totalChars += Number(r.totalChars) || 0;
    staleCount += Number(r.staleCount) || 0;
    staleChars += Number(r.staleChars) || 0;
if (r.afterRoleChars && typeof r.afterRoleChars === "object") {
  const a = ["system", "user", "assistant", "tool", "other"].reduce((x, k) => x + (Number(r.afterRoleChars[k]) || 0), 0);
  prN += 1; prTotal += Number(r.totalChars) || 0; prAfter += a;
}
    if (Array.isArray(r.top) && r.top.length) top = r.top;
    if (r.roleChars && typeof r.roleChars === "object") { for (const k of ["system", "user", "assistant", "tool", "other"]) roleChars[k] += Number(r.roleChars[k]) || 0; }
    if (r.afterRoleChars && typeof r.afterRoleChars === "object") { for (const k of ["system", "user", "assistant", "tool", "other"]) afterRoleChars[k] += Number(r.afterRoleChars[k]) || 0; }
  }
  const savedPct = totalChars > 0 ? Math.round((savedChars / totalChars) * 1000) / 10 : 0;
const perRequest = { n: prN, total: prTotal, after: prAfter, savedPct: prTotal > 0 ? Math.round((1 - prAfter / prTotal) * 1000) / 10 : 0 };
  return { events, changed, savedChars, savedTokens, totalChars, savedPct, perRequest, top, roleChars, afterRoleChars, staleCount, staleChars };
}

export function buildTokenReport(d = {}) {
  const cfg = d.config || {};
  const audit = Array.isArray(d.auditRows) ? d.auditRows : [];
  const foldRows = audit.filter((r) => r && r.action === "fold");
  const cleanupRows = audit.filter((r) => r && r.action === "cleanup-injections");
  const archiveRows = audit.filter((r) => r && r.action === "archive-turns");
  const sumSaving = (rows) => rows.reduce((s, r) => s + (Number(r?.detail?.saving) || 0), 0);
  /* 请求层压缩（v1.86.0 压缩 + v1.87.0 记账）：来自 token-saver-events.jsonl 的 request-compress 记录。 */
  const requestCompress = d.requestCompress && typeof d.requestCompress === "object"
    ? { events: Number(d.requestCompress.events) || 0, changed: Number(d.requestCompress.changed) || 0,
        savedChars: Number(d.requestCompress.savedChars) || 0, savedTokens: Number(d.requestCompress.savedTokens) || 0,
        totalChars: Number(d.requestCompress.totalChars) || 0, savedPct: Number(d.requestCompress.savedPct) || 0, perRequest: d.requestCompress.perRequest || null,
        staleCount: Number(d.requestCompress.staleCount) || 0,
        staleChars: Number(d.requestCompress.staleChars) || 0,
        roleChars: {
          system: Number(d.requestCompress.roleChars?.system) || 0,
          user: Number(d.requestCompress.roleChars?.user) || 0,
          assistant: Number(d.requestCompress.roleChars?.assistant) || 0,
          tool: Number(d.requestCompress.roleChars?.tool) || 0,
          other: Number(d.requestCompress.roleChars?.other) || 0,
        },
        afterRoleChars: {
          system: Number(d.requestCompress.afterRoleChars?.system) || 0,
          user: Number(d.requestCompress.afterRoleChars?.user) || 0,
          assistant: Number(d.requestCompress.afterRoleChars?.assistant) || 0,
          tool: Number(d.requestCompress.afterRoleChars?.tool) || 0,
          other: Number(d.requestCompress.afterRoleChars?.other) || 0,
        },
        top: Array.isArray(d.requestCompress.top) ? d.requestCompress.top.slice(0, 5) : [] }
    : { events: 0, changed: 0, savedChars: 0, savedTokens: 0, totalChars: 0, savedPct: 0, perRequest: null, staleCount: 0, staleChars: 0, roleChars: { system: 0, user: 0, assistant: 0, tool: 0, other: 0 }, afterRoleChars: { system: 0, user: 0, assistant: 0, tool: 0, other: 0 }, top: [] };
  const requestSaving = requestCompress.savedTokens;
  const foldSaving = sumSaving(foldRows);
  const cleanupSaving = sumSaving(cleanupRows);
  const archiveSaving = sumSaving(archiveRows);
  const budget = (d.contextCache && d.contextCache.budget) || null;
  const byOwner = [
    { owner: "contextObserve", name: OWNER_NAME.contextObserve, rows: foldRows.length + archiveRows.length, saving: foldSaving + archiveSaving, note: "折叠 / 归档旧工具输出" },
    { owner: "memory", name: OWNER_NAME.memory, rows: cleanupRows.length, saving: cleanupSaving, note: "清理旧注入块" },
    { owner: "tokenSaver", name: OWNER_NAME.tokenSaver, rows: requestCompress.events, saving: requestSaving, note: "请求层工具输出确定性压缩" },
  ];
  /* 真实 usage（来自会话日志，不是估算）：总 token / 输入 / 输出 / 缓存命中。null = 未观测到。 */
  const rawUsage = d.usage && typeof d.usage === "object" ? d.usage : null;
  const inputTokens = rawUsage ? Number(rawUsage.inputTokens) || 0 : 0;
  const cacheReadTokens = rawUsage ? Number(rawUsage.cacheReadTokens) || 0 : 0;
  const usage = rawUsage ? {
    at: rawUsage.time || null,
    totalTokens: Number(rawUsage.totalTokens) || 0,
    inputTokens,
    outputTokens: Number(rawUsage.outputTokens) || 0,
    cacheReadTokens,
    /* 命中率 = 缓存读取 / 输入。分母 0 或字段缺失 → null（不编造）。 */
    cacheHitRatio: inputTokens > 0 ? Math.round((cacheReadTokens / inputTokens) * 1000) / 1000 : null,
  } : null;
  /* TTL/成本感知（只读建议）：用真实 usage + 距上次 usage 的空闲时间推；无 usage 时 null。 */
  const ttl = rawUsage ? ttlAdvice({
    inputTokens: rawUsage.inputTokens, cacheReadTokens: rawUsage.cacheReadTokens,
    idleHours: d.idleHours, provider: cfg?.tokenSaver?.provider || "anthropic",
  }) : null;
  const cacheOrder = cacheOrderAdvice();
  const compaction = compactionAdvice();
  const facts = { config: cfg, budget, memoryCount: Number(d.memoryCount) || 0, requestCompress };
  const suggestions = ["memory", "armor", "zh", "contextObserve", "tokenSaver"]
    .reduce((acc, owner) => acc.concat(suggestionsFor(owner, facts)), [])
    /* v1.107.0：按预估收益降序（estSaving 大的建议排前面）。 */
    .sort((a, b) => (Number(b.estSaving) || 0) - (Number(a.estSaving) || 0));
  /* P2 分账告警：按审计 by 归 owner，累计 saving 排序出 top-3（对标 Claude Code /usage Share 行）。 */
  const ownerSaving = {};
  for (const row of audit) {
    /* 归 owner：优先用 detail.by；cleanup-injections 归 memory，其余无 by 的 fold 归 auto。 */
    const by = String(row?.detail?.by || (row?.action === "cleanup-injections" ? "memory" : "auto"));
    const amt = Number(row?.detail?.saving) || 0;
    ownerSaving[by] = (ownerSaving[by] || 0) + amt;
  }
  const ADVICE = {
    tokenSaver: "工具输出已做确定性压缩；可在设置页调低 maxRatio / minChars 再省。",
    auto: "自动折叠在工作；可开启 tokenSaver 做类型感知压缩（保留错误/堆栈）。",
    manual: "手动折叠频繁；建议改用 context.autoFold 自动处理。",
    hard: "硬阈值折叠触发（逼近窗口）；建议排查大块工具输出来源。",
    single: "单条巨型工具输出被折；建议拆小命令输出或用 tokenSaver 压缩。",
  };
  const topConsumers = Object.keys(ownerSaving)
    .map((owner) => ({ owner, name: OWNER_NAME[owner] || owner, saving: ownerSaving[owner], advice: ADVICE[owner] || "可开启对应省 token 机制。" }))
    .sort((a, b) => b.saving - a.saving).slice(0, 3);
  const threshold = Number(cfg?.tokenSaver?.alertThreshold);
  const alertThreshold = Number.isFinite(threshold) ? threshold : 1000;
  /* 模块开关通过只读布尔传入（core 文件不直接读 modules 子树；命名空间门禁要求登记）。 */
  const isDisabled = cfg?.tokenSaver?.enabled === false || d.tokenSaverModuleOn === false;
  const alerts = topConsumers
    .filter((r) => (alertThreshold > 0 && r.saving > alertThreshold) || (isDisabled && r.owner === "tokenSaver"))
    .map((r) => Object.assign({}, r, {
      kind: isDisabled && r.owner === "tokenSaver" ? "disabled" : "token-hog",
      advice: isDisabled && r.owner === "tokenSaver"
        ? "省 Token 子插件未启用（模块或 enabled=false）；打开后即可压缩这类输出。"
        : r.advice,
      threshold: alertThreshold,
    }));
  return {
    ok: true,
    at: d.at || null,
    enabled: cfg?.tokenSaver?.enabled === true,
    totals: {
      folds: foldRows.length, foldSaving, cleanups: cleanupRows.length, cleanupSaving,
      archives: archiveRows.length, archiveSaving,
      requestSaving,
      saving: foldSaving + cleanupSaving + archiveSaving + requestSaving,
      contextTokens: budget ? Number(budget.used) || 0 : 0,
      windowTokens: budget ? Number(budget.windowTokens) || 0 : 0,
      level: budget ? budget.level || null : null,
    },
    byOwner,
    requestCompress,
    topConsumers,
    alerts,
    alertThreshold,
    suggestions,
    usage,
    ttl,
    cacheOrder,
    compaction,
    /* 失败循环检测快照（loopWatch.snapshot()；没有就 null）。 */
    loops: d.loops && typeof d.loops === "object" ? d.loops : null,
    policy: { json: "不动", test: "保留失败用例+堆栈+头尾", diff: "保留 hunk+变更行", log: "保留 ERROR/WARN/堆栈+头尾", file: "保留头尾", text: "保留头尾" },
  };
}
