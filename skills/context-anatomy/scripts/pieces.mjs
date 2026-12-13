#!/usr/bin/env node
// context-anatomy: pieces.mjs. Proposes the break-down of every ELIGIBLE part and the micro-process of every step on
// such a part, from the system's own files. Story schema 2 (story.json "schema": 2) makes both required: facts.mjs
// story refuses a story that drops an eligible part's break-down or a step's micro, and check_features checks them as
// breakdown-coverage and micro-process-plays. Read only on the system; it writes facts.json (through the facts.mjs
// helpers: every piece gets a "where" fact, re-read from its source) and a draft, never story.json.
//
//   node pieces.mjs propose <build> [--from <draft.json>] [--out <draft.json>]
//        reads story.json (or --from), writes <build>/story.proposed.json (or --out): schema 2, a break-down per
//        eligible part (an existing one whose pieces all have a where is kept as it is), a micro list per step on an
//        eligible part (an existing micro is kept), layout "stations" unless set. Edit the draft (rename, describe,
//        reorder; never drop an eligible part), then save it with `facts.mjs story <build> <draft>`.
//   node pieces.mjs show <build>       list the eligible parts, their sources and pieces (no writes)
//
// Which part is eligible (deterministic, the same code runs in facts.mjs and check_features.mjs):
//   1. The part's kind is script, agent, store or orchestrator.
//   2. Its source files: the files of its own `where` facts, files named in its `real` text, and the files of the
//      `where` facts of the steps on it. A file named by the part's own where or real text is OWNED: all its
//      sub-units count. A file reached only through a step's where counts only for the sub-units holding that line.
//      When `real` names a function of an owned code file, only that function's inner functions count.
//   3. Sub-units per kind and file type:
//        script        code files: top-level functions and classes (with line ranges)
//        orchestrator  code files: functions; .md: headings (## / ###) and numbered workflow steps
//        agent         agent .md (frontmatter with name and model or tools): each tool on the tools line, each heading
//        store         .json: top-level keys; .jsonl: records; .csv/.tsv: columns; a folder: its entries (descends
//                      while a folder holds exactly one folder); code files: CREATE TABLE statements
//   4. Eligible = at least 2 sub-units. Pieces = the sub-units ranked by importance (holds a step's where line, then
//      the part's where line, then named in the part's step texts, then size; ties by file order), at most 24, shown
//      in file order.
// Exit 0 ok; 1 refused (reason printed); 2 usage.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkFact, ID_RE, loadFacts, rootOf, saveFacts, logLine, nowIso } from "./facts.mjs";

export const ELIGIBLE_KINDS = ["script", "agent", "store", "orchestrator"];
export const MAX_PIECES = 24;
const CODE = { ".py": "py", ".js": "js", ".mjs": "js", ".cjs": "js", ".ts": "js", ".sh": "sh", ".bash": "sh", ".ps1": "ps1", ".psm1": "ps1", ".go": "go", ".rb": "rb" };
const DEF = {
  py: /^(\s*)(?:async\s+)?def\s+(\w+)|^(\s*)class\s+(\w+)/,
  js: /^(\s*)(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)|^(\s*)(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)\s*=>|function\b|\w+\s*=>)|^(\s*)(?:export\s+)?class\s+(\w+)/,
  sh: /^(\s*)(?:function\s+)?([\w-]+)\s*\(\)\s*\{/, ps1: /^(\s*)function\s+([\w-]+)/i, go: /^()func\s+(?:\([^)]*\)\s*)?(\w+)/, rb: /^(\s*)def\s+([\w.?!]+)|^(\s*)class\s+(\w+)/,
};
const UNIT_OF_KIND = { script: ["def"], orchestrator: ["def", "heading", "stepline"], agent: ["tool", "heading"], store: ["key", "record", "column", "entry", "table"] };

