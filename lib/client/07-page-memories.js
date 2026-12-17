    // ---------- 页面：记忆库 ----------

    function fieldStyle() { return Object.assign({}, S.input, { width: "100%" }); }

    function Labeled(props) {
      return h("label", { style: { display: "flex", flexDirection: "column", gap: 3, minWidth: 0 } },
        h("span", { style: { fontSize: 10, color: T.label3, letterSpacing: 0.2 } }, props.label),
        props.children);
    }

    function blankDraft() {
      return { title: "", text: "", kind: "fact", trust: "stated", scope: "global", tags: "", pinned: false, evidence: "" };
    }

    function draftOf(m) {
      return {
        title: m.title || "", text: m.text || "", kind: m.kind || "fact", trust: m.trust || "stated",
        scope: m.scope || "global", tags: (m.tags || []).join(", "), pinned: !!m.pinned,
        evidence: m.evidence || "",
      };
    }

    function MemoryForm(props) {
      var draft = props.draft;
      var set = props.onChange;
      var disabled = props.busy;
      function upd(key) {
        return function (ev) {
          var v = ev && ev.target ? (ev.target.type === "checkbox" ? ev.target.checked : ev.target.value) : ev;
          var next = Object.assign({}, draft);
          next[key] = v;
          set(next);
        };
      }
      return h("div", { style: { display: "flex", flexDirection: "column", gap: 8, marginTop: 8 } },
        h("div", { style: { display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 8 } },
          h(Labeled, { label: "标题（可空，检索主要看正文）" },
            h("input", { style: fieldStyle(), value: draft.title, onChange: upd("title"), placeholder: "一句话概括" })),
          h(Labeled, { label: "类型" },
            h("select", { style: fieldStyle(), value: draft.kind, onChange: upd("kind") },
              KINDS.map(function (k) { return h("option", { key: k, value: k }, KIND_ZH[k] || k); }))),
          h(Labeled, { label: "可信度" },
            h("select", { style: fieldStyle(), value: draft.trust, onChange: upd("trust") },
              TRUSTS.map(function (t) { return h("option", { key: t, value: t }, TRUST_MARK[t] + " " + TRUST_ZH[t]); })))),
        h(Labeled, { label: "正文（这就是会进上下文的内容，写短、写具体）" },
          h("textarea", {
            style: Object.assign({}, fieldStyle(), { minHeight: 64, resize: "vertical", lineHeight: 1.55 }),
            value: draft.text, onChange: upd("text"), placeholder: "例：本项目产物一律落在 work/ 下，不写项目外目录",
          })),
        h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 } },
          h(Labeled, { label: "作用域（global / project:名 / session:名 / custom:名）" },
            h("input", { style: fieldStyle(), value: draft.scope, onChange: upd("scope"), placeholder: "global" })),
          h(Labeled, { label: "标签（逗号分隔）" },
            h("input", { style: fieldStyle(), value: draft.tags, onChange: upd("tags"), placeholder: "dsh, ui" })),
          h(Labeled, { label: "证据（trust=有证据 时必填）" },
            h("input", { style: fieldStyle(), value: draft.evidence, onChange: upd("evidence"), placeholder: "文件:行号 / 命令输出" }))),
        h("div", { style: S.row },
          h("label", { style: { display: "inline-flex", gap: 5, alignItems: "center", fontSize: 11, color: T.label2 } },
            h(Switch, { checked: !!draft.pinned, onChange: upd("pinned"), label: "钉住" }), "钉住（每回合优先注入）"),
          h("span", { style: { flex: 1 } }),
          h("button", { style: S.btnQuiet ? Object.assign({}, S.btn, S.btnQuiet) : S.btn, onClick: props.onCancel, disabled: disabled }, "取消"),
          h("button", { style: Object.assign({}, S.btn, S.btnPrimary), onClick: props.onSave, disabled: disabled }, disabled ? "保存中…" : "保存")),
        props.trouble ? h(Notice, { tone: T.bad, mark: "×" }, props.trouble) : null
      );
    }

    /*
 * 本会话历史（2026-12-13 加）：会话内嵌专用页。
 *
 * 职责划分：**会话内嵌只回答「这一次对话现在怎么样」**，不回答「我的库整体怎么样」。
 * 所以这一页只读 /history（当前会话的轮次索引 / 阶段树 / 连贯段），
 * 而全库的会话列表在左侧边栏的「会话」页。
 */
