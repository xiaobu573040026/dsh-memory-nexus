import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-strict5-"));
const store = new MemoryStore(dir);

const saved = store.save({
  text: "改源码文件必须走编辑器语义层禁止用 sed",
  kind: "rule", scope: "global",
  appliesWhen: { topic: ["代码"], target: ["源码文件"] },
});
const memId = saved.memory.id;

// 手动构造 recallResult，绕过 recall 的词面过滤
const fakeRecall = (id) => ({
  query: "",
  hits: [{ id, score: 1, text: "" }],
  candidates: 1,
});

const base = { inject: { enabled: true, maxChars: 1800 } };
const strict = { inject: { enabled: true, maxChars: 1800, appliesWhenStrict: true } };

const q1 = "这段代码怎么优化";              // 只命中 topic
const q2 = "改源码文件时应该注意什么";      // 两个都命中

console.log("记忆声明: topic=代码 + target=源码文件");
console.log("（手动塞 recallResult，绕过 recall 的词面过滤）");
console.log("");
for (const [label, cfg] of [["宽松(默认)", base], ["严格", strict]]) {
  console.log(label + ":");
  for (const q of [q1, q2]) {
    const r = await composeInjection({ recallResult: fakeRecall(memId), store, config: cfg, query: q });
    const has = String(r.text).includes("编辑器语义层");
    console.log("  「" + q + "」→ 注入: " + has + " (" + r.chars + " 字)");
  }
}
fs.rmSync(dir, { recursive: true, force: true });