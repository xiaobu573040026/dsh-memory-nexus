    // ---------- 输入框下方的「本回合」条（conversation.input.dock） ----------
    //
    // 契约来自真实样本：dsh-infinite-gen-5/client.js:2873-2878 用
    //   slots.inject("conversation.input.dock", () => slots.register({ name, id, order }, Comp))
    // 注册了一个徽章。之前我判断这个槽位「零样本、契约不明」而不敢用 —— 那是扫错了包。
    function TurnBar() {
      var nx = useToolbox();
      var view = nx.view;
      if (!view || view.kind !== "ready") return null;
      var d = view.data || {};
      var inj = d.injection || {};
      var b = (d.context && d.context.budget) || {};
      var items = (inj.items || []).length;
      var win = Number(b.windowTokens) || 0;
      var used = Number(b.used) || 0;
      var pct = win ? Math.min(999, Math.round((used / win) * 100)) : null;
      var level = b.level || "unknown";
      var color = level === "critical" ? T.bad : level === "warn" ? T.warn : T.label3;
      var msgS = useState(null);
      var msg = msgS[0], setMsg = msgS[1];
      function fold() {
        setMsg("登记中…");
        fetchJson(API + "/fold", { method: "POST", body: { max: 1, minTokens: 400, confirm: true } }).then(function (r) {
          var body = (r && r.data) || null;
          if (!r || !r.ok || (body && body.ok === false)) { setMsg((body && body.error) || "折叠失败"); return; }
          if (!body || !body.registered) { setMsg((body && body.note) || "没有可折叠的条目"); return; }
          setMsg("已登记 " + body.registered + " 条，下次发消息生效");
        });
      }
      return h("div", {
        style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "2px 6px", fontSize: 11, color: T.label3 },
      },
        h("span", { style: { color: T.label2, fontWeight: 600 } }, "DSH 插件工具箱"),
        h("span", null, "本回合注入 " + items + " 条"),
        pct != null
          ? h("span", { style: { color: color } }, "水位 " + pct + "%")
          : h("span", null, "未设窗口上限"),
        h("button", {
          style: {
            padding: "0 6px", fontSize: 10, lineHeight: "16px", cursor: "pointer",
            color: T.label2, background: "transparent", border: "1px solid " + T.line1, borderRadius: 4,
          },
          onClick: fold,
        }, "折叠最大的 1 条"),
        msg ? h("span", { style: { color: T.label2 } }, msg) : null);
    }
