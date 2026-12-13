#!/usr/bin/env node
// context-anatomy: new_build.mjs. Makes a build folder and is the ONLY writer of build.json afterwards.
// Every command checks a fixed format and the stage order in code, appends one LOG.md line, and prints the state.
//
//   node new_build.mjs init --root <system folder> --part "<the part, in the user's words>" [--cwd <dir>] [--date YYYYMMDD] [--new]
//   node new_build.mjs show <build>                       restate stage, status and the next unit (resume step 2)
//   node new_build.mjs stage <build> <stage>              move to the next stage after checking its exit condition
//   node new_build.mjs status <build> waiting|running [--reason case|approval]
//   node new_build.mjs approve <build> --words "<the user's reply>"
//   node new_build.mjs reject <build> --words "<the user's reply>"      a change request or a no: revise plan.md, ask again
//   node new_build.mjs error <build> no-case|gather-failed|not-found|no-approval
//   node new_build.mjs attempt <build> features|numbers   (run by the check scripts: counts runs, trips the breaker)
//   node new_build.mjs upgrade <build> [--new-drawing]   a verified build made before runtime 2 gets depth: backs up
//        index.html, story.json, plan.md, drawing.mjs, build.mjs and build.json into v1/ (v1-2 ...), copies runtime 2,
//        runs `pieces.mjs propose` into story.proposed.json (break-downs per eligible part, micro per step), adds an
//        "## Upgrade" section to plan.md, and moves the build back to stage plan, status waiting (one approval).
//        The case, facts.json and the approved steps are kept. Attempts restart at 0 (the old counts stay in
//        v1/build.json). The build's own drawing.mjs STAYS (hybrid): its bodies and positions draw the assembled
//        machine as before, and build.mjs adds a generated pieces layer inside each part whose pieces it does not draw
//        (shown only while the part opens, explodes or plays its micro-process). --new-drawing moves drawing.mjs to
//        v1/ instead and the generated default draws the whole machine.
//
// Exit codes: 0 ok; 1 refused (the reason is printed); 2 usage; 4 a build with this slug exists (ask: resume or new);
// 5 the folder exists without build.json (never touch it); 6 Node too old.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const SKILL = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const STAGES = ["started", "context", "plan", "approved", "skeleton", "steps", "polish", "verified"];
export const STATUSES = ["running", "waiting", "stopped", "blocked", "no-browser", "finished"];
export const FLAGS = ["normal", "degraded", "fallback"];
export const STOPS = ["no-case", "gather-failed", "not-found", "no-approval"];
export const FEATURE_IDS = ["story-bar", "ticks-equal-steps", "scrub-follows-timeline", "play-auto-pauses", "sidebar-every-step", "mini-picture-every-step", "where-to-check-every-step", "zoom", "deep-link", "reduced-motion", "viewports-no-hscroll", "line-ends-zero", "console-clean", "no-secrets", "cdn-pinned", "breakdowns-open", "breakdown-coverage", "micro-process-plays"];
export const RUNTIME_VERSION = 2;
const RUNTIME_FILES = ["story.js", "sidebar.js", "zoom.js", "breakdown.js", "shell.css", "shell.html", "VERSION"];
const FIELDS = ["slug", "stage", "status", "confidence_flag", "approved", "attempts", "last_error", "plan_rounds"];
const MAX_RUNS = 4;

