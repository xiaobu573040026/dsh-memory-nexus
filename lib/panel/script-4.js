
"use strict";

/* ---------------------------------------------------------------- 图谱 */
const G = { layout: null, nodes: [], edges: [], hover: null, dirty: true };
const REL_COLORS = { related: "#6ea8fe", supersedes: "#f5c26b", depends: "#6ddba0", "part-of": "#c084fc", contradicts: "#f2788a" };

function graphData() {
  const d = state.graph || (state.data && state.data.graph) || { nodes: [], edges: [], stats: {} };
  const rel = S("#graphRel").value;
  state.colorMode = state.colorMode || "kind";
  const edges = (d.edges || []).filter((e) => !rel || e.rel === rel);
  const keep = new Set();
  edges.forEach((e) => { keep.add(e.from); keep.add(e.to); });
  const nodes = rel ? (d.nodes || []).filter((n) => keep.has(n.id)) : (d.nodes || []);
  return { nodes, edges, stats: d.stats || {} };
}

/**
 * 连通分量（社区）检测：并查集比 DFS 好写，而且这里只需要「谁和谁在同一团」。
 * 为什么不做真正的社区发现（Louvain 那种）：那是按「团内边密、团间边稀」切分，
 * 对DSH 插件工具箱这种「几十到几百节点、关系稀疏」的图，连通分量已经能把「孤岛 vs 主干」分清楚，
 * 引入复杂度换不来可读性。
 */
function communitiesOf(nodes, edges) {
  const parent = new Map();
  nodes.forEach((n) => parent.set(n.id, n.id));
  function find(x) {
    let cur = x;
    while (parent.get(cur) !== cur) cur = parent.get(cur);
    // 路径压缩
    let walk = x;
    while (parent.get(walk) !== cur) { const next = parent.get(walk); parent.set(walk, cur); walk = next; }
    return cur;
  }
  function union(a, b) {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  for (const e of edges) {
    if (parent.has(e.from) && parent.has(e.to)) union(e.from, e.to);
  }
  const idx = new Map();
  const of = new Map();
  nodes.forEach((n) => {
    const root = find(n.id);
    if (!idx.has(root)) idx.set(root, idx.size);
    of.set(n.id, idx.get(root));
  });
  return { of: of, count: idx.size };
}

// 社区配色：够用就行，超过 8 个社区就循环
const CLUSTER_COLORS = ["#8b5cf6", "#22d3ee", "#f472b6", "#34d399", "#fbbf24", "#fb7185", "#60a5fa", "#a3e635"];

function layoutOf(nodes, edges, w, h) {
  const n = nodes.length;
  const idx = new Map();
  nodes.forEach((x, i) => idx.set(x.id, i));
  // 度数：孤立节点（没有任何边）不参与力导向 —— 它们没有引力约束，只受斥力，
  // 参与迭代的结果就是被推到画布四个角落，看起来像「散落的垃圾」。改成贴外环排列，语义也更准：这些还没连上。
  const deg = new Array(n).fill(0);
  const E = [];
  for (const e of edges) {
    const a = idx.get(e.from), b = idx.get(e.to);
    if (a == null || b == null || a === b) continue;
    deg[a]++; deg[b]++;
    E.push({ a: a, b: b, w: Number(e.weight) || 0.6 });
  }
  const linked = [], iso = [];
  for (let i = 0; i < n; i++) { if (deg[i] > 0) linked.push(i); else iso.push(i); }
  const m = linked.length;
  const cx = w / 2, cy = h / 2;
  const startR = Math.min(w, h) * 0.3;
  const P = nodes.map(() => ({ x: cx, y: cy, vx: 0, vy: 0 }));
  linked.forEach((i, t) => {
    const ang = (t / Math.max(1, m)) * 6.2832;
    P[i].x = cx + Math.cos(ang) * startR;
    P[i].y = cy + Math.sin(ang) * startR;
  });
  const k = Math.sqrt((w * h) / Math.max(1, m)) * 0.7; // 目标边长：任意两点的理想间距
  const iterations = m > 120 ? 200 : 420;
  let temp = k * 0.85;
  for (let it = 0; it < iterations; it++) {
    for (let ii = 0; ii < m; ii++) {
      const i = linked[ii];
      for (let jj = ii + 1; jj < m; jj++) {
        const j = linked[jj];
        let dx = P[i].x - P[j].x, dy = P[i].y - P[j].y;
        const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        const f = (k * k) / d;
        dx /= d; dy /= d;
        P[i].vx += dx * f; P[i].vy += dy * f;
        P[j].vx -= dx * f; P[j].vy -= dy * f;
      }
    }
    for (const e of E) {
      let dx = P[e.b].x - P[e.a].x, dy = P[e.b].y - P[e.a].y;
      const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
      const f = ((d * d) / k) * 0.85 * e.w;
      dx /= d; dy /= d;
      P[e.a].vx += dx * f; P[e.a].vy += dy * f;
      P[e.b].vx -= dx * f; P[e.b].vy -= dy * f;
    }
    for (const i of linked) {
      P[i].vx += (cx - P[i].x) * 0.0012;
      P[i].vy += (cy - P[i].y) * 0.0012;
      const lim = Math.max(1, temp);
      P[i].x += Math.max(-lim, Math.min(lim, P[i].vx));
      P[i].y += Math.max(-lim, Math.min(lim, P[i].vy));
      P[i].vx *= 0.7; P[i].vy *= 0.7;
      P[i].x = Math.max(16, Math.min(w - 16, P[i].x));
      P[i].y = Math.max(16, Math.min(h - 16, P[i].y));
    }
    temp *= 0.985;
  }
  // 归一化：只对参与力导向的节点做，缩到画布中间约 68% 的区域（给外环孤岛留位置）
  if (m > 0) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const i of linked) {
      const q = P[i];
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
    const padX = w * 0.17, padY = h * 0.17;
    const spanX = Math.max(1e-6, maxX - minX), spanY = Math.max(1e-6, maxY - minY);
    const s = Math.min((w - padX * 2) / spanX, (h - padY * 2) / spanY, 1.25);
    for (const i of linked) {
      const q = P[i];
      q.x = padX + (q.x - minX) * s + ((w - padX * 2) - spanX * s) / 2;
      q.y = padY + (q.y - minY) * s + ((h - padY * 2) - spanY * s) / 2;
    }
  }
  // 孤立节点：沿椭圆外环均匀排布（不是聚在中心，也不占网络内部）
  if (iso.length > 0) {
    const rx = Math.max(90, w / 2 - 96), ry = Math.max(64, h / 2 - 66);
    iso.forEach((i, t) => {
      const ang = (t / Math.max(1, iso.length)) * 6.2832 - Math.PI / 2;
      P[i].x = cx + Math.cos(ang) * rx;
      P[i].y = cy + Math.sin(ang) * ry;
    });
  }
  return P;
}

