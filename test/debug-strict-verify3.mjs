import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import { recall } from "../lib/core/retrieve.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-strict3-"));
const store = new MemoryStore(dir);

store.save({ text: "改源码的时候只能走编辑器语义层，禁止用 sed", kind: "rule", scope: "global", appliesWhen: { topic: ["代码"] } });

const cfg = { inject: { enabled: true, maxChars: 1800 }, recall: { minCoverage: 0, vectorEnabled: false } };

// query 与记忆词面重叠（但语义是「改源码」）
const q1 = "改源码的时候应该怎么做";
// query 词面也重叠（故意），但语义是「改别的东西」—— 用同样的词看 applies 会不会放行
const q2 = "改源码的规范是什么";

for (const q of [q1, q2]) {
  const rr = recall(store, q, { limit: 6, config: cfg });
  const r = await composeInjection({ recallResult: rr, store, config: cfg, query: q });
  const has = String(r.text).includes("编辑器语义层");
  console.log("query: " + q);
  console.log("  候选 " + (rr.hits || []).length + " → 注入: " + has + " · " + r.chars + " 字");
}

// 关键对照：query 不含「代码」这层语义（用同一个记忆但换话题）
const q3 = "今天天气怎么样";
const rr3 = recall(store, q3, { limit: 6, config: cfg });
const r3 = await composeInjection({ recallResult: rr3, store, config: cfg, query: q3 });
console.log("\nquery: " + q3);
console.log("  候选 " + (rr3.hits || []).length + " → 注入: " + String(r3.text).includes("编辑器语义层") + " · " + r3.chars + " 字");
fs.rmSync(dir, { recursive: true, force: true });