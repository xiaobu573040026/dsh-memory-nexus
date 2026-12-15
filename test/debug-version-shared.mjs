import { MemoryStore } from "../lib/core/memory.js";
import { detectConflict } from "../lib/core/conflict.js";

const store = new MemoryStore("C:/Users/SGY666/.dsh/omnimem/toolbox");
store.reload();
const all = store.live();

const A = all.find((m) => m.text.includes('继续寻找VScode代码插件'));
const B = all.find((m) => m.text.includes('结论：OPS 不需要保留'));
const r = detectConflict(A.text, B.text);
console.log("shared: " + JSON.stringify(r && r.shared));
console.log("why: " + (r && r.why));
console.log("numbersA: " + JSON.stringify(r && r.numbersA));
console.log("numbersB: " + JSON.stringify(r && r.numbersB));