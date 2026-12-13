// context-anatomy runtime: live.js. LIVE MODE ONLY: serve.mjs injects it (with live.css and the feeds config) into the
// page at response time; it is never written into index.html on disk. It listens to /events (Server-Sent Events) and
// feeds every event to CA.live.event(ev), the one live input of the page: ev = {t, trace, step, kind, value?, label?,
// shot?, by?, feed, source "<file>:<row>"}; kind start|end|value|shot|outcome|verdict|wait; step is a story.json step id
// (step ids never change after approval, so this hook stays valid).
// What the reader sees: a LIVE pill; following-live (each event with a step glides the Story to that step's marker:
// only between real events, never invented progress; any hand use of the Story bar pauses following, "Back to live"
// resumes); beams (a shot flies from its step's part toward the target ring; the outcome of the same trace lands it,
// miss = |actual - predicted|, inside or outside low-high); a card panel of traces (one trace's timeline with time,
// step, kind, value and source file:row; a row lights its part and jumps the Story; a verdict is shown as the claim of
// its source; a finished trace without a verdict says "no verdict" and marks no part); a waiting banner after
// idle_after_s without an event; a query bar (one SELECT or WITH, results capped at 500 rows). Every number shown comes
// from an event, a query result or facts.json.
(function () {
  const wait = () => (window.__caReady && window.CA && window.CA.story ? start() : setTimeout(wait, 50));
  wait();
  function start() {
    const CA = window.CA, S = CA.story, D = CA.D, STEPS = D.story.steps, $ = CA.$, esc = CA.esc, NS = "http://www.w3.org/2000/svg";
    const CFG = JSON.parse(document.getElementById("ca-live-config").textContent);
    const KINDS = ["start", "end", "value", "shot", "outcome", "verdict", "wait"];
    const IDX = Object.fromEntries(STEPS.map((s, i) => [s.id, i]));
    const SRC = Object.fromEntries((CFG.sources || []).map((s) => [s.id, s]));
    const partEl = (id) => (id ? CA.svg.querySelector(`[data-part="${CSS.escape(id)}"]`) : null);
    const partName = (id) => { const p = D.story.parts.find((x) => x.id === id); return p ? CA.txt(p.name) : id; };
    const stepLabel = (id) => (id in IDX ? `${IDX[id] + 1} · ${CA.cut(CA.txt(STEPS[IDX[id]].title), 34)}` : String(id || ""));
    const app = $("#app");

    // ------------------------------------------------------------------ the live layer's DOM
    const el = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
    const pill = el(`<div id="lvPill" class="lv-pill" role="status"><span class="lv-dot"></span><b id="lvMode">${CFG.mode === "replay" ? "REPLAY" : "LIVE"}</b><span id="lvClock" class="lv-clock">waiting for the first event</span><span id="lvFollow" class="lv-follow">following</span><button type="button" id="lvBack" hidden>Back to live</button><button type="button" id="lvTr" aria-pressed="false">Traces</button><button type="button" id="lvQ" aria-pressed="false">Query</button></div>`);
    const card = el(`<aside id="lvCard" class="lv-card" aria-label="Traces"><div class="lv-head"><b>Traces</b><span id="lvCounts" class="lv-counts"></span><button type="button" id="lvCardX" class="lv-x" aria-label="Close traces">Close</button></div><div id="lvTraces" class="lv-traces"></div><div id="lvDetail" class="lv-detail"></div><h4 class="lv-sub">Latest events</h4><div id="lvLatest" class="lv-latest"></div><h4 class="lv-sub" id="lvWorkH" hidden>Work log</h4><p id="lvWorkN" class="lv-note" hidden></p><div id="lvWork" class="lv-latest" hidden></div></aside>`);
    const qbar = el(`<section id="lvQuery" class="lv-query" aria-label="Query the run files"><form id="lvQf" class="lv-qf"><input id="lvQin" type="text" spellcheck="false" autocomplete="off" aria-label="SQL query" placeholder="SELECT kind, COUNT(*) FROM events GROUP BY kind"><button type="submit" id="lvQrun">Run</button><button type="button" id="lvQx" class="lv-x" aria-label="Close query">Close</button></form><div id="lvSaved" class="lv-saved"></div><div id="lvQout" class="lv-qout" hidden></div></section>`);
    const banner = el(`<div id="lvWait" class="lv-wait" role="status" hidden></div>`);
    for (const x of [pill, card, qbar, banner]) app.appendChild(x);
    document.body.classList.add("ca-live");
    $("#lvSaved").innerHTML = `<span class="lv-tables">tables: ${(CFG.tables || []).map(esc).join(", ")}</span>` + (CFG.queries || []).map((q, i) => `<button type="button" data-q="${i}">${esc(q.name)}</button>`).join("");

    // the stage leaves room for the card (laptop: right) and the query bar (laptop: bottom)
    const baseFree = CA.freeRect;
    CA.freeRect = () => {
      const r = baseFree();
      if (CA.phone()) return r;
      if (!$("#side").classList.contains("open") && card.classList.contains("open")) r.width = Math.max(220, r.width - (card.offsetWidth + 24));
      if (qbar.classList.contains("open")) r.height = Math.max(160, r.height - (qbar.querySelector("form").offsetHeight + 20));
      return r;
    };
    const panels = { card, qbar };
    function show(which, on) {
      const p = panels[which]; p.classList.toggle("open", on);
      $(which === "card" ? "#lvTr" : "#lvQ").setAttribute("aria-pressed", String(on));
      if (on && CA.phone()) { for (const [k, o] of Object.entries(panels)) if (k !== which) { o.classList.remove("open"); $(k === "card" ? "#lvTr" : "#lvQ").setAttribute("aria-pressed", "false"); } CA.side.close(); }
      S.refit();
    }
    $("#lvTr").onclick = () => show("card", !card.classList.contains("open"));
    $("#lvQ").onclick = () => { show("qbar", !qbar.classList.contains("open")); if (qbar.classList.contains("open") && !CA.phone()) $("#lvQin").focus(); };
    $("#lvCardX").onclick = () => show("card", false);
    $("#lvQx").onclick = () => show("qbar", false);
    if (!CA.phone()) { CA.side.close(); show("card", true); show("qbar", true); }

    // ------------------------------------------------------------------ the model: events and traces
    const events = [], traces = new Map();
    let received = 0, rejected = 0, ended = false, lastWall = Date.now(), lastEv = null, lastStepEv = null, selected = null, moves = 0;
    const traceOf = (id) => { if (!traces.has(id)) traces.set(id, { id, events: [], shot: null, outcome: null, verdicts: [], finished: false, last: 0 }); return traces.get(id); };
    function ingest(ev, backlog) {
      if (!ev || typeof ev.t !== "string" || !KINDS.includes(ev.kind) || (ev.step != null && !(ev.step in IDX))) { rejected++; return false; }
      received++; lastWall = Date.now(); lastEv = ev; events.push(ev); if (events.length > 20000) events.shift();
      if (ev.step != null) lastStepEv = ev;
      if (ev.trace != null) {
        const tr = traceOf(String(ev.trace));
        tr.events.push(ev); tr.last = received;
        if (ev.kind === "shot" && ev.shot) { tr.shot = ev; tr.beamAt = received; beamDirty.add(tr.id); }
        if (ev.kind === "outcome") { tr.outcome = ev; tr.finished = true; tr.beamAt = received; beamDirty.add(tr.id); }
        if (ev.kind === "end") tr.finished = true;
        if (ev.kind === "verdict") tr.verdicts.push(ev);
        dirtyTraces.add(tr.id);
      }
      if (!backlog) pendingMove = true;
      soon();
      return true;
    }

    // ------------------------------------------------------------------ following live: glide the Story to the event's step
    let following = true, glide = 0, pendingMove = false;
    function glideTo(i) {
      if (glide) cancelAnimationFrame(glide);
      const to = S.LAB[i]; moves++;
      $("#mode").textContent = `Step ${i + 1} · ${CA.txt(STEPS[i].title)}`;
      if (S.playing) S.pause();
      if (CA.reduced()) { S.seek(to); return; }
      const from = S.time(), t0 = performance.now(), d = 380;
      if (Math.abs(to - from) < 1e-6) { S.seek(to); return; }
      const tick = (now) => { const p = Math.min(1, (now - t0) / d), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; S.seek(from + (to - from) * e); glide = p < 1 ? requestAnimationFrame(tick) : 0; };
      glide = requestAnimationFrame(tick);
    }
    function setFollowing(on) {
      following = on;
      $("#lvFollow").textContent = on ? "following" : "paused";
      $("#lvBack").hidden = on;
      pill.classList.toggle("paused", !on);
      if (on && lastStepEv) glideTo(IDX[lastStepEv.step]);
    }
    const handStop = () => { if (following) { if (glide) { cancelAnimationFrame(glide); glide = 0; } setFollowing(false); } };
    const sbar = $("#sbar");
    for (const t of ["pointerdown", "input", "keydown"]) sbar.addEventListener(t, handStop, true);
    document.addEventListener("keydown", (e) => { if (e.target.closest && e.target.closest("input,textarea,select,#lvQuery")) return; if (["ArrowLeft", "ArrowRight", " "].includes(e.key)) handStop(); }, true);
    $("#lvBack").onclick = () => setFollowing(true);

    // ------------------------------------------------------------------ beams: shot -> target ring, landed by the outcome
    const VW = D.view[2], R = VW * 0.022;
    const gB = document.createElementNS(NS, "g"); gB.id = "lvBeams"; gB.setAttribute("class", "lv-beams");
    CA.svg.appendChild(gB);
    const boxOf = (id) => { const e = partEl(id); try { return e ? e.getBBox() : null; } catch (x) { return null; } };
    const anchor = (id) => { const b = boxOf(id); return b ? [b.x + b.width / 2, b.y + b.height * 0.2] : [D.view[0] + VW * 0.9, D.view[1] + D.view[3] * 0.2]; };
    const outSrc = (CFG.sources || []).find((s) => s.kind === "outcome");
    const ringPart = outSrc && outSrc.steps.length && outSrc.steps[0] in IDX ? STEPS[IDX[outSrc.steps[0]]].part : null;
    let RING = null;
    function ringAt(shotPart) {
      if (RING) return RING;
      const b = ringPart ? boxOf(ringPart) : null;
      let x = b ? b.x + b.width / 2 : D.view[0] + VW * 0.88, y = b ? b.y - R * 2.2 : D.view[1] + D.view[3] * 0.18;
      if (ringPart && ringPart === shotPart && b) x = b.x + b.width + R * 2.5;
      RING = [x, y];
      const g = document.createElementNS(NS, "g"); g.id = "lvRing"; g.setAttribute("class", "lv-ring");
      g.innerHTML = `<circle cx="${x}" cy="${y}" r="${R * 2.2}" class="lv-ring-out"/><circle cx="${x}" cy="${y}" r="${R}" class="lv-ring-in"/><circle cx="${x}" cy="${y}" r="${R * 0.12}" class="lv-ring-c"/><text x="${x}" y="${y - R * 2.5}" text-anchor="middle" class="lv-ring-t" font-size="${R * 0.62}">target: low to high</text>`;
      gB.appendChild(g);
      return RING;
    }
    const dec = (n) => { const s = String(n), i = s.indexOf("."); return i < 0 || /e/i.test(s) ? 0 : s.length - i - 1; };
    function missOf(tr) {
      const sh = tr.shot.shot, act = typeof tr.outcome.value === "number" ? tr.outcome.value : sh.actual;
      if (typeof act !== "number") return null;
      const d = Math.max(dec(sh.predicted), dec(act)), miss = Math.abs(act - sh.predicted);
      const has = typeof sh.low === "number" && typeof sh.high === "number";
      return { act, miss, text: miss.toFixed(Math.min(6, d)), has, inside: has ? act >= sh.low && act <= sh.high : null,
        norm: has ? (act >= sh.predicted ? (sh.high > sh.predicted ? (act - sh.predicted) / (sh.high - sh.predicted) : 2) : (sh.predicted > sh.low ? (sh.predicted - act) / (sh.predicted - sh.low) : 2)) : 1, up: act >= sh.predicted };
    }
    const beams = new Map();
    const quad = (a, c, b, t) => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
    function drawBeam(tr) {
      const shotStep = tr.shot.step, sp = shotStep in IDX ? STEPS[IDX[shotStep]].part : null;
      const a = anchor(sp), ring = ringAt(sp), dx = ring[0] - a[0], dy = ring[1] - a[1], len = Math.hypot(dx, dy) || 1;
      const c = [(a[0] + ring[0]) / 2, Math.min(a[1], ring[1]) - len * 0.3];
      let g = beams.get(tr.id);
      if (!g) { g = document.createElementNS(NS, "g"); g.setAttribute("data-trace", tr.id); }
      beams.delete(tr.id); beams.set(tr.id, g); gB.appendChild(g);
      const m = tr.outcome ? missOf(tr) : null;
      if (!m) {
        const t1 = 0.72, p1 = quad(a, c, ring, t1), c1 = [a[0] + (c[0] - a[0]) * t1, a[1] + (c[1] - a[1]) * t1];
        g.setAttribute("class", "lv-beam flying");
        g.innerHTML = `<path d="M${a[0].toFixed(1)} ${a[1].toFixed(1)}Q${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}"/><circle class="lv-head" cx="${p1[0].toFixed(1)}" cy="${p1[1].toFixed(1)}" r="${(R * 0.22).toFixed(2)}"/>`;
      } else {
        const ang = (m.up ? -1 : 1) * (Math.PI / 2) + (((hash(tr.id) % 100) / 100) - 0.5) * 1.6;
        const rr = Math.min(2.4, m.norm) * R, pt = [ring[0] + Math.cos(ang) * rr, ring[1] + Math.sin(ang) * rr];
        g.setAttribute("class", "lv-beam landed " + (m.has ? (m.inside ? "inside" : "outside") : "norange"));
        g.innerHTML = `<path d="M${a[0].toFixed(1)} ${a[1].toFixed(1)}Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${pt[0].toFixed(1)} ${pt[1].toFixed(1)}"/><circle class="lv-hit-dot" cx="${pt[0].toFixed(1)}" cy="${pt[1].toFixed(1)}" r="${(R * 0.2).toFixed(2)}"/><text class="lv-beam-t" x="${(ring[0] + R * 2.6).toFixed(1)}" y="${(ring[1] + R * 0.2).toFixed(1)}" font-size="${(R * 0.62).toFixed(2)}">${esc(tr.id)} miss ${esc(m.text)}${m.has ? (m.inside ? " · inside range" : " · outside range") : ""}</text>`;
      }
      g.dataset.miss = m ? m.text : "";
      g.dataset.range = m ? (m.has ? (m.inside ? "inside" : "outside") : "none") : "";
    }
    const hash = (s) => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
    // at most 20 beams: the newest 10 in flight, landed ones fill the rest (so landed shots stay visible); the rest fade out
    function fadeBeams() {
      const list = [...beams.entries()], fly = list.filter(([, g]) => g.classList.contains("flying")), keepFly = new Set(fly.slice(-10).map(([id]) => id));
      const land = list.filter(([, g]) => !g.classList.contains("flying")), keepLand = new Set(land.slice(-(20 - keepFly.size)).map(([id]) => id));
      for (const [id, g] of list) if (!keepFly.has(id) && !keepLand.has(id)) { g.remove(); beams.delete(id); }
      const kept = [...beams.values()], lastLanded = kept.filter((g) => !g.classList.contains("flying")).pop();
      kept.forEach((g, i) => { g.style.opacity = String(Math.max(0.15, 1 - (kept.length - 1 - i) * 0.045)); g.classList.toggle("newest", g === lastLanded); });
    }

    // ------------------------------------------------------------------ the card panel
    const dirtyTraces = new Set(), beamDirty = new Set();
    const tm = (t) => esc(String(t).replace("T", " ").replace(/(\.\d+)?(Z|[+-]\d\d:\d\d)$/, ""));
    const valText = (ev) => (ev.kind === "shot" && ev.shot ? `predicted ${ev.shot.predicted}${typeof ev.shot.low === "number" && typeof ev.shot.high === "number" ? ` (${ev.shot.low} to ${ev.shot.high})` : ""}` : ev.value != null && ev.value !== "" ? String(ev.value) : "");
    const claimBy = (ev) => ev.by || (SRC[ev.feed] && SRC[ev.feed].claim_by) || "source";
    function rowHtml(ev, i, where) {
      const what = ev.kind === "verdict" ? `<span class="lv-claim">${esc(claimBy(ev))}'s claim:</span> ${esc(ev.label || "")}` : `${esc(valText(ev))}${ev.label ? `${valText(ev) ? " · " : ""}${esc(ev.label)}` : ""}`;
      return `<button type="button" class="lv-row k-${esc(ev.kind)}" data-${where}="${i}"><span class="lv-t">${tm(ev.t)}</span><span class="lv-s">${esc(stepLabel(ev.step))}</span><span class="lv-k">${esc(ev.kind)}</span><span class="lv-v">${what}</span><code class="lv-src">${esc(ev.source || "")}</code></button>`;
    }
    function lightPart(id) { CA.$$(".part.lv-lit", CA.svg).forEach((x) => x.classList.remove("lv-lit")); const p = partEl(id); if (p) p.classList.add("lv-lit"); }
    function focusEvent(ev) {
      if (!ev || ev.step == null) return;
      handStop();
      const i = IDX[ev.step];
      lightPart(STEPS[i].part);
      S.jump(i);
    }
    function paintCulprit(tr) {
      CA.$$(".part.lv-culprit", CA.svg).forEach((x) => x.classList.remove("lv-culprit"));
      if (!tr || !tr.verdicts.length) return;
      const v = tr.verdicts[tr.verdicts.length - 1], p = v.step in IDX ? partEl(STEPS[IDX[v.step]].part) : null;
      if (p) p.classList.add("lv-culprit");
    }
    function chips(tr) {
      const out = [];
      if (tr.shot) out.push(`<span class="lv-chip">shot: ${esc(valText(tr.shot))}</span>`);
      if (tr.shot && tr.outcome) { const m = missOf(tr); if (m) out.push(`<span class="lv-chip ${m.has ? (m.inside ? "good" : "bad") : ""}">actual ${esc(String(m.act))} · miss ${esc(m.text)}${m.has ? (m.inside ? " · inside range" : " · outside range") : ""}</span>`); }
      else if (tr.shot) out.push(`<span class="lv-chip">in flight</span>`);
      else if (tr.outcome) out.push(`<span class="lv-chip">outcome ${esc(valText(tr.outcome))}</span>`);
      if (tr.verdicts.length) { const v = tr.verdicts[tr.verdicts.length - 1]; out.push(`<span class="lv-chip claim">${esc(claimBy(v))}'s claim</span>`); }
      else if (tr.finished) out.push(`<span class="lv-chip none">no verdict</span>`);
      return out.join("");
    }
    function renderDetail() {
      const box = $("#lvDetail"), tr = selected && traces.get(selected);
      if (!tr) { box.innerHTML = `<p class="lv-empty">Pick a trace to see its timeline.</p>`; paintCulprit(null); return; }
      const v = tr.verdicts[tr.verdicts.length - 1];
      const culprit = v && v.step in IDX ? `<p class="lv-note">Marked part: ${esc(partName(STEPS[IDX[v.step]].part))}. The ${esc(claimBy(v))} claims the cause lies here (a claim, not a proven cause).</p>` : tr.finished && !v ? `<p class="lv-note">No verdict for this trace: no part is marked as the cause.</p>` : "";
      box.innerHTML = `<h3>Trace ${esc(tr.id)}</h3><div class="lv-chips">${chips(tr)}</div>${culprit}<div class="lv-rows">${tr.events.map((ev, i) => rowHtml(ev, i, "ti")).join("")}</div>`;
      box.querySelectorAll("[data-ti]").forEach((b) => (b.onclick = () => focusEvent(tr.events[+b.dataset.ti])));
      paintCulprit(tr);
    }
    function select(id) { selected = id == null ? null : String(id); renderTraces(); renderDetail(); }
    function renderTraces() {
      const list = [...traces.values()].sort((a, b) => b.last - a.last).slice(0, 30);
      $("#lvTraces").innerHTML = list.map((tr) => `<button type="button" class="lv-tr${tr.id === selected ? " sel" : ""}" data-tr="${esc(tr.id)}"><b>${esc(tr.id)}</b>${chips(tr)}</button>`).join("") || `<p class="lv-empty">No trace yet.</p>`;
      $("#lvTraces").querySelectorAll("[data-tr]").forEach((b) => (b.onclick = () => select(b.dataset.tr)));
    }
    function renderLatest() {
      const last = events.slice(-4).reverse();
      $("#lvLatest").innerHTML = last.map((ev, i) => rowHtml(ev, i, "li")).join("");
      $("#lvLatest").querySelectorAll("[data-li]").forEach((b) => (b.onclick = () => { const ev = last[+b.dataset.li]; if (ev.trace != null) select(ev.trace); focusEvent(ev); }));
    }
    // the work log lane: real-time events of a sim-clock run that have no join; shown, counted, never on the clock
    const work = { n: (CFG.worklog && CFG.worklog.n) || 0, items: (CFG.worklog && CFG.worklog.items) || [] };
    function renderWork() {
      const on = work.n > 0; $("#lvWorkH").hidden = $("#lvWorkN").hidden = $("#lvWork").hidden = !on; if (!on) return;
      $("#lvWorkN").textContent = `${work.n} real-time event${work.n === 1 ? "" : "s"} with no place on the ${CFG.clock === "sim" ? "simulated" : "run"} clock (no join): listed here, not on the Story.`;
      $("#lvWork").innerHTML = work.items.slice(-5).reverse().map((ev) => `<div class="lv-row k-${esc(ev.kind)}"><span class="lv-t">${esc(String(ev.t).replace("T", " "))}</span><span class="lv-s">${esc(ev.label || ev.kind)}</span><span class="lv-k">${esc(ev.kind)}</span><span class="lv-src">${esc(ev.source || "")}</span></div>`).join("");
    }
    function counts() {
      let fly = 0, landed = 0, inside = 0;
      for (const tr of traces.values()) if (tr.shot) { if (tr.outcome) { landed++; const m = missOf(tr); if (m && m.inside) inside++; } else fly++; }
      return { fly, landed, inside };
    }

    // ------------------------------------------------------------------ one render per frame, however many events came
    let queued = false;
    function soon() { if (!queued) { queued = true; requestAnimationFrame(render); } }
    function render() {
      queued = false;
      const redraw = [...beamDirty].map((id) => traces.get(id)).filter((tr) => tr && tr.shot).sort((a, b) => a.beamAt - b.beamAt);
      for (const tr of redraw) drawBeam(tr);
      if (beamDirty.size) fadeBeams();
      beamDirty.clear();
      if (selected == null && traces.size) { const last = [...traces.values()].sort((a, b) => b.last - a.last)[0]; selected = last.id; }
      const redoDetail = selected != null && dirtyTraces.has(selected);
      dirtyTraces.clear();
      const c = counts();
      $("#lvCounts").textContent = `in flight ${c.fly} · landed ${c.landed}`;
      $("#lvClock").textContent = lastEv ? `${CFG.mode === "replay" ? (CFG.clock === "sim" ? "replay, sim clock" : "replay clock") : CFG.clock === "sim" ? "last event, sim clock" : "last event"} ${String(lastEv.t).replace("T", " ")}${ended ? " · ended" : ""}` : "waiting for the first event";
      renderLatest(); renderWork(); renderTraces(); if (redoDetail || !$("#lvDetail").firstChild) renderDetail();
      if (pendingMove && following && lastStepEv) glideTo(IDX[lastStepEv.step]);
      pendingMove = false;
      checkIdle();
    }

    // ------------------------------------------------------------------ waiting banner
    function checkIdle() {
      const idle = (CA.live.config.idle_after_s || 300) * 1000;
      let msg = "";
      if (lastEv && lastEv.kind === "wait") msg = `waiting since ${lastEv.t}${lastEv.label ? ": " + lastEv.label : ""}`;
      else if (lastEv && Date.now() - lastWall >= idle) msg = `waiting since ${lastEv.t}, last: ${lastEv.label || `${lastEv.kind} at ${stepLabel(lastEv.step)}`}${lastEv.trace != null ? ` (${lastEv.trace})` : ""}`;
      banner.hidden = !msg; banner.textContent = msg;
    }
    setInterval(checkIdle, 500);

    // ------------------------------------------------------------------ query bar
    async function runSql(sql) {
      const out = $("#lvQout"); out.hidden = false; $("#lvQin").value = sql; out.innerHTML = `<p class="lv-empty">Running...</p>`;
      let r;
      try { const res = await fetch("/query", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ sql }) }); r = await res.json(); }
      catch (e) { r = { error: "The server did not answer. Is serve.mjs still running?" }; }
      if (r.error) { out.innerHTML = `<p class="lv-err">${esc(r.error)}</p>`; return r; }
      out.innerHTML = `<p class="lv-qinfo">${r.rows.length} row${r.rows.length === 1 ? "" : "s"}${r.capped ? ` (capped: only the first ${r.cap} rows are shown)` : ""}</p><div class="lv-tablebox"><table><thead><tr>${r.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${r.rows.map((row) => `<tr>${row.map((v) => `<td>${esc(v == null ? "" : v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      return r;
    }
    $("#lvQf").onsubmit = (e) => { e.preventDefault(); const s = $("#lvQin").value.trim(); if (s) runSql(s); };
    $("#lvSaved").querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => { const q = CFG.queries[+b.dataset.q]; $("#lvQin").value = q.sql; runSql(q.sql); }));

    // ------------------------------------------------------------------ the event stream
    let backlogMode = false;
    const es = new EventSource("/events");
    es.addEventListener("hello", (m) => { const h = JSON.parse(m.data); backlogMode = h.mode === "watch" && h.backlog > 0; pill.classList.remove("lost"); });
    es.addEventListener("ready", () => { if (backlogMode) { backlogMode = false; pendingMove = true; soon(); } CA.live.ready = true; });
    es.addEventListener("worklog", (m) => { try { work.items.push(JSON.parse(m.data)); work.n++; if (work.items.length > 200) work.items.shift(); soon(); } catch (e) { rejected++; } });
    es.addEventListener("end", () => { ended = true; es.close(); soon(); });
    es.onmessage = (m) => { let ev; try { ev = JSON.parse(m.data); } catch (e) { rejected++; return; } const back = !!ev.backlog; delete ev.backlog; ingest(ev, back); };
    es.onerror = () => { if (!ended) pill.classList.add("lost"); };

    CA.live = {
      config: CFG, event: (ev) => ingest(ev, false), select, follow: () => setFollowing(true), focusEvent, runSql, show,
      get following() { return following; }, get received() { return received; }, get rejected() { return rejected; }, get ended() { return ended; },
      get moves() { return moves; }, get selected() { return selected; }, get lastStepEvent() { return lastStepEv; }, traces, events, ready: false,
      missOf, idx: IDX, work,
    };
    S.refit();
    soon();
  }
})();
