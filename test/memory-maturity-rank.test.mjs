/*
 * 成熟度参与排序（maturity boost，2026-12-17，v1.60.0）。
 *
 * v1.55.0 只做了「可见」（/state + 记忆页）；本轮让它进入 recall 打分：
 *   mature 记忆 +0.05（轻微，不改变「相关优先」的大格局）。
 * 刻意不给 new 扣分 —— new（useCount=0）不代表坏，只是还没被用过。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";

const DAY = 86400000;
const OLD = new Date(Date.now() - 20 * DAY).toISOString();

test("mature 记忆在同等相关度下排在 new 之前（+0.05 加成）", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-mb-"));
  const s = new MemoryStore(dir);
  const base = "alpha beta 集群部署说明";
  const a = s.save({ text: base + "（新）", kind: "fact", trust: "stated", createdAt: OLD }).memory;
  const b = s.save({ text: base + "（熟）", kind: "fact", trust: "stated", createdAt: OLD }).memory;
  /* b 变成 mature：useCount>=3 且 age>=7 天（createdAt=OLD 已 20 天）。 */
  s.update(b.id, { useCount: 3 });
  const out = recall(s, "alpha beta 集群", {});
  const hits = out.hits;
  const ia = hits.findIndex((h) => h.id === a.id);
  const ib = hits.findIndex((h) => h.id === b.id);
  assert.ok(ia >= 0 && ib >= 0, "两条都应在结果里");
  assert.ok(ib < ia, "mature 的应排在 new 之前；实际 b=" + ib + " a=" + ia);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("retrieve.js 引用了 maturityOf（不是只写注释）", () => {
  const src = fs.readFileSync(new URL("../lib/core/retrieve.js", import.meta.url), "utf8");
  assert.ok(/maturityOf/.test(src), "retrieve 应 import + 调用 maturityOf");
  assert.ok(/mature/.test(src), "应出现 mature 加成");
});
