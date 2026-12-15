#!/usr/bin/env node
// DSH 插件工具箱 / Memory Toolbox —— 本地上下文与记忆库的命令行入口。
// CLI 与宿主插件读写同一份数据目录：终端里记下的记忆，宿主里立刻能召回。
// 所有输出为纯文本；附加 --json 得到机器可读结果。零依赖，只要 Node 22+。

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { MemoryStore, describeStore, scopeLabel } from "../lib/core/memory.js";
import { recall, renderRecallPack } from "../lib/core/retrieve.js";
import { readInbox, buildScenes, buildProfile, readProfile, readEvents } from "../lib/core/distill.js";
import { exportGraph } from "../lib/core/graph.js";
import { readAudit, recordAudit } from "../lib/core/audit.js";
import { DEFAULT_CONFIG, resolveDataDir } from "../lib/core/config.js";
import { dirStats } from "../lib/core/store.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);
const MARK = { verified: "[v]", stated: "[o]", inferred: "[~]", stale: "[!]" };

const HELP = (
`DSH 插件工具箱 / Memory Toolbox —— 本地上下文与记忆库的命令行入口

用法：toolbox <命令> [参数]

  status                        库体检：条数、边、收件箱、画像、磁盘
  recall <关键词> [--limit 5]   检索（BM25 + 可信度 + 时间衰减 + 图扩散）
  remember <正文> [--kind fact] [--trust stated] [--tags a,b] [--evidence 证据]
  list [--kind rule] [--limit 30] [--pinned]
  forget <id> --reason <原因> [--hard]
  link <from> <to> [--rel related] [--weight 0.6]
  unlink <edgeId>
  inbox [--limit 20]
  distill [--level L2|L3|all]
  graph [--limit 60]
  profile
  audit [--limit 20] [--action save]
  events [--limit 20]
  export [--format markdown|json] [--out 文件]

全局参数：
  --dir <目录>   数据目录。优先级：--dir > 环境变量 DSH_MEMORY_TOOLBOX_DIR > 包内 .data
  --json         输出 JSON，便于脚本处理

示例：
  toolbox status
  toolbox remember 用户要求所有产物必须落在项目根目录内 --kind rule --trust stated --tags 规则
  toolbox recall 产物 路径 --limit 3
  toolbox graph --limit 40 --json
`
).trim().split("\n");

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (typeof a !== "string") continue;
    if (a.slice(0, 2) === "--") {
      const body = a.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        out.flags[body.slice(0, eq)] = body.slice(eq + 1);
      } else if (argv[i + 1] && String(argv[i + 1]).slice(0, 2) !== "--") {
        out.flags[body] = argv[i + 1];
        i += 1;
      } else {
        out.flags[body] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

function num(v, dflt) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : dflt;
}

function bytesLabel(n) {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(2) + " MB";
}

function head(title) {
  const bar = "==============================================================";
  return bar + "\n" + title + "\n" + bar;
}

function line(label, value) {
  const pad = label + "          ".slice(0, Math.max(0, 8 - label.length * 1));
  return "  " + pad + " " + value;
}

function rememberLine(m) {
  const mark = MARK[m.trust || "stated"] || "[o]";
  const pin = m.pinned ? " *" : "";
  return "  " + mark + " [" + m.id + "] " + m.kind + " / " + scopeLabel(m.scope) + pin + "  " + m.text;
}

function makeStore(dataDir) {
  const store = new MemoryStore(dataDir);
  store.reload();
  return store;
}

function out(payload, opts) {
  if (opts.flags.json) {
    const body = payload.data === undefined ? { text: payload.text } : payload.data;
    process.stdout.write(JSON.stringify(body, null, 2) + "\n");
    return;
  }
  process.stdout.write(payload.text + "\n");
}

