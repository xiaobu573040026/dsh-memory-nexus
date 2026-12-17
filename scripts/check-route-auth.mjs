#!/usr/bin/env node
/**
 * 路由鉴权门禁（2026-12-17，v1.67.0）。
 *
 * 起因：v1.66.0 修复 /perf/audit 时做了一次人工扫描，发现 26 条路由里它是
 * 唯一「带写语义却没 sameOrigin」的入口。人工扫描不会重复发生 —— 按 A3
 * 「能进门禁的不写成文字规则」把它固化：以后新增写路由漏守卫，构建直接红。
 *
 * 判据（保守，宁漏不误报）：
 *   · 路由块 = 从一个 `path: P + "..."` 到下一个 path 行之间
 *   · 写路由 = 块内出现 req.method !== "POST" / req.method === "POST"（明确拒 GET 的入口）
 *   · 写路由必须有 sameOrigin(req)
 *   · GET 路由（只读快照）跨源可达是有意设计：宿主 webServer 层已有登录鉴权，
 *     面板还要跨端口取数；这里只盯写语义。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const SRC = path.join(ROOT, "lib", "http", "routes.js");

function main() {
  let src = null;
  try { src = fs.readFileSync(SRC, "utf8"); } catch { console.log("✓ 找不到 routes.js，跳过"); return 0; }
  const lines = src.split("\n");
  const heads = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/path: P \+ "([^"]+)"/);
    if (m) heads.push({ path: m[1], line: i });
  }
  if (!heads.length) { console.log("✗ routes.js 里没解析到任何 path"); return 1; }
  const problems = [];
  for (let k = 0; k < heads.length; k++) {
    const start = heads[k].line;
    const end = k + 1 < heads.length ? heads[k + 1].line : lines.length;
    const seg = lines.slice(start, end).join("\n");
    const isWrite = /req\.method\s*(!==|===)\s*"POST"/.test(seg);
    if (!isWrite) continue;
    if (!/sameOrigin\(req\)/.test(seg)) problems.push(heads[k].path);
  }
  if (problems.length) {
    console.log("✗ 写路由缺 sameOrigin 守卫（新增写路由必须加跨源检查）：");
    for (const p of problems) console.log("  · POST " + p);
    console.log("\n修法：handler 开头补 `if (!sameOrigin(req)) return json(res, 403, { ok: false, error: \"cross-origin denied\" });`");
    return 1;
  }
  console.log("✓ 路由鉴权门禁通过（" + heads.length + " 条路由，写路由全部有 sameOrigin）");
  return 0;
}
process.exit(main());
