
"use strict";
const PREFIX = "%%PREFIX%%";
const state = { data: null, graph: null, filtered: [], page: "overview", selected: null };
const S = (sel, root) => (root || document).querySelector(sel);
const ALL = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString("zh-CN"));
const tok = (n) => (n == null ? "—" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n));

function toast(msg, kind) {
  const box = S("#toast");
  const el = document.createElement("div");
  el.className = kind || "";
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

/*
 * 401 = 宿主要登录（2026-12-13 加）。
 *
 * DSH 0.2.2-rc.5 起，webServer 的所有路由都要先过 host 鉴权层：
 *   - 未登录 → 路由虽已注册仍返回 401（不是 404 —— 这点很关键，
 *     404 才代表「路由没注册」，401 代表「注册了但你没身份」）
 *   - 登录方式：用 `dsh web` 打印的带 ?token= 的链接打开，或从
 *     设置 → 远程连接 复制链接
 *
 * 面板原来只会显示「HTTP 401」，用户看不出该做什么。这里换成可操作的话。
 */
async function api(path, opts) {
  const res = await fetch(PREFIX + path, Object.assign({ headers: { "content-type": "application/json" } }, opts || {}));
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (res.status === 401) {
    const err = new Error("宿主需要登录：请用 dsh web 打印的带 token 的链接打开本页（或从「设置 → 远程连接」复制链接）。" +
      " 路由本身已注册，401 只表示当前这个页面没有身份。");
    err.status = 401;
    throw err;
  }
  if (!res.ok) throw new Error((body && body.error) || ("HTTP " + res.status));
  return body;
}

function dot(level) {
  const el = S("#health");
  el.className = "dot " + (level === "ok" ? "ok" : level === "warn" ? "warn" : level === "bad" ? "bad" : "");
}

const KIND_COLORS = {
  fact: "#6ea8fe", preference: "#8b7bf7", rule: "#f2788a", procedure: "#6ddba0",
  decision: "#f5c26b", entity: "#59c6d8", note: "#9aa4b2", scene: "#c084fc", profile: "#f472b6"
};
const TRUST_ZH = { verified: "✓ 有证据", stated: "• 用户明说", inferred: "~ 推断", stale: "! 可能过期" };
const TRUST_COLOR = { verified: "var(--good)", stated: "var(--accent)", inferred: "var(--warn)", stale: "var(--bad)" };
const PAGE_META = {
  sessions: ["会话", "本机全部会话：谁撞过墙、谁该交接"],
  overview: ["概览", "记忆与上下文的全景"],
  context: ["上下文", "这一步会收到多少、哪些可以省"],
  memories: ["记忆", "逐条查看、编辑、编排关系"],
  graph: ["图谱", "关系网络与联想路径"],
  govern: ["治理", "收件箱、审计、画像"],
  insight: ["洞察", "上下文规模的趋势、热力与构成"],
  zhthinking: ["中文思考", "思考语言的闸门：判据、开关、实时统计"],
  armor: ["破甲", "宿主级政策注入：档位/强度/自适应升档/流守护，全部可观测"],
  tokensaver: ["省 Token", "确定性压缩工具输出 + 可逆回读 + 按子插件分账的建议"],
  settings: ["设置", "注入预算、检索权重、蒸馏阈值"]
};
