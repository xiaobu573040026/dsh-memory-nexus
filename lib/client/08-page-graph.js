    // ---------- 页面：关系图 ----------

    // 自写力导向（Fruchterman-Reingold），不引第三方库：宿主 bundle 里没有 d3，
    // 也不能为了画一张图去加一个 100KB 依赖。节点数上限 240，单次布局是毫秒级。
    function layoutGraph(nodes, edges, w, h) {
      var pos = {};
      var n = nodes.length;
      if (!n) return pos;
      var cx = w / 2, cy = h / 2;
      var i, j;
      // 度数：孤立节点（没有任何边）不参与力导向。它们没有引力约束，只受斥力，
      // 参与迭代的结果就是被推到画布四个角落。改成沿外环排列，语义也更准：这些还没连上。
      var deg = {};
      for (i = 0; i < n; i += 1) deg[nodes[i].id] = 0;
      var E = [];
      for (j = 0; j < edges.length; j += 1) {
        var e0 = edges[j];
        if (deg[e0.from] == null || deg[e0.to] == null || e0.from === e0.to) continue;
        deg[e0.from] += 1;
        deg[e0.to] += 1;
        E.push(e0);
      }
      var linked = [], iso = [];
      for (i = 0; i < n; i += 1) {
        if (deg[nodes[i].id] > 0) linked.push(nodes[i].id); else iso.push(nodes[i].id);
      }
      var m = linked.length;
      var startR = Math.min(w, h) * 0.3;
      for (i = 0; i < n; i += 1) {
        var a0 = (i / n) * Math.PI * 2;
        pos[nodes[i].id] = { x: cx + startR * Math.cos(a0), y: cy + startR * Math.sin(a0) };
      }
      var k = Math.sqrt((w * h) / Math.max(m, 1)) * 0.7;
      var iters = m > 120 ? 200 : 420;
      var temp = k * 0.85;
      for (var it = 0; it < iters; it += 1) {
        var disp = {};
        for (i = 0; i < m; i += 1) disp[linked[i]] = { x: 0, y: 0 };
        for (var ai = 0; ai < m; ai += 1) {
          var ida = linked[ai], pa = pos[ida];
          for (var bi = ai + 1; bi < m; bi += 1) {
            var idb = linked[bi], pb = pos[idb];
            var dx = pa.x - pb.x, dy = pa.y - pb.y;
            var d = Math.sqrt(dx * dx + dy * dy) + 0.01;
            var f = (k * k) / d;
            disp[ida].x += (dx / d) * f; disp[ida].y += (dy / d) * f;
            disp[idb].x -= (dx / d) * f; disp[idb].y -= (dy / d) * f;
          }
        }
        for (var ei = 0; ei < E.length; ei += 1) {
          var ed = E[ei];
          var ea = pos[ed.from], eb = pos[ed.to];
          var ddx = eb.x - ea.x, ddy = eb.y - ea.y;
          var dd = Math.sqrt(ddx * ddx + ddy * ddy) + 0.01;
          var wgt = Number(ed.weight) || 0.6;
          var sp = ((dd * dd) / k) * 0.85 * wgt;
          disp[ed.from].x += (ddx / dd) * sp; disp[ed.from].y += (ddy / dd) * sp;
          disp[ed.to].x -= (ddx / dd) * sp; disp[ed.to].y -= (ddy / dd) * sp;
        }
        var lim = Math.max(1, temp);
        for (var qi = 0; qi < m; qi += 1) {
          var qid = linked[qi], pq = pos[qid], dv = disp[qid];
          pq.x += Math.max(-lim, Math.min(lim, dv.x));
          pq.y += Math.max(-lim, Math.min(lim, dv.y));
          pq.x += (cx - pq.x) * 0.0012;
          pq.y += (cy - pq.y) * 0.0012;
          pq.x = Math.max(16, Math.min(w - 16, pq.x));
          pq.y = Math.max(16, Math.min(h - 16, pq.y));
        }
        temp *= 0.985;
      }
      // 归一化：只对连通节点做，缩到画布中间约 66%，给外环孤岛留位置
      if (m > 0) {
        var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (i = 0; i < m; i += 1) {
          var q0 = pos[linked[i]];
          if (q0.x < minX) minX = q0.x;
          if (q0.x > maxX) maxX = q0.x;
          if (q0.y < minY) minY = q0.y;
          if (q0.y > maxY) maxY = q0.y;
        }
        var padX = w * 0.17, padY = h * 0.17;
        var spanX = Math.max(1e-6, maxX - minX), spanY = Math.max(1e-6, maxY - minY);
        var s = Math.min((w - padX * 2) / spanX, (h - padY * 2) / spanY, 1.25);
        for (i = 0; i < m; i += 1) {
          var q1 = pos[linked[i]];
          q1.x = padX + (q1.x - minX) * s + ((w - padX * 2) - spanX * s) / 2;
          q1.y = padY + (q1.y - minY) * s + ((h - padY * 2) - spanY * s) / 2;
        }
      }
      // 孤立节点：沿椭圆外环均匀排布
      if (iso.length) {
        var rx = Math.max(90, w / 2 - 96), ry = Math.max(64, h / 2 - 66);
        for (i = 0; i < iso.length; i += 1) {
          var ang = (i / iso.length) * Math.PI * 2 - Math.PI / 2;
          pos[iso[i]].x = cx + Math.cos(ang) * rx;
          pos[iso[i]].y = cy + Math.sin(ang) * ry;
        }
      }
      return pos;
    }

    // canvas 里不能用 CSS 变量（getContext 不认识 var()），所以这里用固定十六进制。
    // 取的是中等亮度：浅色主题下是灰线不是白线，深色主题下也不是黑线，两边都看得见。
    var CANVAS_EDGE = "rgba(138,148,166,0.42)";
    var CANVAS_EDGE_BAD = "rgba(196,58,44,0.62)";
    var CANVAS_EDGE_HOT = "rgba(124,135,152,0.92)";
    // 图谱画布的标签色。原来是纯灰（#6b7280 / #7c8798），在深空底上几乎糊掉；
    // 换成带色温的蓝紫，既保留「弱化」的层级关系，又不会在深色上一片灰。
    var CANVAS_LABEL = "#7b8fd4";
    var CANVAS_SEL = "#a8c6ff";
    var CANVAS_PLATE = "rgba(128,128,128,0.16)"; // 标签底衬：中性半透明，深浅主题都能垫出可读性

    // 连通分量（社区）检测：并查集。为什么不做 Louvain：DSH 插件工具箱的图稀疏（几十到几百节点），
    // 连通分量已经能把「孤岛 vs 主干」分清楚，引入复杂度换不来可读性。
    var CLUSTER_COLORS = ["#a855f7", "#00f0ff", "#ff2d95", "#00ffa3", "#ffb800", "#ff3860", "#3ea0ff", "#a3e635"];

    function communitiesOf(nodes, edges) {
      var parent = {};
      for (var i = 0; i < nodes.length; i += 1) parent[nodes[i].id] = nodes[i].id;
      function find(x) {
        var cur = x;
        while (parent[cur] !== cur) cur = parent[cur];
        var walk = x;
        while (parent[walk] !== cur) { var next = parent[walk]; parent[walk] = cur; walk = next; }
        return cur;
      }
      for (var j = 0; j < edges.length; j += 1) {
        var e = edges[j];
        if (parent[e.from] === undefined || parent[e.to] === undefined) continue;
        var ra = find(e.from), rb = find(e.to);
        if (ra !== rb) parent[ra] = rb;
      }
      var idx = {};
      var of = {};
      var count = 0;
      for (var k = 0; k < nodes.length; k += 1) {
        var root = find(nodes[k].id);
        if (idx[root] === undefined) { idx[root] = count; count += 1; }
        of[nodes[k].id] = idx[root];
      }
      return { of: of, count: count };
    }

    function drawGraph(ctx, view, selId, size, colorMode) {
      var w = size.w, hgt = size.h;
      ctx.clearRect(0, 0, w, hgt);
      var pos = view.pos, nodes = view.nodes, edges = view.edges;
      if (!nodes.length) return;
      var clusters = communitiesOf(nodes, edges);
      var maxDeg = 1;
      var degs = [];
      for (var i = 0; i < nodes.length; i += 1) {
        var dg = nodes[i].degree || 0;
        degs.push(dg);
        if (dg > maxDeg) maxDeg = dg;
      }
      // 只给「连接数前 12 名」画标签：全都画会糊成一团，而且互相压字
      degs.sort(function (x, y) { return y - x; });
      var labelCut = Math.max(3, degs[Math.min(degs.length - 1, 11)] || 0);
      for (var j = 0; j < edges.length; j += 1) {
        var e = edges[j], a = pos[e.from], b = pos[e.to];
        if (!a || !b) continue;
        var hot = selId && (e.from === selId || e.to === selId);
        ctx.strokeStyle = hot ? CANVAS_EDGE_HOT : (e.rel === "contradicts" ? CANVAS_EDGE_BAD : CANVAS_EDGE);
        ctx.lineWidth = hot ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      for (var m = 0; m < nodes.length; m += 1) {
        var nd = nodes[m], p = pos[nd.id];
        if (!p) continue;
        var r = 4.5 + Math.sqrt((nd.degree || 0) / maxDeg) * 8;
        ctx.globalAlpha = nd.trust === "stale" ? 0.5 : 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = colorMode === "cluster"
          ? CLUSTER_COLORS[(clusters.of[nd.id] || 0) % CLUSTER_COLORS.length]
          : (KIND_COLOR[nd.kind] || "#7b8fd4");
        ctx.fill();
        ctx.globalAlpha = 1;
        if (nd.pinned) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 3, 0, Math.PI * 2);
          ctx.strokeStyle = "#d9a13b";
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        if (nd.id === selId) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
          ctx.strokeStyle = CANVAS_SEL;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        if ((nd.degree || 0) >= labelCut || nd.id === selId) {
          var full = String(nd.label || nd.id);
          var text = full.length > 12 ? full.slice(0, 12) + "…" : full;
          ctx.font = "10px ui-monospace, Menlo, monospace";
          var tw = ctx.measureText(text).width;
          var tx = Math.min(Math.max(p.x, tw / 2 + 4), w - tw / 2 - 4);
          var ty = Math.max(12, p.y - r - 6);
          ctx.fillStyle = CANVAS_PLATE;
          ctx.fillRect(tx - tw / 2 - 2, ty - 9, tw + 4, 12);
          ctx.fillStyle = nd.id === selId ? CANVAS_SEL : CANVAS_LABEL;
          ctx.textAlign = "center";
          ctx.fillText(text, tx, ty);
        }
      }
      ctx.lineWidth = 1;
    }

    // 产品定位：DSH 插件工具箱是整合体，装这一个就够。这条说明在概览页与设置页各出现一次，
    // 用中性底 + 左侧强调条，不写死色值（浅色主题下也稳）。
    function SelfNote() {
      return h("div", {
        style: {
          display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap",
          padding: "8px 10px", marginBottom: 10,
          borderLeft: "3px solid " + T.label2,
          borderRadius: T.rSm,
          background: soft(T.bg1, 60),
          fontSize: 11.5, lineHeight: 1.7, color: T.label2,
        },
      },
        h("span", { style: { fontWeight: 600, color: T.label1, whiteSpace: "nowrap" } }, "一个就够了"),
        h("span", null, "DSH 插件工具箱是生态里五个方向头部实现的合并体：上下文观测 + 分层记忆 + 关系图谱 + 作用域授权 + 治理控制台。零依赖（dependencies 为空）· 不联网 · 不下载模型 · 不需要再装任何其他记忆/上下文插件。"));
    }

    function PageGraph(props) {
      var d = props.data;
      var g = d.graph || {};
      var nodes = g.nodes || [];
      var edges = g.edges || [];
      var stats = g.stats || {};
      var canvasRef = useRef(null);
      var boxRef = useRef(null);
      var relS = useState("all");
      var colorS = useState("kind");
      var colorMode = colorS[0], setColorMode = colorS[1];
      var selS = useState(null);
      var sizeS = useState({ w: 640, h: 360 });
      var rel = relS[0], setRel = relS[1];
      var sel = selS[0], setSel = selS[1];
      var size = sizeS[0], setSize = sizeS[1];

      // 轮询每 6 秒换一次 data 对象，若把 nodes 当依赖，力导向会被无谓重跑，
      // 用户看到的图每 6 秒自己抖一次。用「集合签名」当依赖：只有拓扑真变了才重算。
      var sig = useMemo(function () {
        var ids = [];
        for (var i = 0; i < nodes.length; i += 1) ids.push(nodes[i].id);
        return ids.sort().join(",") + "|" + edges.length + "|" + rel;
      }, [nodes, edges, rel]);

      var view = useMemo(function () {
        var keep = {};
        var ns = [];
        for (var i = 0; i < nodes.length; i += 1) {
          var nd = nodes[i];
          var okRel = rel === "all" || (nd.kind || "") === rel;
          if (okRel) { ns.push(nd); keep[nd.id] = 1; }
        }
        var es = [];
        for (var j = 0; j < edges.length; j += 1) {
          if (keep[edges[j].from] && keep[edges[j].to]) es.push(edges[j]);
        }
        return { nodes: ns, edges: es, pos: layoutGraph(ns, es, size.w, size.h) };
      }, [sig, size.w, size.h]);

      useEffect(function () {
        var el = boxRef.current;
        if (!el) return;
        function measure() {
          var w = el.clientWidth || 640;
          var hgt = Math.max(260, Math.min(440, Math.round(w * 0.5)));
          setSize(function (prev) { return (prev.w === w && prev.h === hgt) ? prev : { w: w, h: hgt }; });
        }
        measure();
        if (typeof window !== "undefined") window.addEventListener("resize", measure);
        return function () {
          if (typeof window !== "undefined") window.removeEventListener("resize", measure);
        };
      }, []);

      var selId = sel ? sel.id : null;

      useEffect(function () {
        var cv = canvasRef.current;
        if (!cv) return;
        var dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
        cv.width = Math.max(1, Math.round(size.w * dpr));
        cv.height = Math.max(1, Math.round(size.h * dpr));
        cv.style.width = size.w + "px";
        cv.style.height = size.h + "px";
        var ctx = cv.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawGraph(ctx, view, selId, size, colorMode);
      }, [view, selId, size.w, size.h, colorMode]);

      function pick(ev) {
        var cv = canvasRef.current;
        if (!cv) return;
        var box = cv.getBoundingClientRect();
        var x = ev.clientX - box.left;
        var y = ev.clientY - box.top;
        var best = null;
        var bestD = 24 * 24;
        for (var i = 0; i < view.nodes.length; i += 1) {
          var nd = view.nodes[i];
          var p = view.pos[nd.id];
          if (!p) continue;
          var dx = p.x - x, dy = p.y - y;
          var d2 = dx * dx + dy * dy;
          if (d2 < bestD) { bestD = d2; best = nd; }
        }
        setSel(best);
      }

      var kindsPresent = useMemo(function () {
        var seen = {};
        var list = [];
        for (var i = 0; i < nodes.length; i += 1) {
          var kd = nodes[i].kind;
          if (!seen[kd]) { seen[kd] = 1; list.push(kd); }
        }
        return list;
      }, [sig]);

      return h(React.Fragment, null,
        h(Card, {
          title: "关系图 / " + (stats.nodes || 0) + " 节点 · " + (stats.edges || 0) + " 边" + (stats.isolated ? " · " + stats.isolated + " 孤立" : ""),
          right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6, alignItems: "center" } },
            h("select", { style: S.input, value: rel, onChange: function (e) { setRel(e.target.value); setSel(null); } },
              h("option", { value: "all" }, "全部类型"),
              kindsPresent.map(function (k) { return h("option", { key: k, value: k }, KIND_ZH[k] || k); })),
            h("select", { style: S.input, value: colorMode, onChange: function (e) { setColorMode(e.target.value); } },
              h("option", { value: "kind" }, "按类型着色"),
              h("option", { value: "cluster" }, "按社区着色"))),
        },
          h("div", { ref: boxRef, style: { border: "1px solid " + T.line1, borderRadius: T.rSm, background: soft(T.bg1, 55), overflow: "hidden" } },
            view.nodes.length
              ? h("canvas", { ref: canvasRef, onClick: pick, style: { display: "block", cursor: "pointer" } })
              : h(Empty, { text: "还没有节点。建两条记忆并用 toolbox_link 或界面上的「建边」连起来，图才有意义。" })),
          h("div", { style: { marginTop: 8, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" } },
            h("span", { style: { fontSize: 10, color: T.label3 } }, "节点大小 = 度数 · 外环 = 还没连上 · 橙圈 = 钉住 · 红边 = 矛盾 · 半透明 = 可能过期"),
            stats.truncated ? h(Pill, { color: T.warn }, "已截断至 " + stats.nodes + " 节点") : null)),
        h(Card, { title: "枢纽节点 / 按连接数排序" },
          h("div", { style: { display: "flex", flexDirection: "column", gap: 5 } },
            view.nodes.slice().sort(function (a, b) { return (b.degree || 0) - (a.degree || 0); }).slice(0, 6).map(function (nd) {
              return h("div", { key: nd.id, style: { display: "flex", gap: 8, alignItems: "baseline", fontSize: 11.5 } },
                h(Pill, { color: KIND_COLOR[nd.kind] || T.label2 }, KIND_ZH[nd.kind] || nd.kind),
                h("span", { style: { color: T.label1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, String(nd.label || nd.id).slice(0, 40)),
                h("span", { style: { marginLeft: "auto", color: T.label3, fontVariantNumeric: "tabular-nums" } }, "连接 " + (nd.degree || 0)));
            }))),
        sel ? h(Card, { title: "选中节点" },
          h("div", { style: S.row },
            h(Pill, { color: KIND_COLOR[sel.kind] || T.label2 }, KIND_ZH[sel.kind] || sel.kind),
            h(Pill, null, TRUST_MARK[sel.trust] + " " + (TRUST_ZH[sel.trust] || sel.trust)),
            h(Pill, null, sel.layer || "L1"),
            h(Pill, null, sel.scope === "global" ? "全局" : sel.scope),
            h(Pill, null, "度数 " + (sel.degree || 0)),
            sel.pinned ? h(Pill, { color: T.warn }, "钉住") : null),
          h("div", { style: { marginTop: 6, fontSize: 12, color: T.label1 } }, sel.label || sel.id),
          h("div", { style: Object.assign({}, S.mono, { marginTop: 4, color: T.label3 }) }, sel.id + " · " + ago(sel.updatedAt)),
          /* v1.36.0 邻居下钻：core/graph.js 已有 neighbors/spread，但内嵌页选中卡片只显示属性。
             这里从 /state 已给的 edges 本地算一跳邻居，点 Pill 直接切换选中节点，零新路由。 */
          h("div", { style: { marginTop: 8, borderTop: "1px solid " + T.line1, paddingTop: 6 } },
            h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 4 } }, "邻居下钻（一跳）"),
            (function () {
              var nb = [];
              for (var i = 0; i < edges.length && nb.length < 12; i += 1) {
                var e = edges[i];
                var other = e.from === sel.id ? e.to : (e.to === sel.id ? e.from : null);
                if (!other) continue;
                var nd2 = nodes.filter(function (n) { return n.id === other; })[0];
                nb.push({ id: other, label: nd2 ? nd2.label : other, rel: e.rel || "related" });
              }
              return nb.length
                ? h("div", { style: { display: "flex", flexWrap: "wrap", gap: 4 } },
                    nb.map(function (x) {
                      return h("button", { key: "nb" + x.id, type: "button", title: x.rel, style: Object.assign({}, S.btn, S.btnQuiet, { height: 22, fontSize: 10 }), onClick: function () {
                        var pick = nodes.filter(function (n) { return n.id === x.id; })[0];
                        if (pick) setSel(pick);
                      } }, x.label + " (" + x.rel + ")");
                    }))
                : h("div", { style: { fontSize: 10, color: T.label3 } }, "该节点没有邻居（孤立节点）");
            })()))
          : null
      );
    }
