
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { buildVectorScores } from "../lib/core/embed.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { extractEntities, entityOverlap } from "../lib/core/entity.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");
const config = normalizeConfig({});
const dataDir = resolveDataDir(config, PKG_ROOT);
const store = new MemoryStore(dataDir);
const live = store.live();

// 真正的父子路径：查询 Desktop（父），库内是 Desktop\Note11Tpro\work（子）
const q = "C:\\Users\\SGY666\\Desktop 下面有什么";
console.log("query 实体 =", [...extractEntities(q)].join(", "));
for (const m of live) {
  const o = entityOverlap(extractEntities(q), m.text);
  if (o > 0) console.log("  命中 " + o.toFixed(2) + "  " + m.text.slice(0, 56));
}
console.log("");
const vr = await buildVectorScores(dataDir, q, live, {});
const on = recall(store, q, { limit: 3, config, vectorScores: vr.scores, vectorWeight: config.recall.vectorWeight });
console.log("recall top3:");
for (const h of on.hits) console.log("  " + h.score.toFixed(2) + " (v" + (h.vecSim ?? 0).toFixed(2) + "/e" + (h.entOverlap ?? 0).toFixed(2) + ") " + h.text.slice(0, 48));
