/**
 * 工具面入口（2026-12-14 模块化重建）。
 *
 * 原来 21 个工具全在一个 1317 行的 buildToolDefinitions 里。现在按能力分 5 个文件：
 *   memory.js   检索 / 写入 / 修改 / 删除 / 建边 / 盘点 / 画像   7 个
 *   history.js  轮次索引 / 交接 / 组追踪                        3 个
 *   context.js  水位 / 遗忘候选 / 注入预览 / 折叠                4 个
 *   inbox.js    候选 / 蒸馏 / 图 / 反馈                          4 个
 *   meta.js     作用域 / 审计 / 导出                             3 个
 *
 * 为什么这样分：同组工具共享同一批 core 依赖与同一个心智模型；
 * 改「记忆怎么写」只看 memory.js，不会在 1300 行里翻。
 */
import { createMemoryTools } from "./memory.js";
import { createHistoryTools } from "./history.js";
import { createContextTools } from "./context.js";
import { createInboxTools } from "./inbox.js";
import { createMetaTools } from "./meta.js";
import { createTokenTools } from "./token.js";

/**
 * 装配全部工具定义。
 *
 * @param {object} deps
 * @param {import("../core/memory.js").MemoryStore} deps.store
 * @param {string} deps.dataDir
 * @param {() => object} deps.getConfig
 * @param {() => object|null} deps.getContextCache
 * @param {(opts: object) => void} [deps.requestFold]
 * @returns {Array<object>} 21 个工具定义
 */
export function buildToolDefinitions(deps) {
  /*
   * 逐组装配，逐组隔离（2026-12-15 补的真漏洞）。
   *
   * 原来是 [...createMemoryTools(deps), ...createHistoryTools(deps), ...] 一次展开：
   * 任何一组的工厂抛错（比如某个 core 依赖改了签名），**21 个工具全都不注册**，
   * 而用户看到的是「DSH 插件工具箱的工具全没了」—— 五组里坏了一组，代价却是全部。
   *
   * 现在坏一组只丢那一组，并把失败记进 toolGroupFailures（由 index.js 写进 /state 与探针）。
   */
  const groups = [
    ["memory", createMemoryTools],
    ["history", createHistoryTools],
    ["context", createContextTools],
    ["inbox", createInboxTools],
    ["meta", createMetaTools],
    ["token", createTokenTools],
  ];
  const definitions = [];
  const failures = [];
  for (const [groupName, factory] of groups) {
    try {
      const made = factory(deps);
      if (Array.isArray(made)) definitions.push(...made);
      else failures.push({ group: groupName, error: "工厂没返回数组" });
    } catch (error) {
      failures.push({ group: groupName, error: String((error && error.message) || error) });
    }
  }
  /* 失败清单挂到函数自身上：装配层的调用方不必改签名就能拿到（fail-open，不抛错）。 */
  buildToolDefinitions.lastFailures = failures;

  /*
   * 每个工具都要声明 output：schema 是值的类型，render 把值转成 content 数组。
   *
   * 缺这一栏的后果不是「功能弱一点」，而是**整个工具注册失败**
   * （本机 15/15 全挂，真机日志里只有一句 must declare output，界面上什么都看不到）。
   * 样本取自 dsh-autonomy:980-987。
   *
   * 为什么在装配层统一加而不是每个工具自己写：21 份重复的 output 声明只会制造
   * 21 个漏写的机会。这里一处保证全部都有。
   */
  const TEXT_OUTPUT = {
    schema: { type: "string" },
    render: function (_args, value) {
      return [{ type: "text", text: value === undefined || value === null ? "" : String(value) }];
    },
  };

  return definitions.map(function (definition) {
    return Object.assign({ output: TEXT_OUTPUT }, definition);
  });
}