const pad = (n) => String(n).padStart(2, "0");
export function localIso(d = new Date()) {
  const o = -d.getTimezoneOffset(), s = o >= 0 ? "+" : "-", a = Math.abs(o);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clean = (s) => String(s).replace(/[\r\n|]+/g, " ").trim();
export function appendLog(build, stage, what, result) { appendFileSync(join(build, "LOG.md"), `${localIso()} | ${stage} | ${clean(what)} | ${clean(result)}\n`); }

export function slugOf(words, date) {
  const base = String(words).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").split("-").filter(Boolean).slice(0, 6).join("-").slice(0, 48).replace(/-+$/, "");
  if (!base) throw new Error("the part's words give an empty slug");
  return `${base}-${date}`;
}

// ------------------------------------------------------------------ build.json: one fixed shape, checked on every read and write
export function validateBuild(b) {
  const err = [];
  const keys = Object.keys(b || {});
  if (keys.length !== FIELDS.length || FIELDS.some((f) => !keys.includes(f))) err.push(`fields must be exactly ${FIELDS.join(", ")}`);
  if (typeof b.slug !== "string" || !/^[a-z0-9][a-z0-9-]*-\d{8}(-\d+)?$/.test(b.slug)) err.push("slug format");
  if (!STAGES.includes(b.stage)) err.push("stage not in " + STAGES.join("|"));
  if (!STATUSES.includes(b.status)) err.push("status not in " + STATUSES.join("|"));
  if (b.confidence_flag !== null && !FLAGS.includes(b.confidence_flag)) err.push("confidence_flag not null|" + FLAGS.join("|"));
  if (b.approved !== null && !(b.approved && /^\d{4}-\d{2}-\d{2}$/.test(b.approved.date) && typeof b.approved.words === "string" && b.approved.words.trim() && Object.keys(b.approved).length === 2)) err.push("approved must be null or {date: YYYY-MM-DD, words}");
  if (!b.attempts || typeof b.attempts !== "object" || Array.isArray(b.attempts) || Object.entries(b.attempts).some(([k, v]) => !(FEATURE_IDS.includes(k) || k === "numbers") || !Number.isInteger(v) || v < 0)) err.push("attempts must map check ids to run counts");
  if (b.last_error !== null && typeof b.last_error !== "string") err.push("last_error must be a string or null");
  if (!Number.isInteger(b.plan_rounds) || b.plan_rounds < 0) err.push("plan_rounds must be an int");
  if (b.status === "finished" && b.stage !== "verified") err.push("status finished needs stage verified");
  return err;
}
export function readBuild(build) {
  const p = join(build, "build.json");
  if (!existsSync(p)) throw new Error(`no build.json in ${build}`);
  const b = JSON.parse(readFileSync(p, "utf8")), err = validateBuild(b);
  if (err.length) throw new Error("build.json is malformed: " + err.join("; "));
  return b;
}
function writeBuild(build, b) {
  const ordered = Object.fromEntries(FIELDS.map((f) => [f, b[f]])), err = validateBuild(ordered);
  if (err.length) throw new Error("refusing to write a malformed build.json: " + err.join("; "));
  const tmp = join(build, "build.json.tmp");
  writeFileSync(tmp, JSON.stringify(ordered, null, 2) + "\n"); renameSync(tmp, join(build, "build.json"));
}

// ------------------------------------------------------------------ the confidence flag, set when the build ends
function flagOf(build, b) {
  let story = null; try { story = JSON.parse(readFileSync(join(build, "story.json"), "utf8")); } catch (e) { /* no story yet */ }
  if (story && story.mode === "code-path") return "fallback";
  if (b.status === "no-browser") return "degraded";
  if (story && (story.steps || []).some((s) => s.gap)) return "degraded";
  return "normal";
}
const ENDS = ["stopped", "blocked", "no-browser", "finished"];
function settle(build, b) { b.confidence_flag = ENDS.includes(b.status) ? flagOf(build, b) : null; return b; }

// ------------------------------------------------------------------ the exit condition of each stage
const mtime = (p) => statSync(p).mtimeMs;
function exitOf(build, stage, b) {
  const has = (f) => existsSync(join(build, f));
  const need = [];
  if (stage === "context") {
    if (!has("context.json") || !has("coverage.md")) need.push("context.json and coverage.md (run gather_context.mjs)");
    else { const c = JSON.parse(readFileSync(join(build, "context.json"), "utf8")); if (c.schema !== "context-anatomy/context@1") need.push("context.json schema"); }
  }
  if (stage === "plan") {
    if (!has("plan.md")) need.push("plan.md");
    else {
      const t = readFileSync(join(build, "plan.md"), "utf8");
      for (const h of ["## Picture idea", "## Parts", "## Steps", "## The case", "## Facts"]) if (!t.includes(h)) need.push(`plan.md section "${h}"`);
      if (!/^Break-down views:\s*\S/m.test(t)) need.push('plan.md line "Break-down views: none" or "Break-down views: <ids>"');
      const sec = (t.split("## Facts")[1] || "").split(/\n## /)[0];
      const ids = [...new Set(sec.split("\n").map((l) => (/^\s*[-*]\s*([A-Za-z][A-Za-z0-9_-]{0,39})\s*=/.exec(l) || [])[1]).filter(Boolean))];
      let facts = []; try { facts = JSON.parse(readFileSync(join(build, "facts.json"), "utf8")).facts.map((f) => f.id); } catch (e) { need.push("facts.json (add facts with facts.mjs)"); }
      const missing = ids.filter((id) => !facts.includes(id));
      if (facts.length && missing.length) need.push("facts listed in plan.md but not in facts.json: " + missing.join(", "));
      if (!ids.length) need.push('plan.md "## Facts" lists no fact ids (lines like "- F1 = 89.80")');
    }
  }
  if (stage === "approved" && !b.approved) need.push("the user's explicit yes (use approve)");
  if (stage === "skeleton") {
    if (!has("story.json") || !has("index.html")) need.push("story.json and index.html (facts.mjs story, then node build.mjs)");
    else {
      const s = JSON.parse(readFileSync(join(build, "story.json"), "utf8")), h = readFileSync(join(build, "index.html"), "utf8");
      for (const p of s.parts || []) if (!h.includes(`data-part="${p.id}"`)) need.push(`part ${p.id} drawn in index.html`);
      if (!(s.parts || []).length) need.push("story.json parts");
      if (mtime(join(build, "index.html")) < mtime(join(build, "story.json"))) need.push("index.html rebuilt after the last story.json");
    }
  }
  if (stage === "steps") {
    const r = spawnSync(process.execPath, [join(SKILL, "scripts", "facts.mjs"), "check-story", build], { encoding: "utf8" });
    if (r.status !== 0) need.push("a complete story.json: " + (r.stdout + r.stderr).trim().split("\n").slice(0, 6).join(" / "));
    else if (!has("index.html") || mtime(join(build, "index.html")) < mtime(join(build, "story.json"))) need.push("index.html rebuilt after the last story.json");
  }
  if (stage === "polish") {
    const h = has("index.html") ? readFileSync(join(build, "index.html"), "utf8") : "";
    if (!h.includes('id="zIn"') || !h.includes("gsap")) need.push("index.html built from the runtime (zoom and motion)");
    const plan = has("plan.md") ? readFileSync(join(build, "plan.md"), "utf8") : "", m = /^Break-down views:\s*(.+)$/m.exec(plan);
    const s = has("story.json") ? JSON.parse(readFileSync(join(build, "story.json"), "utf8")) : {};
    const planned = m && !/^none\b/i.test(m[1].trim()) ? m[1].split(/[,\s]+/).filter(Boolean) : [];
    const have = (s.breakdowns || []).map((x) => x.id);
    const lost = planned.filter((id) => !have.includes(id));
    if (lost.length) need.push("break-down views planned but not in story.json: " + lost.join(", "));
  }
  if (stage === "verified") {
    for (const f of ["checks/features.json", "checks/numbers.json"]) if (!has(f)) need.push(f);
    if (!need.length) {
      const fe = JSON.parse(readFileSync(join(build, "checks/features.json"), "utf8")), nu = JSON.parse(readFileSync(join(build, "checks/numbers.json"), "utf8"));
      const st = has("story.json") ? JSON.parse(readFileSync(join(build, "story.json"), "utf8")) : {};
      // n/a: breakdowns-open (plan says none); the two depth ids for a schema 1 story (an old build); micro-process-plays when no step has micro
      const naOk = (id) => id === "breakdowns-open" || (st.schema !== 2 && (id === "breakdown-coverage" || id === "micro-process-plays")) || (id === "micro-process-plays" && !(st.steps || []).some((x) => Array.isArray(x.micro)));
      const notPass = FEATURE_IDS.filter((id) => !(fe.results[id] && (fe.results[id].result === "pass" || (fe.results[id].result === "n/a" && naOk(id)))));
      if (notPass.length) need.push("features passing: " + notPass.join(", "));
      if (nu.result !== "pass") need.push("numbers passing");
      const ih = mtime(join(build, "index.html"));
      if (mtime(join(build, "checks/features.json")) < ih || mtime(join(build, "checks/numbers.json")) < ih) need.push("both checks run after the last build of index.html");
    }
  }
  return need;
}
const NEXT_UNIT = {
  started: "run gather_context.mjs on the root folder", context: "find the case, then write plan.md and add its facts",
  plan: "ask the user to approve plan.md", approved: "write story.json (parts) and drawing.mjs, run build.mjs",
  skeleton: "complete every step in story.json, rebuild", steps: "motion, break-down views and zoom, rebuild",
  polish: "run check_numbers.mjs and check_features.mjs", verified: "report the finished build",
};

// ------------------------------------------------------------------ commands
function arg(argv, flag, dflt = null) { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : dflt; }
const say = (b) => console.log(JSON.stringify(b, null, 2));
function refuse(m) { console.error("refused: " + m); process.exit(1); }

function cmdInit(argv) {
  const root = arg(argv, "--root"), part = arg(argv, "--part"), cwd = resolve(arg(argv, "--cwd", process.cwd()));
  if (!root || !part) { console.error("usage: init --root <folder> --part \"<words>\" [--cwd <dir>] [--date YYYYMMDD] [--new]"); process.exit(2); }
  try { const st = statSync(resolve(root)); if (!st.isDirectory()) throw new Error("not a folder: " + root); readdirSync(resolve(root)); }
  catch (e) { console.error(`root folder unreadable: ${e.message}`); process.exit(1); }
  const d = new Date(), date = arg(argv, "--date", `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`);
  if (!/^\d{8}$/.test(date)) refuse("--date must be YYYYMMDD");
  const slug0 = slugOf(part, date), home = join(cwd, "context-anatomy");
  let slug = slug0, dir = join(home, slug);
  if (existsSync(dir)) {
    if (!existsSync(join(dir, "build.json"))) { console.error(`STOP: ${dir} exists but has no build.json. It is not touched.`); process.exit(5); }
    if (!argv.includes("--new")) { console.log(`EXISTS ${dir}\nAsk the user once: resume this build, or start a new one (--new makes ${slug0}-2, -3 ...).`); process.exit(4); }
    for (let n = 2; ; n++) { slug = `${slug0}-${n}`; dir = join(home, slug); if (!existsSync(dir)) break; }
  }
  mkdirSync(join(dir, "runtime"), { recursive: true }); mkdirSync(join(dir, "checks"), { recursive: true }); mkdirSync(join(dir, "shots"), { recursive: true });
  const RT = join(SKILL, "assets", "runtime");
  for (const f of RUNTIME_FILES) copyFileSync(join(RT, f), join(dir, "runtime", f));
  copyFileSync(join(SKILL, "scripts", "vendor", "iso-kit.mjs"), join(dir, "runtime", "iso-kit.mjs"));
  copyFileSync(join(RT, "build.template.mjs"), join(dir, "build.mjs"));
  writeBuild(dir, { slug, stage: "started", status: "running", confidence_flag: null, approved: null, attempts: {}, last_error: null, plan_rounds: 0 });
  appendLog(dir, "started", `new_build.mjs init for "${part}"`, "ok " + slug);
  console.log(`BUILD ${dir}`);
}
function cmdShow(build) {
  const b = readBuild(build);
  const atMax = Object.entries(b.attempts).filter(([, v]) => v >= MAX_RUNS).map(([k2]) => k2);
  const halt = b.status === "blocked" || (b.last_error && atMax.some((id) => String(b.last_error).startsWith(id + ":")));
  say(b);
  console.log(`STAGE ${b.stage} | STATUS ${b.status}${b.last_error ? " | LAST ERROR " + b.last_error : ""}`);
  console.log(halt ? "NEXT: stop and report the recorded blocker; do not resume past it." : `NEXT: ${b.status === "waiting" ? "the open question to the user" : NEXT_UNIT[b.stage]}`);
}
function cmdStage(build, stage) {
  const b = readBuild(build);
  if (!STAGES.includes(stage)) refuse(`stage must be one of ${STAGES.join("|")}`);
  const from = STAGES.indexOf(b.stage), to = STAGES.indexOf(stage);
  if (b.status === "blocked" || b.status === "stopped" || b.status === "finished") refuse(`status is ${b.status}${b.last_error ? " (" + b.last_error + ")" : ""}`);
  const reask = stage === "plan" && b.stage === "plan";
  if (!(to === from + 1 || reask)) refuse(`stage ${stage} is not next after ${b.stage}`);
  if (stage === "plan" && b.plan_rounds >= 3) refuse("plan asked 3 times already: stop with no-approval");
  const need = exitOf(build, stage, b);
  if (need.length) { appendLog(build, b.stage, `stage ${stage}`, "refused: " + need.join("; ")); refuse(`exit condition of ${stage} not met:\n  - ` + need.join("\n  - ")); }
  b.stage = stage;
  if (stage === "context") {
    const c = JSON.parse(readFileSync(join(build, "context.json"), "utf8"));
    if (c.part && c.part.found === false) { b.status = "stopped"; b.last_error = "not-found"; }
  }
  if (stage === "plan") { b.plan_rounds += 1; b.status = "waiting"; b.last_error = null; }
  if (stage === "verified") { b.status = "finished"; b.last_error = null; }
  writeBuild(build, settle(build, b));
  appendLog(build, stage, `stage ${stage}`, b.status === "stopped" ? "stop " + b.last_error : "ok");
  say(b);
}
function cmdStatus(build, status, argv) {
  const b = readBuild(build);
  if (!["waiting", "running"].includes(status)) refuse("status may be set to waiting or running only; stops use error, the breaker and no-browser come from attempt");
  if (b.status === "blocked") refuse("blocked by the breaker: stop and report");
  if (b.status === "finished") refuse("the build is finished");
  if (status === "running" && b.status === "stopped" && !STOPS.includes(b.last_error)) refuse(`stopped on ${b.last_error}: the check limit was reached`);
  if (status === "running" && b.status === "no-browser") refuse("no browser: the build cannot be verified here");
  const reason = arg(argv, "--reason");
  if (status === "waiting" && !["case", "approval", "resume-or-new", "fallback"].includes(reason)) refuse("--reason case|approval|resume-or-new|fallback");
  b.status = status; if (status === "running" && STOPS.includes(b.last_error)) b.last_error = null;
  writeBuild(build, settle(build, b));
  appendLog(build, b.stage, `status ${status}${reason ? " (" + reason + ")" : ""}`, "ok");
  say(b);
}
function cmdApprove(build, argv) {
  const b = readBuild(build), words = arg(argv, "--words");
  if (!words || !words.trim()) refuse('--words "<the user\'s reply, verbatim>" is required');
  if (b.stage !== "plan" || b.status !== "waiting") refuse(`approve needs stage plan and status waiting (now ${b.stage}, ${b.status})`);
  b.approved = { date: localDate(), words: words.trim() }; b.stage = "approved"; b.status = "running"; b.last_error = null;
  writeBuild(build, settle(build, b));
  appendLog(build, "approved", "approve", "ok: " + words.slice(0, 120));
  say(b);
}
function cmdReject(build, argv) {
  const b = readBuild(build), words = arg(argv, "--words") || "";
  if (b.stage !== "plan" || b.status !== "waiting") refuse(`reject needs stage plan and status waiting (now ${b.stage}, ${b.status})`);
  if (b.plan_rounds >= 3) { b.status = "stopped"; b.last_error = "no-approval"; }
  else b.status = "running";
  writeBuild(build, settle(build, b));
  appendLog(build, "plan", `reject (ask ${b.plan_rounds})`, b.status === "stopped" ? "stop no-approval" : "revise plan.md: " + words.slice(0, 120));
  say(b);
}
function cmdError(build, reason) {
  const b = readBuild(build);
  if (!STOPS.includes(reason)) refuse("reason must be one of " + STOPS.join("|"));
  if (b.status === "blocked" || b.status === "finished") refuse(`status is ${b.status}`);
  b.status = "stopped"; b.last_error = reason;
  writeBuild(build, settle(build, b));
  appendLog(build, b.stage, "stop", reason);
  say(b);
}
// counts one run of every check id the script evaluated; the breaker compares each failure with that id's last run
function cmdAttempt(build, which) {
  const b = readBuild(build);
  const file = which === "features" ? "checks/features.json" : which === "numbers" ? "checks/numbers.json" : null;
  if (!file) refuse("attempt features|numbers");
  const r = JSON.parse(readFileSync(join(build, file), "utf8"));
  const res = which === "features" ? r.results : { numbers: { result: r.result, first_failed: r.first_failed } };
  const log = existsSync(join(build, "LOG.md")) ? readFileSync(join(build, "LOG.md"), "utf8").split("\n") : [];
  const lastOf = (id) => { for (let i = log.length - 1; i >= 0; i--) { const m = log[i].split(" | "); if (m[2] && m[2].startsWith(`attempt ${id} run `)) return (m[3] || "").trim(); } return null; };
  if (which === "features" && Object.values(res).every((x) => x.result === "not-run")) {
    b.status = "no-browser"; b.last_error = "no-browser";
    writeBuild(build, settle(build, b)); appendLog(build, b.stage, "attempt features", "no-browser: every id not-run"); say(b); return;
  }
  const fails = [];
  let breaker = null, limit = null;
  for (const [id, x] of Object.entries(res)) {
    if (!(x.result === "pass" || x.result === "fail")) continue;
    b.attempts[id] = (b.attempts[id] || 0) + 1;
    const line = x.result === "pass" ? "pass" : "fail: " + clean(x.first_failed || "(no assertion text)");
    const before = lastOf(id);
    appendLog(build, b.stage, `attempt ${id} run ${b.attempts[id]}`, line);
    if (x.result === "fail") {
      fails.push(`${id}: ${clean(x.first_failed || "")}`);
      if (!breaker && before === line) breaker = id;
      if (!limit && b.attempts[id] >= MAX_RUNS) limit = `${id}: ${clean(x.first_failed || "")}`;
    }
  }
  if (b.status !== "finished") {
    if (breaker) { b.status = "blocked"; b.last_error = `breaker: ${breaker}`; }
    else if (limit) { b.status = "stopped"; b.last_error = limit; }
    else if (fails.length) b.last_error = fails[0];
    else if (b.last_error && (FEATURE_IDS.some((id) => b.last_error.startsWith(id + ":")) || b.last_error.startsWith("numbers:"))) {
      const other = which === "features" ? "checks/numbers.json" : "checks/features.json";
      let still = null; try { const o = JSON.parse(readFileSync(join(build, other), "utf8")); still = which === "features" ? (o.result === "fail" ? "numbers: " + o.first_failed : null) : Object.entries(o.results || {}).filter(([, v]) => v.result === "fail").map(([id, v]) => `${id}: ${v.first_failed}`)[0] || null; } catch (e) { /* the other check has not run */ }
      b.last_error = still;
    }
  }
  writeBuild(build, settle(build, b));
  say(b);
  if (b.status === "blocked") console.log(`BREAKER: ${breaker} failed the same way twice in a row. Stop and report.`);
  else if (b.status === "stopped") console.log(`STOP: ${b.last_error} (run ${MAX_RUNS} of ${MAX_RUNS}).`);
}

async function cmdUpgrade(build, argv) {
  const b = readBuild(build), has = (f) => existsSync(join(build, f));
  if (b.stage !== "verified") refuse(`upgrade needs a verified build (stage is ${b.stage}); finish it first`);
  let rt = 1; try { rt = +readFileSync(join(build, "runtime", "VERSION"), "utf8").trim() || 1; } catch (e) { /* runtime 1 */ }
  const story = JSON.parse(readFileSync(join(build, "story.json"), "utf8"));
  if (rt >= RUNTIME_VERSION && story.schema === 2) refuse("this build already runs runtime 2 with a schema 2 story");
  if (!has("context.json")) refuse("context.json is missing: run gather_context.mjs <root> \"<words>\" --out <build> first");
  const ctx = JSON.parse(readFileSync(join(build, "context.json"), "utf8"));
  if (!ctx.root || !existsSync(ctx.root)) refuse(`context.json names the root ${ctx.root || "(none)"}, which is not readable here`);
  console.log("context.json names a readable root and the proposal needs only that root, story.json and facts.json: the gatherer is not re-run.");
  let v = "v1", n = 2; while (existsSync(join(build, v))) v = `v1-${n++}`;
  mkdirSync(join(build, v));
  const backed = [];
  for (const f of ["index.html", "story.json", "plan.md", "drawing.mjs", "build.mjs", "build.json"]) if (has(f)) { copyFileSync(join(build, f), join(build, v, f)); backed.push(f); }
  const hadDrawing = has("drawing.mjs"), keep = !argv.includes("--new-drawing") && hadDrawing;
  if (has("drawing.mjs") && !keep) renameSync(join(build, "drawing.mjs"), join(build, v, "drawing.mjs"));
  const RT = join(SKILL, "assets", "runtime");
  mkdirSync(join(build, "runtime"), { recursive: true });
  for (const f of RUNTIME_FILES) copyFileSync(join(RT, f), join(build, "runtime", f));
  copyFileSync(join(SKILL, "scripts", "vendor", "iso-kit.mjs"), join(build, "runtime", "iso-kit.mjs"));
  copyFileSync(join(RT, "build.template.mjs"), join(build, "build.mjs"));
  const { propose } = await import("./pieces.mjs");
  const r = propose(build, story), draft = join(build, "story.proposed.json");
  writeFileSync(draft, JSON.stringify(r.story, null, 2) + "\n");
  const P = r.story, bds = P.breakdowns || [], micro = (P.steps || []).filter((s) => Array.isArray(s.micro));
  const partName = (id) => ((P.parts || []).find((p) => p.id === id) || {}).name || id;
  const lines = ["", "## Upgrade (runtime 2: depth)", `Backed up in ${v}/: ${backed.join(", ")}. Kept: the case, facts.json, the parts and the approved steps.`,
    `- Break-downs (${bds.length}): ` + bds.map((x) => `${x.id} (${partName(x.part)}, ${x.pieces.length} pieces)`).join("; "),
    `- Micro-process (${micro.length} steps): ` + micro.map((s) => `${s.id}: ${s.micro.map((m) => m.piece).join(" > ")}`).join("; "),
    `- Layout: ${P.layout} (the other choice is ${P.layout === "stations" ? "one-machine" : "stations"}: parts chained into one body)`,
    `- Drawing: ${keep ? "the build's own drawing.mjs is kept: the assembled machine looks as before; a generated pieces layer inside each part with a break-down shows while that part opens, explodes or plays its micro-process (--new-drawing would replace it with the generated default)" : hadDrawing ? `the build's drawing.mjs moved to ${v}/; the generated default draws every part from its pieces` : "the generated default draws every part from its pieces"}`,
    `- Draft: story.proposed.json (save it with facts.mjs story after the yes). New facts: ${r.added.length} (one where pointer per piece).`];
  let plan = readFileSync(join(build, "plan.md"), "utf8").replace(/\s+$/, "") + "\n" + lines.join("\n") + "\n";
  plan = plan.replace(/^Break-down views:.*$/m, "Break-down views: " + (bds.length ? bds.map((x) => x.id).join(", ") : "none"));
  writeFileSync(join(build, "plan.md"), plan);
  b.stage = "plan"; b.status = "waiting"; b.approved = null; b.attempts = {}; b.last_error = null; b.plan_rounds = 1;
  writeBuild(build, settle(build, b));
  appendLog(build, "plan", "new_build.mjs upgrade", `ok backup ${v}, ${bds.length} break-downs, ${micro.length} micro steps, ${r.added.length} facts; waiting for approval`);
  for (const l of r.report) console.log(l);
  console.log(lines.slice(1).join("\n"));
  console.log("NEXT: show the Upgrade section of plan.md and ask the user to approve it (new_build.mjs approve).");
}

function main(argv) {
  const [cmd, a1, a2] = argv;
  if (+process.versions.node.split(".")[0] < 18) { console.error("Node 18 or newer is needed."); process.exit(6); }
  try {
    if (cmd === "init") return cmdInit(argv.slice(1));
    if (!a1) { console.error("usage: see the header of new_build.mjs"); process.exit(2); }
    const build = resolve(a1);
    if (cmd === "show") return cmdShow(build);
    if (cmd === "stage") return cmdStage(build, a2);
    if (cmd === "status") return cmdStatus(build, a2, argv);
    if (cmd === "approve") return cmdApprove(build, argv);
    if (cmd === "reject") return cmdReject(build, argv);
    if (cmd === "error") return cmdError(build, a2);
    if (cmd === "attempt") return cmdAttempt(build, a2);
    if (cmd === "upgrade") return cmdUpgrade(build, argv).catch((e) => { console.error("error: " + e.message); process.exit(1); });
    console.error("unknown command " + cmd); process.exit(2);
  } catch (e) { console.error("error: " + e.message); process.exit(1); }
}
const isMain = () => { try { return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase(); } catch (e) { return false; } };
if (isMain()) main(process.argv.slice(2));
