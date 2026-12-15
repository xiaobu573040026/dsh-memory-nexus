import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { readProfile } from "../lib/core/distill.js";
import { recall } from "../lib/core/retrieve.js";

const base = normalizeConfig({});
const dataDir = resolveDataDir(base, process.cwd());
const store = new MemoryStore(dataDir);

const queries = ["插件还缺什么", "晚饭吃什么", "上下文窗口多大", "prompt_too_long 100001 怎么解决"];
console.log("minCoverage 对比（候选数 / 注入条数 / 字数）：");
for (const mc of [0, 0.3, 0.5]) {
  const cfg = normalizeConfig({ recall: { minCoverage: mc } });
  const row = [];
  for (const q of queries) {
    const rr = recall(store, q, { limit: cfg.inject.maxItems, config: cfg });
    const pack = composeInjection({ recallResult: rr, store, profile: readProfile(dataDir), config: cfg, query: q });
    row.push(q.slice(0, 12) + "→" + (rr.hits || []).length + "/" + pack.items.length + "/" + pack.chars);
  }
  console.log("  mc=" + mc + "  " + row.join("  "));
}