function cmdStatus(store, dataDir) {
  const d = describeStore(store);
  const disk = dirStats(dataDir);
  const prof = readProfile(dataDir);
  const inbox = readInbox(dataDir, { limit: 1000 });
  const g = exportGraph(store, { limit: 500 });
  const ev = readEvents(dataDir, { limit: 1 });
  const scenes = store.all().filter(function (m) { return m.layer === "L2"; }).length;
  const pinned = store.all().filter(function (m) { return m.pinned; }).length;
  const rows = [
    head("DSH 插件工具箱 库状态 / Memory Toolbox status"),
    line("数据目录", dataDir),
    line("记忆", d.total + " 条（置顶 " + pinned + " · L2 场景 " + scenes + "）"),
    line("关系边", g.stats.edges + " 条（记录 " + d.edges + " · 悬空 " + Math.max(0, d.edges - g.stats.edges) + "）· 孤立节点 " + g.stats.isolated),
    line("收件箱", inbox.total + " 条待确认"),
    line("画像", prof.ready ? "已就绪" : "未就绪（偏好 " + (prof.counts.preference || 0) + " · 规则 " + (prof.counts.rule || 0) + "）"),
    line("磁盘", bytesLabel(disk.totalBytes) + " · " + disk.files.length + " 个文件"),
    line("最近事件", ev.rows.length ? ev.rows[0].at : "无"),
    line("读取跳过", d.readSkipped + " 行损坏"),
  ];
  return {
    text: rows.join("\n"),
    data: { dataDir: dataDir, memory: d, disk: disk, graph: g.stats, inbox: inbox.total, profile: prof, lastEventAt: ev.rows.length ? ev.rows[0].at : null },
  };
}

function cmdRecall(store, query, flags, config) {
  const limit = num(flags.limit, 5);
  const r = recall(store, query, { limit: limit, config: config });
  const pack = renderRecallPack(r, { maxChars: num(flags.max, 4000) });
  const rows = [head("检索 / recall · " + query)];
  rows.push("  命中 " + r.hits.length + " / 候选 " + r.candidates + " · 耗时 " + r.took + "ms · 估算 " + r.tokens + " token");
  rows.push("");
  if (!r.hits.length) rows.push("  没有命中。换关键词，或先 toolbox remember 记几条。");
  r.hits.forEach(function (h) {
    const mark = MARK[h.trust] || "[o]";
    rows.push("  " + mark + " [" + h.id + "] " + h.kind + " / " + scopeLabel(h.scope) + "  分数 " + h.score.toFixed(3));
    rows.push("      " + h.text);
    const why = h.why || {};
    const bits = [];
    if (why.terms && why.terms.length) bits.push("词: " + why.terms.join(","));
    if (why.via && why.via.length) bits.push("图: " + why.via.join(","));
    if (why.fresh) bits.push("新近");
    if (bits.length) rows.push("      依据 " + bits.join(" · "));
    rows.push("");
  });
  if (r.outside && r.outside.length) {
    rows.push("  作用域外还有：" + r.outside.map(function (o) { return o.scope + " " + o.count + " 条"; }).join(" · "));
  }
  return { text: rows.join("\n"), data: r, pack: pack.text };
}

function cmdRemember(store, dataDir, text, flags) {
  const tags = typeof flags.tags === "string" ? flags.tags.split(",").map(function (s) { return s.trim(); }).filter(Boolean) : [];
  const trust = typeof flags.trust === "string" ? flags.trust : "stated";
  const kind = typeof flags.kind === "string" ? flags.kind : "fact";
  const evidence = typeof flags.evidence === "string" ? flags.evidence : "";
  if (trust === "verified" && !evidence) {
    return { text: "✗ 拒绝：trust=verified 必须给 --evidence（可核查的证据）。冒充可信比降级更糟。", data: { ok: false, code: "evidence-required" }, failed: true };
  }
  const res = store.save({ text: text, kind: kind, trust: trust, tags: tags, evidence: evidence, scope: typeof flags.scope === "string" ? flags.scope : "global", pinned: Boolean(flags.pinned), source: "cli" });
  const m = res.memory || res;
  const created = res.created !== false;
  recordAudit(dataDir, { action: created ? "save" : "save-duplicate", actor: "cli", target: m.id, detail: kind + " / " + scopeLabel(m.scope), ok: true });
  const rows = [
    created ? "✓ 已记下" : "• 已存在（去重命中，没有重复写入）",
    rememberLine(m),
  ];
  return { text: rows.join("\n"), data: { ok: true, created: created, memory: m } };
}

