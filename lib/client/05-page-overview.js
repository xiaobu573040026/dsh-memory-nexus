    // ---------- 页面：概览 ----------

    // 环形水位表：用 SVG 而不是 canvas —— 它跟着 CSS 变量走，主题切换不用重绘。
    /*
     * 原生开关（2026-12-13）。
     *
     * 为什么不用 <input type=checkbox>：宿主自己的设置面板用的是 switch（36×20、
     * 圆角 999、thumb 14×14、开启时整条轨道变品牌色）。用户明确要求「原生 DSH 开关样式」，
     * 所以几何与会话都照它来，颜色优先取宿主令牌（--dsw-alias-switch-thumb / brand-primary）。
     */
    /*
     * 原生分段选项（2026-12-13）。
     *
     * 2~3 个互斥选项不该用下拉：下拉要两步（点开、选），
     * 而宿主的设置面板在选项少时用分段（点一下就到）。
     * 外形对齐原生：同高、圆角、选中项品牌色底 + 白字。
     */
    function Seg(props) {
      var opts = props.options || [];
      var disabled = !!props.disabled;
      return h("div", {
        role: "radiogroup",
        "aria-label": props.label || "",
        style: {
          display: "inline-flex", gap: 2, padding: 2, borderRadius: 8,
          border: "1px solid " + T.line1, background: T.bg1,
        },
      }, opts.map(function (o) {
        var on = o.value === props.value;
        return h("button", {
          key: o.value,
          type: "button",
          role: "radio",
          "aria-checked": on ? "true" : "false",
          disabled: disabled,
          onClick: function () { if (!disabled && o.value !== props.value && typeof props.onChange === "function") props.onChange(o.value); },
          style: {
            height: 22, padding: "0 10px", borderRadius: 6, cursor: disabled ? "not-allowed" : "pointer",
            border: "none",
            background: on ? ACCENT : "transparent",
            color: on ? "#fff" : T.label2,
            fontSize: 11, fontWeight: on ? 600 : 500, fontFamily: T.font,
            transition: "background .13s, color .13s",
          },
        }, o.label);
      }));
    }

    /*
     * 开关（2026-12-14 重做）。
     *
     * 三条要求：
     *   ① **只有开关本体响应** —— 它是独立 <button>，外面不包 <label>、不套 onClick；
     *      点卡片其它任何位置都不会切换它（按钮自己 stopPropagation 挡掉冒泡）；
     *   ② 尺寸够点：40×22，轨道与圆点都放大，不是 36×20 那种要瞄准的小目标；
     *   ③ 状态一眼可辨：关=暗底+细边，开=品牌渐变+光晕，不是只换深浅。
     */
    function Switch(props) {
      var on = !!props.checked;
      var disabled = !!props.disabled;
      return h("button", {
        type: "button",
        role: "switch",
        "aria-checked": on ? "true" : "false",
        "aria-label": props.label || "",
        title: props.title || props.label || "",
        disabled: disabled,
        onClick: function (ev) {
          /* 双保险：即使将来父容器加了 onClick，点开关也不会冒泡出去。 */
          ev.stopPropagation();
          if (!disabled && typeof props.onChange === "function") props.onChange(!on);
        },
        style: {
          position: "relative", flex: "0 0 auto", width: 40, height: 22, padding: 0, margin: 0,
          borderRadius: 999, cursor: disabled ? "not-allowed" : "pointer",
          border: "1px solid " + (on ? "transparent" : T.line2),
          background: on ? GRAD : T.bg3,
          boxShadow: on ? "0 2px 10px " + soft(ACCENT, 34) : "inset 0 1px 2px rgba(0,0,0,.16)",
          opacity: disabled ? 0.42 : 1,
          transition: "background .18s ease, border-color .18s ease, box-shadow .18s ease",
        },
      }, h("span", {
        style: {
          position: "absolute", top: 2, left: on ? 20 : 2, width: 18, height: 18,
          borderRadius: "50%",
          background: "#fff",
          boxShadow: "0 1px 3px rgba(0,0,0,.28)",
          transition: "left .18s cubic-bezier(.4,0,.2,1)",
        },
      }));
    }

    function Ring(props) {
      var ratio = Number(props.ratio);
      var R = 46;
      var C = 2 * Math.PI * R;
      var pct = isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
      var color = props.color || ACCENT;
      return h("svg", { width: 116, height: 116, viewBox: "0 0 116 116", style: { flex: "0 0 116px" } },
        h("circle", { cx: 58, cy: 58, r: R, fill: "none", stroke: soft(ACCENT, 14), strokeWidth: 9 }),
        h("circle", {
          cx: 58, cy: 58, r: R, fill: "none", stroke: color, strokeWidth: 9,
          strokeDasharray: C.toFixed(1), strokeDashoffset: (C * (1 - pct)).toFixed(1),
          strokeLinecap: "round", transform: "rotate(-90 58 58)",
        }),
        h("text", {
          x: 58, y: 57, textAnchor: "middle", dominantBaseline: "central", fill: T.label1,
          style: { fontSize: 17, fontWeight: 700, fontFamily: T.font },
        }, props.text),
        props.sub ? h("text", {
          x: 58, y: 74, textAnchor: "middle", dominantBaseline: "central", fill: T.label3,
          style: { fontSize: 9, fontFamily: T.font },
        }, props.sub) : null
      );
    }

    // 分布小条：标签 + 填充 + 计数。类型/信任/分层共用，避免三套写法各错一次。
    function MiniRow(props) {
      var max = Number(props.max) || 1;
      var pct = Math.max(0, Math.min(100, (Number(props.count) || 0) / max * 100));
      return h("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 5 } },
        h("span", { style: { width: 7, height: 7, borderRadius: 4, background: props.color || ACCENT, flex: "0 0 7px" } }),
        h("span", { style: { width: 58, flex: "0 0 58px", fontSize: 11, color: T.label2 } }, props.label),
        h("div", { style: Object.assign({}, S.bar, { flex: 1, height: 5 }) },
          h("div", { style: Object.assign({}, S.barFill, { width: pct + "%", background: props.color || FILL }) })),
        h("span", { style: { width: 30, flex: "0 0 30px", textAlign: "right", fontSize: 11, color: T.label3, fontVariantNumeric: "tabular-nums" } }, String(props.count))
      );
    }

    function PageOverview(props) {
      var d = props.data;
      var o = d.overview || {};
      var disk = o.disk || {};
      var kinds = o.kinds || [];
      var layers = o.layers || [];
      var trusts = o.trusts || [];
      var events = d.events || [];
      var inj = d.injection || {};
      var maxKind = 1;
      for (var i = 0; i < kinds.length; i += 1) maxKind = Math.max(maxKind, kinds[i].count);
      var maxTrust = 1;
      for (var j = 0; j < trusts.length; j += 1) maxTrust = Math.max(maxTrust, trusts[j].count);

      // 近 7 天趋势：空库时后端返回 7 个 0 柱（而不是空数组），所以这里不用额外兜底文案。
      var trend = Array.isArray(d.trend) ? d.trend : [];
      var maxTrend = 1;
      for (var ti = 0; ti < trend.length; ti += 1) {
        maxTrend = Math.max(maxTrend, Number(trend[ti].memories) || 0, Number(trend[ti].events) || 0);
      }

      var stats = h("div", { style: S.grid },
        h(Stat, { label: "活跃记忆", value: o.memories, hint: (o.total || 0) + " 条含软删" }),
        h(Stat, { label: "关系边", value: o.edges, hint: "图谱连边数" }),
        h(Stat, { label: "收件箱", value: o.inbox, hint: o.inbox ? "有待确认的候选" : "没有待确认", tone: o.inbox ? T.warn : null }),
        h(Stat, { label: "画像", value: o.profileReady ? 1 : 0, hint: o.profileReady ? "已就绪" : "未到阈值" }),
        h(Stat, { label: "磁盘占用", value: Math.round((disk.totalBytes || 0) / 1024), hint: "KB · 本地 JSONL" })
      );

      return h(React.Fragment, null,
        h(SelfNote, null),
        h(Card, { title: "运行 KPI / 插件替你干了多少活（估算）" },
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 } },
            h(Stat, { label: "观测 turn", value: (d.metrics && typeof d.metrics.total === "number" ? d.metrics.total : (d.metrics && d.metrics.recent ? d.metrics.recent.length : 0)), hint: "累计观测 turn（最近 40 条用于明细）" }),
            h(Stat, {
              label: "整理次数",
              value: (Number(d.metrics && d.metrics.cleanup) || 0) + (Number(d.metrics && d.metrics.archive) || 0) + (Number(d.metrics && d.metrics.folds) || 0),
              hint: "注入 " + (Number(d.metrics && d.metrics.cleanup) || 0) + " · 归档 " + (Number(d.metrics && d.metrics.archive) || 0) + " · 折叠 " + (Number(d.metrics && d.metrics.folds) || 0),
            }),
            h(Stat, {
              label: "累计节省",
              value: Math.round(((Number(d.metrics && d.metrics.saving) || 0) + (Number(d.metrics && d.metrics.cleanupSaving) || 0) + (Number(d.metrics && d.metrics.archiveSaving) || 0)) / 100) / 10,
              hint: "千 token（按每次预估节省累加）",
            }),
            h(Stat, {
              label: "工具被调用",
              value: (d.toolStats && d.toolStats.calls) || 0,
              hint: Object.keys((d.toolStats && d.toolStats.byName) || {}).length + " 种工具用过",
            }))),
        h(Card, { title: "概览 / Overview" }, stats),
        /* v1.46.0：overview.lastEventAt 在 state 已算出、UI 从未读 —— 顺带显示「最近事件」。 */
        h(Card, { title: "近 7 天活动 / " + (trend.length || 0) + " 天" + (o.lastEventAt ? " · 最近事件 " + ago(o.lastEventAt) : "") },
          trend.length
            ? h("div", { style: { display: "grid", gridTemplateColumns: "repeat(" + trend.length + ", 1fr)", gap: 8, height: 120, alignItems: "end" } },
                trend.map(function (t) {
                  var mem = Number(t.memories) || 0;
                  var ev = Number(t.events) || 0;
                  return h("div", {
                    key: t.date,
                    title: String(t.date) + "：事件 " + ev + " 条 · 新增记忆 " + mem + " 条",
                    style: { display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 4, height: "100%", minWidth: 0 },
                  },
                    h("span", { style: { fontSize: 10, color: T.label3, fontVariantNumeric: "tabular-nums" } }, (ev + mem) ? String(ev + mem) : ""),
                    h("div", {
                      style: {
                        display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 4,
                        height: "100%", width: "100%", padding: "0 2px", borderRadius: 5,
                        background: soft(ACCENT, 10),
                      },
                    },
                      h("i", { style: { display: "block", width: 20, minHeight: 3, borderRadius: "3px 3px 0 0", background: soft(ACCENT_2, 55), height: Math.round(ev / maxTrend * 100) + "%" } }),
                      h("i", { style: { display: "block", width: 20, minHeight: 3, borderRadius: "3px 3px 0 0", background: ACCENT, height: Math.round(mem / maxTrend * 100) + "%" } })),
                    h("span", { style: { fontSize: 10, color: T.label3, whiteSpace: "nowrap" } }, String(t.label || t.date)));
                }))
            : h(Empty, { text: "还没有活动数据" }),
          h("div", { style: { marginTop: 8, fontSize: 10, color: T.label3 } }, "深色柱 = 新增记忆 · 浅色柱 = 事件（L0 捕获）")),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 } },
          h(Card, { title: "记忆类型" },
            kinds.length
              ? kinds.map(function (k) {
                  return h(MiniRow, {
                    key: k.kind, label: KIND_ZH[k.kind] || k.kind, count: k.count, max: maxKind,
                    color: KIND_COLOR[k.kind] || ACCENT,
                  });
                })
              : h(Empty, { text: "还没有记忆。点右侧「记一条」，或在会话里让我 toolbox_remember。" })),
          h(Card, { title: "可信度分层" },
            h("div", { style: S.row },
              layers.map(function (l) {
                return h(Pill, { key: l.layer, title: "L1 原子 / L2 场景 / L3 画像" }, l.layer + " · " + l.count);
              })),
            h("div", { style: { height: 8 } }),
            trusts.length
              ? trusts.map(function (t) {
                  return h(MiniRow, {
                    key: t.trust, label: (TRUST_MARK[t.trust] || "?") + " " + (TRUST_ZH[t.trust] || t.trust),
                    count: t.count, max: maxTrust,
                    color: t.trust === "verified" ? T.ok : t.trust === "stale" ? T.warn : T.label2,
                  });
                })
              : h(Empty, { text: "没有可信度数据" }))
        ),
        h(Card, {
          title: "注入预览",
          right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6 } },
            h(Pill, null, "字符 " + (inj.chars || 0)),
            h(Pill, null, "token ≈ " + (inj.tokens || 0)),
            h(Pill, null, "条目 " + ((inj.items || []).length)),
            inj.dropped ? h(Pill, { color: T.warn }, "裁剪 " + inj.dropped) : null),
        },
          h("div", { style: { fontSize: 11, color: T.label3, marginBottom: 6 } },
            "下一次 pre-step 会追加进你上下文的原文（最多 maxItems 条、maxChars 字符）。这是本项目唯一能让你直接看见「插件往上下文里塞了什么」的地方。"),
          inj.text ? h("pre", { style: S.pre }, inj.text) : h(Empty, { text: "现在没有可注入的记忆（库为空或检索无命中）" })),
        h(Card, { title: "最近事件 / L0 原始流" },
          events.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 4 } },
                events.slice(0, 10).map(function (e, idx) {
                  return h("div", { key: idx, style: { display: "flex", gap: 8, fontSize: 11, alignItems: "baseline" } },
                    h("span", { style: { color: T.label3, flex: "0 0 auto", fontFamily: T.mono, fontSize: 10 } }, String(e.at || "").slice(11, 19)),
                    h(Pill, { color: e.role === "user" ? ROLE_COLOR.user : ROLE_COLOR.assistant }, ROLE_ZH[e.role] || e.role || "?"),
                    h("span", { style: { color: T.label2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } },
                      String(e.text || "").slice(0, 90)));
                }))
            : h(Empty, { text: "还没有捕获到消息流（每回合第一条非注入用户消息会被记一行）" }))
      );
    }
