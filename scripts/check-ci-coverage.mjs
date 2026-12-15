#!/usr/bin/env node
/**
 * CI 覆盖检查（2026-12-13；2026-12-15 加 YAML 重复键判据）。
 *
 * 起因：`npm test` 里有 16 项，而 CI 只跑了 11 项 —— 少了
 *   check-dsh-compat / section-order / command / client / cli 五项。
 * 于是「本地全绿」和「CI 全绿」根本不是同一件事，而没人会发现。
 *
 * 判据：把 package.json 的 scripts.test 逐项拆开，每一项的脚本路径都必须出现在 ci.yml 里；
 * 反向也查一遍：ci.yml 里 `node <path>` 指到的文件必须真实存在（防止改名后 CI 静默空跑）。
 * 第三条（2026-12-15）：同一个 step 里不能有多个 `run:` 键 —— YAML 解析器只保留最后一个，
 *   实测 ci.yml 曾在一个 step 连写 8 个 run → 8 项门禁从没在 CI 里跑过，而本脚本的文本包含判定永远判绿。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8"); } catch { return null; } };

const pkg = JSON.parse(read("package.json"));
const ci = read(".github/workflows/ci.yml");
if (ci === null) {
  console.log("✓ 没有 ci.yml，跳过（本地仓库）");
  process.exit(0);
}

/* ① npm test 的每一项都要在 CI 里出现 */
const items = String(pkg.scripts.test).split("&&").map((s) => s.trim()).filter(Boolean);
const missing = [];
const npmFiles = [];
for (const it of items) {
  const m = it.match(/((?:scripts|test|bin)[\/][^\s]+?\.(?:mjs|js))/);
  if (!m) continue;
  npmFiles.push(m[1]);
  if (!ci.includes(m[1])) missing.push({ item: it, file: m[1] });
}

/* ② CI 指向的文件必须存在 */
const broken = [];
for (const m of ci.matchAll(/node (?:--test )?((?:scripts|test|bin)[^\s]+?\.(?:mjs|js))/g)) {
  if (!fs.existsSync(path.join(ROOT, m[1]))) broken.push(m[1]);
}

/* ③ 反向：CI 里引用的脚本也必须在 npm test 里（2026-12-15，audit-main P2）。
   之前只有「npm test ⊆ CI」单向 — CI 多跑的 check-imports/dead-exports/lint/manual-memory-value
   与 npm test 之间没有机制保证两边一致。 */
const ciFiles = [...new Set([...ci.matchAll(/node (?:--test )?((?:scripts|test|bin)[^\s]+?\.(?:mjs|js))/g)].map((m) => m[1]))];
const ciOnly = ciFiles.filter((f) => !npmFiles.includes(f));

/* ③ YAML 同一 step 里不能有多个 run: 键（2026-12-15，audit-main P0） */
const dupRun = [];
{
  const lines = ci.split("\n");
  let blockLine = -1, blockName = "", runs = 0;
  const flush = () => { if (blockLine >= 0 && runs > 1) dupRun.push("line " + blockLine + ": " + blockName + " (" + runs + " 个 run)"); };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s{6}-\s+name:\s*/.test(line)) { flush(); blockLine = i + 1; blockName = line.replace(/^\s*-\s*name:\s*/, "").trim(); runs = 0; }
    else if (/^\s+run:/.test(line)) runs += 1;
  }
  flush();
}

/* ④ 2026-12-15：test/ 下的 *.test.mjs 必须全部接入 npm test。
   起因：v1.1.1 新建的 test/context-cache.test.mjs 从来没进过 npm test / ci.yml
   （单跑通过 ≠ CI 里在跑）；同日盘点还发现 release-script / zh-ab-bench 也漏了。
   只覆盖 *.test.mjs；manual-* 与 debug-* 是人工脚本/调试脚本，不在此列。 */
const testDirFiles = fs.readdirSync(path.join(ROOT, "test")).filter((f) => f.endsWith(".test.mjs"));
const uncoveredTests = testDirFiles.filter((f) => !npmFiles.includes("test/" + f));

const problems = [];
if (uncoveredTests.length) problems.push({ kind: "test/ 有测试未接入 npm test（永远不会跑）", list: uncoveredTests });
if (missing.length) problems.push({ kind: "npm test 有、CI 没跑", list: missing.map((x) => x.file) });
if (broken.length) problems.push({ kind: "CI 指向不存在的文件", list: broken });
if (dupRun.length) problems.push({ kind: "YAML 同一 step 多个 run 键（会被解析器吞）", list: dupRun });
if (ciOnly.length) problems.push({ kind: "CI 有、npm test 没跑（双向覆盖缺口）", list: ciOnly });

if (!problems.length) {
  console.log("✓ CI 覆盖检查通过（npm test " + items.length + " 项全部在 CI 里，路径都存在，无重复 run 键）");
  process.exit(0);
}

console.error("✗ CI 覆盖不一致：");
for (const p of problems) {
  console.error("  [" + p.kind + "]");
  for (const x of p.list) console.error("    " + x);
}
process.exit(1);
