// context-anatomy: build.mjs (copied into each build folder by new_build.mjs; run it there: `node build.mjs`).
// Reads story.json, facts.json and the build's own drawing module drawing.mjs (optional: without it the default
// machine below is drawn from story.json's parts, each part built from its break-down pieces), and writes ONE standalone index.html: every script, style and the
// data inlined; the only outside file is GSAP from cdnjs at one exact version. Guards stop the build (exit 1) when a
// part is not drawn, a placeholder names no fact, or a pointer names no "where" fact.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const GSAP_URL = "https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js";
const HERE = dirname(fileURLToPath(import.meta.url));
const RT = join(HERE, "runtime");
const die = (m) => { console.error("build: " + m); log("fail " + m.split("\n")[0]); process.exit(1); };
const pad = (n) => String(n).padStart(2, "0");
function localIso(d = new Date()) {
  const o = -d.getTimezoneOffset(), s = o >= 0 ? "+" : "-", a = Math.abs(o);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
function log(result) {
  let stage = "unknown";
  try { stage = JSON.parse(readFileSync(join(HERE, "build.json"), "utf8")).stage; } catch (e) { /* not a build folder */ }
  try { appendFileSync(join(HERE, "LOG.md"), `${localIso()} | ${stage} | build.mjs wrote index.html | ${result}\n`); } catch (e) { /* read-only */ }
}
if (+process.versions.node.split(".")[0] < 18) { console.error("build: Node 18 or newer is needed"); process.exit(1); }
const rd = (f) => readFileSync(join(HERE, f), "utf8");
for (const f of ["story.json", "facts.json"]) if (!existsSync(join(HERE, f))) die(`${f} is missing: write it with facts.mjs first`);
const story = JSON.parse(rd("story.json"));
const factsFile = JSON.parse(rd("facts.json"));
const k = await import(pathToFileURL(join(RT, "iso-kit.mjs")).href);

// ------------------------------------------------------------------ facts and placeholders
const F = {}, WHERE = {};
for (const f of factsFile.facts || []) { F[f.id] = f.display != null ? String(f.display) : String(f.value); if (f.kind === "where") WHERE[f.id] = F[f.id]; }
const PH = /\{\{([A-Za-z][A-Za-z0-9_-]{0,39})\}\}/g;
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const missing = new Set();
const plain = (s) => String(s == null ? "" : s).replace(PH, (m, id) => (id in F ? F[id] : (missing.add(id), m)));
const fact = (id) => (id in F ? `<tspan class="fact" data-fact="${id}">${esc(F[id])}</tspan>` : (missing.add(id), `{{${id}}}`));
const text = (s) => esc(s).replace(PH, (m, id) => fact(id));
const htmlText = (s) => esc(s).replace(PH, (m, id) => (id in F ? `<span class="fact" data-fact="${id}">${esc(F[id])}</span>` : (missing.add(id), m)));
(function walk(v) { if (typeof v === "string") plain(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") Object.values(v).forEach(walk); })(story);

// ------------------------------------------------------------------ the default machine
// Every part is drawn from its own pieces: the pieces of its break-down, in the machine's own coordinates, each in
// <g class="pc" data-piece="<break-down id>/<piece id>" data-spread="dx dy">. So the break-down view explodes exactly
// what the machine shows and Reassemble puts it back; the Story's micro-process lights the same pieces in place.
// A script is a stack of modules (one per function), an orchestrator a cabinet of drawers (one per step or function),
// an agent a desk with a tool rack (one canister per tool) and rule binders (one per section), a store drums (up to 4
// tables) or a shelf rack (one box per table, record or folder entry). layout "stations" puts one station per part on
// a base plate; "one-machine" stacks the parts as floors of towers on one chassis, chained in step order.
const BDS = story.breakdowns || [];
const bdOf = (pid) => BDS.find((b) => b.part === pid) || null;
const n1 = (v) => v.toFixed(1);
// the part bodies, drawn with projection P (the machine's own, or a local one for a pieces layer)
function bodiesFor(P) {
  const UP = k.screenRise(1, P), o0 = k.iso([0, 0, 0], P), fy = k.iso([0, 1, 0], P), FWD = [fy[0] - o0[0], fy[1] - o0[1]];
  const S = (paths, o = {}) => k.solidSvg(paths, { tone: o.tone || "mid", lit: !!o.lit, inner: o.inner || "", className: o.cls });
  const slab = (x0, y0, w, d, z, h, o = {}) => S(k.slabOf({ x: x0, y: y0, w, d, r: o.r == null ? 1 : o.r }, z, h, P, o.steps || 3, o.bevel == null ? 0.4 : o.bevel), o);
  const cyl = (cx, cy, r, z, h, o = {}) => S(k.cylinder(cx, cy, r, z, h, P, o.steps || 28, o.bevel == null ? 0.4 : o.bevel), { tone: "hi", ...o });
  const dot = (pt, size = 1, tone = "hi") => k.dotsSvg([k.iso(pt, P)], { size, tone });
  const pieces = {};
  // sp: how far the piece moves while its part is open; pop: how far it moves out while it is the one acting
  const wrap = (bd, pc, svg, sp, pop) => { (pieces[bd.id] = pieces[bd.id] || {})[pc.id] = svg; return `<g class="pc" data-piece="${esc(bd.id)}/${esc(pc.id)}" data-spread="${n1(sp[0])} ${n1(sp[1])}" data-pop="${n1(pop[0])} ${n1(pop[1])}">${svg}</g>`; };
  const lid = (svg, lift) => `<g class="lid" data-spread="0 ${n1(-lift * UP)}">${svg}</g>`;

  // one piece cell, its body chosen by the piece's source kind (deterministic): a function or class is a drawer (with a
  // handle) or a module (two lamps); a heading or numbered step a plate with a card on it; a JSON key, CSV column or
  // record a block with a label tab; a folder entry a small box; a SQL table a slab with seams; a tool a canister
  function cell(unit, x0, y0, w, d, z, h, drawers) {
    const seam = (zz) => k.lineSvg(k.sideSeam({ x: x0, y: y0, w, d, r: 1 }, zz, P, 3), { tone: "faint" });
    if (unit === "heading" || unit === "stepline") return slab(x0, y0, w, d, z, h * 0.5, { tone: "mid", bevel: 0.3, r: 1 }) + slab(x0 + 1.6, y0 + 1.6, Math.max(1, w - 3.2), Math.max(1, d - 3.2), z + h * 0.5, 1.2, { tone: "hi", r: 0.5, bevel: 0.1 }) + slab(x0 + w * 0.2, y0 + d, w * 0.6, 0.6, z + h * 0.12, h * 0.26, { tone: "lo", r: 0.2, bevel: 0 });
    if (unit === "key" || unit === "column" || unit === "record") return slab(x0, y0, w, d, z, h, { tone: "mid", bevel: 0.35, r: 1, inner: seam(z + h * 0.5) }) + slab(x0 + 1, y0 + d, Math.min(8, w * 0.35), 2.4, z + h * 0.22, h * 0.56, { tone: "hi", r: 0.4, bevel: 0.1 });
    if (unit === "entry") return slab(x0 + w * 0.14, y0 + d * 0.1, w * 0.72, d * 0.8, z, h * 0.9, { tone: "hi", bevel: 0.3, r: 0.8, inner: k.lineSvg(k.sideSeam({ x: x0 + w * 0.14, y: y0 + d * 0.1, w: w * 0.72, d: d * 0.8, r: 0.8 }, z + h * 0.7, P, 3), { tone: "faint" }) });
    if (unit === "table") return slab(x0, y0, w, d, z, h, { tone: "mid", bevel: 0.35, r: 0.6, inner: seam(z + h * 0.33) + seam(z + h * 0.66) });
    if (unit === "tool") return slab(x0, y0, w, d, z, h * 0.25, { tone: "lo", r: 1, bevel: 0.2 }) + cyl(x0 + w / 2, y0 + d / 2, Math.min(w, d) * 0.28, z + h * 0.25, h * 0.75, { tone: "hi", steps: 20 });
    let svg = slab(x0, y0, w, d, z, h, { tone: "mid", bevel: 0.35, r: 1, inner: seam(z + h * 0.5) });
    if (drawers) svg += slab(x0 + w / 2 - Math.min(5, w / 4), y0 + d, Math.min(10, w / 2), 1.4, z + h / 2 - 0.9, 1.8, { tone: "hi", r: 0.4, bevel: 0.1 });
    else svg += dot([x0 + Math.min(4, w * 0.2), y0 + d, z + h * 0.62], 0.9) + dot([x0 + Math.min(7.5, w * 0.36), y0 + d, z + h * 0.62], 0.9, "mid");
    return svg;
  }
  // ---- bodies: each returns the svg list of one part (painter's order), z0 = the floor it stands on
  function stack(x, y, z0, bd, drawers) {
    const items = bd.pieces, n = items.length, ncol = n <= 6 ? 1 : n <= 12 ? 2 : n <= 18 ? 3 : 4;
    const per = Array.from({ length: ncol }, (_, c) => Math.floor(n / ncol) + (c < n % ncol ? 1 : 0));
    const Wd = 46, D = drawers ? 32 : 28, gap = 2.6, cw = (Wd - gap * (ncol - 1)) / ncol, m = Math.max(...per);
    const h = Math.max(4.6, Math.min(9, 50 / m)), b = [];
    b.push(slab(x - Wd / 2 - 2.5, y - D / 2 - 2.5, Wd + 5, D + 5, z0, 2.6, { tone: "lo", r: 2 }));
    const base = z0 + 2.6; let idx = 0;
    for (let c = 0; c < ncol; c++) {
      const x0 = x - Wd / 2 + c * (cw + gap);
      for (let j = 0; j < per[c]; j++, idx++) {
        const pc = items[idx + per[c] - 1 - 2 * j], z = base + j * (h + 0.7); // the column reads top-down in file order
        const svg = cell(pc.unit, x0, y - D / 2, cw, D, z, h, drawers);
        b.push(wrap(bd, pc, svg, drawers ? [0, 0] : [0, -j * 2.4 * UP], [FWD[0] * (drawers ? 9 : 5), FWD[1] * (drawers ? 9 : 5)]));
      }
      const top = base + per[c] * (h + 0.7);
      b.push(lid(slab(x0 - 0.8, y - D / 2 - 0.8, cw + 1.6, D + 1.6, top, 2.6, { tone: "hi", lit: true, r: 1.2 }) + (c === ncol - 1 ? cyl(x0 + cw / 2, y, Math.min(5, cw / 3), top + 2.6, 2.4, { tone: "hi" }) : ""), (drawers ? 0 : per[c] * 2.4) + 7));
    }
    return b;
  }
  function desk(x, y, z0, bd) {
    const tools = bd ? bd.pieces.filter((p) => p.unit === "tool") : [], rules = bd ? bd.pieces.filter((p) => p.unit !== "tool") : [], b = [];
    // tool rack at the back, the desk in the middle, the person in front
    b.push(slab(x - 26, y - 22, 52, 9, z0, 22, { tone: "mid", r: 1, inner: k.lineSvg(k.sideSeam({ x: x - 26, y: y - 22, w: 52, d: 9, r: 1 }, z0 + 11, P, 3), { tone: "faint" }) }));
    const nt = Math.max(1, tools.length), tw = Math.min(12, 48 / nt), tr = Math.min(3.8, tw * 0.36);
    tools.forEach((pc, i) => { const cx = x - 24 + tw / 2 + i * tw, th = 7 + (i % 3) * 2; b.push(wrap(bd, pc, cyl(cx, y - 17.5, tr, z0 + 22, th, { tone: "hi", steps: 20, inner: k.lineSvg(k.sideArc(cx, y - 17.5, tr, z0 + 22 + th * 0.55, P, 12), { tone: "faint" }) }) + cyl(cx, y - 17.5, tr * 0.5, z0 + 22 + th, 1.8, { tone: "hi", steps: 14, lit: true }), [0, 0], [0, -7 * UP])); });
    if (!tools.length) b.push(cyl(x - 18, y - 17.5, 2.6, z0 + 22, 6, { tone: "hi", steps: 18 }));
    for (const [lx, ly] of [[x - 22, y - 9], [x + 22, y - 9], [x - 22, y + 7], [x + 22, y + 7]]) b.push(cyl(lx, ly, 1.3, z0, 14, { tone: "lo", steps: 12 }));
    b.push(slab(x - 25, y - 11, 50, 21, z0 + 14, 2.6, { tone: "mid", r: 1.2 }));
    const nr = Math.max(1, rules.length), rw = Math.min(5, 44 / nr);
    rules.forEach((pc, i) => { const bx = x - 22 + i * rw; b.push(wrap(bd, pc, slab(bx, y - 8, Math.max(1.2, rw - 1), 11, z0 + 16.6, 9 + (i % 2) * 2, { tone: i % 3 === 0 ? "hi" : "mid", r: 0.3, bevel: 0.1 }), [0, 0], [0, -6 * UP])); });
    if (!rules.length) b.push(slab(x - 10, y - 6, 20, 13, z0 + 16.6, 1.6, { tone: "hi", r: 0.6 }));
    b.push(cyl(x, y + 17, 5.2, z0, 17, { tone: "mid", steps: 26 }), cyl(x, y + 17, 3.8, z0 + 18, 6.5, { tone: "hi", lit: true, steps: 24 }));
    return b;
  }
  function stores(x, y, z0, bd) {
    const items = bd ? bd.pieces : [], n = items.length, b = [];
    b.push(slab(x - 26, y - 21, 52, 42, z0, 2.6, { tone: "lo", r: 2 }));
    if (n && n <= 4 && items.every((pc) => !pc.unit || ["key", "column", "record"].includes(pc.unit))) { // drum slices
      items.forEach((pc, j) => { const z = z0 + 2.6 + j * 11; b.push(wrap(bd, pc, cyl(x, y, 17, z, 10, { tone: "hi", steps: 44, inner: k.lineSvg(k.sideArc(x, y, 17, z + 5, P, 24), { tone: "faint" }) }) + dot([x + 12.1, y + 12.1, z + 5], 1.1, "mid"), [0, -j * 3 * UP], [FWD[0] * 4, FWD[1] * 4])); });
      const top = z0 + 2.6 + n * 11;
      b.push(lid(cyl(x, y, 18, top, 2.6, { tone: "hi", lit: true, steps: 44 }) + cyl(x, y, 5, top + 2.6, 2.2, { tone: "hi", steps: 24 }), n * 3 + 7));
      return b;
    }
    if (!n) { for (let j = 0; j < 3; j++) b.push(cyl(x, y, 16, z0 + 2.6 + j * 11, 10, { tone: "hi", lit: j === 2, steps: 40, inner: k.lineSvg(k.sideArc(x, y, 16, z0 + 7.6 + j * 11, P, 24), { tone: "faint" }) })); return b; }
    const levels = Math.min(4, Math.ceil(n / 6)), per = Math.ceil(n / levels), LH = Math.min(14, 52 / levels), bw = 44 / per;
    for (const [px, py] of [[x - 24, y - 15], [x + 22, y - 15]]) b.push(slab(px, py, 2, 2, z0 + 2.6, levels * LH + 2, { tone: "mid", r: 0.3, bevel: 0.1 }));
    let idx = 0;
    for (let l = 0; l < levels; l++) {
      const z = z0 + 2.6 + l * LH;
      b.push(slab(x - 24, y - 15, 48, 28, z, 1.6, { tone: "mid", r: 0.6 }));
      for (let i = 0; i < per && idx < n; i++, idx++) b.push(wrap(bd, items[idx], cell(items[idx].unit || "entry", x - 22 + i * bw, y - 11, Math.max(1.6, bw - 1.2), 20, z + 1.6, LH - 4.2, false) + dot([x - 22 + i * bw + Math.max(1.6, bw - 1.2) / 2, y + 9, z + 1.6 + (LH - 4.2) * 0.6], 0.8, "mid"), [0, 0], [FWD[0] * 9, FWD[1] * 9]));
    }
    for (const [px, py] of [[x - 24, y + 11], [x + 22, y + 11]]) b.push(slab(px, py, 2, 2, z0 + 2.6, levels * LH + 2, { tone: "mid", r: 0.3, bevel: 0.1 }));
    b.push(lid(slab(x - 25, y - 16, 50, 30, z0 + 2.6 + levels * LH + 2, 2.2, { tone: "hi", lit: true, r: 1 }), 6));
    return b;
  }
  function plainBody(x, y, z0, kind) {
    const b = [];
    b.push(slab(x - 26, y - 20, 52, 40, z0, 3.2, { tone: "lo", r: 3 }));
    if (kind === "person") { b.push(cyl(x, y, 7, z0 + 3.2, 20, { tone: "mid", steps: 28 }), cyl(x, y, 5, z0 + 24, 8, { tone: "hi", lit: true, steps: 26 })); return b; }
    if (kind === "input" || kind === "file" || kind === "output") {
      b.push(slab(x - 20, y - 14, 40, 28, z0 + 3.2, 6, { tone: "mid", r: 2 }));
      for (let j = 0; j < 4; j++) b.push(slab(x - 15 + j * 0.8, y - 10 + j * 0.8, 28, 18, z0 + 9.2 + j * 2.2, 1.2, { tone: "hi", lit: j === 3, r: 1, bevel: 0 }));
      b.push(dot([x + 20, y, z0 + 6.2], 1.1, "mid"));
      return b;
    }
    if (kind === "agent") return desk(x, y, z0, null);
    if (kind === "store") return stores(x, y, z0, null);
    const pl = { x: x - 21, y: y - 15, w: 42, d: 30, r: 4 };
    b.push(slab(pl.x, pl.y, pl.w, pl.d, z0 + 3.2, 24, { tone: "mid", r: 4, steps: 5, bevel: 0.8, inner: k.lineSvg(k.sideSeam(pl, z0 + 15, P, 5), { tone: "faint" }) }));
    b.push(cyl(x, y, 10, z0 + 27.2, 6, { tone: "hi", lit: kind === "script" || kind === "orchestrator", steps: 32, inner: k.lineSvg(k.knurl(x, y, 10, z0 + 27.2, z0 + 33.2, 24, P), { tone: "lo" }) }));
    b.push(k.dotsSvg(k.dotGrid(x - 12, y + 15, 4, 1, 6, z0 + 10, P), { size: 0.9, tone: "mid" }));
    return b;
  }
  function body(p, x, y, z0) {
    const bd = bdOf(p.id), kind = p.kind || "other";
    if (bd && bd.pieces && bd.pieces.length) {
      if (kind === "agent") return desk(x, y, z0, bd);
      if (kind === "store") return stores(x, y, z0, bd);
      return stack(x, y, z0, bd, kind === "orchestrator");
    }
    return plainBody(x, y, z0, kind);
  }

  return { body, pieces };
}
function machine() {
  const parts = story.parts || [], N = Math.max(1, parts.length), oneMachine = story.layout === "one-machine";
  const W = 1000, H = 640;
  // positions: stations on a grid, or towers of floors
  let at = [], plate, extent;
  const FLOOR = 74, PER_TOWER = 4;
  let order = parts.map((p, i) => i);
  if (oneMachine) {
    const seen = [];
    for (const s of story.steps || []) { const i = parts.findIndex((p) => p.id === s.part); if (i >= 0 && !seen.includes(i)) seen.push(i); }
    for (let i = 0; i < parts.length; i++) if (!seen.includes(i)) seen.push(i);
    order = seen;
    const towers = Math.ceil(N / PER_TOWER), GX = 150;
    order.forEach((i, j) => { at[i] = [Math.floor(j / PER_TOWER) * GX, 0, (j % PER_TOWER) * FLOOR]; });
    plate = { x: -GX / 2 + 20, y: -60, w: towers * GX - 40, d: 120, r: 10 };
    extent = [...k.boxCorners(plate, -16, 0), ...k.boxCorners({ x: plate.x, y: -40, w: plate.w, d: 80 }, 0, (Math.min(N, PER_TOWER) - 1) * FLOOR + 72)];
  } else {
    const cols = Math.min(N, 6), rows = Math.ceil(N / cols), GX = 112, GY = 124;
    at = parts.map((p, i) => [(i % cols) * GX, Math.floor(i / cols) * GY, 0]);
    plate = { x: -GX / 2, y: -GY / 2 + 4, w: cols * GX, d: rows * GY - 8, r: 8 };
    extent = [...k.boxCorners(plate, -16, 72)];
  }
  const P = k.fitProjection(extent, W, H, { pad: 50, headroom: 24 });
  const depth = (pt) => k.depthOf(pt, P);
  const out = [];
  const { body, pieces } = bodiesFor(P);
  const UP = k.screenRise(1, P), slab = (x0, y0, w, d, z, h, o = {}) => k.solidSvg(k.slabOf({ x: x0, y: y0, w, d, r: o.r == null ? 1 : o.r }, z, h, P, o.steps || 3, o.bevel == null ? 0.4 : o.bevel), { tone: o.tone || "mid", lit: !!o.lit, inner: o.inner || "" }), cyl = (cx, cy, r, z, h, o = {}) => k.solidSvg(k.cylinder(cx, cy, r, z, h, P, o.steps || 28, o.bevel == null ? 0.4 : o.bevel), { tone: "hi", ...o });
  // ---- the floor: base plate, feet, and the route the workpiece takes
  out.push(`<path class="iso-halo" d="${k.haloOf(plate, -16, 10, P)}"/>`);
  for (const [cx, cy] of [...k.corners(plate, 20)].sort((a, b) => depth([a[0], a[1], 0]) - depth([b[0], b[1], 0]))) out.push(k.solidSvg(k.cylinder(cx, cy, 7, -16, 3, P, 24), { tone: "lo" }));
  out.push(k.solidSvg(k.slabOf(plate, -13, 13, P, 8, 1.4), { tone: "mid", inner: k.lineSvg(k.sideSeam(plate, -6, P, 8), { tone: "faint" }) }));
  out.push(k.lineSvg(k.planOutline(k.insetPlan(plate, 6), 0, P), { tone: "faint" }));
  const idx = Object.fromEntries(parts.map((p, i) => [p.id, i]));
  const seen = new Set(); let prev = null;
  const routeAt = (i) => (oneMachine ? k.iso([at[i][0] + 40, at[i][1] + 40, 0], P) : k.iso([at[i][0], at[i][1] + 26, 0], P));
  for (const s of story.steps || []) {
    const cur = idx[s.part]; if (cur == null) continue;
    if (prev != null && prev !== cur && !seen.has(prev + ">" + cur) && !(oneMachine && at[prev][0] === at[cur][0])) { seen.add(prev + ">" + cur); out.push(k.wireSvg(routeAt(prev), routeAt(cur), { tone: "mid", flow: true, size: 1.6 })); }
    prev = cur;
  }
  let org = 0;
  const labels = []; // names go on a layer above every part, so a nearer part never hides a name
  const label = (p, x, y, z, kind) => { const [nx, ny] = oneMachine ? k.iso([x + 40, y - 4, z + 22], P) : k.iso([x, y + 26, z], P); const dx = oneMachine ? 6 : 0, anchor = oneMachine ? "start" : "middle"; return `<text class="part-name" data-for="${esc(p.id)}" x="${n1(nx + dx)}" y="${n1(ny + (oneMachine ? 2 : 22))}" text-anchor="${anchor}">${text(p.name)}</text><text class="part-kind" data-for="${esc(p.id)}" x="${n1(nx + dx)}" y="${n1(ny + (oneMachine ? 13 : 34))}" text-anchor="${anchor}">${esc(kind)}</text>`; };
  const group = (p, inner) => { const kind = p.kind || "other", cls = kind === "input" ? `origin o${(org++ % 5) + 1}` : ""; return `<g class="part ${cls}" data-part="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(plain(p.name))}">${inner}</g>`; };
  if (oneMachine) {
    // towers: floor decks round a spindle at the back; each part stands on its deck
    const towers = [...new Set(order.map((i) => at[i][0]))].sort((a, b) => a - b);
    for (const tx of towers) {
      const floors = order.filter((i) => at[i][0] === tx).sort((a, b) => at[a][2] - at[b][2]);
      out.push(cyl(tx, 0, 40, 0, 3, { tone: "lo", steps: 56 }));
      floors.forEach((i, f) => {
        const p = parts[i], z = at[i][2], next = f + 1 < floors.length ? at[floors[f + 1]][2] : null;
        const deck = cyl(tx, 0, 38, z + 3, 3, { tone: "mid", steps: 56, inner: k.lineSvg(k.sideArc(tx, 0, 38, z + 4.5, P, 30), { tone: "faint" }) });
        const sp = next != null ? cyl(tx - 27, -27, 3.4, z + 6, next - z - 3, { tone: "mid", steps: 20 }) : "";
        out.push(group(p, deck + sp + body(p, tx + 2, 4, z + 6).join(""))); labels.push(label(p, tx, 0, z + 6, p.kind || "other"));
      });
    }
  } else {
    for (const i of parts.map((p, i) => i).sort((a, b) => depth([at[a][0], at[a][1], 0]) - depth([at[b][0], at[b][1], 0]))) {
      const p = parts[i], [x, y] = at[i];
      out.push(group(p, body(p, x, y, 0).join(""))); labels.push(label(p, x, y, 0, p.kind || "other"));
    }
  }
  out.push(`<g class="part-labels">${labels.join("")}</g>`);
  return { width: W, height: H, svg: out.join(""), cams: {}, anchors: {}, pieces, css: "", script: "" };
}
let BASE = null;
const defaultDrawing = () => (BASE = BASE || machine());
// a fallback break-down piece (a drawing that gives no piece drawing for it): a small block with a lit top
function defaultPiece(i) {
  const P = { origin: [0, 0], scale: 1.2 }, c = [k.solidSvg(k.slabOf({ x: -22, y: -15, w: 44, d: 30, r: 3 }, 0, 12, P, 4, 0.6), { tone: "mid" }), k.solidSvg(k.cylinder(0, 0, 8 + (i % 3) * 2, 12, 5, P, 28, 0.5), { tone: "hi", lit: true })];
  return c.join("");
}

// ------------------------------------------------------------------ draw
const ctx = { k, story, facts: F, fact, text, esc, plain, base: defaultDrawing };
let drawing, fromFile = false;
if (existsSync(join(HERE, "drawing.mjs"))) {
  fromFile = true;
  const mod = await import(pathToFileURL(join(HERE, "drawing.mjs")).href + "?t=" + Date.now());
  if (typeof mod.default !== "function") die("drawing.mjs must export a default function draw(ctx)");
  drawing = await mod.default(ctx);
} else drawing = defaultDrawing();
const base = defaultDrawing();
const need = ["width", "height", "svg"];
for (const f of need) if (drawing[f] == null) die(`drawing returned no ${f}`);
drawing.cams = drawing.cams || {}; drawing.anchors = drawing.anchors || {}; drawing.pieces = drawing.pieces || {};

// ------------------------------------------------------------------ hybrid: the owner's drawing.mjs keeps its bodies and
// positions. For each break-down whose pieces that drawing does not draw on the machine, a generated pieces layer goes
// INSIDE the part: <g class="pclayer">, drawn with the default bodies in a local projection. It is hidden while the
// part is assembled (so the assembled view is the owner's own); story.js places it over the part and fades it in
// while the part opens for its micro-process, and the break-down view uses its pieces where the drawing has none.
const HYBRID = [];
if (fromFile && story.schema === 2) {
  const L = bodiesFor({ origin: [0, 0], scale: 1, azimuth: 45, elevation: 30 });
  for (const b of story.breakdowns || []) {
    if (b.pieces.every((pc) => drawing.svg.includes(`data-piece="${b.id}/${pc.id}"`))) continue;
    const part = (story.parts || []).find((p) => p.id === b.part); if (!part) continue;
    const re = new RegExp(`<g\\b[^>]*\\bdata-part="${b.part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`);
    if (!re.test(drawing.svg)) continue;
    const layer = `<g class="pclayer" aria-hidden="true">${L.body(part, 0, 0, 0).join("")}</g>`;
    drawing.svg = drawing.svg.replace(re, (m) => m + layer);
    drawing.pieces[b.id] = { ...(L.pieces[b.id] || {}), ...(drawing.pieces[b.id] || {}) };
    HYBRID.push(b.part);
  }
}

// ------------------------------------------------------------------ guards
const bad = [];
const ids = new Set();
for (const p of story.parts || []) { if (ids.has(p.id)) bad.push(`part id ${p.id} twice`); ids.add(p.id); if (!new RegExp(`data-part="${p.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`).test(drawing.svg)) bad.push(`part ${p.id} is not drawn (no data-part="${p.id}")`); }
for (const s of story.steps || []) {
  if (s.part && !ids.has(s.part)) bad.push(`step ${s.id}: part ${s.part} is not in parts`);
  if (s.camera && !ids.has(s.camera)) bad.push(`step ${s.id}: camera ${s.camera} is not in parts`);
  for (const w of s.where || []) if (!(w in WHERE)) bad.push(`step ${s.id}: where ${w} is not a "where" fact`);
}
for (const b of story.breakdowns || []) if (!ids.has(b.part)) bad.push(`breakdown ${b.id}: part ${b.part} is not in parts`);
// a step's micro-process lights pieces on the machine itself: every piece it names must be drawn with data-piece
for (const s of story.steps || []) for (const m of s.micro || []) {
  const b = (story.breakdowns || []).find((x) => x.part === s.part);
  if (!b) { bad.push(`step ${s.id}: micro on part ${s.part}, which has no break-down pieces`); break; }
  if (!drawing.svg.includes(`data-piece="${b.id}/${m.piece}"`)) bad.push(`step ${s.id}: micro piece ${m.piece} is not drawn on the machine (no data-piece="${b.id}/${m.piece}"); keep the default part from ctx.base() or draw it`);
}
if (missing.size) bad.push(`placeholders name no fact: ${[...missing].join(", ")}`);
if (!(story.steps || []).length) bad.push("story.json has no steps yet");
if (bad.length) die("guards failed:\n  " + bad.join("\n  "));

// ------------------------------------------------------------------ assemble the page
const pieces = {};
for (const b of story.breakdowns || []) pieces[b.id] = b.pieces.map((pc, i) => ({ id: pc.id, svg: (drawing.pieces[b.id] || {})[pc.id] || (base.pieces[b.id] || {})[pc.id] || defaultPiece(i) }));
const DATA = { story, facts: F, where: WHERE, view: [0, 0, drawing.width, drawing.height], cams: drawing.cams, anchors: drawing.anchors, pieces };
const stageSvg = k.figureSvg({ width: drawing.width, height: drawing.height, label: plain(story.title), body: drawing.svg });
const js = ["zoom.js", "sidebar.js", "breakdown.js", "story.js"].map((f) => readFileSync(join(RT, f), "utf8")).join("\n") + "\n" + (drawing.script || "") + "\nwindow.CA.boot();\n";
const css = k.ISO_CSS + readFileSync(join(RT, "shell.css"), "utf8") + (drawing.css || "");
const parts = {
  "<!--CA:TITLE_TEXT-->": esc(plain(story.title)),
  "<!--CA:GSAP_URL-->": GSAP_URL,
  "<!--CA:TITLE-->": htmlText(story.title),
  "<!--CA:CASE-->": htmlText(story.case_label || ""),
  "<!--CA:STAGE-->": stageSvg,
  "/*CA:CSS*/": css.replace(/<\/style/gi, "<\\/style"),
  "/*CA:DATA*/": JSON.stringify(DATA).replace(/</g, "\\u003c"),
  "/*CA:JS*/": js.replace(/<\/script/gi, "<\\/script"),
};
let html = readFileSync(join(RT, "shell.html"), "utf8");
for (const [m, v] of Object.entries(parts)) { if (!html.includes(m)) die("shell.html lost the marker " + m); html = html.split(m).join(v); }
writeFileSync(join(HERE, "index.html"), html);
const msg = `ok ${story.parts.length} parts, ${story.steps.length} steps, ${(story.breakdowns || []).length} break-downs${HYBRID.length ? ` (pieces layer on ${HYBRID.length} parts of drawing.mjs)` : ""}, ${Math.round(html.length / 1024)} KB`;
log(msg);
console.log("build: " + msg + " -> " + join(HERE, "index.html"));
