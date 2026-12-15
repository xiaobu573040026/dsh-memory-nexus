import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import { normalizeConfig } from "../lib/core/config.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-dbg3-"));
const store = new MemoryStore(dir);
const filler = "这是一条用于测量注入预算的记忆条目，内容需要足够长才能触发预算上限，因此重复填充文字以撑大注入块。";
for (let i = 0; i < 20; i += 1) {
  store.save({ text: "约定" + i + "：" + filler.repeat(2), kind: "rule", trust: "stated", scope: "global", pinned: true, skipDedup: true });
}
console.log("库内 " + store.live().length + " 条");

const tiny = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 200, maxPinnedItems: 10 } }, query: "约定" });
console.log("A. maxChars=200 → chars=" + tiny.chars + " dropped=" + tiny.dropped);

for (const win of [1000000, 32000]) {
  const r = await composeInjection({ store, config: { context: { windowTokens: win }, inject: { enabled: true, maxChars: 1800, budgetRatio: 0.0025, maxPinnedItems: 10 } }, query: "约定" });
  const expect = Math.min(1800, Math.max(800, Math.min(4000, Math.round(win * 0.0025 * 1.6))));
  console.log("B. win=" + win + " → chars=" + r.chars + " dropped=" + r.dropped + " 期望预算=" + expect);
}

const n = normalizeConfig({ context: { windowTokens: 32000 }, inject: { budgetRatio: 0.0025 } });
console.log("C. normalizeConfig → windowTokens=" + n.context.windowTokens + " budgetRatio=" + n.inject.budgetRatio);
fs.rmSync(dir, { recursive: true, force: true });