function cmdList(store, flags) {
  const limit = num(flags.limit, 30);
  let rows = store.all();
  if (typeof flags.kind === "string") rows = rows.filter(function (m) { return m.kind === flags.kind; });
  if (typeof flags.scope === "string") rows = rows.filter(function (m) { return String(m.scope).indexOf(flags.scope) === 0; });
  if (flags.pinned) rows = rows.filter(function (m) { return m.pinned; });
  rows.sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
  const shown = rows.slice(0, limit);
  const lines = [head("记忆列表 / list · " + shown.length + " / " + rows.length)];
  if (!shown.length) lines.push("  空。用 toolbox remember 记第一条。");
  shown.forEach(function (m) { lines.push(rememberLine(m)); });
  return { text: lines.join("\n"), data: { total: rows.length, shown: shown } };
}

function cmdForget(store, dataDir, id, flags) {
  const reason = typeof flags.reason === "string" ? flags.reason.trim() : "";
  if (reason.length < 4) {
    return { text: "✗ 拒绝：必须给 --reason，说清为什么这条该删（至少 4 个字）。删掉一条记忆却不写理由，以后就无法判断当时是不是删错了。", data: { ok: false, code: "reason-required" }, failed: true };
  }
  const hard = Boolean(flags.hard);
  const row = store.forget(id, { hard: hard });
  if (!row) return { text: "✗ 没有这条记忆：" + id, data: { ok: false, code: "not-found" }, failed: true };
  recordAudit(dataDir, { action: hard ? "forget-hard" : "forget", actor: "cli", target: id, detail: reason, ok: true });
  const rows = [
    hard ? "✓ 已永久删除（连同关系边）" : "✓ 已软删（记录仍在，只是不再参与召回）",
    rememberLine(row),
    "  理由：" + reason,
  ];
  return { text: rows.join("\n"), data: { ok: true, hard: hard, memory: row, reason: reason } };
}

function cmdLink(store, dataDir, from, to, flags) {
  const rel = typeof flags.rel === "string" ? flags.rel : "related";
  const weight = flags.weight === undefined ? 0.6 : Number(flags.weight);
  const edge = store.link(from, to, rel, weight);
  if (!edge) return { text: "✗ 建边失败：两端 id 必须都存在。先 toolbox list 看 id。", data: { ok: false, code: "endpoint-missing" }, failed: true };
  recordAudit(dataDir, { action: "link", actor: "cli", target: edge.id, detail: from + " -> " + to + " (" + rel + ")", ok: true });
  return { text: "✓ 已建边 " + edge.id + "\n  " + edge.from + " —" + edge.rel + "→ " + edge.to + "（权重 " + edge.weight + "）", data: { ok: true, edge: edge } };
}

function cmdUnlink(store, dataDir, edgeId) {
  const done = store.unlink(edgeId);
  if (!done) return { text: "✗ 没有这条边：" + edgeId, data: { ok: false, code: "not-found" }, failed: true };
  recordAudit(dataDir, { action: "unlink", actor: "cli", target: edgeId, detail: null, ok: true });
  return { text: "✓ 已删边 " + edgeId, data: { ok: true, edgeId: edgeId } };
}

