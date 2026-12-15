#!/usr/bin/env node
/**
 * 通过 GitHub API 推送（2026-12-13）。
 *
 * 为什么需要它：git push 走 HTTPS 在本机反复报
 *   `fatal: TLS connect error: error:0A000126:SSL routines::unexpected eof while reading`
 * 而 `gh api` 走同一台机器却能连通 —— 说明卡的是 git 的传输通道，不是网络本身。
 * 没有 SSH key，也不想为了推送去改安全设置。
 *
 * 这个脚本用 Git Data API 把本地 HEAD 的**最终状态**推上去：
 *   ① 逐个改动文件创建 blob
 *   ② 基于远程 tree 创建新 tree
 *   ③ 创建 commit（parent = 远程 HEAD）
 *   ④ PATCH refs/heads/main
 *
 * **代价**：多个本地 commit 会被压成一个（历史丢失，内容不丢）。
 * 所以它只作为**兜底通道**：正常时用 git push，git 不通时才用它。
 *
 * 用法：node scripts/push-via-api.mjs [--dry-run]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const REPO = "xiaobu573040026/dsh-toolbox";
const DRY = process.argv.includes("--dry-run");

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts }).trim();
}

function ghApi(args, input) {
  const argv = ["api", ...args];
  if (input !== undefined) argv.push("--input", "-");
  return execFileSync("gh", argv, {
    cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    input: input === undefined ? undefined : JSON.stringify(input),
  }).trim();
}

const localHead = sh("git", ["rev-parse", "HEAD"]);
const remoteHead = ghApi(["repos/" + REPO + "/commits/main", "--jq", ".sha"]);

console.log("local  " + localHead.slice(0, 7));
console.log("remote " + remoteHead.slice(0, 7));
if (localHead === remoteHead) { console.log("已同步，无需推送"); process.exit(0); }

// 改动文件列表（相对远程 HEAD）
const nameStatus = sh("git", ["diff", "--name-status", remoteHead, localHead]);
const entries = nameStatus.split(/\r?\n/).filter(Boolean).map((line) => {
  const parts = line.split("\t");
  return { status: parts[0][0], file: parts[parts.length - 1] };
});
console.log("改动文件 " + entries.length + " 个");

if (DRY) {
  entries.forEach((e) => console.log("  " + e.status + " " + e.file));
  process.exit(0);
}

// 远程 tree 作为基底
const remoteCommit = JSON.parse(ghApi(["repos/" + REPO + "/git/commits/" + remoteHead]));
const baseTree = remoteCommit.tree.sha;

const treeEntries = [];
for (const e of entries) {
  if (e.status === "D") {
    treeEntries.push({ path: e.file, mode: "100644", type: "blob", sha: null });
    continue;
  }
  const abs = path.join(ROOT, e.file);
  if (!fs.existsSync(abs)) continue;
  const content = fs.readFileSync(abs);
  const blob = JSON.parse(ghApi(
    ["repos/" + REPO + "/git/blobs", "-X", "POST"],
    { content: content.toString("base64"), encoding: "base64" }
  ));
  const mode = fs.statSync(abs).mode & 0o111 ? "100755" : "100644";
  treeEntries.push({ path: e.file, mode, type: "blob", sha: blob.sha });
  process.stdout.write(".");
}
console.log("");

const newTree = JSON.parse(ghApi(
  ["repos/" + REPO + "/git/trees", "-X", "POST"],
  { base_tree: baseTree, tree: treeEntries }
));

// commit message 用本地 HEAD 的（含正文）
const msg = sh("git", ["log", "-1", "--pretty=%B", localHead]);
const newCommit = JSON.parse(ghApi(
  ["repos/" + REPO + "/git/commits", "-X", "POST"],
  { message: msg, tree: newTree.sha, parents: [remoteHead] }
));

ghApi(
  ["repos/" + REPO + "/git/refs/heads/main", "-X", "PATCH"],
  { sha: newCommit.sha, force: false }
);

console.log("✓ 已推送 " + newCommit.sha.slice(0, 7));
console.log("  注意：多个本地 commit 被压成一个，历史未保留。");