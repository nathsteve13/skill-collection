#!/usr/bin/env node
// context-anatomy: facts.mjs. The ONLY writer of facts.json and story.json. A fact is one value the page shows, with
// its source file (inside the root folder) and a locator; `add` re-reads the source before it records the fact.
// `story` checks a draft story.json in code (every step: title, the four sidebar sections, a mini picture, a
// where-to-check pointer; every number written as a fact placeholder {{ID}}) and only then writes story.json.
// Schema 2 (story "schema": 2, needs runtime 2 = the build's runtime/VERSION "2", and the other way round): "layout"
// stations | one-machine; every eligible part (scripts/pieces.mjs) has a break-down whose pieces all have a where
// fact (checked on a complete story only); a step's "micro" lists 2 to 8 pieces of its own part's break-down, each
// with a "say" of at most 240 characters. A runtime 1 build (no VERSION, no schema) is checked as before.
//
//   node facts.mjs add <build> --id F1 --source <path inside root> --locator <loc> [--value <v>] [--display <d>] [--kind value|where] [--note <t>] [--replace]
//        locators: line:<n> | json:<pointer> (a .jsonl file is an array of its lines) | csv:<key column>=<value>:<column>
//        --kind where: a "Where to check" pointer. --locator line:<n>, --value = text that must be on that line;
//        the page shows <source>:<n>.
//   node facts.mjs remove <build> --id F1
//   node facts.mjs list <build>
//   node facts.mjs verify <build>                   re-read every fact from its source
//   node facts.mjs story <build> <draft.json> [--partial]   check and write story.json (--partial: parts first, steps later)
//   node facts.mjs check-story <build>              check story.json as complete (exit 0/1)
import { appendFileSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { coverageProblems } from "./pieces.mjs";

export const PH = /\{\{([A-Za-z][A-Za-z0-9_-]{0,39})\}\}/g;
export const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const pad = (n) => String(n).padStart(2, "0");
function localIso(d = new Date()) {
  const o = -d.getTimezoneOffset(), s = o >= 0 ? "+" : "-", a = Math.abs(o);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
export const nowIso = () => localIso();
export function logLine(build, what, result) { log(build, what, result); }
function log(build, what, result) {
  let stage = "unknown"; try { stage = JSON.parse(readFileSync(join(build, "build.json"), "utf8")).stage; } catch (e) { /* no build.json */ }
  try { appendFileSync(join(build, "LOG.md"), `${localIso()} | ${stage} | ${String(what).replace(/[|\n]/g, " ")} | ${String(result).replace(/[|\n]/g, " ")}\n`); } catch (e) { /* read-only */ }
}

// ------------------------------------------------------------------ reading a fact from its source
export function rootOf(build) {
  const p = join(build, "context.json");
  if (!existsSync(p)) throw new Error("context.json is missing: run gather_context.mjs first (it names the root folder)");
  return JSON.parse(readFileSync(p, "utf8")).root;
}
function inside(root, source) {
  if (!source || isAbsolute(source) || /^[A-Za-z]:/.test(source)) throw new Error(`source must be a path relative to the root folder: ${source}`);
  const abs = resolve(root, source), rel = relative(resolve(root), abs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error(`source is outside the root folder: ${source}`);
  return abs;
}
function splitCsv(line, d) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === d) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur); return out;
}
export function parseLocator(loc) {
  let m;
  if ((m = /^line:(\d+)$/.exec(loc || ""))) return { kind: "line", n: +m[1] };
  if ((m = /^json:(.*)$/.exec(loc || ""))) { if (m[1] !== "" && !m[1].startsWith("/")) throw new Error("json pointer must start with /"); return { kind: "json", pointer: m[1] }; }
  if ((m = /^csv:([^=]+)=(.*):([^:]+)$/.exec(loc || ""))) return { kind: "csv", key: m[1], value: m[2], column: m[3] };
  throw new Error(`bad locator "${loc}": use line:<n> | json:<pointer> | csv:<key column>=<value>:<column>`);
}
// returns the raw text at the locator (for line: the whole line)
export function readAt(root, source, locator) {
  const abs = inside(root, source), L = parseLocator(locator);
  if (!existsSync(abs)) throw new Error(`source not found: ${source}`);
  const text = readFileSync(abs, "utf8").replace(/^﻿/, "");
  if (L.kind === "line") { const lines = text.split(/\r?\n/); if (L.n < 1 || L.n > lines.length) throw new Error(`${source} has ${lines.length} lines, not ${L.n}`); return lines[L.n - 1]; }
  if (L.kind === "json") {
    const ext = extname(abs).toLowerCase();
    let doc = ext === ".jsonl" || ext === ".ndjson" ? text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l)) : JSON.parse(text);
    for (const part of L.pointer.split("/").slice(1).map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))) {
      if (doc == null || typeof doc !== "object" || !(part in doc)) throw new Error(`json pointer ${L.pointer} not found in ${source}`);
      doc = doc[part];
    }
    if (doc !== null && typeof doc === "object") throw new Error(`json pointer ${L.pointer} points at an object or array: point at one value`);
    return String(doc);
  }
  const lines = text.split(/\r?\n/).filter((l) => l.length), d = /\.tsv$/i.test(abs) ? "\t" : ",";
  const head = splitCsv(lines[0] || "", d).map((h) => h.trim()), ki = head.indexOf(L.key), ci = head.indexOf(L.column);
  if (ki < 0) throw new Error(`column "${L.key}" not in ${source}`); if (ci < 0) throw new Error(`column "${L.column}" not in ${source}`);
  const rows = lines.slice(1).map((l) => splitCsv(l, d)).filter((r) => (r[ki] || "").trim() === L.value);
  if (!rows.length) throw new Error(`no row with ${L.key}=${L.value} in ${source}`);
  if (rows.length > 1) throw new Error(`${rows.length} rows with ${L.key}=${L.value} in ${source}: the key must be unique`);
  return rows[0][ci] ?? "";
}
const unthousand = (s) => String(s).replace(/(\d),(?=\d{3}(\D|$))/g, "$1");
const runs = (s) => unthousand(s).match(/\d+/g) || [];
export const sameDigits = (a, b) => { const x = runs(a), y = runs(b); return x.length ? x.join(" ") === y.join(" ") : String(a).trim() === String(b).trim(); };
const numOf = (s) => { const t = unthousand(String(s)).replace(/−/g, "-").replace(/[\s+%]/g, ""); return /^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(t) ? Number(t) : null; };
export function displayOk(value, display) {
  if (display == null) return true;
  if (sameDigits(value, display)) return true;
  const v = numOf(value), t = unthousand(String(display)).replace(/−/g, "-").replace(/[\s+%]/g, "");
  if (v == null || numOf(display) == null) return false;
  const dp = (t.split(".")[1] || "").length;
  return Number(v).toFixed(dp) === (t.startsWith(".") ? "0" + t : t.startsWith("-.") ? "-0" + t.slice(1) : t);
}
// re-read one stored fact: { ok, why }
export function checkFact(root, f) {
  try {
    const raw = readAt(root, f.source, f.locator);
    if (f.kind === "where" || parseLocator(f.locator).kind === "line") {
      if (!raw.includes(f.value)) return { ok: false, why: `${f.id}: line ${f.locator.slice(5)} of ${f.source} no longer holds "${f.value}"` };
    } else if (!sameDigits(raw, f.value)) return { ok: false, why: `${f.id}: ${f.source} ${f.locator} now reads "${raw}", the fact says "${f.value}"` };
    if (f.kind === "where" && f.display !== `${f.source}:${f.locator.slice(5)}`) return { ok: false, why: `${f.id}: a where pointer must display <source>:<line>` };
    if (f.kind !== "where" && !displayOk(f.value, f.display)) return { ok: false, why: `${f.id}: display "${f.display}" is not "${f.value}" or a rounding of it` };
    return { ok: true };
  } catch (e) { return { ok: false, why: `${f.id}: ${e.message}` }; }
}
export function loadFacts(build) {
  const p = join(build, "facts.json");
  if (!existsSync(p)) return { schema: "context-anatomy/facts@1", facts: [] };
  const j = JSON.parse(readFileSync(p, "utf8"));
  if (j.schema !== "context-anatomy/facts@1" || !Array.isArray(j.facts)) throw new Error("facts.json is malformed");
  return j;
}
export function saveFacts(build, j) {
  const ids = new Set();
  for (const f of j.facts) {
    if (!ID_RE.test(f.id) || ids.has(f.id)) throw new Error("fact ids must be unique and match " + ID_RE);
    ids.add(f.id);
    for (const k of ["value", "source", "locator", "checked_at"]) if (typeof f[k] !== "string") throw new Error(`fact ${f.id}: ${k} must be a string`);
    if (!["value", "where"].includes(f.kind)) throw new Error(`fact ${f.id}: kind value|where`);
  }
  const tmp = join(build, "facts.json.tmp"); writeFileSync(tmp, JSON.stringify(j, null, 2) + "\n"); renameSync(tmp, join(build, "facts.json"));
}

