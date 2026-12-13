// context-anatomy runtime: story.js. ONE Story timeline for the whole page. Every step of story.json is a segment;
// its end is a marker (a label s1..sN on the GSAP master timeline when GSAP is loaded). The camera, the workpiece and
// the part lights are a pure function of the Story time, so the scrubber and the machine can never disagree. Play runs
// the time forward and pauses by itself at the next marker, where the step's sidebar opens; "Play through" runs on.
// Prev/Next and the ticks jump to markers; speed Slow/Normal/Fast; #story=n deep-links to a step. Reduced motion:
// Play jumps from marker to marker. A drawing may add its own tweens per step through window.CA_MOTION[stepId].
// Micro-process (story schema 2, step field `micro`): while a step plays, its part opens (pieces and lid move along
// their data-spread), the listed pieces light in order (.pc.mon, then .mdone) and a token moves piece to piece. It is
// part of the same pure function of Story time, so scrubbing shows every sub-step; a step with micro frames its part.
(function () {
  const CA = window.CA, D = CA.D, S = D.story, $ = CA.$, $$ = CA.$$, esc = CA.esc, txt = CA.txt, svg = CA.svg;
  const STEPS = S.steps, N = STEPS.length, NS = "http://www.w3.org/2000/svg";
  const DUR = STEPS.map((s) => Math.max(1, Math.min(8, Number(s.duration) || (Array.isArray(s.micro) && s.micro.length ? 2 + 0.75 * s.micro.length : 2.4))));
  const BD = Object.fromEntries((S.breakdowns || []).map((b) => [b.part, b]));
  const LAB = []; let acc = 0; DUR.forEach((d, i) => { acc += d; LAB[i] = +acc.toFixed(4); });
  const TOTAL = LAB[N - 1];
  const VIEW = { x: D.view[0], y: D.view[1], w: D.view[2], h: D.view[3] };
  const partEl = (id) => svg.querySelector(`[data-part="${CSS.escape(id)}"]`);
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const clamp = (v) => Math.max(0, Math.min(1, v));
  let CAMS = {}, ANCH = {}, WPL = [], MIC = [];
  // a pieces layer (an owner's drawing.mjs plus generated pieces) sits over its part: as wide as the part's own body,
  // standing on its bottom edge; measured before the cameras so it adds nothing to them while hidden
  function placeLayers() {
    for (const ly of svg.querySelectorAll(".part > .pclayer")) {
      ly.removeAttribute("transform");
      let u = null;
      for (const c of ly.parentNode.children) { if (c === ly || c.tagName === "text") continue; let b; try { b = c.getBBox(); } catch (e) { continue; } if (!b.width && !b.height) continue; u = u ? { x0: Math.min(u.x0, b.x), y0: Math.min(u.y0, b.y), x1: Math.max(u.x1, b.x + b.width), y1: Math.max(u.y1, b.y + b.height) } : { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height }; }
      let lb; try { lb = ly.getBBox(); } catch (e) { continue; }
      if (!u || !lb.width) continue;
      const s = Math.min(((u.x1 - u.x0) * 1.5) / lb.width, ((u.y1 - u.y0) * 2.6) / lb.height);
      ly.setAttribute("transform", `translate(${((u.x0 + u.x1) / 2 - (lb.x + lb.width / 2) * s).toFixed(2)} ${(u.y1 - (lb.y + lb.height) * s).toFixed(2)}) scale(${s.toFixed(4)})`);
    }
  }
  function measure() {
    placeLayers();
    CAMS = {}; ANCH = {};
    for (const p of S.parts) {
      const el = partEl(p.id); let b = null;
      try { b = el ? el.getBBox() : null; } catch (e) { b = null; }
      if (D.cams[p.id]) { const [x, y, w, h] = D.cams[p.id]; CAMS[p.id] = { x, y, w, h }; }
      else if (b) { const w = Math.max(b.width * 1.8, VIEW.w * 0.3), h = Math.max(b.height * 1.8, VIEW.h * 0.3); CAMS[p.id] = { x: b.x + b.width / 2 - w / 2, y: b.y + b.height / 2 - h / 2, w, h }; }
      if (D.anchors[p.id]) ANCH[p.id] = D.anchors[p.id];
      else if (b) ANCH[p.id] = [b.x + b.width / 2, b.y + b.height * 0.2];
    }
    // the micro-process of each step: the drawn piece elements, their anchors, and the part's moving elements
    MIC = STEPS.map((s) => {
      const bd = BD[s.part]; if (!bd || !Array.isArray(s.micro) || !s.micro.length) return null;
      // a piece's anchor in the stage's own coordinates (a pieces layer is scaled and moved), k = its scale
      const rootM = svg.getScreenCTM();
      const items = s.micro.map((m) => { const el = svg.querySelector(`[data-piece="${CSS.escape(bd.id + "/" + m.piece)}"]`); let b = null; try { b = el ? el.getBBox() : null; } catch (e) { b = null; } if (!b) return { id: m.piece, el, at: null };
        const pm = el.parentNode.getScreenCTM(), M2 = rootM && pm ? rootM.inverse().multiply(pm) : null, pt = [b.x + b.width / 2, b.y + Math.min(b.height * 0.35, 6)];
        return { id: m.piece, el, k: M2 ? Math.hypot(M2.a, M2.b) : 1, at: M2 ? [M2.a * pt[0] + M2.c * pt[1] + M2.e, M2.b * pt[0] + M2.d * pt[1] + M2.f] : pt }; }).filter((x) => x.el && x.at);
      const pe = partEl(s.part), movers = pe ? [...pe.querySelectorAll("[data-spread]")].map((el) => ({ el, v: el.getAttribute("data-spread").split(/\s+/).map(Number), pop: (el.getAttribute("data-pop") || "0 0").split(/\s+/).map(Number) })) : [];
      const all = pe ? [...pe.querySelectorAll(".pc")] : [];
      const layer = pe ? pe.querySelector(":scope > .pclayer") : null;
      // a pieces layer gets its own close-up camera and a card spot above it (the owner's cameras frame the station)
      let cam = null, anchor = null;
      if (layer && rootM) { try { const lb = layer.getBBox(), m = rootM.inverse().multiply(layer.getScreenCTM()), xs = [lb.x, lb.x + lb.width].map((x) => m.a * x + m.e), ys = [lb.y, lb.y + lb.height].map((y) => m.d * y + m.f);
        const bw = xs[1] - xs[0], bh = ys[1] - ys[0], w = Math.max(bw * 2.6, VIEW.w * 0.2), h = Math.max(bh * 1.9, VIEW.h * 0.2);
        cam = { x: (xs[0] + xs[1]) / 2 - w / 2, y: (ys[0] + ys[1]) / 2 - h / 2, w, h }; anchor = [xs[1] + bw * 0.4, ys[0] + bh * 0.3]; } catch (e) { cam = null; } }
      return items.length ? { part: s.part, items, movers, all, pe, layer, cam, anchor } : null;
    });
  }
  const camId = (i) => STEPS[i].camera || (MIC[i] ? STEPS[i].part : null);
  const camOf = (i) => (i < 0 ? VIEW : MIC[i] && MIC[i].cam ? MIC[i].cam : !camId(i) || !CAMS[camId(i)] ? VIEW : CAMS[camId(i)]);
  const anchorOf = (i) => { if (i >= 0 && MIC[i] && MIC[i].anchor) return MIC[i].anchor; for (let j = Math.max(0, i); j >= 0; j--) if (ANCH[STEPS[j].part]) return ANCH[STEPS[j].part]; return [VIEW.x + VIEW.w / 2, VIEW.y + VIEW.h / 2]; };
  // the one workpiece: a card that rides from part to part; its label is what it has become at that step. It keeps
  // about the same size on screen while the camera zooms in.
  const wp = document.createElementNS(NS, "g"); wp.id = "ca-wp";
  const ww = VIEW.w * 0.11, wh = VIEW.w * 0.028, fs = Math.max(6, VIEW.w * 0.0105);
  wp.innerHTML = `<path class="wp-pin" d="M0 0L${-wh * 0.35} ${-wh * 0.7}H${wh * 0.35}Z"/><rect class="wp-card" x="${-ww / 2}" y="${-wh * 0.7 - wh}" width="${ww}" height="${wh}" rx="${wh * 0.25}"/><text class="wp-t" x="0" y="${-wh * 0.7 - wh * 0.32}" text-anchor="middle" font-size="${fs}"></text>`;
  if (S.workpiece !== false) svg.appendChild(wp);
  // the micro token: a small lit bead that walks from piece to piece inside the open part
  const tok = document.createElementNS(NS, "g"); tok.id = "ca-mtok"; tok.style.display = "none";
  tok.innerHTML = `<circle class="mtok-ring" r="${(VIEW.w * 0.006).toFixed(2)}"/><circle class="mtok" r="${(VIEW.w * 0.0034).toFixed(2)}"/>`;
  svg.appendChild(tok);
  { let last = S.workpiece_start || ""; WPL = STEPS.map((s) => (last = s.workpiece != null ? s.workpiece : last)); }

  // ------------------------------------------------------------------ the master timeline and the time -> picture map
  let t = 0, master = null;
  function buildMaster() {
    if (!CA.hasGsap()) return;
    if (master) master.kill();
    master = gsap.timeline({ paused: true });
    STEPS.forEach((s, i) => { const at = i ? LAB[i - 1] : 0; const M = window.CA_MOTION; if (M && typeof M[s.id] === "function") { try { M[s.id](master, at, DUR[i], api); } catch (e) { console.warn("motion " + s.id + ": " + e.message); } } master.addLabel("s" + (i + 1), LAB[i]); });
    master.set({}, {}, TOTAL);
  }
  const stepAt = (x) => { for (let i = 0; i < N; i++) if (LAB[i] >= x - 1e-4) return i; return N - 1; };
  const atMarker = (x) => Math.abs(LAB[stepAt(x)] - x) < 2e-3;
  let lit = null, lastKey = "";
  function picture(x) {
    const i = stepAt(x), s0 = i ? LAB[i - 1] : 0, p = clamp((x - s0) / DUR[i]);
    const a = camOf(i - 1), b = camOf(i), e = ease(clamp(p / 0.45)), lw = Math.exp(Math.log(a.w) + (Math.log(b.w) - Math.log(a.w)) * e), lh = (lw * (a.h + (b.h - a.h) * e)) / (a.w + (b.w - a.w) * e);
    const cx = a.x + a.w / 2 + (b.x + b.w / 2 - a.x - a.w / 2) * e, cy = a.y + a.h / 2 + (b.y + b.h / 2 - a.y - a.h / 2) * e;
    CA.labelFocus = camId(i) ? STEPS[i].part : null;
    CA.fit({ x: cx - lw / 2, y: cy - lh / 2, w: lw, h: lh }); CA.setVB();
    const A = anchorOf(i - 1), B = anchorOf(i), e2 = ease(clamp((p - 0.25) / 0.6));
    wp.setAttribute("transform", `translate(${(A[0] + (B[0] - A[0]) * e2).toFixed(2)} ${(A[1] + (B[1] - A[1]) * e2).toFixed(2)}) scale(${Math.max(0.35, Math.min(1, lw / VIEW.w)).toFixed(4)})`);
    const label = txt(p >= 0.85 || i === 0 ? WPL[i] : WPL[i - 1]);
    wp.style.display = label ? "" : "none";
    const key = i + "|" + label;
    if (key !== lastKey) {
      lastKey = key; $("text", wp).textContent = CA.cut(label, 22);
      if (lit) lit.classList.remove("on");
      lit = STEPS[i].part ? partEl(STEPS[i].part) : null; if (lit) lit.classList.add("on");
    }
  }
  // micro state at time x: which step, how open its part is, which item is lit (-1 none), where the token is
  let microPart = null, microState = null, hyEl = null;
  function microAt(x) {
    const i = stepAt(x), M = MIC[i]; if (!M) return { step: i, open: 0, j: -1, piece: null };
    const p = clamp((x - (i ? LAB[i - 1] : 0)) / DUR[i]), n = M.items.length, open = ease(clamp((p - 0.04) / 0.14));
    const q = clamp((p - 0.2) / 0.72), j = p < 0.2 ? -1 : Math.min(n - 1, Math.floor(q * n)), local = j < 0 ? 0 : clamp(q * n - j);
    return { step: i, open, j, local, piece: j >= 0 ? M.items[j].id : null };
  }
  function micro(x) {
    const st = microAt(x), M = MIC[st.step];
    const part = M ? M.part : null;
    // a new step: clear the lit and done marks of the last one (two steps on one part share pieces); a new part: also its moves
    if (microPart && microPart !== M) { for (const el of microPart.all) el.classList.remove("mon", "mdone"); if (microPart.part !== part) for (const m of microPart.movers) m.el.removeAttribute("transform"); }
    microPart = M; microState = st;
    const hy = M && M.layer ? M.pe : null;
    if (hyEl && hyEl !== hy) hyEl.style.removeProperty("--hy");
    hyEl = hy; if (hy) hy.style.setProperty("--hy", st.open.toFixed(3));
    if (!M) { tok.style.display = "none"; return; }
    // open: every mover along its spread; the acting piece also pops out (the one before it slides back)
    const pe2 = ease(clamp(st.local / 0.3)), popOf = (el) => { const k2 = M.items.findIndex((it) => it.el === el); return k2 < 0 || st.j < 0 ? 0 : k2 === st.j ? pe2 : k2 === st.j - 1 && M.items[k2].el !== M.items[st.j].el ? 1 - pe2 : 0; };
    const off = new Map(M.movers.map((m) => { const q = popOf(m.el); return [m.el, [m.v[0] * st.open + m.pop[0] * q * st.open, m.v[1] * st.open + m.pop[1] * q * st.open]]; }));
    for (const m of M.movers) { const o = off.get(m.el); m.el.setAttribute("transform", `translate(${o[0].toFixed(2)} ${o[1].toFixed(2)})`); }
    M.items.forEach((it, k) => { it.el.classList.toggle("mon", k === st.j); it.el.classList.toggle("mdone", st.j >= 0 && k < st.j); });
    if (st.j < 0 || st.open <= 0.01) { tok.style.display = "none"; return; }
    const from = M.items[Math.max(0, st.j - 1)], to = M.items[st.j], e = st.j === 0 ? 1 : ease(clamp(st.local / 0.35));
    const sp = (it) => (off.get(it.el) || [0, 0]).map((v) => v * (it.k || 1));
    const a = [from.at[0] + sp(from)[0], from.at[1] + sp(from)[1]], b = [to.at[0] + sp(to)[0], to.at[1] + sp(to)[1]];
    tok.style.display = ""; tok.setAttribute("transform", `translate(${(a[0] + (b[0] - a[0]) * e).toFixed(2)} ${(a[1] + (b[1] - a[1]) * e).toFixed(2)})`);
    svg.appendChild(tok);
  }
  // an open step sidebar always shows the step the Story is on (scrub, play, or a seek from code)
  function syncSide(i) { const c = CA.side && CA.side.cur; if (c && c.kind === "step" && c.i !== i && $("#side").classList.contains("open")) CA.side.openStep(i, true); }
  function seek(x) { t = Math.max(0, Math.min(TOTAL, x)); if (master) master.time(t); picture(t); micro(t); CA.fixLabels(); ui(t); syncSide(stepAt(t)); }

  // ------------------------------------------------------------------ the Story bar
  const bar = $("#sbar"), scrub = $("#scrub"), btnPlay = $("#stPlay"), sN = $("#stN"), sT = $("#stT"), ticksBox = $("#stTicks");
  ticksBox.innerHTML = LAB.map((x, i) => `<button type="button" class="stick${STEPS[i].branch ? " branch" : ""}" data-i="${i}" style="--p:${(x / TOTAL).toFixed(5)}" aria-label="Step ${i + 1}: ${esc(txt(STEPS[i].title))}" data-n="${i + 1} · ${esc(txt(STEPS[i].title))}"></button>`).join("");
  $$(".stick", ticksBox).forEach((b) => (b.onclick = () => jump(+b.dataset.i)));
  let lastStep = -1;
  function ui(x) {
    const i = stepAt(x);
    scrub.value = Math.round((x / TOTAL) * 10000);
    scrub.style.setProperty("--fill", ((x / TOTAL) * 100).toFixed(2) + "%");
    scrub.setAttribute("aria-valuetext", `Step ${i + 1} of ${N}: ${txt(STEPS[i].title)}`);
    sN.textContent = `${i + 1} / ${N}`; sT.textContent = txt(STEPS[i].title);
    const T = $$(".stick", ticksBox);
    if (i !== lastStep) { T.forEach((b, j) => { b.classList.toggle("cur", j === i); b.classList.toggle("done", j < i); }); lastStep = i; }
    T[i].classList.toggle("done", atMarker(x));
  }
  let playing = false, raf = 0, speed = 1, thru = false, target = 0, lastTs = 0, seen = 0;
  function setPlaying(on) { playing = on; btnPlay.setAttribute("aria-label", on ? "Pause" : "Play"); btnPlay.innerHTML = on ? "&#10074;&#10074; <span>Pause</span>" : "&#9654; <span>Play</span>"; bar.classList.toggle("playing", on); }
  function pause() { if (raf) cancelAnimationFrame(raf); raf = 0; if (playing) setPlaying(false); }
  const hash = (i) => history.replaceState(null, "", `#story=${i + 1}`);
  function arrive(i, quiet) { pause(); seek(LAB[i]); CA.side.openStep(i, quiet); hash(i); }
  function run(to, dur, done) {
    // time runs forward by the clock (dur null) or eases to a marker in dur seconds (a jump)
    const from = t, t0 = performance.now(); lastTs = t0;
    const tick = (now) => {
      let x;
      if (dur == null) { x = Math.min(to, t + (Math.min(0.1, (now - lastTs) / 1000)) * speed); lastTs = now; }
      else x = from + (to - from) * ease(clamp((now - t0) / 1000 / dur));
      seek(x);
      if (thru && dur == null) { const j = stepAt(x); if (j !== seen && LAB[seen] <= x + 1e-6) { CA.side.openStep(seen, true); seen = j; } }
      if (Math.abs(x - to) < 1e-9) { raf = 0; done(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function play() {
    if (playing) return;
    CA.zoom.resetZoom(); if (CA.bd && CA.bd.isOpen) CA.bd.close();
    if (t >= TOTAL - 1e-3) seek(0);
    const i = Math.min(N - 1, atMarker(t) ? stepAt(t) + 1 : stepAt(t));
    if (CA.reduced()) { arrive(i); return; }
    target = thru ? TOTAL : LAB[i]; seen = stepAt(t);
    setPlaying(true);
    run(target, null, () => { setPlaying(false); arrive(stepAt(target)); });
  }
  function toggle() { if (playing) pause(); else play(); }
  function jump(j) {
    j = Math.max(0, Math.min(N - 1, j)); pause(); CA.zoom.resetZoom();
    if (CA.reduced() || Math.abs(LAB[j] - t) > 12) { arrive(j); return; }
    run(LAB[j], 0.5, () => arrive(j));
  }
  const next = () => jump(atMarker(t) ? stepAt(t) + 1 : stepAt(t));
  const prev = () => { const i = stepAt(t); if (i === 0) { pause(); seek(0); return; } jump(i - 1); };
  btnPlay.onclick = toggle; $("#stNext").onclick = next; $("#stPrev").onclick = prev;
  // the scrubber has 10,000 positions: a position within one of a marker lands exactly on that marker
  scrub.addEventListener("input", () => { pause(); let x = (+scrub.value / 10000) * TOTAL; const j = LAB.reduce((b, y, k) => (Math.abs(y - x) < Math.abs(LAB[b] - x) ? k : b), 0); if (Math.abs(LAB[j] - x) <= TOTAL / 10000 + 1e-9) x = LAB[j]; seek(x); });
  scrub.addEventListener("change", () => { const i = stepAt(t); CA.side.openStep(i, true); hash(i); });
  scrub.addEventListener("keydown", (ev) => { if (ev.key === "ArrowRight" || ev.key === "ArrowUp") { ev.preventDefault(); next(); } else if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") { ev.preventDefault(); prev(); } else if (ev.key === " ") { ev.preventDefault(); toggle(); } });
  $("#stThru").onchange = (ev) => { thru = ev.target.checked; if (playing) { pause(); play(); } };
  function setSpeed(v) { speed = Math.max(0.1, Math.min(16, +v || 1)); $$(".speeds button").forEach((x) => x.setAttribute("aria-pressed", +x.dataset.sp === speed)); }
  $$(".speeds button").forEach((b) => (b.onclick = () => setSpeed(+b.dataset.sp)));
  document.addEventListener("keydown", (ev) => {
    if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || (CA.bd && CA.bd.isOpen)) return;
    const tg = ev.target;
    if (tg.closest && tg.closest("input,select,textarea,#side") && tg !== scrub) return;
    if (ev.key === " " && !(tg.closest && tg.closest("button,[role=button]"))) { ev.preventDefault(); toggle(); }
    else if (ev.key === "ArrowRight") { ev.preventDefault(); next(); }
    else if (ev.key === "ArrowLeft") { ev.preventDefault(); prev(); }
  });
  // a click on a part of the machine opens that part's sidebar
  svg.addEventListener("click", (ev) => { const p = ev.target.closest("[data-part]"); if (!p) return; pause(); CA.side.openPart(p.dataset.part); });
  svg.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { const p = ev.target.closest("[data-part]"); if (p) { ev.preventDefault(); pause(); CA.side.openPart(p.dataset.part); } } });
  const refit = () => picture(t);
  (function sizes() {
    const set = () => { const r = document.documentElement.style; r.setProperty("--hudH", $("#hud").offsetHeight + "px"); r.setProperty("--barH", $("#sbar").offsetHeight + "px"); refit(); };
    if (typeof ResizeObserver !== "undefined") { const ro = new ResizeObserver(set); ro.observe($("#hud")); ro.observe($("#sbar")); ro.observe($("#stage")); }
    window.addEventListener("resize", set); set();
  })();
  const fromHash = () => { const m = /story=(\d+)/.exec(location.hash); return m ? Math.max(1, Math.min(N, +m[1])) - 1 : null; };
  window.addEventListener("hashchange", () => { const n = fromHash(); if (n != null) arrive(n); else if (CA.bd) CA.bd.fromHash(); });
  const api = { STEPS, N, LAB, TOTAL, DUR, time: () => t, get playing() { return playing; }, get master() { return master; }, get speed() { return speed; },
    seek, play, pause, toggle, jump, next, prev, arrive, stepAt, atMarker, refit, setSpeed, microAt, get MIC() { return MIC; }, get microState() { return microState; }, ready: false };
  CA.story = api;
  if (CA.hasGsap()) { const mm = gsap.matchMedia(); mm.add("(prefers-reduced-motion: reduce)", () => { pause(); }); }
  CA.boot = () => {
    measure(); buildMaster(); seek(0);
    const n = fromHash();
    if (n != null) arrive(n);
    else if (/breakdown=/.test(location.hash) && CA.bd) { CA.side.openStep(0, true); CA.bd.fromHash(); }
    else CA.side.openStep(0, true);
    api.ready = true; window.__caReady = true;
  };
})();
