import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { readProfile } from "../lib/core/distill.js";
import { recall } from "../lib/core/retrieve.js";

const cfg = normalizeConfig({});
const dataDir = resolveDataDir(cfg, process.cwd());
const store = new MemoryStore(dataDir);
console.log("maxPinnedItems=" + cfg.inject.maxPinnedItems + " maxItems=" + cfg.inject.maxItems);

for (const q of ["插件还缺什么", "晚饭吃什么"]) {
  const rr = recall(store, q, { limit: cfg.inject.maxItems, config: cfg });
  const pack = composeInjection({ recallResult: rr, store, profile: readProfile(dataDir), config: cfg, query: q });
  const bySource = {};
  for (const it of pack.items) bySource[it.source] = (bySource[it.source] || 0) + 1;
  console.log("\n「" + q + "」→ " + pack.items.length + " 条 · " + pack.chars + " 字");
  console.log("  来源分布: " + JSON.stringify(bySource));
  for (const it of pack.items) console.log("    " + String(it.source).padEnd(8) + " " + String(it.kind).padEnd(10) + " " + it.chars + " 字  " + it.id);
}