#!/usr/bin/env node
// context-anatomy: check_live.mjs <build> [--from <ISO>] [--until <ISO>]. LIVE MODE check. Runs serve.mjs in replay at
// high speed on a free port, drives the live page in headless Chrome with the vendored drive.mjs (1366x768 and
// 390x844), talks to the server directly for the security checks, and writes live/checks.json (one result per id:
// pass | fail | not-run | n/a) and shots/live-*.png. It counts its runs in live/live.json (attempts per id; at most 4
// runs per id; the same first failed assertion twice in a row for one id trips the breaker: last_error "breaker: <id>"
// and the script refuses to run again). It never writes index.html, build.json, facts.json or story.json.
// Ids: live-feeds-valid, live-marker-moves, live-beam-lands, live-card-trace, live-no-forced-culprit, live-waiting-state,
// live-query-select, live-query-write-refused, live-local-only, live-lan-token, live-phone-layout, live-console-clean,
// live-static-unchanged.
// n/a is allowed only for: live-local-only and live-lan-token (this machine has no non-loopback IPv4 address; the reason
// is written), live-beam-lands (feeds.json has no shot source AND the run files need none), live-no-forced-culprit (no
// verdict and no finished trace without one in the files, AND the run files need no verdict source). What the run
// files need is decided by feeds.mjs requiredSources (see its header): predicted + actual columns make a landed beam
// required; an evaluations folder with a class/verdict field makes a verdict claim on the page required (it is then
// checked on that claim, and passes without a no-verdict trace). live-feeds-valid also re-reads every watch root
// (read-only) and live-card-trace checks the work log lane count of a sim-clock run. Stop reasons in last_error: node-too-old-live, not-verified, no-events, "<id>: <assertion>",
// "breaker: <id>". The token of the --lan test is never written to any file.
// Exit 0 every id pass (or allowed n/a), 1 a fail or a refusal, 2 usage, 3 no browser, 6 Node below 22.5.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { buildInfo, loadEvents, localIso, log, NODE_MSG, nodeOk, readFeeds, readLedger, requiredSources, resolveFiles, rootsOf, verifyFeeds, writeLedger } from "./feeds.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), DRIVE = join(HERE, "vendor", "drive.mjs"), SERVE = join(HERE, "serve.mjs");
export const IDS = ["live-feeds-valid", "live-marker-moves", "live-beam-lands", "live-card-trace", "live-no-forced-culprit", "live-waiting-state", "live-query-select", "live-query-write-refused", "live-local-only", "live-lan-token", "live-phone-layout", "live-console-clean", "live-static-unchanged"];
const NA_OK = ["live-local-only", "live-lan-token", "live-beam-lands", "live-no-forced-culprit"];
const MAX_RUNS = 4;
const sha = (b) => createHash("sha256").update(b).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function arg(argv, f) { const i = argv.indexOf(f); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null; }
function lanAddresses() { return import("./serve.mjs").then((m) => m.lanAddresses()); }

