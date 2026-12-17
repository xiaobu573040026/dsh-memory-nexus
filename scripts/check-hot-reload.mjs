#!/usr/bin/env node
/**
 * 热生效门禁（2026-12-18，v1.72.0）。
 *
 * 起因：v1.69–v1.71 连续修了三处「apply() 一次性挂载 ⇒ 开关不生效」的同型缺口
 * （zh-monitor / perf 探针 / req-probe）。按 A3「能进门禁的不写成文字规则」固化：
 *   ① lib/index.js 里每个 function apply*Section() 都必须在 refreshCaps() 体内被调用
 *      —— 否则配置变化不会触发重注册，就是下一个「设置不立即生效」。
 *   ② host/hooks/*.js 的 mount() 若调 ctx.on，必须返回 off disposer
 *      —— 否则调用方无法退订，关掉模块后钩子还在跑。
 * 判据保守：只查这两条结构事实，不做语义推断。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

function main() {
  const problems = [];
  /* ① apply*Section ⊆ refreshCaps 调用 */
  let idx = null;
  try { idx = fs.readFileSync(path.join(ROOT, "lib", "index.js"), "utf8"); } catch { console.log("✓ 找不到 index.js，跳过"); return 0; }
  const fns = [...idx.matchAll(/function (apply\w+Section)\(\)/g)].map((m) => m[1]);
  const ri = idx.indexOf("function refreshCaps()");
  if (ri < 0) { problems.push("refreshCaps() 不存在"); }
  else {
    /* refreshCaps 体：从函数头到下一个同级 function/const 声明前（用花括号深度截取） */
    const lines = idx.slice(ri).split("\n");
    let depth = 0, body = [], started = false;
    for (const l of lines) {
      for (const ch of l) { if (ch === "{") { depth++; started = true; } else if (ch === "}") depth--; }
      body.push(l);
      if (started && depth === 0) break;
    }
    const seg = body.join("\n");
    for (const f of fns) if (!new RegExp(f + "\\(\\)").test(seg)) problems.push("apply*Section 未被 refreshCaps 调用: " + f);
  }
  /* ② hooks mount 返回 off */
  const hooksDir = path.join(ROOT, "lib", "host", "hooks");
  if (fs.existsSync(hooksDir)) {
    for (const f of fs.readdirSync(hooksDir)) {
      if (!f.endsWith(".js")) continue;
      const src = fs.readFileSync(path.join(hooksDir, f), "utf8");
      if (!/export function mount\(/.test(src)) continue;
      if (!/ctx\.on\(/.test(src)) continue;
      if (!/return \{ ok: true, off \}/.test(src)) problems.push("hook mount 未返回 off: " + f);
    }
  }
  if (problems.length) {
    console.log("✗ 热生效门禁失败：");
    for (const p of problems) console.log("  · " + p);
    return 1;
  }
  console.log("✓ 热生效门禁通过（" + fns.length + " 个 apply*Section 均在 refreshCaps 内；hooks mount 均返回 off）");
  return 0;
}
process.exit(main());
