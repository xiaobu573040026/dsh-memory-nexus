import { test } from "node:test";
import assert from "node:assert/strict";
import { mount as mountSP, probeHostOrder, resolveSectionOrder, HOST_SECTION_MAX_FALLBACK, SECTION_ORDER_FALLBACK } from "../lib/host/services/system-prompt.js";
import { mount as mountTools } from "../lib/host/services/tools.js";
import { mount as mountCommands } from "../lib/host/services/commands.js";
import { mount as mountSC } from "../lib/host/services/session-controller.js";
import { mount as mountWS } from "../lib/host/services/web-server.js";

function mkCtx(services) {
  const injected = [];
  return {
    injected,
    inject(names, cb) {
      injected.push(names);
      const svc = (services || {})[names[0]];
      if (svc === undefined) throw new Error("missing service: " + names[0]);
      cb(svc);
    },
  };
}

test("order 探测：宿主有 getSectionOrder 时取 max(返回值, fallback)", function () {
  const reg = { getSectionOrder: () => 50000 };
  assert.equal(probeHostOrder(reg, "getSectionOrder", "k", 100), 50000);
  const reg2 = { getSectionOrder: () => 50 };
  assert.equal(probeHostOrder(reg2, "getSectionOrder", "k", 100), 100, "低于 fallback 时取 fallback");
});

test("order 探测：方法不存在/抛错/返回非数字都回退", function () {
  assert.equal(probeHostOrder(null, "getSectionOrder", "k", 7), 7);
  assert.equal(probeHostOrder({}, "getSectionOrder", "k", 7), 7);
  assert.equal(probeHostOrder({ getSectionOrder() { throw new Error("x"); } }, "getSectionOrder", "k", 7), 7);
  assert.equal(probeHostOrder({ getSectionOrder: () => NaN }, "getSectionOrder", "k", 7), 7);
});

test("resolveSectionOrder：= max(SECTION_ORDER_FALLBACK, hostMax + 1000)", function () {
  const sctx = { systemPrompt: { getSectionOrder: () => 10200 } };
  assert.equal(resolveSectionOrder(sctx, null), Math.max(SECTION_ORDER_FALLBACK, 10200 + 1000));
  const bare = { systemPrompt: {} };
  assert.equal(resolveSectionOrder(bare, null), Math.max(SECTION_ORDER_FALLBACK, HOST_SECTION_MAX_FALLBACK + 1000));
  assert.equal(resolveSectionOrder(null, null), Math.max(SECTION_ORDER_FALLBACK, HOST_SECTION_MAX_FALLBACK + 1000));
});

test("systemPrompt：onReady 拿到 sctx", function () {
  const sctx = { systemPrompt: {} };
  const ctx = mkCtx({ systemPrompt: sctx });
  let got = null;
  mountSP(ctx, { onReady: (s) => { got = s; } });
  assert.equal(got, sctx);
  assert.deepEqual(ctx.injected[0], ["systemPrompt"]);
});

test("四个简单服务：各自 inject 对应名字并回调", function () {
  const cases = [["tools", mountTools], ["commands", mountCommands], ["sessionController", mountSC], ["webServer", mountWS]];
  for (const [svc, mount] of cases) {
    const payload = { marker: svc };
    const ctx = mkCtx({ [svc]: payload });
    let got = null;
    const r = mount(ctx, { onReady: (x) => { got = x; } });
    assert.equal(r.ok, true, svc + " 注册应成功");
    assert.equal(got, payload, svc + " onReady 应收到服务对象");
    assert.deepEqual(ctx.injected[0], [svc]);
  }
});

test("服务缺失时 inject 抛错 → 返回 ok:false，不抛出（插件必须能加载）", function () {
  const ctx = mkCtx({});
  const r = mountTools(ctx, {});
  assert.equal(r.ok, false);
  assert.match(r.error, /missing service/);
});

test("onReady 抛错不影响注册结果", function () {
  const ctx = mkCtx({ tools: {} });
  const r = mountTools(ctx, { onReady: () => { throw new Error("boom"); } });
  assert.equal(r.ok, true, "业务异常不该让注册失败");
});
