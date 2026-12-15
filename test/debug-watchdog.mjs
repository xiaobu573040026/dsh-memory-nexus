import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let stage = "import";
const t0 = Date.now();
const watchdog = setTimeout(() => {
  console.error("WATCHDOG: 30 秒未完成，卡在阶段「" + stage + "」，已耗时 " + (Date.now() - t0) + "ms");
  process.exit(9);
}, 30000);

const { MemoryStore } = await import("../lib/core/memory.js");
const { composeInjection } = await import("../lib/core/policy.js");
console.error("imports ok " + (Date.now() - t0) + "ms");

stage = "new store";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-t3-"));
const store = new MemoryStore(dir);
console.error("store ok " + (Date.now() - t0) + "ms");

stage = "live()";
const live0 = store.live();
console.error("live ok count=" + live0.length + " " + (Date.now() - t0) + "ms");

stage = "save";
const filler = "这是一条用于测量注入预算的记忆条目内容需要足够长才能触发预算上限";
for (let i = 0; i < 5; i += 1) {
  store.save({ text: "约定" + i + "：" + filler.repeat(6), kind: "rule", trust: "stated", scope: "global", pinned: true, skipDedup: true });
  console.error("  saved " + i + " " + (Date.now() - t0) + "ms");
}

stage = "compose";
const r = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 1800, maxPinnedItems: 5 } }, query: "约定" });
console.log("RESULT chars=" + r.chars + " items=" + r.items.length + " total=" + (Date.now() - t0) + "ms");
clearTimeout(watchdog);
fs.rmSync(dir, { recursive: true, force: true });