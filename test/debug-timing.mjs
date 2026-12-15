import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-t2-"));
const store = new MemoryStore(dir);
const filler = "这是一条用于测量注入预算的记忆条目内容需要足够长才能触发预算上限";

let t = Date.now();
for (let i = 0; i < 10; i += 1) {
  store.save({ text: "约定" + i + "：" + filler.repeat(6), kind: "rule", trust: "stated", scope: "global", pinned: true, skipDedup: true });
  console.log("  save " + i + " 累计 " + (Date.now() - t) + "ms");
}
console.log("写入 10 条总耗时 " + (Date.now() - t) + "ms");

t = Date.now();
const r1 = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 1800, maxPinnedItems: 10 } }, query: "约定" });
console.log("compose(maxChars=1800) chars=" + r1.chars + " 耗时 " + (Date.now() - t) + "ms");

t = Date.now();
const r2 = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 200, maxPinnedItems: 10 } }, query: "约定" });
console.log("compose(maxChars=200)  chars=" + r2.chars + " dropped=" + r2.dropped + " 耗时 " + (Date.now() - t) + "ms");
fs.rmSync(dir, { recursive: true, force: true });