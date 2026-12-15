#!/usr/bin/env node
/**
 * 面板脚本语法检查（2026-12-14 适配模块化）。
 *
 * 背景：面板的 JS 原先是内联在 lib/panel.html 的 <script> 里，
 * 所以 node --check 检查不到，lint 也不查语法 —— 写错一个括号要打开浏览器才发现。
 *
 * 模块化后页面源码拆到 lib/panel/（shell.html + style.css + script-1..5.js），
 * 于是可以直接对每个 script 文件做语法编译，比解析 HTML 更准。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const SRC = path.join(ROOT, "lib", "panel");

if (!fs.existsSync(SRC)) {
  console.error("✗ 找不到 lib/panel/ 目录");
  process.exit(1);
}

const scripts = fs.readdirSync(SRC).filter(function (f) {
  return f.startsWith("script-") && f.endsWith(".js");
}).sort();

if (scripts.length === 0) {
  console.error("✗ lib/panel/ 里没有 script-N.js");
  process.exit(1);
}

let total = 0;
const bad = [];
for (const f of scripts) {
  const code = fs.readFileSync(path.join(SRC, f), "utf8");
  total += code.length;
  try {
    new vm.Script(code, { filename: f });
  } catch (error) {
    bad.push(f + ": " + String(error && error.message || error));
  }
}

if (bad.length) {
  console.error("✗ 面板脚本语法错误（" + bad.length + "/" + scripts.length + " 个文件）：");
  for (const b of bad) console.error("  " + b);
  process.exit(1);
}

console.log("✓ 面板脚本语法通过（" + scripts.length + " 个文件，" + total + " 字符）");
