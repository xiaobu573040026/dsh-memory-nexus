#!/usr/bin/env node
/**
 * DSH 插件工具箱 MCP server —— 把同一个记忆库暴露给任何 MCP 客户端。
 *
 * 为什么要有这个文件：
 *   dsh-toolbox 之前只有两种入口 —— 宿主内 HTTP（/dsh-toolbox/api/*）
 *   和本地 CLI（bin/toolbox.mjs）。两者都只对 DSH 自己有效。用户在 Cursor、
 *   Claude Code、Codex、任何别的 agent 里工作时，那份记忆完全用不上。
 *   「跨平台记忆」在缺 MCP 出口时是做不到的：MCP 是 2024 年后 agent 工具互通的
 *   事实标准，不提供它，就等于把记忆锁死在一个宿主里。
 *
 * 传输：stdio + 行分隔 JSON-RPC 2.0（MCP 规范）。
 *   stdout 只允许出现协议消息；所有诊断走 stderr —— 混一行日志就会让客户端
 *   解析失败，表现为「连上了但一个工具都没有」。
 *
 * 与宿主的关系：同一个 dataDir（默认 ~/.dsh/omnimem/toolbox）。
 *   在 Cursor 里记住的事，回到 DSH 立刻能召回；反过来也一样。
 *   文件锁与追加式写入由 MemoryStore 保证，多进程同时写不会写坏库。
 *
 * 用法：
 *   node bin/mcp-server.mjs                 # 用默认数据目录
 *   node bin/mcp-server.mjs --dir D:/x/toolbox
 *
 * MCP 客户端配置（例如 Cursor 的 mcp.json）：
 *   { "mcpServers": { "toolbox": {
 *       "command": "node",
 *       "args": ["C:/Users/SGY666/Desktop/Note11Tpro/work/dsh-toolbox/bin/mcp-server.mjs"]
 *   } } }
 */

import process from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MemoryStore, scopeLabel } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { buildVectorScores } from "../lib/core/embed.js";
import { DEFAULT_CONFIG, normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { recordAudit } from "../lib/core/audit.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);

const argv = process.argv.slice(2);
function flag(name) {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] && !String(argv[i + 1]).startsWith("--") ? argv[i + 1] : undefined;
}

const config = normalizeConfig({ ...DEFAULT_CONFIG, dataDir: flag("dir") || "" });
const dataDir = resolveDataDir(config, PKG_ROOT);
const store = new MemoryStore(dataDir);

const SERVER = { name: "dsh-toolbox", version: "1.9.0" };
const PROTOCOL_VERSION = "2024-11-05";

/** 所有诊断都走 stderr：stdout 是协议通道，混一行日志客户端就解析失败。 */
function log(...args) {
  try { process.stderr.write("[toolbox-mcp] " + args.join(" ") + "\n"); } catch { /* 忽略 */ }
}

function oneLine(s, n) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

const TRUST_MARK = { verified: "[v]", stated: "[o]", inferred: "[~]", stale: "[!]" };

function renderMem(m) {
  const mark = TRUST_MARK[m.trust] ?? "[?]";
  return mark + " " + m.id + " · " + m.kind + " · " + scopeLabel(m.scope) + "\n  " + oneLine(m.text, 400);
}

/* ─────────────────────────────── 工具表 ─────────────────────────────── */

