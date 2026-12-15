    // ---------- 通用小件 ----------

    function fmtNum(n) {
      if (n === null || n === undefined) return "-";
      var v = Number(n);
      if (!isFinite(v)) return "-";
      if (v >= 1000000) return (v / 1000000).toFixed(1) + "M";
      if (v >= 10000) return (v / 1000).toFixed(0) + "k";
      return String(v);
    }

    function fmtBytes(n) {
      var v = Number(n) || 0;
      if (v >= 1048576) return (v / 1048576).toFixed(1) + " MB";
      if (v >= 1024) return Math.round(v / 1024) + " KB";
      return v + " B";
    }

    function ago(iso) {
      if (!iso) return "-";
      var t = Date.parse(iso);
      if (!isFinite(t)) return String(iso).slice(0, 16);
      var s = Math.max(0, Math.round((Date.now() - t) / 1000));
      if (s < 60) return s + " 秒前";
      if (s < 3600) return Math.round(s / 60) + " 分钟前";
      if (s < 86400) return Math.round(s / 3600) + " 小时前";
      return Math.round(s / 86400) + " 天前";
    }

    function Stat(props) {
      return h("div", { style: S.stat },
        h("div", { style: S.statLabel }, props.label),
        // 有 tone（比如告警）就用单色，其余用品牌渐变文字：一眼能看出「哪个数字要紧张」。
        h("div", { style: props.tone ? Object.assign({}, S.statValue, { color: props.tone }) : Object.assign({}, S.statValue, GRAD_TEXT) }, fmtNum(props.value)),
        props.hint ? h("div", { style: S.statHint }, props.hint) : null
      );
    }

    function Pill(props) {
      var style = props.color
        ? Object.assign({}, S.pill, { color: props.color, borderColor: soft(props.color, 34) })
        : S.pill;
      return h("span", { style: style, title: props.title || undefined }, props.children || props.text);
    }

    function Card(props) {
      return h("div", { style: S.card },
        props.title ? h("div", { style: S.cardTitle }, props.title, props.right || null) : null,
        props.children
      );
    }

    /*
     * 进度条（2026-12-14 加 color）。
     *
     * 为什么加：水位是**信息**不是装饰 —— 37% 和 91% 应该一眼分得开。
     * 原来所有 Bar 都用同一个品牌渐变，颜色不表意，等于浪费一个免费维度。
     * 现在 调用方可传 color（按 ok/warn/critical 着色），不传时保持原渐变。
     */
    function Bar(props) {
      var pct = Math.max(0, Math.min(100, Number(props.pct) || 0));
      var fill = Object.assign({}, S.barFill, { width: pct + "%" });
      if (props.color) fill.background = props.color;
      return h("div", { style: S.bar, title: props.title || undefined },
        h("div", { style: fill })
      );
    }

    function Empty(props) {
      return h("div", { style: S.empty }, props.text);
    }

    function Notice(props) {
      var tone = props.tone || T.warn;
      return h("div", {
        style: {
          display: "flex", gap: 8, alignItems: "flex-start", padding: "7px 10px",
          borderRadius: T.rSm, border: "1px solid " + soft(tone, 32),
          background: soft(tone, 8), color: T.label2, fontSize: 11,
        },
      },
        h("span", { style: { color: tone, fontWeight: 700, flex: "0 0 auto" } }, props.mark || "!"),
        h("div", { style: { minWidth: 0 } }, props.children)
      );
    }

    function StatusLine(props) {
      var view = props.view;
      if (!view || view.kind === "loading") {
        return h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } },
          // ui-allow: chrome —— 加载态灰点表示「还没有数据」，是状态指示不是图表
          h("span", { style: Object.assign({}, S.dot, { background: T.label3 }) }),
          h("span", { style: S.desc }, "读取中…"));
      }
      if (view.kind === "ready") {
        var at = view.data && view.data.at ? view.data.at : null;
        return h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } },
          h("span", { style: Object.assign({}, S.dot, { background: T.ok }) }),
          h("span", { style: S.desc }, "已连接 · " + ago(at) + "更新"));
      }
      return h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } },
        h("span", { style: Object.assign({}, S.dot, { background: T.bad }) }),
        h("span", { style: S.desc, title: view.message },
          "读取失败 · " + (view.lastSuccessAt ? "上次成功 " + ago(new Date(view.lastSuccessAt).toISOString()) : "从未成功")));
    }

    function FailureBox(props) {
      var view = props.view;
      if (!view || view.kind !== "failed") return null;
      return h(Notice, { tone: T.bad, mark: "×" },
        h("div", null, "接口报错：" + view.message),
        h("div", { style: { marginTop: 3, color: T.label3 } },
          view.lastSuccessAt
            ? "下面如有数字，那是 " + ago(new Date(view.lastSuccessAt).toISOString()) + " 读到的旧值，不是现在。"
            : "还没有成功读到过任何数据。"),
        h("div", { style: { marginTop: 5 } },
          h("button", { style: S.btn, onClick: props.onRetry }, "重试")));
    }
