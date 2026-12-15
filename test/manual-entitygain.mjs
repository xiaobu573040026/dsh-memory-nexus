
import { entityGain, extractEntities } from "../lib/core/entity.js";

console.log("=== 有实体的 query（指标有效）===");
const q1 = "prompt_too_long 100001 怎么解决";
const qe1 = extractEntities(q1);
console.log("query 实体:", [...qe1].join(", "));
const cases1 = [
  ["高增益", "DSH 报 400 prompt_too_long: 100001 tokens > 100000 maximum，根因是 windowTokens 被设成 100000"],
  ["低增益", "prompt_too_long 是上下文超限的意思"],
  ["无关", "部署目标是阿里云 cn-hangzhou 集群"],
];
for (const [n, t] of cases1) {
  const g = entityGain(t, qe1);
  console.log("  " + n + " → gain=" + g.gain + "（新 " + g.fresh + "/" + g.total + "）" + (g.freshList.length ? " " + g.freshList.slice(0, 2).join(" ") : ""));
}

console.log("\n=== 纯中文 query（指标退化）===");
const q2 = "怎么改源码";
const qe2 = extractEntities(q2);
console.log("query 实体:", qe2.size, "个 → 所有记忆 gain 都=1，指标无区分度");
