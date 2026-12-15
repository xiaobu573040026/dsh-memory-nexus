    // ---------- 页面：上下文 ----------

    function PageContext(props) {
      var d = props.data;
      var ctx = d.context || {};
      var summary = ctx.summary || {};
      var budget = ctx.budget || {};
      var plan = ctx.plan || {};
      var planMax = 1;
      for (var pi = 0; pi < (plan.plan || []).length; pi += 1) {
        planMax = Math.max(planMax, Number(plan.plan[pi].tokens) || 0);
      }
      var foldMsgS = useState(null);
      var foldMsg = foldMsgS[0], setFoldMsg = foldMsgS[1];
      // 折叠是「登记意图」：请求发生在两步之间，此刻没有将要发送的数组可改，
      // 真正改写发生在下一次 pre-step（服务端 pendingFold）。
      function doFold(max) {
        setFoldMsg("登记中…");
        fetchJson(API + "/fold", { method: "POST", body: { max: max, minTokens: 400, confirm: true } }).then(function (r) {
          var body = (r && r.data) || null;
          if (!r || !r.ok || (body && body.ok === false)) {
            setFoldMsg((body && body.error) || (r && r.error) || "折叠失败");
            return;
          }
          if (!body || !body.registered) {
            setFoldMsg((body && body.note) || "没有可折叠的条目");
            return;
          }
          setFoldMsg("已登记折叠 " + body.registered + " 条（预计省 " + body.saving + " token）：你下一次发消息时生效");
          if (typeof props.refresh === "function") props.refresh();
        });
      }
      // v1.10.0：登记恢复 surface 折叠（restoreFoldEvent 接线）—— 下一次 pre-step 生效。
      function restoreFold(archiveId) {
        setFoldMsg("登记恢复中…");
        fetchJson(API + "/surface-fold/restore", { method: "POST", body: { archiveId: archiveId } }).then(function (r) {
          var body = (r && r.data) || null;
          if (!r || !r.ok || (body && body.ok === false)) { setFoldMsg((body && body.error) || (r && r.error) || "恢复登记失败"); return; }
          setFoldMsg("已登记恢复 " + archiveId + "：下一次发消息时生效");
        });
      }
      var segments = summary.segments || [];
      var messages = summary.messages || [];
      var known = budget.available && Number(budget.windowTokens) > 0;
      var ratio = Number(budget.ratio);
      var level = budget.level || "unknown";
      var levelColor = level === "critical" ? T.bad : level === "warn" ? T.warn : level === "ok" ? T.ok : T.label3;
      var levelZh = { ok: "舒适", warn: "偏高", critical: "临界", unknown: "未知窗口", empty: "空" }[level] || level;
      var total = 1;
      for (var s = 0; s < segments.length; s += 1) total = Math.max(total, segments[s].tokens || 0);

      return h(React.Fragment, null,
        h(Card, { title: "上下文水位 / Context waterline" },
          h("div", { style: { display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" } },
            h(Ring, {
              ratio: known ? ratio : 0,
              color: known ? levelColor : T.label3,
              text: known ? Math.round((ratio || 0) * 100) + "%" : "—",
              sub: known ? "已用" : "未设窗口",
            }),
            h("div", { style: { minWidth: 200, flex: 1, display: "flex", flexDirection: "column", gap: 6 } },
              h("div", { style: S.row },
                h(Pill, { color: levelColor }, "水位 " + levelZh),
                h(Pill, null, "已用 ≈ " + (budget.used || 0) + " token"),
                known ? h(Pill, null, "窗口 " + budget.windowTokens + " · 剩余 ≈ " + (budget.remaining || 0)) : null),
              known
                ? null
                : h(Notice, { tone: T.warn },
                    "窗口大小没配置，所以这里不显示百分比 —— 没有分母的百分比是假精度。",
                    h("div", { style: { marginTop: 3, color: T.label3 } }, "在「设置」里填 context.windowTokens（例如 128000）后即可显示真实水位。")),
              h("div", { style: { fontSize: 11, color: T.label3 } }, ctx.note || ""),
              h("div", { style: { fontSize: 11, color: T.label3 } },
                "token 为本地估算（CJK 按 0.9/字），不是模型分词器的精确值 —— 但比例可信，绝对值只作量级参考。")))),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 } },
          h(Card, { title: "分段占用" },
            segments.length
              ? segments.map(function (sg) {
                  var pct = Math.max(1, Math.round((sg.tokens || 0) / total * 100));
                  var col = ROLE_COLOR[sg.key] || T.label2;
                  return h("div", { key: sg.key, style: { marginBottom: 7 } },
                    h("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 2 } },
                      h("span", { style: { color: T.label2 } }, sg.label + " · " + (sg.count || 0) + " 条"),
                      h("span", { style: { color: T.label3, fontVariantNumeric: "tabular-nums" } }, "≈ " + (sg.tokens || 0) + " t")),
                    h("div", { style: Object.assign({}, S.bar, { height: 6 }) },
                      h("div", { style: Object.assign({}, S.barFill, { width: pct + "%", background: col }) })));
                })
              : h(Empty, { text: "还没有观测到消息：先在会话里发一句话" })),
          h(Card, {
            title: "压缩计划 / 折叠执行",
            right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6 } },
              h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { doFold(1); } }, "折最大的 1 条"),
              h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { doFold(3); } }, "折 3 条")),
          },
            (plan.plan || []).length
              ? h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
                  (plan.plan || []).map(function (p, idx) {
                    var tone = p.risk === "high" ? T.bad : p.risk === "medium" ? T.warn : T.label2;
                    var w = Math.max(3, Math.round((Number(p.tokens) || 0) / planMax * 100));
                    return h("div", { key: idx },
                      h("div", { style: { display: "flex", gap: 8, alignItems: "baseline", fontSize: 11, flexWrap: "wrap" } },
                        h(Pill, { color: tone }, p.risk === "high" ? "高风险" : p.risk === "medium" ? "中" : "低"),
                        h("span", { style: { color: T.label1 } }, "第 " + ((p.index || 0) + 1) + " 条"),
                        h("span", { style: { color: T.label3, fontVariantNumeric: "tabular-nums" } }, "≈ " + (p.tokens || 0) + " t"),
                        h("span", { style: { marginLeft: "auto", color: T.label3 } },
                          "可省 ≈ " + Math.max(0, (p.tokens || 0) - 80) + " t · " + (p.action || ""))),
                      h("div", { style: Object.assign({}, S.bar, { height: 6, marginTop: 4 }) },
                        h("div", { style: Object.assign({}, S.barFill, { width: w + "%", background: tone }) })));
                  }),
                  h("div", { style: { marginTop: 2, fontSize: 11, color: T.label3 } }, plan.note || ""))
              : h(Empty, { text: "没有需要压缩的部分" }),
            foldMsg ? h("div", { style: { marginTop: 6, fontSize: 11, color: T.label2 } }, foldMsg) : null)),
        (function () {
          var sf = d.surfaceFold || null;
          var sfRows = sf && Array.isArray(sf.applied) ? sf.applied : [];
          var sfTotal = sf && sf.total ? sf.total : null;
          return h(Card, { title: "surface 真折叠 / Surface fold" },
            sf
              ? h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
                  h("div", { style: S.row },
                    h(Pill, null, "累计 " + ((sfTotal && sfTotal.count) || 0) + " 条"),
                    h(Pill, null, "省 ≈ " + ((sfTotal && sfTotal.savedChars) || 0) + " 字符"),
                    h(Pill, { color: T.label3 }, "触发 " + (sf.why || "?"))),
                  h("div", { style: { fontSize: 11, color: T.label3 } },
                    "最近一次 " + String(sf.at || "") + " · 水位 " + (sf.level || "—") +
                    " · 已用 " + (sf.used || 0) + (sf.windowTokens ? (" / " + sf.windowTokens) : "")),
                  sfRows.length
                    ? sfRows.map(function (r, i) {
                        return h("div", { key: "sf" + i, style: { fontSize: 11, display: "flex", gap: 8, flexWrap: "wrap" } },
                          h("span", { style: { color: T.label3, fontFamily: T.mono } }, "seq " + r.seq),
                          r.error
                            ? h("span", { style: { color: T.bad } }, "失败：" + r.error)
                            : h("span", { style: { color: T.label2 } }, (r.chars || 0) + " → " + (r.newChars || 0) + " 字符 · newSeq " + (r.newSeq == null ? "?" : r.newSeq) + (r.archiveId ? (" · 存档 " + r.archiveId) : "")),
                          r.archiveId
                            ? h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { restoreFold(r.archiveId); } }, "恢复原文")
                            : null);
                      })
                    : h("div", { style: { fontSize: 11, color: T.label3 } }, "最近一次没有成功折叠（可能被宿主拒绝，看上面的 error）"))
              : h(Empty, { text: "还没有 surface 折叠记录：设置 →「自动折叠 / Auto Fold」打开「启用 surface 历史折叠」，水位到档位后才会折（没配窗口时按开关直接放行）" }));
        })(),
        h(Card, { title: "消息清单 · " + messages.length + " 条（含插件注入）" },
          messages.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 3 } },
                messages.map(function (m) {
                  var col = m.injected ? ROLE_COLOR.injected : (ROLE_COLOR[m.role] || T.label2);
                  return h("div", {
                    key: m.index,
                    style: {
                      display: "flex", gap: 8, alignItems: "baseline", padding: "3px 6px", borderRadius: 6,
                      background: m.injected ? soft(ROLE_COLOR.injected, 7) : "transparent",
                    },
                  },
                    h("span", { style: { color: T.label3, fontFamily: T.mono, fontSize: 10, flex: "0 0 26px" } }, "#" + m.index),
                    h(Pill, { color: col }, m.injected ? "注入" : (m.roleZh || m.role)),
                    h("span", { style: { color: T.label3, fontVariantNumeric: "tabular-nums", flex: "0 0 54px" } }, "≈" + m.tokens + " t"),
                    h("span", { style: { color: T.label2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } },
                      m.empty ? "（空内容）" : m.preview));
                }))
            : h(Empty, { text: "暂无消息快照" }))
      );
    }
