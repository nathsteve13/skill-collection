// context-anatomy runtime: breakdown.js. A break-down view takes one part of the machine apart. Its pieces fly out of
// the assembled pose into a grid (staggered springs; a cut to the end pose under reduced motion), and every piece can
// be dragged anywhere. A short press, Enter, or a drop on the tray opens the piece's sidebar. Reassemble springs them
// back. Esc or Back returns to the machine at the same Story time. Hash: #breakdown=<id>. Double-click a part that
// has a break-down to open it. "Play this part" (shown when a step on this part has a micro list) plays that step's
// micro-process on the pieces where they lie: each listed piece lights in order and a token walks between them; under
// reduced motion the light steps from piece to piece without the walk. The pieces of the default machine are drawn in
// the machine's own coordinates, so the first pose is the assembled part and Reassemble puts it back together.
(function () {
  const CA = window.CA, D = CA.D, S = D.story, $ = CA.$, $$ = CA.$$, esc = CA.esc, txt = CA.txt, cut = CA.cut, NS = "http://www.w3.org/2000/svg";
  const bd = $("#bd"), bS = $("#bdS"), bParts = $("#bdParts"), tray = $("#bdTray"), trayR = $("#bdTrayR");
  const BDS = Object.fromEntries((S.breakdowns || []).map((b) => [b.id, b]));
  let unit = null, ST = [], isOpen = false, keepT = null, lastFocus = null;
  const btnPlay = $("#bdPlay"), selStep = $("#bdStep"), sayEl = $("#bdSay"), tokEl = $("#bdTok");
  const microSteps = (B) => (S.steps || []).map((s, i) => [s, i]).filter(([s]) => B && s.part === B.part && Array.isArray(s.micro) && s.micro.length);
  let playRaf = 0, playTimers = [];
  function stopPlay(keep) {
    if (playRaf) cancelAnimationFrame(playRaf); playRaf = 0; playTimers.forEach(clearTimeout); playTimers = [];
    if (!keep) { ST.forEach((s) => s.el.classList.remove("mon", "mdone")); if (tokEl) tokEl.style.display = "none"; if (sayEl) sayEl.textContent = ""; }
    api.playing = false;
  }
  const centre = (s) => [s.x, s.y - s.b.height * s.s * 0.25];
  function playPart(which) {
    stopPlay();
    const ms = microSteps(BDS[unit]); if (!ms.length) return false;
    const k0 = which != null ? Math.max(0, ms.findIndex(([, i]) => i === which)) : +(selStep.value || 0), st = ms[k0][0];
    if (selStep) selStep.value = String(k0);
    const items = st.micro.map((m) => ({ m, s: ST.find((x) => x.p.id === m.piece) })).filter((x) => x.s), n = items.length;
    if (!n) return false;
    api.playLog = []; api.playing = true;
    const show = (j, e) => {
      items.forEach((it, k) => { it.s.el.classList.toggle("mon", k === j); it.s.el.classList.toggle("mdone", k < j); });
      if (sayEl) sayEl.innerHTML = `<b>${esc(txt(items[j].s.p.name))}</b> ${CA.html(items[j].m.say)}`;
      if (api.playLog[api.playLog.length - 1] !== items[j].m.piece) api.playLog.push(items[j].m.piece);
      const a = centre(items[Math.max(0, j - 1)].s), b = centre(items[j].s);
      tokEl.style.display = ""; tokEl.setAttribute("transform", `translate(${(a[0] + (b[0] - a[0]) * e).toFixed(1)} ${(a[1] + (b[1] - a[1]) * e).toFixed(1)})`); bS.appendChild(tokEl);
    };
    if (CA.reduced() || !window.requestAnimationFrame) {
      items.forEach((it, j) => playTimers.push(setTimeout(() => show(j, 1), j * 700)));
      playTimers.push(setTimeout(() => { api.playing = false; }, n * 700));
      return true;
    }
    const PER = 0.9, t0 = performance.now();
    const tick = (now) => {
      const u = Math.max(0, (now - t0) / 1000 / PER), j = Math.min(n - 1, Math.floor(u)), local = u - j;
      show(j, j === 0 ? 1 : Math.min(1, local / 0.4) < 0.5 ? 2 * Math.pow(Math.min(1, local / 0.4), 2) : 1 - Math.pow(-2 * Math.min(1, local / 0.4) + 2, 2) / 2);
      if (u >= n) { playRaf = 0; api.playing = false; return; }
      playRaf = requestAnimationFrame(tick);
    };
    playRaf = requestAnimationFrame(tick);
    return true;
  }
  function layout() {
    // the pieces keep clear of the sidebar when it is open on a wide screen
    const W0 = bd.clientWidth || window.innerWidth, sideW = W0 > 900 && document.body.classList.contains("sideopen") ? 400 : 0, W = W0 - sideW, phone = W <= 620, n = ST.length, cols = phone ? Math.min(3, n) : Math.min(W < 900 ? 4 : 6, n);
    const cell = Math.floor((W - 16) / cols), top = 64, rows = Math.ceil(n / cols), vis = Math.max(200, (bd.clientHeight || window.innerHeight) - 56);
    const H = Math.max(vis, top + rows * cell + 16);
    bS.setAttribute("viewBox", `0 0 ${W0} ${H}`); bS.setAttribute("width", W0); bS.setAttribute("height", H);
    const u = ST.reduce((a, s) => ({ x0: Math.min(a.x0, s.b.x), y0: Math.min(a.y0, s.b.y), x1: Math.max(a.x1, s.b.x + s.b.width), y1: Math.max(a.y1, s.b.y + s.b.height) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
    const s0 = Math.min((W * 0.8) / Math.max(1, u.x1 - u.x0), ((vis - 40) * 0.8) / Math.max(1, u.y1 - u.y0), 6);
    ST.forEach((s, i) => {
      const cx = s.b.x + s.b.width / 2, cy = s.b.y + s.b.height / 2;
      s.home = { x: W / 2 + (cx - (u.x0 + u.x1) / 2) * s0, y: vis / 2 + (cy - (u.y0 + u.y1) / 2) * s0, s: s0 };
      const sc = Math.min((cell * 0.72) / Math.max(1, s.b.width), (cell * 0.6) / Math.max(1, s.b.height), 6);
      s.cell = { x: 8 + (i % cols) * cell + cell / 2, y: top + Math.floor(i / cols) * cell + cell / 2 - 6, s: sc };
      s.cx = cx; s.cy = cy;
    });
    const tw = phone ? 112 : 160; trayR.setAttribute("width", tw); $(".bdtrayt", tray).setAttribute("x", tw / 2); $(".bdtrayt", tray).textContent = phone ? "drop to read" : "drop here to read";
    tray.setAttribute("transform", `translate(${W - tw - 8} 8)`);
    api.sideW = sideW;
  }
  const put = (s) => s.el.setAttribute("transform", `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) scale(${s.s.toFixed(4)}) translate(${(-s.cx).toFixed(1)} ${(-s.cy).toFixed(1)})`);
  function explode(to, animate = true) {
    ST.forEach((s, i) => {
      const t = s[to];
      if (!animate || CA.reduced() || !CA.hasGsap()) { Object.assign(s, { x: t.x, y: t.y, s: t.s }); put(s); return; }
      gsap.to(s, { x: t.x, y: t.y, s: t.s, duration: 0.9, delay: i * Math.min(0.05, 0.6 / Math.max(1, ST.length)), ease: to === "cell" ? "back.out(1.5)" : "elastic.out(1, 0.7)", onUpdate: () => put(s) });
    });
    const b = $("#bdRe"); b.textContent = to === "cell" ? "Reassemble" : "Take apart"; b.dataset.to = to === "cell" ? "home" : "cell";
  }
  function open(id, push = true) {
    const B = BDS[id]; if (!B) return false;
    unit = id; isOpen = true; lastFocus = document.activeElement;
    keepT = CA.story ? CA.story.time() : null;
    if (CA.story) CA.story.pause();
    bd.hidden = false; $("#bdT").textContent = txt(B.title);
    const pcs = D.pieces[id] || [];
    bParts.innerHTML = B.pieces.map((p, i) => `<g class="bp" data-i="${i}" tabindex="0" role="button" aria-label="${esc(txt(p.name))}: drag it, or press Enter to read"><g class="bpa">${(pcs[i] || {}).svg || ""}</g><text class="bplab" text-anchor="middle">${esc(cut(txt(p.name), 22))}</text></g>`).join("");
    ST = $$(".bp", bParts).map((el, i) => { const b = el.firstElementChild.getBBox(); return { el, p: B.pieces[i], k: i, b: { x: b.x, y: b.y, width: Math.max(1, b.width), height: Math.max(1, b.height) }, x: 0, y: 0, s: 1 }; });
    layout();
    ST.forEach((s) => {
      const t = $(".bplab", s.el), k = s.cell.s;
      t.setAttribute("x", s.b.x + s.b.width / 2); t.setAttribute("y", s.b.y + s.b.height + 13 / k); t.setAttribute("font-size", (11 / k).toFixed(2)); t.setAttribute("stroke-width", (2.5 / k).toFixed(2));
      // a grab area of at least 44 px around small pieces
      const m = 44 / k, w = Math.max(s.b.width, m), h = Math.max(s.b.height, m), r = document.createElementNS(NS, "rect");
      r.setAttribute("class", "bphit"); r.setAttribute("x", s.b.x + s.b.width / 2 - w / 2); r.setAttribute("y", s.b.y + s.b.height / 2 - h / 2); r.setAttribute("width", w); r.setAttribute("height", h); s.el.insertBefore(r, s.el.firstChild);
      Object.assign(s, s.home); put(s);
    });
    explode("cell", true);
    const ms = microSteps(B);
    btnPlay.hidden = !ms.length; selStep.hidden = ms.length < 2;
    selStep.innerHTML = ms.map(([st, i], k) => `<option value="${k}">${i + 1} · ${esc(cut(txt(st.title), 34))}</option>`).join("");
    if (push) history.replaceState(null, "", `#breakdown=${id}`);
    setTimeout(() => { const f = $(".bp", bParts); if (f) f.focus({ preventScroll: true }); }, CA.reduced() ? 0 : 400);
    return true;
  }
  function close() {
    if (!isOpen) return; stopPlay(); isOpen = false; bd.hidden = true; bParts.innerHTML = ""; ST = [];
    history.replaceState(null, "", location.pathname + location.search);
    if (keepT != null && CA.story) CA.story.seek(keepT);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  $("#bdBack").onclick = close;
  btnPlay.onclick = () => playPart();
  selStep.onchange = () => playPart();
  $("#bdRe").onclick = () => explode($("#bdRe").dataset.to || "home", true);
  document.addEventListener("keydown", (ev) => { if (isOpen && ev.key === "Escape") { ev.preventDefault(); close(); } });
  let drag = null;
  const onTray = (ev) => { const r = trayR.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom; };
  bParts.addEventListener("pointerdown", (ev) => {
    const el = ev.target.closest(".bp"); if (!el) return;
    const s = ST[+el.dataset.i], m = bS.getScreenCTM();
    drag = { s, id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, sx: s.x, sy: s.y, k: m ? m.a : 1, moved: false };
    try { el.setPointerCapture(ev.pointerId); } catch (e) { /* a synthetic pointer has no capture */ }
    bParts.appendChild(el); el.classList.add("drag"); ev.preventDefault();
  });
  bParts.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = (ev.clientX - drag.x0) / drag.k, dy = (ev.clientY - drag.y0) / drag.k;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    drag.s.x = drag.sx + dx; drag.s.y = drag.sy + dy; put(drag.s); trayR.classList.toggle("hot", onTray(ev));
  });
  bParts.addEventListener("pointerup", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag; drag = null; d.s.el.classList.remove("drag"); const hit = onTray(ev); trayR.classList.remove("hot");
    if (!d.moved || hit) { CA.side.openPiece(BDS[unit], d.s.k); api.lastOpened = d.s.p.id; }
    if (hit) { const t = d.s.cell; if (CA.reduced() || !CA.hasGsap()) { Object.assign(d.s, t); put(d.s); } else gsap.to(d.s, { x: t.x, y: t.y, duration: 0.5, ease: "back.out(1.6)", onUpdate: () => put(d.s) }); }
  });
  bParts.addEventListener("keydown", (ev) => { const el = ev.target.closest(".bp"); if (!el) return; if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); CA.side.openPiece(BDS[unit], +el.dataset.i); api.lastOpened = ST[+el.dataset.i].p.id; } });
  CA.svg.addEventListener("dblclick", (ev) => { const p = ev.target.closest("[data-part]"); if (!p) return; const b = (S.breakdowns || []).find((x) => x.part === p.dataset.part); if (b) { ev.preventDefault(); open(b.id); } });
  window.addEventListener("resize", () => { if (isOpen) { layout(); ST.forEach((s) => { const t = $("#bdRe").dataset.to === "home" ? s.cell : s.home; Object.assign(s, t); put(s); }); } });
  const fromHash = () => { const m = /breakdown=([a-z0-9-]+)/.exec(location.hash); if (m && BDS[m[1]]) open(m[1], false); };
  window.addEventListener("hashchange", fromHash);
  const api = (CA.bd = { open, close, explode, fromHash, playPart, stopPlay, get isOpen() { return isOpen; }, get ST() { return ST; }, get unit() { return unit; }, lastOpened: null, playing: false, playLog: [] });
})();
