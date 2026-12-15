/**
 * DSH 插件工具箱 · 性能（perf）编排层。
 *
 * 机制来源：dsh-perf-doctor v0.9.1 的**宿主侧**（scan.js 静态审计 + host.js 主进程探针）。
 * 浏览器侧（LoAF 帧预算 / 插件暂停 / A·B 对比）**没有移植**，原因见 docs/perf-compat.md：
 * 它依赖 [data-chat-turn] 这类选择器测「每轮渲染」，而新版本 DSH 的 DOM 里已经没有它们
 * （实测 probe: turnSelector=none，所有候选选择器最多匹配 1 个节点，< 阈值 3）。
 * 那部分要针对新 DOM 重写，不能照搬 —— 照搬过来只会得到一个永远读到 0 的面板。
 *
 * 三条纪律（继承 perf-doctor，也继承本项目的教训）：
 *   ① **审计是重操作**：扫整个 profile 的所有插件包，必须缓存 + 手动触发，绝不能挂进 pre-step；
 *   ② **fail-open**：任何一步出错都退化成「这一项没有数据」，不让面板整个崩；
 *   ③ **零第三方依赖**：只 node:fs / node:path。
 */
import fs from "node:fs";
import path from "node:path";
import {
  scanProfile,
  bundleList,
  conflictMatrix,
  scanPatches,
  levelOf,
  defaultProfileDir,
} from "./perf/scan.js";
import { createHostState, installListProbe, snapshotHost, noteEvent, refreshEventRate, sampleMemory } from "./perf/host.js";

const EVENTS_MAX_BYTES = 2 * 1024 * 1024;
const AUDIT_CACHE_MS = 5 * 60 * 1000;

