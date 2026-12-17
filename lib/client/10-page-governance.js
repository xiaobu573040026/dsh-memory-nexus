    // ---------- 页面：治理 ----------

    function PageGovern(props) {
      var d = props.data;
      var inbox = d.inbox || [];
      var audit = d.audit || [];
      var profile = d.profile || {};
      var busyS = useState(false);
      var flashS = useState(null);
      var auditAllS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flash = flashS[0], setFlash = flashS[1];
      var auditAll = auditAllS[0], setAuditAll = auditAllS[1];

      function act(row, action) {
        setBusy(true);
        fetchJson(API + "/inbox", { method: "POST", body: { action: action, id: row.id } }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "操作失败");
            return;
          }
          setFlash(action === "accept" ? "已转入记忆库：" + row.text.slice(0, 40) : "已忽略这条候选");
          props.refresh();
        });
      }

      function distill() {
        setBusy(true);
        fetchJson(API + "/distill", { method: "POST", body: { level: "all" } }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "蒸馏失败");
            return;
          }
          var scenes = (r.data && r.data.scenes) || [];
          var prof = (r.data && r.data.profile) || {};
          var refused = (r.data && r.data.scenesRefused) || [];
          setFlash("L2 新场景 " + scenes.length + " 张；L3 画像 " + (prof.ready ? "就绪" : "未到阈值") +
            (refused.length ? "；质量门禁跳过 " + refused.length + " 个标签（" + refused.map(function (x) { return x.tag; }).join("、") + "）" : ""));
          props.refresh();
        });
      }

      var counts = profile.counts || {};
      var countKeys = Object.keys(counts);

      return h(React.Fragment, null,
        h(Card, {
          title: "收件箱 / " + inbox.length + " 条待确认",
          right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6 } },
            h("button", { style: Object.assign({}, S.btn, S.btnPrimary), disabled: busy, onClick: distill }, busy ? "处理中…" : "蒸馏 L2 + L3")),
        },
          h("div", { style: { fontSize: 11, color: T.label3, marginBottom: 6 } },
            "候选不自动入库：自动入库的脏数据比没有记忆更糟。这里是你逐条确认的地方。"),
          flash ? h("div", { style: { fontSize: 11, color: T.ok, marginBottom: 6 } }, flash) : null,
          inbox.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
                inbox.map(function (row) {
                  return h("div", {
                    key: row.id,
                    style: {
                      display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 8px",
                      borderRadius: T.rSm, border: "1px solid " + T.line1, background: soft(T.bg1, 50),
                    },
                  },
                    h("div", { style: { flex: 1, minWidth: 0 } },
                      h("div", { style: { fontSize: 12, color: T.label1 } }, row.text),
                      h("div", { style: S.row },
                        h(Pill, { color: KIND_COLOR[row.kind] || T.label2 }, KIND_ZH[row.kind] || row.kind),
                        h(Pill, null, row.label || "命中"),
                        h(Pill, null, row.scope === "global" ? "全局" : (row.scope || "全局")),
                        h(Pill, null, ago(row.at)))),
                    h("div", { style: S.row },
                      h("button", { style: S.btn, disabled: busy, onClick: function () { act(row, "accept"); } }, "接受"),
                      h("button", { style: Object.assign({}, S.btn, S.btnQuiet), disabled: busy, onClick: function () { act(row, "dismiss"); } }, "忽略")));
                }))
            : h(Empty, { text: "没有待确认的候选。每回合的规则式抽取会往这里投递，通常来自你亲口说过的偏好与约束。" })),
        h(Card, { title: "画像 L3" + (profile.ready ? " · 已就绪" : " · 未到阈值") },
          countKeys.length
            ? h("div", { style: S.row },
                countKeys.map(function (k) { return h(Pill, { key: k }, k + " " + counts[k]); }))
            : h(Empty, { text: "还没有画像（阈值见配置 distill.profileMinItems）" }),
          (profile.rules || []).length ? h("div", { style: { marginTop: 8 } },
            h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 3 } }, "规则"),
            profile.rules.map(function (t, i) { return h("div", { key: i, style: { fontSize: 12, color: T.label2 } }, "· " + t); })) : null,
          (profile.preferences || []).length ? h("div", { style: { marginTop: 8 } },
            h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 3 } }, "偏好"),
            profile.preferences.map(function (t, i) { return h("div", { key: i, style: { fontSize: 12, color: T.label2 } }, "· " + t); })) : null,
          profile.at ? h("div", { style: { marginTop: 6, fontSize: 10, color: T.label3 } }, "更新于 " + ago(profile.at)) : null),
        h(Card, { title: "审计 / 最近 " + audit.length + " 条" },
          audit.length > 25 ? h("button", { type: "button", style: Object.assign({}, S.btn, S.btnQuiet, { height: 22, fontSize: 10, marginBottom: 4 }), onClick: function () { setAuditAll(!auditAll); } }, auditAll ? "收起（只看最近 25）" : "展开全部 " + Math.min(audit.length, 200) + " 条") : null,
          audit.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 2 } },
                audit.slice(0, auditAll ? 200 : 25).map(function (a, i) {
                  return h("div", { key: i, style: { display: "flex", gap: 8, fontSize: 11, alignItems: "baseline" } },
                    h("span", { style: { color: T.label3, fontFamily: T.mono, fontSize: 10, flex: "0 0 62px" } }, String(a.at || "").slice(11, 19)),
                    h(Pill, { color: a.ok === false ? T.bad : null }, a.action || "?"),
                    h("span", { style: { color: T.label3, flex: "0 0 34px" } }, a.actor || "?"),
                    h("span", { style: { color: T.label2, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                      String(a.target || "") + (a.error ? " · " + a.error : "")));
                }))
            : h(Empty, { text: "还没有审计记录" }))
      );
    }
