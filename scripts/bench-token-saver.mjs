#!/usr/bin/env node
/**
 * 省 Token 压缩效果基准（2026-12-18，v1.76.0）。
 *
 * 目的：给「compressToolOutput 到底省多少、关键信息有没有丢」一个可复现的数字。
 * 三类真实样本：
 *   ① 本仓库测试输出（node --test 一个真实测试文件）；
 *   ② 本仓库最近一次 git diff（真实代码变更）；
 *   ③ 合成的日志（带 ERROR 与重复行）与 JSON（应原样不动）。
 *
 * 判据（与 test/token-saver.test.mjs 同一套）：
 *   · 关键行（错误/堆栈/失败用例/diff 变更行）必须保留；
 *   · JSON 不得被改写（保住可解析性）；
 *   · 压缩后必须真的更小（不省就返回原文）。
 * 运行：node scripts/bench-token-saver.mjs
 */
import { execSync } from "node:child_process";
import { classifyToolOutput, compressToolOutput } from "../lib/core/token-saver.js";

function run(cmd) {
  try { return execSync(cmd, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 180000 }); }
  catch (e) { return String((e && e.stdout) || "") + String((e && e.stderr) || ""); }
}

const samples = [];
const testOut = run("node --test test/token-saver.test.mjs");
samples.push({ name: "测试输出（node --test）", text: testOut });
const diffOut = run("git log -p -1 --stat --format=%h%x20%s");
samples.push({ name: "最近一次提交 diff", text: diffOut });
const logOut = Array.from({ length: 200 }, (_, i) => {
  if (i % 37 === 0) return "2026-12-18T12:00:0" + (i % 10) + " ERROR upstream timeout at /api/state (retry " + i + ")";
  if (i % 41 === 0) return "    at fetchState (lib/http/routes.js:" + (100 + i % 50) + ":12)";
  return "2026-12-18T12:00:0" + (i % 10) + " INFO heartbeat ok tokens=" + (1000 + i);
}).join("\n");
samples.push({ name: "日志（200 行，含 ERROR 与堆栈）", text: logOut });
const jsonOut = JSON.stringify({ ok: true, items: Array.from({ length: 120 }, (_, i) => ({ id: i, name: "item-" + i, note: "x".repeat(12) })) }, null, 2);
samples.push({ name: "JSON（120 条，应原样不动）", text: jsonOut });

let totalOrig = 0, totalNew = 0;
console.log("省 Token 压缩基准（compressToolOutput）");
console.log("样本".padEnd(26) + "类型".padEnd(8) + "原字符".padEnd(10) + "压后".padEnd(10) + "省%");
for (const s of samples) {
  const cls = classifyToolOutput(s.text);
  const r = compressToolOutput(s.text, { minChars: 400, maxLineChars: 300 });
  const pct = r.original ? Math.round((1 - r.compressed / r.original) * 100) : 0;
  console.log(s.name.padEnd(26) + cls.type.padEnd(8) + String(r.original).padEnd(10) + String(r.compressed).padEnd(10) + (r.ok ? pct + "%" : "(不动: " + r.reason + ")"));
  if (r.ok) { totalOrig += r.original; totalNew += r.compressed; }
  if (s.name.startsWith("日志")) {
    const hasErr = r.text.includes("ERROR upstream timeout");
    const hasStack = r.text.includes("at fetchState");
    console.log("  关键行保留：ERROR=" + hasErr + " 堆栈=" + hasStack + "（keptKey=" + r.keptKey + "）");
    if (!hasErr || !hasStack) { console.error("✗ 关键行丢失"); process.exit(1); }
  }
  if (s.name.startsWith("JSON")) {
    let parseOk = true;
    try { JSON.parse(r.text); } catch { parseOk = false; }
    console.log("  JSON 仍可解析=" + parseOk + "（ok=" + r.ok + " reason=" + r.reason + "）");
    if (!parseOk) { console.error("✗ JSON 被破坏"); process.exit(1); }
  }
}
console.log("\n合计（只算真正压缩的样本）：" + totalOrig + " → " + totalNew + " 字符，省 " + Math.round((1 - totalNew / totalOrig) * 100) + "%");
