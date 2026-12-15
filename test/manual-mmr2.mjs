
import { mmrSelect, textSim } from "../lib/core/fusion.js";

console.log("--- 先看相似度到底多少 ---");
const pairs = [
  ["用户要求所有产物必须落在项目根目录之内，禁止写到桌面", "用户要求所有产物必须落在项目根目录之内，禁止写到临时目录"],
  ["用户要求 DSH 插件支持上下文无限化", "用户要求 DSH 插件支持上下文无限化、上下文满后自动恢复"],
];
for (const [a, b] of pairs) console.log("  sim=" + textSim(a, b).toFixed(3));

console.log("\n--- 真重复用例 ---");
const items = [
  { id: "m1", rel: 2.00, text: "用户要求所有产物必须落在项目根目录之内，禁止写到桌面" },
  { id: "m2", rel: 1.98, text: "用户要求所有产物必须落在项目根目录之内，禁止写到临时目录" },  // 几乎同一句
  { id: "m3", rel: 1.20, text: "部署目标是阿里云 cn-hangzhou 集群" },
  { id: "m4", rel: 1.10, text: "用户偏好中文回答，代码注释也要中文" },
];
console.log("纯相关性 top3:", items.slice().sort((a,b)=>b.rel-a.rel).slice(0,3).map(x=>x.id).join(","));
for (const lam of [1.0, 0.7, 0.5, 0.3]) {
  const picked = mmrSelect(items, { lambda: lam, cap: 3 }).map((x) => x.id);
  console.log("MMR λ=" + lam.toFixed(1) + " top3: " + picked.join(",") + (picked.includes("m3") ? "  ← 已把重复的 m2 换成 m3" : ""));
}
