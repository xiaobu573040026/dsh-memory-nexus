#!/usr/bin/env node
/**
 * UI 视觉规则检查（2026-12-13）。
 *
 * 两条规则来自用户明确要求：
 *   ① 开关与选项用**原生 DSH 控件样式**（switch 36×20 / 分段选项），不要自制按钮冒充；
 *   ② **图表不得使用灰色系** —— 灰在深色底上既不可读也不表意。
 *
 * 为什么需要机器检查：这两条都极容易回退。
 * 实测这一轮：趋势线、环形、热力、柱状原本**全部**用 T.label1 / T.label2（=文字色）做数据色，
 * 也就是灰色 —— 而没有任何测试会因此变红。
 *
 * 判据（都是文本层面的确定性问题，不做启发式猜测）：
 *   · client.js：background / stroke / fill / stopColor 里不许出现 T.label1|T.label2|T.label3
 *   · client.js：不许再有 type: \"checkbox\"（应该用 Switch 组件）
 *   · panel.html：图表相关类（.heat .cell / .bar）的 background 不许用 --text-3
 *   · panel.html：checkbox 必须包在 class=\"sw\" 的标签里（原生开关）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* 2026-12-14 模块化：面板源码从 lib/panel.html 拆到 lib/panel/ 目录。 */
function readPanelSource() {
  const dir = path.join(ROOT, "lib", "panel");
  const parts = [];
  const shell = fs.readFileSync(path.join(dir, "shell.html"), "utf8");
  parts.push(shell.replace("%%STYLE%%", fs.readFileSync(path.join(dir, "style.css"), "utf8")));
  for (let i = 1; i <= 5; i += 1) {
    const f = path.join(dir, "script-" + i + ".js");
    if (fs.existsSync(f)) parts.push(fs.readFileSync(f, "utf8"));
  }
  return parts.join("\n");
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const problems = [];

function read(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { return null; }
}

/* ---------- client.js ---------- */
const client = read("lib/client.js");
if (client) {
  const lines = client.split("\n");
  lines.forEach((line, i) => {
    const n = i + 1;
    /* 人工允许标注：`ui-allow: chrome` 表示这一处是界面装饰（徽标底、状态点），不是图表数据 */
    /* 允许标注可以写在本行或上一行（注释通常另起一行） */
    if (/ui-allow:\s*chrome/.test(line)) return;
    if (i > 0 && /ui-allow:\s*chrome/.test(lines[i - 1])) return;
    /* SVG 文字元素的 fill 是文字色，不是数据色 —— 上一行或本行出现 h("text" 就跳过 */
    const isSvgText = /h\("text"/.test(line) || (i > 0 && /h\("text"/.test(lines[i - 1]));
    /*
     * 数据色不许用文字灰 —— 但必须只看**属性值**：
     * 同一行里 `background: T.bg1, color: T.label1` 是「浅底 + 正文色」，完全正确，
     * 第一版按行判断把它误报成灰数据色（13 条里 9 条是这种）。
     * 所以逐个属性取值区间（从 `prop:` 到下一个 `key:` 或行尾）再判。
     */
    const propRe = /(background|stroke|fill|stopColor)\s*:/g;
    let pm;
    while ((pm = propRe.exec(line)) !== null) {
      const rest = line.slice(pm.index + pm[0].length);
      const stop = rest.search(/,\s*[A-Za-z_$][\w$]*\s*:/);
      const value = stop >= 0 ? rest.slice(0, stop) : rest;
      if (isSvgText && pm[1] === "fill") continue;
      if (/T\.label[123]\b/.test(value)) {
        problems.push("lib/client.js:" + n + " 属性 " + pm[1] + " 的值用了文字灰 → 换成 ACCENT / ACCENT_2 / CHART");
      }
    }
    if (/type:\s*"checkbox"/.test(line)) {
      problems.push("lib/client.js:" + n + " 用了原生 checkbox → 换成 h(Switch, ...)");
    }
  });
}

/* ---------- panel.html ---------- */
const panel = readPanelSource();
if (panel) {
  const lines = panel.split("\n");
  lines.forEach((line, i) => {
    const n = i + 1;
    /* 图表类规则里的背景不许是灰 */
    if (/^\.heat \.cell \{|^\.bar \{/.test(line.trim()) && /--text-3/.test(line)) {
      problems.push("lib/panel.html:" + n + " 图表背景用了 --text-3（灰）→ 改用 --accent 派生色");
    }
    /* checkbox 必须包在 .sw 开关里（CSS 选择器定义那行除外） */
    if (/type="checkbox"/.test(line) && !/class="sw"/.test(line) && !/^\s*\.sw/.test(line)) {
      problems.push("lib/panel.html:" + n + " checkbox 没包在 class=\"sw\" 里 → 不是原生开关样式");
    }
  });
}

if (!problems.length) {
  console.log("✓ UI 视觉规则通过（原生开关/分段 · 图表无灰）");
  process.exit(0);
}

console.error("✗ UI 视觉规则不满足（" + problems.length + " 处）：");
for (const p of problems) console.error("  · " + p);
process.exit(1);