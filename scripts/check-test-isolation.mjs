#!/usr/bin/env node
/**
 * 测试隔离检查（2026-12-13）。
 *
 * 背景：同一个模式让 CI 红了三次 ——
 *   1. 3.11.0 把 minCoverage 从 0 改成 0.3 → smoke 的注入测试全挂
 *   2. 3.14.0 修了 smoke（显式关 minCoverage）
 *   3. 3.16.1 的 manual-memory-value 又挂：pinned 上限默认 3，测试存了 4 条 pinned
 *
 * 共同点：**测试依赖「生产默认值恰好合我的意」**。
 * 默认值是给生产用的，它会随版本变化；测试不该跟着变。
 *
 * 所以这条检查扫描 test/ 下所有 composeInjection / createHarness 调用，
 * 凡是传了 config.inject 但没显式写 maxPinnedItems / maxChars 的，都提示补上。
 *
 * 为什么只查这两个键：它们直接影响「注入里有什么」，是最容易让断言假失败的两个。
 * minCoverage 属于 recall，也在查（见 CONFIG_KEYS）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const TEST_DIR = path.join(ROOT, "test");

/** 这些键一旦依赖默认值，断言就可能随版本变化而假失败 */
const CONFIG_KEYS = ["maxPinnedItems", "maxChars"];
const RECALL_KEYS = ["minCoverage"];

const warnings = [];
const files = fs.readdirSync(TEST_DIR).filter((f) => f.endsWith(".mjs"));

for (const f of files) {
  const src = fs.readFileSync(path.join(TEST_DIR, f), "utf8");
  const lines = src.split(/\r?\n/);

  lines.forEach((line, i) => {
    if (!/composeInjection\(|createHarness\(/.test(line)) return;
    // 从这一行往后看 30 行，找 config 里的 inject / recall 块
    const window = lines.slice(i, i + 30).join(" ");
    // 只有当它确实传了 inject 或 recall 配置时才检查（不传 = 用全套默认，那是另一回事）
    if (!/inject:\s*\{|recall:\s*\{/.test(window)) return;

    /*
     * 只检查「传了具体配置但漏了关键键」的情况。
     *
     * 跳过两类（它们是显式意图，不是遗漏）：
     *   · inject: { enabled: false } —— 注入关掉了，maxChars/maxPinnedItems 用不上
     *   · recall: {} —— 空对象 = 明确表示「我要全默认」
     *
     * 第一版没做这个区分，报了 12 处，其中 7 处是这两类误报。
     * 检查一旦噪声太多就会被无视 —— 那等于没有检查。
     */
    const injectBlock = window.match(/inject:\s*\{[^}]*\}/);
    if (injectBlock && !/enabled:\s*false/.test(injectBlock[0]) && !/^inject:\s*\{\s*\}$/.test(injectBlock[0].trim())) {
      for (const k of CONFIG_KEYS) {
        if (!injectBlock[0].includes(k)) {
          warnings.push({ file: f, line: i + 1, key: "inject." + k, text: injectBlock[0].trim().slice(0, 70) });
        }
      }
    }
    const recallBlock = window.match(/recall:\s*\{[^}]*\}/);
    if (recallBlock && !/^recall:\s*\{\s*\}$/.test(recallBlock[0].trim())) {
      for (const k of RECALL_KEYS) {
        if (!recallBlock[0].includes(k)) {
          warnings.push({ file: f, line: i + 1, key: "recall." + k, text: recallBlock[0].trim().slice(0, 70) });
        }
      }
    }
  });
}

if (!warnings.length) {
  console.log("✓ 测试隔离检查通过（" + files.length + " 个测试文件，配置依赖都显式声明）");
  process.exit(0);
}

console.log("! 测试隔离提醒 " + warnings.length + " 处（不阻断，但要意识到）：");
for (const w of warnings) {
  console.log("  " + w.file + ":" + w.line + "  缺 " + w.key);
  console.log("    " + w.text);
}
console.log("");
console.log("这些地方依赖了生产默认值。默认值会随版本变，测试断言就跟着假失败（已发生 3 次）。");
console.log("修法：显式写出你需要的值，把「测什么」和「默认值是什么」分开。");
// 只提醒不阻断：历史上这些测试确实是用默认值跑通的，强制要求会把正常用例也卡住
process.exit(0);