function cmdInbox(dataDir, flags) {
  const limit = num(flags.limit, 20);
  const rows = readInbox(dataDir, { limit: limit }).rows;
  const lines = [head("收件箱 / inbox · " + rows.length + " 条待确认")];
  if (!rows.length) lines.push("  空。宿主对话里出现的自述句会先落到这里，确认后才进库。");
  rows.forEach(function (r) {
    lines.push("  [" + r.id + "] " + r.kind + " / " + scopeLabel(r.scope) + "  " + r.text);
    lines.push("      来自 " + (r.sessionId || "未知会话") + " · " + r.at);
  });
  lines.push("");
  lines.push("  确认进库：在宿主控制台点「接受」，或 POST /dsh-toolbox/api/inbox 带 {action:accept,id}");
  return { text: lines.join("\n"), data: rows };
}

function cmdDistill(store, dataDir, flags, config) {
  const level = typeof flags.level === "string" ? flags.level : "all";
  const lines = [head("蒸馏 / distill · " + level)];
  const data = { level: level };
  if (level === "L2" || level === "all") {
    const ids = buildScenes(store, { minHits: config.distill.sceneMinHits, maxScenes: 40 });
    data.scenes = ids;
    lines.push("  L2 场景：新增 " + ids.length + " 张" + (ids.length ? "（" + ids.join(", ") + "）" : ""));
    lines.push("      规则：同一标签至少在 " + config.distill.sceneMinHits + " 条记忆里出现，才合成一张场景记忆。");
  }
  if (level === "L3" || level === "all") {
    const prof = buildProfile(store, { minItems: config.distill.profileMinItems });
    data.profile = prof;
    lines.push("  L3 画像：" + (prof.ready ? "已就绪" : "样本未到阈值（" + config.distill.profileMinItems + " 条）"));
    lines.push("      偏好 " + (prof.preferences || []).length + " 条 · 规则 " + (prof.rules || []).length + " 条 · 实体 " + (prof.entities || []).length + " 条");
  }
  lines.push("  说明：蒸馏是规则式（标签聚合 + 证据排序），不是 LLM 生成 —— 每条结论都能追回原始记忆。");
  return { text: lines.join("\n"), data: data };
}

function cmdGraph(store, flags) {
  const limit = num(flags.limit, 60);
  const g = exportGraph(store, { limit: limit });
  const lines = [head("关系图 / graph · 节点 " + g.stats.nodes + " · 边 " + g.stats.edges + " · 孤立 " + g.stats.isolated)];
  const byId = {};
  g.nodes.forEach(function (n) { byId[n.id] = n; });
  g.edges.forEach(function (e) {
    const a = byId[e.from];
    const b = byId[e.to];
    lines.push("  " + (a ? a.label : e.from) + "  —" + e.rel + "→  " + (b ? b.label : e.to) + "   权重 " + e.weight);
  });
  if (!g.edges.length) lines.push("  还没有边。用 toolbox link <from> <to> 连两条记忆。");
  return { text: lines.join("\n"), data: g };
}

function cmdProfile(dataDir) {
  const prof = readProfile(dataDir);
  const lines = [head("画像 / profile · " + (prof.ready ? "已就绪" : "未就绪"))];
  lines.push("  生成时间 " + (prof.at || "从未生成"));
  lines.push("  样本 偏好 " + (prof.preferences || []).length + " · 规则 " + (prof.rules || []).length + " · 实体 " + (prof.entities || []).length);
  const push = function (title, arr) {
    lines.push("");
    lines.push("  " + title);
    if (!arr || !arr.length) { lines.push("    （空）"); return; }
    arr.forEach(function (row) {
      const text = typeof row === "string" ? row : (row.text || row.label || JSON.stringify(row));
      lines.push("    - " + text);
    });
  };
  push("偏好", prof.preferences);
  push("规则", prof.rules);
  push("实体", prof.entities);
  lines.push("");
  lines.push("  画像由 toolbox distill --level L3 生成；样本不足时它不会硬编，只说未就绪。");
  return { text: lines.join("\n"), data: prof };
}

