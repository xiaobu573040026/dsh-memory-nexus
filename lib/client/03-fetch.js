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

    function useToolbox() {
      var viewState = useState({ kind: "loading" });
      var view = viewState[0];
      var setView = viewState[1];
      var tickState = useState(0);
      var setTick = tickState[1];

      useEffect(function () {
        var alive = true;
        var lastSuccessAt = 0;
        function pull() {
          if (!alive) return;
          if (typeof document !== "undefined" && document.hidden) return;
          if (SHARED.data && Date.now() - SHARED.at < 4000) {
            setView({ kind: "ready", data: SHARED.data, lastSuccessAt: SHARED.lastSuccessAt });
            return;
          }
          pullShared().then(function (r) {
            if (!alive) return;
            if (r.ok && r.data && !r.data.error) {
              lastSuccessAt = Date.now();
              setView({ kind: "ready", data: r.data, lastSuccessAt: lastSuccessAt });
            } else {
              setView({
                kind: "failed",
                message: r.error || (r.data && r.data.error) || "读不到状态",
                lastSuccessAt: lastSuccessAt,
              });
            }
          });
        }
        pull();
        var timer = setInterval(pull, POLL_MS);
        return function () { alive = false; clearInterval(timer); };
      }, [tickState[0]]);

      var refresh = useCallback(function () {
        /* v1.34.0：显式让 4s 共享缓存失效，否则保存后立即 refresh 会读到旧 config，开关视觉回弹。 */
        SHARED.at = 0;
        setTick(function (n) { return n + 1; });
      }, []);

      return { view: view, refresh: refresh };
    }
