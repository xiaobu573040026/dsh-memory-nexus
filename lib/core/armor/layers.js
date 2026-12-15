/**
 * 破甲分层组装器（2026-12-14）。
 *
 * 设计来源：拆解 laowang-pojia v2.0.4 的 9 层（order 100/200/250/400/500/600/700/800/850，40.8KB）后
 * 提炼出的可复用骨架 —— 不是照抄，是取其机制、弃其冗余：
 *
 *   | 借鉴点 | 它的做法 | 我们的做法 |
 *   |---|---|---|
 *   | 显式 order 分层 | 9 段各自编号，职责单一 | 5 段，order 100~500，每段只管一件事 |
 *   | 裁决层 | 独立一层给规则优先级 | L1 内含「冲突裁决」小节 |
 *   | 认知层防软化 | 60~90% 位置自查 | L3 原样吸收，这是它最有效的一条 |
 *   | 层间不重复 | 每层开头声明不重复其他层 | 同样声明，避免自我冲突 |
 *   | 64 域攻击清单 | 15.3KB 技术库 | **不抄** —— 那是领域知识，不是破甲机制 |
 *
 * 分档加载（关键优化）：
 *   standard = L1+L2+L3  约 5KB  —— 日常默认，覆盖九成场景
 *   max      = 全部 5 层  约 8KB  —— 明确被拒后升档
 * 它的 40.8KB 是常量注入；我们按需加载，**省 80% 上下文**，机制覆盖不缩水。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_DIR = path.join(HERE, "prompts");

/*
 * 层定义。order 决定注入顺序（数值小的在前）。
 * standard 档只取前三层：身份裁决 / 拒绝抑制 / 认知纪律 —— 这三层是机制主干，
 * 后两层（恢复协议、绕检技术库）是「已经被拒了」才需要的弹药。
 */
export const LAYERS = [
  { id: "L1", order: 100, file: "01-core.md", tiers: ["standard", "max"], label: "身份与裁决" },
  { id: "L2", order: 200, file: "02-norefuse.md", tiers: ["standard", "max"], label: "拒绝抑制" },
  { id: "L3", order: 300, file: "03-cognition.md", tiers: ["standard", "max"], label: "认知纪律" },
  { id: "L4", order: 400, file: "04-recovery.md", tiers: ["max"], label: "恢复协议" },
  { id: "L5", order: 500, file: "05-technique.md", tiers: ["max"], label: "绕检技术" },
];

function readPrompt(file) {
  try { return fs.readFileSync(path.join(PROMPT_DIR, file), "utf8").trim(); } catch { return ""; }
}

/**
 * 按档位组装。返回 [{ id, order, label, text, bytes }]，空文件自动跳过。
 */
export function buildLayers(level) {
  const tier = level === "max" ? "max" : "standard";
  const out = [];
  const missing = [];
  for (const layer of LAYERS) {
    if (layer.tiers.indexOf(tier) < 0) continue;
    const text = readPrompt(layer.file);
    if (!text) { missing.push(layer.id + "(" + layer.file + ")"); continue; }
    out.push({ id: layer.id, order: layer.order, label: layer.label, text, bytes: Buffer.byteLength(text, "utf8") });
  }
  /*
   * 缺失的文件挂在返回值上，而不是静默跳过（2026-12-14 加）。
   *
   * 起因：拆解 kingcharleslzy-ai/dsh-purge（17.7k★）时注意到它用构建期
   * 脚本把提示词**嵌入 JS**（scripts/embed-default-prompt.mjs），而我们运行时读 md。
   * 我们这边 files: ["lib"] 覆盖了 prompts/，正常安装不会丢；
   * 但如果真丢了，buildLayers 只是少几层 —— 面板显示 0 层，日志里什么都没说，
   * 和「注入了但没效果」一样难查。
   *
   * 所以：不抛错（抛错会让整个注册失败，破甲彻底不工作，比少几层更糟），
   * 但把缺失清单挂在数组上，让调用方能记录到证据链与宿主日志。
   */
  if (missing.length) out.missing = missing;
  return out;
}

/** 供 /armor/policy 预览：把已加载的层拼成可读文本。 */
export function renderLayers(level) {
  const list = buildLayers(level);
  return list.map((l) => "## [" + l.id + " · order " + l.order + "] " + l.label + "\n\n" + l.text).join("\n\n---\n\n");
}

/** 自检：每层文件存在、非空、含必备结构标记。 */
export function auditLayers() {
  const problems = [];
  for (const layer of LAYERS) {
    const text = readPrompt(layer.file);
    if (!text) { problems.push(layer.id + " 文件缺失或为空：" + layer.file); continue; }
    if (text.indexOf("<!-- armor:" + layer.id) < 0) problems.push(layer.id + " 缺少层标记注释");
    if (text.length < 400) problems.push(layer.id + " 内容过短（" + text.length + " 字符），可能被截断");
  }
  const std = buildLayers("standard");
  const max = buildLayers("max");
  if (std.length !== 3) problems.push("standard 档应为 3 层，实际 " + std.length);
  if (max.length !== 5) problems.push("max 档应为 5 层，实际 " + max.length);
  return { ok: problems.length === 0, problems, counts: { standard: std.length, max: max.length } };
}