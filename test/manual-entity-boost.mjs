
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { buildVectorScores } from "../lib/core/embed.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");
const config = normalizeConfig({});
const dataDir = resolveDataDir(config, PKG_ROOT);
const store = new MemoryStore(dataDir);
const live = store.live();
console.log("库 " + live.length + " 条\n");

// 这组查询专测「实体唯一性」——向量在这里给的是均匀分，实体能给清晰区分
const queries = [
  "prompt_too_long 100001 怎么解决",
  "bge-m3 多少维",
  "C:\\Users\\SGY666\\.dsh 在哪",
];

for (const q of queries) {
  const vr = await buildVectorScores(dataDir, q, live, {});
  const mk = (ew) => recall(store, q, { limit: 3, config, vectorScores: vr.scores, vectorWeight: config.recall.vectorWeight, entityWeight: ew });
  const off = mk(0);
  const on = mk(config.recall.entityWeight);
  console.log("=== 「" + q + "」");
  console.log("  无 entity : " + (off.hits.length ? off.hits.map((h) => h.score.toFixed(2) + "(v" + (h.vecSim ?? 0).toFixed(2) + ") " + h.text.slice(0, 26)).join(" | ") : "0 条"));
  console.log("  有 entity : " + (on.hits.length ? on.hits.map((h) => h.score.toFixed(2) + "(v" + (h.vecSim ?? 0).toFixed(2) + "/e" + (h.entOverlap ?? 0).toFixed(2) + ") " + h.text.slice(0, 24)).join(" | ") : "0 条"));
  console.log("");
}
