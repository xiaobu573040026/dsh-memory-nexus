#!/usr/bin/env node
/**
 * 全仓语法检查（2026-12-13）。
 *
 * 为什么需要：`scripts/lint.mjs` 只查 6 类「一定会出问题」的模式，**不查语法**。
 * 而 `node --check` 才是唯一能证明「这个文件能被解析」的手段。
 *
 * 触发案例：panel.html 的第 5 个 script 块语法错误、整块不执行，四个月没被发现
 * （见 A-420）。那是内联脚本，已有 check-panel-script.mjs 专管。
 * 但 bin/ scripts/ test/ 下的独立文件同样没有统一检查 —— 这个脚本补上。
 *
 * 做法：遍历所有 .js/.mjs（跳过 node_modules/.ops-ultra/dist），逐个 node --check。
 * 用子进程跑而不 import，避免「能 import 但有语法错」被 try/catch 掩盖。
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
/*
 * lib/client/ 下是客户端 bundle 的**片段**（不是独立模块）：
 * 00-head.js 只写了 factory 的开头，18-register.js 才收尾，单独跑 node --check 必然
 * 报 Unexpected end of input。它们的语法正确性由 scripts/check-client-build.mjs 保证
 * （产物 lib/client.js 是完整的，check-syntax 会检查它）。
 */
const SKIP = new Set(["node_modules", ".git", ".ops-ultra", "dist", ".tmp-test", ".data", "client"]);

const files = [];
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    if (st.isDirectory()) { walk(p); continue; }
    if (/\.(js|mjs|cjs)$/.test(name)) files.push(p);
  }
}
walk(ROOT);

const bad = [];
/* v1.97.0：原逐个 execFileSync 跑 670 个 node 进程 ≈ 174s（npm test 里会被外层超时杀掉）。
 * 改成 8 并发 execFile；语义不变（仍用子进程 node --check，避免「能 import 但有语法错」被 try/catch 掩盖）。 */
function checkOne(f) {
  return new Promise((resolve) => {
    execFile(process.execPath, ["--check", f], { maxBuffer: 4 * 1024 * 1024 }, (err, _stdout, stderr) => {
      if (!err) { resolve(); return; }
      const msg = String(stderr || (err && err.message) || "");
      const first = msg.split("\n").find((l) => /SyntaxError|Error:/.test(l)) ?? msg.slice(0, 120);
      bad.push({ file: path.relative(ROOT, f).replace(/\\/g, "/"), msg: first.trim().slice(0, 160) });
      resolve();
    });
  });
}
let nextIdx = 0;
async function worker() {
  while (nextIdx < files.length) {
    const f = files[nextIdx];
    nextIdx += 1;
    await checkOne(f);
  }
}
await Promise.all(Array.from({ length: 8 }, () => worker()));
bad.sort((a, b) => a.file.localeCompare(b.file));

if (bad.length) {
  console.error("✗ 语法检查失败 " + bad.length + "/" + files.length + " 个文件：");
  for (const b of bad) console.error("  " + b.file + "\n    " + b.msg);
  process.exit(1);
}
console.log("✓ 语法检查通过（" + files.length + " 个 .js/.mjs，全部能被 node 解析）");