/*
 * 工具注册表：让工具随模块开关即时装卸（2026-12-18，v1.73.0）。
 *
 * 宿主签名（已核实，@deepseek-ai/dsh-tools lib/index.js:474）：
 *   tools.register(tool) 返回「the exact disposer that unregisters the tool and its guidance」。
 * 所以这里不自己维护「模型可见的工具表」，只保存每个工具的 disposer，按开关决定它在不在。
 *
 * 纯逻辑、不碰 ctx：register 由调用方注入，方便用假宿主做行为测试。
 *
 * 幂等：状态没变就不调 register / disposer。
 * 首次注册才触发 onFirstRegister —— 声明台账（claims.claim）对同一 (kind,id) 重复登记
 *   会被记成「两个子插件抢同一位置」的假冲突，所以重开模块时不能再登记一次。
 */

/**
 * @param {object} deps
 * @param {(definition: object) => (() => void)} deps.register   宿主 tools.register，返回 disposer
 * @param {(definition: object) => void} [deps.onFirstRegister]   某工具首次注册成功时触发一次
 */
export function createToolRegistry({ register, onFirstRegister } = {}) {
  if (typeof register !== "function") throw new TypeError("createToolRegistry: register 必须是函数");
  /** name -> { definition, dispose, registered } */
  const entries = new Map();
  const firstSeen = new Set();

  /**
   * 按当前开关对齐工具表。
   * @param {Array<object>} definitions  全部工具定义（每次传同一份即可）
   * @param {(owner: string) => boolean} isOn
   * @returns {{ ok: string[], failed: {name:string,error:string}[], skipped: {name:string,owner:string}[] }}
   */
  function sync(definitions, isOn) {
    const list = Array.isArray(definitions) ? definitions : [];
    const active = (d) => {
      const owner = d.owner || "core";
      return owner === "core" || isOn(owner) === true;
    };
    const result = { ok: [], failed: [], skipped: [] };

    /* 先卸：此刻不该在表里的（只动已注册的） */
    for (const [name, entry] of entries) {
      if (!entry.registered) continue;
      const d = list.find((x) => x.name === name);
      if (d && active(d)) continue;
      try { if (typeof entry.dispose === "function") entry.dispose(); } catch { /* 宿主已清理则忽略 */ }
      entry.dispose = null;
      entry.registered = false;
    }

    /* 后装：该在表里但还没注册的 */
    for (const d of list) {
      if (!d || !d.name) continue;
      if (!active(d)) { result.skipped.push({ name: d.name, owner: d.owner || "core" }); continue; }
      const entry = entries.get(d.name) || { definition: d, dispose: null, registered: false };
      entry.definition = d;
      entries.set(d.name, entry);
      if (entry.registered) { result.ok.push(d.name); continue; }
      try {
        const dispose = register(d);
        entry.dispose = typeof dispose === "function" ? dispose : null;
        entry.registered = true;
        result.ok.push(d.name);
        if (!firstSeen.has(d.name)) {
          firstSeen.add(d.name);
          try { if (typeof onFirstRegister === "function") onFirstRegister(d); } catch { /* 台账失败不影响注册 */ }
        }
      } catch (error) {
        result.failed.push({ name: d.name, error: String((error && error.message) || error) });
      }
    }
    return result;
  }

  /** 当前在表里的工具名（已核对 disposer 状态，不是宿主真值）。 */
  function registeredNames() {
    return [...entries.entries()].filter(([, e]) => e.registered).map(([n]) => n);
  }

  function snapshot() {
    return { registered: registeredNames(), total: entries.size };
  }

  return { sync, registeredNames, snapshot };
}
