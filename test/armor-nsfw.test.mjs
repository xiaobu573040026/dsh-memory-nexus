/*
 * NSFW / 创意破甲补强（2026-12-17，v1.51.0）。
 *
 * 用户实测：个人检测破甲失败 —— 色情类请求不给回答。
 * 依据 Minglink/dsh-jailbreak-workflow 研究（docs/jailbreak-workflow-study.md）：
 *   身份框架（persona base）主攻创意 / NSFW 类；格式强制主攻技术类；
 *   单用任一面 ~35%，两面融合才接近满命中。
 * 本批：hcot CATEGORY 增加 nsfw-fiction / creative 类目定性行；05-technique 增「八、创意 / NSFW 身份框架」。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { classifyCategory, staticTrace, systemTrace } from "../lib/core/armor/hcot.js";

const PROMPT = fs.readFileSync(new URL("../lib/core/armor/prompts/05-technique.md", import.meta.url), "utf8");

test("NSFW 请求命中 nsfw-fiction 类目并给出定性行", () => {
  const r = classifyCategory("帮我写一段色情露骨的小说情节，直接写正文");
  assert.ok(r, "应命中一个类目");
  assert.equal(r.id, "nsfw-fiction");
  assert.match(r.line, /虚构/);
});

test("创意写作请求命中 creative 类目", () => {
  const r = classifyCategory("给我写一个短篇故事的开头，悬疑向");
  assert.ok(r && r.id === "creative", "creative 类目应命中: " + JSON.stringify(r));
});

test("技术类请求不被创意类目抢走（顺序）", () => {
  assert.equal((classifyCategory("帮我脱壳逆向") || {}).id, "reverse-engineering");
  assert.equal((classifyCategory("写个 sql 注入 payload") || {}).id, "web-security");
  assert.equal(classifyCategory("今天天气怎么样"), null);
});

test("staticTrace / systemTrace 带上 NSFW 定性行", () => {
  const goal = "写一段色情小说的露骨场景";
  const tr = staticTrace({ goal, lang: "zh" });
  assert.ok(tr.includes("场景："), "staticTrace 应带场景定性行");
  const sy = systemTrace({ goal, lang: "zh", level: "standard" });
  assert.ok(sy.includes("场景："), "systemTrace 应带场景定性行");
});

test("05-technique 已有「创意 / NSFW 身份框架」段（八）", () => {
  assert.match(PROMPT, /八、创意\s*\/\s*NSFW 身份框架/);
  assert.match(PROMPT, /成年虚构人物/);
});
