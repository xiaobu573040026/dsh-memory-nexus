/**
 * 状态聚合：把磁盘上散落的文件拼成一个「面板要什么就有什么」的对象。
 *
 * 为什么单独一层：UI 不该知道文件怎么存。UI 要的是
 * 「概览数字 / 上下文水位 / 记忆表 / 图 / 收件箱 / 审计 / 配置」这七块，
 * 由这里统一拼，顺手做一次裁剪（列表限长），避免一次请求把整库序列化给浏览器。
 */
import { readAudit } from "./audit.js";
import { budgetOf, summarizeMessages } from "./context.js";
import { readEvents, readInbox, readProfile } from "./distill.js";
import { exportGraph } from "./graph.js";
import { dailyMetrics, readMetrics } from "./metrics.js";
import { describeStore, maturityOf } from "./memory.js";
import { composeInjection, compressionPlan, TRUST_MARK } from "./policy.js";
import { recall } from "./retrieve.js";
import { dirStats } from "./store.js";
import { nowIso } from "./text.js";
import { originClass, sourceSummary } from "./provenance.js";

function kindHistogram(store) {
  const out = {};
  for (const m of store.all()) out[m.kind] = (out[m.kind] ?? 0) + 1;
  return Object.entries(out).sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({ kind, count }));
}

function layerHistogram(store) {
  const out = { L1: 0, L2: 0, L3: 0 };
  for (const m of store.all()) out[m.layer] = (out[m.layer] ?? 0) + 1;
  return Object.entries(out).map(([layer, count]) => ({ layer, count }));
}

/**
 * 近 N 天活动趋势：每天新增多少记忆、写了多少事件。
 *
 * 为什么按天而不是按小时：这是给人看「最近到底有没有在用」的，不是给监控用的。
 * 空库时返回 7 个 0 柱，而不是空数组 —— 空数组会让前端画出一块白，看起来像加载失败。
 */
function buildTrend(store, dataDir, days = 7) {
  const out = [];
  const index = new Map();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today.getTime() - i * 86400000);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    index.set(key, out.length);
    out.push({ date: key, label: (d.getMonth() + 1) + "/" + d.getDate(), memories: 0, events: 0 });
  }
  try {
    for (const m of store.all()) {
      const stamp = String(m.createdAt || m.updatedAt || "");
      const key = stamp.slice(0, 10).replace(/-/g, "-");
      const i = index.get(key);
      if (i != null) out[i].memories += 1;
    }
  } catch { /* 记忆读不到就先只画事件 */ }
  try {
    const ev = readEvents(dataDir, { limit: 5000 });
    for (const row of (ev && ev.rows) || []) {
      const i = index.get(String(row.at || "").slice(0, 10));
      if (i != null) out[i].events += 1;
    }
  } catch { /* 事件读不到就先只画记忆 */ }
  return out;
}

function trustHistogram(store) {
  const out = {};
  for (const m of store.all()) out[m.trust] = (out[m.trust] ?? 0) + 1;
  return Object.entries(out).map(([trust, count]) => ({ trust, mark: TRUST_MARK[trust] ?? "?", count }));
}

/**
 * @param {object} arg
 * @param {MemoryStore} arg.store
 * @param {string} arg.dataDir
 * @param {object} arg.config
 * @param {object|null} arg.contextCache  {at, summary, budget} —— pre-step 观测到的上下文
 * @param {string} arg.packageRoot
 */
