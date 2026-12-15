#!/usr/bin/env node
/**
 * 行尾一致性检查（2026-12-13）。
 *
 * 起因：仓库 314 个文件是 LF，而我用脚本改 lib/client.js 时把它们写成了 CRLF ——
 * git 于是认为整个文件都变了（2247 行删除 / 2381 行新增），真实改动只有 140 行。
 * `git diff -w` 能看出是纯行尾差异，但那是事后排查；没人会天天看 diff 统计。
 *
 * 更麻烦的是 CHANGELOG.md 变成混用（2023 行 CRLF + 1229 行 LF）：
 * 混用不报错，只在别人的编辑器里显示成乱码。
 *
 * 判据：仓库内文本文件统一 LF。例外：node_modules / .git / .ops-ultra / work。
 *
 * work/ 是临时工作区（AGENTS.md 第二十四原则），放第三方解包与一次性脚本，天然带 CRLF，
 * 不属于仓库产物。2026-12-14 加入排除 —— 起因：IG5 解包残留让本检查整片失败。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const SKIP = new Set(["node_modules", ".git", ".ops-ultra", "work"]);
const EXT = /\.(js|mjs|cjs|md|json|html|css|yml|yaml|txt)$/;

const bad = [];
function walk(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (SKIP.has(n)) continue;
    const p = path.join(dir, n);
    let st; try { st = fs.statSync(p); } catch { continue; }
    if (st.isDirectory()) { walk(p); continue; }
    if (!EXT.test(n)) continue;
    let text;
    try { text = fs.readFileSync(p, "utf8"); } catch { continue; }
    const crlf = (text.match(/\r\n/g) ?? []).length;
    const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
    if (crlf > 0) bad.push({ file: path.relative(ROOT, p).replace(/\\/g, "/"), crlf, lf, mixed: lf > 0 });
  }
}
walk(ROOT);

if (!bad.length) {
  console.log("✓ 行尾一致性通过（全部 LF）");
  process.exit(0);
}

console.error("✗ 发现 CRLF（仓库约定是 LF）：");
for (const b of bad) {
  console.error("  · " + b.file + " —— CRLF " + b.crlf + " 行" + (b.mixed ? "，且与 " + b.lf + " 行 LF 混用" : ""));
}
console.error("  修法见 scripts/check-eol.mjs 头部注释（用 Node 读写，别用 PowerShell）。");
process.exit(1);