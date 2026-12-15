import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-strict-"));
const store = new MemoryStore(dir);

// 一条只在 topic=代码 时适用的记忆（不 pinned）
store.save({ text: "改源码只能走编辑器语义层", kind: "rule", scope: "global", appliesWhen: { topic: ["代码"] } });
// 一条无条件的
store.save({ text: "所有产物必须落在项目根目录", kind: "rule", scope: "global" });

const q1 = "帮我改一下这个函数的实现";
const q2 = "帮我写一封英文邮件给客户";

for (const q of [q1, q2]) {
  const r = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 1800 } }, query: q });
  const hasCond = String(r.text).includes("编辑器语义层");
  const hasUncond = String(r.text).includes("产物必须落在");
  console.log("query: " + q);
  console.log("  条件记忆注入: " + hasCond + " · 无条件记忆注入: " + hasUncond + " · 共 " + r.chars + " 字");
}
fs.rmSync(dir, { recursive: true, force: true });