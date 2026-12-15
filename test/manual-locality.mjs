
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { localityBoost, localityStats } from "../lib/core/locality.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-loc-"));
const store = new MemoryStore(dir);

const now = Date.now();
const rows = [
  ["同窗甲：部署目标是阿里云 cn-hangzhou", new Date(now - 3600_000).toISOString()],
  ["同窗乙：用 k8s 编排，副本 3 个", new Date(now - 3600_000 + 60_000).toISOString()],
  ["同窗丙：数据库用 PostgreSQL 16", new Date(now - 3600_000 + 120_000).toISOString()],
  ["孤立的：用户偏好中文回答", new Date(now - 86400_000).toISOString()],
];
for (const [text, at] of rows) {
  store.save({ text, kind: "fact", trust: "stated", scope: "global", createdAt: at, skipDedup: true });
}
const live = store.live();
console.log("记忆 " + live.length + " 条");
console.log("时间桶统计:", JSON.stringify(localityStats(live)));

const boosts = localityBoost(live);
console.log("\n加成（同窗三条应各得 0.08，孤立那条 0）：");
for (const m of live) {
  console.log("  " + String(boosts.get(m.id) ?? 0).padEnd(6) + "  " + String(m.createdAt).slice(11, 19) + "  " + m.text.slice(0, 28));
}

fs.rmSync(dir, { recursive: true, force: true });
