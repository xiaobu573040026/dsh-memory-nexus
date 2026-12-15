import { MemoryStore, makeMemory } from "../lib/core/memory.js";

// 直接测 makeMemory 的推断
const cases = [
  { kind: "rule", expect: true },
  { kind: "decision", expect: true },
  { kind: "fact", expect: false },
  { kind: "fact", explicit: true, expect: true },
  { kind: "rule", explicit: false, expect: false },
];
let ok = 0;
for (const c of cases) {
  const m = makeMemory({ text: "测试正文内容足够长", kind: c.kind, decisionCritical: c.explicit });
  const pass = m.decisionCritical === c.expect;
  if (pass) ok += 1;
  console.log((pass ? "✓" : "✗") + " kind=" + c.kind.padEnd(9) + " explicit=" + String(c.explicit).padEnd(9) + " → decisionCritical=" + m.decisionCritical + " (期望 " + c.expect + ")");
}
console.log("通过 " + ok + "/" + cases.length);