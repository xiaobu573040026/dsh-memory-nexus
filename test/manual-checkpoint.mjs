
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { syncCheckpoints, omnimemRoot, readActiveGoals } from "../lib/core/checkpoint.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");

const root = omnimemRoot();
const goals = readActiveGoals(root, { limit: 5 });
console.log("omnimemRoot =", root);
console.log("active goals =", goals.length, goals.map((g) => g.id + ":" + String(g.title).slice(0, 24)));

const config = normalizeConfig({});
const dataDir = resolveDataDir(config, PKG_ROOT);
console.log("dataDir =", dataDir);

const store = new MemoryStore(dataDir);
console.log("memories before =", store.live().length);
const res = syncCheckpoints(store, { root });
console.log("sync result =", JSON.stringify(res));
const live = store.live();
console.log("memories after =", live.length);
for (const m of live.filter((x) => (x.tags ?? []).includes("checkpoint"))) {
  console.log("---", m.id, "pinned=" + m.pinned, "layer=" + m.layer, "scope=" + m.scope);
  console.log(m.text);
}
const again = syncCheckpoints(store, { root });
console.log("second sync (should be 0) =", JSON.stringify(again));
