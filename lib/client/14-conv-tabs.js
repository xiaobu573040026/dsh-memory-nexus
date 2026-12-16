    // ---------- 会话页内的标签（conversation.view） ----------

    // 这个槽位和主页面不共享导航：它在一次会话里回答一个具体问题 ——
    // 这轮上下文吃了多少、插件要往里塞什么、有没有值得记下来的东西。
    function ConversationView() {
      var nx = useToolbox();
      var view = nx.view;
      var data = view.kind === "ready" ? view.data : null;
      var textS = useState("");
      var text = textS[0], setText = textS[1];
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];

      function save() {
        if (!String(text).trim()) return;
        setBusy(true);
        fetchJson(API + "/memory", {
          method: "POST",
          body: { action: "save", text: text, kind: "note", trust: "stated", scope: "global" },
        }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "写入失败");
            return;
          }
          setText("");
          setFlash("已记下（下次会话会被检索到）");
          nx.refresh();
        });
      }

      if (!data) {
        return h("div", { style: { padding: 12, fontSize: 12, color: T.label3 } },
          view.kind === "failed" ? "DSH 插件工具箱：读不到状态（" + view.message + "）" : "DSH 插件工具箱：读取中…");
      }
      var ctx = data.context || {};
      var budget = ctx.budget || {};
      var summary = ctx.summary || {};
      var inj = data.injection || {};
      var known = Number(budget.windowTokens) > 0 && budget.ratio != null && Number.isFinite(Number(budget.ratio));
      var ratio = known ? Number(budget.ratio) : 0;
      var level = budget.level || "unknown";
      var color = level === "critical" ? T.bad : level === "warn" ? T.warn : level === "ok" ? T.ok : T.label3;
      var recent = (data.memories || []).slice(0, 6);

      /*
       * 子插件状态带（2026-12-14 UI 重构）。
       *
       * 这一屏是「DSH 插件工具箱在 DSH 里的门面」，但原来只有上下文一个维度 ——
       * 用户看不到别的四个子插件是开是关。加一条 5 格状态带，各自用子插件主题色，
       * 一眼扫完整个工具箱的状态，不需要点进任何页面。
       */
      var ov = data.overview || {};
      var cfg = data.config || {};
      /* v1.43.0：模块总开关 config.modules.* 也能关掉子插件（capabilities.js:74 已支持 {enabled:false}），
         此前状态带只读 cfg.armor/zhThinking 子开关，模块关了仍显示「开」。判定与 capabilities 对齐。 */
      function modOn(id, subEnabled) {
        if (!subEnabled) return false;
        var raw = cfg.modules && cfg.modules[id];
        if (raw === false) return false;
        if (raw && typeof raw === "object" && raw.enabled === false) return false;
        return true;
      }
      var armorOn = modOn("armor", !!(cfg.armor && cfg.armor.enabled !== false));
      var zhOn = modOn("zh", !(cfg.zhThinking && cfg.zhThinking.enabled === false));
      var perf = data.perf || {};
      var strips = [
        { c: "#7c5cff", n: "记忆", v: ov.memories == null ? "—" : String(ov.memories) },
        { c: "#06b6d4", n: "上下文", v: known ? Math.round(ratio * 100) + "%" : "—" },
        { c: "#e11d48", n: "中文思考", v: zhOn ? "开" : "关" },
        { c: "#71767f", n: "破甲", v: armorOn ? "开" : "关" },
        { c: "#f59e0b", n: "性能", v: perf && perf.score != null ? String(Math.round(perf.score)) : "—" },
      ];
      var waterHint = known
        ? "水位阈值：偏高 " + Math.round((budget.warnRatio || 0) * 100) + "% · 临界 " + Math.round((budget.criticalRatio || 0) * 100) + "%"
        : "在设置里填 windowTokens 后才有百分比";

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10, padding: 10 } },
        /*
         * 页头渐变条（2026-12-14 UI 重构）。
         * 会话内这个标签原来没有任何视觉标识，和宿主的日志流混在一起。
         * 一条 3px 品牌渐变就够了 —— 不占高度，但一眼知道「这段是DSH 插件工具箱」。
         */
        h("div", { key: "nx-topbar", style: { height: 3, borderRadius: 2, background: GRAD, flex: "0 0 auto" } }),
        /* 5 个子插件状态：各用自己的主题色，不进子页也能看全 */
        h("div", { key: "nx-strip", style: { display: "flex", gap: 6, flexWrap: "wrap" } },
          strips.map(function (st) {
            return h("div", {
              key: "st-" + st.n,
              style: {
                display: "inline-flex", alignItems: "center", gap: 5,
                padding: "3px 8px", borderRadius: T.rSm,
                border: "1px solid " + soft(st.c, 30),
                background: soft(st.c, 7),
                fontSize: 10.5, color: T.label2,
              },
            },
              h("span", { style: { width: 5, height: 5, borderRadius: 3, background: st.c, flex: "0 0 auto" } }),
              h("span", null, st.n),
              h("b", { style: { color: st.c, fontWeight: 650, marginLeft: 1 } }, st.v));
          })),
        h(Card, { title: "这一轮的上下文" },
          h("div", { style: S.row },
            h(Pill, { color: color }, known ? "已用 " + Math.round(ratio * 100) + "%" : "窗口未知"),
            h(Pill, null, "≈ " + (budget.used || 0) + " token"),
            h(Pill, null, (summary.messages || []).length + " 条消息"),
            h(Pill, null, "注入 " + ((inj.items || []).length) + " 条 / " + (inj.chars || 0) + " 字")),
          /* 水位条按健康度着色：ok 绿 / warn 黄 / critical 红（信息设计，不是装饰） */
          known ? h("div", { style: { marginTop: 6 } },
            h(Bar, { pct: ratio * 100, color: color, title: Math.round(ratio * 100) + "%" })) : null,
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 6 } }, waterHint)),
        h(Card, { title: "本回合会追加进上下文的内容" },
          inj.text ? h("pre", { style: S.pre }, inj.text) : h(Empty, { text: "没有可注入的记忆" })),
        h(Card, { title: "随手记一条" },
          h("div", { style: S.row },
            h("input", {
              style: Object.assign({}, S.input, { flex: 1 }),
              placeholder: "例：以后 UI 改动都先跑 smoke 再交",
              value: text,
              onChange: function (e) { setText(e.target.value); },
              onKeyDown: function (e) { if (e.key === "Enter") save(); },
            }),
            h("button", { style: S.btn, disabled: busy, onClick: save }, busy ? "…" : "记下")),
          flash ? h("div", { style: { fontSize: 11, color: T.ok, marginTop: 5 } }, flash) : null),
        h(Card, { title: "最近记忆" },
          recent.length
            ? recent.map(function (m) {
                return h("div", { key: m.id, style: { display: "flex", gap: 6, alignItems: "baseline", fontSize: 11, marginBottom: 3 } },
                  h(Pill, { color: KIND_COLOR[m.kind] || T.label2 }, KIND_ZH[m.kind] || m.kind),
                  h("span", { style: { color: T.label2, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, String(m.text || "").slice(0, 90)));
              })
            : h(Empty, { text: "还没有记忆" })));
    }
