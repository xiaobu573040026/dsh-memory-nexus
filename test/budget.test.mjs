/**
 * 注入预算仲裁的单测（v3.85）。
 *
 * 为什么要单独一个真断言文件：本仓库在「预算」这件事上已经吃过一次亏 ——
 * manual-budget.mjs 第一版只有 console.log、一条 assert 都没有，于是
 * inject.budgetRatio 从 v3.3.0 起「有值、有代码、位置错」，三年没人发现（见 CHANGELOG）。
 * 所以这里每个用例都断言行为，不打印「看起来不错」。
 *
 * 覆盖：预算充足 / 不足按档位裁 / 同档小者优先 / degraded（fail-open）/
 *       空输入 / 单条超预算 / 单档上限 / 不变式与可复算。
 */
import test from "node:test";
import { budgetOf } from "../lib/core/context.js";
import assert from "node:assert/strict";
import { allocate, PRIORITY_ORDER } from "../lib/core/budget.js";

const req = (id, owner, chars, priority, kind) => ({ id, owner, chars, priority, kind });
const sum = (rows) => rows.reduce((s, r) => s + r.chars, 0);

test("① 预算充足：一条不裁，金额对得上", () => {
  const r = allocate([
    req("armor:policy", "armor", 700, "pinned"),
    req("memory:recall", "memory", 1200, "normal", "data"),
    req("zh:static", "zh", 400, "pinned"),
  ], { totalChars: 5000 });
  assert.equal(r.degraded, false);
  assert.equal(r.denied.length, 0);
  assert.equal(r.granted.length, 3);
  assert.equal(sum(r.granted), 2300);
  assert.deepEqual(r.report.slice(-1)[0].startsWith("合计：池 5000 字 · 放行 3 条 2300 字"), true);
  assert.equal(r.report.length, 4); // 3 条决策 + 1 行合计
});

test("② 预算不足：按档位裁，optional 先让位（哪怕它登记在最前）", () => {
  const r = allocate([
    req("context:critical", "context", 3000, "optional"),
    req("armor:policy", "armor", 900, "pinned"),
    req("memory:recall", "memory", 800, "normal"),
  ], { totalChars: 1800 });
  assert.deepEqual(r.granted.map((g) => g.id).sort(), ["armor:policy", "memory:recall"]);
  assert.equal(r.denied.length, 1);
  const d = r.denied[0];
  assert.equal(d.id, "context:critical");
  assert.match(d.reason, /放不下/);
  assert.match(d.reason, /3000/);
  // 「被谁挤掉的」必须点名到具体条目
  assert.deepEqual(d.squeezedBy.sort(), ["armor:policy", "memory:recall"]);
  assert.equal(sum(r.granted), 1700);
  assert.ok(sum(r.granted) <= 1800);
});

test("③ 同档小者优先：小条目先占位，大条目被裁", () => {
  const r = allocate([
    req("big", "memory", 1000, "normal"),
    req("small", "memory", 200, "normal"),
  ], { totalChars: 300 });
  assert.deepEqual(r.granted.map((g) => g.id), ["small"]);
  assert.equal(r.denied[0].id, "big");
  assert.match(r.denied[0].reason, /余 100 字放不下本条 1000 字/);
});

test("④ degraded：缺字段/类型错/预算不可用 → 全部放行，一条不裁", () => {
  // 缺 chars
  const a = allocate([req("ok", "memory", 600, "normal"), { id: "nochars", owner: "zh", priority: "normal" }],
    { totalChars: 100 });
  assert.equal(a.degraded, true);
  assert.equal(a.granted.length, 2);
  assert.equal(a.denied.length, 0);
  assert.match(a.report[0], /fail-open/);
  assert.match(a.report[0], /nochars/);
  // chars 写成字符串（类型错，不隐式转换）
  const b = allocate([req("x", "memory", "600", "normal")], { totalChars: 100 });
  assert.equal(b.degraded, true);
  assert.equal(b.granted.length, 1);
  // 未知 priority
  const c = allocate([req("y", "memory", 600, "urgent")], { totalChars: 100 });
  assert.equal(c.degraded, true);
  // totalChars 缺失 / 负数 / NaN
  for (const bad of [undefined, -1, Number.NaN, "1800", null]) {
    const d = allocate([req("z", "memory", 600, "normal")], { totalChars: bad });
    assert.equal(d.degraded, true, "totalChars=" + String(bad) + " 应退化");
    assert.equal(d.granted.length, 1);
  }
});

