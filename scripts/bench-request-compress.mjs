#!/usr/bin/env node
/**
 * 请求层压缩性能基准（v1.120.0，只读）：合成一份接近实机量级的 messages（≈50 万字符）跑 compressRequestMessages，
 * 报告耗时 / changed / savedChars。不读外部数据、不写文件。
 * 用法：node scripts/bench-request-compress.mjs [--runs N] [--json]
 */
import { compressRequestMessages } from "../lib/core/token-saver.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const runIdx = args.indexOf("--runs");
const runs = runIdx >= 0 ? Math.max(1, Math.trunc(Number(args[runIdx + 1]) || 3)) : 3;

const DOC = "## Writing code for run_code\n" + Array.from({ length: 4000 }, (_, i) => "tool " + i + ": declare function t" + i + "(args: Record<string, unknown>): Promise<unknown>;").join("\n");
const staleFiller = (tag, n) => tag + "\n" + Array.from({ length: n }, (_, i) => "line " + i + " of " + tag + " data").join("\n");
const repLine = "Continue working toward the objective in this same session. Treat the current workspace, tool results, and durable session state as authoritative; inspect them instead of assuming earlier narration is still current.";
const msgs = [
  { role: "system", content: [{ type: "text", text: "You are an AI agent powered by DeepSeek Harness.\n" + DOC }] },
  { role: "system", content: [{ type: "text", text: "The following replaces the earlier instructions from tools:sdk.\n" + DOC }, { type: "text", text: "tail note" }] },
  { role: "system", content: "The earlier instructions supplied by MCP server \"windows\" no longer apply.\n" + staleFiller("mcp", 4000) },
  { role: "system", content: "The following replaces the earlier instructions from tools:sdk.\n" + DOC },
];
for (let i = 0; i < 8; i += 1) msgs.push({ role: "user", content: "goal round " + i + "\n" + repLine + "\nunique part " + i + " " + "u".repeat(40) });
for (let i = 0; i < 24; i += 1) msgs.push({ role: "tool", content: Array.from({ length: 120 }, (_, j) => "2026-12-19T00:00:" + String(j % 60).padStart(2, "0") + "Z INFO tool " + i + " line " + j + " payload " + "x".repeat(30) + " id=" + (1000 + j)).join("\n"), toolCallId: "c" + i });
msgs.push({ role: "assistant", content: "ok" });
const chars = msgs.reduce((a, m) => a + (typeof m.content === "string" ? m.content.length : Array.isArray(m.content) ? m.content.reduce((s, b) => s + String(b.text || "").length, 0) : 0), 0);

const times = [];
let last = null;
for (let r = 0; r < runs; r += 1) {
  const t0 = performance.now();
  last = compressRequestMessages(msgs, { minChars: 800, deepDepth: 24 });
  times.push(performance.now() - t0);
}
const avg = times.reduce((a, b) => a + b, 0) / times.length;
const out = { ok: true, messages: msgs.length, chars, runs, avgMs: Math.round(avg * 10) / 10, minMs: Math.round(Math.min(...times) * 10) / 10, maxMs: Math.round(Math.max(...times) * 10) / 10, changed: last.changed, savedChars: last.savedChars, afterChars: last.totalChars - last.savedChars };
if (json) {
  console.log(JSON.stringify(out));
} else {
  console.log("bench-request-compress: " + out.messages + " 条 / " + out.chars + " 字符 → avg " + out.avgMs + "ms（min " + out.minMs + " / max " + out.maxMs + "，" + out.runs + " 次）");
  console.log("changed " + out.changed + " | savedChars " + out.savedChars + " | afterChars " + out.afterChars);
}
