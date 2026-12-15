import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-dbg-"));
const store = new MemoryStore(dir);
const filler = "这是一条用于测量注入预算的记忆条目，内容需要足够长才能触发预算上限，因此重复填充文字以撑大注入块。";
for (let i = 0; i < 200; i += 1) {
  store.save({ text: "约定" + i + "：" + filler.repeat(2), kind: "rule", trust: "stated", scope: "global", pinned: true, skipDedup: true });
}

for (const win of [1000000, 200000, 32000]) {
  const r = await composeInjection({
    store,
    config: { context: { windowTokens: win }, inject: { enabled: true, maxChars: 1800, budgetRatio: 0.0025, maxPinnedItems: 10 }, recall: {} },
    query: "约定",
  });
  console.log("窗口 " + win);
  console.log("  chars=" + r.chars + " text.length=" + String(r.text).length + " items=" + r.items.length + " dropped=" + r.dropped);
  console.log("  forms=" + JSON.stringify(r.forms));
  console.log("  text 前 120: " + JSON.stringify(String(r.text).slice(0, 120)));
}
fs.rmSync(dir, { recursive: true, force: true });