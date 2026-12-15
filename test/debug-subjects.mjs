import { MemoryStore } from "../lib/core/memory.js";
import { extractEntities } from "../lib/core/entity.js";

const store = new MemoryStore("C:/Users/SGY666/.dsh/omnimem/toolbox");
store.reload();
const all = store.live();

// 取前两条，看 subjects 交集的实际内容
function subjectsOf(text) {
  const set = extractEntities(text);
  const subjects = new Set();
  for (const item of set) {
    const s = String(item ?? "");
    const cut = s.indexOf(":");
    if (cut <= 0) continue;
    const kind = s.slice(0, cut);
    const value = s.slice(cut + 1);
    if (!value) continue;
    if (kind !== "num") subjects.add(value);
  }
  return subjects;
}

for (const m of all.slice(0, 3)) {
  const s = subjectsOf(m.text);
  console.log(m.id + " subject 数=" + s.size);
  console.log("  " + JSON.stringify([...s].slice(0, 12)));
  const empty = [...s].filter((x) => !String(x).trim());
  if (empty.length) console.log("  ⚠ 含空/纯空白 subject: " + JSON.stringify(empty));
}