import { MemoryStore } from "../lib/core/memory.js";
import { detectConflict } from "../lib/core/conflict.js";

const store = new MemoryStore("C:/Users/SGY666/.dsh/omnimem/toolbox");
store.reload();
const all = store.live();

const A = all.find((m) => m.id === 'm-c07cf0b5f2');
const B = all.find((m) => m.id === 'm-d163140cb7') || all.find((m) => m.id !== 'm-c07cf0b5f2');
console.log("A: " + (A && A.id));
console.log("B: " + (B && B.id));

const r = detectConflict(A.text, B.text);
console.log("\nresult: " + JSON.stringify({ conflict: r && r.conflict, shared: r && r.shared, nA: r && r.numbersA, nB: r && r.numbersB }, null, 1));
console.log("\nwhy: " + (r && r.why));