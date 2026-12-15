
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { hashOf } from "../lib/core/text.js";
import { cosine } from "../lib/core/embed.js";

const texts = Array.from({ length: 200 }, (_, i) =>
  "第" + i + "条：模块 mod-" + (i % 19) + " 的路径 C:/proj/m" + (i % 19) + "/f" + i + ".js，延迟 " + (i % 150) + " ms"
);

// hashOf 200 次
let t = Date.now();
for (const s of texts) hashOf(s);
console.log("hashOf × 200:", (Date.now() - t) + " ms");

// cosine 200 次（1024 维）
const v1 = Array.from({ length: 1024 }, (_, i) => Math.sin(i));
const v2 = Array.from({ length: 1024 }, (_, i) => Math.cos(i));
t = Date.now();
for (let i = 0; i < 200; i += 1) cosine(v1, v2);
console.log("cosine × 200（1024 维）:", (Date.now() - t) + " ms");

// JSONL 全量读 + parse（模拟 loadVectorCache 未命中的成本）
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-h-"));
const f = path.join(dir, "e.jsonl");
const lines = [];
for (let i = 0; i < 202; i += 1) {
  lines.push(JSON.stringify({ hash: "h" + i, model: "bge-m3", dim: 1024, vec: v1 }));
}
fs.writeFileSync(f, lines.join("\n") + "\n", "utf8");
console.log("缓存文件大小:", Math.round(fs.statSync(f).size / 1024) + " KB");
t = Date.now();
const raw = fs.readFileSync(f, "utf8");
const rows = raw.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
console.log("全量读+parse 202 行:", (Date.now() - t) + " ms");

fs.rmSync(dir, { recursive: true, force: true });
