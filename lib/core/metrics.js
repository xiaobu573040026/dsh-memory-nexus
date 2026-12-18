/**
 * 指标流水：每个 turn 记一行「这一步上下文有多大」。
 *
 * 为什么要单独一个文件：events.jsonl 是逐字事件（给人查原文用），把它当 metrics 用会
 * 让一次观测膨胀成几十行；而且 metrics 需要能被 rotate 掉（它只是趋势数据，不是证据）。
 *
 * 记录节流：同一个 turn 只记一次（pre-step 每步都会跑，不节流会写出几百行噪声）。
 */
import { appendJsonl, pathsOf, readJsonl } from "./store.js";
import { nowIso } from "./text.js";

export function appendMetric(dataDir, row) {
  try {
    const file = pathsOf(dataDir).metrics;
    appendJsonl(file, Object.assign({ at: nowIso() }, row));
    return true;
  } catch {
    return false;
  }
}

export function readMetrics(dataDir, { limit = 500 } = {}) {
  try {
    const file = pathsOf(dataDir).metrics;
    /* v1.92.0：limit>0 走 readJsonl 尾部读（不再整份 parse 1.7MB）；total 由 readJsonl 给。 */
    const out = readJsonl(file, { maxLines: limit > 0 ? limit : 0 });
    const rows = (out && out.rows) || [];
    return { rows: limit > 0 ? rows.slice(-limit) : rows, skipped: (out && out.skipped) || 0, total: (out && out.total) || rows.length };
  } catch {
    return { rows: [], skipped: 0, total: 0 };
  }
}

/** 按天聚合：给热力图与趋势线用。missing 的天补 0，不返回稀疏数组。 */
export function dailyMetrics(dataDir, days = 14) {
  const { rows } = readMetrics(dataDir, { limit: 5000 });
  const buckets = [];
  const index = new Map();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today.getTime() - i * 86400000);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    index.set(key, buckets.length);
    buckets.push({ date: key, label: (d.getMonth() + 1) + "/" + d.getDate(), turns: 0, tokens: 0, peak: 0, folds: 0 });
  }
  for (const row of rows) {
    const i = index.get(String(row.at || "").slice(0, 10));
    if (i == null) continue;
    const b = buckets[i];
    b.turns += 1;
    b.tokens += Number(row.tokens) || 0;
    b.peak = Math.max(b.peak, Number(row.tokens) || 0);
    if (row.folded) b.folds += 1;
  }
  return buckets;
}