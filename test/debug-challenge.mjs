import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { composeInjection } from "../lib/core/policy.js";

function fresh() { const d = fs.mkdtempSync(path.join(os.tmpdir(), "nx-dbg-")); return { d, s: new MemoryStore(d) }; }
const CFG = { context: { windowTokens: 1000000 }, inject: { enabled: true, maxChars: 4000, budgetRatio: 0.0025, relFilterRatio: 0.1 }, recall: {} };

/* --- 场景2 调试 --- */
{
  const { d, s } = fresh();
  const oldM = s.save({ text: "结论：上下文窗口是 100000", kind: "fact", trust: "stated", scope: "global" });
  const newM = s.save({ text: "结论：上下文窗口实测是 1000000（上游 limit.context）", kind: "fact", trust: "verified", scope: "global", evidence: ["gateway models"] });
  s.link(newM.memory.id, oldM.memory.id, "supersedes", 0.9);
  s.update(oldM.memory.id, { supersededBy: newM.memory.id, expiresAt: new Date().toISOString() });
  console.log("=== 场景2 ===");
  console.log("live 条数:", s.live().length, "（旧条应被排除）");
  const rr = recall(s, "上下文窗口多大", { limit: 6, config: {} });
  console.log("recall 候选:", rr.candidates, "命中:", rr.hits.length);
  for (const h of rr.hits) console.log("  " + h.score.toFixed(2) + "  " + String(h.text).slice(0, 40));
  const inj = await composeInjection({ store: s, recallResult: rr, config: CFG });
  console.log("注入长度:", String(inj.text || "").length);
  console.log("注入内容:", JSON.stringify(String(inj.text || "").slice(0, 300)));
  fs.rmSync(d, { recursive: true, force: true });
}

/* --- 场景3 调试 --- */
{
  const { d, s } = fresh();
  s.save({ text: "用户偏好：代码注释一律用中文", kind: "preference", trust: "stated", scope: "global", pinned: true, appliesWhen: { topic: ["代码", "注释"] } });
  console.log("");
  console.log("=== 场景3 ===");
  const rr1 = recall(s, "帮我写一封英文商务邮件给客户", { limit: 6, config: {} });
  console.log("写邮件 query 召回:", rr1.hits.length, "条");
  for (const h of rr1.hits) console.log("  score=" + h.score.toFixed(2) + " app=" + JSON.stringify(h.applicability || null) + "  " + String(h.text).slice(0, 30));
  const inj = await composeInjection({ store: s, recallResult: rr1, config: CFG });
  console.log("注入里含「代码注释」:", String(inj.text || "").indexOf("代码注释") >= 0);
  console.log("注入内容:", JSON.stringify(String(inj.text || "").slice(0, 260)));
  fs.rmSync(d, { recursive: true, force: true });
}

/* --- 场景5 调试 --- */
{
  const { d, s } = fresh();
  const now = Date.now();
  s.save({ text: "部署目标是阿里云 cn-hangzhou，用 k8s 编排", kind: "fact", trust: "stated", scope: "global", createdAt: new Date(now - 3600000).toISOString() });
  s.save({ text: "副本数 3 个，按 CPU 水位自动扩", kind: "fact", trust: "stated", scope: "global", createdAt: new Date(now - 3540000).toISOString() });
  s.save({ text: "数据库用 PostgreSQL 16，连接池 20", kind: "fact", trust: "stated", scope: "global", createdAt: new Date(now - 3480000).toISOString() });
  console.log("");
  console.log("=== 场景5 ===");
  const rr = recall(s, "副本数设几个", { limit: 4, config: {} });
  console.log("召回:", rr.hits.length, "条");
  for (const h of rr.hits) console.log("  " + h.score.toFixed(2) + "  " + String(h.text).slice(0, 36));
  console.log("（若只有副本数那条，说明 locality 没把同窗带进来）");
  fs.rmSync(d, { recursive: true, force: true });
}