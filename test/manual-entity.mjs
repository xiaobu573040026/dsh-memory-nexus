
import { extractEntities, entityOverlap } from "../lib/core/entity.js";
const cases = [
  "用户的 DSH 插件全部 link 安装在 C:\\Users\\SGY666\\Desktop\\Note11Tpro\\work 下",
  "DSH 报 400 prompt_too_long：prompt is too long: 100001 tokens > 100000 maximum",
  "用户要求把DSH 插件工具箱面板从偏灰配色改为现代风格",
  "bge-m3 返回 1024 维向量，缓存 embeddings.jsonl 289 KB",
];
for (const c of cases) {
  console.log("[" + [...extractEntities(c)].join(", ") + "]");
  console.log("  ← " + c.slice(0, 60));
}
const q = "prompt_too_long 100001 怎么解决";
console.log("\nquery 实体与其命中情况（query=" + q + "）:");
for (const c of cases) {
  console.log("  " + entityOverlap(extractEntities(q), c).toFixed(2) + "  " + c.slice(0, 44));
}
