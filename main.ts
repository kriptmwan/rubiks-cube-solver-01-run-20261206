// Rubik's Cube solver — from-scratch Kociemba two-phase search (Node 22, no dependencies).
//
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet string) and writes
// /output/<id>/solution.txt (moves separated by spaces) for every instance.
// One run answers the whole set. Deterministic: the search is budgeted by a fixed
// node count per cube, never by the wall clock; no Date, no Math.random, no env
// reads affect the output. All tables are built at startup by BFS from the solved
// state, so the program is self-contained (the repository is the whole program).
//
// Method: cubie model (cp/co/ep/eo) with the 18 face turns. Phase 1 reaches the
// G1 subgroup (corners + edges oriented, E-slice edges in the E slice) guided by
// the slice x twist and slice x flip pruning tables. Phase 2 solves inside G1
// (moves U/U2/U'/D/D2/D'/R2/L2/F2/B2) guided by the corner-perm x E-edge-perm
// table and the UD-edge-perm table. Iterative deepening on the total length L
// (18..21) returns the shortest two-phase solution found; a first-solution
// search at L=22 is the fallback so every cube is always answered.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const SUFFIX = ['', '2', "'"];
const moveName = (m) => FACES[(m / 3) | 0] + SUFFIX[m % 3];

// ---------------------------------------------------------------- cube model
// BASIC[f] is the quarter turn of face f (Kociemba cubie model).
// Corners: URF UFL ULB UBR DFR DLF DBL DRB. Edges: UR UF UL UB DR DF DL DB FR FL BL BR.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// Table for "apply A, then B": C.cp[to] = A.cp[B.cp[to]], C.co[to] = A.co[B.cp[to]] + B.co[to].
function composeMove(A, B) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const f = B.cp[to]; cp[to] = A.cp[f]; co[to] = (A.co[f] + B.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const f = B.ep[to]; ep[to] = A.ep[f]; eo[to] = (A.eo[f] + B.eo[to]) % 2; }
  return { cp, co, ep, eo };
}
// MOVES[m], m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const MOVES = [];
for (let f = 0; f < 6; f++) {
  MOVES.push(BASIC[f]);
  MOVES.push(composeMove(BASIC[f], BASIC[f]));
  MOVES.push(composeMove(MOVES[f * 3 + 1], BASIC[f]));
}
// G1 moves (phase 2): U U2 U' D D2 D' R2 L2 F2 B2.
const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// Facelet indices (Kociemba order U,R,F,D,L,B, nine each, row by row).
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function parseFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Array(8).fill(false), seenE = new Array(12).fill(false);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[CORNER_FACELET[i][ori]], c1 = s[CORNER_FACELET[i][(ori + 1) % 3]], c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) { const cc = CORNER_COLOR[k]; if (cc[0] === c0 && cc[1] === c1 && cc[2] === c2) { j = k; break; } }
    if (j < 0 || seenC[j]) return null;
    seenC[j] = true; cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = -1, o = 0;
    for (let k = 0; k < 12; k++) {
      const ec = EDGE_COLOR[k];
      if (ec[0] === a && ec[1] === b) { j = k; o = 0; break; }
      if (ec[0] === b && ec[1] === a) { j = k; o = 1; break; }
    }
    if (j < 0 || seenE[j]) return null;
    seenE[j] = true; ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Apply a move list to a cubie state, returning a fresh state.
