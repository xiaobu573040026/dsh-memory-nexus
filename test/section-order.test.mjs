/**
 * systemPrompt 小节 order 的探测契约（2026-12-13）。
 *
 * 为什么单独测这个：order 决定「我们的规则是系统提示里的最后一句还是中间一句」。
 * 排在宿主段落之前 → recency 打折 → 规则被忽略，而且**不会有任何报错**。
 * 原来硬编码 10270，现在运行时探测；探测本身必须被测试，否则等于又回到「靠运气」。
 *
 * 契约（照 dsh-zh-thinking v0.10.0 的 probeHostOrder）：
 *   · 方法不存在 / 抛错 / 返回非有限数 → 回退常量，绝不抛异常给插件加载
 *   · 返回值低于兜底 → 取兜底（不能因为宿主报了个小数字就排到前面）
 *   · 返回值高于兜底 → 取 hostMax + 1000（始终排在宿主所有段之后）
 */
import assert from "node:assert/strict";
import { resolveSectionOrder, HOST_SECTION_MAX_FALLBACK, SECTION_ORDER_FALLBACK } from "../lib/index.js";

let pass = 0;
const fails = [];
function check(name, fn) {
  try { fn(); pass += 1; }
  catch (e) { fails.push({ name, msg: String(e && e.message ? e.message : e) }); }
}

check("宿主没有 getSectionOrder → 回退兜底", () => {
  assert.equal(resolveSectionOrder({ systemPrompt: {} }, {}), SECTION_ORDER_FALLBACK);
  assert.equal(resolveSectionOrder(null, {}), SECTION_ORDER_FALLBACK);
});

check("宿主上界 20000 → order 至少 21000（排在它之后）", () => {
  const reg = { systemPrompt: { getSectionOrder: () => 20000 } };
  const v = resolveSectionOrder({ systemPrompt: reg.systemPrompt }, {});
  assert.ok(v >= 21000, "order=" + v + " 没能在宿主上界 20000 之后");
});

check("宿主上界低于兜底 → 取兜底（不因小数字排到前面）", () => {
  const reg = { systemPrompt: { getSectionOrder: () => 5000 } };
  assert.equal(resolveSectionOrder({ systemPrompt: reg.systemPrompt }, {}), SECTION_ORDER_FALLBACK);
});

check("getSectionOrder 抛错 → 回退，绝不把异常抛给加载", () => {
  const reg = { systemPrompt: { getSectionOrder: () => { throw new Error("boom"); } } };
  assert.equal(resolveSectionOrder({ systemPrompt: reg.systemPrompt }, {}), SECTION_ORDER_FALLBACK);
});

check("getSectionOrder 返回 NaN / 字符串 → 回退", () => {
  assert.equal(resolveSectionOrder({ systemPrompt: { getSectionOrder: () => NaN } }, {}), SECTION_ORDER_FALLBACK);
  assert.equal(resolveSectionOrder({ systemPrompt: { getSectionOrder: () => "20000" } }, {}), SECTION_ORDER_FALLBACK);
});

check("sctx 没有时退到 ctx.systemPrompt", () => {
  const ctx = { systemPrompt: { getSectionOrder: () => 30000 } };
  assert.ok(resolveSectionOrder(null, ctx) >= 31000);
});

check("兜底常量本身高于宿主实测上界 10200", () => {
  assert.ok(SECTION_ORDER_FALLBACK > HOST_SECTION_MAX_FALLBACK);
});

if (fails.length) {
  console.error("✗ section order 契约失败 " + fails.length + "/" + (pass + fails.length));
  for (const f of fails) console.error("  · " + f.name + "\n    " + f.msg);
  process.exit(1);
}
console.log("✓ section order 契约 " + pass + "/" + pass + " 全通过（探测/回退/防排前）");