function drawGraph() {
  const cv = S("#graphCanvas");
  if (!cv) return;
  const box = cv.parentElement.getBoundingClientRect();
  const cssW = Math.max(320, Math.floor(box.width - 2));
  const cssH = Math.max(260, Math.round(cssW * 0.46));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.style.height = cssH + "px";
  cv.width = Math.floor(cssW * dpr);
  cv.height = Math.floor(cssH * dpr);
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const g = graphData();
  const isoN = g.nodes.filter((x) => !x.degree).length;
  S("#graphStats").textContent = "节点 " + g.nodes.length + " · 边 " + g.edges.length +
    (isoN ? " · 外环 " + isoN + " 个还没连上" : "") +
    (g.stats.truncated ? "（已截断，全库 " + g.stats.total + " 条）" : "");
  // 枢纽列表：连接数前 6 名。它回答的是「这张网靠谁撑着」——比看整张图更快。
  try {
    const hubs = g.nodes.slice().sort((a, b) => (b.degree || 0) - (a.degree || 0)).slice(0, 6);
    S("#graphHubs").innerHTML = hubs.length
      ? hubs.map((x) => '<div class="item"><div class="row"><span class="pill" style="color:' +
          (KIND_COLORS[x.kind] || "#9aa4b2") + ';border-color:' + (KIND_COLORS[x.kind] || "var(--line)") + '">' +
          esc(KIND_ZH[x.kind] || x.kind) + '</span><strong>' + esc(String(x.label || x.id).slice(0, 34)) +
          '</strong><span class="spacer"></span><span class="muted mono">连接 ' + (x.degree || 0) + '</span></div></div>').join("")
      : '<div class="empty">还没有节点。</div>';
  } catch { /* 枢纽渲染失败不影响主图 */ }

  const head = '<span style="opacity:.55;font-weight:600;margin-right:2px">';
  S("#graphLegend").innerHTML = head + "关系</span>" +
    Object.keys(REL_COLORS).map((r) => '<span><i style="background:' + REL_COLORS[r] + '"></i>' + r + "</span>").join("") +
    head + "类型</span>" +
    KIND_LIST.map((k) => '<span><i style="background:' + (KIND_COLORS[k] || "#888") + '"></i>' + k + "</span>").join("");

  if (!g.nodes.length) {
    ctx.fillStyle = getCss("--text-2") || "#889";
    ctx.font = "13px " + (getCss("--font") || "system-ui");
    ctx.textAlign = "center";
    ctx.fillText("还没有关系边。用 toolbox_link 或记忆详情里的「加关系」连两条记忆。", cssW / 2, cssH / 2);
    return;
  }

  // 布局必须与「此刻画布尺寸」绑定：隐藏页里 getBoundingClientRect 是 0，用兜底 320x260 算完再放大 = 节点挤在左上角
  if (!G.layout || G.dirty || G.lw !== cssW || G.lh !== cssH || G.ln !== g.nodes.length) {
    G.layout = layoutOf(g.nodes, g.edges, cssW, cssH);
    G.lw = cssW; G.lh = cssH; G.ln = g.nodes.length; G.dirty = false;
  }
  const pos = new Map();
  g.nodes.forEach((x, i) => pos.set(x.id, G.layout[i] || { x: cssW / 2, y: cssH / 2 }));

  for (const e of g.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const hot = state.selected && (e.from === state.selected || e.to === state.selected);
    ctx.strokeStyle = (REL_COLORS[e.rel] || "#889") + (hot ? "ee" : "55");
    ctx.lineWidth = hot ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.lineWidth = 1;

  const clusters = communitiesOf(g.nodes, g.edges);
  const maxDeg = Math.max(1, ...g.nodes.map((x) => x.degree || 0));
  // 只给「连接数前 12 名」画标签：全都画会糊成一团，而且标签互相压字
  const degs = g.nodes.map((x) => x.degree || 0).sort((a, b) => b - a);
  const labelCut = Math.max(3, degs[Math.min(degs.length - 1, 11)] || 0);
  const font = "11px " + (getCss("--font") || "system-ui");
  const ink = getCss("--text") || "#ddd";
  const plate = getCss("--panel") || "rgba(0,0,0,.6)";
  ctx.font = font;
  for (const x of g.nodes) {
    const p = pos.get(x.id);
    if (!p) continue;
    const deg = x.degree || 0;
    const r = 4.5 + Math.sqrt(deg / maxDeg) * 10;
    const sel = state.selected === x.id;
    // 着色模式：按类型（看「这是哪种记忆」）或按社区（看「哪几团被谁连起来」）。
    const fill = state.colorMode === "cluster"
      ? CLUSTER_COLORS[(clusters.of.get(x.id) || 0) % CLUSTER_COLORS.length]
      : (KIND_COLORS[x.kind] || "#9aa4b2");
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 6.2832);
    ctx.fillStyle = fill;
    ctx.globalAlpha = x.trust === "stale" ? 0.5 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (sel) { ctx.strokeStyle = getCss("--accent") || "#5b9cf8"; ctx.lineWidth = 2.5; ctx.stroke(); }
    else if (x.pinned) { ctx.strokeStyle = ink; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.4; ctx.stroke(); ctx.globalAlpha = 1; }
    if (deg >= labelCut || sel) {
      const full = String(x.label || x.id);
      const text = full.length > 12 ? full.slice(0, 12) + "…" : full;
      const tw = ctx.measureText(text).width;
      const tx = Math.min(Math.max(p.x, tw / 2 + 6), cssW - tw / 2 - 6);
      const ty = Math.max(14, p.y - r - 6);
      ctx.globalAlpha = 0.86;
      ctx.fillStyle = plate;
      ctx.fillRect(tx - tw / 2 - 3, ty - 10, tw + 6, 14);
      ctx.globalAlpha = 1;
      ctx.fillStyle = sel ? (getCss("--accent") || "#5b9cf8") : ink;
      ctx.textAlign = "center";
      ctx.fillText(text, tx, ty);
    }
  }
  G.nodes = g.nodes;
}

