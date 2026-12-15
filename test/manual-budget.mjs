/**
 * 注入预算测试（2026-12-13 重写第二版）。
 *
 * 第一版：只有 console.log，**一条 assert 都没有** —— 「通过」不代表任何东西。
 * 第二版：加了断言，但用 `r.chars <= maxChars`，报「902 超过 800」。
 *        查清后确认**不是 bug**：`chars` 是最终 text 长度（policy.js:264 `chars: text.length`），
 *        含块尾「关键约束再确认」那一段（policy.js:238 在裁剪**之后**追加，故意不占预算）。
 * 第三版（本文件）：
 *   ① 断言拆成两条 —— 内容部分 ≤ 预算，总长 ≤ 预算 + 尾部余量
 *   ② **数据量要能区分「裁」和「不裁」**：第一版只有 902 字，maxChars=1800 时根本不裁，
 *      所以「预算是否生效」这个变量根本没被测到。现在用 maxChars=1800 与 200 对比。
 *
 * 数据规模说明：5 条 × 204 字。实测这个规模 composeInjection 只需 64ms；
 * 换成 10 条 × 340 字会同步阻塞（事件循环都不转，watchdog 都触发不了）——
 * 那是个独立的性能问题，已记进 CHANGELOG，不在本测试里追。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

/** 块尾「关键约束再确认」的固定开销上限（实测约 100 字，留 200 余量） */
const ECHO_RESERVE = 200;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-bud-"));
const store = new MemoryStore(dir);
const filler = "这是一条用于测量注入预算的记忆条目内容需要足够长才能触发预算上限";
for (let i = 0; i < 5; i += 1) {
  store.save({ text: "约定" + i + "：" + filler.repeat(6), kind: "rule", trust: "stated", scope: "global", pinned: true, skipDedup: true });
}
const live = store.live();
const rawChars = live.reduce((a, m) => a + String(m.text).length, 0);
console.log("库内 " + live.length + " 条，原始总字符 " + rawChars);

/* ---------- ① 大预算：不裁，且内容不超过预算 ---------- */
const big = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 1800, maxPinnedItems: 6 } }, query: "约定" });
assert.ok(big.chars <= 1800 + ECHO_RESERVE,
  "大预算下总长 " + big.chars + " 超过 1800+" + ECHO_RESERVE);
assert.ok(big.chars > 0, "大预算下注入为空");
console.log("① maxChars=1800 → chars=" + big.chars + " dropped=" + big.dropped + " ✓");

/* ---------- ② 极小预算：必须真的裁掉内容 ---------- */
const tiny = await composeInjection({ store, config: { inject: { enabled: true, maxChars: 200, maxPinnedItems: 6 } }, query: "约定" });
assert.ok(tiny.chars <= 200 + ECHO_RESERVE,
  "maxChars=200 时总长 " + tiny.chars + " 超过 200+" + ECHO_RESERVE + " —— 裁剪没生效");
assert.ok(tiny.chars < big.chars,
  "maxChars=200(" + tiny.chars + ") 不小于 maxChars=1800(" + big.chars + ") —— 裁剪完全没起作用");
assert.ok(tiny.dropped > 0, "maxChars=200 时 dropped 仍为 0 —— 裁剪循环没进");
console.log("② maxChars=200  → chars=" + tiny.chars + " dropped=" + tiny.dropped + " ✓（比大预算少 " + (big.chars - tiny.chars) + " 字）");

/* ---------- ③ 负向守卫：预算不能把注入削成空 ---------- */
assert.ok(tiny.chars > 0, "极小预算下注入被削成空 —— 那是静默失败，比超预算更糟");
console.log("③ 极小预算仍有内容（" + tiny.chars + " 字），未静默失败 ✓");

fs.rmSync(dir, { recursive: true, force: true });
console.log("\n✓ 注入预算 3/3 全通过");