function cmdAudit(dataDir, flags) {
  const limit = num(flags.limit, 20);
  const action = typeof flags.action === "string" ? flags.action : null;
  const res = readAudit(dataDir, { limit: limit, action: action });
  const lines = [head("审计 / audit · " + res.rows.length + " / " + res.total)];
  if (!res.rows.length) lines.push("  还没有写操作。");
  res.rows.forEach(function (r) {
    lines.push("  " + r.at + "  " + (r.ok === false ? "✗" : "✓") + " " + r.action + "  " + (r.actor || "-") + "  " + (r.target || "-"));
    if (r.detail) lines.push("      " + r.detail);
  });
  return { text: lines.join("\n"), data: res };
}

function cmdEvents(dataDir, flags) {
  const limit = num(flags.limit, 20);
  const rows = readEvents(dataDir, { limit: limit }).rows;
  const lines = [head("事件 / events · 最近 " + rows.length + " 条")];
  if (!rows.length) lines.push("  还没有捕获到对话事件。");
  rows.forEach(function (r) {
    lines.push("  " + r.at + "  " + r.role + "  " + r.chars + " 字  " + String(r.text || "").slice(0, 80));
  });
  lines.push("");
  lines.push("  事件是 L0 原始层（只在本机，用于回溯证据）。记忆是从这里提炼出的 L1 条目。");
  return { text: lines.join("\n"), data: rows };
}

function buildExport(store, format) {
  const memories = store.all();
  if (format === "json") {
    return JSON.stringify({ at: new Date().toISOString(), package: "dsh-toolbox", memories: memories, edges: store.edgeList }, null, 2);
  }
  const lines = [];
  lines.push("# DSH 插件工具箱记忆导出 / Memory Toolbox export");
  lines.push("");
  lines.push("导出时间：" + new Date().toISOString());
  lines.push("记忆 " + memories.length + " 条 · 关系边 " + store.edgeList.length + " 条");
  lines.push("");
  lines.push("可信度标记：✓ 有证据 · • 用户明说 · ~ 推断 · ! 可能过期");
  lines.push("");
  const byKind = {};
  memories.forEach(function (m) { (byKind[m.kind] = byKind[m.kind] || []).push(m); });
  Object.keys(byKind).sort().forEach(function (kind) {
    lines.push("## " + kind + "（" + byKind[kind].length + "）");
    lines.push("");
    byKind[kind].forEach(function (m) {
      const mark = MARK[m.trust] || "[o]";
      lines.push("- " + mark + " [" + m.id + "] " + (m.pinned ? "📌 " : "") + m.text);
      const meta = [];
      meta.push(scopeLabel(m.scope));
      if (m.layer) meta.push(m.layer);
      if (m.tags && m.tags.length) meta.push("标签 " + m.tags.join(","));
      if (m.evidence) meta.push("证据 " + m.evidence);
      lines.push("  - " + meta.join(" · "));
    });
    lines.push("");
  });
  if (store.edgeList.length) {
    lines.push("## 关系");
    lines.push("");
    store.edgeList.forEach(function (e) {
      lines.push("- " + e.from + " —" + e.rel + "→ " + e.to + "（权重 " + e.weight + "）");
    });
    lines.push("");
  }
  return lines.join("\n");
}

function cmdExport(store, flags) {
  const format = typeof flags.format === "string" ? flags.format : "markdown";
  const body = buildExport(store, format);
  if (typeof flags.out === "string") {
    const target = path.resolve(flags.out);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body, "utf8");
    return { text: "✓ 已导出 " + body.length + " 字符 → " + target, data: { ok: true, file: target, chars: body.length, format: format } };
  }
  return { text: body, data: { ok: true, format: format, chars: body.length } };
}

function readVersion() {
  try {
    const raw = fs.readFileSync(path.join(PKG_ROOT, "package.json"), "utf8");
    return JSON.parse(raw).version || "0.0.0";
  } catch (err) {
    return "0.0.0";
  }
}

