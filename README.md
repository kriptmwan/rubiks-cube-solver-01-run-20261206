# Rubik's Cube Solver — make.fun

[![Competition](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/kriptmwan/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/kriptmwan/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

Entry for [Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) ($150, top 50 places paid).

## What it is

A from-scratch implementation of Kociemba's two-phase algorithm in a single
`main.ts` (Node 22, no dependencies, no network). It reads each instance's
`cube.txt` (54-letter Kociemba facelet string) from `/input/<id>/` and writes
the move string to `/output/<id>/solution.txt`.

## How it works

- **Cubie model** (`cp`/`co`/`ep`/`eo`) with the 18 face turns.
- **Phase 1** reaches the G1 subgroup (corners and edges oriented, E-slice
  edges in the E slice), guided by two pruning tables built at startup by BFS:
  slice x twist (495 x 2187) and slice x flip (495 x 2048).
- **Phase 2** solves inside G1 (moves `U U2 U' D D2 D' R2 L2 F2 B2`), guided by
  the corner-perm x E-edge-perm table (40320 x 24) and the UD-edge-perm table.
- **Iterative deepening on total length** (20, then 19, then 18 when the
  shorter length was reached; fallback 21, then 22) returns the shortest
  two-phase solution found. Phase 2 is launched at every G1 state hit along
  the phase-1 search, not only at maximum phase-1 depth.
- **Deterministic by construction:** the search is budgeted by a fixed node
  count per cube, never by the wall clock. No `Date`, no `Math.random`, no
  environment reads affect the output, so two runs write byte-identical files.

## Local verification (practice set, kit scorer)

| | Score | Solution lengths |
|---|---|---|
| House baseline (two-phase 1.0.0) | 585,405 | 22,22,22,22,20,22,22,22,22,21 |
| **This entry** | **658,213** | **20,20,20,21,20,20,21,18,19,20** |

- All 10 instances answered (`passed: 1`); runtime ~20 s for the whole set
  (limit 60 s); two runs byte-identical (determinism checked with `diff -r`).
- Per-cube points (x1000): 712000, 592000, 650000, 555556, 712000, 592000,
  664399, 755556, 698615, 650000.

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`practice/` is the kit's practice set; the scored set is drawn after the
deadline from drand round 34628412.

## License

MIT. See [LICENSE](LICENSE).