function getCss(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || getComputedStyle(document.body).getPropertyValue(name).trim(); }

function pickNode(ev) {
  const cv = S("#graphCanvas");
  const rect = cv.getBoundingClientRect();
  const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
  let best = null, bestD = 22;
  (G.nodes || []).forEach((n, i) => {
    const p = G.layout && G.layout[i];
    if (!p) return;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = n; }
  });
  if (!best) { state.selected = null; S("#graphPick").textContent = "点击节点查看详情"; drawGraph(); return; }
  state.selected = best.id;
  const d = state.data || {};
  const m = (d.memories || []).find((k) => k.id === best.id);
  S("#graphPick").innerHTML = '<strong>' + esc(best.id) + "</strong> · " + esc(best.kind) + " · " + esc(best.trust) +
    " · " + esc(best.scope) + " · 连接 " + (best.degree || 0) +
    " · " + esc(String(best.updatedAt || "").slice(0, 19)) +
    "\n" + esc(m ? String(m.text || "").slice(0, 300) : best.label);
  S("#graphPick").style.whiteSpace = "pre-wrap";
  drawGraph();
  if (m) { /* 双击才打开编辑，单击只选中，避免误触 */ }
}

/* ---------------------------------------------------------------- 洞察 */
/**
 * 洞察页：三张图都自己算，不引任何图表库。
 *  - 曲线：SVG polyline，x = 第几个 turn，y = 该 turn 的 token 估算；
 *  - 热力：14 个格子，颜色按当天累计 token 归一；
 *  - 环形：stroke-dasharray 拼多段，缺口就是占比。
 * 为什么不用库：零依赖是硬承诺，而且这三张图各 20 行就够，引库反而要处理版本与体积。
 */
