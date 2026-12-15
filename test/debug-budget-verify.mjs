import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

const t0 = Date.now();
const watchdog = setTimeout(() => { console.error("WATCHDOG 40s @ " + stage); process.exit(9); }, 40000);
let stage = "init";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-t4-"));
const store = new MemoryStore(dir);
const filler = "这是一条用于测量注入预算的记忆条目内容需要足够长才能触发预算上限";
for (let i = 0; i < 10; i += 1) {
  store.save({ text: "约定" + i + "：" + filler.repeat(10), kind: "rule", trust: "stated", scope: "global", pinned: true, skipDedup: true });
}
const totalChars = store.live().reduce((a, m) => a + String(m.text).length, 0);
console.error("库内 " + store.live().length + " 条，总字符 " + totalChars);

const cases = ["1M", "32K"].map((w) => ({ w, win: w === "1M" ? 1000000 : 32000 }));
for (const c of cases) {
  stage = "compose " + c.w;
  const r = await composeInjection({ store, config: { context: { windowTokens: c.win }, inject: { enabled: true, maxChars: 1800, budgetRatio: 0.0025, maxPinnedItems: 6 } }, query: "约定" });
  const expect = Math.min(1800, Math.max(800, Math.min(4000, Math.round(c.win * 0.0025 * 1.6))));
  console.log(c.w.padEnd(4) + " → chars=" + String(r.chars).padStart(5) + "  期望预算=" + expect + "  dropped=" + r.dropped + "  耗时=" + (Date.now() - t0) + "ms");
}

stage = "compose tiny";
const rt = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 200, maxPinnedItems: 6 } }, query: "约定" });
console.log("200  → chars=" + String(rt.chars).padStart(5) + "  dropped=" + rt.dropped + "  （裁剪是否工作）");

clearTimeout(watchdog);
fs.rmSync(dir, { recursive: true, force: true });