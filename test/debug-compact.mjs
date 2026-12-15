import { compactJsonl, pathsOf, readJsonl } from "../lib/core/store.js";

const dataDir = process.argv[2];
const files = pathsOf(dataDir);

const before = readJsonl(files.memories);
console.log("压实前: " + (before.rows || []).length + " 行");

const r = compactJsonl(files.memories, { minRows: 100 });
console.log("压实结果: " + JSON.stringify(r));

const after = readJsonl(files.memories);
console.log("压实后: " + (after.rows || []).length + " 行");

// 验证：每个 id 只有一行，且都是最新的
const ids = new Map();
for (const row of (after.rows || [])) { const k = row.id; ids.set(k, (ids.get(k) || 0) + 1); }
const dup = [...ids.entries()].filter(([, n]) => n > 1);
console.log("重复 id 数: " + dup.length + (dup.length ? " -> " + JSON.stringify(dup.slice(0, 3)) : " ✓"));

// 对比：活记忆条数是否一致（用 store 判）
import { MemoryStore } from "../lib/core/memory.js";
const store = new MemoryStore(dataDir);
store.reload();
console.log("store.live(): " + store.live().length + " 条");
console.log("store.all(true): " + store.all(true).length + " 条（含已删）");