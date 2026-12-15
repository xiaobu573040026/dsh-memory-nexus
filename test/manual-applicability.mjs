
import { applicabilityScore, describeApplicability } from "../lib/core/applicability.js";

const cases = [
  { applies: { topic: ["代码", "部署"] }, q: "怎么改这个插件的代码", note: "应全命中" },
  { applies: { topic: ["代码", "部署"] }, q: "晚饭吃什么好", note: "应不命中 → 降到 0.7" },
  { applies: { topic: ["代码"], target: ["前端"] }, q: "改一下代码的前端样式", note: "应 2/2 命中" },
  { applies: { topic: ["代码"], target: ["前端"] }, q: "改一下代码", note: "应 1/2 → 0.85" },
  { applies: null, q: "任何查询", note: "无声明 → 1.0" },
  { applies: {}, q: "任何查询", note: "空声明 → 1.0" },
];
for (const c of cases) {
  const a = applicabilityScore(c.applies, c.q);
  console.log("「" + c.q.slice(0, 18) + "」".padEnd(3) + " → score=" + String(a.score).padEnd(6) + " (" + a.matched + "/" + a.total + ")  " + (describeApplicability(a) ?? "无条件适用") + "   [" + c.note + "]");
}
