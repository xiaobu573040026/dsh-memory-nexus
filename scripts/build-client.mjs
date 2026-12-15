#!/usr/bin/env node
/**
 * 客户端 bundle 构建（2026-12-14 模块化）。
 *
 * 背景：lib/client.js 是 3404 行的单文件 bundle —— 宿主用
 *   window.__ModuleLoader__.load({ id, factory })
 * 加载它，factory 里 return module.exports。宿主只认这一个文件路径
 * （package.json 的 exports["./client"]），所以**产物必须是单文件**。
 *
 * 但源码不该是单文件。现在拆成 lib/client/ 下 19 个片段，按文件名排序拼接：
 *   00-head → 01-constants → 02-tokens → 03-fetch → 04-ui-kit
 *   → 05..11 七个页面 → 12-icons → 13-shell
 *   → 14-conv-tabs / 15-input-dock / 16-header-pill / 17-settings-section
 *   → 18-register（收尾）
 *
 * 拼接是**纯文本连接**（`parts.join("\n")`，片段之间一个换行），不插其它分隔符。
 * scripts/check-client-build.mjs 守着这条：产物和源码不一致就报错。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const SRC = path.join(ROOT, "lib", "client");
const OUT = path.join(ROOT, "lib", "client.js");

const files = fs.readdirSync(SRC)
  .filter((f) => f.endsWith(".js"))
  .sort();

if (files.length === 0) {
  console.error("✗ lib/client/ 里没有源文件");
  process.exit(1);
}

const parts = files.map((f) => fs.readFileSync(path.join(SRC, f), "utf8"));
const out = parts.join("\n");

fs.writeFileSync(OUT, out, "utf8");

console.log("✓ 客户端 bundle 已生成：" + files.length + " 个片段 → lib/client.js（" + out.split("\n").length + " 行，" + Buffer.byteLength(out) + " 字节）");
