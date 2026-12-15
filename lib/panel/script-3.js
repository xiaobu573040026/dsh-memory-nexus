
"use strict";

/* ---------------------------------------------------------------- 记忆列表 */
const KIND_LIST = ["fact", "preference", "rule", "procedure", "decision", "entity", "note", "scene", "profile"];
const LEVEL_ZH = { ok: "正常", warn: "偏满", critical: "临界", unknown: "未设窗口", empty: "暂无数据" };
const KIND_ZH = { fact: "事实", preference: "偏好", rule: "规则", procedure: "流程", decision: "决定", entity: "实体", note: "笔记", scene: "场景", profile: "画像" };
let selectsReady = false;

function ensureSelects() {
  if (selectsReady) return;
  const d = state.data || {};
  const kinds = new Set((d.overview && d.overview.kinds || []).map((k) => k.kind));
  KIND_LIST.forEach((k) => kinds.add(k));
  S("#mKind").innerHTML = '<option value="">全部类型</option>' + Array.from(kinds).map((k) =>
    '<option value="' + esc(k) + '">' + esc(k) + " · " + esc(KIND_ZH[k] || "") + "</option>").join("");
  const scopes = new Set();
  const map = d.overview && d.overview.scopes;
  if (map) Object.keys(map).forEach((k) => scopes.add(k));
  (d.memories || []).forEach((m) => scopes.add(m.scope));
  S("#mScope").innerHTML = '<option value="">全部作用域</option>' + Array.from(scopes).map((k) =>
    '<option value="' + esc(k) + '">' + esc(k) + "</option>").join("");
  selectsReady = true;
}

