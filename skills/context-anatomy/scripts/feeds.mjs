#!/usr/bin/env node
// context-anatomy: feeds.mjs. LIVE MODE. The ONLY writer of <build>/live/feeds.json: which run files feed the live
// page (sources -> events), which files the SQL bar can query (tables) and the saved one-click queries. Every
// command that changes feeds.json first checks the whole new config against the real files (verify) and refuses
// otherwise. Files only: it reads files inside the build's root folder (context.json "root") and the declared read-only
// watch roots (it never writes there), never .env or other
// secret files, never a database or a service. Live mode needs Node 22.5+ (node:sqlite).
//
//   node feeds.mjs add-source <build> --json '<source>' | --from <file.json>     (a file may hold one object or an array)
//   node feeds.mjs add-table  <build> --json '<table>'  | --from <file.json>
//   node feeds.mjs add-query  <build> --name "<label>" --sql "<SELECT ...>"
//   node feeds.mjs watch-root <build> --id <id> --path <absolute folder>   add or replace a read-only watch root
//   node feeds.mjs remove     <build> --source <id> | --table <name> | --query <name> | --watch-root <id>
//   node feeds.mjs idle       <build> <seconds>        seconds without an event before the page shows "waiting" (default 300)
//   node feeds.mjs list       <build>
//   node feeds.mjs verify     <build>                  re-read headers and up to 50 sample rows per source and table
//
// feeds.json (schema context-anatomy/feeds@1; unknown keys are refused):
//   sources[]: { id (a-z 0-9 -), file (path or glob inside root; * ? [] inside one folder name, no **),
//                format: csv | tsv | jsonl | json-dir (one record per file) | log (needs pattern: a regex with named groups),
//                time: {column, format: iso | date | epoch}, kind: start|end|value|shot|outcome|verdict|wait,
//                step: "<story step id>" | {column, map: {"<value>": "<step id>"}, default?: "<step id>"},
//                trace?: {column, pattern?} (pattern: regex; group 1 or the whole match is the trace id),
//                filter?: {column, equals} | {column, in: [..]} | [ ...all must hold ],
//                value?: {column}, label?: "text with {column}", shot?: {predicted, actual?, low?, high?} (columns),
//                verdict?: {column, claim_by: "<who claims it, e.g. evaluator>"} (kind verdict only; the source's step is
//                the step the claim BLAMES: the page marks that step's part, labelled as the claim, never as a fact) }
//   tables[]:  { name (SQL identifier, not "events"), file, format, pattern? }   (every table also gets _source = file:row)
//   queries[]: { name, sql }  each one SELECT or WITH statement that must run at save time
//   idle_after_s: int (default 300)
//   watch_roots?: [{id (a-z 0-9 -, 2 to 40 characters), path (absolute; a Windows UNC path such as \\wsl.localhost\...
//                works)}]: extra READ-ONLY folders outside the build's root. A source or table file may then be
//                "<id>:<path or glob inside that folder>". Each watch root must exist and be readable; the same rules
//                hold inside it (no "..", no secret files, no escape through a link). Nothing is ever written there.
//                Facts and the static page keep the original root.
//   time.clock: real (default) | sim. A run with any sim-clock source replays on the SIM clock (events ordered by
//                simulated date). A real-time source is placed on that clock only through a declared join:
//                time.sim: {column, format} (a sim date in the same row, e.g. a sim_day column), or
//                time.sim: {trace: "<sim source id>"} (the earliest sim time of the same trace in that source, e.g. an
//                agent call whose served id is a prediction id -> that prediction's outcome date), or
//                time.sim: {source: "<sim source id>", match: "<column there>", key: {column, pattern?}} (this row's
//                key equals that column's value, e.g. served "L7" -> status.csv item L7's first sim_day),
//                or a list of up to 4 of these, tried in order (the first that finds a time wins). At the same sim
//                time a placed event sorts right after the source it joined to, in real-time order. A real-time event
//                that no join places goes to the card's "work log" lane: shown, counted, never on the run clock,
//                never dropped silently.
//   Required sources (decided here, deterministically, and enforced by verify and check_live):
//     run folders = the folders of every file the sources and tables match (plus their evaluations/ sub-folder).
//     (1) If the files (csv, tsv, jsonl) directly in a run folder have, between them, a PREDICTED column (predicted,
//         prediction, pred, forecast, centre, center, yhat, y_hat, point, p_up) and an ACTUAL column (actual, observed,
//         truth, y_true, realized, realised), each with a number in the first data row, a source of kind shot (with shot.predicted) and a way to land it (shot.actual or a
//         source of kind outcome) are required; live-beam-lands may not be n/a.
//     (2) If a run folder is, or holds, a folder named evaluation(s) / eval(s) where any JSON record (up to 500 files, in name order)
//         has a top-level class, classes, verdict, type, types or cause field, a source of kind verdict is required;
//         live-no-forced-culprit is checked on its claims.
//   Column names: a CSV header, or a field path for JSON rows ("a.b", "types[].type"; arrays join with "; ").
//   The SQL bar also has a table "events": t, ms, trace, step, kind, value, label, predicted, actual, low, high, by, feed, source.
//
// Event (what serve.mjs sends): {t, trace, step, kind, value?, label?, shot?, by?, feed, source "<file>:<row>"}.
// Exit codes: 0 ok; 1 refused or verify failed (reasons printed; stop reason feed-invalid, or not-verified when the
// build is not at stage verified); 2 usage; 6 Node below 22.5 (stop reason node-too-old-live).
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const KINDS = ["start", "end", "value", "shot", "outcome", "verdict", "wait"];
export const FORMATS = ["csv", "tsv", "jsonl", "json-dir", "log"];
export const TIME_FORMATS = ["iso", "date", "epoch"];
export const SECRET_FILE = /^(\.env(\..*)?|.*\.pem|.*\.key|id_rsa.*|.*credentials.*\.json|.*secret.*|\.netrc|\.npmrc|\.pypirc)$/i;
export const EVENT_COLS = ["t", "ms", "trace", "step", "kind", "value", "label", "predicted", "actual", "low", "high", "by", "feed", "source"];
const LEDGER_FIELDS = ["feeds_ok", "attempts", "last_error", "last_check"];
const MAX_FILE = 64 * 1024 * 1024, SAMPLE = 25;
export const CLOCKS = ["real", "sim"];
const PRED_COLS = /^(predicted|prediction|pred|forecast|centre|center|yhat|y_hat|point|p_up)$/i, ACT_COLS = /^(actual|observed|truth|y_true|realized|realised)$/i;
const VERDICT_KEYS = /^(class|classes|verdict|type|types|cause)$/i, EVAL_DIR = /^eval(uation)?s?$/i;

