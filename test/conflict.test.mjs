/*
 * 矛盾检测的用例集（2026-12-13）。
 *
 * 为什么要有这个文件：这套规则调了四轮才对，每一轮的失败都能被
 * 「我以为能判出但没判出」这一类误判掩盖。固化成用例，下次改规则先跑它。
 *
 * 判据不是「尽量多判出」，而是「该判的一个不漏、不该判的一个不误报」。
 * 所以下面 expect=false 的用例和 expect=true 的一样重要。
 */
import { detectConflict } from "../lib/core/conflict.js";

const CASES = [
  // ---- 应该判出矛盾 ----
  { a: "数据库端口 5432", b: "数据库端口 3306", expect: true, why: "纯中文主体 + 数字不同" },
  { a: "上下文窗口改成 100K", b: "上下文窗口应该是 1000000", expect: true, why: "数字带单位后缀" },
  { a: "prompt_too_long 报错 100001 > 100000", b: "prompt_too_long 报错 200001 > 200000", expect: true, why: "英文标识符 + 数字" },
  { a: "DSH v2.9.0 修了注入", b: "DSH v2.9.1 修了注入", expect: true, why: "版本号不同" },
  { a: "今天写了 3 个文件", b: "今天写了 5 个文件", expect: true, why: "数量变化" },
  { a: "API 超时 30 秒", b: "API 超时 60 秒", expect: true, why: "中文单位" },

  // ---- 不应该判出矛盾（误报比漏报更糟）----
  { a: "用户偏好中文注释", b: "今天天气不错", expect: false, why: "完全无关" },
  { a: "库里有 34 条记忆", b: "库里有 34 条记忆", expect: false, why: "完全相同" },
  { a: "用户偏好中文注释", b: "用户偏好英文注释", expect: false, why: "同主体但没数字，不判矛盾" },
  { a: "读文件用 read 工具", b: "写文件用 write 工具", expect: false, why: "不同操作" },
];

let pass = 0;
const fails = [];
for (const c of CASES) {
  const r = detectConflict(c.a, c.b);
  const got = !!(r && r.conflict);
  if (got === c.expect) { pass += 1; }
  else { fails.push({ ...c, got, why_detail: r ? r.why : "无共同主体" }); }
}

if (fails.length) {
  console.error("✗ 矛盾检测用例失败 " + fails.length + "/" + CASES.length);
  for (const f of fails) {
    console.error("  · " + f.why + "：期望 " + f.expect + " 得到 " + f.got + "（" + f.why_detail + "）");
    console.error("    " + f.a + " ↔ " + f.b);
  }
  process.exit(1);
}
console.log("✓ 矛盾检测 " + pass + "/" + CASES.length + " 全通过（含 " + CASES.filter((c) => !c.expect).length + " 条不该误报的）");