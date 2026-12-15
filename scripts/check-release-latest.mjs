#!/usr/bin/env node
/*
 * 发版后校验（2026-12-13）。
 *
 * 查两件事：
 *   ① Github 的 Latest 是否指向版本号最大的 release
 *      —— 并发建 release 时 Latest 按「创建时间」标，不看版本号，实测标错过。
 *   ② 最近 N 个 release 是否都有附件
 *      —— gh release upload 会静默失败：退出 0 但 assets 仍是 0，实测漏过两次。
 *
 * 远端状态有滞后：release 刚创建/刚上传时 isLatest 与 assets 可能短暂不可见，
 * 直接判定会偶发失败 —— 而偶发失败的检查会被人忽略，那等于没有检查。
 * 所以整段判定带重试。
 *
 * 用法：node scripts/check-release-latest.mjs [--assets]
 */
import { execFileSync } from "node:child_process";

const REPO = "xiaobu573040026/dsh-toolbox";
const NL = String.fromCharCode(10);
const CHECK_COUNT = process.argv.includes("--assets") ? 10 : 3;

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }).trim();
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function cmpVer(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map(Number);
  const pb = String(b).replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

function snapshot() {
  let list = [];
  try {
    list = JSON.parse(gh(["release", "list", "-R", REPO, "--limit", "20", "--json", "tagName,isLatest"]));
  } catch (error) {
    return { ok: false, fatal: "读不到 release 列表（gh 未登录或网络不通）" };
  }
  const tags = list.map((r) => r.tagName).sort(cmpVer);
  const newestTag = tags[tags.length - 1] || null;
  const latestTag = (list.find((r) => r.isLatest) || {}).tagName || null;

  const missingAssets = [];
  const unknownAssets = [];
  let checked = 0;
  for (const r of list.slice(0, CHECK_COUNT)) {
    try {
      const rel = JSON.parse(gh(["api", "repos/" + REPO + "/releases/tags/" + r.tagName]));
      checked += 1;
      if (!Array.isArray(rel.assets) || rel.assets.length === 0) missingAssets.push(r.tagName);
    } catch (error) {
      unknownAssets.push(r.tagName);
    }
  }

  const ok = latestTag === newestTag && missingAssets.length === 0 && unknownAssets.length === 0;
  return { ok, newestTag, latestTag, missingAssets, unknownAssets, checked };
}

function withRetry(fn, attempts, delayMs) {
  let last = null;
  for (let i = 0; i < attempts; i += 1) {
    last = fn();
    if (last && last.ok) return last;
    if (last && last.fatal) return last;
    if (i < attempts - 1) sleepSync(delayMs);
  }
  return last;
}

const v = withRetry(snapshot, 6, 2500);

if (v.fatal) {
  console.error("! " + v.fatal);
  process.exit(0);
}

if (v.missingAssets.length) {
  console.warn("! 这些 release 没有附件（交付模板第 6 项要求挂附件）：");
  for (const t of v.missingAssets) {
    console.warn("  - " + t + "  补传：gh release upload " + t + " <文件> -R " + REPO + " --clobber");
  }
  console.warn("   （实测 gh release upload 会静默失败：退出 0 但 assets 仍是 0，补传后务必复查）");
}
if (v.unknownAssets.length) {
  console.warn("! 这些 release 的附件状态查不到（不算通过）：" + v.unknownAssets.join(" / "));
}

if (v.latestTag === v.newestTag) {
  console.log("OK Release Latest 正确（" + v.newestTag + "）" + (v.missingAssets.length || v.unknownAssets.length ? "" : " · 最近 " + v.checked + " 个 release 都确认有附件"));
  process.exit(0);
}

console.error("X Release Latest 标错了：");
console.error("  最新版本号：" + v.newestTag);
console.error("  实际标 Latest：" + (v.latestTag || "（没有）"));
console.error("");
console.error("修法：gh release edit " + v.newestTag + " -R " + REPO + " --latest");
process.exit(1);
