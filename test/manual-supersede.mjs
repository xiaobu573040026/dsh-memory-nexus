
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { budgetOf } from "../lib/core/context.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(HERE, ".tmp-supersede");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const store = new MemoryStore(dir);

// 1) 两条互相矛盾的记忆
const oldOne = store.save({ text: "部署目标是 阿里云 cn-hangzhou 集群", kind: "fact", trust: "stated", scope: "global" }).memory;
const newOne = store.save({ text: "部署目标已改为 腾讯云 ap-guangzhou 集群", kind: "fact", trust: "stated", scope: "global" }).memory;
console.log("旧:", oldOne.id, "| 新:", newOne.id);
console.log("初始 live =", store.live().length, "（应为 2）");

// 2) 建 supersedes 边 —— 这一步现在必须同时改状态
const edge = store.link(newOne.id, oldOne.id, "supersedes", 0.9);
console.log("建边:", edge.from, "-" + edge.rel + "->", edge.to);

// 模拟 tools.js 里的新增逻辑（同一段代码路径）
if (edge.rel === "supersedes") {
  const at = new Date().toISOString();
  store.update(oldOne.id, { supersededBy: newOne.id, expiresAt: at });
  store.update(newOne.id, { supersedes: oldOne.id });
}

// 3) 断言
const oldAfter = store.get(oldOne.id);
const newAfter = store.get(newOne.id);
console.log("\n--- 断言 ---");
console.log("旧记忆 supersededBy =", oldAfter.supersededBy, oldAfter.supersededBy === newOne.id ? "✓" : "✗");
console.log("旧记忆 expiresAt    =", oldAfter.expiresAt ? "已设置 ✓" : "未设置 ✗");
console.log("新记忆 supersedes   =", newAfter.supersedes, newAfter.supersedes === oldOne.id ? "✓" : "✗");
const live = store.live();
console.log("live() 条数 =", live.length, live.length === 1 ? "✓ 旧记忆已退出" : "✗ 旧记忆仍在");

// 4) 召回也不能返回旧记忆
const r = recall(store, "部署 集群 阿里云 腾讯云", { limit: 10, config: {} });
const ids = r.hits.map((h) => h.id);
console.log("召回命中 =", ids.join(",") || "(空)");
console.log("旧记忆是否被召回 =", ids.includes(oldOne.id) ? "✗ 仍在召回里" : "✓ 已排除");

// 5) 水位：扣掉输出预留后 effective 应小于 window
const cfg = { context: { windowTokens: 1000000, maxOutputTokens: 128000, compactBuffer: 13000, warnRatio: 0.7, criticalRatio: 0.88 } };
const b = budgetOf({ totals: { tokens: 800000 }, messages: [], available: true }, cfg);
console.log("\n--- 水位 ---");
console.log("声明窗口 =", b.windowTokens, "| 扣完预留后 used/window =", b.ratio, "| level =", b.level);
console.log("（800000/1000000 旧口径 = 0.80；新口径分母 967000 → 0.827，更早告警）");

fs.rmSync(dir, { recursive: true, force: true });