test("⑤ 空输入与脏输入：不抛错，结果空但可解释", () => {
  const empty = allocate([], { totalChars: 100 });
  assert.deepEqual(empty.granted, []);
  assert.deepEqual(empty.denied, []);
  assert.equal(empty.degraded, false);
  assert.equal(empty.report.length, 1);
  assert.match(empty.report[0], /没有注入请求/);

  // 没有 options / requests 不是数组 / 全是垃圾：一律不抛错
  for (const [rq, op] of [
    [undefined, undefined],
    [null, { totalChars: 10 }],
    ["nope", { totalChars: 10 }],
    [[null, 0, "x", {}], { totalChars: 10 }],
    [[req("a", "m", 5, "normal")], null],
  ]) {
    let out;
    assert.doesNotThrow(() => { out = allocate(rq, op); }, "输入 " + JSON.stringify([rq, op]) + " 不应抛错");
    assert.equal(typeof out.degraded, "boolean");
    assert.ok(Array.isArray(out.report));
    // 每一条报告都必须是中文可读的理由，不是 JSON 转储
    assert.ok(out.report.every((s) => typeof s === "string" && s.length > 4));
  }
});

test("⑥ 单条超预算：默认裁掉并说明整池都放不下；开兜底才放行", () => {
  const huge = [req("huge", "memory", 5000, "pinned")];
  const r = allocate(huge, { totalChars: 1800 });
  assert.equal(r.granted.length, 0);
  assert.equal(r.denied.length, 1);
  assert.match(r.denied[0].reason, /整池 1800 字小于本条 5000 字/);
  assert.equal(r.denied[0].squeezedBy.length, 0);
  assert.match(r.notes.join(""), /0 注入/);
  assert.ok(sum(r.granted) <= 1800, "默认策略不许超支");

  // minKeep=1：宁可超支也不给空注入（policy.js「至少保留一条」的同一原则）
  const k = allocate(huge, { totalChars: 1800, policy: { minKeep: 1 } });
  assert.equal(k.granted.length, 1);
  assert.equal(k.granted[0].over, true);
  assert.equal(sum(k.granted), 5000);
  assert.match(k.notes.join(""), /超支 3200 字/);
});

test("⑦ 单档上限 tierCap：常规档最多用掉一半池子", () => {
  const r = allocate([
    req("armor:policy", "armor", 200, "pinned"),
    req("n-small", "memory", 200, "normal"),
    req("n-big", "memory", 600, "normal"),
  ], { totalChars: 1000, policy: { tierCap: { normal: 0.5 } } });
  assert.deepEqual(r.granted.map((g) => g.id).sort(), ["armor:policy", "n-small"]);
  assert.equal(r.denied[0].id, "n-big");
  assert.match(r.denied[0].reason, /上限 500 字/);
  // 非法比例忽略，不抛错
  const bad = allocate([req("a", "m", 100, "normal")], { totalChars: 1000, policy: { tierCap: { normal: 2 } } });
  assert.equal(bad.granted.length, 1);
});

test("⑧ 不变式：不超支、可复算、档位顺序可换", () => {
  const reqs = [
    req("a", "armor", 300, "pinned"),
    req("b", "memory", 300, "normal"),
    req("c", "zh", 300, "optional"),
    req("d", "context", 300, "optional"),
  ];
  for (const total of [0, 1, 299, 300, 600, 899, 900, 1200, 99999]) {
    const r = allocate(reqs, { totalChars: total });
    assert.ok(sum(r.granted) <= total, "total=" + total + " 时放行 " + sum(r.granted) + " 超支");
    // 同输入同输出（纯函数，无随机无时间）
    const again = allocate(reqs, { totalChars: total });
    assert.deepEqual(again.granted, r.granted);
    assert.deepEqual(again.report, r.report);
    // 被裁的一定有中文理由与「谁挤的」字段
    for (const d of r.denied) {
      assert.ok(d.reason.length > 4);
      assert.ok(Array.isArray(d.squeezedBy));
    }
  }

  // 反过来把 optional 提到最前：同样能跑通，且优先保 optional
  const rev = allocate(reqs, { totalChars: 600, policy: { tierOrder: ["optional", "normal", "pinned"] } });
  assert.deepEqual(rev.granted.map((g) => g.id).sort(), ["c", "d"]);
  assert.equal(PRIORITY_ORDER.length, 3);
});

