/*
 * 破甲子插件配色（2026-12-18）。
 *
 * 用户反馈：破甲的图标和控制页面背景「是灰色系」，要求换成不同的好看颜色、不要灰。
 * 此前破甲模块卡 grad 写死 ["#71767f", "#a9aeb9"]（slate 中性灰），徽标、顶部彩条、
 * 边框、子页头彩条全由它派生 → 整块是灰的。而其它模块（如 perf 琥珀 #f59e0b）都是彩色。
 * 这与本仓库反复出现的「还是灰」投诉同源（见 check-ui-colors 起因），所以固化成门禁：
 *   ① 破甲 grad 两端颜色饱和度都必须够（灰的饱和度≈0）；
 *   ② PageArmor 外层必须重绑 --nx-accent（让数字/滑块/flash 跟破甲同色）；
 *   ③ PageArmor 必须有一层非灰的着色背景。
 * 判据用 HSL 饱和度这种可证伪的硬指标，不用「看起来像不像灰」的主观判断。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const SHELL = fs.readFileSync(new URL('../lib/client/13-shell.js', import.meta.url), 'utf8');
const SETTINGS = fs.readFileSync(new URL('../lib/client/11-page-settings.js', import.meta.url), 'utf8');
const BUILT = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

/* return 容器在函数头 50+ 行之后，窗口太小会漏（上一版踩过），按 return 定位。 */
function armorReturnSeg() {
  const i = SETTINGS.indexOf('function PageArmor');
  assert.ok(i > 0, '应找到 PageArmor');
  const ri = SETTINGS.indexOf('return h("div", { style: {', i);
  assert.ok(ri > i, 'PageArmor 应有 return 容器');
  return SETTINGS.slice(ri, ri + 800);
}

function hexToHsl(hex) {
  const m = String(hex).match(/^#?([0-9a-f]{6})$/i);
  assert.ok(m, '需要 6 位 hex，实际：' + hex);
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let s = 0;
  if (d !== 0) s = d / (1 - Math.abs(mx + mn - 1));
  return { s: s * 100 };   // 只要饱和度
}

test('破甲模块卡 grad 是彩色（两端饱和度都 > 30），不是灰系', () => {
  const i = SHELL.indexOf('id: "armor"');
  assert.ok(i > 0, '应找到 armor 模块定义');
  const seg = SHELL.slice(i, i + 260);
  const gm = seg.match(/grad:\s*\[\s*"#([0-9a-fA-F]{6})"\s*,\s*"#([0-9a-fA-F]{6})"/);
  assert.ok(gm, 'armor 应有 grad:["#xxxxxx","#xxxxxx"]，实际片段：' + seg.split('\n').slice(0,3).join(' | '));
  const s0 = hexToHsl(gm[1]).s, s1 = hexToHsl(gm[2]).s;
  assert.ok(s0 > 30 && s1 > 30, '破甲 grad 仍是灰系（饱和度 ' + s0.toFixed(0) + '/' + s1.toFixed(0) + '，需 >30）');
});

test('破甲控制页 PageArmor 外层重绑 --nx-accent 为熔岩色（页面强调色随破甲）', () => {
  assert.ok(/--nx-accent"\s*:\s*"#ff6b35"/.test(armorReturnSeg()), 'PageArmor 外层应把 --nx-accent 重绑成破甲熔岩色 #ff6b35');
});

test('破甲控制页有一层非灰的熔岩着色背景', () => {
  const seg = armorReturnSeg();
  assert.ok(/background:\s*"linear-gradient/.test(seg) && /color-mix\(in srgb,\s*#ff6b35/.test(seg), 'PageArmor 外层应有破甲色的非灰着色背景');
});

test('bundle 已重建：破甲熔岩色同步进 client.js', () => {
  const i = SHELL.indexOf('id: "armor"');
  const gm = SHELL.slice(i, i + 260).match(/grad:\s*\[\s*"#([0-9a-fA-F]{6})"/);
  assert.ok(gm, '先跑上面两条');
  assert.ok(BUILT.includes('#' + gm[1]), 'client.js 应含破甲主色 #' + gm[1] + '（改源码后需 build-client）');
});

/* 破甲在另外两个位置也有品牌色：注册表主题变量、会话标签胶囊。一并断言，防止它们回灰。 */
test('注册表 18-register 的 armor 主题三值都非灰', () => {
  const src = fs.readFileSync(new URL('../lib/client/18-register.js', import.meta.url), 'utf8');
  const m = src.match(/armor:\s*\[\s*"#([0-9a-fA-F]{6})",\s*"#([0-9a-fA-F]{6})",\s*"#([0-9a-fA-F]{6})"/);
  assert.ok(m, '18-register 应有 armor 三值色板');
  const sats = [m[1], m[2], m[3]].map((h) => hexToHsl(h).s);
  assert.ok(sats.every((s) => s > 30), 'armor 主题色板仍含灰（饱和度 ' + sats.map((x) => x.toFixed(0)).join('/') + '）');
});

test('会话标签胶囊 14-conv-tabs 的破甲色非灰', () => {
  const src = fs.readFileSync(new URL('../lib/client/14-conv-tabs.js', import.meta.url), 'utf8');
  const m = src.match(/c:\s*"#([0-9a-fA-F]{6})",\s*n:\s*"破甲"/);
  assert.ok(m, 'conv-tabs 应有破甲胶囊色');
  assert.ok(hexToHsl(m[1]).s > 30, '破甲胶囊仍是灰（饱和度 ' + hexToHsl(m[1]).s.toFixed(0) + '）');
});
