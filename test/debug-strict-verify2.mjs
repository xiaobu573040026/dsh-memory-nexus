import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import { recall } from "../lib/core/retrieve.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-strict2-"));
const store = new MemoryStore(dir);

store.save({ text: "改源码只能走编辑器语义层禁止用 sed", kind: "rule", scope: "global", appliesWhen: { topic: ["代码"] } });
store.save({ text: "所有产物必须落在项目根目录之内", kind: "rule", scope: "global" });

const cfg = { inject: { enabled: true, maxChars: 1800 }, recall: { minCoverage: 0, vectorEnabled: false } };

for (const q of ["帮我改一下这个函数的实现", "帮我写一封英文邮件给客户"]) {
  const rr = recall(store, q, { limit: 6, config: cfg });
  const r = await composeInjection({ recallResult: rr, store, config: cfg, query: q });
  const hasCond = String(r.text).includes("编辑器语义层");
  const hasUncond = String(r.text).includes("产物必须落在");
  console.log("query: " + q);
  console.log("  候选 " + (rr.hits || []).length + " → 条件记忆注入: " + hasCond + " · 无条件记忆注入: " + hasUncond + " · " + r.chars + " 字");
}
fs.rmSync(dir, { recursive: true, force: true });