import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { traceGroup, riskOf } from "../lib/core/trace.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-trace-"));
const store = new MemoryStore(dir);

// 造一组：1 条 verified（安全）+ 2 条 inferred 无证据（高风险）+ 1 条 stale
const a = store.save({ text: "部署脚本在 deploy.sh 里，参数是 --prod", kind: "fact", trust: "verified", evidence: ["deploy.sh:12"], scope: "global" });
const b = store.save({ text: "部署脚本还会自动跑数据库迁移", kind: "fact", trust: "inferred", scope: "global" });
const c = store.save({ text: "部署脚本的迁移步骤可以跳过", kind: "fact", trust: "inferred", scope: "global" });
const d = store.save({ text: "旧的部署流程是手动 scp 上传", kind: "note", trust: "stale", scope: "global" });

// 建关系：b/c/d 都 related 到 a
store.link(b.memory.id, a.memory.id, "related", 0.9);
store.link(c.memory.id, a.memory.id, "related", 0.8);
store.link(d.memory.id, a.memory.id, "related", 0.7);
store.reload();

console.log("单条风险：" + [a, b, c, d].map((x) => x.memory.id.slice(0, 8) + "=" + riskOf(store.get(x.memory.id))).join(" "));

const r = traceGroup(store, a.memory.id, { hops: 2 });
console.log("\n从 verified 那条出发追踪整组：");
console.log("  size=" + r.size + " risky=" + r.riskyCount + " groupRisk=" + r.groupRisk);
console.log("  verdict: " + r.verdict);
for (const row of r.rows) {
  console.log("    " + "  ".repeat(row.depth) + row.id.slice(0, 10) + "  trust=" + row.trust.padEnd(9) + " risk=" + row.risk + "  ev=" + row.evidenceCount + "  " + row.text.slice(0, 40));
}
fs.rmSync(dir, { recursive: true, force: true });