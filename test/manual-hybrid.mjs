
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

// 刻意选「词面几乎不重叠」的查询 —— 这才是向量检索唯一能赢的场景
const queries = [
  "界面难看死了",          // 库里：「UI 采用现代惊艳风格，配色要出彩，不要偏灰色调」
  "它怎么记得住以前的事",  // 库里：「跨项目、跨会话、跨平台记忆」
  "我要它能自己顶住不会崩", // 库里：「上下文无限化、上下文满后自动恢复」
];

for (const q of queries) {
  const plain = recall(store, q, { limit: 3, config });
  const vr = await buildVectorScores(dataDir, q, live, {});
  const hybrid = vr.scores
    ? recall(store, q, { limit: 3, config, vectorScores: vr.scores, vectorWeight: config.recall.vectorWeight })
    : null;

  console.log("=== 「" + q + "」");
  console.log("  BM25 : " + (plain.hits.length ? plain.hits.map((h) => h.score.toFixed(2) + " " + h.text.slice(0, 30)).join(" | ") : "0 条"));
  if (hybrid) {
    console.log("  混合 : " + (hybrid.hits.length ? hybrid.hits.map((h) => h.score.toFixed(2) + "(v" + (h.vecSim ?? 0).toFixed(2) + ") " + h.text.slice(0, 26)).join(" | ") : "0 条"));
  } else {
    console.log("  混合 : 不可用 " + vr.error);
  }
  console.log("");
}
