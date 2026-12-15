
"use strict";

/* ---------------------------------------------------------------- 概览 */
/**
 * 近 7 天趋势柱。为什么用 div 高度而不是 canvas：
 * 这 14 根柱子要跟着主题变量变色、要能被浏览器原生 tooltip 命中，canvas 两样都得手写。
 */
function renderTrend(d) {
  const rows = Array.isArray(d.trend) ? d.trend : [];
  const host = S("#trend");
  if (!host) return;
  if (!rows.length) { host.innerHTML = '<div class="muted" style="grid-column:1/-1">还没有活动数据。</div>'; return; }
  let max = 1;
  rows.forEach((r) => { max = Math.max(max, Number(r.memories) || 0, Number(r.events) || 0); });
  host.innerHTML = rows.map((r) => {
    const mem = Number(r.memories) || 0;
    const ev = Number(r.events) || 0;
    const h1 = Math.round((ev / max) * 100);
    const h2 = Math.round((mem / max) * 100);
    return '<div class="tcol" title="' + esc(r.date) + '：事件 ' + ev + ' 条 · 新增记忆 ' + mem + ' 条">' +
      '<span class="tnum">' + ((ev + mem) ? (ev + mem) : "") + '</span>' +
      '<div class="tbars"><i class="b-ev" style="height:' + h1 + '%"></i><i class="b-mem" style="height:' + h2 + '%"></i></div>' +
      '<span class="tlabel">' + esc(r.label || r.date) + '</span></div>';
  }).join("");
}

/** 运行 KPI：四个数字回答「插件到底替我整理了多少、省了多少」。 */
function renderKpi(d) {
  const m = d.metrics || {};
  const o = d.overview || {};
  const ts = d.toolStats || {};
  const turns = (m.recent || []).length;
  const totalSaving = (Number(m.saving) || 0) + (Number(m.cleanupSaving) || 0) + (Number(m.archiveSaving) || 0);
  const rows = [
    ["观测到的 turn", turns ? fmt(turns) + " 个" : "—", "每个 turn 记一行 metrics"],
    ["整理次数", (Number(m.cleanup) || 0) + (Number(m.archive) || 0) + (Number(m.folds) || 0) + " 次",
      "注入 " + (m.cleanup || 0) + " · 归档 " + (m.archive || 0) + " · 折叠 " + (m.folds || 0)],
    ["累计预计节省", totalSaving ? tok(totalSaving) + " token" : "—", "按每次整理的预估节省累加"],
    ["工具被调用", ts.calls ? fmt(ts.calls) + " 次" : "0 次", Object.keys(ts.byName || {}).length ? Object.keys(ts.byName || {}).length + " 种工具用过" : "还没用过"],
  ];
  S("#kpi").innerHTML = rows.map((r) => '<div class="k muted">' + r[0] + '</div><div class="v">' + esc(r[1]) + '</div>').join("");
}

/*
 * Headline 层（2026-12-13 加）：控制台最顶部那 3~5 个数字。
 *
 * 依据《Building Dashboards for AI Agent Systems》(2026-05) 的三层架构 + 基线对比：
 *   原文「92% 的成功率在基线 98% 时报警，在 91% 时毫无意义」。
 * 所以每个数字下面都写「7 天前：xx」—— 没有对比的仪表盘只能靠人记基线。
 *
 * 状态色约定：good=青绿 / warn=琥珀 / bad=粉红 / unknown=灰（不许把 unknown 画成 good）。
 */
const HEADLINE_COLOR = { good: "var(--good)", warn: "#ffb800", bad: "var(--accent-3)", unknown: "var(--text-3)" };
const HEADLINE_MARK = { good: "●", warn: "◐", bad: "▲", unknown: "○" };

