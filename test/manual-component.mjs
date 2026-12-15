
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { buildComponents, groupByComponent, componentStats } from "../lib/core/component.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-comp-"));
const store = new MemoryStore(dir);

// 造 3 条讲同一件事的记忆（相连） + 3 条无关
const a = store.save({ text: "用户要求所有产物必须落在项目根目录之内", kind: "rule", trust: "stated", scope: "global" });
const b = store.save({ text: "产物目录必须是项目根，不能是桌面或临时目录", kind: "rule", trust: "stated", scope: "global" });
const c = store.save({ text: "交付包也要放项目根，不要写到用户主目录", kind: "rule", trust: "stated", scope: "global" });
store.link(a.memory.id, b.memory.id, "related", 0.8);
store.link(b.memory.id, c.memory.id, "related", 0.8);

store.save({ text: "部署目标是阿里云 cn-hangzhou 集群", kind: "fact", trust: "stated", scope: "global" });
store.save({ text: "bge-m3 返回 1024 维向量", kind: "fact", trust: "stated", scope: "global" });
store.save({ text: "用户偏好中文回答", kind: "preference", trust: "stated", scope: "global" });

const live = store.live();
const edges = store.edgeList ?? store.edges ?? [];
console.log("记忆 " + live.length + " 条，边 " + edges.length + " 条");

const comp = buildComponents(live, edges);
console.log("组件统计:", JSON.stringify(componentStats(comp)));

// 造 hits：三条同组记忆分数都很高
const hits = [
  { id: a.memory.id, score: 2.0, text: a.memory.text },
  { id: b.memory.id, score: 1.9, text: b.memory.text },
  { id: c.memory.id, score: 1.8, text: c.memory.text },
  { id: live.find((m) => m.text.includes("阿里云")).id, score: 1.2, text: "部署目标是阿里云 cn-hangzhou 集群" },
];
const g = groupByComponent(hits, comp, { maxGroups: 4 });
console.log("\n分组后代表数: " + g.representatives.length + "（原始 " + hits.length + " 条）");
console.log("被合并掉: " + g.mergedAway + " 条");
for (const r of g.representatives) {
  console.log("  [" + r.score.toFixed(2) + "] " + r.text.slice(0, 30) + (r.sameGroup.length ? "  （同组还有 " + r.sameGroup.length + " 条）" : ""));
}

fs.rmSync(dir, { recursive: true, force: true });
