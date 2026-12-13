#!/usr/bin/env node
// context-anatomy: serve.mjs. LIVE MODE. Serves one verified build's index.html with the live layer (live.js, live.css,
// the feeds config) injected AT RESPONSE TIME: the file on disk is never written, so its hash stays the same. Runs only
// while this command runs (no background task). Reads files only, inside the build's root folder and the read-only
// watch roots of live/feeds.json (it never writes there), as live/feeds.json says. A run with a sim-clock source is
// ordered and replayed on the sim clock; real-time events without a join go to the card's work log lane (sent once in
// the page config, new ones as "event: worklog"), never onto the clock and never dropped.
//
//   node serve.mjs <build> [--port N] [--lan] [--replay] [--speed N] [--from <ISO>] [--until <ISO>]
//
//   default      watch: polls the feed files (size and mtime) every 2 s and sends only new rows as events; a page that
//                connects first gets the last 200 events as its backlog.
//   --replay     sends every event of the files in time order on a replay clock: the wait between two events is
//                their time gap divided by --speed (default 60), never longer than 5 s. --from / --until cut the window.
//   --port N     default 8787; 0 = any free port. The bound URLs are printed as "LISTEN <url>".
//   --lan        also binds this machine's LAN IPv4 addresses (phone on the same Wi-Fi). A random token is made with
//                crypto.randomBytes, printed ONCE on the console with the LAN URLs, kept in memory only (never in a file
//                or LOG.md). Every request needs it: ?t=<token> once (it becomes an HttpOnly cookie), else 401.
//                Without --lan only 127.0.0.1 is bound and no token is needed.
//   Routes: GET / (the page), GET /events (Server-Sent Events), POST /query {sql} (one SELECT or WITH statement over
//   an in-memory node:sqlite copy of the tables and events; PRAGMA query_only=ON; at most 500 rows; 10 s limit).
//   Stop: Ctrl+C, or the line "stop" on stdin. One LOG.md line on start and one on stop; requests go to live/serve.log.
// Exit codes: 0 stopped cleanly; 1 refused (not-verified, feed-invalid, no-events in a replay, port in use);
// 2 usage; 6 Node below 22.5 (node-too-old-live).
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { absOf, buildInfo, checkShape, eventOf, loadEvents, localIso, log, NODE_MSG, nodeOk, readFeeds, readRecords, resolveFiles, rootsOf, simRun } from "./feeds.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), SKILL = resolve(HERE, "..");
const GAP_CAP_MS = 5000, POLL_MS = 2000, BACKLOG = 200, RING = 2000, QUERY_MS = 10000;

function arg(argv, flag, d = null) { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; }
export function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) for (const a of list || []) if ((a.family === "IPv4" || a.family === 4) && !a.internal) out.push(a.address);
  return [...new Set(out)];
}
const sha = (s) => createHash("sha256").update(String(s)).digest();
// the page: index.html as it is on disk, with the live layer between <!--CA:LIVE--> markers
export function injectLive(html, cfg, css, js) {
  const h = html.indexOf("</head>"), b = html.lastIndexOf("</body>");
  if (h < 0 || b < 0 || b < h) throw new Error("index.html has no </head> or </body>");
  const conf = JSON.stringify(cfg).replace(/</g, "\\u003c");
  const head = `<!--CA:LIVE--><style id="ca-live-css">${css.replace(/<\/style/gi, "<\\/style")}</style><!--/CA:LIVE-->`;
  const tail = `<!--CA:LIVE--><script id="ca-live-config" type="application/json">${conf}</script><script id="ca-live-js">${js.replace(/<\/script/gi, "<\\/script")}</script><!--/CA:LIVE-->`;
  return html.slice(0, h) + head + html.slice(h, b) + tail + html.slice(b);
}
export const stripLive = (html) => html.replace(/<!--CA:LIVE-->[\s\S]*?<!--\/CA:LIVE-->/g, "");