// ------------------------------------------------------------------ http helpers (node side)
function http(url, { method = "GET", body = null, headers = {} } = {}) {
  return new Promise((ok) => {
    const u = new URL(url);
    const req = request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: { ...headers, ...(body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {}) }, timeout: 15000 }, (res) => {
      let data = ""; res.setEncoding("utf8");
      if (/event-stream/.test(res.headers["content-type"] || "")) { res.destroy(); return ok({ status: res.statusCode, headers: res.headers, body: "" }); }
      res.on("data", (d) => (data += d)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (e) => ok({ status: null, error: e.code || e.message }));
    if (body) req.write(body);
    req.end();
  });
}
function startServe(build, extra) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, [SERVE, build, "--replay", "--speed", "1000000000", "--port", "0", ...extra], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    const t0 = Date.now();
    const tick = setInterval(() => {
      if (/^MODE /m.test(out)) { clearInterval(tick); ok({ p, out, port: +(/LISTEN http:\/\/[^:]+:(\d+)\//.exec(out) || [])[1], token: (/\?t=(\S+)/.exec(out) || [])[1] || null, stop: () => new Promise((d) => { p.once("exit", d); try { p.stdin.write("stop\n"); } catch (e) { p.kill(); } setTimeout(() => p.kill(), 4000); }) }); }
      else if (p.exitCode != null || Date.now() - t0 > 60000) { clearInterval(tick); p.kill(); ok({ p: null, err: (err || out).trim().split("\n").slice(-2).join(" ") || "serve.mjs did not start" }); }
    }, 50);
  });
}

// ------------------------------------------------------------------ what the files say the page must show
const dec = (n) => { const s = String(n), i = s.indexOf("."); return i < 0 || /e/i.test(s) ? 0 : s.length - i - 1; };
function missOf(shot, outcome) {
  const sh = shot.shot, act = typeof outcome.value === "number" ? outcome.value : sh.actual;
  if (typeof act !== "number") return null;
  const has = typeof sh.low === "number" && typeof sh.high === "number";
  return { text: Math.abs(act - sh.predicted).toFixed(Math.min(6, Math.max(dec(sh.predicted), dec(act)))), range: has ? (act >= sh.low && act <= sh.high ? "inside" : "outside") : "none" };
}
function expect(events, feeds) {
  const tr = new Map();
  events.forEach((e, i) => {
    if (e.trace == null) return;
    const id = String(e.trace), t = tr.get(id) || { id, n: 0, sources: [], shot: null, outcome: null, verdict: null, finished: false, at: 0 };
    t.n++; t.sources.push(e.source); t.at = i;
    if (e.kind === "shot" && e.shot) t.shot = e;
    if (e.kind === "outcome") { t.outcome = e; t.finished = true; t.landAt = i; }
    if (e.kind === "end") t.finished = true;
    if (e.kind === "verdict") t.verdict = e;
    tr.set(id, t);
  });
  const all = [...tr.values()];
  const landed = all.filter((t) => t.shot && t.outcome && missOf(t.shot, t.outcome)).sort((a, b) => a.landAt - b.landAt);
  const beams = Object.fromEntries(landed.slice(-40).map((t) => [t.id, missOf(t.shot, t.outcome)]));
  const noVerdict = all.filter((t) => t.finished && !t.verdict).sort((a, b) => b.at - a.at)[0] || null;
  const withVerdict = all.filter((t) => t.verdict).sort((a, b) => b.at - a.at)[0] || null;
  const card = (withVerdict && withVerdict.n >= 2 ? withVerdict : null) || landed[landed.length - 1] || all.filter((t) => t.n >= 2).sort((a, b) => b.at - a.at)[0] || all[0] || null;
  const kinds = {}; for (const e of events) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  const lastStep = [...events].reverse().find((e) => e.step);
  return {
    total: events.length, lastStep: lastStep ? lastStep.step : null, beams, hasShots: feeds.sources.some((s) => s.shot),
    fly: all.filter((t) => t.shot && !t.outcome).length, landed: all.filter((t) => t.shot && t.outcome).length,
    noVerdict: noVerdict && noVerdict.id, verdict: withVerdict && { id: withVerdict.id, step: withVerdict.verdict.step },
    card: card && { id: card.id, sources: card.sources }, kinds,
  };
}

// ------------------------------------------------------------------ checks inside the page
const wrap = (id, body) => `(async()=>{const id=${JSON.stringify(id)};const R=(ok,msg)=>({id,ok:!!ok,msg:ok?"":msg});const NA=(msg)=>({id,na:true,msg});try{${body}}catch(e){return R(false,"error: "+String(e&&e.message||e).slice(0,200))}})()`;
const PRE = (X) => `(async()=>{window.__X=${JSON.stringify(X).replace(/</g, "\\u003c")};window.__k={sleep:(ms)=>new Promise((r)=>setTimeout(r,ms)),
  until:async(f,ms)=>{const t0=performance.now();while(performance.now()-t0<ms){if(f())return true;await new Promise((r)=>setTimeout(r,50))}return !!f()},
  vis:(el)=>{if(!el)return false;const r=el.getBoundingClientRect(),cs=getComputedStyle(el);return r.width>0&&r.height>0&&cs.display!=="none"&&cs.visibility!=="hidden"&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth},
  inside:(el)=>{const r=el.getBoundingClientRect();return r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1},
  near:(a,b,e)=>Math.abs(a-b)<=(e||2e-3)};
  for(let i=0;i<200&&!(window.__caReady&&window.CA&&CA.live);i++)await new Promise((r)=>setTimeout(r,100));
  if(!(window.CA&&CA.live))return {id:"_ready",ok:false,msg:"the live layer did not start (no CA.live)"};
  const ok=await __k.until(()=>CA.live.ended&&CA.live.received>=__X.total,150000);
  return {id:"_ready",ok,msg:ok?"":"the replay did not deliver every event: got "+CA.live.received+" of "+__X.total+(CA.live.rejected?" ("+CA.live.rejected+" rejected)":"")}})()`;
const C = {
  "live-marker-moves": `const L=CA.live,S=CA.story,X=__X,k=__k;await k.sleep(900);
    if(L.received!==X.total)return R(false,"the page received "+L.received+" events, the files give "+X.total);
    if(!L.following)return R(false,"following-live is off after the replay without any hand use");
    if(L.moves<1)return R(false,"no event moved the Story");
    const i=L.idx[X.lastStep];if(i==null)return R(false,"the last event's step "+X.lastStep+" is not in story.json");
    if(!k.near(S.time(),S.LAB[i]))return R(false,"the Story is not at the marker of the last event's step "+X.lastStep);
    const sc=document.querySelector("#scrub");sc.value="0";sc.dispatchEvent(new Event("input",{bubbles:true}));await k.sleep(150);
    if(L.following)return R(false,"moving the Story by hand did not pause following");
    if(!k.vis(document.querySelector("#lvBack")))return R(false,"no Back to live button after a hand move");
    document.querySelector("#lvBack").click();await k.sleep(900);
    if(!L.following||!k.near(S.time(),S.LAB[i]))return R(false,"Back to live did not return the Story to the last event's step");
    const j=(i+1)%S.N;L.event({t:"2099-01-01T00:00:00Z",trace:null,step:CA.D.story.steps[j].id,kind:"value",label:"check_live hook test",feed:"check",source:"check:1"});await k.sleep(900);
    if(!k.near(S.time(),S.LAB[j]))return R(false,"CA.live.event did not glide the Story to the event's step");
    return R(true);`,
  "live-beam-lands": `const X=__X;if(!X.hasShots)return X.needShot?R(false,"a shot source is required ("+X.needShot+") but feeds.json has none"):NA("feeds.json has no shot source");
    const ring=document.querySelector("#lvRing .lv-ring-in");if(!ring)return R(false,"no target ring was drawn");
    const all=[...document.querySelectorAll("#lvBeams .lv-beam")];if(all.length>20)return R(false,all.length+" beams are visible; at most 20");
    const landed=all.filter((g)=>g.classList.contains("landed"));if(!landed.length)return R(false,"no beam landed although the files have a shot with its outcome");
    const g=landed[landed.length-1],id=g.dataset.trace,want=X.beams[id];if(!want)return R(false,"the newest landed beam "+id+" is not a shot with an outcome in the files");
    if(g.dataset.miss!==want.text)return R(false,"beam "+id+" shows miss "+g.dataset.miss+", the files give "+want.text);
    if(g.dataset.range!==want.range)return R(false,"beam "+id+" says "+g.dataset.range+" range, the files give "+want.range);
    const dot=g.querySelector(".lv-hit-dot"),cx=+ring.getAttribute("cx"),cy=+ring.getAttribute("cy"),r=+ring.getAttribute("r"),d=Math.hypot(+dot.getAttribute("cx")-cx,+dot.getAttribute("cy")-cy);
    if(want.range==="inside"&&d>r+1e-6)return R(false,"beam "+id+" is inside the range but lands outside the inner ring");
    if(want.range==="outside"&&d<=r)return R(false,"beam "+id+" is outside the range but lands inside the inner ring");
    const c=document.querySelector("#lvCounts").textContent;if(c!=="in flight "+X.fly+" · landed "+X.landed)return R(false,"the counts read '"+c+"', the files give in flight "+X.fly+", landed "+X.landed);
    return R(true);`,
  "live-card-trace": `const L=CA.live,S=CA.story,X=__X,k=__k;if(!X.card)return R(false,"the files give no trace (no source has a trace column)");
    if(!document.querySelector("#lvCard").classList.contains("open"))document.querySelector("#lvTr").click();
    L.select(X.card.id);await k.sleep(200);
    const rows=[...document.querySelectorAll("#lvDetail .lv-row")];if(rows.length!==X.card.sources.length)return R(false,"trace "+X.card.id+" shows "+rows.length+" rows, the files give "+X.card.sources.length);
    for(let i=0;i<rows.length;i++){const s=rows[i].querySelector(".lv-src").textContent;if(s!==X.card.sources[i])return R(false,"row "+(i+1)+" of "+X.card.id+" says "+s+", the files give "+X.card.sources[i]);
      for(const c of [".lv-t",".lv-s",".lv-k"])if(!rows[i].querySelector(c).textContent.trim())return R(false,"row "+(i+1)+" of "+X.card.id+" has no "+c.slice(4))}
    const tr=L.traces.get(X.card.id),cur=S.stepAt(S.time());let n=tr.events.findIndex((e)=>e.step!=null&&L.idx[e.step]!==cur);if(n<0)n=0;
    const ev=tr.events[n],i=L.idx[ev.step],part=CA.D.story.steps[i].part;rows[n].click();await k.sleep(1100);
    if(!CA.svg.querySelector('[data-part="'+part+'"]').classList.contains("lv-lit"))return R(false,"clicking a row did not light part "+part);
    if(!k.near(S.time(),S.LAB[i]))return R(false,"clicking a row did not move the Story to step "+(i+1));
    const h=document.querySelector("#sideBody h2");if(!h||!h.textContent.startsWith((i+1)+" "))return R(false,"clicking a row did not open step "+(i+1)+"'s sidebar");
    if(L.following)return R(false,"clicking a row did not pause following");
    CA.side.close();L.follow();await k.sleep(500);
    if(X.worklog){const n=document.querySelector("#lvWorkN");if(!k.vis(document.querySelector("#lvWorkH"))&&!(n&&!n.hidden))return R(false,"the files give "+X.worklog+" work-log events but the card has no work log lane");
      if(!n.textContent.startsWith(X.worklog+" real-time event"))return R(false,"the work log says '"+n.textContent.slice(0,60)+"', the files give "+X.worklog);
      if(L.events.some((e)=>e.lane==="worklog"))return R(false,"a work-log event was put on the run clock")}
    return R(true);`,
  "live-no-forced-culprit": `const L=CA.live,X=__X,k=__k;
    if(X.verdict){L.select(X.verdict.id);await k.sleep(150);const cl=[...document.querySelectorAll("#lvDetail .lv-claim")];if(!cl.length||!cl.every((c)=>/'s claim:$/.test(c.textContent.trim())))return R(false,"the verdict of "+X.verdict.id+" is not labelled as its source's claim");
      const cu=[...CA.svg.querySelectorAll(".part.lv-culprit")],want=CA.D.story.steps[L.idx[X.verdict.step]].part;if(cu.length!==1||cu[0].dataset.part!==want)return R(false,"the verdict of "+X.verdict.id+" should mark only part "+want)}
    if(X.needVerdict&&!X.verdict)return R(false,"the run has evaluations ("+X.needVerdict+") but no verdict claim reached the page");
    if(!X.noVerdict)return X.verdict?R(true):NA("no finished trace without a verdict in the files");
    L.select(X.noVerdict);await k.sleep(150);
    if(!/no verdict/.test(document.querySelector("#lvDetail").textContent))return R(false,"finished trace "+X.noVerdict+" without a verdict does not say 'no verdict'");
    const cu=CA.svg.querySelectorAll(".part.lv-culprit");if(cu.length)return R(false,"trace "+X.noVerdict+" has no verdict but part "+cu[0].dataset.part+" is marked as the culprit");
    return R(true);`,
  "live-waiting-state": `const L=CA.live,k=__k,b=document.querySelector("#lvWait");L.config.idle_after_s=1;await k.sleep(1800);
    const last=L.events[L.events.length-1];if(!k.vis(b))return R(false,"no waiting banner after idle_after_s without an event");
    const t=b.textContent;if(!t.startsWith("waiting since "+last.t))return R(false,"the banner does not say 'waiting since' the last event's time: "+t.slice(0,80));
    if(last.kind!=="wait"&&!/, last: /.test(t))return R(false,"the banner does not name the last event");
    L.config.idle_after_s=300;await k.sleep(700);if(k.vis(b)&&last.kind!=="wait")return R(false,"the banner stays after idle_after_s grows again");return R(true);`,
  "live-query-select": `const L=CA.live,X=__X,k=__k,q=document.querySelector("#lvQuery");if(!q.classList.contains("open"))document.querySelector("#lvQ").click();
    const inp=document.querySelector("#lvQin");inp.value="SELECT kind, COUNT(*) AS n FROM events GROUP BY kind ORDER BY kind";document.querySelector("#lvQf").requestSubmit();
    if(!await k.until(()=>document.querySelector("#lvQout table, #lvQout .lv-err"),15000))return R(false,"the query bar shows no result");
    if(document.querySelector("#lvQout .lv-err"))return R(false,"a SELECT was refused: "+document.querySelector("#lvQout .lv-err").textContent);
    const got={};for(const tr of document.querySelectorAll("#lvQout tbody tr")){const c=tr.querySelectorAll("td");got[c[0].textContent]=+c[1].textContent}
    for(const [kd,n] of Object.entries(X.kinds))if(got[kd]!==n)return R(false,"events of kind "+kd+": the table says "+got[kd]+", the files give "+n);
    for(const b of document.querySelectorAll("#lvSaved [data-q]")){document.querySelector("#lvQout").innerHTML="";b.click();
      if(!await k.until(()=>document.querySelector("#lvQout table, #lvQout .lv-err"),15000))return R(false,"saved query "+b.textContent+" shows nothing");
      if(document.querySelector("#lvQout .lv-err"))return R(false,"saved query "+b.textContent+" failed: "+document.querySelector("#lvQout .lv-err").textContent)}
    document.querySelector("#lvQout").innerHTML="";const r=await L.runSql("SELECT * FROM events");
    if(r.error)return R(false,"SELECT * FROM events failed: "+r.error);
    const all=X.total;if(all>500){if(!r.capped||r.rows.length!==500||!/capped/.test(document.querySelector("#lvQout .lv-qinfo").textContent))return R(false,"a result over 500 rows is not capped at 500 with a note")}
    else if(r.rows.length!==all)return R(false,"SELECT * FROM events gave "+r.rows.length+" rows, expected "+all);
    return R(true);`,
  "live-query-ui-refused": `const k=__k;document.querySelector("#lvQout").innerHTML="";const inp=document.querySelector("#lvQin");inp.value="DELETE FROM events";document.querySelector("#lvQf").requestSubmit();
    if(!await k.until(()=>document.querySelector("#lvQout table, #lvQout .lv-err"),15000))return R(false,"a DELETE shows no answer in the query bar");
    const e=document.querySelector("#lvQout .lv-err");if(!e||!/only select or with/i.test(e.textContent))return R(false,"a DELETE is not refused in plain words in the query bar");return R(true);`,
  "live-phone": `const k=__k;if(document.documentElement.scrollWidth>innerWidth+1||document.body.scrollWidth>innerWidth+1)return R(false,"the live page scrolls sideways at "+innerWidth+" px");
    if(!k.vis(document.querySelector("#lvPill")))return R(false,"the LIVE pill is not on screen");if(!k.vis(document.querySelector("#sbar")))return R(false,"the Story bar is not on screen");
    document.querySelector("#lvTr").click();await k.sleep(400);const c=document.querySelector("#lvCard");if(!k.vis(c)||!k.inside(c))return R(false,"the card panel is not reachable on a phone");
    if(!c.querySelector(".lv-tr, .lv-row"))return R(false,"the card panel on a phone shows no trace");
    if(document.documentElement.scrollWidth>innerWidth+1)return R(false,"the open card makes the page scroll sideways");return R(true);`,
  "live-phone-q": `const k=__k;document.querySelector("#lvQ").click();await k.sleep(400);const q=document.querySelector("#lvQuery"),i=document.querySelector("#lvQin");
    if(!k.vis(q)||!k.vis(i)||!k.inside(i))return R(false,"the query bar is not reachable on a phone");
    if(k.vis(document.querySelector("#lvCard")))return R(false,"card and query sheets are open at once on a phone");
    if(!k.vis(document.querySelector("#sbar")))return R(false,"the Story bar is hidden by the query sheet");
    if(document.documentElement.scrollWidth>innerWidth+1)return R(false,"the open query bar makes the page scroll sideways");return R(true);`,
};
function runDrive(url, actions, args) {
  const dir = join(tmpdir(), `ca-live-${process.pid}-${Date.now()}`); mkdirSync(dir, { recursive: true });
  const f = join(dir, "actions.json"); writeFileSync(f, JSON.stringify(actions));
  const r = spawnSync(process.execPath, [DRIVE, url, "--actions", f, ...args], { encoding: "utf8", timeout: 10 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
  rmSync(dir, { recursive: true, force: true });
  const text = (r.stdout || "") + "\n" + (r.stderr || ""), results = [];
  for (const l of (r.stdout || "").split("\n")) if (l.startsWith("eval: ")) { try { const v = JSON.parse(l.slice(6)); if (v && v.id) results.push(v); } catch (e) { /* not ours */ } }
  return { noBrowser: /No Chrome found/.test(text), results, clean: /^console: clean$/m.test(r.stdout || ""), consoleLines: (r.stdout || "").split("\n").filter((l) => /^(console\.(error|warning)|exception):/.test(l)), err: (r.stderr || "").trim().split("\n")[0] || (r.error ? r.error.message : "") };
}

async function main(argv) {
  if (!argv[0] || argv[0].startsWith("--")) { console.error("usage: node check_live.mjs <build> [--from <ISO>] [--until <ISO>]"); process.exit(2); }
  const build = resolve(argv[0]);
  if (!existsSync(join(build, "build.json"))) { console.error("not a build folder (no build.json): " + build); process.exit(2); }
  const led = readLedger(build);
  if (!nodeOk()) { console.error(NODE_MSG); led.last_error = "node-too-old-live"; led.last_check = localIso(); writeLedger(build, led); log(build, "check_live.mjs", "stop node-too-old-live"); process.exit(6); }
  const atMax = Object.entries(led.attempts).filter(([, v]) => v >= MAX_RUNS).map(([k]) => k);
  if (led.last_error && (led.last_error.startsWith("breaker:") || atMax.some((id) => led.last_error.startsWith(id + ":")))) {
    console.log(`STOP: live/live.json records ${led.last_error}${led.last_error.startsWith("breaker:") ? "" : ` (run ${MAX_RUNS} of ${MAX_RUNS})`}. Report it; do not run the check again.`);
    log(build, "check_live.mjs", "refused: " + led.last_error); process.exit(1);
  }
  const info = buildInfo(build);
  const halt = (reason, msg) => { console.log(`STOP: ${msg} (${reason})`); led.last_error = reason; led.last_check = localIso(); writeLedger(build, led); log(build, "check_live.mjs", "stop " + reason); process.exit(1); };
  if (info.b.stage !== "verified") halt("not-verified", `live mode starts from a verified build; this one is at stage ${info.b.stage}`);
  const page = join(build, "index.html"), disk0 = readFileSync(page), hash0 = sha(disk0);
  const res = Object.fromEntries(IDS.map((id) => [id, { result: "not-run", first_failed: null }]));
  const fail = (id, msg) => { if (res[id].result !== "fail") res[id] = { result: "fail", first_failed: String(msg).replace(/\s+/g, " ").slice(0, 300) }; };
  const pass = (id) => { if (res[id].result === "not-run") res[id] = { result: "pass", first_failed: null }; };
  const na = (id, why) => { if (NA_OK.includes(id) && res[id].result === "not-run") res[id] = { result: "n/a", first_failed: null, reason: why }; else fail(id, "n/a is not allowed here: " + why); };
  const put = (id, ok, msg) => (ok ? pass(id) : fail(id, msg));
  let stopReason = null, noBrowser = false, events = [], shotsTaken = [];
  const servers = [];
  try {
    // 1. the feeds
    const feeds = readFeeds(build);
    if (!feeds) fail("live-feeds-valid", "no live/feeds.json: write it with feeds.mjs");
    else { const v = await verifyFeeds(build, feeds); put("live-feeds-valid", !v.problems.length, v.problems[0]); }
    led.feeds_ok = res["live-feeds-valid"].result === "pass";
    if (!led.feeds_ok) throw new Error("skip");
    const tArg = (f) => { const v = arg(argv, f); return v == null ? null : Date.parse(v); };
    const range = { from: tArg("--from"), until: tArg("--until") };
    const LE = loadEvents(info.root, feeds, range); events = LE.events;
    if (!events.length) { stopReason = "no-events"; throw new Error("skip"); }
    const X = expect(events, feeds), need = requiredSources(rootsOf(info.root, feeds), feeds);
    X.needShot = need.shot; X.needVerdict = need.verdict; X.worklog = LE.worklog.length; X.clock = LE.clock;
    // every watch root: one listed source/table file must be readable there (read-only)
    for (const w of feeds.watch_roots || []) { const specs = [...feeds.sources, ...feeds.tables].filter((s) => String(s.file).startsWith(w.id + ":")); let n = 0; for (const s of specs) { try { n += resolveFiles(rootsOf(info.root, feeds), s.file).length; } catch (e) { /* counted as 0 */ } }
      if (specs.length && !n) fail("live-feeds-valid", `watch root ${w.id}: its sources match no readable file`); }
    // 2. the default server: 127.0.0.1 only, no token
    const A = await startServe(build, [...(arg(argv, "--from") ? ["--from", arg(argv, "--from")] : []), ...(arg(argv, "--until") ? ["--until", arg(argv, "--until")] : [])]);
    if (!A.p) { for (const id of IDS.slice(1)) fail(id, "serve.mjs did not start: " + A.err); throw new Error("skip"); }
    servers.push(A);
    const base = `http://127.0.0.1:${A.port}/`;
    // 3. the page at 1366x768
    mkdirSync(join(build, "shots"), { recursive: true });
    const ev = (id, key = id) => ["eval", wrap(id, C[key])];
    const laptop = [["eval", PRE(X)], ["shot", join(build, "shots", "live-laptop.png"), "#app"], ev("live-marker-moves"), ev("live-beam-lands"), ev("live-card-trace"), ev("live-no-forced-culprit"),
      ["shot", join(build, "shots", "live-laptop-trace.png"), "#app"], ev("live-waiting-state"), ev("live-query-select"), ["shot", join(build, "shots", "live-laptop-query.png"), "#app"], ev("live-query-ui-refused")];
    const phone = [["eval", PRE(X)], ["shot", join(build, "shots", "live-phone.png"), "#app"], ev("live-phone"), ["shot", join(build, "shots", "live-phone-card.png"), "#app"], ev("live-phone-q"), ["shot", join(build, "shots", "live-phone-query.png"), "#app"]];
    shotsTaken = ["live-laptop.png", "live-laptop-trace.png", "live-laptop-query.png", "live-phone.png", "live-phone-card.png", "live-phone-query.png"];
    const runs = [["1366x768", laptop, ["--width", "1366", "--height", "768"]], ["390x844", phone, ["--width", "390", "--height", "844"]]];
    let uiRefused = null;
    const map = { "live-phone": "live-phone-layout", "live-phone-q": "live-phone-layout" };
    for (const [name, actions, args] of runs) {
      const r = runDrive(base, actions, args);
      if (r.noBrowser) { noBrowser = true; break; }
      const ready = r.results.find((x) => x.id === "_ready");
      const expected = actions.filter((a) => a[0] === "eval").map((a) => (/const id="([^"]+)"/.exec(a[1]) || [])[1]).filter(Boolean);
      for (const x of r.results) {
        if (x.id === "_ready") continue;
        if (x.id === "live-query-ui-refused") { uiRefused = x; continue; }
        const id = map[x.id] || x.id;
        if (x.na) na(id, x.msg); else put(id, x.ok, name === "1366x768" ? x.msg : `${x.msg} (${name})`);
      }
      if (ready && !ready.ok) for (const id of expected) fail(map[id] || (id === "live-query-ui-refused" ? "live-query-write-refused" : id), ready.msg);
      for (const id of expected) if (!r.results.some((x) => x.id === id)) fail(map[id] || (id === "live-query-ui-refused" ? "live-query-write-refused" : id), `the browser run (${name}) stopped before this check: ${r.err || "no result"}`);
      if (r.clean) pass("live-console-clean"); else fail("live-console-clean", r.consoleLines[0] ? `${r.consoleLines[0].slice(0, 200)} (${name})` : `the browser run (${name}) ended without its console report`);
    }
    // 4. writes refused, by the server itself and in the page
    const qs = ["DELETE FROM events", "SELECT 1; DELETE FROM events", "WITH x AS (SELECT 1) DELETE FROM events", "DROP TABLE events", "PRAGMA query_only=OFF", "ATTACH DATABASE 'x.db' AS x", "UPDATE events SET kind = 'x'", "INSERT INTO events (t) VALUES ('x')"];
    let wr = null;
    for (const sql of qs) { const r = await http(base + "query", { method: "POST", body: JSON.stringify({ sql }) }); let j = {}; try { j = JSON.parse(r.body); } catch (e) { /* not JSON */ } if (r.status !== 400 || !j.refused) { wr = `"${sql}" was not refused (HTTP ${r.status})`; break; } }
    if (!wr) { const r = await http(base + "query", { method: "POST", body: JSON.stringify({ sql: "SELECT COUNT(*) FROM events" }) }); let j = {}; try { j = JSON.parse(r.body); } catch (e) { /* not JSON */ } if (r.status !== 200 || !j.rows || +j.rows[0][0] !== X.total) wr = `after the refused writes, events holds ${j.rows ? j.rows[0][0] : "?"} rows, not ${X.total}`; }
    if (wr) fail("live-query-write-refused", wr);
    else if (uiRefused && !uiRefused.ok) fail("live-query-write-refused", uiRefused.msg);
    else if (uiRefused || noBrowser) pass("live-query-write-refused");
    // 5. the default bind refuses a non-loopback address
    const lan = await lanAddresses();
    if (!lan.length) { na("live-local-only", "this machine has no non-loopback IPv4 address"); na("live-lan-token", "this machine has no non-loopback IPv4 address"); }
    else {
      let bad = null;
      for (const ip of lan) { const r = await http(`http://${ip}:${A.port}/`); if (r.status != null) { bad = `the default server answered on ${ip} (HTTP ${r.status}); it must bind 127.0.0.1 only`; break; } }
      put("live-local-only", !bad, bad);
      // 6. --lan: no token 401, wrong token 401, token 200; the token is in no file
      const Bs = await startServe(build, ["--lan"]);
      if (!Bs.p) fail("live-lan-token", "serve.mjs --lan did not start: " + Bs.err);
      else {
        servers.push(Bs);
        const ip = lan[0], u = `http://${ip}:${Bs.port}/`;
        let m = null;
        if (!Bs.token) m = "serve.mjs --lan printed no token URL";
        const tries = [["GET", "", null], ["GET", "events", null], ["POST", "query", JSON.stringify({ sql: "SELECT 1" })], ["GET", "?t=wrong-token", null]];
        for (const [method, path, body] of tries) { if (m) break; const r = await http(u + path, { method, body }); if (r.status !== 401) m = `${method} /${path} without the right token gave HTTP ${r.status}, not 401`; }
        if (!m) {
          const r = await http(`${u}?t=${encodeURIComponent(Bs.token)}`);
          const ck = String((r.headers || {})["set-cookie"] || "");
          if (r.status !== 302 || !/HttpOnly/i.test(ck)) m = `the token URL gave HTTP ${r.status}${ck ? "" : " and no cookie"}, not a 302 with an HttpOnly cookie`;
          else {
            const cookie = ck.split(";")[0];
            const p2 = await http(u, { headers: { Cookie: cookie } });
            if (p2.status !== 200 || !p2.body.includes("ca-live-js")) m = `the page with the token cookie gave HTTP ${p2.status}`;
            const q2 = await http(u + "query", { method: "POST", body: JSON.stringify({ sql: "SELECT 1" }), headers: { Cookie: cookie } });
            if (!m && q2.status !== 200) m = `a query with the token cookie gave HTTP ${q2.status}`;
          }
        }
        if (!m) {
          const files = [join(build, "LOG.md"), ...readdirSync(join(build, "live")).map((f) => join(build, "live", f))];
          for (const f of files) { try { if (readFileSync(f, "utf8").includes(Bs.token)) { m = `the token was written to ${f.slice(build.length + 1)}`; break; } } catch (e) { /* folder */ } }
        }
        put("live-lan-token", !m, m);
      }
    }
    // 7. the page on disk is unchanged; the served page is the disk page plus the live layer only
    const served = await http(base);
    const { stripLive } = await import("./serve.mjs");
    const disk1 = readFileSync(page);
    if (sha(disk1) !== hash0) fail("live-static-unchanged", "index.html changed on disk while live mode ran");
    else if (served.status !== 200 || stripLive(served.body) !== disk1.toString("utf8")) fail("live-static-unchanged", "the served page is not index.html plus the live layer only");
    else pass("live-static-unchanged");
  } catch (e) { if (e.message !== "skip") { for (const id of IDS) if (res[id].result === "not-run") fail(id, "check_live error: " + e.message); } }
  finally { for (const s of servers) await s.stop(); }

  if (noBrowser) for (const id of ["live-marker-moves", "live-beam-lands", "live-card-trace", "live-no-forced-culprit", "live-waiting-state", "live-query-select", "live-phone-layout", "live-console-clean"]) res[id] = { result: "not-run", first_failed: null };
  // the ledger: count runs per id, the breaker against the last checks.json
  let prev = {}; try { prev = JSON.parse(readFileSync(join(build, "live", "checks.json"), "utf8")).results || {}; } catch (e) { /* first run */ }
  let breaker = null, limit = null, first = null;
  for (const id of IDS) {
    const x = res[id];
    if (!(x.result === "pass" || x.result === "fail")) continue;
    led.attempts[id] = (led.attempts[id] || 0) + 1;
    if (x.result === "fail") {
      if (!first) first = `${id}: ${x.first_failed}`;
      if (!breaker && prev[id] && prev[id].result === "fail" && prev[id].first_failed === x.first_failed) breaker = id;
      if (!limit && led.attempts[id] >= MAX_RUNS) limit = `${id}: ${x.first_failed}`;
    }
  }
  led.last_error = breaker ? `breaker: ${breaker}` : limit || stopReason || first || (noBrowser ? "no-browser" : null);
  led.last_check = localIso();
  writeLedger(build, led);
  const out = { results: res, events: events.length, checked_at: led.last_check, browser: noBrowser ? "none" : "chromium", shots: noBrowser ? [] : shotsTaken.map((f) => "shots/" + f) };
  writeFileSync(join(build, "live", "checks.json"), JSON.stringify(out, null, 2) + "\n");
  for (const id of IDS) console.log(`${res[id].result.padEnd(8)} ${id}${res[id].first_failed ? "  " + res[id].first_failed : res[id].reason ? "  (" + res[id].reason + ")" : ""}`);
  const failed = IDS.filter((id) => res[id].result === "fail");
  log(build, "check_live.mjs", stopReason ? "stop " + stopReason : noBrowser ? "no-browser" : failed.length ? `fail ${failed.join(", ")}` : `pass ${events.length} events`);
  if (breaker) console.log(`BREAKER: ${breaker} failed the same way twice in a row. Stop and report.`);
  else if (limit) console.log(`STOP: ${limit} (run ${MAX_RUNS} of ${MAX_RUNS}).`);
  if (stopReason) { console.log(`STOP: ${stopReason}: the feed files give zero events${arg(argv, "--from") || arg(argv, "--until") ? " in this window" : ""}.`); process.exit(1); }
  if (noBrowser) { console.log("No Chromium found: the page checks are not-run. Live mode is NOT verified. Set CHROME_PATH."); process.exit(3); }
  console.log(failed.length ? `live: fail (${failed.length}): ${failed.join(", ")}` : "live: pass");
  process.exit(failed.length ? 1 : 0);
}
const isMain = () => { try { return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase(); } catch (e) { return false; } };
if (isMain()) main(process.argv.slice(2));
