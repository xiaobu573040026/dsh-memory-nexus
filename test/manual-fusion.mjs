
import { rrfFuse, mmrSelect, textSim } from "../lib/core/fusion.js";

console.log("--- RRF ---");
const bm25 = ["a", "b", "c", "d"];
const vec  = ["c", "a", "e", "b"];
const fused = rrfFuse([bm25, vec], { k: 60 });
const ranked = [...fused.entries()].sort((x, y) => y[1] - x[1]);
console.log("BM25 排名:", bm25.join(","));
console.log("向量 排名:", vec.join(","));
console.log("融合:", ranked.map(([id, s]) => id + "=" + s.toFixed(4)).join("  "));
console.log("（c 两边都靠前 → 融合第一，这是 RRF 的预期行为）");

console.log("\n--- 文本相似度 ---");
const pairs = [
  ["用户要求插件支持上下文无限化", "用户要求插件支持上下文无限化"],
  ["用户要求插件支持上下文无限化", "用户要求插件支持跨项目记忆"],
  ["用户要求插件支持上下文无限化", "部署目标是阿里云集群"],
];
for (const [a, b] of pairs) console.log("  " + textSim(a, b).toFixed(3) + "  " + a.slice(0, 18) + " vs " + b.slice(0, 18));

console.log("\n--- MMR 去冗余 ---");
const items = [
  { id: "m1", rel: 2.0, text: "用户要求插件支持上下文无限化、上下文满后自动恢复" },
  { id: "m2", rel: 1.95, text: "用户要求插件支持上下文无限化与自动恢复能力" },
  { id: "m3", rel: 1.10, text: "部署目标是阿里云 cn-hangzhou 集群" },
  { id: "m4", rel: 1.05, text: "用户偏好中文回答，代码注释也要中文" },
  { id: "m5", rel: 0.90, text: "bge-m3 返回 1024 维向量" },
];
const pure = items.slice().sort((a, b) => b.rel - a.rel).slice(0, 3).map((x) => x.id);
const mmr3 = mmrSelect(items, { lambda: 0.7, cap: 3 }).map((x) => x.id);
console.log("纯相关性 top3:", pure.join(","), "（m1 m2 几乎重复）");
console.log("MMR λ=0.7 top3:", mmr3.join(","), "（应该把 m2 换成别的话题）");
console.log("MMR λ=1.0 top3:", mmrSelect(items, { lambda: 1, cap: 3 }).map((x) => x.id).join(","), "（退化=纯相关性）");
