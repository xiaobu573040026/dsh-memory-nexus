import { MemoryStore } from "../lib/core/memory.js";
import { detectConflict } from "../lib/core/conflict.js";

const store = new MemoryStore("C:/Users/SGY666/.dsh/omnimem/toolbox");
store.reload();
const all = store.live();
console.log("库内 " + all.length + " 条");

let pairs = 0;
let comparisons = 0;
const found = [];
for (let i = 0; i < all.length; i += 1) {
  for (let j = i + 1; j < all.length; j += 1) {
    comparisons += 1;
    const r = detectConflict(all[i].text, all[j].text);
    if (r && r.conflict) {
      pairs += 1;
      found.push({ why: r.why, a: String(all[i].text).slice(0, 55), b: String(all[j].text).slice(0, 55) });
    }
  }
}
console.log("比对 " + comparisons + " 次 · 发现 " + pairs + " 对");
for (const f of found.slice(0, 8)) {
  console.log("· " + f.why);
  console.log("    A: " + f.a);
  console.log("    B: " + f.b);
}