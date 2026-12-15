
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(HERE, ".tmp-bitemporal");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const store = new MemoryStore(dir);
const { memory } = store.save({ text: "部署目标是阿里云 cn-hangzhou 集群", kind: "fact", trust: "stated", scope: "global" });
const t1 = new Date().toISOString();

await new Promise((r) => setTimeout(r, 30));

store.update(memory.id, { text: "部署目标已改为腾讯云 ap-guangzhou 集群" });
const t2 = new Date().toISOString();

console.log("版本1 时间:", t1);
console.log("版本2 时间:", t2);

const snapBefore = store.atTime(t1);
const snapAfter = store.atTime(t2);

const q = "部署 集群";
const a = recall(snapBefore, q, { limit: 3, config: {} });
const b = recall(snapAfter, q, { limit: 3, config: {} });

console.log("\n--- asOf=t1（改动前）---");
console.log(a.hits.map((h) => h.text).join(" | ") || "(空)");
console.log("--- asOf=t2（改动后）---");
console.log(b.hits.map((h) => h.text).join(" | ") || "(空)");

const okBefore = a.hits.some((h) => h.text.includes("阿里云"));
const okAfter = b.hits.some((h) => h.text.includes("腾讯云"));
console.log("\n断言：改前快照能看到旧版本 =", okBefore ? "✓" : "✗", "| 改后能看到新版本 =", okAfter ? "✓" : "✗");
console.log("结论：", okBefore && okAfter ? "✓ bi-temporal 生效 —— 能回答「当时是什么」" : "✗ 未生效");

// 非法时间
console.log("\n非法时间返回 null =", store.atTime("not-a-date") === null ? "✓" : "✗");

fs.rmSync(dir, { recursive: true, force: true });
