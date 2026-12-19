#!/usr/bin/env node
/**
 * user 重复行去重离线回放（v1.127.0，只读）：读 ~/.dsh/sessions 的 user/message 文本（最近 N 条），
 * 拼成 user-only messages 跑 compressRequestMessages，报告 before / after / savedPct。
 * 用法：node scripts/replay-user-dedup.mjs [sessionsDir] [--recent N] [--json]
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { compressRequestMessages } from "../lib/core/token-saver.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const ri = args.indexOf("--recent");
const recent = ri >= 0 ? Math.max(1, Math.trunc(Number(args[ri + 1]) || 300)) : 300;
const base = args.find((a, i) => !a.startsWith("--") && !(ri >= 0 && i === ri + 1)) || path.join(os.homedir(), ".dsh", "sessions");

const walk = (dir, out, depth) => {
  if (depth > 6) return;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, depth + 1);
    else if (e.name.endsWith(".jsonl") || e.name.endsWith(".jsonl.zstd")) out.push(p);
  }
};
const files = [];
walk(base, files, 0);

const readText = async (file) => {
  if (file.endsWith(".zstd")) {
    const chunks = [];
    await new Promise((res, rej) => { fs.createReadStream(file).pipe(zlib.createZstdDecompress()).on("data", (c) => chunks.push(c)).on("end", res).on("error", rej); });
    return Buffer.concat(chunks).toString("utf8");
  }
  return fs.readFileSync(file, "utf8");
};

const byFile = new Map();
for (const f of files) {
  let raw = "";
  try { raw = await readText(f); } catch { continue; }
  const arr = [];
  for (const l of raw.split("\n")) {
    if (!l.includes("user/message")) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type !== "user/message" || !o.data) continue;
    const c = o.data.content;
    const t = typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b && typeof b.text === "string" ? b.text : "")).join("\n") : "";
    if (t) arr.push(t);
  }
  if (arr.length) byFile.set(f, arr);
}

/* 按 session 分组跑：一次请求只含同一会话的 user 消息，跨会话合并会失真。 */
let before = 0, savedChars = 0, changed = 0, msgsCount = 0;
let sessions = 0;
for (const [, arr] of byFile) {
  const sample = arr.slice(-recent);
  const msgs = sample.map((t) => ({ role: "user", content: t }));
  const b = sample.reduce((a, t) => a + t.length, 0);
  const r = compressRequestMessages(msgs, { minChars: 400 });
  before += b; savedChars += r.savedChars; changed += r.changed; msgsCount += msgs.length; sessions += 1;
}
const after = before - savedChars;
const out = { ok: true, sessions, messages: msgsCount, before, savedChars, after, savedPct: before ? Math.round((savedChars / before) * 1000) / 10 : 0, changed };
if (json) {
  console.log(JSON.stringify(out));
} else {
  console.log("replay-user-dedup: " + out.sessions + " 个会话 / " + out.messages + " 条 user（每会话最近 " + recent + " 条）");
  console.log("before " + out.before + " → after " + out.after + " | savedChars " + out.savedChars + " (" + out.savedPct + "%) | changed " + out.changed);
}