const TOOLS = [
  {
    name: "memory_remember",
    description:
      "写入一条长期记忆。用于用户明确说过的事实、偏好、规则、决策、实体。不要用它记录你自己推断出来的结论 —— 推断请用 trust=inferred。同样的内容重复写入会被合并（tags 相加、计数 +1），不会产生两条。",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "记忆正文，用完整陈述句。不要写「探索过 X」这种没有信息量的话。" },
        kind: {
          type: "string",
          enum: ["fact", "preference", "rule", "procedure", "decision", "entity", "note"],
          description: "类型。默认 fact。",
        },
        trust: {
          type: "string",
          enum: ["verified", "stated", "inferred"],
          description: "信任级别。verified 必须给 evidence；用户明说但未验证用 stated；你自己推断用 inferred。默认 stated。",
        },
        tags: { type: "array", items: { type: "string" }, description: "标签，用于场景合并与检索加权，建议 1~4 个。" },
        scope: {
          type: "string",
          description: "作用域：global（默认，所有项目可见）/ project:<名> / session:<id> / custom:<名>。",
        },
        evidence: { type: "array", items: { type: "string" }, description: "证据：用户原话、文件:行号、可复现命令。trust=verified 时必填。" },
        pinned: { type: "boolean", description: "置顶：每回合都注入，只用于绝对不许忘的硬约束。" },
        title: { type: "string", description: "短标题，留空自动取正文首句。" },
      },
      required: ["text"],
    },
  },
  {
    name: "memory_recall",
    description:
      "从记忆库检索与当前问题相关的记忆（BM25 词面 + 可信度加成 + 时间衰减 + 图扩散，不是关键词等于匹配）。回答依赖「用户以前说过什么」时先调它，不要凭印象编造。返回每条记忆的 id / 信任标记 / 命中理由。",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "检索问题或关键词。" },
        limit: { type: "number", description: "返回条数，默认 6，最大 20。" },
        scope: { type: "string", description: "限定作用域（可选）。不给则 global + 当前 project 一起看。" },
        asOf: { type: "string", description: "时间点快照（ISO 时间）。给了就按那一刻的库状态检索，用来回答「当时这个决定是什么」。" },
      },
      required: ["query"],
    },
  },
  {
    name: "memory_search",
    description:
      "按条件盘点记忆（不做相关性检索）。适合「我到底记了些什么」「这个项目有哪些规则」这类问题。可按 kind / scope / 标签过滤。",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", description: "按类型过滤，如 rule。" },
        scope: { type: "string", description: "按作用域过滤，如 project:Note11Tpro。" },
        tag: { type: "string", description: "按标签过滤（单个）。" },
        limit: { type: "number", description: "返回条数，默认 20，最大 100。" },
      },
    },
  },
  {
    name: "memory_forget",
    description:
      "删除一条记忆。默认软删（留 tombstone，审计可追溯）；hard=true 会同时清掉关系边。删之前先想：这条是真错，还是只是暂时不相关？暂时不相关请改 trust 或降 salience。",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "记忆 id，形如 m-1a2b3c4d5e。" },
        reason: { type: "string", description: "为什么删。写清楚，会进审计 —— 三个星期后你会想知道当时怎么想的。" },
        hard: { type: "boolean", description: "硬删，默认 false。" },
      },
      required: ["id", "reason"],
    },
  },
  {
    name: "create_relations",
    description:
      "给两条记忆建关系。这是跨平台复用图能力的入口 —— 官方 memory server 的 create_relations 是同一个语义。" +
      "rel=supersedes 时会同时把 to 标记为被取代（写 supersededBy + expiresAt），与宿主内 toolbox_link 行为一致。",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "起点记忆 id。" },
        to: { type: "string", description: "终点记忆 id。" },
        relation: {
          type: "string",
          enum: ["related", "supersedes", "depends", "part-of", "contradicts"],
          description: "关系类型，默认 related。supersedes = 新的推翻旧的；contradicts = 标出矛盾但不判定谁对。",
        },
        weight: { type: "number", description: "关系强度 0~1，默认 0.6。扩散检索按它加权。" },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "read_graph",
    description:
      "读出整张记忆图（节点 + 边 + 计数）。用来一眼看清「这些记忆之间是什么关系」，" +
      "比逐条 memory_recall 更能看出结构。默认返回最多 60 个节点与 120 条边。",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "节点数上限，默认 60，最大 200。" },
        format: { type: "string", enum: ["json", "text"], description: "json=机器可读（默认）；text=一行一条便于阅读。" },
      },
    },
  },
  {
    name: "open_nodes",
    description:
      "按 id 或标题精确取若干条记忆的全文（官方 memory server 的 open_nodes 同语义）。" +
      "与 memory_recall 的区别：recall 是「按相关性找」，open_nodes 是「按名字取」——" +
      "已经知道是哪几条时用它，省掉一次检索。",
    inputSchema: {
      type: "object",
      properties: {
        names: { type: "array", items: { type: "string" }, description: "记忆 id 或标题列表。" },
      },
      required: ["names"],
    },
  },
  {
    name: "memory_stats",
    description: "记忆库体检：条数、按类型分布、按作用域分布、磁盘位置。回答「记忆系统到底有没有在工作」时用它。",
    inputSchema: { type: "object", properties: {} },
  },
];

