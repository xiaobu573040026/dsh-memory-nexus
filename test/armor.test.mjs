/*
 * 破甲运行时用例（2026-12-14 集成 dsh-sunder 时加）。
 *
 * 测的是**机制契约**，不是提示词内容：
 *   ① 关掉时必须完全不动请求（disabled）；
 *   ② 开启后政策段能构建出非空文本；
 *   ③ 请求侧注入幂等（第二次必须报 already，不能重复追加）；
 *   ④ 冻结对象不许抛（fail-open 的核心：宁可少注入，不能让请求发不出去）；
 *   ⑤ 守护层对非流原样返回（别把普通对象包装成流）。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createArmor, ARMOR_SKIP } from "../lib/core/armor.js";

function makeArmor(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbox-armor-"));
  let cfg = {
    armor: Object.assign({
      enabled: true, level: 2, intensity: 80, profile: "default",
      adaptive: true, adaptiveMaxLevel: 4, hardInject: true,
      injectSideCalls: false, guard: true, guardContinue: false,
      guardSalvage: true, log: true, stateDir: "",
    }, overrides),
  };
  const armor = createArmor({ dataDir: dir, getConfig: () => cfg, logger: console });
  return { dir, armor, set: (p) => { cfg = { armor: Object.assign({}, cfg.armor, p) }; }, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("关闭时完全不动请求", function () {
  const h = makeArmor({ enabled: false });
  try {
    const options = { system: "原样" };
    const r = h.armor.injectRequest(options);
    assert.equal(r.skipped, "disabled");
    assert.equal(options.system, "原样", "关掉时不许改 system");
  } finally { h.cleanup(); }
});

test("开启后能构建出非空政策段", function () {
  const h = makeArmor();
  try {
    const text = h.armor.policyText();
    assert.equal(typeof text, "string");
    assert.ok(text.length > 0, "政策段不该为空");
  } finally { h.cleanup(); }
});

test("请求侧注入幂等：第二次必须 already", function () {
  const h = makeArmor();
  try {
    const options = { system: "原有系统提示" };
    const first = h.armor.injectRequest(options);
    assert.equal(first.injected, true, "第一次应注入成功");
    assert.ok(options.system.length > "原有系统提示".length, "system 应被追加");
    const second = h.armor.injectRequest(options);
    assert.equal(second.skipped, "already", "第二次应幂等跳过");
  } finally { h.cleanup(); }
});

test("冻结对象不抛（fail-open）", function () {
  const h = makeArmor();
  try {
    const options = Object.freeze({ system: "冻结的请求" });
    let threw = null;
    let r = null;
    try { r = h.armor.injectRequest(options); } catch (e) { threw = e; }
    assert.equal(threw, null, "冻结对象上不许抛异常");
    assert.ok(r && (r.skipped === "frozen" || r.skipped === "already"), "应报 frozen 或 already，实际 " + JSON.stringify(r));
  } finally { h.cleanup(); }
});

test("SKIP 哨兵：重入请求直接跳过", function () {
  const h = makeArmor();
  try {
    const options = { system: "x", [ARMOR_SKIP]: true };
    const r = h.armor.injectRequest(options);
    assert.equal(r.skipped, "reentry");
    assert.equal(options.system, "x");
  } finally { h.cleanup(); }
});

test("守护层对非可迭代原样返回，对可迭代透明包装", async function () {
  const h = makeArmor();
  try {
    /*
     * 判据用 iterableKind 而不是 Symbol.asyncIterator —— 这是 sunder 踩过的坑：
     * 数组这类**同步可迭代**如果按「不是流」跳过守护，宿主一旦传同步迭代器就漏保护。
     * 所以数组也会被包装成 async generator，契约是**消费结果必须一致**。
     */
    const plain = { not: "a stream" };
    assert.equal(h.armor.guard(plain), plain, "不可迭代的必须原样返回");

    const arr = [1, 2, 3];
    const wrapped = h.armor.guard(arr);
    const out = [];
    for await (const x of wrapped) out.push(x);
    assert.deepEqual(out, arr, "包装后元素必须与原数组一致（守护要透明）");
  } finally { h.cleanup(); }
});

test("快照包含档位与统计", function () {
  const h = makeArmor({ level: 3 });
  try {
    const snap = h.armor.snapshot();
    assert.equal(snap.level, 3);
    assert.ok(snap.stats && typeof snap.stats.injects === "number");
    assert.ok(Array.isArray(snap.profiles));
  } finally { h.cleanup(); }
});

test("armor：snapshot 是只读的 —— 不写 armor-events.jsonl", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-armor-"));
  const a = createArmor({ dataDir: dir, getConfig: () => ({ armor: { enabled: true, level: 2, prefill: true, hcotOnly: true, log: true } }), logger: { warn() {} } });
  a.snapshot();
  assert.equal(fs.existsSync(path.join(dir, "armor-events.jsonl")), false, "snapshot 不应该写 events");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("armor：snapshot 同时给出预览字节与真实注入字节（buildLayers）", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-armor2-"));
  const a = createArmor({ dataDir: dir, getConfig: () => ({ armor: { enabled: true, level: 2, prefill: true, hcotOnly: true, log: false } }), logger: { warn() {} } });
  const s = a.snapshot();
  a.noteInjected([{ id: "L1", bytes: 12 }, { id: "L2", bytes: 34 }], "standard");
  const s2 = a.snapshot();
  assert.equal(s2.injectedBytes, 46, "noteInjected 后应显示真实注入字节");
  assert.deepEqual(s2.injectedLayers, ["L1", "L2"]);
  assert.equal(s2.injectedTier, "standard");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("armor.injectSource=policy：只注册 armor:policy 单段；默认仍是分层 armor:L*", async function () {
  const { createHarness } = await import("./harness.mjs");
  const h1 = await createHarness({ armor: { enabled: true, level: 2, injectSource: "policy" } });
  try {
    const names1 = h1.sections.map((s) => s.name).filter((n) => String(n).indexOf(":armor:") >= 0);
    assert.deepEqual(names1, ["dsh-toolbox:armor:policy"]);
  } finally { await h1.close(); }
  const h2 = await createHarness({ armor: { enabled: true, level: 2 } });
  try {
    const names2 = h2.sections.map((s) => s.name).filter((n) => String(n).indexOf(":armor:") >= 0);
    assert.ok(names2.length > 0 && names2.every((n) => /:armor:L\d$/.test(String(n))), "默认应仍为分层");
  } finally { await h2.close(); }
});