function PageSessionHistory() {
  var modeS = useState("index");
  var dataS = useState(null);
  var errS = useState(null);
  var busyS = useState(false);
  var qS = useState("");
  var mode = modeS[0], setMode = modeS[1];
  var data = dataS[0], setData = dataS[1];
  var err = errS[0], setErr = errS[1];
  var busy = busyS[0], setBusy = busyS[1];
  var q = qS[0], setQ = qS[1];

  function load(m, query) {
    setBusy(true); setErr(null);
    var url = "/history?mode=" + encodeURIComponent(m || mode);
    if (query) url += "&query=" + encodeURIComponent(query);
    fetchJson(API + url).then(function (r) {
      setBusy(false);
      if (r.ok && r.data && r.data.ok) { setData(r.data); }
      else { setErr((r.data && r.data.error) || r.error || "读取失败"); }
    }).catch(function (e) { setBusy(false); setErr(String(e && e.message ? e.message : e)); });
  }

  useEffect(function () { load("index"); }, []);

  var tabs = [
    { k: "index", label: "轮次索引" },
    { k: "tree", label: "阶段树" },
    { k: "segment", label: "连贯段" },
  ];

  return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
    h(Card, { title: "本会话历史" },
      h("div", { style: { display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" } },
        tabs.map(function (t) {
          return h("button", {
            key: t.k,
            style: Object.assign({}, S.btn, mode === t.k ? { borderColor: BRAND.b, color: BRAND.b } : null),
            onClick: function () { setMode(t.k); if (t.k === "segment") { load("segment", q); } else { load(t.k); } },
          }, t.label);
        }),
        mode === "segment" ? h("input", {
          style: Object.assign({}, S.input, { flex: "1 1 120px", minWidth: 100 }),
          placeholder: "要找回哪段讨论…",
          value: q,
          onChange: function (e) { setQ(e.target.value); },
          onKeyDown: function (e) { if (e.key === "Enter") load("segment", q); },
        }) : null,
      ),
      busy ? h("div", { style: { color: T.label3, fontSize: 11 } }, "读取中…") : null,
      err ? h(Notice, { tone: T.bad, children: err }) : null,
      data ? h("div", { style: { display: "flex", gap: 8, marginBottom: 8 } },
        h(Stat, { label: "总轮数", value: data.total || 0, hint: data.chars ? (data.chars / 1024 / 1024).toFixed(1) + " MB 原文" : "" }),
        h(Stat, { label: "模式", value: data.mode || mode, hint: data.mode === "tree" ? "阶段树压缩 2.4 倍" : "" }),
      ) : null,
      mode === "segment" && data && data.seg
        ? h("div", null,
            h("div", { style: { fontSize: 11, color: T.label3, marginBottom: 6 } },
              "命中 T" + data.seg.from + "-T" + data.seg.to + " · 相关度 " + data.seg.score),
            (data.seg.turns || []).map(function (t) {
              return h("div", { key: "t" + t.turn, style: { marginBottom: 6, paddingLeft: 8, borderLeft: "2px solid " + soft(BRAND.b, 40) } },
                h("div", { style: { fontSize: 11, color: BRAND.b } }, "T" + t.turn),
                h("div", { style: { fontSize: 11, color: T.label2 } }, String(t.user || "").slice(0, 140)),
              );
            }),
          )
        : null,
      mode !== "segment" && data && (data.lines || []).length
        ? h("div", { style: { fontFamily: "monospace", fontSize: 10.5, color: T.label2, lineHeight: 1.7, whiteSpace: "pre-wrap" } },
            (data.lines || []).join("\n"))
        : null,
      mode !== "segment" && data && !(data.lines || []).length ? h(Empty, { text: "这个会话还没有足够轮次" }) : null,
    ),
  );
}

/*
 * 本会话记忆（2026-12-13 加）：只显示这个会话写入或 scope=session:* 的记忆。
 *
 * 和「记忆库」页的区别：那一页是全库（左侧边栏的职责），这一页只看本会话的产物。
 */
function PageSessionMemories(props) {
  var dataS = useState(null);
  var errS = useState(null);
  var busyS = useState(false);
  var data = dataS[0], setData = dataS[1];
  var err = errS[0], setErr = errS[1];
  var busy = busyS[0], setBusy = busyS[1];

  var sessionId = (props && props.sessionId) || "";

  function load() {
    setBusy(true); setErr(null);
    var url = "/memories?limit=50";
    if (sessionId) url += "&session=" + encodeURIComponent(sessionId);
    fetchJson(API + url).then(function (r) {
      setBusy(false);
      if (r.ok && r.data && r.data.ok) setData(r.data);
      else setErr((r.data && r.data.error) || r.error || "读取失败");
    }).catch(function (e) { setBusy(false); setErr(String(e && e.message ? e.message : e)); });
  }
  useEffect(function () { load(); }, [sessionId]);

  var rows = (data && data.memories) || [];
  return h(Card, { title: "本会话记忆", right: data ? h(Pill, null, rows.length + " 条") : null },
    busy ? h("div", { style: { color: T.label3, fontSize: 11 } }, "读取中…") : null,
    err ? h(Notice, { tone: T.bad, children: err }) : null,
    !busy && !rows.length ? h(Empty, { text: sessionId ? "本会话还没有写入记忆" : "拿不到会话 id，显示的是全库" }) : null,
    rows.map(function (m) {
      return h("div", { key: m.id, style: { padding: "7px 0", borderBottom: "1px solid " + T.line1 } },
        h("div", { style: { display: "flex", gap: 6, alignItems: "center", marginBottom: 2 } },
          h(Pill, { color: BRAND.a }, m.kind),
          h("span", { style: { fontSize: 10, color: T.label3 } }, m.scope),
          m.pinned ? h(Pill, { color: T.warn }, "置顶") : null,
          h("span", { style: { fontSize: 10, color: T.label3, marginLeft: "auto" } }, m.chars + " 字"),
        ),
        h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.6 } }, String(m.text || "").slice(0, 200)),
      );
    }),
  );
}