/* ─────────────────────────────── 工具实现 ─────────────────────────────── */

function toolRemember(a) {
  const text = String(a?.text ?? "").trim();
  if (!text) return { isError: true, text: "text 不能为空。" };
  const scopeRaw = String(a?.scope ?? "").trim();
  if (scopeRaw && !/^(global|project|session|custom)(:\s*.+|\s*$)/i.test(scopeRaw)) {
    return {
      isError: true,
      text: "scope 格式不对：" + scopeRaw + "。要用 global / project:<名> / session:<id> / custom:<名> 之一。",
    };
  }
  const trust = String(a?.trust ?? "stated").toLowerCase();
  const evidence = Array.isArray(a?.evidence) ? a.evidence.map(String).filter(Boolean) : [];
  if (trust === "verified" && evidence.length === 0) {
    return { isError: true, text: "trust=verified 必须给 evidence（用户原话 / 文件:行号 / 可复现命令）。没有证据就写 stated 或 inferred —— 降级不丢人，冒充才丢人。" };
  }
  const { memory, created } = store.save({
    text,
    title: a?.title,
    kind: a?.kind,
    trust,
    tags: Array.isArray(a?.tags) ? a.tags.map(String) : [],
    scope: typeof a?.scope === "string" && a.scope.trim() ? a.scope.trim() : "global",
    evidence,
    pinned: Boolean(a?.pinned),
    source: { kind: "mcp", client: "mcp-server" },
  });
  try {
    recordAudit(dataDir, { action: created ? "save" : "update", actor: "mcp", target: memory.id, detail: { kind: memory.kind, trust: memory.trust } });
  } catch { /* 审计失败不影响写入 */ }
  return { text: (created ? "✓ 已记住 " : "✓ 已合并到 ") + memory.id + "\n" + renderMem(memory) };
}

async function toolRecall(a) {
  const query = String(a?.query ?? "").trim();
  if (!query) return { isError: true, text: "query 不能为空。" };
  const limit = Math.max(1, Math.min(20, Math.trunc(Number(a?.limit) || 6)));
  const asOf = String(a?.asOf ?? "").trim();
  let target = store;
  if (asOf) {
    const snap = store.atTime(asOf);
    if (!snap) return { isError: true, text: "asOf 不是合法时间：" + asOf };
    target = snap;
  }
  // 语义检索：与宿主内 toolbox_recall 走同一条路径，保证两边召回一致。
  // 失败降级为纯词面，不阻断调用 —— embedding 是增强项。
  let vectorScores = null;
  let vectorNote = null;
  if (config?.recall?.vectorEnabled !== false) {
    try {
      const vr = await buildVectorScores(dataDir, query, target.live(), {});
      if (vr.scores) vectorScores = vr.scores;
      else vectorNote = vr.error;
    } catch (e) {
      vectorNote = String(e?.message ?? e).slice(0, 120);
    }
  }
  const r = recall(target, query, {
    limit,
    config,
    vectorScores,
    vectorWeight: config?.recall?.vectorWeight ?? 0.45,
  });
  // recall() 的返回结构是 { query, hits, outside, candidates, tokens, took }。
  // 之前这里写的是 r.items —— 字段名猜错的表现是「扫到候选 N 条、命中 0 条」，
  // 看起来像检索算法坏了，其实是取错了键。命中项的字段同样是扁平的
  // （id/text/kind/scope/trust/score/why），不是包在 memory 里的。
  const rows = Array.isArray(r?.hits) ? r.hits : [];
  if (!rows.length) {
    return { text: "没有匹配的记忆（扫描候选 " + (r?.candidates ?? 0) + " 条）。如果这条信息本应被记住，用 memory_remember 写入；不要凭印象编造。" };
  }
  const lines = rows.map((hit) => {
    const why = hit?.why && typeof hit.why === "object" ? hit.why : {};
    const bits = [];
    if (Array.isArray(why.terms) && why.terms.length) bits.push("命中词 " + why.terms.join("/"));
    if (Number.isFinite(why.fresh)) bits.push("时效 " + why.fresh);
    if (Array.isArray(why.via) && why.via.length) bits.push("图扩散 " + why.via.map((v) => v.rel + "←" + v.from).join(","));
    if (Number.isFinite(hit.score)) bits.push("分 " + hit.score);
    return renderMem(hit) + (bits.length ? "\n  " + bits.join(" · ") : "");
  });
  const degrade = vectorNote ? "\n（语义检索不可用，已降级为词面检索：" + vectorNote + "）" : "";
  return { text: "命中 " + rows.length + " 条（候选 " + (r?.candidates ?? "?") + "）：\n\n" + lines.join("\n\n") + degrade };
}