function renderInsight() {
  const d = state.data;
  if (!d) return;
  const m = d.metrics || {};
  const recent = Array.isArray(m.recent) ? m.recent : [];
  const daily = Array.isArray(m.daily) ? m.daily : [];

  /* 1) 曲线 */
  const svg = S("#spark");
  const W = 800, H = 152, pad = 10;
  if (!recent.length) {
    svg.innerHTML = '<text x="400" y="80" text-anchor="middle" fill="currentColor" font-size="12" opacity="0.45">还没有 turn 指标：发几条消息，这里会画出上下文规模的走势</text>';
  } else {
    let max = 1;
    recent.forEach((r) => { max = Math.max(max, Number(r.tokens) || 0); });
    const span = Math.max(1, recent.length - 1);
    const step = (W - pad * 2) / span;
    const pts = recent.map((r, i) => {
      const x = pad + i * step;
      const y = H - pad - ((Number(r.tokens) || 0) / max) * (H - pad * 2);
      return x.toFixed(1) + "," + y.toFixed(1);
    });
    const lastX = pad + span * step;
    const area = "M" + pad + "," + (H - pad) + " L" + pts.join(" L") + " L" + lastX.toFixed(1) + "," + (H - pad) + " Z";
    const dots = recent.map((r, i) => {
      const warn = r.level === "warn" || r.level === "critical";
      const x = pad + i * step;
      const y = H - pad - ((Number(r.tokens) || 0) / max) * (H - pad * 2);
      return warn ? '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3" fill="var(--warn)"/>' : "";
    }).join("");
    svg.innerHTML =
      '<defs><linearGradient id="nxspark" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="var(--accent)" stop-opacity="0.32"/>' +
      '<stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#nxspark)"/>' +
      '<polyline points="' + pts.join(" ") + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      dots;
  }
  const peak = recent.reduce((a, r) => Math.max(a, Number(r.tokens) || 0), 0);
  S("#insightMeta").textContent = recent.length
    ? "最近 " + recent.length + " 个 turn · 峰值 " + fmt(peak) + "t · 估算值"
    : "逐 turn 的 token 估算";

  /* 2) 热力 */
  let dmax = 1;
  daily.forEach((x) => { dmax = Math.max(dmax, Number(x.tokens) || 0); });
  S("#heat").innerHTML = daily.map((x) => {
    const v = Number(x.tokens) || 0;
    const frac = v / dmax;
    const bg = v ? "color-mix(in srgb, var(--accent) " + Math.round(18 + frac * 72) + "%, transparent)" : "";
    return '<div class="cell' + (v ? " on" : "") + '" style="' + (bg ? "background:" + bg : "") + '" title="' +
      esc(x.date) + "：token " + fmt(v) + " · turn " + x.turns + " · 折叠 " + x.folds + '">' +
      esc(x.label) + "</div>";
  }).join("");

  /* 3) 环形 */
  const kinds = (d.overview && d.overview.kinds) || [];
  const total = kinds.reduce((s, k) => s + (Number(k.count) || 0), 0);
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const ring = kinds.map((k) => {
    const frac = total ? (Number(k.count) || 0) / total : 0;
    const len = frac * C;
    const seg = frac > 0
      ? '<circle cx="66" cy="66" r="' + R + '" fill="none" stroke="' + (KIND_COLORS[k.kind] || "#9aa4b2") + '" stroke-width="16" stroke-dasharray="' +
        len.toFixed(2) + " " + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off * C).toFixed(2) + '" transform="rotate(-90 66 66)"/>'
      : "";
    off += frac;
    return seg;
  }).join("");
  S("#donut").innerHTML = '<circle cx="66" cy="66" r="' + R + '" fill="none" stroke="var(--bg-2)" stroke-width="16"/>' + ring +
    '<text x="66" y="63" text-anchor="middle" fill="currentColor" font-size="19" font-weight="600">' + total + "</text>" +
    '<text x="66" y="80" text-anchor="middle" fill="currentColor" font-size="10" opacity="0.6">条记忆</text>';
  S("#donutLegend").innerHTML = kinds.length
    ? kinds.map((k) => '<span style="cursor:pointer" data-kind="' + esc(k.kind) + '"><i style="background:' +
        (KIND_COLORS[k.kind] || "#9aa4b2") + '"></i>' + esc(KIND_ZH[k.kind] || k.kind) + " " + k.count + "</span>").join("")
    : '<span class="muted">还没有记忆</span>';

  /* 4) 折叠统计 */
  const folds = Number(m.folds) || 0;
  const saving = Number(m.saving) || 0;
  const last = m.lastFold;
  S("#foldStats").innerHTML = [
    ["折叠次数", folds ? fmt(folds) + " 次" : "0 次", "审计表里 action=fold 的行数"],
    ["累计节省", saving ? fmt(saving) + " token" : "—", "按每次登记的预计节省累加（估算）"],
    ["最近一次", last ? esc(String(last.at || "").slice(5, 19)) : "—", last ? esc(String((last.detail && last.detail.count) || 0) + " 条 · 省 " + fmt((last.detail && last.detail.saving) || 0) + "t") : "还没折叠过"],
    ["触发来源", (function () {
      const by = m.by || {};
      const parts = [];
      if (by.warn || by.auto) parts.push("水位 " + (by.warn || by.auto));
      if (by.hard) parts.push("硬阈值 " + by.hard);
      if (by.single) parts.push("单条过大 " + by.single);
      if (by.manual) parts.push("手动 " + by.manual);
      return parts.length ? esc(parts.join(" · ")) : "—";
    })(), "水位 = 到 70% 自动；硬阈值 = 到 94% 强制；单条过大 = 某条超过窗口 32%"],
  ].map((r) => '<div class="k muted">' + r[0] + '</div><div class="v">' + r[1] + '</div>').join("");
}

