# Memory Toolbox (DSH 插件工具箱)

> A context and memory workbench for DeepSeekRuntime. Local-first, zero-dependency, evidence-first.

[中文 README](README.md) · [About / design decisions](ABOUT.md)

---

## What it is

Two jobs, one plugin:

1. **Watch the context.** Every turn it measures how many tokens this step is about to send, how much headroom is left, and which segment is the cheapest to fold.
2. **Remember the conclusions.** It captures worth-keeping sentences from the conversation as memories with sources, recalls them next time, and tells you *why* each one came back.

Both share one local store, one console, one audit log. No cloud, no model download, no API key.

## One plugin is enough

**Install Memory Toolbox and you do not need any other context or memory plugin.** It IS the merge: context observation, layered memory, relationship graph, scoped permissions and a governance console live in one package. Zero runtime dependencies (`dependencies` is empty; the only imports in 20 source files are `node:` builtins and relative paths), no network, no model download.

| You might otherwise install | What it is inside Memory Toolbox | The boundary |
|---|---|---|
| billion-context (compression) | Waterline ring, per-segment breakdown, compression suggestions ranked by tokens | suggests, **never executes** a fold |
| dsh-context (insight) | Six-page console: overview / context / memories / graph / govern / settings | no cross-session KPI charts |
| dsh-prime-memory (distillation) | L0 verbatim events to L1 memories to L2 scenes to L3 profile, all local | rule-based, not LLM |
| dsh-mnemon (composable views) | 15 tools, per-turn injection, inbox confirmation | no third-party memory cloud |
| @restregular/dsh-memory (scopes) | global / project / session / custom plus three access modes and an audit trail | no 3D star map |
| dsh-memory-nebula (graph) | Force-directed graph, five edge kinds, one-hop spreading recall | large graphs get truncated |
| MemPalace (memory palace) | L0 verbatim conversation plus a `palace` field, turn-level recall, local-first | claims no benchmark score |

**Two things it deliberately does not do**: it does not perform compaction for you (it only advises), and it does not sync across machines (local-first is a design premise, not a gap).

## The problem it solves

| Pain | What Memory Toolbox does |
|---|---|
| The window fills up and nobody knows what ate it | Per-segment token breakdown of the *actual* outgoing messages, with a fold suggestion list |
| The model forgets a decision made last week | L1 atomic memories with scope and trust, injected every turn, with a recall reason |
| You cannot tell whether a remembered fact is true | Four trust levels; `verified` is **rejected** without an evidence string |
| Auto-capture pollutes the store | Captures land in an inbox and wait for confirmation |
| The graph is pretty but unexplainable | Graph edges are typed and the spread reason is reported per node |

## Core concepts

### Four layers

| Layer | Name | What is stored |
|---|---|---|
| L0 | events | Verbatim captured lines, up to 2000 chars each. Never summarized. |
| L1 | atomic | One idea per entry. Individually quotable, individually deletable. |
| L2 | scene | Entries sharing a tag, aggregated once the tag reaches `distill.sceneMinHits`. Linked by `part-of` edges. |
| L3 | profile | Preferences, rules and entities recomputed from the whole store. Never incremental. |

### Trust levels

| Level | Mark | Meaning | Requirement |
|---|---|---|---|
| verified | `✓` | Backed by a source you can point at | `evidence` is mandatory, otherwise the write is rejected |
| stated | `•` | You said it in plain words | none |
| inferred | `~` | Derived by the system | none |
| stale | `!` | May be out of date | set by expiry or by hand |

Sorting uses the trust boost, so a stale entry loses against a verified one at the same relevance.

### Scopes

`global` · `project:<name>` · `session:<id>` · `custom:<name>`

A scope rule decides `read` and `write` separately, with three modes: `absolute` (always allowed), `normal` (same scope or wider), `unrestricted` (explicitly allowed everywhere). Cross-scope recalls are **reported in the `outside` field instead of silently dropped**.

## Install

### Option 1: as a profile plugin

```bash
npm install dsh-toolbox
```

Then add the entry to your profile patch (`cordis.patch.yml`):

```yaml
- insert:
    - id: memory-toolbox
      name: dsh-toolbox
      config:
        enabled: true
        context:
          windowTokens: 128000
```

Restart the host. The sidebar icon appears, the settings section appears, and the console is served at `/dsh-toolbox/api/panel`.

### Option 2: from source

```bash
git clone <repo> dsh-toolbox
cd dsh-toolbox
npm test
```

Point the profile patch at the local path instead of a version.

### Option 3: CLI only, no host

```bash
node bin/toolbox.mjs status --dir ./mydata
node bin/toolbox.mjs remember "Project root is Note11Tpro" --kind fact --trust stated --dir ./mydata
node bin/toolbox.mjs recall "project root" --dir ./mydata
```

