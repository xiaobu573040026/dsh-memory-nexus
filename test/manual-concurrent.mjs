import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-conc-"));
const WORKERS = 3;
const PER = 120;

console.log("并发 " + WORKERS + " 进程 × 每进程 " + PER + " 条 = 预期 " + (WORKERS * PER) + " 条");

const run = (tag) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [path.join(HERE, "manual-concurrent-worker.mjs"), dir, tag, String(PER)], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { err += d; });
  child.on("close", (code) => code === 0 ? resolve(out) : reject(new Error(tag + " exit " + code + ": " + err.slice(0, 300))));
});

const t0 = Date.now();
await Promise.all(Array.from({ length: WORKERS }, (_, i) => run("w" + i)));
const ms = Date.now() - t0;
console.log("全部完成：" + ms + " ms");

// 校验：读原始文件，检查坏行与总数
const memFile = path.join(dir, "memories.jsonl");
const raw = fs.readFileSync(memFile, "utf8");
const lines = raw.split("\n").filter(Boolean);
let bad = 0;
const ids = new Set();
const byTag = new Map();
for (const line of lines) {
  let r;
  try { r = JSON.parse(line); } catch { bad += 1; continue; }
  if (!r || !r.id) { bad += 1; continue; }
  ids.add(r.id);
  const t = (r.tags || [])[0] || "?";
  byTag.set(t, (byTag.get(t) || 0) + 1);
}

console.log("\n=== 校验 ===");
console.log("文件行数: " + lines.length);
console.log("坏行: " + bad);
console.log("唯一 id: " + ids.size);
for (const [t, c] of [...byTag.entries()].sort()) console.log("  " + t + ": " + c + " 条" + (c === PER ? " ✓" : " ✗ 预期 " + PER));

// 用 MemoryStore 再读一遍（走 makeMemory 归一化）
const store = new MemoryStore(dir);
console.log("MemoryStore 读到: " + store.live().length + " 条" + (store.live().length === WORKERS * PER ? " ✓" : " ✗"));

const pass = bad === 0 && ids.size === WORKERS * PER && store.live().length === WORKERS * PER;
console.log("\n结论: " + (pass ? "✓ 并发写没有丢数据、没有坏行" : "✗ 并发写有问题"));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);