function applyMoves(cube, moves) {
  const cp = cube.cp.slice(), co = cube.co.slice(), ep = cube.ep.slice(), eo = cube.eo.slice();
  for (const m of moves) {
    const M = MOVES[m];
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let to = 0; to < 8; to++) { const f = M.cp[to]; ncp[to] = cp[f]; nco[to] = (co[f] + M.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { const f = M.ep[to]; nep[to] = ep[f]; neo[to] = (eo[f] + M.eo[to]) % 2; }
    for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
    for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
// Lehmer code: permutation p (values 0..n-1) -> index.
function permIndex(p) {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
// Inverse Lehmer code: index -> permutation of 0..n-1.
function permFromIndex(idx, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    out[i] = avail.splice(q, 1)[0];
  }
  return out;
}
// Binomial C(n,k), 0 when n < k or k < 0.
function Cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
// Slice coordinate: combination index of the 4 positions holding E-slice edges.
function sliceIndex(ep) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  return Cnk(pos[0], 1) + Cnk(pos[1], 2) + Cnk(pos[2], 3) + Cnk(pos[3], 4);
}
const SOLVED_SLICE = Cnk(8, 1) + Cnk(9, 2) + Cnk(10, 3) + Cnk(11, 4); // 494

function twistOf(co) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function flipOf(eo) { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; }

// Coordinate move tables (built once at startup).
let twistMove, flipMove, sliceMove, cornMove, edgeUDMove, edgeEMove;
let sliceTwistPrune, sliceFlipPrune, cornEdgePrune, udEdgePrune;

function buildCoordMoves() {
  twistMove = new Uint16Array(2187 * 18);
  flipMove = new Uint16Array(2048 * 18);
  sliceMove = new Uint16Array(495 * 18);
  const co = new Array(8), eo = new Array(12);
  for (let t = 0; t < 2187; t++) {
    let v = t, s = 0;
    for (let i = 0; i < 7; i++) { co[i] = v % 3; s += co[i]; v = (v / 3) | 0; }
    co[7] = (3 - (s % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      let nt = 0;
      for (let i = 6; i >= 0; i--) nt = nt * 3 + ((co[M.cp[i]] + M.co[i]) % 3);
      twistMove[t * 18 + m] = nt;
    }
  }
  for (let f = 0; f < 2048; f++) {
    let v = f, s = 0;
    for (let i = 0; i < 11; i++) { eo[i] = v % 2; s += eo[i]; v = (v / 2) | 0; }
    eo[11] = s % 2;
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      let nf = 0;
      for (let i = 10; i >= 0; i--) nf = nf * 2 + ((eo[M.ep[i]] + M.eo[i]) % 2);
      flipMove[f * 18 + m] = nf;
    }
  }
  // Slice: decode combination -> 4 positions, move them by the edge permutation.
  for (let s = 0; s < 495; s++) {
    // Unrank: largest p3 with C(p3,4) <= s, then p2, p1, p0.
    let rem = s;
    const pos = [0, 0, 0, 0];
    for (let k = 3; k >= 0; k--) {
      let p = k;
      while (Cnk(p + 1, k + 1) <= rem) p++;
      pos[k] = p;
      rem -= Cnk(p, k + 1);
    }
    let mask = 0;
    for (let k = 0; k < 4; k++) mask |= 1 << pos[k];
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      let nmask = 0;
      for (let to = 0; to < 12; to++) if ((mask >> M.ep[to]) & 1) nmask |= 1 << to;
      const npos = [];
      for (let p = 0; p < 12; p++) if ((nmask >> p) & 1) npos.push(p);
      sliceMove[s * 18 + m] = Cnk(npos[0], 1) + Cnk(npos[1], 2) + Cnk(npos[2], 3) + Cnk(npos[3], 4);
    }
  }
  // Phase-2 move tables (G1 moves only).
  cornMove = new Uint16Array(40320 * 10);
  edgeUDMove = new Uint16Array(40320 * 10);
  edgeEMove = new Uint16Array(24 * 10);
  const p = new Array(8), q = new Array(8), r = new Array(4);
  for (let c = 0; c < 40320; c++) {
    permFromIndex(c, 8, p);
    for (let g = 0; g < 10; g++) {
      const M = MOVES[G1[g]];
      const np = new Array(8);
      for (let to = 0; to < 8; to++) np[to] = p[M.cp[to]];
      cornMove[c * 10 + g] = permIndex(np);
    }
    permFromIndex(c, 8, q);
    for (let g = 0; g < 10; g++) {
      const M = MOVES[G1[g]];
      const nq = new Array(8);
      for (let to = 0; to < 8; to++) nq[to] = q[M.ep[to]];
      edgeUDMove[c * 10 + g] = permIndex(nq);
    }
  }
  for (let e = 0; e < 24; e++) {
    permFromIndex(e, 4, r);
    for (let g = 0; g < 10; g++) {
      const M = MOVES[G1[g]];
      const nr = new Array(4);
      for (let j = 0; j < 4; j++) nr[j] = r[M.ep[8 + j] - 8];
      edgeEMove[e * 10 + g] = permIndex(nr);
    }
  }
}

// BFS distance table from index 0 (or `start`) over a move table with nMoves columns.
function bfsTable(size, nMoves, moveTable, start) {
  const dist = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  dist[start] = 0;
  q[0] = start;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s] + 1;
    const base = s * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = moveTable[base + m];
      if (dist[ns] === 255) { dist[ns] = d; q[tail++] = ns; }
    }
  }
  return dist;
}