// ------------------------------------------------------------------ story.json: a fixed format, checked in code
const KINDS = ["agent", "script", "store", "input", "output", "orchestrator", "person", "file", "service", "other"];
const MINIS = ["steps", "rows", "toggle", "slider", "flow", "bars", "lamps"];
const CAPS = { what: 320, technical: 650, in_case: 450, why: 300 };
const NOT_TEXT = new Set(["id", "part", "camera", "kind", "mode", "where", "value", "threshold", "ui_numbers", "on", "pass", "min", "max", "step", "duration", "branch", "piece", "unit", "layout", "schema"]);
export const LAYOUTS = ["stations", "one-machine"];
const UNITS = ["def", "heading", "stepline", "tool", "key", "record", "column", "entry", "table", "other"];
// every text string in the story with its path (fact ids and numbers in fixed slots are not text)
export function storyStrings(story) {
  const out = [];
  const walk = (v, path, key) => {
    if (typeof v === "string") { if (!NOT_TEXT.has(key)) out.push([path, v]); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, k);
  };
  walk(story, "", "");
  return out;
}
// a digit run outside a placeholder passes only inside an occurrence of a ui_numbers entry
export function strayDigits(s, ui) {
  const bare = s.replace(PH, (m) => " ".repeat(m.length)), cover = [];
  for (const u of ui) { let i = -1; while ((i = bare.indexOf(u, i + 1)) >= 0) cover.push([i, i + u.length]); }
  const bad = []; let m; const re = /\d+/g;
  while ((m = re.exec(bare))) if (!cover.some(([a, b]) => a <= m.index && m.index + m[0].length <= b)) bad.push(m[0]);
  return bad;
}
export function validateStory(story, facts, { partial = false, root = null, runtime = 1 } = {}) {
  const E = [], Wn = [], F = Object.fromEntries(facts.map((f) => [f.id, f]));
  const str = (v, where, max) => { if (typeof v !== "string" || !v.trim()) { E.push(`${where} must be a non-empty string`); return false; } if (max && v.length > max) E.push(`${where} is ${v.length} characters (at most ${max}: one 390 px screen)`); return true; };
  const ids = (list, where, kind) => { if (!Array.isArray(list)) { E.push(`${where} must be a list of fact ids`); return; } for (const id of list) { if (!F[id]) E.push(`${where}: ${id} is not in facts.json`); else if (kind && F[id].kind !== kind) E.push(`${where}: ${id} is not a "${kind}" fact`); } };
  const numFact = (id, where) => { if (!F[id]) { E.push(`${where}: ${id} is not in facts.json`); return null; } const n = numOf(F[id].display ?? F[id].value); if (n == null) E.push(`${where}: fact ${id} is not a number`); return n; };
  if (!story || typeof story !== "object") return { errors: ["story.json must be an object"], warnings: [] };
  if (story && story.schema != null && story.schema !== 2) E.push("schema must be 2 (or absent for an old build)");
  if (runtime >= 2 && story && story.schema !== 2) E.push('schema: this build runs runtime 2, so story.json needs "schema": 2 (run pieces.mjs propose)');
  if (story && story.schema === 2 && runtime < 2) E.push("schema 2 needs runtime 2 in the build folder (runtime/VERSION): upgrade the build with new_build.mjs upgrade");
  if (story && story.layout != null && !LAYOUTS.includes(story.layout)) E.push("layout must be one of " + LAYOUTS.join("|"));
  str(story.title, "title", 90); str(story.case_label, "case_label", 160); str(story.level, "level", 200);
  if (!["case", "code-path"].includes(story.mode)) E.push("mode must be case | code-path");
  const ui = story.ui_numbers || [];
  if (!Array.isArray(ui) || ui.length > 20 || ui.some((u) => typeof u !== "string" || !/\d/.test(u))) E.push("ui_numbers: at most 20 strings, each with a digit");
  const parts = Array.isArray(story.parts) ? story.parts : (E.push("parts must be a list"), []);
  if (!parts.length) E.push("parts: at least one part");
  const pids = new Set();
  parts.forEach((p, i) => {
    const w = `parts[${i}]`;
    if (!p || !ID_RE.test(p.id || "") || pids.has(p.id)) E.push(`${w}.id must be unique and match ${ID_RE}`); else pids.add(p.id);
    str(p.name, `${w}.name`, 60); str(p.what, `${w}.what`, CAPS.what);
    if (!KINDS.includes(p.kind)) E.push(`${w}.kind must be one of ${KINDS.join("|")}`);
    if (p.where) ids(p.where, `${w}.where`, "where");
  });
  const bids = new Set();
  (story.breakdowns || []).forEach((b, i) => {
    const w = `breakdowns[${i}]`;
    if (!ID_RE.test(b.id || "") || bids.has(b.id) || !/^[a-z0-9-]+$/.test(b.id || "")) E.push(`${w}.id must be unique, lower case a-z 0-9 -`); else bids.add(b.id);
    if (!pids.has(b.part)) E.push(`${w}.part ${b.part} is not a part`);
    str(b.title, `${w}.title`, 80);
    if (!Array.isArray(b.pieces) || b.pieces.length < 2 || b.pieces.length > 24) E.push(`${w}.pieces: 2 to 24 pieces`);
    const seen = new Set();
    (b.pieces || []).forEach((pc, j) => { const v = `${w}.pieces[${j}]`; if (!ID_RE.test(pc.id || "") || seen.has(pc.id)) E.push(`${v}.id unique`); seen.add(pc.id); str(pc.name, `${v}.name`, 60); str(pc.what, `${v}.what`, CAPS.what); if (pc.where) ids(pc.where, `${v}.where`, "where"); if (pc.unit != null && !UNITS.includes(pc.unit)) E.push(`${v}.unit must be one of ${UNITS.join("|")}`); });
  });
  const steps = Array.isArray(story.steps) ? story.steps : (E.push("steps must be a list"), []);
  if (!partial && !steps.length) E.push("steps: at least one step");
  if (steps.length > 80) E.push("steps: at most 80");
  const sids = new Set();
  steps.forEach((s, i) => {
    const w = `steps[${i}]${s && s.id ? " (" + s.id + ")" : ""}`;
    if (!s || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(s.id || "") || sids.has(s.id)) E.push(`${w}.id must be unique, a-z 0-9 -`); else sids.add(s.id);
    str(s.title, `${w}.title`, 80);
    if (s.part != null && !pids.has(s.part)) E.push(`${w}.part ${s.part} is not a part`);
    if (s.camera != null && !pids.has(s.camera)) E.push(`${w}.camera ${s.camera} is not a part`);
    if (s.duration != null && !(typeof s.duration === "number" && s.duration >= 1 && s.duration <= 8)) E.push(`${w}.duration: 1 to 8 seconds`);
    if (s.micro != null) {
      const bd = (story.breakdowns || []).find((b) => b.part === s.part), have = new Set(((bd && bd.pieces) || []).map((p) => p.id));
      if (story.schema !== 2) E.push(`${w}.micro needs "schema": 2`);
      else if (!bd) E.push(`${w}.micro: the step's part ${s.part} has no break-down pieces`);
      else if (!Array.isArray(s.micro) || s.micro.length < 2 || s.micro.length > 8) E.push(`${w}.micro: 2 to 8 entries`);
      else s.micro.forEach((m, j) => { if (!m || !have.has(m.piece)) E.push(`${w}.micro[${j}].piece ${m && m.piece} is not a piece of break-down ${bd.id}`); str(m && m.say, `${w}.micro[${j}].say`, 240); });
    }
    if (partial) return;
    if (!s.part) E.push(`${w}.part: name the part that acts in this step`);
    const sb = s.sidebar || {};
    if (!s.sidebar) E.push(`${w}.sidebar is missing`);
    for (const k of ["what", "technical", "in_case", "why"]) str(sb[k], `${w}.sidebar.${k}`, CAPS[k]);
    if (!Array.isArray(s.where) || !s.where.length) E.push(`${w}.where: at least one "where" fact id (Where to check)`); else ids(s.where, `${w}.where`, "where");
    const m = s.mini;
    if (!m || !MINIS.includes(m.kind)) { E.push(`${w}.mini.kind must be one of ${MINIS.join("|")}`); return; }
    const mw = `${w}.mini`, list = (k, lo, hi) => { const a = m[k]; if (!Array.isArray(a) || a.length < lo || a.length > hi) { E.push(`${mw}.${k}: ${lo} to ${hi} entries`); return []; } return a; };
    if (m.kind === "steps") list("items", 2, 8).forEach((it, j) => { str(it.label, `${mw}.items[${j}].label`, 40); str(it.say, `${mw}.items[${j}].say`, 240); });
    if (m.kind === "rows") list("rows", 1, 8).forEach((r, j) => { str(r.key, `${mw}.rows[${j}].key`, 40); str(r.value, `${mw}.rows[${j}].value`, 60); });
    if (m.kind === "toggle") { const it = list("items", 1, 10); it.forEach((x, j) => str(x, `${mw}.items[${j}]`, 30)); list("states", 2, 4).forEach((st, j) => { str(st.label, `${mw}.states[${j}].label`, 30); str(st.say, `${mw}.states[${j}].say`, 240); if (!Array.isArray(st.on) || st.on.some((k) => !Number.isInteger(k) || k < 0 || k >= it.length)) E.push(`${mw}.states[${j}].on: item indexes`); }); }
    if (m.kind === "slider") {
      str(m.label, `${mw}.label`, 40);
      if (typeof m.min !== "number" || typeof m.max !== "number" || m.min >= m.max) E.push(`${mw}: numbers min < max`);
      const v = numFact(m.value, `${mw}.value`); if (v != null && (v < m.min || v > m.max)) E.push(`${mw}: the value ${v} is outside min..max`);
      if (m.threshold != null) { numFact(m.threshold, `${mw}.threshold`); str(m.below, `${mw}.below`, 240); str(m.above, `${mw}.above`, 240); } else str(m.at, `${mw}.at`, 240);
    }
    if (m.kind === "flow") { str(m.from, `${mw}.from`, 40); str(m.to, `${mw}.to`, 40); list("items", 1, 6).forEach((x, j) => str(x, `${mw}.items[${j}]`, 30)); str(m.say, `${mw}.say`, 240); }
    if (m.kind === "bars") list("bars", 2, 8).forEach((b, j) => { str(b.label, `${mw}.bars[${j}].label`, 40); numFact(b.value, `${mw}.bars[${j}].value`); });
    if (m.kind === "lamps") list("lamps", 1, 8).forEach((l, j) => { str(l.label, `${mw}.lamps[${j}].label`, 30); str(l.say, `${mw}.lamps[${j}].say`, 240); if (typeof l.pass !== "boolean") E.push(`${mw}.lamps[${j}].pass must be true or false`); });
    if (story.mode === "case" && !PH.test(sb.in_case || "")) Wn.push(`${w}: "In this case" shows no fact; name a real value of the case`);
    PH.lastIndex = 0;
    for (const k of ["what", "why"]) for (const sen of String(sb[k] || "").split(/(?<=[.!?])\s+/)) if (sen.split(/\s+/).length > 22) Wn.push(`${w}.sidebar.${k}: a sentence of ${sen.split(/\s+/).length} words (keep sentences short)`);
  });
  // numbers: placeholders must name facts; any other digit must sit inside a ui_numbers entry
  for (const [path, s] of storyStrings(story)) {
    for (const m of s.matchAll(PH)) if (!F[m[1]]) E.push(`${path}: {{${m[1]}}} is not in facts.json`);
    const bad = strayDigits(s, ui);
    if (bad.length) E.push(`${path}: number "${bad[0]}" is written by hand; use a fact placeholder {{ID}} (or ui_numbers)`);
  }
  if (!partial && root && story.schema === 2) for (const c of coverageProblems(story, facts, root)) E.push("coverage: " + c);
  return { errors: E, warnings: Wn };
}
export const runtimeOf = (build) => { try { return +readFileSync(join(build, "runtime", "VERSION"), "utf8").trim() || 1; } catch (e) { return 1; } };