function applyFilter() {
  const d = state.data;
  if (!d) return;
  const q = S("#mSearch").value.trim().toLowerCase();
  const kind = S("#mKind").value;
  const trust = S("#mTrust").value;
  const scope = S("#mScope").value;
  const onlyPinned = S("#mPinned").checked;
  state.filtered = (d.memories || []).filter((m) => {
    if (kind && m.kind !== kind) return false;
    if (trust && m.trust !== trust) return false;
    if (scope && m.scope !== scope) return false;
    if (onlyPinned && !m.pinned) return false;
    if (q) {
      const hay = (m.text + " " + (m.title || "") + " " + (m.tags || []).join(" ")).toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  });
  renderMemories();
}

function renderMemories() {
  const d = state.data;
  if (!d) return;
  ensureSelects();
  const rows = state.filtered || [];
  S("#mCount").textContent = "显示 " + rows.length + " / 共 " + (d.memories || []).length + " 条（库里 " + fmt(d.overview && d.overview.memories) + " 条活跃）";
  S("#badge-mem").textContent = fmt(d.overview && d.overview.memories);
  S("#mList").innerHTML = rows.map((m) =>
    '<div class="item click" data-id="' + esc(m.id) + '">' +
      '<div class="row">' +
        '<span class="pill" style="color:' + (KIND_COLORS[m.kind] || "var(--text-2)") + ';border-color:' + (KIND_COLORS[m.kind] || "var(--line)") + '">' + esc(KIND_ZH[m.kind] || m.kind) + "</span>" +
        '<span class="pill ' + (m.trust === "verified" ? "verified" : m.trust === "stated" ? "stated" : m.trust === "stale" ? "stale" : "inferred") + '">' + esc(TRUST_ZH[m.trust] || m.trust) + "</span>" +
        (m.layer && m.layer !== "L1" ? '<span class="pill">' + esc(m.layer) + "</span>" : "") +
        (m.pinned ? '<span class="pill" title="置顶：每次都注入">★</span>' : "") +
        '<span class="mono muted" style="font-size:11px">' + esc(m.id) + "</span>" +
        '<span class="spacer"></span>' +
        '<span class="muted" style="font-size:11px">' + esc(String(m.updatedAt || "").slice(0, 16).replace("T", " ")) + "</span>" +
      "</div>" +
      '<div class="x">' + esc(String(m.text || "").slice(0, 240)) + "</div>" +
      '<div class="row wrap" style="margin-top:6px;gap:6px">' +
        '<span class="muted" style="font-size:11px">' + esc(m.scope) + "</span>" +
        (m.tags || []).map((t) => '<span class="pill" style="font-size:10px">#' + esc(t) + "</span>").join("") +
        '<span class="muted" style="font-size:11px">用过 ' + (m.useCount || 0) + " 次</span>" +
      "</div>" +
    "</div>"
  ).join("") || '<div class="empty">没有匹配的记忆。换个筛选条件，或者点右上角「新建」。</div>';
  ALL("#mList .item.click").forEach((el) => el.addEventListener("click", () => openMemory(el.dataset.id)));
}

/* ---------------------------------------------------------------- 详情 / 编辑 */
let editingId = null;

function field(label, name, value, type, hint) {
  const id = "f-" + name;
  const input = type === "area"
    ? '<textarea id="' + id + '" rows="4">' + esc(value == null ? "" : value) + "</textarea>"
    : type === "check"
      ? '<label class="sw"><input type="checkbox" id="' + id + '"' + (value ? " checked" : "") + ' /><span class="sw-track"><span class="sw-thumb"></span></span></label>'
      : '<input id="' + id + '" type="' + (type || "text") + '" value="' + esc(value == null ? "" : value) + '" />';
  return '<div class="field"' + (type === "area" ? ' style="grid-column:1/-1"' : "") + '><label for="' + id + '">' + esc(label) +
    (hint ? ' <span class="muted" style="font-size:11px">' + esc(hint) + "</span>" : "") + "</label>" + input + "</div>";
}

function kindOptions(cur) {
  return KIND_LIST.map((k) => '<option value="' + k + '"' + (k === cur ? " selected" : "") + ">" + k + " · " + (KIND_ZH[k] || "") + "</option>").join("");
}
function trustOptions(cur) {
  return ["verified", "stated", "inferred", "stale"].map((k) =>
    '<option value="' + k + '"' + (k === cur ? " selected" : "") + ">" + k + " · " + (TRUST_ZH[k] || "") + "</option>").join("");
}

function openNew() {
  editingId = null;
  S("#dlgTitle").textContent = "新建记忆";
  S("#dlgBody").innerHTML = [
    '<div class="grid c2">',
    field("类型", "kind", "fact", "select"),
    field("信任等级", "trust", "stated", "select"),
    field("作用域", "scope", "global", "text", "global / project:名字 / session:名字 / custom:名字"),
    field("标题（可空）", "title", "", "text"),
    '</div>',
    field("正文", "text", "", "area", "必填。写能被将来复用的完整一句话，不要写「探索过 X」。"),
    field("标签", "tags", "toolbox", "text", "逗号分隔"),
    field("证据", "evidence", "", "text", "选 verified 时必填：文件:行号 / 命令 / 观测原文"),
    field("置顶", "pinned", false, "check", "置顶项每回合都注入，慎用"),
  ].join("");
  const ksel = S("#f-kind");
  ksel.outerHTML = '<select id="f-kind">' + kindOptions("fact") + "</select>";
  const tsel = S("#f-trust");
  tsel.outerHTML = '<select id="f-trust">' + trustOptions("stated") + "</select>";
  S("#dlgFoot").innerHTML = '<button class="btn primary" id="btnSaveMem">保存</button><span class="spacer"></span><button class="btn" id="dlgX2">取消</button>';
  S("#btnSaveMem").addEventListener("click", saveMemory);
  S("#dlgX2").addEventListener("click", closeDlg);
  S("#dlg").showModal();
  S("#f-text").focus();
}

function openMemory(id) {
  const d = state.data;
  const m = (d && d.memories || []).find((x) => x.id === id);
  if (!m) return;
  editingId = id;
  S("#dlgTitle").textContent = "记忆 " + id;
  S("#dlgBody").innerHTML = [
    '<div class="grid c2">',
    field("类型", "kind", m.kind, "select"),
    field("信任等级", "trust", m.trust, "select"),
    field("作用域", "scope", m.scope, "text"),
    field("标题", "title", m.title || "", "text"),
    '</div>',
    field("正文", "text", m.text, "area"),
    field("标签", "tags", (m.tags || []).join(","), "text"),
    field("证据", "evidence", m.evidence || "", "text"),
    field("置顶", "pinned", !!m.pinned, "check"),
    '<div class="grid c2" style="grid-column:1/-1">',
    field("删除理由", "reason", "", "text", "删除前必填：为什么删（写进审计）"),
    field("硬删除", "hard", false, "check", "勾上则物理清除，恢复不了"),
    '</div>',
    '<div class="mono muted" style="grid-column:1/-1;font-size:11px">创建 ' + esc(String(m.createdAt || "").slice(0, 19)) +
      " · 更新 " + esc(String(m.updatedAt || "").slice(0, 19)) + " · 用过 " + (m.useCount || 0) + " 次 · source=" + esc(JSON.stringify(m.source || {})) + "</div>",
  ].join("");
  S("#f-kind").outerHTML = '<select id="f-kind">' + kindOptions(m.kind) + "</select>";
  S("#f-trust").outerHTML = '<select id="f-trust">' + trustOptions(m.trust) + "</select>";
  S("#dlgFoot").innerHTML =
    '<button class="btn primary" id="btnSaveMem">保存</button>' +
    '<button class="btn danger" id="btnForget">删除</button>' +
    '<span class="spacer"></span>' +
    '<button class="btn" id="btnLink">加关系</button>' +
    '<button class="btn" id="dlgX2">关闭</button>';
  S("#btnSaveMem").addEventListener("click", saveMemory);
  S("#btnForget").addEventListener("click", forgetMemory);
  S("#btnLink").addEventListener("click", linkFrom);
  S("#dlgX2").addEventListener("click", closeDlg);
  S("#dlg").showModal();
}

function closeDlg() { try { S("#dlg").close(); } catch { /* 对话框可能已关闭，忽略 */ } editingId = null; }

async function saveMemory() {
  const payload = {
    action: editingId ? "update" : "save",
    id: editingId,
    kind: S("#f-kind").value,
    trust: S("#f-trust").value,
    scope: S("#f-scope").value.trim() || "global",
    title: S("#f-title").value.trim(),
    text: S("#f-text").value.trim(),
    tags: S("#f-tags").value.split(",").map((x) => x.trim()).filter(Boolean),
    evidence: S("#f-evidence").value.trim(),
    pinned: S("#f-pinned").checked,
  };
  if (!payload.text) return toast("正文不能为空", "bad");
  try {
    let out;
    if (editingId) {
      out = await api("/memory", { method: "POST", body: JSON.stringify({ action: "update", id: editingId, patch: {
        kind: payload.kind, trust: payload.trust, scope: payload.scope, title: payload.title,
        text: payload.text, tags: payload.tags, evidence: payload.evidence, pinned: payload.pinned } }) });
    } else {
      out = await api("/memory", { method: "POST", body: JSON.stringify(payload) });
      editingId = out.memory && out.memory.id;
    }
    toast(out.created ? "已新建" : "已保存", "ok");
    closeDlg();
    await refresh();
  } catch (e) { toast(e.message, "bad"); }
}

async function forgetMemory() {
  if (!editingId) return;
  const reason = S("#f-reason").value.trim();
  const hard = S("#f-hard").checked;
  if (reason.length < 4) return toast("删除理由至少 4 个字（会写进审计）", "bad");
  if (hard && !confirm("硬删除会物理清除 " + editingId + "，且不进墓碑。确定？")) return;
  try {
    const out = await api("/memory", { method: "POST", body: JSON.stringify({ action: "forget", id: editingId, reason: reason, hard: hard }) });
    toast(out.hard ? "已硬删除 " + editingId : "已软删除 " + editingId + "（可恢复）", "ok");
    closeDlg();
    await refresh();
  } catch (e) { toast(e.message, "bad"); }
}

async function linkFrom() {
  if (!editingId) return;
  const to = prompt("连到哪条记忆？（输入目标 id，如 m-1a2b3c4d5e）");
  if (!to) return;
  const rel = prompt("关系类型：related / supersedes / depends / part-of / contradicts", "related") || "related";
  try {
    const out = await api("/memory", { method: "POST", body: JSON.stringify({ action: "link", from: editingId, to: to.trim(), rel: rel.trim() }) });
    toast("已建边 → " + to.trim(), "ok");
    await refresh();
  } catch (e) { toast(e.message, "bad"); }
}
