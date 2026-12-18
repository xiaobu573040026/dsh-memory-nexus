    // ---------- 取数层 ----------

    // 三态：loading / ready / failed。绝不用旧数据冒充当前数据 —— 这个插件存在的
    // 理由就是「上下文与记忆要可核查」，界面自己先破例就等于没有。
    function fetchJson(url, options) {
      var opts = options || {};
      var controller = typeof AbortController === "function" ? new AbortController() : null;
      var timer = 0;
      var timedOut = false;
      if (controller && typeof setTimeout === "function") {
        timer = setTimeout(function () {
          timedOut = true;
          try { controller.abort(); } catch (e) { }
        }, FETCH_TIMEOUT);
      }
      var headers = { accept: "application/json" };
      var init = { credentials: "same-origin", headers: headers };
      if (opts.method) init.method = opts.method;
      if (opts.body !== undefined) {
        headers["content-type"] = "application/json";
        init.body = JSON.stringify(opts.body);
      }
      if (controller) init.signal = controller.signal;
      return fetch(url, init)
        .then(function (res) {
          return res.text().then(function (text) {
            var data = null;
            try { data = text ? JSON.parse(text) : null; }
            catch (e) { data = { error: "返回的不是 JSON：" + String(text).slice(0, 140) }; }
            if (!res.ok) {
              /*
               * 401 = 宿主要登录（2026-12-13 加）。
               *
               * DSH 0.2.2-rc.5 起 webServer 的所有路由先过 host 鉴权层（0.3.0-rc.1 仍然如此，25 条路由全部注册成功后仍需登录）：
               * 未登录时**已注册的路由也返回 401**（不是 404）。
               * 404 才代表「路由没注册」—— 这个区分写在这里，免得下次升级时误判。
               */
              if (res.status === 401) {
                return {
                  ok: false,
                  status: 401,
                  data: data,
                  authRequired: true,
                  error: "宿主需要登录：用 dsh web 打印的带 token 的链接打开，或从「设置 → 远程连接」复制链接",
                };
              }
              var why = (data && data.error) ? String(data.error) : (res.statusText || "");
              return { ok: false, status: res.status, data: data, error: "HTTP " + res.status + (why ? " · " + why : "") };
            }
            return { ok: true, status: res.status, data: data };
          });


        })
        .catch(function (err) {
          var msg = timedOut
            ? "请求超时（" + Math.round(FETCH_TIMEOUT / 1000) + " 秒没有响应）"
            : (err && err.message ? String(err.message) : String(err));
          return { ok: false, status: 0, error: msg };
        })
        .then(function (r) { if (timer) clearTimeout(timer); return r; });
    }

    // 多个槽位（主页面 / 会话头部 / 设置页）会同时挂载，若各打各的接口，
    // 一次打开就是三份请求。共享层：一个在飞的请求 + 4 秒内的结果直接复用。
    var SHARED = { at: 0, data: null, lastSuccessAt: 0, lastError: null, inflight: null };

    function pullShared() {
      if (SHARED.inflight) return SHARED.inflight;
      SHARED.inflight = fetchJson(API + "/state").then(function (r) {
        SHARED.inflight = null;
        if (r.ok && r.data && !r.data.error) {
          SHARED.data = r.data;
          SHARED.at = Date.now();
          SHARED.lastSuccessAt = SHARED.at;
          SHARED.lastError = null;
        } else {
          SHARED.lastError = r.error || "读不到状态";
        }
        return r;
      });
      return SHARED.inflight;
    }

    /* ===== v1.92.0：共享单例轮询（性能修复） ===== 
     * 旧实现每个 useToolbox 挂载点各自 setInterval(6000)，且每次 tick 无条件 setView 新对象：
     * 两个会话 × 每会话 4 个槽位（header pill ×2 / input dock / conv tabs）≈ 8-10 个定时器，
     * 每 6 秒一起强制重渲染。现在：一个全局 interval + 订阅者列表，只在「拉到新数据」时通知；
     * 数据引用没变时 setView 返回 prev（React bail-out，不重渲染）；页面隐藏时不轮询。
     */
    var SUBS = [];
    var POLL_TIMER = null;
    var VIS_BOUND = false;

    function notifySubs() {
      for (var i = 0; i < SUBS.length; i += 1) {
        try { SUBS[i](); } catch (err) { /* 单个订阅者异常不影响其它 */ }
      }
    }

    function pollTick() {
      if (typeof document !== "undefined" && document.hidden) return;
      var before = SHARED.at;
      pullShared().then(function () {
        if (SHARED.at !== before) notifySubs();
      }, function () { /* 失败由各订阅者按 SHARED.lastError 呈现 */ });
    }

    function ensurePolling() {
      if (POLL_TIMER) return;
      POLL_TIMER = setInterval(pollTick, POLL_MS);
      if (!VIS_BOUND && typeof document !== "undefined" && document.addEventListener) {
        VIS_BOUND = true;
        document.addEventListener("visibilitychange", function () { if (!document.hidden) pollTick(); });
      }
    }

    function useToolbox() {
      var viewState = useState({ kind: "loading" });
      var view = viewState[0];
      var setView = viewState[1];
      /* 保留 tickState 槽位：测试（client.test）按 state 下标直接切页，删掉它会让后面的 useState 下标前移。 */
      var tickState = useState(0);
      var setTick = tickState[1];

      useEffect(function () {
        var alive = true;
        function apply() {
          if (!alive) return;
          var d = SHARED.data;
          if (d) {
            setView(function (prev) {
              if (prev.kind === "ready" && prev.data === d) return prev;
              return { kind: "ready", data: d, lastSuccessAt: SHARED.lastSuccessAt };
            });
            return;
          }
          if (SHARED.lastError) {
            setView(function (prev) {
              if (prev.kind === "failed" && prev.message === SHARED.lastError) return prev;
              return { kind: "failed", message: SHARED.lastError, lastSuccessAt: 0 };
            });
          }
        }
        SUBS.push(apply);
        ensurePolling();
        if (SHARED.data) apply();
        else pullShared().then(function () { apply(); }, function () { apply(); });
        return function () {
          alive = false;
          var k = SUBS.indexOf(apply);
          if (k >= 0) SUBS.splice(k, 1);
          if (!SUBS.length && POLL_TIMER) { clearInterval(POLL_TIMER); POLL_TIMER = null; }
        };
      }, []);

      var refresh = useCallback(function () {
        SHARED.at = 0;
        setTick(function (n) { return n + 1; });
        pullShared().then(function () { notifySubs(); }, function () { notifySubs(); });
      }, []);

      return { view: view, refresh: refresh };
    }