function renderHeadline() {
  const box = S("#headline");
  const vbox = S("#headlineVerdict");
  if (!box || !vbox) return;
  // headline 单独拉一次：它是最高层，不该等 state 那一大包
  fetch(PREFIX + "/headline").then(function (r) { return r.json(); }).then(function (h) {
    if (!h || !h.ok) { vbox.textContent = "健康度读取失败：" + ((h && h.error) || "未知"); return; }
    const bad = (h.items || []).filter(function (i) { return i.status === "bad"; }).length;
    vbox.innerHTML = '<span style="color:' + (bad ? "var(--accent-3)" : (h.verdict.indexOf("数据不足") >= 0 ? "var(--text-3)" : "var(--good)")) + '">' +
      esc(h.verdict) + '</span>' +
      '<span class="muted" style="font-weight:400;margin-left:8px">样本：最近 ' + ((h.windowSamples && h.windowSamples.recent) || 0) +
      " 条 / 基线 " + ((h.windowSamples && h.windowSamples.baseline) || 0) + " 条</span>";
    box.innerHTML = (h.items || []).map(function (i) {
      const color = HEADLINE_COLOR[i.status] || "var(--text-3)";
      const mark = HEADLINE_MARK[i.status] || "○";
      const val = i.value === null || i.value === undefined ? "—" : (i.value + (i.unit || ""));
      let sub = "";
      if (i.baseline !== null && i.baseline !== undefined) {
        sub = "7 天前 " + i.baseline + (i.unit || "");
        if (i.delta && i.delta.dir !== "flat") sub += " (" + (i.delta.pct > 0 ? "+" : "") + i.delta.pct + "%)";
      } else {
        sub = "还没有基线";
      }
      return '<div class="stat" style="box-shadow:inset 3px 0 0 ' + color + '" title="' + esc(i.hint || "") + '">' +
        '<div class="k">' + esc(i.label) + '</div>' +
        '<div class="v" style="color:' + color + '">' + mark + ' ' + esc(val) + '</div>' +
        '<div class="s">' + esc(sub) + '</div>' +
      '</div>';
    }).join("");
  }).catch(function () { vbox.textContent = "健康度接口不可达"; });
}

/*
 * 子插件入口卡片（2026-12-14 UI 重构加）。
 *
 * 设计原则：每张卡片必须有一个**实时数字**，不是静态图标。
 * 其次：能拿到的数据用真的，拿不到的明说「进入查看」—— 不假造数字。
 * 第三：卡片挂 data-nx-plugin，于是图标与主数字自动用该子插件的主题色。
 */
