/**
 * 真实样本离线回放（v1.84.0；把验收从「合成样本」升级到「真实会话工具输出」）。
 * 只读、只统计：读 ~/.dsh/sessions 里的 tool/result 文本，跑 compressToolOutput，
 * 输出「省多少 / critical 实体保留多少 / 关键行是否保留 / JSON 是否不动」。
 * 用法：node scripts/replay-token-saver.mjs [sessionsDir]
 * 不写任何会话内容；默认只打印聚合统计。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compressToolOutput, classifyToolOutput, verifyEntities, extractEntities } from "../lib/core/token-saver.js";

const base = process.argv[2] || path.join(os.homedir(), ".dsh", "sessions");
const maxFiles = 40;
const maxBytes = 40 * 1024 * 1024;
const walk = (dir, out = [], depth = 0) => {
  if (depth > 4) return out;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, depth + 1);
    else if (e.name === "decoded.tmp.jsonl" || e.name.endsWith(".jsonl")) out.push(p);
  }
  return out;
};
const files = walk(base).slice(0, maxFiles);
if (!files.length) {
  console.log("没有找到会话日志（" + base + "）——本地有 session 时再跑，CI 里可跳过。");
  process.exit(0);
}

const samples = [];
let readBytes = 0;
for (const f of files) {
  let stat;
  try { stat = fs.statSync(f); } catch { continue; }
  if (stat.size > maxBytes) continue;
  readBytes += stat.size;
  let text = "";
  try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
  for (const line of text.split("\n")) {
    if (!line || line.indexOf("\"tool/result\"") < 0) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.type !== "tool/result") continue;
    const m = o.data && o.data.message;
    if (!m || m.role !== "tool" || !Array.isArray(m.content)) continue;
    for (const c of m.content) {
      if (c && c.type === "text" && typeof c.text === "string" && c.text.length > 200) samples.push(c.text);
    }
  }
}

if (!samples.length) {
  console.log("会话日志里没有 >200 字符的 tool 输出样本。");
  process.exit(0);
}

const byType = {};
let totalOrig = 0, totalNew = 0, compressed = 0, skipped = 0;
let entTotal = 0, entKept = 0, entLostSamples = 0;
let keyRetained = 0, keyLost = 0;
let errKept = 0, errLost = 0, stackKept = 0, stackLost = 0, diffKept = 0, diffLost = 0;
const lostExamples = [];
for (const src of samples) {
  const cls = classifyToolOutput(src);
  byType[cls.type] = (byType[cls.type] || 0) + 1;
  const r = compressToolOutput(src);
  totalOrig += src.length;
  if (!r.ok) { skipped += 1; totalNew += src.length; continue; }
  compressed += 1;
  totalNew += r.text.length;
  const ev = verifyEntities(src, r.text);
  entTotal += ev.total; entKept += ev.kept;
  if (!ev.ok) { entLostSamples += 1; if (lostExamples.length < 5) lostExamples.push({ missing: ev.missing.slice(0, 3), len: src.length, sample: src.slice(0, 120) }); }
  /* 关键行残留：错误行 / 栈帧 / diff 变更行。
   * 判据用 trim 后的行（Windows 会话带 \r\n，直接比会全判丢失——这是第一版观察方法的误报）。
   * diff 变更行只在 type=diff 样本里统计（git log 的 commit message 里 markdown 列表也是 - 开头，属设计内丢弃）。 */
  const type = cls.type;
  const outLines = r.text.split("\n").map((x) => x.trim());
  for (const raw0 of src.split("\n")) {
    const l = raw0.trim();
    if (!l) continue;
    /* diff 变更行必须行首无缩进（git 的 +/- 在列 0）；带缩进的 "- xxx" 是 markdown 列表，不算 diff 变更行。 */
    const kind = /\b(?:Error|Exception|Traceback)\b/.test(l) ? "err" : /^at\s+\S+/.test(l) ? "stack" : (/^[+-](?![+-])/.test(raw0) && type === "diff" ? "diffChange" : null);
    if (!kind) continue;
    const found = r.text.includes(l.slice(0, 60)) || outLines.some((x) => x.startsWith(l.slice(0, 40)));
    if (found) { keyRetained += 1; if (kind === "err") errKept += 1; else if (kind === "stack") stackKept += 1; else diffKept += 1; }
    else { keyLost += 1; if (kind === "err") errLost += 1; else if (kind === "stack") stackLost += 1; else diffLost += 1; }
  }
}

const saved = totalOrig - totalNew;
console.log("省 Token 真实样本回放（" + samples.length + " 条 tool 输出，" + files.length + " 个日志，读 " + Math.round(readBytes / 1024) + " KB）");
console.log("类型分布：" + Object.entries(byType).map(([k, v]) => k + "=" + v).join("  "));
console.log("压缩：" + compressed + " 条压缩 / " + skipped + " 条不动（含 JSON / 太小 / 无收益）");
console.log("字符：" + totalOrig + " → " + totalNew + "，省 " + Math.round((saved / Math.max(1, totalOrig)) * 100) + "%（" + saved + " 字符）");
console.log("critical 实体：" + entKept + "/" + entTotal + " 保留" + (entLostSamples ? "，" + entLostSamples + " 条样本有丢失" : "，零丢失"));
console.log("关键行：错误 " + errKept + "/" + (errKept + errLost) + " · 栈帧 " + stackKept + "/" + (stackKept + stackLost) + " · diff 变更 " + diffKept + "/" + (diffKept + diffLost));
console.log("判定：critical 实体" + (entLostSamples ? "有丢失" : "零丢失") + "，错误/栈帧" + (errLost + stackLost ? "有丢失" : "全保留"));
if (lostExamples.length) {
  console.log("丢失示例（前 " + lostExamples.length + " 条）：");
  for (const e of lostExamples) console.log("  - missing=" + JSON.stringify(e.missing).slice(0, 160) + " (len=" + e.len + ")");
}
const bad = entLostSamples > 0 || keyLost > 0;
if (bad) process.exitCode = 1;
