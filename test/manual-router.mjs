
import { routeQuery, describeRoute } from "../lib/core/router.js";

const qs = [
  "prompt_too_long 100001 怎么解决",
  "C:\\Users\\SGY666\\.dsh\\omnimem 在哪",
  "v2.1.0 改了什么",
  "bge-m3",
  "记忆",
  "上次那个部署的事情是怎么定的来着我想不起来了",
  "100001",
  "怎么让对话不卡",
];
for (const q of qs) {
  const r = routeQuery(q);
  console.log("「" + q.slice(0, 28) + "」".padEnd(4) + " → " + describeRoute(r));
}
