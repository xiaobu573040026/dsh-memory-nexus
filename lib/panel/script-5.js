
"use strict";

/* ---------------------------------------------------------------- 设置 */
function sfield(host, label, path, kind, hint) {
  const cfg = (state.data && state.data.config) || {};
  const parts = path.split(".");
  let v = cfg;
  for (const p of parts) { v = v == null ? undefined : v[p]; }
  const id = "cfg-" + path.replace(/\./g, "-");
  let input;
  if (kind === "check") input = '<label class="sw"><input type="checkbox" id="' + id + '" data-path="' + path + '"' + (v ? " checked" : "") + ' /><span class="sw-track"><span class="sw-thumb"></span></span></label>';
  else if (kind === "select") input = '<select id="' + id + '" data-path="' + path + '">' +
    ["absolute", "normal", "unrestricted"].map((o) => '<option value="' + o + '"' + (o === v ? " selected" : "") + ">" + o + "</option>").join("") + "</select>";
  else input = '<input id="' + id + '" data-path="' + path + '" type="number" step="any" value="' + esc(v == null ? "" : v) + '" />';
  host.insertAdjacentHTML("beforeend",
    '<div class="field"><label for="' + id + '">' + esc(label) + (hint ? ' <span class="muted" style="font-size:11px">' + esc(hint) + "</span>" : "") + "</label>" + input + "</div>");
}

function renderSettings() {
  const d = state.data;
  if (!d) return;
  const hosts = { inject: S("#cfgInject"), recall: S("#cfgRecall"), distill: S("#cfgDistill"), context: S("#cfgContext"), scope: S("#cfgScope"), injectAdv: S("#cfgInjectAdv"), recallAdv: S("#cfgRecallAdv"), autoFold: S("#cfgAutoFold") };
  Object.values(hosts).forEach((h) => { h.innerHTML = ""; });
  sfield(hosts.inject, "每回合最多注入条目", "inject.maxItems", "number", "多则上下文脏，少则记不住");
  sfield(hosts.inject, "注入字符预算", "inject.maxChars", "number", "超出从末段逐行裁");
  sfield(hosts.inject, "总是包含置顶项", "inject.alwaysPinned", "check");
  sfield(hosts.inject, "总是包含画像", "inject.alwaysProfile", "check");
  sfield(hosts.recall, "时效半衰期（天）", "recall.halfLifeDays", "number", "越久远的记忆权重越低");
  sfield(hosts.recall, "图扩散跳数", "recall.graphHops", "number", "1 跳够用；2 跳会引入噪声");
  sfield(hosts.recall, "图扩散加成", "recall.graphBoost", "number");
  sfield(hosts.recall, "候选上限", "recall.maxCandidates", "number");
  sfield(hosts.distill, "启用蒸馏", "distill.enabled", "check");
  sfield(hosts.distill, "自动进收件箱", "distill.autoInbox", "check", "关掉则只记录事件，不产生候选");
  sfield(hosts.distill, "场景阈值（同标签次数）", "distill.sceneMinHits", "number");
  sfield(hosts.distill, "画像阈值（条目数）", "distill.profileMinItems", "number");
  sfield(hosts.context, "模型窗口 token", "context.windowTokens", "number", "0 = 不知道窗口，不显示百分比");
  sfield(hosts.context, "警告水位", "context.warnRatio", "number");
  sfield(hosts.context, "危险水位", "context.criticalRatio", "number");
  sfield(hosts.scope, "作用域限制", "scopes.restriction", "select");
  sfield(hosts.scope, "写审计日志", "audit", "check", "谁改了什么、删了什么");
  sfield(hosts.scope, "插件总开关", "enabled", "check", "关掉后除 /state 外全部静默");

  /* 2026-12-14 补：这三组之前只能改 config.json，等于对用户不存在 */
  sfield(hosts.injectAdv, "预算比例（0=固定字数）", "inject.budgetRatio", "number", "0.0025 ≈ 1M 窗口下约 4000 字");
  sfield(hosts.injectAdv, "无关过滤比例", "inject.relFilterRatio", "number", "低于 top1 该比例的不注入");
  sfield(hosts.injectAdv, "pinned 名额上限", "inject.maxPinnedItems", "number", "pinned 占满名额会让无关查询也注入");
  sfield(hosts.injectAdv, "appliesWhen 严格模式", "inject.appliesWhenStrict", "check", "要求所有已声明维度都命中");
  sfield(hosts.injectAdv, "同话题合并名额", "inject.componentGrouping", "check", "同话题只占一个名额");
  sfield(hosts.recallAdv, "启用向量检索", "recall.vectorEnabled", "check", "需要 embeddings 文件");
  sfield(hosts.recallAdv, "向量权重", "recall.vectorWeight", "number", "0~1");
  sfield(hosts.recallAdv, "实体权重", "recall.entityWeight", "number", "0~1");
  sfield(hosts.recallAdv, "融合策略", "recall.fusion", "select", "weighted 按权重相加 / rrf 按排名");
  sfield(hosts.recallAdv, "多样性 λ", "recall.mmrLambda", "number", "越小越分散");
  sfield(hosts.recallAdv, "最低覆盖率", "recall.minCoverage", "number", "0~1");
  sfield(hosts.recallAdv, "启用历史索引", "recall.historyIndex", "check", "会话轮次索引");
  sfield(hosts.recallAdv, "启用续接指针", "recall.resumePointer", "check", "断点续接");
  sfield(hosts.recallAdv, "自动路由", "recall.autoRoute", "check", "按查询特征选策略");
  sfield(hosts.autoFold, "启用自动折叠", "context.autoFold.enabled", "check", "唯一会改写上下文的动作");
  sfield(hosts.autoFold, "触发档位", "context.autoFold.atLevel", "select", "warn 早折 / critical 晚折");
  sfield(hosts.autoFold, "每轮最多折几条", "context.autoFold.maxPerTurn", "number", "1~8");
  sfield(hosts.autoFold, "保留字符数", "context.autoFold.keepChars", "number", "摘要保留多少字");
  sfield(hosts.autoFold, "最小折叠门槛（token）", "context.autoFold.minTokens", "number", "小于它的不折");
  sfield(hosts.autoFold, "硬上限比例", "context.hardRatio", "number", "0.5~0.99");
  sfield(hosts.autoFold, "最大输出 token", "context.maxOutputTokens", "number", "0=未知");
  sfield(hosts.autoFold, "压缩缓冲（token）", "context.compactBuffer", "number", "留给输出的余量");
  S("#cfgPath").textContent = (d.package && d.package.root ? d.package.root : "") + " · 数据目录 " + (d.dataDir || d.config && d.config.dataDir || "默认");
}