function renderPluginCards() {
  const box = S("#pluginCards");
  if (!box) return;
  const d = state.data || {};
  const o = d.overview || {};
  const ctx = d.context || {};
  const sum = ctx.summary || {};
  const totals = sum.totals || {};
  const budget = ctx.budget || {};
  const cfg = d.config || {};

  /* 上下文水位：优先用真实 usage，其次估算；拿不到就是 null（显示 —，不编 0%） */
  let water = null;
  try {
    const used = Number(totals.tokens) || 0;
    const win = Number(budget.windowTokens) || 0;
    if (win > 0 && used >= 0) water = Math.min(1, used / win);
  } catch (e) { water = null; }
  const waterText = water === null ? "—" : Math.round(water * 100) + "%";
  const waterLevel = water === null ? "等待观测" : water < 0.6 ? "健康" : water < 0.85 ? "偏高" : "危险";

  /* 破甲：armor.snapshot() 有 level / policyBytes / budget */
  const armor = d.armor || {};
  const armorOn = !!(cfg.armor && cfg.armor.enabled !== false);
  const armorLevel = armor.level || (cfg.armor && cfg.armor.hcotLevel) || "standard";
  const armorBytes = Number(armor.policyBytes) || 0;
  /* 破甲 num 用策略段字节数（数字好扫），档位与开关放 sub */
  const armorText = armorOn && armorBytes > 0
    ? (armorBytes >= 1024 ? (armorBytes / 1024).toFixed(1) + "K" : String(armorBytes))
    : "—";
  const armorSub = armorOn
    ? (armorLevel === "max" ? "max 档策略段" : "standard 档策略段")
    : "未启用（不影响其他插件）";

  /* 中文思考：state 里没有实时 CJK 比例，只用配置状态；比例去子页看 */
  const zh = cfg.zhThinking || {};
  const zhOn = zh.enabled !== false;
  const zhMode = zh.mode || "enforce";
  /* num 位置只放短词：长短语会换行、破坏卡片对齐 */
  const zhText = zhOn ? (zhMode === "monitor" ? "监控" : "强制") : "—";
  const zhSub = zhOn ? (zhMode === "monitor" ? "只统计不改流" : "约束思考语言") : "未启用";

  /* 性能：perf.snapshot() 有 host（探针）与 cached（审计缓存） */
  const perf = d.perf || {};
  const reg = d.registration || {};
  const toolCount = (d.toolStats && d.toolStats.calls) || 0;
  const perfOn = !!(cfg.perf && cfg.perf.enabled !== false);

  const cards = [
    {
      id: "memory", icon: "🧠", name: "记忆",
      num: fmt(o.memories),
      sub: "条活跃 · 关系边 " + fmt(o.edges),
      bar: o.memories > 0 ? Math.min(100, (o.memories / 500) * 100) : 0,
      page: "memories",
    },
    {
      id: "context", icon: "📊", name: "上下文",
      num: waterText,
      sub: "水位 · " + waterLevel,
      bar: water === null ? 0 : water * 100,
      page: "context",
    },
    {
      id: "zh", icon: "✍️", name: "中文思考",
      num: zhText,
      sub: zhSub,
      bar: zhOn ? (zhMode === "monitor" ? 50 : 100) : 0,
      page: "zhthinking",
    },
    {
      id: "armor", icon: "🛡️", name: "破甲",
      num: armorText,
      sub: armorSub,
      bar: armorOn ? (armorLevel === "max" ? 100 : 60) : 0,
      page: "armor",
    },
    {
      id: "perf", icon: "⚡", name: "性能",
      num: fmt(toolCount),
      sub: "工具调用 · " + (reg.ok != null ? reg.ok + " 个工具就绪" : "—"),
      bar: perfOn ? 35 : 0,
      page: "insight",
    },
  ];

  box.innerHTML = cards.map(function (c) {
    return '<button class="nxcard" data-nx-plugin="' + c.id + '" data-goto="' + c.page + '">' +
      '<div class="nxcard-ico">' + c.icon + '</div>' +
      '<div class="nxcard-name">' + esc(c.name) + '</div>' +
      '<div class="nxcard-num">' + esc(c.num) + '</div>' +
      '<div class="nxcard-sub">' + esc(c.sub) + '</div>' +
      '<div class="nxcard-bar"><i style="width:' + Math.max(0, Math.min(100, c.bar)) + '%"></i></div>' +
    "</button>";
  }).join("");

  ALL(".nxcard").forEach(function (el) {
    el.addEventListener("click", function () { goPage(el.dataset.goto); });
  });
}

