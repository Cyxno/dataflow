# Memory & Undo Investigation (0.3 Phase F)

## Measurements that motivated this

Browser heap (Chrome, JSHeapUsedSize) on the string-row model:

| Scenario | Heap |
|---|---|
| 250k-row merge commit (10×25k files) | ~800 MB |
| 500k-row merge commit | ~1.6 GB |
| 500k-row transform apply (incl. undo snapshot) | ~1.8 GB |

Undo snapshot costs (Node, plain 4-column datasets, JSON): producing one
snapshot is cheap — 50k rows 17 ms / 4 MB, 250k rows 77 ms / 21 MB,
500k rows 159 ms / 42 MB. The hazard is **retention**: the Editor keeps
up to 30 JSON snapshots, i.e. up to ~1.26 GB of retained strings for a
500k-row dataset after 30 edits.

## What changed in Phase F (safe, shipped)

`pushHistory` now enforces a **total retained-history budget**
(64M characters ≈ 64 MB), dropping oldest snapshots first and always
keeping the most recent. Large datasets therefore keep 1–2 undo levels
instead of 30 — a deliberate trade: bounded memory over deep history.
`buildDataset` also reuses uniform row arrays instead of copying
(Phase E), removing one full copy from import/merge commits.

## Options considered

| Option | Memory | Time | Complexity / risk |
|---|---|---|---|
| **A. Snapshot budget (shipped)** | Bounded (~64 MB chars) | Unchanged | Trivial; less undo depth on huge files |
| B. Structural (op-based) undo: store inverse operations (old cell values, removed rows, prior column list) per edit | Proportional to *change size*, typically ≪ snapshot | Faster undo/redo | Medium-high: every mutation site (cleaning, transforms, merge-commit, cell edits, column ops) must emit inverses; transforms already compute affected rows, so this is feasible incrementally |
| C. Copy-on-write row sharing | Rows are already shared by transforms (`mapColumn` copies only changed rows); snapshots break the sharing by serializing | — | Medium: snapshots could store row *references* + changed-row map instead of JSON (structured clone of plain rows measured ≈ JSON cost: 500k rows 211 ms vs 159 ms stringify) |
| D. Worker-based snapshots | Moves stringify off main thread; retained memory unchanged | UI smoother | Low-medium; doesn't fix retention |
| E. Typed/columnar storage (e.g. Arrow-style typed arrays per column) | 3–10× less than string[][] for numeric/date-heavy data | Type conversion at boundaries | High: touches model, engine, writer, import — a 0.4-scale project |

## Recommendation

1. **Now (done):** history budget (A) + row-reuse (Phase E). Worst-case
   undo retention is bounded regardless of dataset size.
2. **Next (0.3.x candidate):** op-based undo for the transform/cleaning
   paths (B) — transforms already know affected rows, so inverses are
   cheap to record there; keep JSON snapshots for cell edits/column ops
   as fallback. Expected: 500k-row transform undo retention drops from
   ~42 MB to well under 1 MB.
3. **Later (0.4 consideration):** typed columnar storage (E) only if
   500k+ row datasets become a core use case; it is the only option
   that changes the ~1.6 GB-at-500k-rows retained-heap curve itself.

## Non-goals confirmed

No data-model rewrite in Phase F; no worker migration for snapshots
(measured gain is UI smoothness only, retention unchanged); no
compromises to data integrity for memory wins.