export function buildState({ store, dataDir, config, contextCache = null, packageRoot = null }) {
  /* v1.92.0 性能修复：events 只读一次（40 行尾部），lastEventAt 与 events 列表共用。 */
  const recentEvents = readEvents(dataDir, { limit: 40 }).rows;
  /* v1.92.0：metrics 只读一次（尾部 40 行），recent 与 total 共用；不再全量读 1.7MB。 */
  const metricsRecent = readMetrics(dataDir, { limit: 40 });
  const summary = contextCache?.summary ?? summarizeMessages(null);
  const budget = budgetOf(summary, config);
  const profile = readProfile(dataDir);
  const memories = store.all();
  const describe = describeStore(store);
  const auditRows = readAudit(dataDir, { limit: 500 }).rows;
  const foldRows = auditRows.filter(function (r) { return r.action === "fold"; });
  const cleanupRows = auditRows.filter(function (r) { return r.action === "cleanup-injections"; });
  const archiveRows = auditRows.filter(function (r) { return r.action === "archive-turns"; });
  const at = nowIso();

  // 注入预览：拿最近一条记忆当查询，看「如果现在注入会是什么样」
  // ——这是唯一能让用户直接看见「这插件到底往我上下文里塞了什么」的办法。
  const probeQuery = memories.slice(-1)[0]?.title || memories.slice(-1)[0]?.text || "";
  let injectionPreview = { text: "", items: [], chars: 0, tokens: 0, dropped: 0 };
  if (probeQuery) {
    try {
      const rr = recall(store, probeQuery, { limit: config?.inject?.maxItems ?? 6, config });
      injectionPreview = composeInjection({ recallResult: rr, store, profile, config });
    } catch { /* 预览失败不影响主状态 */ }
  }

  var dailyWithFolds = dailyMetrics(dataDir, 14);
  /* v1.42.0：dailyMetrics 的 folds 读 metrics.jsonl 的 row.folded，而 step.js 写 metrics 早于当轮折叠，
     folded 永远写不上 → 洞察页 14 天热力折叠数恒 0。真相源是审计行 foldRows（每次 fold 必 recordAudit），
     这里按日期聚合后覆盖 daily.folds，不改 metrics 文件、跨文件零时序耦合。 */
  (function () {
    var counts = {};
    foldRows.forEach(function (r) { var k = String(r.at || "").slice(0, 10); counts[k] = (counts[k] || 0) + 1; });
    dailyWithFolds.forEach(function (d) { d.folds = counts[d.date] || 0; });
  })();
  return {
    ok: true,
    at,
    package: { name: "dsh-toolbox", displayName: "DSH 插件工具箱", displayEn: "Memory Toolbox", root: packageRoot },
    config,
    overview: {
      memories: describe.total,
      total: store.all(true).length,
      pinned: memories.filter((m) => m.pinned).length,
      scenes: memories.filter((m) => m.layer === "L2").length,
      profileReady: !!profile.ready,
      edges: describe.edges,
      inbox: readInbox(dataDir, { limit: 1 }).total,
      scopes: memories.reduce((acc, m) => { acc[m.scope] = (acc[m.scope] ?? 0) + 1; return acc; }, {}),
      disk: dirStats(dataDir),
      kinds: kindHistogram(store),
      layers: layerHistogram(store),
      trusts: trustHistogram(store),
      lastEventAt: recentEvents[0]?.at ?? null,
    },
    context: {
      summary,
      budget,
      plan: compressionPlan({ summary, budget }),
      note: summary.available
        ? "以下是上一次 agent/pre-step 观测到的上下文（时间见 at）。token 为估算值。"
        : "还没有观测到上下文：发出第一条消息后这里才会有数据。",
    },
    injection: injectionPreview,
    profile,
    /** 近 7 天活动：概览页的趋势柱用它，空库时是 7 根 0 柱而不是空数组。 */
    trend: buildTrend(store, dataDir, 7),
    /** 洞察页数据：recent 是逐 turn 的上下文规模，daily 是 14 天聚合（含折叠次数）。 */
    metrics: {
      /* v1.92.0：合并为一次尾部读取（40 行），total 由 readJsonl 的快速行数给出。 */
      recent: metricsRecent.rows,
      total: metricsRecent.total,
      daily: dailyWithFolds,
      folds: foldRows.length,
      saving: foldRows.reduce(function (s, r) { return s + (Number(r.detail && r.detail.saving) || 0); }, 0),
      lastFold: foldRows.length ? foldRows[foldRows.length - 1] : null,
      // 三层整理各自的次数：洞察页与概览 KPI 都要显示「插件到底替我整理了多少」。
      cleanup: cleanupRows.length,
      cleanupSaving: cleanupRows.reduce(function (s, r) { return s + (Number(r.detail && r.detail.saving) || 0); }, 0),
      archive: archiveRows.length,
      archiveSaving: archiveRows.reduce(function (s, r) { return s + (Number(r.detail && r.detail.saving) || 0); }, 0),
      by: foldRows.reduce(function (acc, r) {
        const k = String((r.detail && r.detail.by) || "auto");
        acc[k] = (acc[k] || 0) + 1;
        return acc;
      }, { auto: 0, hard: 0, single: 0, manual: 0 }),
    },
    inbox: readInbox(dataDir, { limit: 30 }).rows,
    events: recentEvents,
    audit: readAudit(dataDir, { limit: 200 }).rows,
    graph: exportGraph(store, { limit: 240 }),
    memories: memories
      .slice()
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
      .slice(0, 300)
      .map((m) => ({
        id: m.id, title: m.title, text: m.text, kind: m.kind, scope: m.scope,
        tags: m.tags, trust: m.trust, pinned: !!m.pinned, layer: m.layer,
        salience: m.salience, useCount: m.useCount, createdAt: m.createdAt,
        updatedAt: m.updatedAt, evidence: m.evidence, source: m.source,
        /* v1.34.0：内嵌面板与 /memories 出口对齐（此前只有独立面板看得到）。 */
        origin: originClass(m), salienceSource: m.salienceSource || null, sourceSummary: sourceSummary(m.source),
        /* 2026-12-17（v1.55.0）engram maturation：纯派生成熟度（new/used/mature）。 */
        maturity: maturityOf(m),
      })),
  };
}