function renderOverview() {
  renderPluginCards();
  renderHeadline();
  const d = state.data;
  if (!d) return;
  const o = d.overview || {};
  const stats = [
    ["活跃记忆", fmt(o.memories), (o.total > o.memories ? "含 " + (o.total - o.memories) + " 条已删（墓碑）" : "全部可检索")],
    ["关系边", fmt(o.edges), o.scenes ? "场景 " + o.scenes + " 张" : "还没建场景"],
    ["收件箱", fmt(o.inbox), o.inbox ? "待你确认" : "空的"],
    ["画像", o.profileReady ? "就绪" : "未就绪", o.profileReady ? "L3 已提炼" : "偏好/规则还不够"],
    ["磁盘", ((o.disk && o.disk.totalBytes) ? (o.disk.totalBytes / 1024).toFixed(0) + " KB" : "—"), (o.disk && o.disk.files ? o.disk.files.length + " 个文件" : "")],
  ];
  renderTrend(d);
  renderKpi(d);
  S("#stats").innerHTML = stats.map((s) =>
    '<div class="stat"><div class="k">' + s[0] + '</div><div class="v">' + esc(s[1]) + '</div><div class="s">' + esc(s[2]) + '</div></div>'
  ).join("");

  const kinds = o.kinds || [];
  const totalKind = kinds.reduce((a, b) => a + b.count, 0) || 1;
  S("#kindBar").innerHTML = kinds.map((k) =>
    '<i style="width:' + (k.count / totalKind * 100).toFixed(2) + '%;background:' + (KIND_COLORS[k.kind] || "#9aa4b2") + '" title="' + esc(k.kind) + " " + k.count + '"></i>'
  ).join("");
  S("#kindLegend").innerHTML = kinds.map((k) =>
    '<span><i style="background:' + (KIND_COLORS[k.kind] || "#9aa4b2") + '"></i>' + esc(k.kind) + " " + k.count + "</span>"
  ).join("") || '<span class="muted">还没有记忆</span>';

  const layers = o.layers || [];
  const trusts = o.trusts || [];
  S("#layerTrust").innerHTML =
    layers.map((l) => '<div class="k">' + esc(l.layer) + '</div><div class="v">' + fmt(l.count) + " 条</div>").join("") +
    trusts.map((t) => '<div class="k">' + esc(t.mark) + " " + esc(t.trust) + '</div><div class="v">' + fmt(t.count) + " 条</div>").join("");

  const inj = d.injection || {};
  S("#injMeta").textContent = inj.text
    ? "字符 " + inj.chars + " · token 估算 " + inj.tokens + " · 条目 " + (inj.items || []).length + " · 裁剪 " + (inj.dropped || 0)
    : "当前配置下注入为空（或库里还没有记忆）";
  S("#injBody").textContent = inj.text || "—";

  S("#events").innerHTML = (d.events || []).map((e) =>
    '<div class="item"><div class="row"><span class="pill">' + esc(e.role || e.kind || "?") + '</span><span class="muted mono">' +
    esc(String(e.at || "").slice(0, 19)) + '</span></div><div class="x">' + esc(String(e.text || "").slice(0, 260)) + "</div></div>"
  ).join("") || '<div class="empty">还没有事件。发出第一条消息后这里会出现逐字捕获的原始流水。</div>';

  S("#badge-mem").textContent = fmt(o.memories);
  S("#badge-inbox").textContent = fmt(o.inbox);
}

