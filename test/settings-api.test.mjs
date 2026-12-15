/*
 * 设置接口（2026-12-15 加）：GET /config 的 defaults + POST /config 的「恢复默认」。
 *
 * 为什么独立成文件：设置页重做后，「恢复默认」会成为用户最常用的按钮。
 * 这个能力牵涉 4 件事，任何一件漏了都表现为「按钮看起来点了但没用」：
 *   ① GET /config 给出服务端权威的 defaults；
 *   ② POST { reset: [path] } / { reset: true } 真能改回默认并落盘；
 *   ③ reset 与 patch 同给时先 reset 再 patch；
 *   ④ 坏输入返回 400 而不是 500，且失败不改任何状态。
 * 这里全部走真实 harness 打 HTTP —— 单元测 deepMerge 抓不到上面这些。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createHarness } from "./harness.mjs";
import { DEFAULT_CONFIG, HTTP_PREFIX, normalizeConfig } from "../lib/core/config.js";

const P = HTTP_PREFIX + "/config";

function post(h, body) {
  return h.call(P, { method: "POST", body });
}

function readDiskConfig(h) {
  return JSON.parse(fs.readFileSync(path.join(h.dataDir, "config.json"), "utf8"));
}

function readAuditRows(h) {
  const file = path.join(h.dataDir, "audit.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

test("GET /config 返回 defaults（形状同 config、深拷贝、不含绝对路径）", async function () {
  const h = await createHarness();
  try {
    const r = await h.call(P);
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(typeof r.json.defaults, "object");
    assert.ok(r.json.defaults && !Array.isArray(r.json.defaults), "defaults 应是嵌套对象，不是扁平 map");
    assert.deepEqual(r.json.defaults, normalizeConfig({}), "defaults 应等于 normalizeConfig({})");
    assert.equal(r.json.defaults.dataDir, "", "dataDir 默认值应是空字符串");
    const escaped = JSON.stringify(h.dataDir).slice(1, -1);
    assert.ok(!JSON.stringify(r.json.defaults).includes(escaped), "defaults 不应泄漏绝对 dataDir 路径");
    // 深拷贝：改动响应里的 defaults 不应影响下一次回答
    r.json.defaults.inject.maxChars = 1;
    const again = await h.call(P);
    assert.equal(again.json.defaults.inject.maxChars, normalizeConfig({}).inject.maxChars);
  } finally {
    await h.close();
  }
});

test("POST reset 数组：只恢复列出的键，并落盘 + 写审计", async function () {
  const h = await createHarness();
  try {
    const d = normalizeConfig({});
    const first = await post(h, { patch: { inject: { maxChars: 4321, maxItems: 2 }, armor: { level: 1 } } });
    assert.equal(first.status, 200);
    const r = await post(h, { reset: ["inject.maxChars"] });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.config.inject.maxChars, d.inject.maxChars, "列出的键应回默认");
    assert.equal(r.json.config.inject.maxItems, 2, "未列出的键应保持");
    assert.equal(r.json.config.armor.level, 1, "未列出的分组应保持");
    const disk = readDiskConfig(h);
    assert.equal(disk.inject.maxChars, d.inject.maxChars, "reset 必须持久化到 config.json");
    assert.equal(disk.inject.maxItems, 2);
    const rows = readAuditRows(h).filter((x) => x.action === "config");
    const last = rows[rows.length - 1];
    assert.ok(last, "reset 应写一条 config 审计");
    assert.deepEqual(last.detail.reset, ["inject.maxChars"]);
    assert.deepEqual(last.detail.keys, []);
  } finally {
    await h.close();
  }
});

test("POST reset:true：全部回默认但保留 dataDir，也清掉未识别的旧键", async function () {
  const h = await createHarness();
  try {
    const d = normalizeConfig({});
    await post(h, { patch: { inject: { maxChars: 4321 }, recall: { halfLifeDays: 3 }, armor: { level: 1, enabled: false }, audit: false, legacyUnknownKey: 1 } });
    const r = await post(h, { reset: true });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.config.dataDir, h.dataDir, "reset:true 必须保留 dataDir");
    assert.equal(r.json.config.inject.maxChars, d.inject.maxChars);
    assert.equal(r.json.config.recall.halfLifeDays, d.recall.halfLifeDays);
    assert.equal(r.json.config.armor.level, d.armor.level);
    assert.equal(r.json.config.armor.enabled, d.armor.enabled);
    assert.equal(r.json.config.audit, true);
    assert.equal(Object.prototype.hasOwnProperty.call(r.json.config, "legacyUnknownKey"), false, "全部恢复默认应回到 defaults 的键集合");
    assert.deepEqual(r.json.config, Object.assign({}, d, { dataDir: h.dataDir }));
    assert.deepEqual(readDiskConfig(h), Object.assign({}, d, { dataDir: h.dataDir }));
  } finally {
    await h.close();
  }
});

test("POST reset 数组也接受分组路径（整组回默认）", async function () {
  const h = await createHarness();
  try {
    const d = normalizeConfig({});
    await post(h, { patch: { inject: { maxChars: 4321 }, armor: { level: 1 } } });
    const r = await post(h, { reset: ["inject"] });
    assert.equal(r.status, 200);
    assert.equal(r.json.config.inject.maxChars, d.inject.maxChars);
    assert.equal(r.json.config.inject.maxItems, d.inject.maxItems);
    assert.equal(r.json.config.armor.level, 1, "其它分组应保持");
  } finally {
    await h.close();
  }
});

test("reset 与 patch 同给：先 reset 再 patch（含顶层直接 patch 写法）", async function () {
  const h = await createHarness();
  try {
    const d = normalizeConfig({});
    await post(h, { patch: { inject: { maxChars: 4321 }, armor: { level: 1 }, audit: false } });
    const r = await post(h, { reset: true, patch: { inject: { maxChars: 1234 } } });
    assert.equal(r.status, 200);
    assert.equal(r.json.config.inject.maxChars, 1234, "patch 应覆盖 reset 的默认值");
    assert.equal(r.json.config.inject.maxItems, d.inject.maxItems, "同组其它字段来自默认值");
    assert.equal(r.json.config.armor.level, d.armor.level);
    assert.equal(r.json.config.audit, true);
    const r2 = await post(h, { reset: ["inject.maxChars", "armor"], patch: { armor: { level: 2 } } });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.config.inject.maxChars, d.inject.maxChars, "先 reset 再 patch：本次 reset 应把 1234 恢复成默认");
    assert.equal(r2.json.config.armor.level, 2);
    assert.equal(r2.json.config.armor.enabled, d.armor.enabled, "armor 分组先回默认，再只 patch level");
    const r3 = await post(h, { reset: ["inject.maxChars"], audit: false });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.config.audit, false);
    assert.equal(Object.prototype.hasOwnProperty.call(r3.json.config, "reset"), false, "reset 控制字段不该被当成配置键写进配置");
    assert.equal(r3.json.config.inject.maxChars, d.inject.maxChars);
  } finally {
    await h.close();
  }
});

test("非法 reset/patch 输入返回 400 且配置不变（绝不 500）", async function () {
  const h = await createHarness();
  try {
    await post(h, { patch: { inject: { maxChars: 4321 } } });
    const before = (await h.call(P)).json.config;
    const bads = [
      { reset: "inject.maxChars" },
      { reset: ["not.a.real.key"] },
      { reset: ["inject.maxChars", "nope"] },
      { reset: [123] },
      { reset: { inject: true } },
      { reset: true, patch: "nope" },
      { reset: true, patch: [] },
      { patch: [] },
    ];
    for (const body of bads) {
      const r = await post(h, body);
      assert.ok(r.status >= 400 && r.status < 500, JSON.stringify(body) + " 应 4xx，实际 " + r.status);
      assert.equal(r.json && r.json.ok, false, JSON.stringify(body) + " 应返回 ok:false");
    }
    const after = (await h.call(P)).json.config;
    assert.deepEqual(after, before, "非法请求不应改内存里的配置");
    assert.equal(readDiskConfig(h).inject.maxChars, 4321, "非法请求不应改已落盘配置");
    for (const rawBody of ["null", "[1,2]", "{oops", "\"str\""]) {
      const raw = await fetch(h.base + P, { method: "POST", headers: { "content-type": "application/json" }, body: rawBody });
      assert.ok(raw.status >= 400 && raw.status < 500, "请求体 " + rawBody + " 不该 500，实际 " + raw.status);
    }
  } finally {
    await h.close();
  }
});

test("死键 zhThinking.fullJudge 与 armor.guardContinue 已删除（默认值、归一化、API 都拿不到）", async function () {
  assert.equal(Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG.zhThinking, "fullJudge"), false, "DEFAULT_CONFIG 不应再有 fullJudge");
  assert.equal(Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG.armor, "guardContinue"), false, "DEFAULT_CONFIG 不应再有 guardContinue");
  const d = normalizeConfig({});
  assert.equal(Object.prototype.hasOwnProperty.call(d.zhThinking, "fullJudge"), false, "normalizeConfig 不应再带出 fullJudge");
  assert.equal(Object.prototype.hasOwnProperty.call(d.armor, "guardContinue"), false, "normalizeConfig 不应再带出 guardContinue");
  const old = normalizeConfig({ zhThinking: { fullJudge: false, minHan: 5 }, armor: { guardContinue: true, level: 1 } });
  assert.equal(Object.prototype.hasOwnProperty.call(old.zhThinking, "fullJudge"), false, "旧 config 里的 fullJudge 应被归一化丢弃");
  assert.equal(Object.prototype.hasOwnProperty.call(old.armor, "guardContinue"), false, "旧 config 里的 guardContinue 应被归一化丢弃");
  assert.equal(old.zhThinking.minHan, 5, "其它 zhThinking 字段仍要被保留");
  assert.equal(old.armor.level, 1, "其它 armor 字段仍要被保留");
  const h = await createHarness();
  try {
    const r = await post(h, { patch: { zhThinking: { fullJudge: false }, armor: { guardContinue: true } } });
    assert.equal(r.status, 200);
    assert.equal(Object.prototype.hasOwnProperty.call(r.json.config.zhThinking, "fullJudge"), false, "POST patch 不能把死键复活");
    assert.equal(Object.prototype.hasOwnProperty.call(r.json.config.armor, "guardContinue"), false, "POST patch 不能把死键复活");
    const g = (await h.call(P)).json;
    assert.equal(Object.prototype.hasOwnProperty.call(g.defaults.zhThinking, "fullJudge"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(g.defaults.armor, "guardContinue"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(g.config.zhThinking, "fullJudge"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(g.config.armor, "guardContinue"), false);
  } finally {
    await h.close();
  }
});