function usageError(message) {
  return { text: "✗ " + message + "\n\n" + HELP.join("\n"), data: { ok: false, code: "usage" }, failed: true };
}

async function main(argv) {
  const parsed = parseArgs(argv);
  const flags = parsed.flags;
  const cmd = String(parsed._.shift() || "help");
  if (cmd === "help" || cmd === "-h" || cmd === "/?" || flags.help) {
    process.stdout.write(HELP.join("\n") + "\n");
    return 0;
  }
  if (cmd === "version" || cmd === "-v" || flags.version) {
    process.stdout.write("dsh-toolbox DSH 插件工具箱 " + readVersion() + "\n");
    return 0;
  }
  const VALID = ["status", "recall", "remember", "list", "forget", "link", "unlink", "inbox", "distill", "graph", "profile", "audit", "events", "export"];
  if (VALID.indexOf(cmd) < 0) {
    out(usageError("没有这个命令：" + cmd), parsed);
    return 1;
  }
  const config = DEFAULT_CONFIG;
  const dataDir = typeof flags.dir === "string" ? path.resolve(flags.dir) : resolveDataDir(config, PKG_ROOT);
  if (!fs.existsSync(dataDir)) {
    if (cmd !== "status" && cmd !== "remember") {
      process.stderr.write("✗ 数据目录不存在：" + dataDir + "\n  先在宿主里启用插件让它建库，或用 --dir 指向已有目录。\n");
      return 2;
    }
  }
  const store = makeStore(dataDir);
  let res = null;
  const rest = parsed._.slice();
  switch (cmd) {
    case "status": res = cmdStatus(store, dataDir); break;
    case "recall": {
      const q = rest.join(" ").trim();
      res = q ? cmdRecall(store, q, flags, config) : usageError("recall 需要一个关键词，例如：toolbox recall 产物 路径");
      break;
    }
    case "remember": {
      const text = rest.join(" ").trim();
      res = text ? cmdRemember(store, dataDir, text, flags) : usageError("remember 需要正文，例如：toolbox remember 部署走 ssh 不走 https --kind procedure");
      break;
    }
    case "list": res = cmdList(store, flags); break;
    case "forget": {
      const id = rest[0];
      res = id ? cmdForget(store, dataDir, id, flags) : usageError("forget 需要记忆 id，例如：toolbox forget m-1a2b3c4d5e --reason 已过时");
      break;
    }
    case "link": {
      res = rest.length >= 2 ? cmdLink(store, dataDir, rest[0], rest[1], flags) : usageError("link 需要两个 id：toolbox link <from> <to> [--rel related]");
      break;
    }
    case "unlink": {
      res = rest[0] ? cmdUnlink(store, dataDir, rest[0]) : usageError("unlink 需要边 id：toolbox unlink e-xxxxxxxxxx");
      break;
    }
    case "inbox": res = cmdInbox(dataDir, flags); break;
    case "distill": res = cmdDistill(store, dataDir, flags, config); break;
    case "graph": res = cmdGraph(store, flags); break;
    case "profile": res = cmdProfile(dataDir); break;
    case "audit": res = cmdAudit(dataDir, flags); break;
    case "events": res = cmdEvents(dataDir, flags); break;
    case "export": res = cmdExport(store, flags); break;
    default:
      res = usageError("没有这个命令：" + cmd);
      break;
  }
  if (!res) res = usageError("命令没有产生结果：" + cmd);
  out(res, parsed);
  return res.failed ? 1 : 0;
}

main(process.argv.slice(2))
  .then(function (code) {
    process.exitCode = code || 0;
  })
  .catch(function (err) {
    process.stderr.write("✗ 运行时出错：" + (err && err.stack ? err.stack : String(err)) + "\n");
    process.exitCode = 1;
  });