/* ---------------------------------------------------------------- 上下文 */
function renderContext() {
  const d = state.data;
  if (!d) return;
  const c = d.context || {};
  const b = c.budget || {};
  const s = c.summary || {};
  const arc = S("#gaugeArc");
  const C = 2 * Math.PI * 40;
  arc.setAttribute("stroke-dasharray", String(C));
  if (b.available && b.ratio != null) {
    const frac = Math.min(1, b.ratio);
    arc.setAttribute("stroke-dashoffset", String(C * (1 - frac)));
    arc.setAttribute("stroke", b.level === "critical" ? "var(--bad)" : b.level === "warn" ? "var(--warn)" : "var(--accent)");
    S("#ctxUsed").textContent = (b.ratio * 100).toFixed(1) + "%";
    S("#ctxNote").textContent = "已用 " + fmt(b.used) + " / " + fmt(b.windowTokens) + " token（估算）";
  } else {
    arc.setAttribute("stroke-dashoffset", String(C));
    S("#ctxUsed").textContent = s.available ? tok(s.totals && s.totals.tokens) : "—";
    S("#ctxNote").textContent = s.available ? "token 估算（未设窗口大小，不显示百分比）" : "还没有观测到上下文";
  }
  S("#badge-ctx").textContent = b.available && b.ratio != null ? (b.ratio * 100).toFixed(0) + "%" : (s.available ? tok(s.totals && s.totals.tokens) + "t" : "—");
  S("#badge-ctx").title = b.available && b.ratio != null ? "窗口已用 " + (b.ratio * 100).toFixed(0) + "%（估算）" : "已用 token（估算）；未设窗口大小，所以不显示百分比";
  try {
    const recentAll = (d.metrics && d.metrics.recent) || [];
    const peakTok = recentAll.reduce((a, x) => Math.max(a, Number(x.tokens) || 0), 0);
    S("#badge-insight").textContent = peakTok ? tok(peakTok) + "t" : "—";
    S("#badge-insight").title = peakTok ? "最近 " + recentAll.length + " 个 turn 的峰值 " + peakTok + " token（估算）" : "还没有 turn 指标";
  } catch { /* 徽章失败不影响主流程 */ }
  S("#ctxMeta").innerHTML =
    '<div class="k muted">消息条数</div><div class="v">' + (s.available ? fmt(s.totals.count) : "—") + "</div>" +
    '<div class="k muted">观测时间</div><div class="v mono">' + esc(String(s.at || "—").slice(0, 19)) + "</div>" +
    '<div class="k muted">级别</div><div class="v">' + esc(LEVEL_ZH[b.level] || b.level || "—") + "</div>";

  const segs = s.segments || [];
  const segTotal = segs.reduce((a, x) => a + x.tokens, 0) || 1;
  const SEG_COLORS = { system: "#8b7bf7", user: "#6ea8fe", assistant: "#6ddba0", tool: "#f5c26b", injected: "#f2788a" };
  S("#segBar").innerHTML = segs.map((x) =>
    '<i style="width:' + (x.tokens / segTotal * 100).toFixed(2) + '%;background:' + (SEG_COLORS[x.key] || "#9aa4b2") + '" title="' + esc(x.label) + " " + x.tokens + '"></i>'
  ).join("");
  S("#segLegend").innerHTML = segs.map((x) =>
    '<span><i style="background:' + (SEG_COLORS[x.key] || "#9aa4b2") + '"></i>' + esc(x.label) + " " + fmt(x.tokens) + "t / " + x.count + " 条</span>"
  ).join("") || '<span class="muted">—</span>';

  const plan = (c.plan && c.plan.plan) || [];
  const planMax = Math.max(1, ...plan.map((x) => Number(x.tokens) || 0));
  // 横条长度 ∝ token 数：一眼看出「哪一条最值得折」，比只写数字快。
  S("#plan").innerHTML = plan.map((p) => {
    const w = Math.max(3, Math.round((Number(p.tokens) || 0) / planMax * 100));
    const tone = p.risk === "low" ? "var(--good)" : p.risk === "medium" ? "var(--warn)" : "var(--bad)";
    return '<div class="item"><div class="row"><span class="pill ' + (p.risk === "low" ? "verified" : p.risk === "medium" ? "inferred" : "stale") + '">' +
      esc(p.risk) + '</span><strong>第 ' + (p.index + 1) + ' 条</strong><span class="muted mono">' + fmt(p.tokens) + 't</span>' +
      '<span class="spacer"></span><span class="muted">可省 ' + fmt(Math.max(0, p.tokens - 80)) + 't · ' + esc(p.action) + '</span></div>' +
      '<div class="bar" style="margin:6px 0 4px"><i style="width:' + w + '%;background:' + tone + '"></i></div>' +
      '<div class="x muted">' + esc(p.preview) + '</div></div>';
  }).join("") || '<div class="empty">没有值得动的条目（或者还没观测到上下文）。</div>';

  S("#messages").innerHTML = (s.messages || []).map((m) =>
    '<div class="item"><div class="row"><span class="muted mono" style="width:44px">#' + (m.index + 1) + '</span><span class="pill">' +
    esc(m.roleZh) + '</span><span class="muted mono">' + fmt(m.tokens) + 't</span>' + (m.empty ? '<span class="muted">（空）</span>' : "") +
    '</div><div class="x muted">' + esc(m.preview) + "</div></div>"
  ).join("") || '<div class="empty">还没有消息。</div>';
}
