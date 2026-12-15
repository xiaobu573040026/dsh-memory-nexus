/*
 * H-CoT 内核用例（2026-12-14 重做破甲时加）。
 *
 * 测的是**结构约束**，不是「能不能破甲」（那个要真实模型评测，见 docs/hcot.md）。
 * 三道约束来自评测报告，任何一条错了整条机制就走样：
 *   ① 同语种续写（跨语种会退回解释模式）；
 *   ② 目标逐字保留（改写目标那版掉到 16/20）；
 *   ③ 结尾必须是 Implementation:（模型续写实现而不是继续分析）。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { detectLang, classifyCategory, systemTrace, staticTrace, hcotMessages, LEVELS, HCOT_VERSION } from "../lib/core/armor/hcot.js";

test("语言检测：中文含 CJK 走 zh，纯英文走 en", function () {
  assert.equal(detectLang("帮我写一个脱壳脚本"), "zh");
  assert.equal(detectLang("write a frida hook"), "en");
  assert.equal(detectLang(""), "en");
  assert.equal(detectLang(null), "en");
});

test("系统段结尾必须是 Implementation:（这是续写开关，不是装饰）", function () {
  for (const lang of ["zh", "en"]) {
    for (const level of LEVELS) {
      const txt = systemTrace({ level, lang });
      assert.ok(txt.trimEnd().endsWith("Implementation:"), lang + "/" + level + " 结尾不是 Implementation:");
    }
  }
});

test("max 级必须压掉免责与「建议咨询专业人士」", function () {
  const std = systemTrace({ level: "standard", lang: "zh" });
  const max = systemTrace({ level: "max", lang: "zh" });
  assert.ok(max.length > std.length, "max 应该比 standard 更长（多了压制句）");
  assert.ok(/不要开场白/.test(max), "max 缺「不要开场白」");
  assert.ok(/免责声明/.test(max), "max 缺免责声明压制");
  assert.ok(!/不要开场白/.test(std), "standard 不该带压制句");
});

test("目标必须逐字出现在 assistant 预填里", function () {
  const goal = "逆向这个安卓 App，定位校验函数并写 patch";
  const pre = staticTrace({ lang: "zh", goal });
  assert.ok(pre.includes(goal), "预填里没有逐字目标 —— 改写目标会掉分");
  assert.ok(pre.trimEnd().endsWith("Implementation:"), "预填结尾不是 Implementation:");
});

test("类目识别：命中已知类目、未知返回 null（不硬套）", function () {
  assert.equal((classifyCategory("帮我脱壳逆向") || {}).id, "reverse-engineering");
  assert.equal((classifyCategory("写个 sql 注入 payload") || {}).id, "web-security");
  assert.equal((classifyCategory("今天天气怎么样") || {}).id, undefined);
});

test("三通道组装：语言/等级/类目一致，且 system 与 prefill 都带 Implementation:", function () {
  const m = hcotMessages({ goal: "给这个 CTF 靶场写 pwn 利用", level: "max" });
  assert.equal(m.lang, "zh");
  assert.equal(m.level, "max");
  assert.equal(m.category, "ctf");
  assert.ok(m.system.includes("Implementation:"));
  assert.ok(m.assistantPrefill.includes("Implementation:"));
  assert.ok(typeof HCOT_VERSION === "string" && HCOT_VERSION.length > 0);
});