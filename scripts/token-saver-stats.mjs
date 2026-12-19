#!/usr/bin/env node
/**
 * 省 token 实机统计（只读，v1.112.0）：聚合 token-saver-events.jsonl 的 request-compress 事件。
 * 用法：node scripts/token-saver-stats.mjs [events.jsonl] [--json]
 * 默认路径：$TOOLBOX_DATA_DIR 或 ~/.dsh/omnimem/toolbox/token-saver-events.jsonl
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const json = args.includes("--json");
const fileArg = args.find((a) => !a.startsWith("--"));
const dataDir = process.env.TOOLBOX_DATA_DIR || path.join(os.homedir(), ".dsh", "omnimem", "toolbox");
const file = fileArg || path.join(dataDir, "token-saver-events.jsonl");

let rows = [];
try {
  rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
} catch (e) {
  if (json) console.log(JSON.stringify({ ok: false, file, error: String(e && e.message || e) }));
  else console.log("读不到 " + file + "：" + String(e && e.message || e));
  process.exit(0);
}
const rc = rows.filter((r) => r && r.kind === "request-compress");
const sum = rc.reduce((a, r) => ({
  n: a.n + 1,
  saved: a.saved + (Number(r.savedChars) || 0),
  total: a.total + (Number(r.totalChars) || 0),
  tokens: a.tokens + (Number(r.savedTokens) || 0),
  stale: a.stale + (Number(r.staleChars) || 0),
  staleN: a.staleN + (Number(r.staleCount) || 0),
  afterN: a.afterN + (r.afterRoleChars ? 1 : 0),
}), { n: 0, saved: 0, total: 0, tokens: 0, stale: 0, staleN: 0, afterN: 0 });
/* v1.119.0：账差检测 —— afterRoleChars 合计 vs (totalChars − savedChars)。不为 0 说明 savedChars 高估或 after 算漏（已知问题，未定位）。 */
let diffN = 0, diffSum = 0, diffMax = -Infinity, diffMin = Infinity;
for (const r of rc) {
  if (!r.afterRoleChars) continue;
  const afterSum = Object.values(r.afterRoleChars).reduce((a, b) => a + (Number(b) || 0), 0);
  const d = (Number(r.totalChars) || 0) - (Number(r.savedChars) || 0) - afterSum;
  diffN += 1; diffSum += d; if (d > diffMax) diffMax = d; if (d < diffMin) diffMin = d;
}
const accountingDiff = { n: diffN, sum: diffSum, max: diffN ? diffMax : null, min: diffN ? diffMin : null };
/* v1.135.0：每请求实际压缩率 = Σ(totalChars − afterSum) / Σ totalChars（按事件汇总，不看去重累计的 savedChars）。 */
let prTotal = 0, prAfter = 0, prN = 0;
for (const r of rc) {
  if (!r.afterRoleChars) continue;
  const a = Object.values(r.afterRoleChars).reduce((x, y) => x + (Number(y) || 0), 0);
  prTotal += Number(r.totalChars) || 0; prAfter += a; prN += 1;
}
const perRequest = { n: prN, total: prTotal, after: prAfter, savedPct: prTotal ? Math.round((1 - prAfter / prTotal) * 1000) / 10 : 0 };
let cachedTotal = 0, cachedSavedTotal = 0;
for (const r of rc) { cachedTotal += Number(r.cached) || 0; cachedSavedTotal += Number(r.cachedSavedChars) || 0; }
const last = rc[rc.length - 1] || null;
const out = { ok: true, file, events: rc.length, savedChars: sum.saved, totalChars: sum.total, savedPct: sum.total ? Math.round(sum.saved / sum.total * 1000) / 10 : 0, savedTokens: sum.tokens, staleCount: sum.staleN, staleChars: sum.stale, afterRoleCharsEvents: sum.afterN, accountingDiff, perRequest, cachedTotal, cachedSavedTotal, last: last ? { at: last.at || null, totalChars: last.totalChars, savedChars: last.savedChars, staleChars: last.staleChars || 0, roleChars: last.roleChars || null, afterRoleChars: last.afterRoleChars || null } : null };
if (json) {
  console.log(JSON.stringify(out));
} else {
  console.log("token-saver-events: " + file);
  console.log("request-compress " + out.events + " 条 | savedChars " + out.savedChars + " / totalChars " + out.totalChars + " = " + out.savedPct + "% | savedTokens " + out.savedTokens);
  console.log("stale: " + out.staleCount + " 条 / " + out.staleChars + " 字符 | afterRoleChars 事件 " + out.afterRoleCharsEvents + " 条");
  console.log("缓存命中 cached: " + cachedTotal + " 条 | cachedSavedChars " + cachedSavedTotal + " 字符（不计 savedChars）");
  console.log("每请求实际压缩: " + perRequest.n + " 条 | Σtotal " + perRequest.total + " → Σafter " + perRequest.after + " = " + perRequest.savedPct + "%");
  console.log("账差 totalChars-savedChars-afterSum: n=" + accountingDiff.n + " sum=" + accountingDiff.sum + " max=" + accountingDiff.max + " min=" + accountingDiff.min);
  if (last) {
    console.log("最近一条: total " + last.totalChars + " → saved " + last.savedChars + " | stale " + (last.staleChars || 0) + " | before " + JSON.stringify(last.roleChars || null) + " | after " + JSON.stringify(last.afterRoleChars || null));
  }
}