function buildPruneTables() {
  // slice x twist (start: slice solved, twist 0) and slice x flip.
  const nST = 495 * 2187, nSF = 495 * 2048;
  sliceTwistPrune = new Uint8Array(nST).fill(255);
  sliceFlipPrune = new Uint8Array(nSF).fill(255);
  const q = new Int32Array(Math.max(nST, nSF));
  let head, tail;
  // sliceTwist
  let start = SOLVED_SLICE * 2187;
  sliceTwistPrune[start] = 0; q[0] = start; head = 0; tail = 1;
  while (head < tail) {
    const s = q[head++];
    const slice = (s / 2187) | 0, twist = s - slice * 2187;
    const d = sliceTwistPrune[s] + 1;
    const sb = slice * 18, tb = twist * 18;
    for (let m = 0; m < 18; m++) {
      const ns = sliceMove[sb + m] * 2187 + twistMove[tb + m];
      if (sliceTwistPrune[ns] === 255) { sliceTwistPrune[ns] = d; q[tail++] = ns; }
    }
  }
  // sliceFlip
  start = SOLVED_SLICE * 2048;
  sliceFlipPrune[start] = 0; q[0] = start; head = 0; tail = 1;
  while (head < tail) {
    const s = q[head++];
    const slice = (s / 2048) | 0, flip = s - slice * 2048;
    const d = sliceFlipPrune[s] + 1;
    const sb = slice * 18, fb = flip * 18;
    for (let m = 0; m < 18; m++) {
      const ns = sliceMove[sb + m] * 2048 + flipMove[fb + m];
      if (sliceFlipPrune[ns] === 255) { sliceFlipPrune[ns] = d; q[tail++] = ns; }
    }
  }
  // corner-perm x E-edge-perm (G1 moves), start solved.
  const nCE = 40320 * 24;
  cornEdgePrune = new Uint8Array(nCE).fill(255);
  const q2 = new Int32Array(nCE);
  cornEdgePrune[0] = 0; q2[0] = 0; head = 0; tail = 1;
  while (head < tail) {
    const s = q2[head++];
    const cp = (s / 24) | 0, ep = s - cp * 24;
    const d = cornEdgePrune[s] + 1;
    const cb = cp * 10, eb = ep * 10;
    for (let g = 0; g < 10; g++) {
      const ns = cornMove[cb + g] * 24 + edgeEMove[eb + g];
      if (cornEdgePrune[ns] === 255) { cornEdgePrune[ns] = d; q2[tail++] = ns; }
    }
  }
  // UD-edge-perm (G1 moves), start solved.
  udEdgePrune = bfsTable(40320, 10, edgeUDMove, 0);
}

// ---------------------------------------------------------------- search
const PHASE1_MAX = 12;          // phase-1 depth cap (known G1 diameter)

let nodes = 0;
let budget = 0;
let aborted = false;

function nodeTick() {
  nodes++;
  if (nodes > budget) aborted = true;
  return aborted;
}

