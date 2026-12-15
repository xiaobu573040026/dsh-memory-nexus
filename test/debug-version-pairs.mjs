import { MemoryStore } from "../lib/core/memory.js";
import { detectConflict } from "../lib/core/conflict.js";

const store = new MemoryStore("C:/Users/SGY666/.dsh/omnimem/toolbox");
store.reload();
const all = store.live();

const versionPairs = [];
for (let i = 0; i < all.length; i += 1) {
  for (let j = i + 1; j < all.length; j += 1) {
    const r = detectConflict(all[i].text, all[j].text);
    if (r && r.conflict && String(r.why).includes("版本号")) {
      versionPairs.push({ shared: r.shared, why: r.why, a: String(all[i].text).slice(0, 45), b: String(all[j].text).slice(0, 45) });
    }
  }
}
console.log("版本号类矛盾: " + versionPairs.length + " 对");
for (const p of versionPairs.slice(0, 6)) {
  console.log("· shared=" + JSON.stringify(p.shared));
  console.log("  " + p.why);
  console.log("  A: " + p.a);
  console.log("  B: " + p.b);
}