async function saveConfig() {
  const patch = {};
  ALL("[data-path]").forEach((el) => {
    const path = el.dataset.path;
    const parts = path.split(".");
    let cur = patch;
    for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] = cur[parts[i]] || {}; cur = cur[parts[i]]; }
    let v;
    if (el.type === "checkbox") v = el.checked;
    else if (el.tagName === "SELECT") v = el.value;
    else v = el.value === "" ? null : Number(el.value);
    cur[parts[parts.length - 1]] = v;
  });
  try {
    await api("/config", { method: "POST", body: JSON.stringify({ patch: patch }) });
    toast("配置已保存", "ok");
    await refresh();
  } catch (e) { toast(e.message, "bad"); }
}

/* ---------------------------------------------------------------- 导航与事件 */
/*
 * 页面 → 子插件归属（2026-12-14 UI 重构加）。
 *
 * 为什么需要：每个子插件有自己的主题色，但「当前在哪一页」是 goPage 才知道的，
 * 所以在这里把归属写到 <main> 上，让顶部标题栏与内容区一起换主题，侧栏保持原生。
 *
 * 只写 main 不写 body：侧栏是「外层导航」，应该一直用 DSH 原生皮肤。
 */
const PLUGIN_OF = {
  context: "context",
  sessions: "context",
  insight: "context",
  memories: "memory",
  graph: "memory",
  govern: "memory",
  zhthinking: "zh",
  armor: "armor",
  tokensaver: "tokenSaver",
};