The core layer is plain ES modules with no dependencies, so you can import it into your own scripts.

## Configuration

All keys, with defaults:

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch |
| `dataDir` | `""` | Store location. Empty means `<package>/.data` |
| `inject.enabled` | `true` | Inject recalled memories every turn |
| `inject.maxItems` | `6` | Max memories per injection |
| `inject.maxChars` | `1800` | Max chars per injection pack |
| `inject.alwaysPinned` | `true` | Always include pinned entries |
| `inject.alwaysProfile` | `true` | Always include the L3 profile summary |
| `recall.halfLifeDays` | `30` | Time decay half-life used in ranking |
| `recall.trustBoost.verified` | `0.35` | Score bonus for verified |
| `recall.trustBoost.stated` | `0.15` | Score bonus for stated |
| `recall.trustBoost.inferred` | `0` | Score bonus for inferred |
| `recall.trustBoost.stale` | `-0.25` | Score penalty for stale |
| `recall.graphHops` | `1` | Relationship hops added around each hit |
| `recall.graphBoost` | `0.18` | Weight of the graph signal |
| `recall.maxCandidates` | `400` | Candidate pool cap |
| `distill.enabled` | `true` | Enable L2/L3 builds |
| `distill.autoInbox` | `true` | Capture self-describing sentences into the inbox |
| `distill.sceneMinHits` | `3` | Tag count needed to form an L2 scene |
| `distill.profileMinItems` | `3` | Items needed before the profile is considered ready |
| `context.windowTokens` | `0` | Model window. `0` means "do not show a ratio" |
| `context.warnRatio` | `0.7` | Warning threshold |
| `context.criticalRatio` | `0.88` | Critical threshold |
| `scopes.restriction` | `"normal"` | Scope permission mode |
| `audit` | `true` | Write the audit log |

Unknown keys are preserved on save, so a future version adding a key will not wipe your config.

## The console

Three ways in: the sidebar icon (full page inside the host), the settings section, and the standalone console at `/dsh-toolbox/api/panel`.

| Page | What it shows |
|---|---|
| Overview | Counts, kind distribution, layer/trust split, live injection preview, recent events |
| Context | Waterline gauge, per-segment token bars, fold suggestions by risk, per-message table |
| Memories | Search plus kind/trust/scope/pinned filters, inline edit, forget with a mandatory reason, link editor |
| Graph | Force-directed layout on canvas, relation filter, click to inspect, double-click to edit |
| Govern | Inbox accept/dismiss, distill trigger, audit table, profile view |
| Settings | Every config key, grouped, saved as a patch |

The UI only uses host design tokens (`--dsw-alias-*`) with `color-mix`, so it follows both dark and light themes. No hard-coded colors.

## Tools exposed to the model

| Tool | Purpose |
|---|---|
| `toolbox_recall` | Search memories with an explainable reason per hit |
| `toolbox_remember` | Save a memory. Rejects `verified` without evidence |
| `toolbox_update` | Patch fields, or pin / unpin / expire |
| `toolbox_forget` | Soft or hard delete. A reason of at least 4 chars is mandatory |
| `toolbox_link` | Create a typed edge between two memories |
| `toolbox_scan_memories` | Paged listing with filters |
| `toolbox_context` | Waterline, segments, and fold suggestions for this step |
| `toolbox_inbox` | List candidates, accept or dismiss one |
| `toolbox_distill` | Run L2 scenes and L3 profile |
| `toolbox_graph` | Export nodes and edges as data |
| `toolbox_profile` | Read the L3 profile |
| `toolbox_injection_preview` | Show the exact text that would be injected |
| `toolbox_scope` | Read or write scope rules |
| `toolbox_audit` | Read the audit log |
| `toolbox_export` | Export as JSON or Markdown |

## CLI

```bash
toolbox status                      # counts, disk, dangling edges
toolbox recall "query" --limit 5    # recall with reasons
toolbox remember "text" --kind rule --trust stated --tags a,b
toolbox list --kind rule --pinned
toolbox forget m-abc123 --reason "superseded by the new rule"
toolbox link m-a m-b --rel depends --weight 0.7
toolbox inbox                       # pending candidates
toolbox distill --level all         # build L2 + L3
toolbox graph --out graph.json
toolbox profile                     # L3 profile
toolbox audit --limit 20
toolbox events --limit 40
toolbox export --format markdown --out memory.md
```

Every command accepts `--dir` and `--json`. Exit codes: `0` ok, `1` refused or invalid input, `2` store not found.

## HTTP API

