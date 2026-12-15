import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-strict6-"));
const store = new MemoryStore(dir);

const saved = store.save({
  text: "改源码文件必须走编辑器语义层禁止用 sed",
  kind: "rule", scope: "global",
  appliesWhen: { topic: ["代码"], target: ["源码文件"] },
});
const memId = saved.memory.id;

const fakeRecall = { query: "", hits: [{ id: memId, score: 1, text: "" }], candidates: 1 };

const base = { inject: { enabled: true, maxChars: 1800 } };
const strict = { inject: { enabled: true, maxChars: 1800, appliesWhenStrict: true } };

// q1 只含「代码」；q2 同时含「源码文件」和「代码」
const q1 = "这段代码怎么优化";
const q2 = "改源码文件的代码规范是什么";

console.log("记忆声明: topic=代码 + target=源码文件");
console.log("期望：宽松两条都注入；严格只注入 q2");
console.log("");
for (const [label, cfg] of [["宽松(默认)", base], ["严格", strict]]) {
  console.log(label + ":");
  for (const q of [q1, q2]) {
    const r = await composeInjection({ recallResult: fakeRecall, store, config: cfg, query: q });
    const has = String(r.text).includes("编辑器语义层");
    console.log("  「" + q + "」→ 注入: " + has);
  }
}
fs.rmSync(dir, { recursive: true, force: true });