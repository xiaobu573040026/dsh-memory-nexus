#!/usr/bin/env node
/**
 * 一键安装：把DSH 插件工具箱装进 DSH profile，并做启动自检。
 *
 * 为什么需要它（2026-12-13，来自 best-memory-plugins 榜单的排名判据）：
 *   那份榜单把「Setup effort」列为独立判据，原文：
 *     「One install command beats a stack of background services, API keys and manual hook setup.」
 *   而我们之前要三步：npm install、手改 cordis.patch.yml、重启。
 *
 * 【2026-12-13 修正：DSH 的真实加载机制】**
 *   第一版脚本打算去改 profile 的 cordis.patch.yml（加 bundles 段），这是错的。实测：
 *     · profile/cordis.patch.yml 是**顶层 YAML 数组**（loader patch entries），没有 bundles 段
 *     · profile/cordis.yml 只有 221 字符，且不含 toolbox
 *     · profile/package.json 的 dependencies 里有 dsh-toolbox
 *     · 本包 package.json 有 dsh.bundle.patch = "cordis.patch.yml"
 *   也就是说：**DSH 通过 profile 的 dependencies 加载插件，插件的启用行由它自带的 patch 提供**。
 *   所以安装只需 `npm install`，**不需要碰 profile 的任何 yml**。
 *
 *   同理，dataDir 也不需要配：config.js 的 resolveDataDir 默认就是 ~/.dsh/omnimem/toolbox。
 *
 * 用法：
 *   node bin/install.mjs             # 安装（幂等，可重复跑）
 *   node bin/install.mjs --dry-run   # 只报告会改什么
 *   node bin/install.mjs --profile desktop
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);
const argv = process.argv.slice(2);
const has = (k) => argv.includes("--" + k);
const val = (k) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : null; };
const DRY = has("dry-run");

const HOME = process.env.USERPROFILE || process.env.HOME || os.homedir();
const DSH_ROOT = path.join(HOME, ".dsh");
const PROFILES = path.join(DSH_ROOT, "profiles");
const OMNIMEM = path.join(DSH_ROOT, "omnimem");
const pkgName = "dsh-toolbox";

function log(...a) { console.log(...a); }
function ok(msg) { log("  ✓ " + msg); }
function skip(msg) { log("  · " + msg); }
function warn(msg) { log("  ! " + msg); }

/* ---------- ① 找 profile ---------- */
if (!fs.existsSync(PROFILES)) {
  console.error("✗ 找不到 " + PROFILES + " —— DSH 装了但没创建 profile？先启动一次 DSH。");
  process.exit(1);
}
const profiles = fs.readdirSync(PROFILES).filter((d) => {
  try { return fs.statSync(path.join(PROFILES, d)).isDirectory(); } catch { return false; }
});
let profileName = val("profile");
if (!profileName) profileName = profiles.includes("desktop") ? "desktop" : profiles[0];
if (!profileName || !profiles.includes(profileName)) {
  console.error("✗ 找不到 profile「" + profileName + "」。现有的：" + profiles.join(", "));
  process.exit(1);
}
const profileDir = path.join(PROFILES, profileName);
log("profile: " + profileName + "  (" + profileDir + ")");

/* ---------- ② 装包（唯一必需的步骤） ---------- */
log("\n[1/3] 安装");
const profilePkgFile = path.join(profileDir, "package.json");
let profilePkg = {};
try { profilePkg = JSON.parse(fs.readFileSync(profilePkgFile, "utf8")); } catch { profilePkg = {}; }
const inDeps = !!(profilePkg.dependencies && profilePkg.dependencies[pkgName]);
const installedDir = path.join(profileDir, "node_modules", pkgName);
const installed = fs.existsSync(installedDir);

if (inDeps && installed) {
  skip(pkgName + " 已安装（dependencies 已登记，node_modules 已就位）");
} else if (DRY) {
  warn("会执行：npm install --save " + PKG_ROOT + "（在 " + profileDir + "）");
} else {
  try {
    execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "--save", PKG_ROOT], {
      cwd: profileDir, stdio: "inherit", timeout: 240000,
    });
    ok("已安装 " + pkgName);
  } catch (e) {
    console.error("✗ npm install 失败：" + String(e?.message ?? e));
    console.error("  手动执行：cd \"" + profileDir + "\" && npm install --save \"" + PKG_ROOT + "\"");
    process.exit(1);
  }
}

/* ---------- ③ 数据目录（会自动创建，这里提前建好便于检查） ---------- */
log("\n[2/3] 数据目录");
for (const sub of ["toolbox", "autonomy"]) {
  const d = path.join(OMNIMEM, sub);
  if (fs.existsSync(d)) { skip(d); }
  else if (DRY) { warn("会创建 " + d); }
  else { fs.mkdirSync(d, { recursive: true }); ok("创建 " + d); }
}
skip("（dataDir 默认就是 ~/.dsh/omnimem/toolbox，不需要配置）");

/* ---------- ④ 自检 ---------- */
log("\n[3/3] 自检");
try {
  const outText = execFileSync(process.execPath, [path.join(PKG_ROOT, "scripts", "check-imports.mjs")], { encoding: "utf8", timeout: 60000 });
  ok("导入完整性：" + String(outText).trim().slice(0, 70));
} catch (e) {
  warn("导入完整性检查失败（不影响安装）：" + String(e?.message ?? e).slice(0, 100));
}
try {
  const outText = execFileSync(process.execPath, [path.join(PKG_ROOT, "test", "smoke.mjs")], { encoding: "utf8", timeout: 180000 });
  ok("冒烟测试：" + String(outText).split("\n")[0]);
} catch (e) {
  warn("冒烟测试失败（可能缺网关，不影响安装）：" + String(e?.message ?? e).slice(0, 100));
}

log("\n" + (DRY ? "（dry-run，什么都没改）" : "✓ 安装完成"));
log("下一步：重启 DSH。重启后面板里能看到「DSH 插件工具箱」，工具列表会多出 toolbox_* 共 19 个。");
log("验证：随便问一句「用 toolbox_scan_memories 看看库里有什么」。");
if (DRY) log("去掉 --dry-run 再跑一次才会真正安装。");