// ------------------------------------------------------------------ commands
function arg(argv, flag, dflt = null) { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : dflt; }
function fail(m) { console.error(m); process.exit(1); }
function cmdAdd(build, argv) {
  const id = arg(argv, "--id"), source = (arg(argv, "--source") || "").split(sep).join("/"), locator = arg(argv, "--locator");
  let value = arg(argv, "--value"); const display = arg(argv, "--display"), kind = arg(argv, "--kind", "value"), note = arg(argv, "--note");
  if (!id || !ID_RE.test(id)) fail("--id must match " + ID_RE);
  if (!["value", "where"].includes(kind)) fail("--kind value|where");
  const root = rootOf(build), j = loadFacts(build);
  if (j.facts.some((f) => f.id === id) && !argv.includes("--replace")) fail(`fact ${id} exists (use --replace)`);
  let raw; try { raw = readAt(root, source, locator); } catch (e) { fail(`not added: ${e.message}`); }
  const L = parseLocator(locator);
  if (kind === "where" && L.kind !== "line") fail("a where fact needs --locator line:<n>");
  if (L.kind === "line" || kind === "where") { if (value == null) fail("a line: locator needs --value (text that must be on that line)"); if (!raw.includes(value)) fail(`not added: line ${L.n} of ${source} does not hold "${value}". It reads: ${raw.trim().slice(0, 160)}`); }
  else if (value == null) value = raw;
  else if (!sameDigits(raw, value)) fail(`not added: ${source} ${locator} reads "${raw}", not "${value}"`);
  const f = { id, kind, value: String(value), display: kind === "where" ? `${source}:${L.n}` : display, source, locator, checked_at: localIso() };
  if (note) f.note = note;
  if (f.display == null) delete f.display;
  const c = checkFact(root, f); if (!c.ok) fail("not added: " + c.why);
  j.facts = j.facts.filter((x) => x.id !== id).concat([f]);
  saveFacts(build, j); log(build, `facts.mjs add ${id}`, `ok ${source} ${locator}`);
  console.log(`added ${id} = ${f.display ?? f.value}  (${source} ${locator})`);
}
function cmdRemove(build, argv) { const id = arg(argv, "--id"), j = loadFacts(build); if (!j.facts.some((f) => f.id === id)) fail(`no fact ${id}`); j.facts = j.facts.filter((f) => f.id !== id); saveFacts(build, j); log(build, `facts.mjs remove ${id}`, "ok"); console.log("removed " + id); }
function cmdList(build) { for (const f of loadFacts(build).facts) console.log(`${f.id}\t${f.kind}\t${f.display ?? f.value}\t${f.source} ${f.locator}`); }
function cmdVerify(build) { const root = rootOf(build), bad = loadFacts(build).facts.map((f) => checkFact(root, f)).filter((r) => !r.ok); for (const b of bad) console.log("FAIL " + b.why); console.log(bad.length ? `${bad.length} fact(s) no longer match their source` : "every fact matches its source"); log(build, "facts.mjs verify", bad.length ? "fail " + bad[0].why : "ok"); process.exit(bad.length ? 1 : 0); }
function report(r) { for (const w of r.warnings) console.log("WARN  " + w); for (const e of r.errors) console.log("ERROR " + e); }
function cmdStory(build, draftPath, argv) {
  if (!draftPath) fail("usage: story <build> <draft.json> [--partial]");
  let story; try { story = JSON.parse(readFileSync(resolve(draftPath), "utf8")); } catch (e) { fail("draft is not valid JSON: " + e.message); }
  const partial = argv.includes("--partial"), r = validateStory(story, loadFacts(build).facts, { partial, root: rootOf(build), runtime: runtimeOf(build) });
  report(r);
  if (r.errors.length) { log(build, "facts.mjs story", `refused: ${r.errors.length} error(s); first: ${r.errors[0]}`); fail(`story.json NOT written: ${r.errors.length} error(s)`); }
  const tmp = join(build, "story.json.tmp"); writeFileSync(tmp, JSON.stringify(story, null, 2) + "\n"); renameSync(tmp, join(build, "story.json"));
  const abs = resolve(draftPath); if (!relative(resolve(build), abs).startsWith("..") && abs !== join(resolve(build), "story.json")) rmSync(abs);
  log(build, `facts.mjs story${partial ? " --partial" : ""}`, `ok ${(story.steps || []).length} steps, ${story.parts.length} parts, ${r.warnings.length} warning(s)`);
  console.log(`wrote story.json: ${(story.steps || []).length} steps, ${story.parts.length} parts${partial ? " (partial)" : ""}`);
}
function cmdCheckStory(build) {
  const p = join(build, "story.json"); if (!existsSync(p)) fail("story.json is missing");
  const r = validateStory(JSON.parse(readFileSync(p, "utf8")), loadFacts(build).facts, { root: rootOf(build), runtime: runtimeOf(build) }); report(r);
  console.log(r.errors.length ? `story.json is not complete: ${r.errors.length} error(s)` : "story.json is complete");
  process.exit(r.errors.length ? 1 : 0);
}
function main(argv) {
  if (+process.versions.node.split(".")[0] < 18) fail("Node 18 or newer is needed.");
  const [cmd, b, x] = argv;
  if (!cmd || !b) fail("usage: see the header of facts.mjs");
  const build = resolve(b);
  try {
    if (cmd === "add") return cmdAdd(build, argv);
    if (cmd === "remove") return cmdRemove(build, argv);
    if (cmd === "list") return cmdList(build);
    if (cmd === "verify") return cmdVerify(build);
    if (cmd === "story") return cmdStory(build, x, argv);
    if (cmd === "check-story") return cmdCheckStory(build);
    fail("unknown command " + cmd);
  } catch (e) { fail("error: " + e.message); }
}
const isMain = () => { try { return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase(); } catch (e) { return false; } };
if (isMain()) main(process.argv.slice(2));