async function main(argv) {
  if (!nodeOk()) { console.error(NODE_MSG); process.exit(6); }
  if (!argv[0] || argv[0].startsWith("--")) { console.error("usage: node serve.mjs <build> [--port N] [--lan] [--replay] [--speed N] [--from <ISO>] [--until <ISO>]"); process.exit(2); }
  const build = resolve(argv[0]);
  let info; try { info = buildInfo(build); } catch (e) { console.error("error: " + e.message); process.exit(2); }
  const LIVE = join(build, "live"); mkdirSync(LIVE, { recursive: true });
  const slog = (line) => { try { appendFileSync(join(LIVE, "serve.log"), `${localIso()} ${line}\n`); } catch (e) { /* read-only */ } };
  const refuse = (reason, msg) => { console.error(`refused: ${msg} Stop reason: ${reason}.`); log(build, "serve.mjs start", "refused: " + reason); process.exit(1); };
  if (info.b.stage !== "verified") refuse("not-verified", `live mode starts from a verified build; this one is at stage ${info.b.stage}.`);
  const feeds = readFeeds(build);
  if (!feeds) refuse("feed-invalid", "no live/feeds.json: write it with feeds.mjs.");
  const shape = checkShape(feeds, info.stepIds);
  if (shape.length) refuse("feed-invalid", "live/feeds.json does not fit its format: " + shape[0] + ". Run feeds.mjs verify.");
  const replay = argv.includes("--replay"), lan = argv.includes("--lan");
  const speed = Number(arg(argv, "--speed", "60")), port = Number(arg(argv, "--port", "8787"));
  if (!(speed > 0) || !Number.isInteger(port) || port < 0 || port > 65535) { console.error("--speed must be > 0 and --port an int 0-65535"); process.exit(2); }
  const tArg = (f) => { const v = arg(argv, f); if (v == null) return null; const ms = Date.parse(v); if (!Number.isFinite(ms)) { console.error(`${f} must be an ISO date or time`); process.exit(2); } return ms; };
  const range = { from: tArg("--from"), until: tArg("--until") };
  const root = rootsOf(info.root, feeds); // the build's root plus the read-only watch roots
  let all;
  try { all = loadEvents(root, feeds, range); } catch (e) { refuse("feed-invalid", e.message + "."); }
  if (replay && !all.events.length) refuse("no-events", "the feed files give zero events in this window.");
  const css = readFileSync(join(SKILL, "assets", "runtime", "live.css"), "utf8"), js = readFileSync(join(SKILL, "assets", "runtime", "live.js"), "utf8");
  const TOKEN = lan ? randomBytes(24).toString("base64url") : null;
  const stepOfSource = (s) => (typeof s.step === "string" ? [s.step] : [...new Set([...Object.values(s.step.map), ...(s.step.default ? [s.step.default] : [])])]);
  const cfg = {
    mode: replay ? "replay" : "watch", speed: replay ? speed : null, idle_after_s: feeds.idle_after_s, total: replay ? all.events.length : null,
    sources: feeds.sources.map((s) => ({ id: s.id, kind: s.kind, steps: stepOfSource(s), claim_by: s.verdict ? s.verdict.claim_by : null, shot: !!s.shot })),
    queries: feeds.queries, tables: ["events", ...feeds.tables.map((t) => t.name)],
    clock: all.clock, worklog: { n: all.worklog.length, items: all.worklog.slice(-200) },
  };

  // ------------------------------------------------------------------ the query worker (its own thread: a slow query can be stopped)
  let worker = null, wReady = null, qid = 0, dirty = false;
  const pending = new Map();
  const WORKER = `const { parentPort, workerData } = require("node:worker_threads");
(async () => {
  const F = await import(workerData.feedsUrl); F.quietSqlite(process);
  const { DatabaseSync } = await import("node:sqlite");
  let db = null;
  const load = () => { if (db) db.close(); const feeds = JSON.parse(require("node:fs").readFileSync(workerData.feedsPath, "utf8")); const { events } = F.loadEvents(workerData.root, feeds, workerData.range); db = F.makeDb(DatabaseSync, workerData.root, feeds, events).db; };
  parentPort.on("message", (m) => { try { if (m.reload || !db) load(); parentPort.postMessage({ id: m.id, ...F.runQuery(db, m.sql) }); } catch (e) { parentPort.postMessage({ id: m.id, error: "The data could not be loaded: " + String(e.message || e).slice(0, 200) }); } });
  parentPort.postMessage({ ready: true });
})();`;
  function startWorker() {
    worker = new Worker(WORKER, { eval: true, workerData: { feedsUrl: pathToFileURL(join(HERE, "feeds.mjs")).href, feedsPath: join(LIVE, "feeds.json"), root, range }, stderr: true });
    worker.stderr.on("data", (d) => { const s = String(d); if (!/ExperimentalWarning|trace-warnings/.test(s)) process.stderr.write(s); });
    wReady = new Promise((ok) => worker.once("message", ok));
    worker.on("message", (m) => { if (m.id != null && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.timer); const { id, ...r } = m; p.done(r); } });
    worker.on("error", (e) => { for (const [, p] of pending) { clearTimeout(p.timer); p.done({ error: "The query engine stopped: " + e.message }); } pending.clear(); worker = null; });
  }
  async function query(sql) {
    if (!worker) startWorker();
    await wReady;
    const id = ++qid, reload = dirty; dirty = false;
    return new Promise((done) => {
      const timer = setTimeout(() => { pending.delete(id); const w = worker; worker = null; w.terminate(); done({ error: `The query ran longer than ${QUERY_MS / 1000} s and was stopped. Add a WHERE or a LIMIT.` }); }, QUERY_MS);
      pending.set(id, { done, timer });
      worker.postMessage({ id, sql, reload });
    });
  }

  // ------------------------------------------------------------------ events: watch (poll the files) or replay (per page)
  let seq = 0, sent = 0;
  const ring = [], clients = new Set();
  const keyOf = (e) => `${e.feed}|${e.source}|${e.t}|${e.label || ""}|${e.value ?? ""}`;
  const known = new Set();
  if (!replay) for (const e of all.events) { known.add(keyOf(e)); ring.push({ id: ++seq, ev: e }); if (ring.length > RING) ring.shift(); }
  for (const e of all.worklog) known.add("w|" + keyOf(e));
  const sse = (res, id, ev, extra) => { res.write(`id: ${id}\ndata: ${JSON.stringify(extra ? { ...ev, ...extra } : ev)}\n\n`); sent++; };
  const stamps = new Map();
  function stampOf(spec) { const parts = []; for (const rel of resolveFiles(root, spec.file)) { try { const st = statSync(absOf(root, rel)); parts.push(`${rel}:${st.size}:${st.mtimeMs}`); } catch (e) { /* gone */ } } return parts.join("|"); }
  for (const s of [...feeds.sources, ...feeds.tables]) { try { stamps.set(s, stampOf(s)); } catch (e) { stamps.set(s, ""); } }
  function poll() {
    const fresh = [];
    for (const s of feeds.tables) { let st = ""; try { st = stampOf(s); } catch (e) { /* unreadable now */ } if (st !== stamps.get(s)) { stamps.set(s, st); dirty = true; } }
    if (simRun(feeds)) {
      // a sim-clock run: real-time events are placed through their joins, so the whole set is read again
      let changed = false; for (const s of feeds.sources) { let st = ""; try { st = stampOf(s); } catch (e) { continue; } if (st !== stamps.get(s)) { stamps.set(s, st); changed = true; } }
      if (!changed) return;
      dirty = true;
      let L; try { L = loadEvents(root, feeds, range); } catch (e) { slog(`poll: ${e.message}`); return; }
      for (const e of L.events) { const k = keyOf(e); if (known.has(k)) continue; known.add(k); const item = { id: ++seq, ev: e }; ring.push(item); if (ring.length > RING) ring.shift(); for (const c of clients) sse(c, item.id, e); }
      for (const e of L.worklog) { const k = "w|" + keyOf(e); if (known.has(k)) continue; known.add(k); for (const c of clients) c.write(`event: worklog\ndata: ${JSON.stringify(e)}\n\n`); }
      return;
    }
    feeds.sources.forEach((s, si) => {
      let st = ""; try { st = stampOf(s); } catch (e) { return; }
      if (st === stamps.get(s)) return;
      stamps.set(s, st); dirty = true;
      let recs; try { recs = readRecords(root, s).records; } catch (e) { slog(`poll ${s.id}: ${e.message}`); return; }
      for (const r of recs) { const x = eventOf(s, r); if (!x.ev) continue; if (range.from != null && x.ev.ms < range.from) continue; if (range.until != null && x.ev.ms > range.until) continue; const k = keyOf(x.ev); if (known.has(k)) continue; known.add(k); x.ev._k = [si, r.order]; fresh.push(x.ev); }
    });
    fresh.sort((a, b) => a.ms - b.ms || a._k[0] - b._k[0] || a._k[1] - b._k[1]);
    for (const e of fresh) { delete e._k; const item = { id: ++seq, ev: e }; ring.push(item); if (ring.length > RING) ring.shift(); for (const c of clients) sse(c, item.id, e); }
    if (fresh.length) slog(`poll: ${fresh.length} new events`);
  }
  const pollTimer = replay ? null : setInterval(poll, POLL_MS);
  function openEvents(req, res) {
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 2000\n\n");
    const last = Number(req.headers["last-event-id"]);
    const ka = setInterval(() => res.write(": keep-alive\n\n"), 15000);
    let stop = false; req.on("close", () => { stop = true; clearInterval(ka); clients.delete(res); });
    if (!replay) {
      const back = Number.isFinite(last) ? ring.filter((x) => x.id > last) : ring.slice(-BACKLOG);
      res.write(`event: hello\ndata: ${JSON.stringify({ mode: "watch", backlog: back.length })}\n\n`);
      for (const x of back) sse(res, x.id, x.ev, Number.isFinite(last) ? null : { backlog: true });
      res.write(`event: ready\ndata: {}\n\n`);
      clients.add(res); return;
    }
    const E = all.events;
    let i = Number.isFinite(last) ? Math.max(0, Math.min(E.length, last)) : 0;
    res.write(`event: hello\ndata: ${JSON.stringify({ mode: "replay", total: E.length, speed, from: i })}\n\n`);
    res.write(`event: ready\ndata: {}\n\n`);
    const step = () => {
      if (stop) return;
      let burst = 0;
      while (i < E.length && !stop) {
        sse(res, i + 1, E[i]); i++;
        if (i >= E.length) break;
        const wait = Math.min(GAP_CAP_MS, Math.max(0, (E[i].ms - E[i - 1].ms) / speed));
        if (wait >= 4) { setTimeout(step, wait); return; }
        if (++burst >= 400) { setImmediate(step); return; }
      }
      if (i >= E.length && !stop) res.write(`event: end\ndata: ${JSON.stringify({ total: E.length })}\n\n`);
    };
    setTimeout(step, 50);
  }

  // ------------------------------------------------------------------ the server: one per bound address, same port
  const addrs = lan ? ["127.0.0.1", ...lanAddresses()] : ["127.0.0.1"];
  if (lan && addrs.length === 1) console.log("note: no LAN IPv4 address found; only 127.0.0.1 is bound (the token is still required).");
  let boundPort = port, requests = 0;
  const hosts = new Set();
  const cookieOk = (req) => { const m = /(?:^|;\s*)ca_t=([^;]+)/.exec(req.headers.cookie || ""); return !!m && same(m[1]); };
  const same = (t) => timingSafeEqual(sha(t), sha(TOKEN));
  async function handle(req, res) {
    requests++;
    const url = new URL(req.url, "http://x");
    const done = (code, type, body, headers = {}) => { res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...headers }); res.end(body); slog(`${req.method} ${url.pathname} ${code}`); };
    if (!hosts.has(String(req.headers.host || "").toLowerCase())) return done(421, "text/plain", "wrong host");
    let setCookie = {};
    if (TOKEN) {
      const qt = url.searchParams.get("t");
      if (qt != null && same(qt)) {
        setCookie = { "Set-Cookie": `ca_t=${TOKEN}; HttpOnly; SameSite=Strict; Path=/` };
        if (req.method === "GET" && url.pathname === "/") return done(302, "text/plain", "", { ...setCookie, Location: "/" });
      } else if (!cookieOk(req)) return done(401, "text/plain; charset=utf-8", "401: this live page needs its token. Open the URL with ?t=<token> that serve.mjs printed.");
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      if (req.method !== "GET") return done(405, "text/plain", "method not allowed");
      let html; try { html = injectLive(readFileSync(join(build, "index.html"), "utf8"), cfg, css, js); } catch (e) { return done(500, "text/plain", "index.html: " + e.message); }
      return done(200, "text/html; charset=utf-8", html, setCookie);
    }
    if (url.pathname === "/events") { if (req.method !== "GET") return done(405, "text/plain", "method not allowed"); slog(`GET /events 200`); return openEvents(req, res); }
    if (url.pathname === "/query") {
      if (req.method !== "POST") return done(405, "text/plain", "method not allowed");
      let body = ""; let big = false;
      req.on("data", (d) => { body += d; if (body.length > 16384) { big = true; req.destroy(); } });
      req.on("end", async () => {
        if (big) return;
        let sql = ""; try { sql = JSON.parse(body).sql; } catch (e) { return done(400, "application/json", JSON.stringify({ error: "Send JSON {\"sql\": \"SELECT ...\"}." })); }
        const r = await query(String(sql || ""));
        done(r.error ? 400 : 200, "application/json; charset=utf-8", JSON.stringify(r), setCookie);
      });
      return;
    }
    return done(404, "text/plain", "not found");
  }
  const servers = [];
  for (const a of addrs) {
    const srv = createServer((req, res) => { handle(req, res).catch((e) => { try { res.writeHead(500); res.end("error"); } catch (x) { /* closed */ } slog("error " + e.message); }); });
    try {
      await new Promise((ok, bad) => { srv.once("error", bad); srv.listen(boundPort, a, ok); });
    } catch (e) {
      for (const s of servers) s.close();
      refuse("port-in-use", `cannot listen on ${a}:${boundPort} (${e.code || e.message}): pass another --port.`);
    }
    boundPort = srv.address().port; servers.push(srv);
    hosts.add(`${a}:${boundPort}`); if (a === "127.0.0.1") hosts.add(`localhost:${boundPort}`);
  }
  for (const a of addrs) console.log(`LISTEN http://${a}:${boundPort}/`);
  if (TOKEN) {
    console.log("Token (shown once, kept in memory only). Open one of these on the phone or the laptop:");
    for (const a of addrs) console.log(`  http://${a}:${boundPort}/?t=${TOKEN}`);
  }
  console.log(`MODE ${cfg.mode}${replay ? ` speed ${speed}, ${all.events.length} events` : `, ${all.events.length} events already in the files`}. Stop with Ctrl+C.`);
  log(build, `serve.mjs started (${cfg.mode}, ${lan ? "lan + 127.0.0.1" : "127.0.0.1"}, port ${boundPort})`, `ok ${all.events.length} events`);
  slog(`start ${cfg.mode} port ${boundPort} ${lan ? "lan" : "local"}`);
  let stopping = false;
  const stop = (why) => {
    if (stopping) return; stopping = true;
    if (pollTimer) clearInterval(pollTimer);
    for (const c of clients) { try { c.end(); } catch (e) { /* gone */ } }
    for (const s of servers) { s.closeAllConnections && s.closeAllConnections(); s.close(); }
    if (worker) worker.terminate();
    log(build, `serve.mjs stopped (${why})`, `ok ${requests} requests, ${sent} events sent`);
    slog(`stop ${why}`);
    setTimeout(() => process.exit(0), 100);
  };
  process.on("SIGINT", () => stop("Ctrl+C")); process.on("SIGTERM", () => stop("SIGTERM"));
  if (!process.stdin.isTTY) { process.stdin.setEncoding("utf8"); let buf = ""; process.stdin.on("data", (d) => { buf += d; if (/(^|\n)stop\r?\n/.test(buf)) stop("stop on stdin"); }); process.stdin.on("error", () => {}); }
}
const isMain = () => { try { return fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase(); } catch (e) { return false; } };
if (isMain()) main(process.argv.slice(2));
