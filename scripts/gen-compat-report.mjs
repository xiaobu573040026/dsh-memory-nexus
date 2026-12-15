#!/usr/bin/env node
/**
 * 生成兼容审查报告（2026-12-13）。
 *
 * 为什么要有这个脚本：docs/compat-report-*.md 之前是手写的，
 * 于是在修复之后它仍然写着「工具注册 0」「客户端上报 319 分钟未上报」——
 * 一份记录「诊断说谎」的文档，自己也变成了过时信息。
 *
 * 规则：含实测数据的文档必须生成，不能手写。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const NL = String.fromCharCode(10);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const argv = process.argv.slice(2);
function arg(name) { const i = argv.indexOf("--" + name); return i >= 0 ? argv[i + 1] : null; }

function run(script, args) {
  try {
    return execFileSync(process.execPath, [path.join(ROOT, script)].concat(args || []), { encoding: "utf8", timeout: 180000 }).trim();
  } catch (error) {
    return "（跑不起来：" + String(error && error.message ? error.message : error).slice(0, 200) + "）";
  }
}

const port = arg("port");
const hostVersion = arg("host-version");
const compatArgs = [];
if (port) compatArgs.push("--port", port);
if (hostVersion) compatArgs.push("--host-version", hostVersion);
const compat = run("scripts/check-dsh-compat.mjs", compatArgs);
const doctor = run("bin/doctor.mjs");

let probe = {};
try { probe = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".dsh", "omnimem", "toolbox", "boot-probe.json"), "utf8")); } catch (e) { probe = {}; }

const snapshot = JSON.stringify({
  at: probe.at, stage: probe.stage, version: probe.version, pid: probe.pid, bootCount: probe.bootCount,
  routesRegistered: probe.routesRegistered, routesTotal: probe.routesTotal,
  toolsRegistered: probe.toolsRegistered, commandRegistered: probe.commandRegistered,
  injectState: probe.injectState,
  clientReport: probe.clientReport ? { at: probe.clientReport.at, ok: probe.clientReport.ok, failed: probe.clientReport.failed } : null
}, null, 2);

const lines = [
  "# DSH 插件工具箱 · DSH 兼容审查报告",
  "",
  "> 本文件由 scripts/gen-compat-report.mjs 自动生成，请勿手改 ——",
  "> 手写版本曾在修复之后仍写着「工具注册 0」，成了一份额外误导人的文档。",
  "",
  "生成时间: " + new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC",
  "宿主版本: " + (hostVersion || "未指定（建议加 --host-version）"),
  "插件版本: " + (probe.version || "?") + " · bootCount " + (probe.bootCount === undefined ? "?" : probe.bootCount),
  "",
  "## 一、兼容审查",
  "",
  "\u0060\u0060\u0060",
  compat,
  "\u0060\u0060\u0060",
  "",
  "## 二、doctor：去真实请求里验证（不看自己的日志）",
  "",
  "\u0060\u0060\u0060",
  doctor,
  "\u0060\u0060\u0060",
  "",
  "## 三、探针快照（判断「插件到底在不在跑」的唯一现场）",
  "",
  "\u0060\u0060\u0060json",
  snapshot,
  "\u0060\u0060\u0060",
  "",
  "## 四、读这份报告的三个要点",
  "",
  "| 判据 | 含义 |",
  "|---|---|",
  "| /api/* 返回 404 | 路由没注册 —— 插件问题 |",
  "| /api/* 返回 401 | 路由已注册，只是这次请求没有宿主身份 —— 平台鉴权 |",
  "| 探针 at 很旧 | 这份探针不能当活证据 —— 插件可能没跑起来 |",
  "",
  "> 一句话：先验证证据本身的时效，再相信证据说了什么。",
  ""
];

const file = path.join(ROOT, "docs", "compat-report.md");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, lines.join(NL), "utf8");
console.log("已生成 docs/compat-report.md（" + lines.join(NL).length + " 字符）");