All routes live under `/dsh-toolbox/api`. Every route checks same-origin; a request whose `Origin` host differs from the `Host` header gets a 403. Request bodies are capped at 2 MB.

| Route | Method | Purpose |
|---|---|---|
| `/health` | GET | Liveness plus version |
| `/state` | GET | The full aggregate the UI reads |
| `/graph` | GET | Nodes and edges, `limit` 10 to 500 |
| `/memory` | POST | `save` / `update` / `forget` / `link` / `unlink` / `reload` |
| `/inbox` | GET/POST | List, `accept`, `dismiss` |
| `/audit` | GET | Audit rows, filter by action |
| `/distill` | POST | `L2`, `L3`, or `all` |
| `/config` | GET/POST | Read, or apply a patch |
| `/export` | GET | `format=json` or `format=pack` |
| `/panel` | GET | The standalone console HTML |

## Data and privacy

1. Everything is on your disk. Nothing leaves the machine. There is no network call anywhere in the plugin.
2. The store is append-only JSONL plus tombstones. A hard kill loses at most the last line, never the file.
3. Deletes are soft by default. A hard delete writes an audit row with the reason.
4. The store directory is excluded from git by the shipped `.gitignore`, because it contains your conversation text.

Store layout:

```
<dataDir>/
├── memories.jsonl     L1 entries, append-only
├── edges.jsonl        typed relations
├── events.jsonl       L0 verbatim captures
├── inbox.jsonl        unconfirmed candidates
├── audit.jsonl        every mutation, with reason
├── scopes.json        scope read/write rules
├── profile.json       L3 profile snapshot
├── scenes/            L2 scene metadata
└── config.json        effective config
```

## How it compares

| Project | Its strength | What Memory Toolbox takes from it |
|---|---|---|
| billion-context | Rock-solid compression execution | Toolbox only observes and suggests. Both can be installed together. |
| dsh-context | The deepest insights: KPI pages, token cost charts, heatmaps | Toolbox keeps its context page lighter but ties fold suggestions to recall |
| dsh-prime-memory | L0 to L3 distillation plus persona-leak auditing | Same layering, but rule-based, so every conclusion is traceable |
| dsh-mnemon | Composable views plus eight external memory backends | Toolbox stays local and refuses to become a backend router |
| @restregular/dsh-memory | Scope plus permissions plus approval cards plus a 3D star map | Toolbox adopts the scope and permission model, uses a 2D force graph |
| dsh-memory-nebula | Diffuse recall over a memory nebula | Toolbox makes the diffusion explainable: it names the edge it came through |
| MemPalace | Memory-palace hierarchy plus verbatim storage | Toolbox keeps the `palace` field and the verbatim L0 layer |

In one line: **others perfect one link; Toolbox stitches five links into a loop where every link leaves evidence.**

## Honest limitations

1. **Distillation is not semantic.** L2 groups by tag, L3 buckets by kind. It will not infer your working style from a long narrative.
2. **Recall is lexical, not semantic.** BM25 with CJK bigrams. Synonyms with different wording are missed. An embed hook is reserved for v2, not shipped.
3. **Tokens are estimates.** CJK at 0.9 tokens per char, Latin at 1.3 per word. Within roughly 10 percent of a real tokenizer: good enough for a waterline, not for billing. Every number is labelled as an estimate.
4. **It does not compress for you.** It suggests which segment to fold and what it would save. Compression stays with the tool that owns it.
5. **Single machine, single user.** No sync, no sharing, no multi-tenant.
6. **Large graphs degrade.** Above 120 nodes the layout drops to 160 iterations on purpose, to keep the canvas responsive.

## Development

```bash
npm test                          # all three suites
node --test test/smoke.mjs        # 27 server assertions against a mock host and a real http server
node --test test/client.test.mjs  # 5 render assertions in a vm sandbox, effects included
node --test test/cli.test.mjs     # 7 CLI assertions
```

Status:

| Area | State |
|---|---|
| Server (routes, injection, tools, maintenance) | Verified: 27 assertions pass |
| Client UI (six mount points) | Verified: syntax plus 5 render assertions, including a full render of all six pages from real API data. Visual check after a host restart is pending |
| Standalone console | Verified: structure check, script compilation, route returns 200 |
| CLI | Verified: 7 assertions pass, including CJK arguments |
| Packaging and profile install | Fixed, not yet verified: needs a host restart to see the sidebar |

## License

MIT.

## Credits

The L0 to L3 layering comes from dsh-prime-memory. The composable-view interface benefited from dsh-mnemon. The scope and permission model references @restregular/dsh-memory. The boundary between compression and insight references billion-context and dsh-context. The memory-palace metaphor comes from MemPalace.

<sub>Memory Toolbox · local-first · every conclusion traceable</sub>