function PageMemories(props) {
      var d = props.data;
      var rows = d.memories || [];
      var qS = useState("");
      var kindS = useState("");
      var trustS = useState("");
      var pinS = useState(false);
      var editS = useState(null);
      var busyS = useState(false);
      var troubleS = useState(null);
      var flashS = useState(null);
      var killS = useState(null);
      var reasonS = useState("");
      var conflictS = useState(null);
      var conflictOpenS = useState(false);
      var sortS = useState("updated");

      var q = qS[0], setQ = qS[1];
      var fKind = kindS[0], setFKind = kindS[1];
      var fTrust = trustS[0], setFTrust = trustS[1];
      var fPin = pinS[0], setFPin = pinS[1];
      var edit = editS[0], setEdit = editS[1];
      var busy = busyS[0], setBusy = busyS[1];
      var trouble = troubleS[0], setTrouble = troubleS[1];
      var flash = flashS[0], setFlash = flashS[1];
      var killId = killS[0], setKillId = killS[1];
      var reason = reasonS[0], setReason = reasonS[1];
      var conflicts = conflictS[0], setConflicts = conflictS[1];
      var conflictOpen = conflictOpenS[0], setConflictOpen = conflictOpenS[1];
      var sortBy = sortS[0], setSortBy = sortS[1];

      var filtered = useMemo(function () {
        var needle = q.trim().toLowerCase();
        var list = rows.filter(function (m) {
          if (fKind && m.kind !== fKind) return false;
          if (fTrust && m.trust !== fTrust) return false;
          if (fPin && !m.pinned) return false;
          if (!needle) return true;
          var hay = ((m.title || "") + " " + (m.text || "") + " " + (m.tags || []).join(" ") + " " + (m.scope || "")).toLowerCase();
          return hay.indexOf(needle) >= 0;
        });
        /* v1.40.0：rows 默认按 updatedAt 降序；这里提供用户可切换的排序，
           显著性/使用次数此前在 state 里有值但列表无法按它排。 */
        list.sort(function (a, b) {
          if (sortBy === "updatedAsc") return String(a.updatedAt || "").localeCompare(String(b.updatedAt || ""));
          if (sortBy === "salience") return (Number(b.salience) || 0) - (Number(a.salience) || 0);
          if (sortBy === "useCount") return (Number(b.useCount) || 0) - (Number(a.useCount) || 0);
          if (sortBy === "pinned") return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
          return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
        });
        return list;
      }, [rows, q, fKind, fTrust, fPin, sortBy]);

      function submit() {
        if (!edit) return;
        var draft = edit.draft;
        if (!String(draft.text || "").trim()) { setTrouble("正文不能为空。"); return; }
        if (draft.trust === "verified" && !String(draft.evidence || "").trim()) {
          setTrouble("可信度选了「有证据」，就必须填证据 —— 降级不丢人，冒充才丢人。");
          return;
        }
        setBusy(true);
        setTrouble(null);
        var payload = {
          action: edit.id ? "update" : "save",
          id: edit.id || undefined,
          text: draft.text,
          title: draft.title || undefined,
          kind: draft.kind,
          trust: draft.trust,
          scope: draft.scope || "global",
          tags: String(draft.tags || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean),
          pinned: !!draft.pinned,
          evidence: draft.evidence || undefined,
        };
        if (edit.id) {
          payload = {
            action: "update", id: edit.id,
            patch: {
              text: draft.text, title: draft.title, kind: draft.kind, trust: draft.trust,
              scope: draft.scope || "global",
              tags: String(draft.tags || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean),
              pinned: !!draft.pinned, evidence: draft.evidence,
            },
          };
        }
        fetchJson(API + "/memory", { method: "POST", body: payload }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setTrouble((r.data && r.data.error) || r.error || "保存失败");
            return;
          }
          setEdit(null);
          setFlash(edit.id ? "已更新" : "已写入一条记忆");
          props.refresh();
        });
      }

      function remove(id, reason) {
        setBusy(true);
        fetchJson(API + "/memory", { method: "POST", body: { action: "forget", id: id, reason: reason } }).then(function (r) {
          setBusy(false);
          setKillId(null);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "删除失败");
            return;
          }
          setFlash("已软删 " + id + "（可恢复：数据文件里只是打了 tombstone）");
          props.refresh();
        });
      }

      return h(React.Fragment, null,
        h(Card, { title: "记忆库 / " + filtered.length + " ∕ " + rows.length + " 条" },
          h("div", { style: S.row },
            h("input", {
              style: Object.assign({}, S.input, { flex: 1, minWidth: 140 }),
              placeholder: "搜索标题、正文、标签、作用域…",
              value: q, onChange: function (e) { setQ(e.target.value); },
            }),
            h("select", { style: S.input, value: fKind, onChange: function (e) { setFKind(e.target.value); } },
              h("option", { value: "" }, "全部类型"),
              KINDS.map(function (k) { return h("option", { key: k, value: k }, KIND_ZH[k] || k); })),
            h("select", { style: S.input, value: fTrust, onChange: function (e) { setFTrust(e.target.value); } },
              h("option", { value: "" }, "全部可信度"),
              TRUSTS.map(function (t) { return h("option", { key: t, value: t }, TRUST_MARK[t] + " " + TRUST_ZH[t]); })),
            h("label", { style: { display: "inline-flex", gap: 5, alignItems: "center", fontSize: 11, color: T.label2 } },
              h(Switch, { checked: fPin, onChange: function (next) { setFPin(next); }, label: "只看钉住" }), "只看钉住"),
            h("select", { style: Object.assign({}, S.input, { width: 116 }), value: sortBy, "aria-label": "排序", title: "排序", onChange: function (e) { setSortBy(e.target.value); } },
              h("option", { value: "updated" }, "最近更新"),
              h("option", { value: "updatedAsc" }, "最早更新"),
              h("option", { value: "salience" }, "显著性高→低"),
              h("option", { value: "useCount" }, "使用次数多→少"),
              h("option", { value: "pinned" }, "钉住优先")),
            h("button", { style: Object.assign({}, S.btn, S.btnPrimary), onClick: function () { setEdit({ id: null, draft: blankDraft() }); setTrouble(null); } }, "记一条")),
          /* v1.35.0：内核已有 /export 与 /conflicts，此前内嵌面板无入口。 */
          h("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 } },
            h("a", { href: API + "/export?format=json", download: "dsh-toolbox-memories.json", style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, textDecoration: "none" }) }, "导出 JSON"),
            h("button", { type: "button", style: Object.assign({}, S.btn, S.btnQuiet, { height: 26 }), onClick: function () {
              var next = !conflictOpen; setConflictOpen(next);
              if (next && conflicts == null) {
                fetchJson(API + "/conflicts?limit=20").then(function (r) {
                  var d2 = r && r.data ? r.data : r;
                  setConflicts(d2 && d2.ok ? d2 : { ok: false, pairs: [], error: (d2 && d2.error) || "读取失败" });
                });
              }
            } }, conflictOpen ? "收起矛盾" : "矛盾检查")),
          conflictOpen ? h("div", { style: Object.assign({}, S.card, { marginTop: 6 }) },
            h("div", { style: S.cardTitle }, "矛盾记忆对"),
            /* v1.48.0：/conflicts 返回 scanned/comparisons（扫描条数/比较对数），v1.35.0 只显示了 pairs。 */
            conflicts && conflicts.ok ? h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 4 } },
              "扫描 " + (Number(conflicts.scanned) || 0) + " 条 · 比较 " + (Number(conflicts.comparisons) || 0) + " 对") : null,
            !conflicts ? h("div", { style: { fontSize: 11, color: T.label3 } }, "加载中…")
              : (!conflicts.ok || !conflicts.pairs || !conflicts.pairs.length)
                ? h("div", { style: { fontSize: 11, color: T.label3 } }, String(conflicts.error || "没有发现矛盾记忆对。"))
                : h("div", { style: { display: "flex", flexDirection: "column", gap: 5 } },
                    conflicts.pairs.map(function (p, i) {
                      return h("div", { key: "cf" + i, style: { fontSize: 11, color: T.label2, lineHeight: 1.5 } },
                        "· " + String(p.why || "矛盾") + " ｜ " + String((p.a && (p.a.text || p.a.id)) || "").slice(0, 60) + " ↔ " + String((p.b && (p.b.text || p.b.id)) || "").slice(0, 60));
                     }))) : null,
          flash ? h("div", { style: { fontSize: 11, color: T.ok, marginTop: 6 } }, flash) : null,
          edit && !edit.id ? h(MemoryForm, {
            draft: edit.draft, busy: busy, trouble: trouble,
            onChange: function (next) { setEdit({ id: null, draft: next }); },
            onSave: submit,
            onCancel: function () { setEdit(null); setTrouble(null); },
          }) : null,
          h("div", { style: { display: "flex", flexDirection: "column", gap: 4, marginTop: 10 } },
            filtered.length
              ? filtered.map(function (m) {
                  var col = KIND_COLOR[m.kind] || T.label2;
                  var open = edit && edit.id === m.id;
                  return h("div", { key: m.id, style: { borderTop: "1px solid " + T.line1, paddingTop: 6 } },
                    h("div", {
                      style: { display: "flex", gap: 8, alignItems: "baseline", cursor: "pointer" },
                      onClick: function () { setEdit(open ? null : { id: m.id, draft: draftOf(m) }); setTrouble(null); setKillId(null); },
                    },
                      h("span", { style: { color: m.trust === "verified" ? T.ok : m.trust === "stale" ? T.warn : T.label3, flex: "0 0 auto", fontWeight: 700 } }, TRUST_MARK[m.trust] || "?"),
                      h("span", { style: { color: T.label1, flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        (m.title ? m.title + " — " : "") + String(m.text || "").slice(0, 110)),
                      m.pinned ? h(Pill, { color: T.warn }, "钉住") : null,
                      h(Pill, { color: col }, KIND_ZH[m.kind] || m.kind),
                      m.origin ? h(Pill, null, "源:" + m.origin) : null,
                      h(Pill, null, m.layer || "L1"),
                      h(Pill, null, m.scope && m.scope !== "global" ? m.scope : "全局"),
                      h("span", { style: { color: T.label3, fontSize: 10, flex: "0 0 auto", fontVariantNumeric: "tabular-nums" } }, ago(m.updatedAt || m.createdAt))),
                    open ? h(React.Fragment, null,
                      h(MemoryForm, {
                        draft: edit.draft, busy: busy, trouble: trouble,
                        onChange: function (next) { setEdit({ id: m.id, draft: next }); },
                        onSave: submit,
                        onCancel: function () { setEdit(null); setTrouble(null); },
                      }),
                      h("div", { style: S.row },
                        h("span", { style: Object.assign({}, S.mono, { color: T.label3 }) }, m.id),
                        m.salienceSource ? h("span", { style: { color: T.label3, fontSize: 10 } }, "salienceSource=" + m.salienceSource) : null,
                        /* 2026-12-17（v1.55.0）engram maturation：记忆成熟度可见。 */
                        m.maturity ? h("span", { style: { color: T.label3, fontSize: 10 } }, "成熟度=" + m.maturity) : null,
                        m.sourceSummary ? h("span", { style: { color: T.label3, fontSize: 10 }, title: JSON.stringify(m.sourceSummary) }, "来源:" + [m.sourceSummary.kind, m.sourceSummary.sessionId || m.sourceSummary.tool || m.sourceSummary.inboxId || m.sourceSummary.goalId].filter(Boolean).join("/")) : null,
                        h("span", { style: { flex: 1 } }),
                        killId === m.id
                          ? h("span", { style: S.row },
                              h("input", {
                                style: Object.assign({}, S.input, { width: 180 }),
                                placeholder: "删除原因（必填，写进审计）",
                                value: reason,
                                onChange: function (e) { setReason(e.target.value); },
                              }),
                              h("button", { style: S.btn, disabled: busy, onClick: function () { remove(m.id, reason); } }, "确认删除"),
                              h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { setKillId(null); setReason(""); } }, "取消"))
                          : h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { setKillId(m.id); } }, "删除"))
                    ) : null);
                })
              : h(Empty, { text: rows.length ? "当前筛选下没有匹配" : "库还是空的" })))
      );
    }
