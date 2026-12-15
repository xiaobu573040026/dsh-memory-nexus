/**
 * 探针统一入口。
 *
 * 重建前这个逻辑以闭包形式长在 index.js 的 apply() 里（429-445 行），
 * 依赖 probeState / dataDir / probeFile / REQUIRED_SERVICES / nowIso 五个外部量。
 * 抽成工厂后：业务模块只拿到一个 write(patch)，不关心落盘细节。
 *
 * 一条硬规则（来自实际事故）：**探针失败绝不影响插件**。
 * 所有写操作都在 try 里，catch 后什么都不做。
 */
import fs from "node:fs";
import path from "node:path";
import { nowIso } from "../core/text.js";

/**
 * 建一个探针写入器。
 *
 * @param {object} opts
 * @param {string} opts.dataDir        落盘目录
 * @param {string} opts.packageRoot    用来读版本号
 * @param {string[]} [opts.requiredServices]  必填服务清单（写进探针供排查）
 * @param {string} [opts.fileName]     默认 boot-probe.json
 * @param {function} [opts.readVersion] 覆盖版本读取（测试用）
 */
export function createProbe(opts) {
  const o = opts || {};
  const dataDir = String(o.dataDir || "");
  const fileName = o.fileName || "boot-probe.json";
  const file = path.join(dataDir, fileName);
  const requiredServices = Array.isArray(o.requiredServices) ? o.requiredServices : [];

  /* 活对象：吸收旧文件，之后每次写都累加 —— 字段只被「显式覆盖」清掉，不被「没提到」清掉。 */
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch { state = {}; }
  const bootCount = (Number(state.bootCount) || 0) + 1;

  const readVersion = typeof o.readVersion === "function"
    ? o.readVersion
    : function () {
        try { return JSON.parse(fs.readFileSync(path.join(String(o.packageRoot || ""), "package.json"), "utf8")).version; }
        catch { return "?"; }
      };

  /** 写一批字段。返回值仅为「是否落盘成功」，调用方一般不需要。 */
  function write(patch) {
    try {
      const p = patch || {};
      Object.assign(state, p);
      /* 强制字段最后覆盖，保证任何 patch 都改不掉它们 */
      state.at = nowIso();
      state.stage = p.stage || state.stage || "boot";
      state.version = readVersion();
      state.pid = process.pid;
      state.node = process.version;
      state.dataDir = dataDir;
      if (requiredServices.length) state.requiredServices = requiredServices;
      state.bootCount = bootCount;
      state.firstBootAt = state.firstBootAt || nowIso();
      fs.writeFileSync(file, JSON.stringify(state, null, 1), "utf8");
      return true;
    } catch {
      return false;
    }
  }

  /** 读当前内存快照（不含落盘）。 */
  function snapshot() {
    return Object.assign({}, state);
  }

  /** 从磁盘重读（另一个进程刚写过时用）。 */
  function reload() {
    try { state = JSON.parse(fs.readFileSync(file, "utf8")) || state; } catch { /* 保持内存值 */ }
    return snapshot();
  }

  /**
   * 启动时清空「本进程才知道的字段」。
   *
   * clientReport 是内存变量（重启即 null），磁盘上还留着上一进程的值；
   * toolsRegistered / injectState 同理 —— 不清就会把上一进程的结论当成本次的事实。
   * 用**显式赋值**清空（null 会被 JSON 保留），不是靠「不提到」。
   */
  function resetForBoot(extra) {
    return write(Object.assign({
      stage: "boot",
      clientReport: null,
      toolsRegistered: null,
      toolsFailed: null,
      commandRegistered: null,
      commandError: null,
      injectState: { systemPrompt: false, tools: false, webServer: false },
      /*
       * error / order 也必须清（2026-12-15 排查中文思考时踩到）：
       * 这两个字段没人重置 → 上一进程、甚至几个版本前的异常永远留在文件里。
       * 我盯着一条「Cannot access 'streak' before initialization」查了半天，
       * 用了 GitHub API 核对注释、翻了三处代码 —— 结果是 v3.69.0 前遗留的僵尸字段。
       * **探针里的旧错误比没有错误更贵**：它让人去找一个已经不存在的问题。
       */
      error: null,
      order: null,
    }, extra || {}));
  }

  return { write, snapshot, reload, resetForBoot, file, bootCount };
}
