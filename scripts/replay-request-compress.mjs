/**
 * 请求层压缩离线回放（v1.88.0）：把 compressRequestMessages 放到真实会话的 tool 输出上跑一遍。
 * 只读、只统计：读 ~/.dsh/sessions 里的 tool/result 文本，拼成 messages 批，跑 compressRequestMessages，
 * 输出「省多少 / 几条被压 / 幂等 / 占位 system+user 不变 / critical 实体是否丢失」。
 * 注意：占位 system/user 是短字符串（不会被压）；真实 system/user 的压缩由 token-saver.test 覆盖（1.97/1.99/1.110/1.123）。
 * 用法：node scripts/replay-request-compress.mjs [sessionsDir] [--json]
 * 不写任何会话内容；默认只打印聚合统计。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compressRequestMessages, verifyEntities } from "../lib/core/token-saver.js";

const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const base = args.find((a) => !a.startsWith("--")) || path.join(os.homedir(), ".dsh", "sessions");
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
  const empty = { sessions: 0, messages: 0, toolMessages: 0, compressed: 0, savedChars: 0, savedTokens: 0, savedPct: 0, idempotent: true, nonToolIntact: true, criticalLost: 0, archives: 0 };
  if (jsonMode) console.log(JSON.stringify(empty));
  else console.log("没有找到会话日志（" + base + "）——本地有 session 时再跑，CI 里可跳过。");
  process.exit(0);
}

const batches = [];
let readBytes = 0;
for (const f of files) {
  let stat;
  try { stat = fs.statSync(f); } catch { continue; }
  if (stat.size > maxBytes) continue;
  readBytes += stat.size;
  let text = "";
  try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
  const tools = [];
  for (const line of text.split("\n")) {
    if (!line || line.indexOf("\"tool/result\"") < 0) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.type !== "tool/result") continue;
    const m = o.data && o.data.message;
    if (!m || m.role !== "tool" || !Array.isArray(m.content)) continue;
    for (const c of m.content) {
      if (c && c.type === "text" && typeof c.text === "string" && c.text.length >= 200) tools.push(c.text);
    }
  }
  if (tools.length) batches.push(tools);
}

let totalMessages = 0, totalTools = 0, totalCompressed = 0, totalSavedChars = 0, totalSavedTokens = 0;
let totalBefore = 0, totalAfter = 0, criticalLost = 0, archives = 0;
let idempotent = true, nonToolIntact = true;
for (const tools of batches) {
  const messages = [{ role: "system", content: "system prompt (placeholder)" }, { role: "user", content: "user question (placeholder)" }]
    .concat(tools.map((t, i) => ({ role: "tool", content: t, toolCallId: "call-" + i })));
  const before = messages.reduce((s, m) => s + (typeof m.content === "string" ? m.content.length : 0), 0);
  const r = compressRequestMessages(messages, {});
  totalMessages += messages.length;
  totalTools += tools.length;
  totalCompressed += r.changed;
  totalSavedChars += r.savedChars;
  totalSavedTokens += r.savedTokens;
  totalBefore += before;
  const after = r.messages.reduce((s, m) => s + (typeof m.content === "string" ? m.content.length : 0), 0);
  totalAfter += after;
  archives += r.archives.length;
  /* 幂等：对压缩结果再压一次必须 0 变化（否则会摘要套摘要）。 */
  const again = compressRequestMessages(r.messages, {});
  if (again.changed !== 0) idempotent = false;
  /* 占位 system/user 不改：本脚本构造的短占位不被压；真实 system/user 的压缩见 token-saver.test。 */
  for (let i = 0; i < messages.length; i += 1) {
    if (messages[i].role === "tool") continue;
    if (JSON.stringify(messages[i]) !== JSON.stringify(r.messages[i])) nonToolIntact = false;
  }
  for (const a of r.archives) {
    const v = verifyEntities(a.original, a.text);
    criticalLost += v.missing.length;
  }
}
const savedPct = totalBefore > 0 ? Math.round((totalSavedChars / totalBefore) * 1000) / 10 : 0;
const summary = {
  sessions: batches.length, messages: totalMessages, toolMessages: totalTools, compressed: totalCompressed,
  savedChars: totalSavedChars, savedTokens: totalSavedTokens, savedPct, idempotent, nonToolIntact, criticalLost, archives,
};
if (jsonMode) console.log(JSON.stringify(summary));
else {
  console.log("请求层压缩回放（" + base + "）：");
  console.log("  会话批 " + summary.sessions + " · 消息 " + summary.messages + " · tool 消息 " + summary.toolMessages + " · 被压 " + summary.compressed);
  console.log("  省 " + summary.savedChars + " 字符（约 " + summary.savedTokens + " token，占总量 " + summary.savedPct + "%）· 存档 " + summary.archives + " 条");
  console.log("  幂等 " + (summary.idempotent ? "✓" : "✗") + " · 占位不变 " + (summary.nonToolIntact ? "✓" : "✗") + " · critical 丢失 " + summary.criticalLost);
}
if (!summary.idempotent || !summary.nonToolIntact || summary.criticalLost > 0) process.exitCode = 1;
