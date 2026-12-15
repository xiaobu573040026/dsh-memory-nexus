
import { extractCandidates } from "../lib/core/distill.js";
const cases = [
  "必须回答：1. 图 schema：节点类型（Entity/Episode/Community 等）",
  "以后都叫我明哥",
  "所有产物必须落在项目根目录之内，禁止写到桌面或临时目录",
  "必须给出可复现的证据，不能只写结论",
];
for (const c of cases) {
  const r = extractCandidates(c);
  console.log((r.length ? "命中 " : "跳过 ") + c.slice(0, 40) + (r.length ? "  → " + r.map((x) => x.kind + "[" + x.label + "]").join(" | ") : ""));
}