// ------------------------------------------------------------------ reading sub-units of one file or folder
const textCache = new Map();
function linesOf(abs) {
  if (!textCache.has(abs)) { let t = null; try { const b = readFileSync(abs); t = b.subarray(0, 4096).includes(0) || b.length > 2 * 1024 * 1024 ? null : b.toString("utf8").replace(/^﻿/, "").split(/\r?\n/); } catch (e) { t = null; } textCache.set(abs, t); }
  return textCache.get(abs);
}
const indentOf = (l) => (/^\s*/.exec(l) || [""])[0].replace(/\t/g, "    ").length;
function codeUnits(L, lang) {
  const defs = [];
  L.forEach((l, i) => { const m = DEF[lang].exec(l); if (m) { const g = m.slice(1); for (let k = 0; k < g.length; k += 2) if (g[k + 1]) { defs.push({ name: g[k + 1], line: i + 1, ind: (g[k] || "").replace(/\t/g, "    ").length }); break; } } });
  // CREATE TABLE statements (stores defined in code)
  const tables = [];
  L.forEach((l, i) => { const m = /\bCREATE\s+(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([A-Za-z_][\w.]*)/i.exec(l); if (m) tables.push({ unit: "table", name: m[1], line: i + 1, end: i + 1, value: m[1] }); });
  if (!defs.length) return { defs: [], tables };
  // a def ends before the next def at the same or a smaller indent (or at the end of the file)
  defs.forEach((d, j) => { let end = L.length; for (let k = j + 1; k < defs.length; k++) if (defs[k].ind <= d.ind) { end = defs[k].line - 1; break; } while (end > d.line && !L[end - 1].trim()) end--; d.end = end; });
  const top = Math.min(...defs.map((d) => d.ind));
  return { all: defs, defs: defs.filter((d) => d.ind === top).map((d) => ({ unit: "def", name: d.name, line: d.line, end: d.end, value: d.name })), tables };
}
function frontTools(L) {
  if (!L || L[0] !== "---") return null;
  const out = []; let name = null, model = null, tools = null, end = -1;
  for (let i = 1; i < L.length; i++) { if (L[i].trim() === "---") { end = i; break; } const m = /^(name|model|tools):\s*(.*)$/.exec(L[i]); if (m) { if (m[1] === "name") name = m[2]; if (m[1] === "model") model = m[2]; if (m[1] === "tools") tools = { line: i + 1, text: m[2] }; } }
  if (end < 0 || !name || (!model && !tools)) return null;
  if (tools) for (const t of tools.text.replace(/^\[|\]$/g, "").split(/\s*,\s*/).map((x) => x.replace(/^["']|["']$/g, "").trim()).filter(Boolean)) out.push({ unit: "tool", name: t, line: tools.line, end: tools.line, value: t });
  return { tools: out, end: end + 1 };
}
function mdUnits(L, from = 0) {
  const heads = [], steps = [];
  let fence = false;
  for (let i = from; i < L.length; i++) {
    const l = L[i]; if (/^\s*```/.test(l)) { fence = !fence; continue; } if (fence) continue;
    const h = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(l);
    if (h) { heads.push({ unit: "heading", name: h[2].replace(/[*`]/g, "").trim().slice(0, 60), line: i + 1, lvl: h[1].length, value: h[2].trim().slice(0, 60) }); continue; }
    const s = /^(\d{1,2})\.\s+(.+)$/.exec(l);
    if (s) steps.push({ unit: "stepline", name: s[2].replace(/[*`]/g, "").replace(/\s+/g, " ").trim().slice(0, 48), line: i + 1, end: i + 1, value: s[2].trim().slice(0, 40) });
  }
  heads.forEach((h, j) => { let end = L.length; for (let k = j + 1; k < heads.length; k++) if (heads[k].lvl <= h.lvl) { end = heads[k].line - 1; break; } h.end = end; });
  for (const s of steps) { let k = s.line; while (k < L.length && L[k].trim() && !/^(\d{1,2})\.\s|^#/.test(L[k])) k++; s.end = k; }
  return { heads, steps };
}
function jsonKeys(L) {
  const out = []; let depth = 0, inStr = false, esc = false;
  L.forEach((l, i) => {
    for (let c = 0; c < l.length; c++) {
      const ch = l[c];
      if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') {
        if (depth === 1) { const m = /^"((?:[^"\\]|\\.)*)"\s*:/.exec(l.slice(c)); if (m) { out.push({ unit: "key", name: m[1].slice(0, 48), line: i + 1, value: `"${m[1]}"` }); c += m[1].length + 1; continue; } }
        inStr = true; continue;
      }
      if (ch === "{" || ch === "[") depth++; else if (ch === "}" || ch === "]") depth--;
    }
  });
  out.forEach((k, j) => (k.end = j + 1 < out.length ? out[j + 1].line - 1 : L.length));
  return out;
}
function recordUnits(L) {
  const out = [];
  L.forEach((l, i) => {
    if (!l.trim() || out.length >= 200) return;
    const m = /"(run_id|id|name|key|case|trace|item)"\s*:\s*("(?:[^"\\]|\\.)*"|-?\d+)/.exec(l) || /"(\w+)"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(l);
    const v = m ? m[2].replace(/^"|"$/g, "") : l.trim().slice(0, 24);
    out.push({ unit: "record", name: v.slice(0, 48), line: i + 1, end: i + 1, value: m ? m[0] : l.trim().slice(0, 24) });
  });
  return out;
}
function csvColumns(L, sepc) {
  const head = (L[0] || "").split(sepc).map((x) => x.replace(/^"|"$/g, "").trim()).filter(Boolean);
  return head.slice(0, 60).map((c) => ({ unit: "column", name: c.slice(0, 48), line: 1, end: 1, value: c }));
}
// a folder's entries: one piece per file or folder (its first text line is the where); descends single-folder chains
function folderUnits(root, rel) {
  let abs = resolve(root, rel), relp = rel.replace(/\/+$/, "");
  for (let d = 0; d < 6; d++) { let es; try { es = readdirSync(abs, { withFileTypes: true }).filter((e) => !e.name.startsWith(".")); } catch (e) { return []; } if (es.length === 1 && es[0].isDirectory()) { abs = join(abs, es[0].name); relp += "/" + es[0].name; } else break; }
  let es; try { es = readdirSync(abs, { withFileTypes: true }).filter((e) => !e.name.startsWith(".")).sort((a, b) => (a.name < b.name ? -1 : 1)); } catch (e) { return []; }
  const out = [];
  for (const e of es.slice(0, 80)) {
    let file = e.name, sub = join(abs, e.name);
    if (e.isDirectory()) { let inner; try { inner = readdirSync(sub, { withFileTypes: true }).filter((x) => x.isFile() && !x.name.startsWith(".")).map((x) => x.name).sort(); } catch (er) { continue; } if (!inner.length) continue; file = e.name + "/" + inner[0]; sub = join(sub, inner[0]); }
    const L = linesOf(sub); if (!L) continue;
    const k = L.findIndex((l) => l.trim()); if (k < 0) continue;
    out.push({ unit: "entry", name: e.name.slice(0, 48), source: relp + "/" + file, line: k + 1, end: k + 1, value: L[k].trim().slice(0, 30) });
  }
  return out;
}
// every sub-unit of one source for one part kind: [{unit, name, source, line, end, value}]
export function unitsOf(root, rel, kind, scopeDef = null) {
  const abs = resolve(root, rel); let st; try { st = statSync(abs); } catch (e) { return []; }
  const want = new Set(UNIT_OF_KIND[kind] || []), out = [];
  const add = (list) => { for (const u of list) if (want.has(u.unit)) out.push({ source: rel, ...u }); };
  if (st.isDirectory()) { if (want.has("entry")) add(folderUnits(root, rel)); return out; }
  const L = linesOf(abs); if (!L) return [];
  const ext = extname(abs).toLowerCase(), lang = CODE[ext];
  if (lang) {
    const c = codeUnits(L, lang);
    if (scopeDef && c.all) { const d = c.all.find((x) => x.name === scopeDef); if (d) { const inner = c.all.filter((x) => x.line > d.line && x.line <= d.end); const ind = inner.length ? Math.min(...inner.map((x) => x.ind)) : 0; add(inner.filter((x) => x.ind === ind).map((x) => ({ unit: "def", name: x.name, line: x.line, end: x.end, value: x.name }))); return out; } }
    add(c.defs); add(c.tables); return out;
  }
  if (ext === ".md" || ext === ".markdown") {
    const fm = frontTools(L);
    if (kind === "agent" && !fm) return [];
    if (fm) add(fm.tools);
    const m = mdUnits(L, fm ? fm.end : 0);
    add(m.heads); if (kind === "orchestrator" && m.heads.filter((h) => h.lvl === 2).length < 3) add(m.steps);
    return out;
  }
  if (ext === ".json") { add(jsonKeys(L)); return out; }
  if (ext === ".jsonl" || ext === ".ndjson") { add(recordUnits(L)); return out; }
  if (ext === ".csv" || ext === ".tsv") { add(csvColumns(L, ext === ".tsv" ? "\t" : ",")); return out; }
  return out;
}

// ------------------------------------------------------------------ eligibility and ranking
const pathTokens = (s) => String(s || "").match(/[A-Za-z0-9_.\-/\\]+/g) || [];
function namedFiles(root, real) {
  const out = [];
  for (const t of pathTokens(real)) {
    const p = t.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!/[./]/.test(p) || p.length < 3) continue;
    try { if (existsSync(resolve(root, p))) out.push(p.replace(/\/+$/, "")); } catch (e) { /* not a path */ }
  }
  return out;
}
const whereLoc = (F, id) => { const f = F[id]; if (!f || f.kind !== "where") return null; const m = /^line:(\d+)$/.exec(f.locator); return m ? { source: f.source, line: +m[1] } : null; };
const inUnit = (u, loc) => loc && loc.source === u.source && loc.line >= u.line && loc.line <= (u.end || u.line);
// { partId: { part, sources: [{source, owned}], units: [...ranked, capped, file order] , all: n} } for eligible parts
export function eligibleParts(story, facts, root) {
  const F = Object.fromEntries(facts.map((f) => [f.id, f])), out = {};
  for (const p of story.parts || []) {
    if (!ELIGIBLE_KINDS.includes(p.kind)) continue;
    const steps = (story.steps || []).filter((s) => s.part === p.id);
    const own = new Set(), reached = new Set();
    for (const id of p.where || []) { const l = whereLoc(F, id); if (l) own.add(l.source); }
    const named = namedFiles(root, p.real);
    for (const f of named) own.add(f);
    // a file named in `real` that is a code file: does `real` name one of its functions?
    const stepLocs = [], partLocs = (p.where || []).map((id) => whereLoc(F, id)).filter(Boolean);
    for (const s of steps) for (const id of s.where || []) { const l = whereLoc(F, id); if (l) { stepLocs.push(l); if (!own.has(l.source)) reached.add(l.source); } }
    const ids = pathTokens(p.real).filter((t) => /^[A-Za-z_]\w+$/.test(t));
    let units = [];
    for (const src of own) {
      let scope = null;
      if (CODE[extname(src).toLowerCase()]) { const all = codeUnits(linesOf(resolve(root, src)) || [], CODE[extname(src).toLowerCase()]).all || []; scope = ids.find((t) => all.some((d) => d.name === t)) || null; }
      units.push(...unitsOf(root, src, p.kind, scope));
    }
    for (const src of reached) units.push(...unitsOf(root, src, p.kind).filter((u) => stepLocs.some((l) => inUnit(u, l))));
    // unique by source + line + name
    const seen = new Set(); units = units.filter((u) => { const k = u.source + ":" + u.line + ":" + u.name; if (seen.has(k)) return false; seen.add(k); return true; });
    if (units.length < 2) continue;
    const words = steps.map((s) => [s.title, s.sidebar && s.sidebar.technical].join(" ")).join(" ").toLowerCase();
    const srcOrder = [...own, ...reached];
    units.forEach((u, i) => {
      u.score = 100 * stepLocs.filter((l) => inUnit(u, l)).length + 40 * partLocs.filter((l) => inUnit(u, l)).length + (u.name.length > 2 && words.includes(u.name.toLowerCase()) ? 5 : 0) + Math.min(10, ((u.end || u.line) - u.line) / 20);
      u.order = srcOrder.indexOf(u.source) * 1e6 + u.line + i / 1000;
    });
    const top = [...units].sort((a, b) => b.score - a.score || a.order - b.order).slice(0, MAX_PIECES).sort((a, b) => a.order - b.order);
    out[p.id] = { part: p, sources: srcOrder.map((s) => ({ source: s, owned: own.has(s) })), units: top, all: units.length };
  }
  return out;
}
// the line range a piece covers: the unit holding its first where line (for micro proposals and checks)
export function pieceRanges(bd, facts, root, story) {
  const F = Object.fromEntries(facts.map((f) => [f.id, f])), part = (story.parts || []).find((p) => p.id === bd.part), kind = part ? part.kind : "script";
  return (bd.pieces || []).map((pc) => {
    const locs = (pc.where || []).map((id) => whereLoc(F, id)).filter(Boolean);
    if (!locs.length) return { id: pc.id, ranges: [] };
    const ranges = locs.map((l) => { let u = null; for (const k of [kind, ...ELIGIBLE_KINDS]) { u = unitsOf(root, l.source, k).find((x) => inUnit(x, l)); if (u) break; } return u ? { source: l.source, line: u.line, end: u.end || u.line } : { source: l.source, line: l.line, end: l.line }; });
    return { id: pc.id, ranges };
  });
}
// coverage problems for a schema 2 story (empty = ok); used by facts.mjs story and check_features breakdown-coverage
export function coverageProblems(story, facts, root) {
  const E = [];
  if (story.schema !== 2) return E;
  const el = eligibleParts(story, facts, root);
  for (const pid of Object.keys(el)) {
    const b = (story.breakdowns || []).find((x) => x.part === pid);
    if (!b) { E.push(`part ${pid} is eligible (${el[pid].all} sub-units in ${el[pid].sources.map((s) => s.source).join(", ")}) but has no break-down: run pieces.mjs propose`); continue; }
    if ((b.pieces || []).length < 2) E.push(`break-down ${b.id}: fewer than 2 pieces`);
    for (const pc of b.pieces || []) if (!Array.isArray(pc.where) || !pc.where.length) E.push(`break-down ${b.id} piece ${pc.id}: no where (file:line) pointer`);
    for (const s of (story.steps || []).filter((x) => x.part === pid)) if (!Array.isArray(s.micro) || s.micro.length < 2) E.push(`step ${s.id}: its part ${pid} has a break-down, so the step needs a micro list of at least 2 pieces`);
  }
  return E;
}

// ------------------------------------------------------------------ the proposal
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const fid = (pre, part, piece, used) => { let base = `${pre}_${part}_${piece}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 38), id = base, n = 2; while (used.has(id)) id = base.slice(0, 36) + "_" + n++; used.add(id); return id; };
// the owner's own one-line description of a unit: a docstring or the comment block right above a function, the first
// prose line under a heading. Used only when it is plain words: no digit (numbers must come from facts), no path,
// no "@", 12 to 160 characters (cut at a word). Otherwise null and the generic "The function x." stays.
const DOC_CACHE = new Map();
export function docOf(root, u) {
  if (!["def", "heading"].includes(u.unit) || !u.source) return null;
  let L = DOC_CACHE.get(u.source);
  if (!L) { try { L = readFileSync(join(root, u.source), "utf8").split(/\r?\n/); } catch (e) { L = []; } DOC_CACHE.set(u.source, L); }
  let t = null;
  if (u.unit === "def") {
    for (let k = u.line; k < Math.min(L.length, u.line + 3) && t == null; k++) { const m = /^\s*[rubfRUBF]?("""|\'\'\')\s*(.*?)\s*(?:"""|\'\'\')?\s*$/.exec(L[k] || ""); if (m) t = m[2] || (L[k + 1] || "").trim(); }
    if (t == null) { let k = u.line - 2; const block = []; while (k >= 0 && /^\s*(\/\/|#(?!!))/.test(L[k])) block.unshift(L[k--].replace(/^\s*(\/\/+|#+)\s?/, "")); if (block.length) t = block.find((x) => x.trim()) || null; }
  } else for (let k = u.line; k < Math.min(L.length, u.line + 6); k++) { const l = (L[k] || "").trim(); if (!l) continue; if (/^(#|```|\||<|>|[-*+] |\d+[.)] )/.test(l)) break; t = l; break; }
  if (!t) return null;
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`_]{1,2}(?=\S)|(?<=\S)[*`_]{1,2}/g, "").replace(/\s+/g, " ").trim();
  const first = (/^(.+?[.!?])(\s|$)/.exec(t) || [null, t])[1];
  if (/\d|[\\/]|@|\{\{|\}\}|https?:/.test(first) || first.length < 12) return null;
  const c = first.length > 160 ? first.slice(0, 160).replace(/\s+\S*$/, "") + "..." : first;
  return /[.!?]$/.test(c) || c.endsWith("...") ? c : c + ".";
}
const UNIT_WORD = { def: "The function", heading: "The section", stepline: "The step", tool: "The tool", key: "The field", record: "The record", column: "The column", entry: "The entry", table: "The table" };
export function propose(build, story) {
  const root = rootOf(build), j = loadFacts(build), facts = j.facts, F = Object.fromEntries(facts.map((f) => [f.id, f]));
  const el = eligibleParts(story, facts, root), added = [], used = new Set(facts.map((f) => f.id));
  const findFact = (kind, source, line, value) => facts.find((f) => f.kind === kind && f.source === source && f.locator === `line:${line}` && f.value === value);
  const addFact = (f) => { const c = checkFact(root, f); if (!c.ok) throw new Error("piece fact refused: " + c.why); facts.push(f); F[f.id] = f; added.push(f.id); return f.id; };
  const out = JSON.parse(JSON.stringify(story));
  out.schema = 2; if (!out.layout) out.layout = "stations";
  out.breakdowns = out.breakdowns || [];
  const report = [];
  for (const [pid, e] of Object.entries(el)) {
    const old = out.breakdowns.find((b) => b.part === pid);
    if (old && (old.pieces || []).length >= 2 && old.pieces.every((pc) => Array.isArray(pc.where) && pc.where.length)) { report.push(`${pid}: kept break-down ${old.id} (${old.pieces.length} pieces)`); continue; }
    const bid = old ? old.id : slug(pid).slice(0, 36) || "bd", pids = new Set(), pieces = [];
    for (const u of e.units) {
      const full = "p-" + (slug(u.name) || "x"), cutw = full.slice(0, 24).replace(/-[^-]*$/, "");
      let id = (full.length <= 24 ? full : cutw.length > 6 ? cutw : full.slice(0, 24)).replace(/-+$/, ""); if (!ID_RE.test(id)) id = "p-x"; let k = 2; const b0 = id; while (pids.has(id)) id = b0 + "-" + k++; pids.add(id);
      const w = findFact("where", u.source, u.line, u.value) || null;
      const whereId = w ? w.id : addFact({ id: fid("PW", pid, id.slice(2), used), kind: "where", value: u.value, display: `${u.source}:${u.line}`, source: u.source, locator: `line:${u.line}`, checked_at: nowIso() });
      let name = u.name;
      if (/\d/.test(name)) { const nf = findFact("value", u.source, u.line, u.name); name = `{{${nf ? nf.id : addFact({ id: fid("PN", pid, id.slice(2), used), kind: "value", value: u.name, display: u.name, source: u.source, locator: `line:${u.line}`, checked_at: nowIso() })}}}`; }
      const prev = old && (old.pieces || []).find((x) => x.id === id);
      pieces.push({ id, name: prev ? prev.name : name, unit: u.unit, what: prev && prev.what ? prev.what : docOf(root, u) || `${UNIT_WORD[u.unit] || "The piece"} ${name}`.replace(/[.\s]*$/, "."), where: [whereId], ...(prev && prev.in_case ? { in_case: prev.in_case } : {}) });
    }
    const bd = { id: bid, part: pid, title: old ? old.title : `Inside: ${e.part.name}`.slice(0, 80), pieces };
    if (old) out.breakdowns[out.breakdowns.indexOf(old)] = bd; else out.breakdowns.push(bd);
    report.push(`${pid}: proposed break-down ${bid} (${pieces.length} of ${e.all} sub-units)`);
  }
  // micro: the pieces whose line range holds the step's where lines, in where order; filled to 2 with file neighbours
  for (const s of out.steps || []) {
    const bd = out.breakdowns.find((b) => b.part === s.part);
    if (!bd || !el[s.part] || (Array.isArray(s.micro) && s.micro.length >= 2)) continue;
    const R = pieceRanges(bd, facts, root, out), order = [];
    // a where line that is a piece's own pointer names that piece; otherwise the smallest piece range holding it
    const own = (r, l) => (bd.pieces.find((p) => p.id === r.id).where || []).some((w) => { const x = whereLoc(F, w); return x && x.source === l.source && x.line === l.line; });
    for (const id of s.where || []) {
      const l = whereLoc(F, id); if (!l) continue;
      let hits = R.filter((r) => own(r, l));
      if (!hits.length) { const inside = R.map((r) => ({ r, span: Math.min(...r.ranges.filter((x) => x.source === l.source && l.line >= x.line && l.line <= x.end).map((x) => x.end - x.line)) })).filter((x) => Number.isFinite(x.span)); const m = Math.min(...inside.map((x) => x.span)); hits = inside.filter((x) => x.span === m).map((x) => x.r); }
      for (const r of hits) if (!order.includes(r.id)) order.push(r.id);
    }
    const hit = new Set(order), all = bd.pieces.map((p) => p.id);
    if (order.length < 2) { const last = order.length ? all.indexOf(order[order.length - 1]) : -1; for (const k of [last + 1, last - 1, last + 2, 0, 1]) if (order.length < 2 && all[k] && !order.includes(all[k])) { if (k < last) order.unshift(all[k]); else order.push(all[k]); } }
    const whatOf = (id) => ((bd.pieces || []).find((p) => p.id === id) || {}).what || "";
    s.micro = order.slice(0, 8).map((id) => ({ piece: id, say: hit.has(id) ? (whatOf(id) || "Works here: a pointer of this step is inside it.").slice(0, 240) : "Next to it in the file; no pointer of this step is inside it (check it)." }));
  }
  if (added.length) saveFacts(build, j);
  return { story: out, added, report };
}

// ------------------------------------------------------------------ commands
function arg(argv, flag) { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null; }
function fail(m, code = 1) { console.error(m); process.exit(code); }
function main(argv) {
  if (+process.versions.node.split(".")[0] < 18) fail("Node 18 or newer is needed.");
  const [cmd, b] = argv;
  if (!cmd || !b) fail("usage: see the header of pieces.mjs", 2);
  const build = resolve(b);
  if (!existsSync(join(build, "build.json"))) fail("not a build folder (no build.json): " + build, 2);
  const from = arg(argv, "--from") || join(build, "story.json");
  if (!existsSync(from)) fail("no story to read: " + from + " (save the parts first with facts.mjs story --partial)");
  const story = JSON.parse(readFileSync(from, "utf8"));
  try {
    if (cmd === "show") {
      const el = eligibleParts(story, loadFacts(build).facts, rootOf(build));
      for (const p of story.parts || []) { const e = el[p.id]; console.log(e ? `ELIGIBLE ${p.id} (${p.kind}): ${e.units.length} of ${e.all} pieces from ${e.sources.map((s) => s.source + (s.owned ? "" : " (step lines only)")).join(", ")}` : `-        ${p.id} (${p.kind}): not eligible`); if (e) for (const u of e.units) console.log(`           ${u.unit.padEnd(8)} ${u.name}  ${u.source}:${u.line}`); }
      return;
    }
    if (cmd === "propose") {
      const r = propose(build, story), out = resolve(arg(argv, "--out") || join(build, "story.proposed.json"));
      writeFileSync(out, JSON.stringify(r.story, null, 2) + "\n");
      for (const l of r.report) console.log(l);
      const micro = (r.story.steps || []).filter((s) => Array.isArray(s.micro)).length;
      console.log(`wrote ${out}: ${r.story.breakdowns.length} break-down(s), ${micro} step(s) with micro, ${r.added.length} new fact(s). Edit it, then: node facts.mjs story ${b} ${out}`);
      logLine(build, "pieces.mjs propose", `ok ${r.story.breakdowns.length} break-downs, ${micro} micro steps, ${r.added.length} facts added`);
      return;
    }
    fail("unknown command " + cmd, 2);
  } catch (e) { logLine(build, "pieces.mjs " + cmd, "fail " + e.message); fail("error: " + e.message); }
}
const isMain = () => { try { return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase(); } catch (e) { return false; } };
if (isMain()) main(process.argv.slice(2));
