#!/usr/bin/env node
/**
 * 客户端 bundle 一致性检查（2026-12-14）。
 *
 * 为什么要这条：lib/client.js 是**构建产物**（由 lib/client/ 下 19 个片段拼接），
 * 但宿主只认这个单文件路径。改了源码忘了跑 `node scripts/build-client.mjs`，
 * 后果是「代码改了、界面没变」—— 这种不一致最难查，因为源码看起来是对的。
 *
 * 判据：产物 === 源码按文件名排序拼接。不等就报错并给出第一个差异位置。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const SRC = path.join(ROOT, "lib", "client");
const OUT = path.join(ROOT, "lib", "client.js");

const files = fs.readdirSync(SRC).filter((f) => f.endsWith(".js")).sort();
const expected = files.map((f) => fs.readFileSync(path.join(SRC, f), "utf8")).join("\n");
const actual = fs.readFileSync(OUT, "utf8");

if (expected === actual) {
  console.log("✓ 客户端 bundle 与源码一致（" + files.length + " 个片段，" + actual.split("\n").length + " 行）");
  process.exit(0);
}

let at = -1;
for (let i = 0; i < Math.min(expected.length, actual.length); i += 1) {
  if (expected[i] !== actual[i]) { at = i; break; }
}
console.error("✗ lib/client.js 与 lib/client/ 源码不一致");
console.error("  期望 " + expected.length + " 字符，实际 " + actual.length + " 字符，首个差异在 " + at);
console.error("  修法：node scripts/build-client.mjs");
process.exit(1);
