/**
 * 声明台账补全（hook / data-file 两类）的回归测试。
 *
 * 覆盖四件事：
 *   ① 五个钩子模块 mount 时自注册 → 台账出现 hook 声明；
 *   ② 拿不到 claims 时静默跳过、绝不抛错（独立调用 / 注册失败也不记假声明）；
 *   ③ 数据文件所有权：owner 首次声明时自动补登它名下的文件；owner 没出现就不登记；
 *   ④ 同一钩子被多个模块挂的检测函数（lib/host/contract.js）。
 *
 * 运行：node --test test/claims-extra.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  createClaimLedger,
  safeClaim,
  getActiveClaimLedger,
  clearActiveClaimLedger,
  declareDataFileClaims,
  DATA_FILE_OWNERS,
} from "../lib/core/claims.js";
import { findDuplicateHookOwners } from "../lib/host/contract.js";
import { mount as mountPreStep, HOOK_EVENT as PRE_STEP } from "../lib/host/hooks/pre-step.js";
import { mount as mountAssistant, HOOK_EVENT as ASSISTANT } from "../lib/host/hooks/assistant-stream.js";
import { mount as mountLlm, HOOK_EVENT as LLM } from "../lib/host/hooks/llm-stream.js";
import { mount as mountRequest, HOOK_EVENT as REQUEST } from "../lib/host/hooks/request.js";
import { mount as mountToolsResult, HOOK_EVENT as TOOLS_RESULT } from "../lib/host/hooks/tools-result.js";
import { createHarness } from "./harness.mjs";

const HOOK_MOUNTS = [
  [mountPreStep, PRE_STEP, "agent/pre-step"],
  [mountAssistant, ASSISTANT, "agent/assistant-stream"],
  [mountLlm, LLM, "llm/stream"],
  [mountRequest, REQUEST, "agent/request"],
  [mountToolsResult, TOOLS_RESULT, "tools/result"],
];

function mkCtx() {
  const handlers = new Map();
  return { handlers, on(name, fn) { handlers.set(name, fn); } };
}

/* ---- ① 拿不到 claims：静默跳过、不抛错（必须最先跑：此时进程里还没有台账） ---- */
test("无台账、无 claims：五个钩子模块照常挂上且不抛错，也不产生任何声明", function () {
  clearActiveClaimLedger();
  assert.equal(getActiveClaimLedger(), null);
  for (const [mount, event, expected] of HOOK_MOUNTS) {
    assert.equal(event, expected, "HOOK_EVENT 常量与 ctx.on 用的事件名必须一致");
    const ctx = mkCtx();
    let result;
    assert.doesNotThrow(function () { result = mount(ctx, {}); });
    assert.equal(result.ok, true);
    assert.equal(ctx.handlers.has(expected), true, "钩子本身必须照常注册");
    assert.equal(getActiveClaimLedger(), null, "没有台账时不应凭空创建");
  }
});

test("safeClaim：claims 为 null/undefined/坏对象时都返回 null 而不抛错", function () {
  clearActiveClaimLedger();
  assert.equal(safeClaim(null, "core", "hook", "x"), null);
  assert.equal(safeClaim(undefined, "core", "hook", "x"), null);
  assert.equal(safeClaim({}, "core", "hook", "x"), null);
  assert.equal(safeClaim({ claim() { throw new Error("boom"); } }, "core", "hook", "x"), null);
});

/* ---- ② 显式传 claims：hook 声明进台账 ---- */
test("hook 自注册：五个钩子模块各记一条 owner=core 的 hook 声明", function () {
  const ledger = createClaimLedger();
  for (const [mount, event, expected] of HOOK_MOUNTS) {
    const ctx = mkCtx();
    const r = mount(ctx, {}, ledger);
    assert.equal(r.ok, true);
    assert.equal(ctx.handlers.has(expected), true);
  }
  const hooks = ledger.list().filter((r) => r.kind === "hook");
  assert.equal(hooks.length, 5);
  assert.deepEqual(hooks.map((r) => r.id).sort(), ["agent/assistant-stream", "agent/pre-step", "agent/request", "llm/stream", "tools/result"]);
  assert.ok(hooks.every((r) => r.owner === "core"), "宿主适配层归 core");
  assert.equal(ledger.summary().counts.hook, 5);
  assert.equal(ledger.conflicts().length, 0);
});

test("不传 claims 但进程里有当前台账（apply 场景）：仍能自注册", function () {
  const ledger = createClaimLedger();
  assert.equal(getActiveClaimLedger(), ledger, "createClaimLedger 应把新台账设为当前台账");
  const ctx = mkCtx();
  const r = mountPreStep(ctx, {});
  assert.equal(r.ok, true);
  assert.ok(ledger.list().some((x) => x.kind === "hook" && x.id === PRE_STEP));
});

test("注册失败（ctx.on 抛错）不记假声明，返回 ok:false", function () {
  const ledger = createClaimLedger();
  const ctx = { on() { throw new Error("no bus"); } };
  const r = mountPreStep(ctx, {}, ledger);
  assert.equal(r.ok, false);
  assert.match(r.error, /no bus/);
  assert.equal(ledger.list().filter((x) => x.kind === "hook").length, 0);
});

/* ---- ③ 数据文件所有权 ---- */
test("data-file：owner 第一次声明时，自动补登它名下的全部数据文件", function () {
  const ledger = createClaimLedger();
  ledger.claim("memory", "prompt-section", "rules", "记忆规则段");
  const files = ledger.list().filter((r) => r.kind === "data-file");
  const wanted = DATA_FILE_OWNERS.filter((d) => d.owner === "memory").map((d) => d.file).sort();
  assert.ok(wanted.length > 0, "记忆侧至少该有 memories.jsonl 等文件");
  assert.deepEqual(files.map((f) => f.id).sort(), wanted);
  assert.ok(files.every((f) => f.owner === "memory"));
  assert.ok(files.some((f) => f.id === "memories.jsonl"));
  assert.ok(files.some((f) => f.id === "events.jsonl"));
  assert.equal(ledger.conflicts().length, 0, "自动补登不能造出冲突");
});

