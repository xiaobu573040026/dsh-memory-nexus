/**
 * 宿主版本探测。
 *
 * 唯一事实来源：<runtime>/runtime.json 的 desktopVersion。
 * 为什么不信 package.json 的 engines：那是「声明能装」，不是「实际在跑」。
 * 0.2.2 与 0.3.0 的钩子集合差别很大，靠声明判断会误判。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const RUNTIME_REL = path.join("dsh-runtimes", "dsh-primary-runtime", "runtime.json");

/** 把 "0.3.0-rc.1" 解析成 { major, minor, patch, pre } —— pre 为空表示正式版。 */
export function parseVersion(input) {
  const s = String(input || "").trim();
  const m = s.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] || "" };
}

/** 语义化比较：a < b 返回 -1，相等 0，a > b 返回 1。无法解析时返回 0。 */
export function compareVersion(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (const k of ["major", "minor", "patch"]) {
    if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  }
  if (!x.pre && !y.pre) return 0;
  if (!x.pre) return 1;   // 正式版 > 预发布
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : x.pre > y.pre ? 1 : 0;
}

/** 读取宿主版本。找不到 runtime.json 时返回 null（调用方自行降级）。 */
export function readHostVersion(homeDir) {
  /* os.homedir() 优先：PTC / 子进程里 process.env 可能是空的，但 homedir 仍可取。 */
  const home = homeDir || (() => { try { return os.homedir(); } catch { return ""; } })() || process.env.USERPROFILE || process.env.HOME || "";
  const file = path.join(home, ".dsh", RUNTIME_REL);
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    return { version: String(j.desktopVersion || ""), platform: j.platform || "", arch: j.arch || "", source: file };
  } catch {
    return null;
  }
}

/** 宿主主版本族："0.3" —— 用于「同族内钩子集合基本一致」的快速判断。 */
export function familyOf(version) {
  const p = parseVersion(version);
  return p ? p.major + "." + p.minor : "";
}