function toolSearch(a) {
  const limit = Math.max(1, Math.min(100, Math.trunc(Number(a?.limit) || 20)));
  const kind = a?.kind ? String(a.kind).toLowerCase() : null;
  const scope = a?.scope ? String(a.scope) : null;
  const tag = a?.tag ? String(a.tag).toLowerCase() : null;
  let rows = store.live();
  if (kind) rows = rows.filter((m) => String(m.kind).toLowerCase() === kind);
  if (scope) rows = rows.filter((m) => String(m.scope) === scope);
  if (tag) rows = rows.filter((m) => (m.tags ?? []).map((t) => String(t).toLowerCase()).includes(tag));
  const total = rows.length;
  if (!total) return { text: "没有符合条件的记忆（总数 0）。" };
  rows = rows.slice(0, limit);
  return { text: "共 " + total + " 条，显示 " + rows.length + "：\n\n" + rows.map(renderMem).join("\n\n") };
}

function toolForget(a) {
  const id = String(a?.id ?? "").trim();
  const reason = String(a?.reason ?? "").trim();
  if (!id) return { isError: true, text: "要给 id。" };
  if (!reason) return { isError: true, text: "要给 reason —— 删记忆必须有理由，它会进审计。" };
  const row = store.forget(id, { hard: Boolean(a?.hard) });
  if (!row) return { isError: true, text: "没有这条记忆：" + id };
  try {
    recordAudit(dataDir, { action: "forget", actor: "mcp", target: id, detail: { reason, hard: Boolean(a?.hard) } });
  } catch { /* 忽略 */ }
  return { text: "✓ 已" + (a?.hard ? "硬删" : "软删") + " " + id };
}

function toolCreateRelations(a) {
  const from = String(a?.from ?? "").trim();
  const to = String(a?.to ?? "").trim();
  if (!from || !to) return { isError: true, text: "from 和 to 都要给。" };
  if (!store.get(from)) return { isError: true, text: "找不到起点记忆 " + from };
  if (!store.get(to)) return { isError: true, text: "找不到终点记忆 " + to };
  if (from === to) return { isError: true, text: "不能自己连自己。" };
  const rel = String(a?.relation ?? "related").toLowerCase();
  const ALLOWED = ["related", "supersedes", "depends", "part-of", "contradicts"];
  if (!ALLOWED.includes(rel)) return { isError: true, text: "relation 只能是 " + ALLOWED.join(" / ") + "，收到 " + rel };
  const w = Math.max(0, Math.min(1, Number(a?.weight ?? 0.6)));
  const edge = store.link(from, to, rel, w);
  let extra = "";
  // supersedes 必须同时改状态，否则旧记忆仍然 live（与宿主内 toolbox_link 一致）
  if (rel === "supersedes") {
    const at = new Date().toISOString();
    store.update(to, { supersededBy: from, expiresAt: at });
    store.update(from, { supersedes: to });
    extra = "\n· " + to + " 已标记为被取代，不再出现在 live() 与召回里";
  }
  return { text: "✓ " + from + " —" + edge.rel + "→ " + to + "（权重 " + edge.weight + "）" + extra };
}

function toolReadGraph(a) {
  const limit = Math.max(1, Math.min(200, Math.trunc(Number(a?.limit) || 60)));
  const asText = String(a?.format ?? "json").toLowerCase() === "text";
  const live = store.live();
  const nodes = live.slice(0, limit).map((m) => ({
    id: m.id, title: m.title, kind: m.kind, scope: m.scope, trust: m.trust, pinned: m.pinned === true,
  }));
  const ids = new Set(nodes.map((n) => n.id));
  // 只保留两端都在返回节点集合里的边，避免出现指向未返回节点的悬空边
  const edges = (store.edgeList ?? [])
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .slice(0, limit * 2)
    .map((e) => ({ from: e.from, to: e.to, relation: e.rel, weight: e.weight ?? null }));
  if (asText) {
    const lines = [];
    lines.push("节点 " + nodes.length + " / " + live.length + "，边 " + edges.length);
    for (const n of nodes) lines.push("  " + n.id + " " + n.kind + " " + n.title.slice(0, 60));
    if (edges.length) lines.push("边：");
    for (const e of edges) lines.push("  " + e.from + " —" + e.relation + "→ " + e.to);
    return { text: lines.join("\n") };
  }
  return { text: JSON.stringify({ counts: { nodes: live.length, edges: (store.edgeList ?? []).length }, nodes, edges }, null, 2) };
}

