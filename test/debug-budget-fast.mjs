import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-t-"));
const store = new MemoryStore(dir);
const filler = "这是一条用于测量注入预算的记忆条目内容需要足够长才能触发预算上限";
for (let i = 0; i < 30; i += 1) {
  store.save({ text: "约定" + i + "：" + filler.repeat(6), kind: "rule", trust: "stated", scope: "global", pinned: true, skipDedup: true });
}
console.log("库内 " + store.live().length + " 条，总字符 " + store.live().reduce((a,m)=>a+String(m.text).length,0));

const cases = [
  { label: "maxChars=1800（大）", cfg: { inject: { enabled: true, maxChars: 1800, maxPinnedItems: 10 } } },
  { label: "maxChars=200（极小）", cfg: { inject: { enabled: true, maxChars: 200, maxPinnedItems: 10 } } },
  { label: "win=1M budgetRatio", cfg: { context: { windowTokens: 1000000 }, inject: { enabled: true, maxChars: 1800, budgetRatio: 0.0025, maxPinnedItems: 10 } } },
  { label: "win=32K budgetRatio", cfg: { context: { windowTokens: 32000 }, inject: { enabled: true, maxChars: 1800, budgetRatio: 0.0025, maxPinnedItems: 10 } } },
];
for (const c of cases) {
  const t0 = Date.now();
  const r = await composeInjection({ store, config: c.cfg, query: "约定" });
  console.log(c.label.padEnd(24) + " → chars=" + String(r.chars).padStart(5) + " items=" + r.items.length + " dropped=" + r.dropped + " 耗时=" + (Date.now() - t0) + "ms");
}
fs.rmSync(dir, { recursive: true, force: true });