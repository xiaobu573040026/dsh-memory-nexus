/* 记忆 P1 回归护栏（2026-12-15，audit-memory）。 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";

test("memory：markUsed 不再改 updatedAt（注入过的记忆不该永远新鲜）", function () {
  const src = fs.readFileSync(new URL("../lib/core/memory.js", import.meta.url), "utf8");
  assert.ok(!/lastUsedAt: at[^}]*updatedAt: at/.test(src), "markUsed 又把 updatedAt 写成 now 了");
  assert.ok(/lastUsedAt: at, useCount: \(cur\.useCount \?\? 0\) \+ 1 \}/.test(src), "markUsed 应只写 lastUsedAt/useCount");
});

test("distill：L2 场景去重按场景 tag（不再用 tags.join(\",\") 查 tag）", function () {
  const src = fs.readFileSync(new URL("../lib/core/distill.js", import.meta.url), "utf8");
  assert.ok(!/\.map\(\(m\) => \(m\.tags \?\? \[\]\)\.join\(","\)\)/.test(src), "still using tags.join as a Set key");
  assert.ok(/filter\(\(t\) => t !== "scene"\)/.test(src), "existing 应按场景 tag 建集合（排除 scene 标记）");
});

test("memory：applicabilityScore 真的接进 retrieve 评分（不只是 import）", function () {
  const rt = fs.readFileSync(new URL("../lib/core/retrieve.js", import.meta.url), "utf8");
  assert.ok(/applicabilityScore\(mem\.appliesWhen, query\)/.test(rt), "retrieve 没调用 applicabilityScore");
  const pol = fs.readFileSync(new URL("../lib/core/policy.js", import.meta.url), "utf8");
  assert.ok(/返宽档 = 不匹配降权 30%/.test(pol) || /宽松档 = 不匹配降权 30%/.test(pol), "policy 宽松档应放行（降权不丢弃）");
});

test("行为级：markUsed 不改 updatedAt、写 lastUsedAt/useCount", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-mu-"));
  const store = new MemoryStore(dir);
  const saved = store.save({ text: "行为级 markUsed 测试", kind: "fact", trust: "stated" });
  const id = saved.memory.id;
  const before = store.get(id).updatedAt;
  store.markUsed([id]);
  const after = store.get(id);
  assert.equal(after.updatedAt, before, "markUsed 不应改 updatedAt");
  assert.ok(after.lastUsedAt, "应写 lastUsedAt");
  assert.equal(after.useCount, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("行为级：appliesWhen 不匹配仍被 recall 返回且分数更低", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-ap-"));
  const store = new MemoryStore(dir);
  store.save({ text: "alpha banana 集群部署说明", kind: "fact", trust: "stated" });
  store.save({ text: "alpha banana 集群部署说明（带适用条件）", kind: "fact", trust: "stated", appliesWhen: { topic: ["代码"] } });
  const out = recall(store, "alpha banana 集群", {});
  assert.equal(out.hits.length, 2, "appliesWhen 不匹配的记忆不应被丢弃");
  const plain = out.hits.find((h) => String(h.text).indexOf("带适用条件") < 0);
  const cond = out.hits.find((h) => String(h.text).indexOf("带适用条件") >= 0);
  assert.ok(plain && cond, "应能找到两条");
  assert.ok(cond.score < plain.score, "不匹配的应当被降权");
  fs.rmSync(dir, { recursive: true, force: true });
});