function toolOpenNodes(a) {
  const names = Array.isArray(a?.names) ? a.names.map((x) => String(x).trim()).filter(Boolean) : [];
  if (!names.length) return { isError: true, text: "names 要给一个非空数组。" };
  const live = store.live();
  const found = [];
  const missing = [];
  for (const n of names) {
    const m = store.get(n) ?? live.find((x) => x.title === n) ?? live.find((x) => String(x.title).includes(n));
    if (m) found.push(m); else missing.push(n);
  }
  if (!found.length) return { isError: true, text: "一个都没找到：" + missing.join(", ") };
  const lines = found.map((m) => renderMem(m) + "\n  " + String(m.text ?? "").slice(0, 600));
  const tail = missing.length ? "\n\n未找到：" + missing.join(", ") : "";
  return { text: "取到 " + found.length + " 条：\n\n" + lines.join("\n\n") + tail };
}

function toolStats() {
  const live = store.live();
  const byKind = new Map();
  const byScope = new Map();
  for (const m of live) {
    byKind.set(m.kind, (byKind.get(m.kind) ?? 0) + 1);
    byScope.set(m.scope, (byScope.get(m.scope) ?? 0) + 1);
  }
  const fmt = (map) => [...map.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => "  " + k + ": " + v).join("\n") || "  （空）";
  return {
    text: [
      "数据目录：" + dataDir,
      "记忆总数：" + live.length,
      "",
      "按类型：",
      fmt(byKind),
      "",
      "按作用域：",
      fmt(byScope),
    ].join("\n"),
  };
}

const HANDLERS = {
  memory_remember: toolRemember,
  memory_recall: toolRecall,
  memory_search: toolSearch,
  memory_forget: toolForget,
  create_relations: toolCreateRelations,
  read_graph: toolReadGraph,
  open_nodes: toolOpenNodes,
  memory_stats: toolStats,
};

/* ─────────────────────────────── JSON-RPC ─────────────────────────────── */

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function ok(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function err(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

async function handle(req) {
  const { id, method, params } = req ?? {};
  const isNotification = id === undefined || id === null;

  if (method === "initialize") {
    ok(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: SERVER,
      instructions:
        "这是DSH 插件工具箱记忆库。回答依赖「用户以前说过什么」时先调 memory_recall；用户明确说出偏好/规则/事实时用 memory_remember 写入。不要凭印象编造用户没说过的事。",
    });
    return;
  }
  if (method === "notifications/initialized" || method === "initialized") return;
  if (method === "ping") { ok(id, {}); return; }

  if (method === "tools/list") {
    ok(id, { tools: TOOLS });
    return;
  }

  if (method === "tools/call") {
    const name = params?.name;
    const fn = HANDLERS[name];
    if (!fn) { err(id, -32602, "未知工具：" + String(name)); return; }
    let out;
    try {
      // handlers 现在是异步的（向量要 await），必须等它 resolve
      out = await fn(params?.arguments ?? {});
    } catch (e) {
      out = { isError: true, text: "执行失败：" + String(e?.message ?? e) };
    }
    ok(id, { content: [{ type: "text", text: String(out?.text ?? "") }], isError: Boolean(out?.isError) });
    return;
  }

  if (isNotification) return;
  err(id, -32601, "未知方法：" + String(method));
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let req;
    try {
      req = JSON.parse(line);
    } catch (e) {
      err(null, -32700, "JSON 解析失败：" + String(e?.message ?? e));
      continue;
    }
    // 逐条 await：并发处理会让 stdout 的交错写乱序，JSON-RPC 客户端无法配对响应
    handle(req).catch((e) => {
      err(req?.id ?? null, -32603, "内部错误：" + String(e?.message ?? e));
    });
  }
});

process.stdin.on("end", () => process.exit(0));
log("ready · dataDir=" + dataDir + " · memories=" + store.live().length);
