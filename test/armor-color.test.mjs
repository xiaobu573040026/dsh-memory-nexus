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

/* ===== 第二轮（2026-12-18）：破甲子插件**所有页面**的灰色系全部换掉 ===== */
/* 用户原话：「破甲子插件的所有页面的灰色系 所有都要更换」。上次只换了卡片图标和外层背景，*/
/* 页面里的文字/卡片/边框/按钮仍走 T.label/T.bg/T.line 宿主灰 —— 这次在破甲容器上重绑这些令牌。*/

test('13-shell：根容器带 data-nx-scope（供破甲主题规则挂载）', () => {
  assert.ok(/data-nx-scope/.test(SHELL), '13-shell 应有 data-nx-scope 属性');
  assert.ok(/"data-nx-scope"\s*:\s*scope/.test(SHELL) || /"data-nx-scope"\s*:\s*scope\b/.test(SHELL), 'data-nx-scope 应绑定当前 scope');
});

test('18-register：破甲 scope 重绑灰色令牌（浅色主题）', () => {
  const src = fs.readFileSync(new URL('../lib/client/18-register.js', import.meta.url), 'utf8');
  assert.ok(/\[data-nx-scope="armor"\]/.test(src), '应有 [data-nx-scope="armor"] 规则');
  const i = src.indexOf('[data-nx-scope="armor"]');
  const seg = src.slice(i, i + 700);
  for (const v of ['--dsw-alias-label-primary', '--dsw-alias-label-secondary', '--dsw-alias-label-tertiary', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3', '--dsw-alias-border-l1', '--dsw-alias-border-l2']) {
    assert.ok(seg.includes(v), '破甲 scope 应重绑 ' + v);
  }
});

test('18-register：破甲 scope 深色主题另有一套', () => {
  const src = fs.readFileSync(new URL('../lib/client/18-register.js', import.meta.url), 'utf8');
  assert.ok(/body\[data-ds-dark-theme\]\s+\[data-nx-scope="armor"\]/.test(src), '应有深色主题的破甲 scope 规则');
});

test('panel/theme.css：破甲页不再用灰作 accent / grad / accent-color / nav / badge', () => {
  const css = fs.readFileSync(new URL('../lib/panel/theme.css', import.meta.url), 'utf8');
  /* accent 必须是暖色，不是 label-primary 灰 */
  const m = css.match(/\[data-nx-plugin="armor"\]\s*\{([\s\S]*?)\}/);
  assert.ok(m, '应找到 [data-nx-plugin="armor"] 块');
  assert.ok(/--nx-accent:\s*#ff6b35/i.test(m[1]), '破甲 --nx-accent 应为暖色 #ff6b35');
  assert.ok(!/--nx-accent:\s*var\(--dsw-alias-label-primary\)/.test(m[1]), '破甲 accent 不应再用 label-primary 灰');
  assert.ok(!/--dsw-alias-label-secondary\)\s*0%,\s*var\(--dsw-alias-label-tertiary\)/.test(css), '破甲 --grad 不应再用灰阶渐变');
  assert.ok(!/\[data-nx-plugin="armor"\][^{]*input[^{]*\{[^}]*accent-color:\s*var\(--dsw-alias-label-secondary\)/.test(css), '破甲 accent-color 不应再用灰');
  assert.ok(!/\.nav-group\[data-nx-plugin="armor"\]\s+\.nav-label\s*>\s*i\s*\{[^}]*background:\s*var\(--dsw-alias-label-tertiary\)/.test(css), '破甲 nav dot 不应再用灰');
  assert.ok(!/\.nav-group\[data-nx-plugin="armor"\]\s+button\[aria-current="page"\]\s+\.badge\s*\{[^}]*background:\s*var\(--dsw-alias-label-secondary\)/.test(css), '破甲 badge 不应再用灰');
});

test('panel/theme.css：破甲页重绑文字/边框/底色灰变量为暖色', () => {
  const css = fs.readFileSync(new URL('../lib/panel/theme.css', import.meta.url), 'utf8');
  const m = css.match(/\[data-nx-plugin="armor"\]\s*\{([\s\S]*?)\}/);
  assert.ok(m, '应找到 armor 块');
  for (const v of ['--text', '--text-2', '--text-3', '--bg', '--bg-2', '--surface-2', '--surface-3', '--line', '--line-2', '--line-3', '--surface']) {
    assert.ok(m[1].includes(v + ':'), '破甲页应重绑 ' + v);
  }
});

test('02-tokens：激活态/品牌阴影不再写死紫色（跟随 --nx-accent）', () => {
  const t = fs.readFileSync(new URL('../lib/client/02-tokens.js', import.meta.url), 'utf8');
  assert.ok(!/rgba\(124,92,255,\.45\)/.test(t), 'brandMark 阴影不应写死紫');
  assert.ok(!/rgba\(124,92,255,\.22\)/.test(t), 'navBtnOn 背景不应写死紫');
});

/* ===== 第三轮（2026-12-18）：panel 破甲页的紫色/宿主灰残留也清掉 ===== */
test('panel/theme.css：破甲页重绑宿主灰令牌 + 紫色强调变量', () => {
  const css = fs.readFileSync(new URL('../lib/panel/theme.css', import.meta.url), 'utf8');
  const m = css.match(/\[data-nx-plugin="armor"\]\s*\{([\s\S]*?)\}/);
  assert.ok(m, '应找到 armor 块');
  for (const v of ['--dsw-alias-label-primary', '--dsw-alias-label-secondary', '--dsw-alias-label-tertiary', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3', '--dsw-alias-border-l2']) {
    assert.ok(m[1].includes(v + ':'), '破甲 panel 应重绑宿主令牌 ' + v);
  }
  assert.ok(/--violet:\s*#ff/i.test(m[1]), '破甲 --violet 应重绑暖色');
  assert.ok(/--violet-2:\s*#ff/i.test(m[1]), '破甲 --violet-2 应重绑暖色');
});

test('panel/theme.css：破甲页覆盖硬编码紫色（卡片微光 / 按钮 hover / primary 阴影）', () => {
  const css = fs.readFileSync(new URL('../lib/panel/theme.css', import.meta.url), 'utf8');
  assert.ok(/\[data-nx-plugin="armor"\]\s+\.card::before\s*\{[^}]*255,\s*107,\s*53/.test(css), '破甲页 .card::before 应覆盖为暖色');
  assert.ok(/\[data-nx-plugin="armor"\]\s+\.btn:hover\s*\{[^}]*255,\s*107,\s*53/.test(css), '破甲页 .btn:hover 应覆盖为暖色');
  assert.ok(/\[data-nx-plugin="armor"\]\s+\.btn\.primary\s*\{[^}]*255,\s*107,\s*53/.test(css), '破甲页 .btn.primary 阴影应覆盖为暖色');
});
