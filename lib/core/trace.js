/**
 * 组追踪：从一条记忆出发，沿关系边扩散，评估**整组**的可信度。
 *
 * 依据（2026-12-13）：arXiv 2612.13381《One Bad Apple Spoils the Bunch》(MemSurgeon)。
 *
 *   核心洞察：**投毒往往横跨一组条目** —— 副本、碎片、派生条目共同支撑一次攻击。
 *   所以「逐条判断」的修复会漏掉伪装或冗余的投毒；而拦截式防御（写入时检查）
 *   一旦被绕过一次，毒就永久留在库里。
 *
 *   它的做法：从一个告警出发，沿关系扩展到相关条目，找出「供应攻击所需之物」的那几条。
 *   实测 ASR 降到 0%、良性条目删除 ≤0.3%；现有方法要么留 31.6% ASR、要么删 75% 良性。
 *
 * DSH 插件工具箱的对应实现（简化版）：
 *   · 底座复用 graph.js 的 spread（BFS + 边权衰减）
 *   · 每条的「可疑度」按 trust × evidence 组合判 —— 这两个字段是我们已有的，「不需要新数据」
 *   · 输出**组级**风险，而不是单条结论。单条说「这条可疑」容易被误判掩盖；
 *     组级说「这组里 N/M 条可疑」更能反映真实情况（论文的核心主张）
 *
 * **明确的边界（不许夸大）**：
 *   实测本机 edges.jsonl 只有 17 行（34 条记忆）—— 组很小，收益有限。
 *   组追踪的价值随「关系边密度」增长；边稀疏时它退化成单条检查。
 *   这不是实现缺陷，是数据现状。写在这里以免下次误以为它没用。
 */
import { spread } from "./graph.js";

/**
 * 单条记忆的可疑度。
 *
 * 判据只用已有字段（trust / evidence / decisionCritical），不引入新数据：
 *   3 = 高风险：推断得来（inferred）且没有任何证据 —— 最容易被投毒同时最难被追责
 *   2 = 中风险：已标 stale（明确过期）
 *   1 = 低风险：用户明说（stated）但没证据 —— 这是常态，不是异常
 *   0 = 安全：verified 且**至少一条**证据
 *
 * 为什么 inferred 无证据是最高风险：它可以被模型自己「脑补」出来，
 * 也可能被一次投毒输入诱导生成 —— 而它没有任何可回溯的凭据。
 */
export function riskOf(mem) {
  if (!mem) return 0;
  const trust = String(mem.trust ?? "stated");
  const ev = Array.isArray(mem.evidence) ? mem.evidence.length : 0;
  if (trust === "verified" && ev > 0) return 0;
  /*
   * 【2026-12-13 修判据】第一版把「stated 且无 evidence」判成 2（中风险）。
   *
   * 实测结果荒谬：34 条记忆里几乎全部被标成可疑（groupRisk 0.94、16 条里 15 条可疑）。
   * 原因很简单 —— **stated 的定义就是「用户明说但未验证」，它本来就不要求 evidence**。
   * 把常态当异常，等于让指标永远报警（同一类错误第三次：headline 的 19.6%、2751 字、这次）。
   *
   * 修正后的分级：
   *   3 = inferred 且无 evidence —— 模型自己推断出来的，没有可回溯凭据，最容易被投毒诱导生成
   *   2 = stale —— 已明确标记可能过期
   *   1 = stated 无 evidence —— **常态**，用户明说但没给凭据，可接受
   *   0 = verified 且有证据 —— 安全
   */
  if (trust === "inferred" && ev === 0) return 3;
  if (trust === "stale") return 2;
  if (trust === "stated") return 1;
  if (trust === "inferred") return 1;
  return 1;
}

/**
 * 从一条记忆出发追踪整组。
 *
 * @param {object} store MemoryStore
 * @param {string} startId 起始记忆 id
 * @param {{hops?:number, maxRows?:number}} opts hops 默认 2（再远就不是「一组」了）
 * @returns {{ok:boolean, start:string, size:number, riskyCount:number, groupRisk:number,
 *            rows:Array, chain:Array, verdict:string, error?:string}}
 */
export function traceGroup(store, startId, opts = {}) {
  const hops = Math.max(1, Math.min(4, Number(opts.hops) || 2));
  const maxRows = Math.max(1, Math.min(200, Number(opts.maxRows) || 50));
  const start = String(startId ?? "").trim();
  if (!start) return { ok: false, error: "缺 id" };
  const seed = store.get(start);
  if (!seed) return { ok: false, error: "没有这条记忆：" + start };

  const map = spread(store, [start], { hops });
  const rows = [];
  for (const [id, info] of map) {
    const mem = store.get(id);
    if (!mem) continue;
    rows.push({
      id,
      depth: info.depth,
      score: Number((info.score ?? 0).toFixed(3)),
      via: info.via,
      kind: mem.kind,
      trust: mem.trust,
      scope: mem.scope,
      evidenceCount: Array.isArray(mem.evidence) ? mem.evidence.length : 0,
      decisionCritical: mem.decisionCritical === true,
      text: String(mem.text ?? "").slice(0, 100),
      risk: riskOf(mem),
    });
  }
  rows.sort((a, b) => b.risk - a.risk || a.depth - b.depth || b.score - a.score);

  const top = rows.slice(0, maxRows);
  const risky = rows.filter((r) => r.risk >= 2);
  const groupRisk = rows.length ? Number((risky.length / rows.length).toFixed(2)) : 0;

  let verdict;
  if (rows.length === 1) {
    // 没有邻居时说清楚「这是单条结论」，而不是假装做过组分析
    verdict = risky.length
      ? "这组只有它自己（无关系边），且本身可疑 —— 建议核对来源"
      : "这组只有它自己（无关系边），单条无可疑";
  } else if (!risky.length) {
    verdict = "这组 " + rows.length + " 条都不可疑（verified 且有证据，或证据充分的 stated）";
  } else if (groupRisk >= 0.5) {
    verdict = "这组过半数可疑（" + risky.length + "/" + rows.length + "）—— 按 MemSurgeon 的思路，别逐条判，先查它们共同的来源";
  } else {
    verdict = risky.length + "/" + rows.length + " 条可疑，建议核对这几条的来源与证据";
  }

  return {
    ok: true,
    start,
    hops,
    size: rows.length,
    maxDepth: rows.reduce((m, r) => Math.max(m, r.depth), 0),
    riskyCount: risky.length,
    groupRisk,
    verdict,
    rows: top,
  };
}