/**
 * appliesWhen 的回归测试（2026-12-13）。
 *
 * 覆盖两个真 bug：
 *   ① recall 命中路径**从不过 applies** —— 声明了 appliesWhen 的记忆只要被召回就照注
 *   ② applies 曾定义在 alwaysPinned 的 if 内部，recall 路径调它报 ReferenceError
 *
 * 判据设计的关键：必须**手动塞 recallResult**。
 * 因为正常走 recall 时，词面不重叠的 query 会在 recall 阶段就被过滤，
 * 根本进不到 applies —— 那样测不到这条路径（我第一版测试就是这么错的）。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-applies-"));
const store = new MemoryStore(dir);

// 两个维度都声明
const saved = store.save({
  text: "改源码文件必须走编辑器语义层禁止用 sed",
  kind: "rule", scope: "global",
  appliesWhen: { topic: ["代码"], target: ["源码文件"] },
});
const memId = saved.memory.id;
const fakeRecall = { query: "", hits: [{ id: memId, score: 1, text: "" }], candidates: 1 };

const base = { inject: { enabled: true, maxChars: 1800 } };
const strict = { inject: { enabled: true, maxChars: 1800, appliesWhenStrict: true } };

const qPartial = "这段代码怎么优化";           // 只命中 topic
const qFull = "改源码文件的代码规范是什么";     // 两个都命中

let pass = 0;
const fails = [];

async function check(name, fn) {
  try { await fn(); pass += 1; }
  catch (e) { fails.push({ name, msg: String(e && e.message ? e.message : e) }); }
}

await check("宽松档：部分命中就注入", async () => {
  const r = await composeInjection({ recallResult: fakeRecall, store, config: base, query: qPartial });
  assert.ok(String(r.text).includes("编辑器语义层"), "部分命中应该注入");
});

await check("宽松档：全部命中就注入", async () => {
  const r = await composeInjection({ recallResult: fakeRecall, store, config: base, query: qFull });
  assert.ok(String(r.text).includes("编辑器语义层"), "全部命中应该注入");
});

await check("严格档：部分命中要丢弃（这是 recall 路径必须过 applies 的证据）", async () => {
  const r = await composeInjection({ recallResult: fakeRecall, store, config: strict, query: qPartial });
  assert.ok(!String(r.text).includes("编辑器语义层"), "严格档下部分命中不该注入 —— 若失败，说明 recall 路径又没走 applies");
});

await check("严格档：全部命中要注入", async () => {
  const r = await composeInjection({ recallResult: fakeRecall, store, config: strict, query: qFull });
  assert.ok(String(r.text).includes("编辑器语义层"), "全部命中应该注入");
});

await check("没声明 appliesWhen 的记忆在严格档下仍注入", async () => {
  const plain = store.save({ text: "所有产物必须落在项目根目录", kind: "rule", scope: "global" });
  const fr = { query: "", hits: [{ id: plain.memory.id, score: 1, text: "" }], candidates: 1 };
  const r = await composeInjection({ recallResult: fr, store, config: strict, query: "随便问问" });
  assert.ok(String(r.text).includes("产物必须落在"), "没声明条件的记忆不该被严格档过滤");
});

fs.rmSync(dir, { recursive: true, force: true });

if (fails.length) {
  console.error("✗ appliesWhen 用例失败 " + fails.length + "/" + (pass + fails.length));
  for (const f of fails) console.error("  · " + f.name + "\n    " + f.msg);
  process.exit(1);
}
console.log("✓ appliesWhen " + pass + "/" + pass + " 全通过（含严格/宽松差异与 recall 路径）");