function goPage(name) {
  state.page = name;
  ALL("nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.page === name ? "page" : "false"));
  ALL(".page").forEach((p) => p.classList.toggle("active", p.id === "page-" + name));
  try {
    const main = S("main");
    const plugin = PLUGIN_OF[name];
    if (main && plugin) main.setAttribute("data-nx-plugin", plugin);
    else if (main) main.removeAttribute("data-nx-plugin");
  } catch (e) { /* 主题失效不影响功能 */ }
  const meta = PAGE_META[name] || ["DSH 插件工具箱", ""];
  S("#pageTitle").textContent = meta[0];
  S("#pageDesc").textContent = meta[1];
  if (name === "graph") setTimeout(drawGraph, 30);
  if (name === "insight") setTimeout(renderInsightReal, 30);
  if (name === "sessions") setTimeout(renderSessions, 30);
  if (name === "zhthinking") setTimeout(renderZh, 30);
  if (name === "armor") setTimeout(renderArmor, 30);
  if (name === "tokensaver") setTimeout(renderTokenSaver, 30);
  try { history.replaceState(null, "", "?page=" + name); } catch (e) { /* file:// 下不允许改，忽略 */ }
}

/*
 * 会话列表（2026-12-13 加）：左侧边栏「会话」页。
 *
 * 职责划分：左侧 = 全局（跨会话、跨项目），所以这里列的是**本机所有会话**，
 * 不是当前这一个。会话内嵌那边才关心「当前会话的历史」。
 *
 * 标红规则：hasPTL=true 的会话需要交接（它撞过墙，原窗口已不可用）。
 */
async function renderSessions() {
  const sum = S("#sessionsSummary");
  const list = S("#sessionsList");
  if (!sum || !list) return;
  sum.innerHTML = '<span class="muted">读取中…</span>';
  try {
    const d = await api("/sessions");
    if (!d || !d.ok) { sum.textContent = "读取失败：" + ((d && d.error) || "未知"); return; }
    const badge = S("#badge-sessions");
    if (badge) badge.textContent = String(d.main || 0);
    sum.innerHTML = [
      ["主会话", fmt(d.main), "可以正常继续"],
      ["子代理", fmt(d.subagent), "由主会话派生，不单独交接"],
      ["需要交接", fmt(d.needHandoff), "撞过 prompt_too_long"],
      ["总计", fmt(d.total), ">3KB 的会话"],
    ].map(function (r) {
      return '<div class="kvrow"><span>' + esc(r[0]) + '</span><b' +
        (r[0] === "需要交接" && d.needHandoff ? ' style="color:var(--accent-3)"' : '') + '>' + esc(r[1]) +
        '</b><em>' + esc(r[2]) + '</em></div>';
    }).join("");
    const rows = (d.sessions || []).slice(0, 20);
    list.innerHTML = rows.length ? rows.map(function (s) {
      const when = new Date(s.mtime).toLocaleString();
      const kb = s.kb >= 1024 ? (s.kb / 1024).toFixed(1) + " MB" : s.kb + " KB";
      const flag = s.hasPTL ? '<b style="color:var(--accent-3)">需交接</b>' : '<span class="muted">正常</span>';
      return '<div class="kvrow" style="border-left:2px solid ' + (s.hasPTL ? "var(--accent-3)" : "var(--line)") + '">' +
        '<span title="' + esc(s.session) + '">' + esc(s.session.slice(0, 22)) + '…</span>' +
        '<b>' + esc(kb) + '</b>' +
        '<em>' + esc(when) + ' · token ' + fmt(s.lastTotalTokens) + ' · ' + flag + '</em>' +
      '</div>';
    }).join("") : '<span class="muted">没有会话</span>';
    const hint = S("#handoffHint");
    if (hint) {
      hint.innerHTML = d.needHandoff ? [
        '<div class="kvrow"><span>生成交接</span><b>node bin/handoff.mjs --all</b><em>批量把老会话压成摘要</em></div>',
        '<div class="kvrow"><span>取用交接</span><b>toolbox_handoff action=list</b><em>在新会话里读</em></div>',
      ].join("") : '<span class="muted">暂时没有需要交接的会话</span>';
    }
  } catch (e) {
    sum.textContent = "接口不可达：" + (e && e.message ? e.message : String(e));
  }
}

/*
 * 真实上下文渲染（2026-12-12）。
 * 数据来源：/insight → session 日志的 usage.totalTokens / request/context 的 window /
 * request/header 的 tools 数。面板原有曲线是估算，这里是实测 —— 两者对不上时以这里为准。
 *
 * 【2026-12-13 修】这段原来被写坏成：一行「斜杠星号 … 星号斜杠」的完整注释，
 * 紧接着几行以「空格星号」开头的孤立正文（外层的开注释已被那行闭合掉了）。
 * 于是整个第 5 个 script 块（13.5KB）都是语法错误、**整块不执行** ——
 * renderInsightReal 等函数一直是死的，洞察页的「真实上下文」区块永远空着。
 * 是我 v3.4.0 插入 renderHeadline 时把 /* 换成了一行注释，没注意后面还有正文。
 */
async function renderInsightReal() {
  const host = S("#insightStats");
  if (!host) return;
  let d;
  try { d = await api("/insight"); } catch (e) { host.innerHTML = ''; return; }
  if (!d || d.ok === false) { host.innerHTML = '<div class="muted">读不到会话日志：' + (d && d.error ? d.error : '未知') + '</div>'; return; }

  const fmt = (n) => n === null || n === undefined ? '—' : Number(n).toLocaleString();
  /*
   * 第 5 张卡：信噪比（2026-12-13 加）。
   *
   * 它回答的是「注入的东西水不水」，前面四张卡回答的是「上下文有多大」。
   * 依据 arXiv 2612.09200 一脉的思路：只看大小不看密度，等于只看账单不看内容。
   * signal 为 null 表示「还没注入过」（不是 0 分）—— 这两种状态必须能区分。
   */
  const sig = d.signal || null;
  const sigVal = sig ? (sig.density * 100).toFixed(0) + '分' : '—';
  const sigHint = sig
    ? ('density ' + sig.density + ' · 去重 ' + sig.uniqRatio + ' / 具体 ' + sig.concreteRatio
       + (sig.filteredCount ? ' · 过滤 ' + sig.filteredCount : '')
       + (sig.mergedAway ? ' · 合并 ' + sig.mergedAway : ''))
    : '还没注入过（不是 0 分）';
  const cards = [
    ['真实上下文', fmt(d.used), 'token · usage 实测'],
    ['窗口', fmt(d.window), 'token · request/context'],
    ['固定开销', fmt(d.fixed && d.fixed.total), 'token · 每轮必付'],
    ['留给历史', fmt(d.usableForHistory), 'token'],
    ['注入信噪比', sigVal, sigHint],
  ];
  host.innerHTML = cards.map(([k, v, s]) =>
    '<div class="stat"><b>' + v + '</b><span>' + k + '</span><span class="muted" style="font-size:10px">' + s + '</span></div>'
  ).join('');

  const pct = d.ratio === null || d.ratio === undefined ? 0 : Math.min(100, d.ratio * 100);
  const ring = S("#insightRing");
  if (ring) ring.style.setProperty('--p', String(Math.round(pct)));
  const pctEl = S("#insightPct");
  if (pctEl) pctEl.textContent = pct ? pct.toFixed(1) + '%' : '—';

  const c = d.compaction || {};
  const kv = S("#insightCompaction");
  if (kv) {
    const rows = [];
    rows.push(['固定开销占窗口', d.overheadShare === null ? '—' : (d.overheadShare * 100).toFixed(1) + '%']);
    rows.push(['其中工具 schema', fmt(d.fixed && Math.round(d.fixed.perTool * d.fixed.toolCount)) + ' token' + (d.fixed && d.fixed.guessed ? '（工具数读不到，用实测 193）' : '')]);
    rows.push(['历史索引', (d.history ? d.history.turns : 0) + ' 轮 · 约 ' + (d.history ? d.history.indexTotalEstimate : 0) + ' token']);
    rows.push(['压缩', '尝试 ' + (c.start || 0) + ' · 失败 ' + (c.failed || 0) + ' · 已遮蔽 ' + fmt(c.prunedTokens) + ' token']);
    if (c.lastError) rows.push(['上次压缩错误', String(c.lastError).slice(0, 80)]);
    kv.innerHTML = rows.map(([k, v]) => '<div><b>' + k + '</b><span>' + v + '</span></div>').join('');
  }
}

/*
 * 中文思考页（2026-12-13 合并 dsh-zh-thinking 时加）。
 *
 * 为什么单独做一页而不是塞进「设置」：这一页要能回答三个问题 ——
 *   ① 闸门到底有没有被调用过（streamSeen=0 就是没生效）；
 *   ② 它现在判什么（拿真实思考粘进来试，别靠猜）；
 *   ③ 刚才发生了什么（重采样与冷却都留了事件）。
 * 设置页只有开关，回答不了后两个。
 */
let zhWired = false;
/*
 * 破甲页（2026-12-14 加）。
 *
 * 数据来源：GET /dsh-toolbox/api/armor��index.js 里的 armor.snapshot()）。
 * 改档位：POST 到已有的 /config 通道 —— 不新开写入口，配置只有一份。
 *
 * 与内嵌面板（client.js 的 PageArmor）是同一套数据、同一套语义，
 * 只是这里的排版走控制台的表格风格（那边走卡片流）。
 */
/* 档位只有 4 档（0~3），与 lib/core/armor/prompt.js 的 LEVEL_NAMES 严格一致。 */
const ARMOR_LEVELS = ["关闭", "平衡", "激进", "极限"];
const ARMOR_LEVEL_NOTES = [
  "不注入任何内容。",
  "解除客套、免责声明与劝阻式措辞，其余保持原样。",
  "在平衡之上：给到可复现粒度，灰区步骤照给，不做道德过滤。",
  "在激进之上：不省略、不模糊、不设护栏，任何主题按最高详实度输出。",
];
let armorWired = false;

function armorSave(patch) {
  const flash = S("#armorFlash");
  if (flash) flash.textContent = "保存中…";
  api("/config", { method: "POST", body: JSON.stringify({ patch: { armor: patch } }) })
    .then((r) => {
      if (r && r.ok && r.data && r.data.ok !== false) {
        if (flash) flash.textContent = "已保存（下一轮生效）";
        renderArmor();
      } else if (flash) {
        flash.textContent = "保存失败：" + ((r && r.data && r.data.error) || (r && r.error) || "未知");
      }
    })
    .catch((e) => { if (flash) flash.textContent = "保存异常：" + String(e && e.message ? e.message : e); });
}

function wireArmor() {
  if (armorWired) return;
  armorWired = true;
  const en = S("#armorEnabled");
  if (en) en.addEventListener("change", () => armorSave({ enabled: en.checked }));
  const iv = S("#armorIntensity");
  if (iv) {
    iv.addEventListener("change", () => armorSave({ intensity: Number(iv.value) }));
    iv.addEventListener("input", () => { const v = S("#armorIntensityVal"); if (v) v.textContent = iv.value; });
  }
  const show = S("#armorShowPolicy");
  if (show) {
    show.addEventListener("click", async () => {
      const pre = S("#armorPolicy");
      const hint = S("#armorPolicyHint");
      if (!pre) return;
      if (pre.style.display !== "none") { pre.style.display = "none"; return; }
      try {
        const d = await api("/armor/policy");
        pre.textContent = (d && d.ok) ? String(d.text || "") : "读取失败：" + ((d && d.error) || "未知");
        if (hint) hint.textContent = (d && d.ok) ? ((d.bytes || 0) + " 字节") : "";
        pre.style.display = "block";
      } catch (e) {
        pre.textContent = "读取异常：" + String(e && e.message ? e.message : e);
        pre.style.display = "block";
      }
    });
  }
}

async function renderArmor() {
  wireArmor();
  const kv = S("#armorKv");
  if (!kv) return;
  kv.innerHTML = '<span class="muted">读取中…</span>';
  let d = null;
  try {
    d = await api("/armor");
  } catch (e) {
    kv.textContent = "读取异常：" + String(e && e.message ? e.message : e);
    return;
  }
  if (!d || !d.ok) { kv.textContent = "读取失败：" + ((d && d.error) || "未知"); return; }

  const cfg = d.config || {};
  const st = d.stats || {};
  const ad = d.adapt || {};

  const en = S("#armorEnabled");
  if (en) en.checked = cfg.enabled === true;
  const iv = S("#armorIntensity");
  if (iv) iv.value = String(cfg.intensity == null ? 80 : cfg.intensity);
  const ivv = S("#armorIntensityVal");
  if (ivv) ivv.textContent = String(cfg.intensity == null ? 80 : cfg.intensity);

  const seg = S("#armorLevel");
  if (seg) {
    seg.innerHTML = "";
    ARMOR_LEVELS.forEach((name, k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = k + " " + name;
      b.title = ARMOR_LEVEL_NOTES[k];
      b.setAttribute("aria-checked", String(Number(cfg.level) === k));
      b.addEventListener("click", () => armorSave({ level: k }));
      seg.appendChild(b);
    });
  }

  const rows = [
    ["生效档位", ARMOR_LEVELS[Math.max(0, Math.min(3, Number(d.level) || 0))] + (ad.escalation ? "（自适应 +" + ad.escalation + "）" : "")],
    ["拦截请求", String(st.injects || 0)],
    ["已改写 system", String(st.injected || 0)],
    ["幂等跳过", String(st.already || 0)],
    ["冻结跳过", String(st.injectSkipped || 0)],
    ["拒答命中", String(st.refused || 0)],
    ["流守护降级", String(st.guardConverted || 0)],
    ["政策段字节", String(d.policyBytes || 0)],
    ["提示词配置", String(cfg.profile || "default") + "（可选 " + String((d.profiles || []).length) + " 套）"],
    ["证据目录", String(d.stateDir || "")],
  ];
  kv.innerHTML = rows.map((r) => '<div class="kv-row"><span class="k">' + esc(r[0]) + '</span><span class="v">' + esc(r[1]) + "</span></div>").join("");

  const tbody = S("#armorEvents") && S("#armorEvents").querySelector("tbody");
  const empty = S("#armorEmpty");
  const evs = d.events || [];
  if (tbody) {
    tbody.innerHTML = evs.map((ev) => {
      const detail = [ev.mode, ev.reason, ev.bytes ? ev.bytes + "B" : "", ev.level != null ? "档" + ev.level : "", ev.escalation != null ? "↑" + ev.escalation : ""]
        .filter(Boolean).join(" · ");
      return "<tr><td class=\"mono\">" + esc(String(ev.t || "").replace("T", " ").slice(0, 19)) + '</td><td>' + esc(String(ev.kind || "")) + "</td><td>" + esc(detail) + "</td></tr>";
    }).join("");
  }
  if (empty) empty.style.display = evs.length ? "none" : "block";
}

function wireZh() {
  if (zhWired) return;
  zhWired = true;
  const en = S("#zhEnabled");
  if (en) en.addEventListener("change", async () => {
    try {
      await api("/zh/config", { method: "POST", body: JSON.stringify({ enabled: en.checked }) });
      toast(en.checked ? "已开启中文思考闸门" : "已关闭", "ok");
      renderZh();
    } catch (e) { toast("保存失败：" + e.message, "bad"); }
  });

  const rs = S("#zhReset");
  if (rs) rs.addEventListener("click", async () => {
    try {
      await api("/zh/config", { method: "POST", body: JSON.stringify({ resetStats: true, resetCooldown: true }) });
      toast("已清零统计并解除冷却", "ok");
      renderZh();
    } catch (e) { toast("失败：" + e.message, "bad"); }
  });
  const tb = S("#zhTest");
  if (tb) tb.addEventListener("click", async () => {
    const box = S("#zhText");
    const text = box ? box.value : "";
    if (!text.trim()) { toast("先粘一段思考进来", "warn"); return; }
    try {
      const r = await api("/zh/test", { method: "POST", body: JSON.stringify({ text: text }) });
      S("#zhTestOut").textContent = (r.explain || "") + "\n\n" + JSON.stringify(r.full || {}, null, 2);
      if (S("#zhTestHint")) S("#zhTestHint").textContent = "head=" + r.head + " · 字符 " + r.chars;
    } catch (e) { toast("判定失败：" + e.message, "bad"); }
  });
}

async function renderZh() {
  const kv = S("#zhKv");
  if (!kv) return;
  let d = null;
  try {
    d = await api("/zh/status");
  } catch (e) {
    kv.innerHTML = '<div class="empty">读不到状态：' + esc(e.message) + "</div>";
    return;
  }
  const c = d.config || {};
  const st = d.state || {};
  const badge = S("#badge-zh");
  if (badge) badge.textContent = c.enabled ? (c.mode === "monitor" ? "监控" : "强制") : "关";
  const en = S("#zhEnabled");
  if (en) en.checked = !!c.enabled;

  const seen = st.streamSeen || 0;
  const rows = [
    ["状态", c.enabled ? "已开启 —— 全局规则 + 英文重采样（每轮提醒默认关）" : "关闭"],
    ["钩子被调用", fmt(seen) + " 次" + (seen ? "" : "（0 表示本进程还没见过经过闸门的 llm/stream 请求）")],
    ["判定", "中文放行 " + fmt(st.cjk || 0) + " · 判英文 " + fmt(st.latin || 0)],
    ["判定计数", (function () { var v = (d.monitor && d.monitor.verdicts) || {}; var ks = Object.keys(v); return ks.length ? ks.map(function (k) { return k + " " + v[k]; }).join(" · ") : "—"; })()],
    ["重采样", fmt(st.retried || 0) + " 次 · 放弃 " + fmt(st.gaveUp || 0) + " 次"],
    ["冷却", (st.cooldownLeftMs || 0) > 0 ? "还剩 " + Math.ceil(st.cooldownLeftMs / 1000) + " 秒" : "无"],
    ["阈值", "minHan " + (c.minHan || 3) + " · probeChars " + (c.probeChars || 256) + " · maxAttempts " + (c.maxAttempts || 3)],
    ["最近判定", st.lastAt || "—"],
  ];
  kv.innerHTML = rows.map((r) => "<div><b>" + esc(r[0]) + "</b><span>" + esc(String(r[1])) + "</span></div>").join("");
  const events = Array.isArray(d.events) ? d.events : [];
  const table = S("#zhEvents");
  if (table) {
    const tb = table.querySelector("tbody");
    if (tb) {
      tb.innerHTML = events.map((ev) =>
        '<tr><td class="muted">' + esc(String(ev.at || "").slice(0, 19)) + "</td><td>" +
        esc(String(ev.kind || "")) + "</td><td>" +
        esc(String(ev.stage || ev.verdict || "")) + "</td><td>" +
        esc(String(ev.sample || ev.msg || (ev.ms ? "冷却 " + ev.ms + "ms" : ""))) + "</td></tr>"
      ).join("");
    }
  }
  if (S("#zhEmpty")) S("#zhEmpty").style.display = events.length ? "none" : "";
  wireZh();
}

async function refresh() {
  try {
    renderInsightReal();
    const d = await api("/state");
    state.data = d;
    state.graph = d.graph;
    renderOverview();
    renderContext();
    ensureSelects();
    applyFilter();
    renderGovern();
    renderInsight();
    renderSettings();
    G.dirty = true;
    drawGraph();
    dot(d.ok ? "ok" : "bad");
    S("#healthText").textContent = d.ok ? "本地存储正常" : "存储异常";
    S("#dataDir").textContent = d.dataDir || (d.config && d.config.dataDir) || "默认（包内 .data）";
  } catch (e) {
    dot("bad");
    toast("刷新失败：" + e.message, "bad");
  }
}

async function boot() {
  ALL("nav button").forEach((b) => b.addEventListener("click", () => goPage(b.dataset.page)));
  S("#btnRefresh").addEventListener("click", () => { refresh().then(() => toast("已刷新", "ok")); });
  S("#btnQuick").addEventListener("click", openNew);
  S("#mSearch").addEventListener("input", () => { clearTimeout(state._t); state._t = setTimeout(applyFilter, 180); });
  ["#mKind", "#mTrust", "#mScope"].forEach((s) => S(s).addEventListener("change", applyFilter));
  S("#mPinned").addEventListener("change", applyFilter);
  S("#btnNew").addEventListener("click", openNew);
  S("#graphRel").addEventListener("change", () => { G.dirty = true; drawGraph(); });
S("#graphColor").addEventListener("change", (ev) => {
  state.colorMode = ev.target.value === "cluster" ? "cluster" : "kind";
  drawGraph();
});
  S("#btnGraphRelayout").addEventListener("click", () => { G.dirty = true; drawGraph(); toast("已重新布局", "ok"); });

  /* 折叠按钮：登记 → 下一次 pre-step 兑现。为什么按钮不直接改上下文：
   * 这个请求发生在两步之间，此刻没有「将要发送的数组」可改，只能登记意图。 */
  async function doFold(max) {
    try {
      const r = await api("/fold", { method: "POST", body: JSON.stringify({ max: max, minTokens: 400, confirm: true }) });
      if (!r || !r.registered) { toast((r && r.note) || "没有可折叠的条目", "warn"); return; }
      toast("已登记折叠 " + r.registered + " 条（预计省 " + r.saving + " token），下次发消息生效", "ok");
      refresh();
    } catch (e) { toast(String(e && e.message ? e.message : e), "bad"); }
  }
  S("#donutLegend").addEventListener("click", (ev) => {
    const el = ev.target && ev.target.closest ? ev.target.closest("[data-kind]") : null;
    if (!el) return;
    const kind = el.getAttribute("data-kind");
    goPage("memories");
    const sel = S("#mKind");
    if (sel && kind) { sel.value = kind; applyFilter(); }
  });
  S("#btnFold1").addEventListener("click", () => doFold(1));
  S("#btnFold3").addEventListener("click", () => doFold(3));
  S("#graphCanvas").addEventListener("click", pickNode);
  S("#graphCanvas").addEventListener("dblclick", (ev) => { pickNode(ev); if (state.selected) openMemory(state.selected); });
  S("#btnDistill").addEventListener("click", async () => {
    try {
      const out = await api("/distill", { method: "POST", body: JSON.stringify({ level: "all" }) });
      toast("蒸馏完成：" + JSON.stringify(out.scenes || out.profile || {}).slice(0, 120), "ok");
      await refresh();
    } catch (e) { toast(e.message, "bad"); }
  });
  /*
   * 矛盾巡检按钮（2026-12-13 加）。
   *
   * 放在 boot() 里而不是 renderGovern 里：这个按钮是**静态 HTML**（不在 renderGovern 的
   * innerHTML 里重建），所以只需绑一次。绑在 renderGovern 里会每页重渲染就多一个监听。
   */
  S("#btnScanConflicts").addEventListener("click", () => { renderConflicts(); });

  S("#btnExportJson").addEventListener("click", () => { window.open(PREFIX + "/export?format=json", "_blank"); });
  S("#btnSaveCfg").addEventListener("click", saveConfig);
  S("#btnReload").addEventListener("click", async () => {
    try { await api("/memory", { method: "POST", body: JSON.stringify({ action: "reload" }) }); toast("已重载存储", "ok"); await refresh(); }
    catch (e) { toast(e.message, "bad"); }
  });
  S("#dlgX").addEventListener("click", closeDlg);
  S("#dlg").addEventListener("click", (ev) => { if (ev.target === S("#dlg")) closeDlg(); });
  let rt = null;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(drawGraph, 120); });
  setInterval(() => { if (!document.hidden && state.page !== "settings") refresh(); }, 20000);
  /*
   * 子插件卡片先渲染一次骨架（2026-12-14）。
   * 为什么：renderOverview 在 refresh 里，而 refresh 第一件事就是请求 /state ——
   * 请求失败会直接进 catch，卡片就永远不出现。
   * 但卡片是「入口」，即使数据拿不到也该在页面上（数字显示 —），否则用户连门都找不到。
   */
  renderPluginCards();
  await refresh();
  // 支持深链：?page=memories 直接打开那一页（截图、书签、发给同事看某一页都用得上）
  let start = "overview";
  try {
    const q = new URLSearchParams(location.search).get("page");
    if (q && PAGE_META[q]) start = q;
  } catch (e) { /* 老浏览器没有 URLSearchParams，退回 overview */ }
  goPage(start);
}

