import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import { recall } from "../lib/core/retrieve.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-strict4-"));
const store = new MemoryStore(dir);

// 两个维度都声明：只在「改源码文件」时适用
store.save({
  text: "改源码文件必须走编辑器语义层禁止用 sed",
  kind: "rule", scope: "global",
  appliesWhen: { topic: ["代码"], target: ["源码文件"] },
});

const base = { inject: { enabled: true, maxChars: 1800 }, recall: { minCoverage: 0, vectorEnabled: false } };
const strict = { inject: { enabled: true, maxChars: 1800, appliesWhenStrict: true }, recall: { minCoverage: 0, vectorEnabled: false } };

// q1 只命中 topic（代码），不命中 target（源码文件）
const q1 = "这段代码怎么优化";
// q2 两个都命中
const q2 = "改源码文件时应该注意什么";

console.log("记忆声明: topic=代码 + target=源码文件");
console.log("");
for (const [label, cfg] of [["宽松(默认)", base], ["严格", strict]]) {
  console.log(label + ":");
  for (const q of [q1, q2]) {
    const rr = recall(store, q, { limit: 6, config: cfg });
    const r = await composeInjection({ recallResult: rr, store, config: cfg, query: q });
    const has = String(r.text).includes("编辑器语义层");
    console.log("  「" + q + "」→ 注入: " + has + " (" + r.chars + " 字)");
  }
}
fs.rmSync(dir, { recursive: true, force: true });