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