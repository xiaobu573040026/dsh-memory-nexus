import { MemoryStore } from "../lib/core/memory.js";
import { findConflicts } from "../lib/core/conflict.js";

const store = new MemoryStore("C:/Users/SGY666/.dsh/omnimem/toolbox");
store.reload();
const all = store.all().filter((m) => !m.deleted);
console.log("库内 " + all.length + " 条（不含已删）");

const r = findConflicts(all, { limit: 20 });
console.log("比对 " + r.comparisons + " 次 · 发现 " + (r.pairs || []).length + " 对");

for (const p of (r.pairs || []).slice(0, 10)) {
  console.log("· " + p.why);
  console.log("    A: " + String(p.a.text).slice(0, 60));
  console.log("    B: " + String(p.b.text).slice(0, 60));
}