/* ---------------------------------------------------------------- 治理 */
/*
 * 矛盾巡检（2026-12-13 加）。
 *
 * 背景：/conflicts 接口早就有了（v3.16.0），但面板上没有入口 ——
 * 只能靠工具调用或 curl 才能看到「库里哪两条自相矛盾」。
 * 这一页是治理页，矛盾正是该治理的东西。
 *
 * 为什么不自动加载：两两比较是 O(n²)。34 条 561 次（几十毫秒），
 * 但 1000 条是 50 万次，塞进 renderGovern 会拖慢整页。所以按需点按钮。
 */
async function renderConflicts() {
  const box = S("#conflictsBox");
  if (!box) return;
  box.innerHTML = '<span class="muted">计算中…</span>';
  try {
    const d = await api("/conflicts?limit=20");
    if (!d || !d.ok) {
      box.innerHTML = '<span class="muted">读取失败：' + esc(String((d && d.error) || "未知")) + "</span>";
      return;
    }
    const pairs = d.pairs || [];
    if (!pairs.length) {
      box.innerHTML = '<span class="muted">扫了 ' + fmt(d.scanned) + " 条、" + fmt(d.comparisons) + " 次比较，没有发现矛盾</span>";
      return;
    }
    box.innerHTML = [
      '<div class="kvrow"><span>扫描</span><b>' + fmt(d.scanned) + '</b><em>' + fmt(d.comparisons) + " 次比较</em></div>",
      '<div class="kvrow"><span>发现</span><b style="color:var(--accent-3)">' + pairs.length + "</b><em>对矛盾</em></div>",
    ].join("") + pairs.map(function (p) {
      return '<div class="kvrow" style="border-left:2px solid var(--accent-3);align-items:flex-start">' +
        '<span class="mono" style="font-size:11px">' + esc(String(p.a.id).slice(0, 12)) + " ↔ " + esc(String(p.b.id).slice(0, 12)) + "</span>" +
        '<b style="font-size:11px;color:var(--warn)">' + esc(p.why) + "</b>" +
        '<em style="font-size:11px">' + esc(String(p.a.text).slice(0, 40)) + " | " + esc(String(p.b.text).slice(0, 40)) + "</em>" +
      "</div>";
    }).join("");
  } catch (e) {
    box.innerHTML = '<span class="muted">接口不可达：' + esc(String(e && e.message ? e.message : e)) + "</span>";
  }
}