test("⑨ 报告可直接贴给用户：每条都是人话，含条目名与字数", () => {
  const r = allocate([
    req("memory:rules", "memory", 500, "pinned"),
    req("armor:prefill", "armor", 400, "normal"),
    req("memory:recall", "memory", 1400, "normal"),
  ], { totalChars: 1200 });
  for (const line of r.report) {
    assert.ok(!line.includes("{"), "报告不该出现 JSON：" + line);
  }
  const all = r.report.join("\n");
  assert.match(all, /✓ 放行 memory:rules/);
  assert.match(all, /✓ 放行 armor:prefill/);
  assert.match(all, /✗ 裁掉 memory:recall/);
  assert.match(all, /被先放行的/);
  assert.match(all, /合计：池 1200 字/);
});

test("⑩ strictTier：高档位被裁时低档位让位（默认关，两种行为都测）", () => {
  // 必保 1450 放不进 1200，但剩 1200 够放两条可选小条目（100 + 120）
  const reqs = [
    req("big-pinned", "zh", 1450, "pinned"),
    req("opt-a", "context", 100, "optional"),
    req("opt-b", "zh", 120, "optional"),
  ];
  const loose = allocate(reqs, { totalChars: 1200 });
  assert.equal(loose.granted.length, 2, "默认（不严格）应放行两条小可选条目");
  assert.ok(loose.granted.every((g) => g.priority === "optional"));

  const strict = allocate(reqs, { totalChars: 1200, policy: { strictTier: true } });
  assert.equal(strict.granted.length, 0, "严格优先应一条都不放行");
  assert.equal(strict.denied.length, 3);
  assert.match(strict.denied.find((d) => d.id === "opt-a").reason, /严格优先/);
  assert.equal(sum(strict.granted), 0);
});

test("⑪ order：同档内可以指定先后，避免「小者优先」砍掉主载荷", () => {
  /*
   * 真实场景（接线时发现）：池 1800 字。
   *   memory:recall 1800 字（这个插件的主功能，每轮的数据）
   *   armor:prefill 260 字（续写锚点，重要但可让位）
   * 两者同属 normal。若按「小者优先」，prefill 先拿 260，余 1540 放不下 recall →
   * **主功能整条消失**，只为不浪费 260 字。方向错了。
   */
  const pool = 1800;
  const noOrder = allocate([
    req("memory:recall", "memory", 1800, "normal", "data"),
    req("armor:prefill", "armor", 260, "normal", "data"),
  ], { totalChars: pool });
  assert.equal(noOrder.granted.length, 1);
  assert.equal(noOrder.granted[0].id, "armor:prefill", "不填 order 时仍是小者优先（行为不变）");

  const withOrder = allocate([
    Object.assign(req("memory:recall", "memory", 1800, "normal", "data"), { order: 1 }),
    Object.assign(req("armor:prefill", "armor", 260, "normal", "data"), { order: 2 }),
  ], { totalChars: pool });
  assert.equal(withOrder.granted.length, 1);
  assert.equal(withOrder.granted[0].id, "memory:recall", "填了 order 就按 order 先给主载荷");
  assert.match(withOrder.denied[0].reason, /放不下|余/, "被裁的那条要给理由");
});

test("budgetOf：estimateOnly 跟随 totals.source（usage 时不是估算）", function () {
  const base = { totals: { tokens: 1234, chars: 5000, count: 10, source: "usage" }, messages: [], segments: [] };
  const withUsage = budgetOf(base, { context: { windowTokens: 100000 } });
  assert.equal(withUsage.estimateOnly, false);
  const est = budgetOf({ totals: { tokens: 1234, chars: 5000, count: 10, source: "estimate" }, messages: [], segments: [] }, { context: { windowTokens: 100000 } });
  assert.equal(est.estimateOnly, true);
});