export function createPerf({ dataDir, getConfig, logger, getUsage }) {
  const hostState = createHostState();
  let sinceStat = 0;

  /** 审计结果缓存：内存 + 落盘，重启后还能立刻有数据。 */
  const auditFile = path.join(dataDir, "perf-audit.json");
  let auditCache = null;
  let auditAt = 0;
  try {
    const saved = JSON.parse(fs.readFileSync(auditFile, "utf8"));
    if (saved && typeof saved === "object" && saved.result) {
      auditCache = saved.result;
      auditAt = Number(saved.at) || 0;
    }
  } catch { /* 没有缓存就等第一次审计 */ }

  function rotateIfNeeded(file) {
    if (sinceStat++ % 64 !== 0) return;
    try {
      if (fs.statSync(file).size < EVENTS_MAX_BYTES) return;
      const hist = path.join(path.dirname(file), "perf-events.1.jsonl");
      try { fs.rmSync(hist, { force: true }); } catch { /* */ }
      fs.renameSync(file, hist);
    } catch { /* 轮转失败不影响记账 */ }
  }

  function record(event) {
    try {
      const cfg = getConfig()?.perf ?? {};
      if (cfg.log === false) return;
      const file = path.join(dataDir, "perf-events.jsonl");
      rotateIfNeeded(file);
      fs.appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), ...event }) + "\n", "utf8");
    } catch { /* ignore */ }
  }

  /** 装 sessionController 的 list 探针（宿主侧唯一的侵入点，可完整还原）。 */
  function installProbe(controller) {
    try {
      const installed = installListProbe(controller, hostState);
      record({ kind: "list-probe", installed: installed.installed, reason: installed.reason ?? "" });
      return installed;
    } catch (error) {
      record({ kind: "list-probe-error", error: String(error?.message ?? error) });
      return { installed: false };
    }
  }

  /**
   * 跑一次静态审计。**重操作**（扫整个 profile），只允许手动或缓存过期时调用。
   * force=true 跳过缓存。
   */
  function audit(force = false) {
    const cfg = getConfig()?.perf ?? {};
    const now = Date.now();
    if (!force && auditCache && now - auditAt < AUDIT_CACHE_MS) {
      return { ok: true, cached: true, at: new Date(auditAt).toISOString(), ...auditCache };
    }
    try {
      const profileDir = String(cfg.profileDir || "").trim() || defaultProfileDir();
      const t0 = Date.now();
      const result = scanProfile(profileDir);
      const ms = Date.now() - t0;
      auditCache = result;
      auditAt = now;
      try {
        fs.writeFileSync(auditFile, JSON.stringify({ at: now, ms, result }), "utf8");
      } catch { /* 落盘失败不影响内存缓存 */ }
      record({ kind: "audit", profileDir, ms, bundles: (result.bundles || []).length });
      return { ok: true, cached: false, at: new Date(now).toISOString(), ms, ...result };
    } catch (error) {
      record({ kind: "audit-error", error: String(error?.message ?? error) });
      return { ok: false, error: String(error?.message ?? error) };
    }
  }

  /** 轻量快照：给面板用，绝不触发审计。 */
  function snapshot(opts) {
    const light = !!(opts && opts.light);
    const cfg = getConfig()?.perf ?? {};
    let host = null;
    /* 2026-12-15（audit-perf P0）：快照前先刷新 60 秒事件速率，否则 perMinute 永远是上一次计算值。 */
    try { refreshEventRate(hostState); } catch { /* */ }
    try { host = snapshotHost(hostState); } catch { host = null; }
    /* 2026-12-15（audit-perf P1）：/state 每 6s 轮询会带整份 snapshot —— memSeries 180 点约 10KB/次。
       light 时去掉该序列（面板不读它，/perf 路由仍返回完整版）。 */
    if (light && host) { try { host = Object.assign({}, host); delete host.memSeries; } catch { /* */ } }
    let cached = null;
    if (auditCache) {
      try {
        /*
         * 真实结构（实测 scanProfile 的返回，2026-12-14）：
         *   { profileDir, packageCount, scannedAt, bundles[], ranked[], top[], patches, sessions, totals, concentration }
         * 注意 **没有**顶层 score / level —— 它们是每个 bundle 上的字段。
         * 我第一版按印象取了 auditCache.score，结果面板永远显示 undefined。
         * 聚合口径：最差的 bundle 分数 = 整体风险；top 已按分数降序。
         */
        const list = Array.isArray(auditCache.ranked) && auditCache.ranked.length
          ? auditCache.ranked
          : (Array.isArray(auditCache.bundles) ? auditCache.bundles : []);
        const worst = list.length ? list[0] : null;
        cached = {
          at: new Date(auditAt).toISOString(),
          ageMs: Date.now() - auditAt,
          packageCount: auditCache.packageCount ?? null,
          bundles: (auditCache.bundles || []).length,
          worstScore: worst ? worst.score : null,
          worstLevel: worst ? worst.level : null,
          worstId: worst ? worst.id : null,
          concentration: auditCache.concentration ?? null,
          totals: auditCache.totals ?? null,
          top: (auditCache.top || []).slice(0, 5).map((b) => ({ id: b.id, score: b.score, level: b.level, clientBytes: b.clientBytes })),
          patchCount: auditCache.patches && typeof auditCache.patches === "object"
            ? Object.keys(auditCache.patches).length
            : (Array.isArray(auditCache.patches) ? auditCache.patches.length : 0),
        };
      } catch { cached = null; }
    }
    /* v1.11.0：把最近一次真实 usage 带进快照（token 观测维度，对应 OTel GenAI 的 usage 属性）。 */
    let usage = null;
    try { usage = typeof getUsage === "function" ? getUsage() : null; } catch { usage = null; }
    return {
      config: cfg,
      host,
      audit: cached,
      probeInstalled: !!(hostState && hostState.installed && hostState.installed.list),
      usage,
    };
  }

  function recentEvents(n = 30) {
    const file = path.join(dataDir, "perf-events.jsonl");
    try {
      /* 2026-12-15（audit-perf P1）：原来每次读整个 2MB 文件。超 256KB 时只读尾部（丢弃可能被截断的首行）。 */
      const st = fs.statSync(file);
      const CAP = 256 * 1024;
      let text;
      if (st.size > CAP) {
        const fd = fs.openSync(file, "r");
        try {
          const buf = Buffer.alloc(CAP);
          fs.readSync(fd, buf, 0, CAP, st.size - CAP);
          text = buf.toString("utf8");
          const nl = text.indexOf("\n");
          if (nl >= 0) text = text.slice(nl + 1);
        } finally { try { fs.closeSync(fd); } catch { /* */ } }
      } else {
        text = fs.readFileSync(file, "utf8");
      }
      const lines = text.split("\n").filter((l) => l.trim().startsWith("{"));
      const rows = [];
      for (let i = lines.length - 1; i >= 0 && rows.length < n; i -= 1) {
        try { rows.push(JSON.parse(lines[i])); } catch { /* 坏行 */ }
      }
      return rows.reverse();
    } catch { return []; }
  }

  return {
    hostState,
    installProbe,
    audit,
    snapshot,
    record,
    recentEvents,
    noteEvent: (name, payload) => { try { noteEvent(hostState, name, payload); } catch { /* */ } },
    sampleMemory: () => { try { sampleMemory(hostState); } catch { /* */ } },
  };
}

export { levelOf, bundleList, conflictMatrix, scanPatches };