function renderGovern() {
  const d = state.data;
  if (!d) return;
  const inbox = d.inbox || [];
  S("#badge-inbox").textContent = fmt(inbox.length);
  S("#inbox").innerHTML = inbox.map((r) =>
    '<div class="item" data-inid="' + esc(r.id) + '">' +
      '<div class="row"><span class="pill">' + esc(KIND_ZH[r.kind] || r.kind || "笔记") + '</span><span class="muted mono" style="font-size:11px">' +
      esc(String(r.at || r.createdAt || "").slice(0, 19)) + '</span><span class="spacer"></span>' +
      '<button class="btn primary" data-act="accept" data-id="' + esc(r.id) + '">入库</button>' +
      '<button class="btn" data-act="dismiss" data-id="' + esc(r.id) + '">忽略</button></div>' +
      '<div class="x">' + esc(String(r.text || "").slice(0, 320)) + "</div></div>"
  ).join("") || '<div class="empty">收件箱是空的。当你说「我叫…」「以后都…」「记住…」时，候选会出现在这里等你确认。</div>';
  ALL("#inbox [data-act]").forEach((btn) => btn.addEventListener("click", async () => {
    const id = btn.dataset.id, act = btn.dataset.act;
    try {
      await api("/inbox", { method: "POST", body: JSON.stringify({ action: act, id: id }) });
      toast(act === "accept" ? "已入库" : "已忽略", "ok");
      await refresh();
    } catch (e) { toast(e.message, "bad"); }
  }));

  const audit = d.audit || [];
  const tb = S("#auditTable tbody");
  tb.innerHTML = audit.map((a) =>
    "<tr><td class='mono'>" + esc(String(a.at || "").slice(0, 19).replace("T", " ")) + "</td><td>" + esc(a.actor || "") +
    "</td><td>" + esc(a.action || "") + "</td><td class='mono'>" + esc(a.target || "") +
    (a.detail ? ' <span class="muted">' + esc(JSON.stringify(a.detail).slice(0, 120)) + "</span>" : "") + "</td></tr>"
  ).join("") || "<tr><td colspan='4' class='muted'>还没有审计记录。</td></tr>";

  const p = d.profile || {};
  const items = p.items || [];
  S("#profileBox").innerHTML =
    '<div class="k muted">状态</div><div class="v">' + (p.ready ? "就绪" : "未就绪（阈值 " + (p.minItems || "?") + "，实际 " + items.length + "）") + "</div>" +
    '<div class="k muted">上次蒸馏</div><div class="v mono">' + esc(String(p.at || "—").slice(0, 19)) + "</div>" +
    '<div class="k muted">条目</div><div class="v">' + (items.length ? items.map((x) => "<div>• " + esc(x.text || x) + "</div>").join("") : '<span class="muted">—</span>') + "</div>";
}