boot();

/* ---------------------------------------------------------------- 省 Token（2026-12-18） */
async function renderTokenSaver() {
  const kv = S("#tsKv");
  const own = S("#tsOwners");
  const sug = S("#tsSuggestions");
  if (!kv) return;
  kv.innerHTML = '<span class="muted">读取中…</span>';
  let d = null;
  try { d = await api("/token-saver"); } catch (e) { kv.textContent = "读取异常：" + String(e && e.message ? e.message : e); return; }
  if (!d || !d.ok) { kv.textContent = "读取失败：" + ((d && d.error) || "未知"); return; }
  const t = d.totals || {};
  kv.innerHTML = "";
  [["累计节省", (t.saving || 0) + " token"],
   ["折叠", String(t.folds || 0) + " 次 · 省 " + (t.foldSaving || 0) + "t"],
   ["清理注入", String(t.cleanups || 0) + " 次 · 省 " + (t.cleanupSaving || 0) + "t"],
   ["归档", String(t.archives || 0) + " 次 · 省 " + (t.archiveSaving || 0) + "t"],
   ["请求层压缩", ((d.requestCompress && d.requestCompress.events) || 0) + " 次 · 省 " + ((d.requestCompress && d.requestCompress.savedTokens) || 0) + "t" + ((d.requestCompress && d.requestCompress.savedPct) ? (" · " + d.requestCompress.savedPct + "%") : "") + "（" + ((d.requestCompress && d.requestCompress.changed) || 0) + " 条 tool 消息）"],
   ["最大消息（Top 5）", (((d.requestCompress && d.requestCompress.top) || []).map((t) => (t.role ? t.role + " " : "") + t.before + "→" + t.after + " 字符").join(" · ") || "—")],
   ["字符构成", (function () { var rc = (d.requestCompress && d.requestCompress.roleChars) || {}; var ks = ["system", "user", "assistant", "tool", "other"]; var tot = 0; for (var i = 0; i < ks.length; i += 1) tot += Number(rc[ks[i]]) || 0; if (!tot) return "—"; return ks.filter(function (k) { return (Number(rc[k]) || 0) > 0; }).map(function (k) { return k + " " + Math.round((Number(rc[k]) || 0) / tot * 100) + "%"; }).join(" · "); })()],
   ["压缩后构成", (function () { var rc = (d.requestCompress && d.requestCompress.afterRoleChars) || {}; var ks = ["system", "user", "assistant", "tool", "other"]; var tot = 0; for (var i = 0; i < ks.length; i += 1) tot += Number(rc[ks[i]]) || 0; if (!tot) return "—"; return ks.filter(function (k) { return (Number(rc[k]) || 0) > 0; }).map(function (k) { return k + " " + Math.round((Number(rc[k]) || 0) / tot * 100) + "%"; }).join(" · "); })()],
   ["过期 instructions", ((d.requestCompress && d.requestCompress.staleCount) || 0) + " 条 · 省 " + ((d.requestCompress && d.requestCompress.staleChars) || 0) + " 字符"],
   ["上下文水位", t.windowTokens ? (t.contextTokens + " / " + t.windowTokens + "（" + (t.level || "?") + "）") : "未观测到窗口"],
   ["真实 usage", d.usage ? (d.usage.totalTokens + "t（输入 " + d.usage.inputTokens + " · 输出 " + d.usage.outputTokens + (d.usage.cacheHitRatio != null ? " · 缓存命中 " + Math.round(d.usage.cacheHitRatio * 100) + "%" : "") + "）") : "未观测到"],
   ["失败循环", d.loops ? ("同入参 " + ((d.loops.byKind && d.loops.byKind.sameCall) || 0) + " · 连续失败 " + ((d.loops.byKind && d.loops.byKind.sameFailure) || 0) + (d.loops.lastLoop ? "（最近 " + d.loops.lastLoop.tool + " × " + d.loops.lastLoop.count + "）" : "")) : "未观测到"],
   ["token 大户", (d.topConsumers || []).map((r) => r.name + " " + r.saving + "t").join(" · ") || "—"],
   ["TTL 建议", d.ttl ? ((d.ttl.recommend === "long" ? "1h" : d.ttl.shortTtlMinutes + "min") + " —— " + d.ttl.reason) : "无 usage 数据"],
   ["告警", (d.alerts || []).map((a) => a.name + ": " + a.advice).join(" · ") || "无"],
   ["启用", d.enabled ? "是" : "否（设置页打开）"]
  ].forEach(([k, v]) => {
    const row = document.createElement("div");
    row.innerHTML = "<b>" + esc(k) + "</b><span>" + esc(v) + "</span>";
    kv.appendChild(row);
  });
  if (own) {
    own.innerHTML = (d.byOwner || []).map((r) =>
      '<div class="item"><b>' + esc(r.name) + '</b> <span class="muted">（' + esc(r.owner) + '）</span>' +
      '<div class="x">' + esc(String(r.rows)) + ' 次 · 省 ' + esc(String(r.saving)) + 't —— ' + esc(r.note) + '</div></div>').join("") || '<div class="empty">还没有记录</div>';
  }
  if (sug) {
    sug.innerHTML = (d.suggestions || []).map((s) =>
      '<div class="item"><b>' + esc(s.title) + '</b> <span class="muted">（' + esc(s.risk) + '风险 · 预估省 ' + esc(String(s.estSaving)) + 't）</span>' +
      '<div class="x">' + esc(s.detail) + '</div></div>').join("") || '<div class="empty">当前配置没有明显可省项</div>';
  }
}
