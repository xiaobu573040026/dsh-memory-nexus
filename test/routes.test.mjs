/*
 * 全路由审查（2026-12-14 加）。
 *
 * 为什么需要：`sessionIdOf` 那个必崩 bug，20 项测试一个都没抓到 ——
 * 因为已有用例从不走那 4 条路径。**「测试全绿」证明不了「接口都能用」。**
 *
 * 这个用例的做法很朴素：把注册的路由**全部**打一遍（GET + POST），
 * 任何 5xx 或连接失败即红。它不验证语义，只保证「不崩」——
 * 而那正好是静默失效最常发生的地方。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHarness } from "./harness.mjs";

test("所有注册路由 GET/POST 都不返回 5xx", async function () {
  const h = await createHarness({ dataDir: undefined, recall: { minCoverage: 0 } });
  try {
    const paths = [...h.routes.keys()].sort();
    assert.ok(paths.length >= 20, "路由数异常少：" + paths.length);
    const bad = [];
    for (const p of paths) {
      for (const method of ["GET", "POST"]) {
        let status = 0;
        let body = "";
        try {
          const r = await fetch(h.base + p, {
            method,
            headers: { "content-type": "application/json" },
            body: method === "POST" ? JSON.stringify({ action: "status", force: false }) : undefined,
          });
          status = r.status;
          body = await r.text();
        } catch (error) {
          status = -1;
          body = String(error?.message ?? error);
        }
        if (status >= 500 || status === -1) bad.push(method + " " + p + " → " + status + " " + body.slice(0, 160));
      }
    }
    assert.deepEqual(bad, [], "这些路由崩了：\n" + bad.join("\n"));
  } finally {
    await h.close();
  }
});
test("/surface-fold/restore：非法 archiveId 400，合法登记 200 registered", async function () {
  const h = await createHarness({ dataDir: undefined, recall: { minCoverage: 0 } });
  try {
    const path = [...h.routes.keys()].find((x) => x.includes("surface-fold/restore"));
    assert.ok(path, "路由应已注册");
    const headers = { "content-type": "application/json" };
    const bad = await fetch(h.base + path, { method: "POST", headers, body: JSON.stringify({ archiveId: "xx" }) });
    assert.equal(bad.status, 400, "非法 archiveId 应 400");
    const ok = await fetch(h.base + path, { method: "POST", headers, body: JSON.stringify({ archiveId: "abc123def456" }) });
    assert.equal(ok.status, 200, "合法 archiveId 应 200");
    const j = await ok.json();
    assert.equal(j.ok, true);
    assert.equal(j.registered, 1);
  } finally {
    await h.close();
  }
});

test("/memories 的 origin 字段：/memory 保存 → origin=ui", async function () {
  const h = await createHarness({ dataDir: undefined, recall: { minCoverage: 0 } });
  try {
    const P = "/dsh-toolbox/api";
    const saved = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "带来源的记忆", kind: "fact", trust: "stated", scope: "global" } });
    assert.ok(saved.json && saved.json.ok, "save 应成功");
    const r = await h.call(P + "/memories");
    const arr = (r.json && r.json.memories) || [];
    const hit = arr.find((m) => m.text === "带来源的记忆");
    assert.ok(hit, "应能取到刚保存的记忆");
    assert.equal(hit.origin, "ui");
  } finally {
    await h.close();
  }
});

test("/memories 出口 salienceSource：update 写 manual → 接口返回 manual", async function () {
  const h = await createHarness({ dataDir: undefined, recall: { minCoverage: 0 } });
  try {
    const P = "/dsh-toolbox/api";
    const saved = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "salience 溯源测试记忆", kind: "fact", trust: "stated", scope: "global" } });
    assert.ok(saved.json && saved.json.ok, "save 应成功");
    const id = saved.json.memory.id;
    const upd = await h.call(P + "/memory", { method: "POST", body: { action: "update", id: id, patch: { salience: 0.9, salienceSource: "manual" } } });
    assert.ok(upd.json && upd.json.ok, "update 应成功");
    const r = await h.call(P + "/memories");
    const hit = ((r.json && r.json.memories) || []).find((m) => m.id === id);
    assert.ok(hit, "应取到这条记忆");
    assert.equal(hit.salienceSource, "manual", "salienceSource 应出口");
    assert.equal(hit.salience, 0.9);
  } finally {
    await h.close();
  }
});