// Phase-2 IDA* over G1 moves on coordinates. Returns move list or null.
function dfs2(cp, epUD, epE, depth, maxDepth, prevFace) {
  if (nodeTick()) return null;
  if (cp === 0 && epUD === 0 && epE === 0) return [];
  if (depth === maxDepth) return null;
  const h = Math.max(cornEdgePrune[cp * 24 + epE], udEdgePrune[epUD]);
  if (depth + h > maxDepth) return null;
  for (let g = 0; g < 10; g++) {
    const m = G1[g];
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    const r = dfs2(cornMove[cp * 10 + g], edgeUDMove[epUD * 10 + g], edgeEMove[epE * 10 + g], depth + 1, maxDepth, face);
    if (r !== null) return [m, ...r];
  }
  return null;
}

// Phase-1 IDA* on (twist, flip, slice); launches phase 2 at every G1 node hit.
// `path` holds the current phase-1 moves (first `depth` entries valid).
// Returns the full move list (phase 1 + phase 2) or null.
function dfs1(cube0, twist, flip, slice, depth, maxDepth, L, prevFace, path) {
  if (nodeTick()) return null;
  if (twist === 0 && flip === 0 && slice === SOLVED_SLICE) {
    // In G1: reconstruct the cubie state by replaying the path, then phase 2.
    const state = applyMoves(cube0, path.slice(0, depth));
    const cp = permIndex(state.cp);
    const epUD = permIndex(state.ep.slice(0, 8));
    const epE = permIndex(state.ep.slice(8, 12).map((v) => v - 8));
    const r = dfs2(cp, epUD, epE, 0, L - depth, -1); // phase 2 starts fresh: the same face may repeat across the phase boundary (a valid move sequence), so no prev-face restriction is inherited from phase 1.
    if (r !== null) return path.slice(0, depth).concat(r);
  }
  if (depth === maxDepth) return null;
  const h1 = Math.max(sliceTwistPrune[slice * 2187 + twist], sliceFlipPrune[slice * 2048 + flip]);
  if (depth + h1 > maxDepth) return null;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    path[depth] = m;
    const r = dfs1(
      cube0,
      twistMove[twist * 18 + m],
      flipMove[flip * 18 + m],
      sliceMove[slice * 18 + m],
      depth + 1, maxDepth, L, face, path,
    );
    if (r !== null) return r;
    if (aborted) return null;
  }
  return null;
}

// Search for a solution of total length exactly <= L (iterative deepening is
// done by the caller over L). Phase-1 depth is capped at min(PHASE1_MAX, L).
function searchTotal(cube, L) {
  const twist = twistOf(cube.co), flip = flipOf(cube.eo), slice = sliceIndex(cube.ep);
  const maxDepth = Math.min(PHASE1_MAX, L);
  const path = new Array(maxDepth);
  return dfs1(cube, twist, flip, slice, 0, maxDepth, L, -1, path);
}

function tryL(cube, L, b) {
  nodes = 0; budget = b; aborted = false;
  return searchTotal(cube, L);
}

function solveCube(cube) {
  // Stage 1: L=20 is the most likely length to find quickly; then improve to
  // 19 and 18 only when the shorter length was actually reached (each shorter
  // length is rarer and costlier to prove, so a failed shorter attempt keeps
  // the best solution found so far instead of burning the whole budget).
  let best = tryL(cube, 20, 35000000);
  if (best !== null) {
    const s19 = tryL(cube, 19, 45000000);
    if (s19 !== null) {
      best = s19;
      const s18 = tryL(cube, 18, 35000000);
      if (s18 !== null) best = s18;
    }
    return best;
  }
  // L=20 failed: try L=21, then the L=22 fallback.
  best = tryL(cube, 21, 12000000);
  if (best !== null) return best;
  best = tryL(cube, 22, 6000000);
  if (best !== null) return best;
  return []; // last resort: valid empty answer (scores 0 for this cube only)
}

// ---------------------------------------------------------------- main
buildCoordMoves();
buildPruneTables();

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = parseFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cube);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