// ------------------------------------------------------------------ Node, sqlite, the log
export function nodeOk() { const [M, m] = process.versions.node.split(".").map(Number); return M > 22 || (M === 22 && m >= 5); }
export const NODE_MSG = `Live mode needs Node 22.5 or newer (node:sqlite); this is Node ${process.versions.node}. Stop reason: node-too-old-live. The static page still works on Node 18+.`;
export function quietSqlite(proc = process) {
  // node:sqlite prints one ExperimentalWarning; drop only that warning, keep every other one
  const ew = proc.emitWarning;
  if (ew.__ca) return;
  const f = function (w, ...a) {
    const type = typeof a[0] === "string" ? a[0] : a[0] && a[0].type, msg = typeof w === "string" ? w : w && w.message;
    if ((type === "ExperimentalWarning" || (w && w.name === "ExperimentalWarning")) && /sqlite/i.test(String(msg))) return;
    return ew.call(proc, w, ...a);
  };
  f.__ca = true; proc.emitWarning = f;
}
export async function sqlite() { quietSqlite(); return import("node:sqlite"); }
const pad = (n) => String(n).padStart(2, "0");
export function localIso(d = new Date()) {
  const o = -d.getTimezoneOffset(), s = o >= 0 ? "+" : "-", a = Math.abs(o);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
export function log(build, what, result) {
  let stage = "unknown"; try { stage = JSON.parse(readFileSync(join(build, "build.json"), "utf8")).stage; } catch (e) { /* no build.json */ }
  const c = (s) => String(s).replace(/[\r\n|]+/g, " ").trim();
  try { appendFileSync(join(build, "LOG.md"), `${localIso()} | ${stage} | ${c(what)} | ${c(result)}\n`); } catch (e) { /* read-only */ }
}

// ------------------------------------------------------------------ the build, its root, its story, the live ledger
export function buildInfo(build) {
  if (!existsSync(join(build, "build.json"))) throw new Error("not a build folder (no build.json): " + build);
  const b = JSON.parse(readFileSync(join(build, "build.json"), "utf8"));
  const c = JSON.parse(readFileSync(join(build, "context.json"), "utf8"));
  const story = JSON.parse(readFileSync(join(build, "story.json"), "utf8"));
  return { b, root: resolve(c.root), story, stepIds: (story.steps || []).map((s) => s.id) };
}
export function readLedger(build) {
  const p = join(build, "live", "live.json");
  const d = { feeds_ok: false, attempts: {}, last_error: null, last_check: null };
  if (!existsSync(p)) return d;
  const j = JSON.parse(readFileSync(p, "utf8"));
  for (const f of LEDGER_FIELDS) if (f in j) d[f] = j[f];
  return d;
}
export function writeLedger(build, led) {
  const o = Object.fromEntries(LEDGER_FIELDS.map((f) => [f, led[f]]));
  if (typeof o.feeds_ok !== "boolean" || !o.attempts || typeof o.attempts !== "object" || Object.values(o.attempts).some((v) => !Number.isInteger(v) || v < 0)) throw new Error("refusing to write a malformed live.json");
  mkdirSync(join(build, "live"), { recursive: true });
  const tmp = join(build, "live", "live.json.tmp");
  writeFileSync(tmp, JSON.stringify(o, null, 2) + "\n"); renameSync(tmp, join(build, "live", "live.json"));
}

// ------------------------------------------------------------------ roots: the build's root plus read-only watch roots
// R = { main: <root>, watch: {id: <abs path>} }. A file "<id>:<rest>" lives in watch root <id>; any other in main.
export function rootsOf(root, feeds) {
  if (root && typeof root === "object") return root;
  const watch = {}; for (const w of (feeds && feeds.watch_roots) || []) if (w && typeof w.id === "string" && typeof w.path === "string") watch[w.id] = w.path;
  return { main: root, watch };
}
export function locate(root, file) {
  const R = rootsOf(root), m = /^([a-z][a-z0-9-]{1,39}):(?![\\/])(.*)$/.exec(String(file || ""));
  if (m && R.watch && m[1] in R.watch) return { base: R.watch[m[1]], pat: m[2], pre: m[1] + ":" };
  if (m && !/^[A-Za-z]$/.test(m[1])) throw new Error(`file names the watch root "${m[1]}", which feeds.json watch_roots does not declare`);
  return { base: R.main, pat: String(file), pre: "" };
}
export function absOf(root, rel) { const L = locate(root, rel); return join(L.base, L.pat); }
// ------------------------------------------------------------------ files inside the root (globs, no .., no secrets)
const reOf = (seg) => new RegExp("^" + seg.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]") + "$", process.platform === "win32" ? "i" : "");
export function resolveFiles(root0, pattern0) {
  if (typeof pattern0 !== "string" || !pattern0.trim()) throw new Error("file is empty");
  const L = locate(root0, pattern0), root = L.base, pattern = L.pat;
  const p = pattern.replace(/\\/g, "/");
  if (isAbsolute(p) || /^[A-Za-z]:/.test(p) || p.startsWith("/")) throw new Error(`file must be a path inside the root folder, not absolute: ${pattern}`);
  const segs = p.split("/").filter((s) => s && s !== ".");
  if (segs.some((s) => s === "..")) throw new Error(`file may not use "..": ${pattern}`);
  if (segs.some((s) => s.includes("**"))) throw new Error(`"**" is not supported: name each folder: ${pattern}`);
  let cur = [""];
  for (const seg of segs) {
    const next = [];
    for (const dir of cur) {
      if (!/[*?[]/.test(seg)) { if (existsSync(join(root, dir, seg))) next.push(dir ? dir + "/" + seg : seg); continue; }
      let names = []; try { names = readdirSync(join(root, dir)); } catch (e) { continue; }
      const re = reOf(seg);
      for (const n of names.sort()) if (re.test(n)) next.push(dir ? dir + "/" + n : n);
    }
    cur = next;
  }
  const realRoot = realpathSync(root);
  const out = [];
  for (const rel of cur) {
    const abs = join(root, rel);
    let st; try { st = statSync(abs); } catch (e) { continue; }
    if (!st.isFile()) continue;
    if (SECRET_FILE.test(basename(rel))) { if (!/[*?[]/.test(p)) throw new Error(`never read secret files: ${rel}`); continue; }
    const rr = relative(realRoot, realpathSync(abs));
    if (!rr || rr.startsWith("..") || isAbsolute(rr)) throw new Error(`file is outside the root folder: ${rel}`);
    out.push(L.pre + rel);
  }
  return out;
}

// ------------------------------------------------------------------ reading records
export function parseCsv(text, delim = ",") {
  // RFC 4180-ish: quoted fields may hold the delimiter, quotes ("") and new lines; each record keeps its first line number
  const recs = []; let row = [], f = "", q = false, line = 1, start = 1, i = 0;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else { if (c === "\n") line++; f += c; } continue; }
    if (c === '"' && f === "") q = true;
    else if (c === delim) { row.push(f); f = ""; }
    else if (c === "\r") { /* CRLF */ }
    else if (c === "\n") { row.push(f); f = ""; if (row.length > 1 || row[0] !== "") recs.push({ cells: row, line: start }); row = []; line++; start = line; }
    else f += c;
  }
  if (f !== "" || row.length) { row.push(f); if (row.length > 1 || row[0] !== "") recs.push({ cells: row, line: start }); }
  return recs;
}
function readText(root, rel) {
  const abs = absOf(root, rel), st = statSync(abs);
  if (st.size > MAX_FILE) throw new Error(`${rel} is over 64 MB; point at a smaller file`);
  return readFileSync(abs, "utf8");
}
// every record of a source or table: {row: {column: value}, src: "<file>:<row>", order}; header = the CSV columns
export function readRecords(root, spec) {
  const files = resolveFiles(root, spec.file);
  const out = [], headers = [], bad = [];
  let order = 0;
  for (const rel of files) {
    if (spec.format === "json-dir") {
      try { const j = JSON.parse(readText(root, rel)); if (j && typeof j === "object" && !Array.isArray(j)) out.push({ row: j, src: `${rel}:1`, order: order++ }); else bad.push(`${rel}: not one JSON object`); }
      catch (e) { bad.push(`${rel}: ${e.message.slice(0, 80)}`); }
      continue;
    }
    const text = readText(root, rel);
    if (spec.format === "csv" || spec.format === "tsv") {
      const recs = parseCsv(text, spec.format === "tsv" ? "\t" : ",");
      if (!recs.length) continue;
      const head = recs[0].cells.map((h) => h.trim());
      headers.push(head);
      for (const r of recs.slice(1)) out.push({ row: Object.fromEntries(head.map((h, k) => [h, r.cells[k] ?? ""])), src: `${rel}:${r.line}`, order: order++ });
    } else if (spec.format === "jsonl") {
      text.split("\n").forEach((l, k) => {
        if (!l.trim()) return;
        try { const j = JSON.parse(l); if (j && typeof j === "object" && !Array.isArray(j)) out.push({ row: j, src: `${rel}:${k + 1}`, order: order++ }); else bad.push(`${rel}:${k + 1}: not an object`); }
        catch (e) { bad.push(`${rel}:${k + 1}: not JSON`); }
      });
    } else if (spec.format === "log") {
      const re = new RegExp(spec.pattern);
      text.split("\n").forEach((l, k) => { const m = re.exec(l.replace(/\r$/, "")); if (m && m.groups) out.push({ row: { ...m.groups, line: l.replace(/\r$/, "") }, src: `${rel}:${k + 1}`, order: order++ }); });
    }
  }
  return { files, records: out, headers, bad };
}

// ------------------------------------------------------------------ columns, text, time
export function getCol(row, path) {
  if (row == null) return undefined;
  if (Object.prototype.hasOwnProperty.call(row, path)) return row[path];
  const parts = String(path).split(".");
  let cur = [row], many = false;
  for (const p0 of parts) {
    const arr = p0.endsWith("[]"), p = arr ? p0.slice(0, -2) : p0, next = [];
    for (const c of cur) {
      const v = c == null ? undefined : p ? c[p] : c;
      if (arr) { if (Array.isArray(v)) { next.push(...v); many = true; } }
      else if (v !== undefined) next.push(v);
    }
    cur = next;
    if (!cur.length) return undefined;
  }
  return many ? cur : cur[0];
}
export function hasCol(row, path) { return getCol(row, path) !== undefined; }
export function toText(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") return String(v);
  if (Array.isArray(v)) return v.map(toText).filter((x) => x !== "").join("; ");
  return JSON.stringify(v);
}
const NUM = /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/;
export function toNum(v) { if (typeof v === "number") return Number.isFinite(v) ? v : null; const s = toText(v).trim(); return NUM.test(s) ? Number(s) : null; }
export function parseTime(v, format) {
  const s = toText(v).trim();
  if (!s) return null;
  if (format === "date") { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return null; const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]); return Number.isFinite(ms) && new Date(ms).getUTCDate() === +m[3] ? { t: s, ms } : null; }
  if (format === "epoch") { const n = toNum(s); if (n == null) return null; const ms = n > 1e11 ? n : n * 1000; return { t: new Date(ms).toISOString(), ms }; }
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return null;
  const ms = Date.parse(s.replace(" ", "T"));
  return Number.isFinite(ms) ? { t: s.replace(" ", "T"), ms } : null;
}
function passes(row, filter) {
  for (const f of [].concat(filter || [])) {
    const v = toText(getCol(row, f.column));
    if ("equals" in f && v !== String(f.equals)) return false;
    if ("in" in f && !f.in.map(String).includes(v)) return false;
  }
  return true;
}
function stepOf(row, step) {
  if (typeof step === "string") return step;
  const v = toText(getCol(row, step.column));
  return Object.prototype.hasOwnProperty.call(step.map, v) ? step.map[v] : step.default || null;
}
function traceOf(row, trace) {
  if (!trace) return null;
  const v = toText(getCol(row, trace.column)).trim();
  if (!v) return null;
  if (!trace.pattern) return v;
  const m = new RegExp(trace.pattern).exec(v);
  return m ? (m[1] ?? m[0]) : null;
}
const fill = (tpl, row) => String(tpl).replace(/\{([^{}]+)\}/g, (m, c) => toText(getCol(row, c.trim())));
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
// one record -> one event, or a reason why not
export function eventOf(src, rec) {
  const row = rec.row;
  if (src.filter && !passes(row, src.filter)) return { skip: "filtered" };
  const tm = parseTime(getCol(row, src.time.column), src.time.format);
  if (!tm) return { skip: "time" };
  const step = stepOf(row, src.step);
  if (!step) return { skip: "step" };
  const ev = { t: tm.t, ms: tm.ms, trace: traceOf(row, src.trace), step, kind: src.kind };
  if (src.value) { const raw = getCol(row, src.value.column), n = toNum(raw); ev.value = n != null ? n : toText(raw); }
  if (src.shot) {
    const sh = {}; for (const k of ["predicted", "actual", "low", "high"]) if (src.shot[k]) { const n = toNum(getCol(row, src.shot[k])); if (n != null) sh[k] = n; }
    if (sh.predicted == null) return { skip: "shot" };
    ev.shot = sh;
  }
  let label = src.label ? fill(src.label, row) : "";
  if (src.verdict) { const v = toText(getCol(row, src.verdict.column)); if (!v) return { skip: "verdict" }; label = label ? `${label}: ${v}` : v; ev.by = src.verdict.claim_by; }
  if (label) ev.label = cut(label.replace(/\s+/g, " ").trim(), 200);
  ev.feed = src.id; ev.source = rec.src;
  return { ev };
}
// all events of all sources, in time order (ties: source order, then row order). With a sim-clock source the order is
// the sim clock: real-time events are placed through their time.sim join or go to the work log lane (worklog[]).
export const simRun = (feeds) => (feeds.sources || []).some((s) => s.time && s.time.clock === "sim");
export function loadEvents(root, feeds, opt = {}) {
  const R = rootsOf(root, feeds), events = [], worklog = [], counts = {}, sim = simRun(feeds);
  const all = (feeds.sources || []).map((src, si) => {
    const c = (counts[src.id] = { rows: 0, events: 0, worklog: 0, skipped: {} });
    const { records } = readRecords(R, src), list = [];
    for (const rec of records) { c.rows++; const r = eventOf(src, rec); if (r.skip) { if (r.skip !== "filtered") c.skipped[r.skip] = (c.skipped[r.skip] || 0) + 1; continue; } r.ev._k = [si, rec.order]; r.row = rec.row; list.push(r); }
    return [src, list];
  });
  // join indexes over the sim-clock sources: value -> earliest {ms, t}; "" = by trace, else by that column
  const idx = {}, lists = Object.fromEntries(all.map(([s, l]) => [s.id, l]));
  const indexOf = (sid, col) => {
    const k = sid + "|" + (col || ""); if (idx[k]) return idx[k];
    const m = (idx[k] = new Map());
    for (const r of lists[sid] || []) { const v = col ? toText(getCol(r.row, col)).trim() : r.ev.trace == null ? "" : String(r.ev.trace); if (!v) continue; const o = m.get(v); if (!o || r.ev.ms < o.ms) m.set(v, { ms: r.ev.ms, t: r.ev.t }); }
    return m;
  };
  const order = Object.fromEntries((feeds.sources || []).map((s, i) => [s.id, i]));
  const placeOf = (j, r) => {
    if (j.column) return parseTime(getCol(r.row, j.column), j.format);
    const at = j.trace ? (r.ev.trace == null ? null : indexOf(j.trace).get(String(r.ev.trace))) : (() => { const key = traceOf(r.row, j.key); return key == null ? null : indexOf(j.source, j.match).get(key); })();
    return at ? { ...at, after: order[j.trace || j.source] } : null;
  };
  for (const [src, list] of all) {
    const c = counts[src.id];
    for (const r of list) {
      const ev = r.ev;
      if (sim && src.time.clock !== "sim") {
        let at = null;
        for (const j of [].concat(src.time.sim || [])) { at = placeOf(j, r); if (at) break; }
        if (!at) { ev.clock = "real"; ev.lane = "worklog"; delete ev._k; worklog.push(ev); c.worklog++; continue; }
        ev.t_real = ev.t; ev.ms_real = ev.ms; ev.t = at.t; ev.ms = at.ms; ev.clock = "sim";
        if (at.after != null) ev._k = [at.after + 0.5, ev._k[1]]; // same sim time: right after the source it joined to
      } else if (sim) ev.clock = "sim";
      if (opt.from != null && ev.ms < opt.from) continue;
      if (opt.until != null && ev.ms > opt.until) continue;
      events.push(ev); c.events++;
    }
  }
  events.sort((a, b) => a.ms - b.ms || a._k[0] - b._k[0] || (a.ms_real ?? 0) - (b.ms_real ?? 0) || a._k[1] - b._k[1]);
  for (const e of events) delete e._k;
  worklog.sort((a, b) => a.ms - b.ms);
  return { events, worklog, counts, clock: sim ? "sim" : "real" };
}

