    // ---------- 页面：洞察 ----------
    //
    // 三张图全部手写 SVG / CSS，不引图表库：零依赖是硬承诺，而且这三张各 20 行就够。
    function PageInsight(props) {
      var d = props.data;
      var m = d.metrics || {};
      var recent = Array.isArray(m.recent) ? m.recent : [];
      var daily = Array.isArray(m.daily) ? m.daily : [];
      var kinds = (d.overview && d.overview.kinds) || [];
      var total = 0;
      for (var i = 0; i < kinds.length; i += 1) total += Number(kinds[i].count) || 0;
      var peak = 0;
      for (var j = 0; j < recent.length; j += 1) peak = Math.max(peak, Number(recent[j].tokens) || 0);
      var dmax = 1;
      for (var t = 0; t < daily.length; t += 1) dmax = Math.max(dmax, Number(daily[t].tokens) || 0);

      /* 曲线 */
      var W = 800, H = 150, padX = 10, padY = 10;
      var span = Math.max(1, recent.length - 1);
      var stepX = (W - padX * 2) / span;
      var pts = [];
      var dots = [];
      for (var k = 0; k < recent.length; k += 1) {
        var x = padX + k * stepX;
        var y = H - padY - ((Number(recent[k].tokens) || 0) / Math.max(1, peak)) * (H - padY * 2);
        pts.push(x.toFixed(1) + "," + y.toFixed(1));
        if (recent[k].level === "warn" || recent[k].level === "critical") {
          dots.push(h("circle", { key: "d" + k, cx: x, cy: y, r: 3, fill: T.warn }));
        }
      }
      var areaPath = recent.length
        ? "M" + padX + "," + (H - padY) + " L" + pts.join(" L") + " L" + (padX + span * stepX).toFixed(1) + "," + (H - padY) + " Z"
        : "";
      var spark = recent.length
        ? h("svg", { viewBox: "0 0 " + W + " " + H, style: { display: "block", width: "100%", height: 150 }, preserveAspectRatio: "none" },
            h("defs", null,
              h("linearGradient", { id: "nxInsightFill", x1: 0, y1: 0, x2: 0, y2: 1 },
                h("stop", { offset: 0, stopColor: ACCENT, stopOpacity: 0.32 }),
                h("stop", { offset: 1, stopColor: ACCENT, stopOpacity: 0 }))),
            h("path", { d: areaPath, fill: "url(#nxInsightFill)" }),
            h("polyline", { points: pts.join(" "), fill: "none", stroke: ACCENT, strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round" }),
            dots)
        : h(Empty, { text: "还没有 turn 指标：发几条消息，这里会画出上下文规模的走势" });

      /* 环形 */
      var R = 52, C = 2 * Math.PI * R;
      var off = 0;
      var ring = [];
      for (var a = 0; a < kinds.length; a += 1) {
        var frac = total ? (Number(kinds[a].count) || 0) / total : 0;
        if (frac > 0) {
          ring.push(h("circle", {
            key: "s" + a, cx: 66, cy: 66, r: R, fill: "none",
            stroke: KIND_COLOR[kinds[a].kind] || chartColor(a), strokeWidth: 16,
            strokeDasharray: (frac * C).toFixed(2) + " " + (C - frac * C).toFixed(2),
            strokeDashoffset: (-off * C).toFixed(2),
            transform: "rotate(-90 66 66)",
          }));
        }
        off += frac;
      }
      var donut = h("svg", { width: 132, height: 132, viewBox: "0 0 132 132" },
        h("circle", { cx: 66, cy: 66, r: R, fill: "none", stroke: soft(ACCENT, 12), strokeWidth: 16 }),
        ring,
        h("text", { x: 66, y: 63, textAnchor: "middle", fill: T.label1, fontSize: 19, fontWeight: 600 }, total),
        h("text", { x: 66, y: 80, textAnchor: "middle", fill: T.label3, fontSize: 10 }, "条记忆"));

      var folds = Number(m.folds) || 0;
      var saving = Number(m.saving) || 0;
      var last = m.lastFold;

      return h(React.Fragment, null,
        h(Card, { title: "上下文规模曲线 / " + (recent.length ? "最近 " + recent.length + " 个 turn · 峰值 " + peak + "t（估算）" : "还没有数据") }, spark),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10 } },
          h(Card, { title: "14 天热力 / 颜色深浅 = 当天累计 token" },
            h("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 5 } },
              daily.map(function (x) {
                var v = Number(x.tokens) || 0;
                var frac = v / dmax;
                return h("div", {
                  key: x.date,
                  title: x.date + "：token " + v + " · turn " + x.turns + " · 折叠 " + x.folds,
                  style: {
                    aspectRatio: "1 / 1", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 9, color: v ? "#fff" : T.label3,
                    background: v ? "color-mix(in srgb, " + ACCENT + " " + Math.round(18 + frac * 72) + "%, transparent)" : soft(ACCENT, 8),
                  },
                }, x.label);
              }))),
          h(Card, { title: "记忆构成 / 按 kind 的环形占比" },
            h("div", { style: { display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" } },
              donut,
              h("div", { style: { display: "flex", flexDirection: "column", gap: 5, fontSize: 11 } },
                kinds.length
                  ? kinds.map(function (kk) {
                      return h("span", { key: kk.kind, style: { color: T.label2 } },
                        h("i", { style: { display: "inline-block", width: 9, height: 9, borderRadius: 3, marginRight: 5, background: KIND_COLOR[kk.kind] || ACCENT } }),
                        (KIND_ZH[kk.kind] || kk.kind) + " " + kk.count);
                    })
                  : h("span", { style: { color: T.label3 } }, "还没有记忆"))))),
        h(Card, { title: "折叠与节省 / 来自审计表 action=fold" },
          h("div", { style: { display: "flex", flexDirection: "column", gap: 6, fontSize: 11.5 } },
            h("div", { style: S.row }, h(Pill, null, "折叠次数 " + folds), h(Pill, null, "累计节省 " + (saving ? saving + "t" : "—")),
              h(Pill, { color: T.label3 }, last ? "最近 " + String(last.at || "").slice(5, 19) : "还没折叠过")),
            /* v1.46.0：metrics.by（auto/hard/single/manual）state 已算、UI 从未读。 */
            (function () {
              var byMap = m.by || {};
              var labels = { auto: "自动", hard: "强力", single: "单条", manual: "手动" };
              var parts = [];
              Object.keys(labels).forEach(function (k) {
                var cnt = Number(byMap[k]) || 0;
                if (cnt) parts.push(labels[k] + " " + cnt);
              });
              return h("div", { style: { color: T.label3 } },
                parts.length ? "折叠来源：" + parts.join(" · ") : "折叠来源：还没有折叠");
            })(),
            h("div", { style: { color: T.label3 } }, "只在 role=tool 的旧工具输出上折，原文写进 events.jsonl；折叠后 role 与 tool_call_id 原样保留。"))));
    }
