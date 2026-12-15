    // ---------- 设置页的一段（settings.section） ----------

    function SettingsSectionView() {
      var nx = useToolbox();
      var data = nx.view.kind === "ready" ? nx.view.data : null;
      if (!data) {
        return h("div", { style: { padding: 12, fontSize: 12, color: T.label3 } },
          nx.view.kind === "failed" ? "DSH 插件工具箱：读不到状态（" + nx.view.message + "）" : "DSH 插件工具箱：读取中…");
      }
      return h(PageSettings, { data: data, refresh: nx.refresh });
    }