test("data-file：owner 没有在台账上出现时，不登记它的数据文件（关掉的模块无痕迹）", function () {
  const ledger = createClaimLedger();
  ledger.claim("core", "route", "/dsh-toolbox/state", "控制面");
  const owners = new Set(ledger.list().filter((r) => r.kind === "data-file").map((r) => r.owner));
  assert.deepEqual(Array.from(owners), ["core"]);
  assert.equal(ledger.byOwner().memory, undefined);
  assert.equal(ledger.byOwner().zh, undefined);
  assert.ok(ledger.list().some((r) => r.kind === "data-file" && r.id === "boot-probe.json"));
});

test("data-file：同一 owner 多次声明不会重复登记，也不产生冲突", function () {
  const ledger = createClaimLedger();
  ledger.claim("zh", "prompt-section", "zh-thinking", "");
  ledger.claim("zh", "hook", "agent/assistant-stream", "");
  ledger.claim("zh", "route", "/dsh-toolbox/zh/status", "");
  const zhFiles = ledger.list().filter((r) => r.kind === "data-file" && r.owner === "zh");
  const wanted = DATA_FILE_OWNERS.filter((d) => d.owner === "zh").map((d) => d.file).sort();
  assert.deepEqual(zhFiles.map((f) => f.id).sort(), wanted);
  assert.equal(ledger.conflicts().length, 0);
  assert.equal(ledger.list().filter((r) => r.kind === "data-file" && r.id === "zh-monitor.json").length, 1);
});

test("declareDataFileClaims：显式入口可重复调用且幂等", function () {
  const ledger = createClaimLedger();
  const first = declareDataFileClaims(ledger, ["memory"]);
  assert.equal(first, DATA_FILE_OWNERS.filter((d) => d.owner === "memory").length);
  assert.equal(declareDataFileClaims(ledger, ["memory"]), 0, "第二次不该再登记");
  assert.equal(declareDataFileClaims(null, ["memory"]), 0, "拿不到台账时静默返回 0");
});

/* ---- ④ 同钩子多模块挂载的检测 ---- */
test("findDuplicateHookOwners：单模块 ok；两模块挂同一事件 → ok:false 并列出名单", function () {
  const ledger = createClaimLedger();
  ledger.claim("core", "hook", "agent/pre-step", "");
  let out = findDuplicateHookOwners(ledger);
  assert.equal(out.ok, true);
  assert.equal(out.events, 1);
  assert.equal(out.total, 1);
  ledger.claim("zh", "hook", "agent/pre-step", "");
  out = findDuplicateHookOwners(ledger);
  assert.equal(out.ok, false);
  assert.equal(out.duplicates.length, 1);
  assert.equal(out.duplicates[0].event, "agent/pre-step");
  assert.deepEqual(out.duplicates[0].distinct, ["core", "zh"]);
  assert.equal(out.duplicates[0].count, 2);
});

test("findDuplicateHookOwners：支持手工清单/映射，且忽略非 hook 的台账行", function () {
  const byMap = findDuplicateHookOwners({ "a.js": ["tools/result"], "b.js": ["tools/result", "llm/stream"] });
  assert.equal(byMap.ok, false);
  assert.equal(byMap.events, 2);
  assert.equal(byMap.duplicates[0].event, "tools/result");
  const rows = [
    { module: "host/hooks/pre-step.js", event: "agent/pre-step" },
    { module: "host/hooks/request.js", hooks: ["agent/request"] },
  ];
  assert.equal(findDuplicateHookOwners(rows).ok, true);
  const ledger = createClaimLedger();
  ledger.claim("core", "tool", "agent/pre-step", "同名但不是钩子");
  ledger.claim("zh", "hook", "agent/pre-step", "");
  assert.equal(findDuplicateHookOwners(ledger).ok, true, "kind=tool 的行不参与钩子检测");
});

/* ---- ⑤ 端到端：apply 之后台账里真的能看到两类新声明 ---- */
test("端到端：harness apply 后台账含 hook / data-file，0 冲突", async function () {
  const h = await createHarness({});
  try {
    const ledger = h.core.api.claims;
    const summary = ledger.summary();
    assert.ok(summary.counts.hook >= 5, "应至少登记 5 个宿主钩子，实际 " + summary.counts.hook);
    assert.ok(summary.counts["data-file"] >= 19, "应登记数据文件所有权，实际 " + summary.counts["data-file"]);
    assert.equal(summary.conflicts, 0, "不得出现声明冲突");
    const hookIds = ledger.list().filter((r) => r.kind === "hook").map((r) => r.id).sort();
    assert.deepEqual(hookIds, ["agent/assistant-stream", "agent/pre-step", "agent/request", "llm/stream", "tools/result"]);
    const files = ledger.list().filter((r) => r.kind === "data-file");
    assert.ok(files.some((f) => f.id === "memories.jsonl" && f.owner === "memory"));
    assert.ok(files.some((f) => f.id === "armor-events.jsonl" && f.owner === "armor"));
    assert.ok(files.some((f) => f.id === "zh-monitor.json" && f.owner === "zh"));
    assert.ok(files.some((f) => f.id === "boot-probe.json" && f.owner === "core"));
  } finally {
    await h.close();
  }
});