// ------------------------------------------------------------------ required sources: decided from the run folders
// the columns of a file whose first data row holds a number (a predicted or actual value is a number, not an id)
function colsOfFile(abs) {
  try {
    const st = statSync(abs); if (!st.isFile() || st.size > MAX_FILE) return [];
    const lines = readFileSync(abs, "utf8").split(/\r?\n/).filter((l) => l.trim()).slice(0, 2), num = (v) => v != null && String(v).trim() !== "" && Number.isFinite(Number(v));
    if (/\.(csv|tsv)$/i.test(abs)) { const sep = /\.tsv$/i.test(abs) ? "\t" : ",", h = parseCsv(lines[0] || "", sep)[0]?.cells.map((x) => x.trim()) || [], r = parseCsv(lines[1] || "", sep)[0]?.cells || []; return h.filter((c, i) => num(r[i])); }
    if (/\.(jsonl|ndjson)$/i.test(abs)) { const j = JSON.parse(lines[0] || "null"); return j && typeof j === "object" ? Object.keys(j).filter((k) => num(j[k])) : []; }
  } catch (e) { /* unreadable: no columns */ }
  return [];
}
export function requiredSources(root, feeds) {
  const R = rootsOf(root, feeds), dirs = new Map();
  for (const spec of [...(feeds.sources || []), ...(feeds.tables || [])]) { let fs = []; try { fs = resolveFiles(R, spec.file); } catch (e) { continue; } for (const rel of fs) { const abs = absOf(R, rel), d = dirname(abs); if (!dirs.has(d)) dirs.set(d, rel.replace(/[^/\\]*$/, "").replace(/[/\\]$/, "") || "."); } }
  const out = { shot: null, verdict: null };
  for (const [abs, rel] of dirs) {
    let names = []; try { names = readdirSync(abs, { withFileTypes: true }); } catch (e) { continue; }
    if (!out.shot) {
      let pred = null, act = null;
      for (const e of names) if (e.isFile() && /\.(csv|tsv|jsonl|ndjson)$/i.test(e.name) && !SECRET_FILE.test(e.name)) for (const c of colsOfFile(join(abs, e.name))) { if (!pred && PRED_COLS.test(c)) pred = `${e.name} ${c}`; if (!act && ACT_COLS.test(c)) act = `${e.name} ${c}`; }
      if (pred && act) out.shot = `${rel} has a predicted column (${pred}) and an actual column (${act})`;
    }
    if (!out.verdict) {
      const evalDirs = [...(EVAL_DIR.test(basename(abs)) ? [[abs, rel]] : []), ...names.filter((e) => e.isDirectory() && EVAL_DIR.test(e.name)).map((e) => [join(abs, e.name), rel + "/" + e.name])];
      for (const [d, r] of evalDirs) {
        let js = []; try { js = readdirSync(d).filter((n) => /\.json$/i.test(n) && !SECRET_FILE.test(n)).sort().slice(0, 500); } catch (e) { continue; }
        for (const n of js) { try { const j = JSON.parse(readFileSync(join(d, n), "utf8")); const k = j && typeof j === "object" && !Array.isArray(j) ? Object.keys(j).find((x) => VERDICT_KEYS.test(x)) : null; if (k) { out.verdict = `${r} holds evaluations with a "${k}" field (${n})`; break; } } catch (e) { /* not JSON */ } }
        if (out.verdict) break;
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ the fixed shape of feeds.json
const KEYS = {
  source: ["id", "file", "format", "pattern", "time", "kind", "step", "trace", "filter", "value", "label", "shot", "verdict"],
  table: ["name", "file", "format", "pattern"], query: ["name", "sql"], top: ["schema", "sources", "tables", "queries", "idle_after_s", "watch_roots"],
};
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const colOk = (c) => typeof c === "string" && c.trim() && c.length <= 120;
export function emptyFeeds() { return { schema: "context-anatomy/feeds@1", sources: [], tables: [], queries: [], idle_after_s: 300 }; }
export function checkShape(f, stepIds) {
  const err = [];
  if (!isObj(f)) return ["feeds.json must be an object"];
  for (const k of Object.keys(f)) if (!KEYS.top.includes(k)) err.push(`unknown key ${k}`);
  if (f.schema !== "context-anatomy/feeds@1") err.push('schema must be "context-anatomy/feeds@1"');
  if (!Number.isInteger(f.idle_after_s) || f.idle_after_s < 5 || f.idle_after_s > 86400) err.push("idle_after_s must be an int from 5 to 86400");
  for (const k of ["sources", "tables", "queries"]) if (!Array.isArray(f[k])) err.push(`${k} must be a list`);
  if (f.watch_roots != null) {
    if (!Array.isArray(f.watch_roots)) err.push("watch_roots must be a list of {id, path}");
    else { const wid = new Set(); for (const w of f.watch_roots) { if (!isObj(w) || Object.keys(w).length !== 2 || typeof w.id !== "string" || !/^[a-z][a-z0-9-]{1,39}$/.test(w.id) || typeof w.path !== "string" || !(isAbsolute(w.path) || /^\\\\/.test(w.path))) err.push(`watch root ${w && w.id}: must be {id (a-z 0-9 -, 2 to 40), path (absolute)}`); else if (w.path.split(/[\\/]/).includes("..")) err.push(`watch root ${w.id}: path may not use ".."`); else if (wid.has(w.id)) err.push(`watch root ${w.id}: id used twice`); else wid.add(w.id); } }
  }
  if (err.length) return err;
  const ids = new Set();
  for (const s of f.sources) {
    const at = `source ${s && s.id}`;
    if (!isObj(s)) { err.push("a source must be an object"); continue; }
    for (const k of Object.keys(s)) if (!KEYS.source.includes(k)) err.push(`${at}: unknown key ${k}`);
    if (typeof s.id !== "string" || !/^[a-z][a-z0-9-]{0,39}$/.test(s.id)) err.push(`${at}: id must be a-z 0-9 - (start with a letter, at most 40)`);
    if (ids.has(s.id)) err.push(`${at}: id used twice`); ids.add(s.id);
    if (typeof s.file !== "string" || !s.file.trim()) err.push(`${at}: file is required`);
    if (!FORMATS.includes(s.format)) err.push(`${at}: format must be ${FORMATS.join("|")}`);
    if (s.format === "log") { try { if (!new RegExp(s.pattern).source.includes("(?<")) throw new Error("no named group"); } catch (e) { err.push(`${at}: format log needs pattern, a regex with named groups (${e.message})`); } }
    else if (s.pattern != null) err.push(`${at}: pattern is only for format log`);
    if (!isObj(s.time) || !colOk(s.time.column) || !TIME_FORMATS.includes(s.time.format) || Object.keys(s.time).some((k) => !["column", "format", "clock", "sim"].includes(k))) err.push(`${at}: time must be {column, format: ${TIME_FORMATS.join("|")}, clock?: real|sim, sim?}`);
    else {
      if (s.time.clock != null && !CLOCKS.includes(s.time.clock)) err.push(`${at}: time.clock must be real or sim`);
      const js = s.time.sim == null ? [] : [].concat(s.time.sim);
      if (s.time.sim != null && s.time.clock === "sim") err.push(`${at}: time.sim is the join for a real-time source; a sim-clock source has none`);
      else if (Array.isArray(s.time.sim) && (!js.length || js.length > 4)) err.push(`${at}: time.sim as a list holds 1 to 4 joins`);
      else for (const j of js) {
        const simSrc = (id) => { const t = f.sources.find((x) => x && x.id === id); return !!(t && t.time && t.time.clock === "sim"); };
        const keyOk = (k) => isObj(k) && colOk(k.column) && Object.keys(k).every((x) => ["column", "pattern"].includes(x)) && (k.pattern == null || (() => { try { new RegExp(k.pattern); return true; } catch (e) { return false; } })());
        if (isObj(j) && colOk(j.column) && TIME_FORMATS.includes(j.format) && Object.keys(j).length === 2) continue;
        if (isObj(j) && typeof j.trace === "string" && Object.keys(j).length === 1) { if (!simSrc(j.trace)) err.push(`${at}: time.sim trace names "${j.trace}", which is not a sim-clock source`); else if (!s.trace) err.push(`${at}: time.sim trace needs this source's own trace column`); continue; }
        if (isObj(j) && typeof j.source === "string" && colOk(j.match) && keyOk(j.key) && Object.keys(j).length === 3) { if (!simSrc(j.source)) err.push(`${at}: time.sim source names "${j.source}", which is not a sim-clock source`); continue; }
        err.push(`${at}: each time.sim join is {column, format}, {trace: "<sim source>"} or {source, match, key: {column, pattern?}}`);
      }
    }
    if (!KINDS.includes(s.kind)) err.push(`${at}: kind must be ${KINDS.join("|")}`);
    if (typeof s.step === "string") { if (!stepIds.includes(s.step)) err.push(`${at}: step "${s.step}" is not a step id in story.json`); }
    else if (isObj(s.step) && colOk(s.step.column) && isObj(s.step.map) && Object.keys(s.step).every((k) => ["column", "map", "default"].includes(k))) {
      for (const v of [...Object.values(s.step.map), ...(s.step.default ? [s.step.default] : [])]) if (!stepIds.includes(v)) err.push(`${at}: step map names "${v}", not a step id in story.json`);
      if (!Object.keys(s.step.map).length) err.push(`${at}: step map is empty`);
    } else err.push(`${at}: step must be a step id or {column, map, default?}`);
    if (s.trace != null) { if (!isObj(s.trace) || !colOk(s.trace.column) || !Object.keys(s.trace).every((k) => ["column", "pattern"].includes(k))) err.push(`${at}: trace must be {column, pattern?}`); else if (s.trace.pattern != null) { try { new RegExp(s.trace.pattern); } catch (e) { err.push(`${at}: trace pattern: ${e.message}`); } } }
    if (s.filter != null) for (const x of [].concat(s.filter)) if (!isObj(x) || !colOk(x.column) || !(("equals" in x) !== ("in" in x)) || ("in" in x && !Array.isArray(x.in)) || Object.keys(x).length !== 2) err.push(`${at}: filter must be {column, equals} or {column, in: [..]} (or a list of them)`);
    if (s.value != null && (!isObj(s.value) || !colOk(s.value.column) || Object.keys(s.value).length !== 1)) err.push(`${at}: value must be {column}`);
    if (s.label != null && (typeof s.label !== "string" || s.label.length > 200)) err.push(`${at}: label must be a text template, at most 200 characters`);
    if (s.shot != null) { if (!isObj(s.shot) || !colOk(s.shot.predicted) || Object.keys(s.shot).some((k) => !["predicted", "actual", "low", "high"].includes(k) || !colOk(s.shot[k]))) err.push(`${at}: shot must be {predicted, actual?, low?, high?} (column names)`); }
    if (s.shot != null && s.kind !== "shot") err.push(`${at}: shot needs kind shot`);
    if (s.verdict != null) { if (!isObj(s.verdict) || !colOk(s.verdict.column) || typeof s.verdict.claim_by !== "string" || !s.verdict.claim_by.trim() || Object.keys(s.verdict).length !== 2) err.push(`${at}: verdict must be {column, claim_by}`); if (s.kind !== "verdict") err.push(`${at}: verdict needs kind verdict`); }
    if (s.kind === "verdict" && s.verdict == null) err.push(`${at}: kind verdict needs verdict {column, claim_by}`);
    if (s.kind === "outcome" && s.value == null) err.push(`${at}: kind outcome needs value {column} (the actual value)`);
  }
  const names = new Set();
  for (const t of f.tables) {
    const at = `table ${t && t.name}`;
    if (!isObj(t)) { err.push("a table must be an object"); continue; }
    for (const k of Object.keys(t)) if (!KEYS.table.includes(k)) err.push(`${at}: unknown key ${k}`);
    if (typeof t.name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(t.name) || t.name.toLowerCase() === "events" || /^sqlite_/i.test(t.name)) err.push(`${at}: name must be an SQL name (letters, digits, _), not "events"`);
    if (names.has(String(t.name).toLowerCase())) err.push(`${at}: name used twice`); names.add(String(t.name).toLowerCase());
    if (typeof t.file !== "string" || !t.file.trim()) err.push(`${at}: file is required`);
    if (!FORMATS.includes(t.format)) err.push(`${at}: format must be ${FORMATS.join("|")}`);
    if (t.format === "log") { try { if (!new RegExp(t.pattern).source.includes("(?<")) throw new Error("no named group"); } catch (e) { err.push(`${at}: format log needs pattern with named groups`); } }
  }
  const qn = new Set();
  for (const q of f.queries) {
    if (!isObj(q) || typeof q.name !== "string" || !q.name.trim() || q.name.length > 60 || typeof q.sql !== "string" || Object.keys(q).length !== 2) { err.push("a query must be {name (at most 60), sql}"); continue; }
    if (qn.has(q.name)) err.push(`query ${q.name}: name used twice`); qn.add(q.name);
    const c = checkSql(q.sql); if (!c.ok) err.push(`query ${q.name}: ${c.why}`);
  }
  return err;
}

// ------------------------------------------------------------------ SQL: one SELECT or WITH statement, nothing else
export function checkSql(sql) {
  if (typeof sql !== "string" || !sql.trim()) return { ok: false, why: "The query is empty." };
  if (sql.length > 4000) return { ok: false, why: "The query is longer than 4000 characters." };
  let code = "", i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i], d = sql[i + 1];
    if (c === "-" && d === "-") { while (i < n && sql[i] !== "\n") i++; code += " "; continue; }
    if (c === "/" && d === "*") { const e = sql.indexOf("*/", i + 2); if (e < 0) return { ok: false, why: "A comment /* is not closed." }; i = e + 2; code += " "; continue; }
    if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c; let j = i + 1;
      for (;;) { if (j >= n) return { ok: false, why: `A quote ${c} is not closed.` }; if (sql[j] === close) { if (close !== "]" && sql[j + 1] === close) { j += 2; continue; } break; } j++; }
      code += c === "'" ? "''" : "x"; i = j + 1; continue;
    }
    code += c; i++;
  }
  const body = code.replace(/[\s;]+$/, "");
  if (body.includes(";")) return { ok: false, why: "Only one statement can run here: remove everything after the first ;." };
  const first = (/^\s*([A-Za-z]+)/.exec(body) || [])[1] || "";
  if (!/^(select|with)$/i.test(first)) return { ok: false, why: `Only SELECT or WITH can run here (the data is read-only). This query starts with ${first ? first.toUpperCase() : "something else"}.` };
  return { ok: true, sql: sql.replace(/[\s;]+$/, "") };
}
// an in-memory database of the tables and the events; PRAGMA query_only=ON before any query runs
export function makeDb(DatabaseSync, root0, feeds, events) {
  const root = rootsOf(root0, feeds);
  const db = new DatabaseSync(":memory:");
  const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const put = (name, cols, rows) => {
    db.exec(`CREATE TABLE ${q(name)} (${cols.map(q).join(", ")})`);
    const ins = db.prepare(`INSERT INTO ${q(name)} VALUES (${cols.map(() => "?").join(", ")})`);
    db.exec("BEGIN");
    for (const r of rows) ins.run(...cols.map((c) => { const v = r[c]; if (v == null) return null; if (typeof v === "number") return Number.isFinite(v) ? v : null; const s = toText(v); const nn = NUM.test(s.trim()) && !/^[-+]?0\d/.test(s.trim()) ? Number(s) : null; return nn != null ? nn : s; }));
    db.exec("COMMIT");
  };
  const tables = {};
  for (const t of feeds.tables || []) {
    const { records } = readRecords(root, t), cols = [];
    for (const r of records) for (const k of Object.keys(r.row)) if (!cols.includes(k) && cols.length < 200) cols.push(k);
    cols.push("_source");
    put(t.name, cols, records.map((r) => ({ ...r.row, _source: r.src })));
    tables[t.name] = { columns: cols, rows: records.length };
  }
  put("events", EVENT_COLS, (events || []).map((e) => ({ ...e, value: e.value, predicted: e.shot && e.shot.predicted, actual: e.shot && e.shot.actual, low: e.shot && e.shot.low, high: e.shot && e.shot.high })));
  tables.events = { columns: EVENT_COLS, rows: (events || []).length };
  db.exec("PRAGMA query_only=ON");
  return { db, tables };
}
export function runQuery(db, sql, cap = 500) {
  const c = checkSql(sql);
  if (!c.ok) return { error: c.why, refused: true };
  try {
    const st = db.prepare(c.sql);
    const columns = typeof st.columns === "function" ? st.columns().map((x) => x.name) : null;
    if (typeof st.setReturnArrays === "function") st.setReturnArrays(true);
    const rows = []; let capped = false;
    for (const r of st.iterate()) { if (rows.length >= cap) { capped = true; break; } rows.push((Array.isArray(r) ? r : Object.values(r)).map((v) => (typeof v === "bigint" ? String(v) : v instanceof Uint8Array ? "(bytes)" : v))); }
    return { columns: columns || [], rows, capped, cap };
  } catch (e) {
    const m = String(e.message || e).replace(/^SqliteError:\s*/, "");
    return { error: /readonly/i.test(m) ? "Refused: the data is read-only; only SELECT or WITH can run." : "The query failed: " + m, refused: /readonly/i.test(m) };
  }
}

// ------------------------------------------------------------------ verify: the config against the real files
function sampleOf(list) { return list.length <= 2 * SAMPLE ? list : [...list.slice(0, SAMPLE), ...list.slice(-SAMPLE)]; }
export async function verifyFeeds(build, feeds) {
  const problems = [], notes = [];
  let info; try { info = buildInfo(build); } catch (e) { return { problems: [e.message], notes }; }
  problems.push(...checkShape(feeds, info.stepIds));
  if (problems.length) return { problems, notes };
  const root = rootsOf(info.root, feeds);
  for (const w of feeds.watch_roots || []) { try { if (!statSync(w.path).isDirectory()) throw new Error("not a folder"); readdirSync(w.path); notes.push(`watch root ${w.id}: readable (read-only) ${w.path}`); } catch (e) { problems.push(`watch root ${w.id}: ${w.path} is not a readable folder (${e.code || e.message})`); } }
  if (problems.length) return { problems, notes };
  const colsOf = (spec, recs, headers) => (spec.format === "csv" || spec.format === "tsv") ? (c) => headers.some((h) => h.includes(c)) || recs.some((r) => hasCol(r.row, c)) : (c) => recs.some((r) => hasCol(r.row, c));
  for (const s of feeds.sources) {
    let rr; try { rr = readRecords(root, s); } catch (e) { problems.push(`source ${s.id}: ${e.message}`); continue; }
    if (!rr.files.length) { problems.push(`source ${s.id}: no file matches ${s.file}`); continue; }
    const sample = sampleOf(rr.records), has = colsOf(s, sample, rr.headers);
    const cols = [s.time.column, s.trace && s.trace.column, typeof s.step === "object" && s.step.column, s.value && s.value.column, s.verdict && s.verdict.column,
      ...[].concat(s.filter || []).map((x) => x.column), ...(s.shot ? Object.values(s.shot) : []), ...[...String(s.label || "").matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim())].filter(Boolean);
    for (const c of new Set(cols)) if (!has(c)) problems.push(`source ${s.id}: column "${c}" is not in ${rr.files[0]}${rr.files.length > 1 ? ` (+${rr.files.length - 1} files)` : ""}`);
    if (problems.some((p) => p.startsWith(`source ${s.id}:`))) continue;
    const kept = sample.filter((r) => !s.filter || passes(r.row, s.filter));
    for (const r of kept) if (!parseTime(getCol(r.row, s.time.column), s.time.format)) { problems.push(`source ${s.id}: time "${toText(getCol(r.row, s.time.column)).slice(0, 30)}" at ${r.src} does not parse as ${s.time.format}`); break; }
    if (s.shot) for (const r of kept) if (toNum(getCol(r.row, s.shot.predicted)) == null) { problems.push(`source ${s.id}: shot predicted "${toText(getCol(r.row, s.shot.predicted)).slice(0, 20)}" at ${r.src} is not a number`); break; }
    let ev = 0; const sk = {};
    for (const r of rr.records) { const x = eventOf(s, r); if (x.ev) ev++; else if (x.skip !== "filtered") sk[x.skip] = (sk[x.skip] || 0) + 1; }
    if (!ev) problems.push(`source ${s.id}: zero parseable rows in ${rr.files.length} file(s)`);
    notes.push(`source ${s.id}: ${rr.files.length} file(s), ${rr.records.length} rows, ${ev} events${Object.keys(sk).length ? ", skipped " + Object.entries(sk).map(([k, v]) => `${v} (${k})`).join(", ") : ""}${rr.bad.length ? `, ${rr.bad.length} unreadable` : ""}`);
  }
  for (const t of feeds.tables) {
    let rr; try { rr = readRecords(root, t); } catch (e) { problems.push(`table ${t.name}: ${e.message}`); continue; }
    if (!rr.files.length) problems.push(`table ${t.name}: no file matches ${t.file}`);
    else if (!rr.records.length) problems.push(`table ${t.name}: zero rows`);
    else notes.push(`table ${t.name}: ${rr.files.length} file(s), ${rr.records.length} rows`);
  }
  if (!problems.length) {
    const need = requiredSources(root, feeds), S2 = feeds.sources;
    if (need.shot && !(S2.some((x) => x.kind === "shot" && x.shot) && (S2.some((x) => x.kind === "shot" && x.shot && x.shot.actual) || S2.some((x) => x.kind === "outcome")))) problems.push(`a shot source is required: ${need.shot}. Add a source of kind shot (shot.predicted) and its outcome (shot.actual or a source of kind outcome); on a simulated-date run give them time.clock sim`);
    if (need.verdict && !S2.some((x) => x.kind === "verdict")) problems.push(`a verdict source is required: ${need.verdict}. Add a source of kind verdict with verdict {column, claim_by}`);
    if (need.shot) notes.push("required: shot (" + need.shot + ")"); if (need.verdict) notes.push("required: verdict (" + need.verdict + ")");
    if (!problems.length) { const L = loadEvents(root, feeds); notes.push(`clock: ${L.clock}; ${L.events.length} events on the clock${L.worklog.length ? `, ${L.worklog.length} in the work log lane (real time, no join)` : ""}`); }
  }
  if (!problems.length && feeds.queries.length) {
    const { DatabaseSync } = await sqlite();
    const { events } = loadEvents(root, feeds);
    const { db } = makeDb(DatabaseSync, root, feeds, events);
    for (const q of feeds.queries) { const r = runQuery(db, q.sql); if (r.error) problems.push(`query ${q.name}: ${r.error}`); else notes.push(`query ${q.name}: ${r.rows.length}${r.capped ? "+ (capped)" : ""} rows`); }
    db.close();
  }
  return { problems, notes };
}

// ------------------------------------------------------------------ commands
function arg(argv, flag) { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null; }
export function readFeeds(build) {
  const p = join(build, "live", "feeds.json");
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
}
function objectsFrom(argv) {
  const j = arg(argv, "--json"), f = arg(argv, "--from");
  if (!j && !f) throw new Error("give --json '<object>' or --from <file.json>");
  const v = JSON.parse(j != null ? j : readFileSync(resolve(f), "utf8"));
  return Array.isArray(v) ? v : [v];
}
async function save(build, feeds, what) {
  const { problems, notes } = await verifyFeeds(build, feeds);
  if (problems.length) {
    log(build, `feeds.mjs ${what}`, "refused: " + problems.slice(0, 3).join("; "));
    console.error("refused (feeds.json not changed):\n  - " + problems.join("\n  - ")); return 1;
  }
  mkdirSync(join(build, "live"), { recursive: true });
  const tmp = join(build, "live", "feeds.json.tmp");
  writeFileSync(tmp, JSON.stringify(feeds, null, 2) + "\n"); renameSync(tmp, join(build, "live", "feeds.json"));
  const led = readLedger(build); led.feeds_ok = true; writeLedger(build, led);
  log(build, `feeds.mjs ${what}`, `ok ${feeds.sources.length} sources, ${feeds.tables.length} tables, ${feeds.queries.length} queries`);
  for (const n of notes) console.log(n);
  console.log(`feeds.json: ok (${feeds.sources.length} sources, ${feeds.tables.length} tables, ${feeds.queries.length} queries)`);
  return 0;
}
async function main(argv) {
  const [cmd, a1] = argv;
  if (!nodeOk()) { console.error(NODE_MSG); process.exit(6); }
  const CMDS = ["add-source", "add-table", "add-query", "watch-root", "remove", "idle", "list", "verify"];
  if (!CMDS.includes(cmd) || !a1) { console.error("usage: node feeds.mjs " + CMDS.join("|") + " <build> ... (see the header)"); process.exit(2); }
  const build = resolve(a1);
  let info;
  try { info = buildInfo(build); } catch (e) { console.error("error: " + e.message); process.exit(2); }
  if (info.b.stage !== "verified") { console.error(`refused: live mode starts from a verified build; this one is at stage ${info.b.stage}. Stop reason: not-verified.`); log(build, `feeds.mjs ${cmd}`, "refused: not-verified"); process.exit(1); }
  const feeds = readFeeds(build) || emptyFeeds();
  try {
    if (cmd === "list") { console.log(JSON.stringify(feeds, null, 2)); return; }
    if (cmd === "verify") {
      const { problems, notes } = await verifyFeeds(build, feeds);
      if (!readFeeds(build)) problems.unshift("no live/feeds.json yet: add sources with add-source");
      const led = readLedger(build); led.feeds_ok = !problems.length; writeLedger(build, led);
      log(build, "feeds.mjs verify", problems.length ? "fail: " + problems[0] : `ok ${notes.length} checked`);
      for (const n of notes) console.log(n);
      if (problems.length) { console.error("feeds: fail (stop reason feed-invalid)\n  - " + problems.join("\n  - ")); process.exit(1); }
      console.log("feeds: pass"); return;
    }
    if (cmd === "add-source" || cmd === "add-table") {
      const key = cmd === "add-source" ? "sources" : "tables", idk = cmd === "add-source" ? "id" : "name";
      for (const o of objectsFrom(argv)) { const i = feeds[key].findIndex((x) => x[idk] === o[idk]); if (i >= 0) feeds[key][i] = o; else feeds[key].push(o); }
      process.exit(await save(build, feeds, cmd));
    }
    if (cmd === "add-query") {
      const name = arg(argv, "--name"), sql = arg(argv, "--sql");
      if (!name || !sql) { console.error('usage: add-query <build> --name "<label>" --sql "<SELECT ...>"'); process.exit(2); }
      const i = feeds.queries.findIndex((q) => q.name === name); if (i >= 0) feeds.queries[i] = { name, sql }; else feeds.queries.push({ name, sql });
      process.exit(await save(build, feeds, cmd));
    }
    if (cmd === "watch-root") {
      const id = arg(argv, "--id"), path = arg(argv, "--path");
      if (!id || !path) { console.error("usage: watch-root <build> --id <id> --path <absolute folder>"); process.exit(2); }
      const w = feeds.watch_roots || (feeds.watch_roots = []), i = w.findIndex((x) => x.id === id); if (i >= 0) w[i] = { id, path }; else w.push({ id, path });
      process.exit(await save(build, feeds, `watch-root ${id}`));
    }
    if (cmd === "remove" && arg(argv, "--watch-root")) {
      const v = arg(argv, "--watch-root"), n = (feeds.watch_roots || []).length; feeds.watch_roots = (feeds.watch_roots || []).filter((x) => x.id !== v);
      if (feeds.watch_roots.length === n) { console.error(`refused: no watch root named ${v}`); process.exit(1); }
      if (!feeds.watch_roots.length) delete feeds.watch_roots;
      process.exit(await save(build, feeds, `remove watch root ${v}`));
    }
    if (cmd === "remove") {
      const [key, idk, v] = arg(argv, "--source") ? ["sources", "id", arg(argv, "--source")] : arg(argv, "--table") ? ["tables", "name", arg(argv, "--table")] : ["queries", "name", arg(argv, "--query")];
      if (!v) { console.error("usage: remove <build> --source <id> | --table <name> | --query <name>"); process.exit(2); }
      const n = feeds[key].length; feeds[key] = feeds[key].filter((x) => x[idk] !== v);
      if (feeds[key].length === n) { console.error(`refused: no ${key.slice(0, -1)} named ${v}`); process.exit(1); }
      process.exit(await save(build, feeds, `remove ${v}`));
    }
    if (cmd === "idle") {
      const s = Number(argv[2]); feeds.idle_after_s = Number.isInteger(s) ? s : NaN;
      process.exit(await save(build, feeds, `idle ${argv[2]}`));
    }
  } catch (e) { console.error("error: " + e.message); log(build, `feeds.mjs ${cmd}`, "error: " + e.message); process.exit(1); }
}
const isMain = () => { try { return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase(); } catch (e) { return false; } };
if (isMain()) main(process.argv.slice(2));
