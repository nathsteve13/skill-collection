// context-anatomy runtime: sidebar.js. The explanation layer. A step, a part or a break-down piece opens the sidebar
// (an overlay: docked right on a laptop, a bottom sheet on a phone). A step's sidebar always has the five sections
// What happens / The technical part / In this case / Why it matters / Where to check, and its own small interactive
// mini picture, drawn here from story.json's `mini` spec. Every fact placeholder renders as a marked value.
(function () {
  const CA = window.CA, D = CA.D, S = D.story, $ = CA.$, $$ = CA.$$, esc = CA.esc, html = CA.html, txt = CA.txt, cut = CA.cut;
  const panel = $("#side"), body = $("#sideBody"), NS = "http://www.w3.org/2000/svg";
  let stopMini = null, cur = null;
  const partOf = (id) => S.parts.find((p) => p.id === id) || null;
  const bdOfPart = (id) => (S.breakdowns || []).find((b) => b.part === id) || null;
  const where = (ids) => (ids || []).map((id) => `<code data-fact="${esc(id)}">${esc(D.where[id] || "(missing " + id + ")")}</code>`).join("");
  function showPanel(on) {
    panel.classList.toggle("open", on); panel.classList.remove("mini-sheet");
    document.body.classList.toggle("sideopen", on);
    if (CA.story && CA.story.refit) CA.story.refit();
  }
  $("#sideX").onclick = () => showPanel(false);
  $("#sideMin").onclick = () => { panel.classList.toggle("mini-sheet"); if (CA.story) CA.story.refit(); };
  function render(h, mini, quiet) {
    if (stopMini) { try { stopMini(); } catch (e) { /* the old picture is gone */ } stopMini = null; }
    body.innerHTML = h;
    const box = $("#mini", body);
    if (box && mini) stopMini = MINI[mini.kind] ? MINI[mini.kind](box, mini) || null : null;
    if (!(quiet && CA.phone())) showPanel(true); else if (CA.story) CA.story.refit();
    panel.scrollTop = 0;
  }
  const notes = (st) => (S.mode === "code-path" ? `<p class="note">No real case: this step follows the code path only.</p>` : "") + (st && st.gap ? `<p class="note">Not found in the files: ${html(st.gap)}</p>` : "");
  function openStep(i, quiet) {
    const st = S.steps[i], p = partOf(st.part), sb = st.sidebar, bd = p && bdOfPart(p.id);
    cur = { kind: "step", i };
    render(`<div class="sidehead"><h2>${i + 1} · ${html(st.title)}${p ? `<small>${html(p.name)}${p.real ? " (" + html(p.real) + ")" : ""}</small>` : ""}</h2></div>${notes(st)}
      <h3>What happens</h3><p class="what">${html(sb.what)}</p>
      <div class="mini" id="mini"></div>
      ${Array.isArray(st.micro) && bd ? `<h3>Inside the part</h3><ol class="micro">${st.micro.map((m) => { const pc = bd.pieces.find((x) => x.id === m.piece); return `<li><b>${html(pc ? pc.name : m.piece)}</b>: ${html(m.say)}</li>`; }).join("")}</ol><p><button type="button" class="bdbtn" data-bd="${esc(bd.id)}" data-play="${i}">&#9654; Play this part</button></p>` : ""}
      <h3>The technical part</h3><p class="tech">${html(sb.technical)}</p>
      <h3>In this case</h3><p class="incase">${html(sb.in_case)}</p>
      <h3>Why it matters</h3><p class="why">${html(sb.why)}</p>
      ${bd ? `<p><button type="button" class="bdbtn" data-bd="${esc(bd.id)}">Break down: ${html(bd.title)}</button></p>` : ""}
      <p class="chk"><span>Where to check</span>${where(st.where)}</p>`, st.mini, quiet);
    $("#mode").textContent = `Step ${i + 1} · ${txt(st.title)}`;
  }
  function openPart(id) {
    const p = partOf(id); if (!p) return;
    const steps = S.steps.map((s, i) => [s, i]).filter(([s]) => s.part === id), bd = bdOfPart(id);
    cur = { kind: "part", id };
    render(`<div class="sidehead"><h2>${html(p.name)}${p.real ? `<small>${html(p.real)}</small>` : ""}</h2></div>
      <h3>What it is</h3><p class="what">${html(p.what || "")}</p>
      <div class="mini" id="mini"></div>
      ${p.technical ? `<h3>The technical part</h3><p class="tech">${html(p.technical)}</p>` : ""}
      ${steps.length ? `<h3>Its steps in the story</h3><div class="steplinks">${steps.map(([s, i]) => `<button type="button" data-jump="${i}">${i + 1} · ${html(cut(txt(s.title), 40))}</button>`).join("")}</div>` : ""}
      ${bd ? `<p><button type="button" class="bdbtn" data-bd="${esc(bd.id)}">Break down: ${html(bd.title)}</button></p>` : ""}
      ${p.where && p.where.length ? `<p class="chk"><span>Where to check</span>${where(p.where)}</p>` : ""}`,
      steps.length >= 2 ? { kind: "steps", items: steps.map(([s]) => ({ label: s.title, say: s.sidebar.what })) } : { kind: "rows", rows: [{ key: "kind", value: p.kind, say: p.what || "" }, { key: "name", value: p.real || p.name, say: p.what || "" }] });
    $$("[data-jump]", body).forEach((b) => (b.onclick = () => CA.story.jump(+b.dataset.jump)));
  }
  function openPiece(bd, k) {
    const pc = bd.pieces[k];
    cur = { kind: "piece", bd: bd.id, k };
    render(`<div class="sidehead"><h2>${html(pc.name)}${pc.real ? `<small>${html(pc.real)}</small>` : ""}</h2></div>
      <h3>What it is</h3><p class="what">${html(pc.what)}</p>
      <div class="mini" id="mini"></div>
      ${pc.in_case ? `<h3>In this case</h3><p class="incase">${html(pc.in_case)}</p>` : ""}
      ${pc.where && pc.where.length ? `<p class="chk"><span>Where to check</span>${where(pc.where)}</p>` : ""}`,
      { kind: "piece", bd: bd.id, k });
  }
  document.addEventListener("click", (ev) => { const b = ev.target.closest && ev.target.closest("[data-bd]"); if (b && CA.bd) { CA.bd.open(b.dataset.bd); if (b.dataset.play != null) setTimeout(() => CA.bd.playPart(+b.dataset.play), CA.reduced() ? 0 : 1000); } });

  // ------------------------------------------------------------------ mini pictures
  const W = 340;
  const svgOf = (h, inner, label) => `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(label)}">${inner}</svg>`;
  const later = (fn, ms) => { const t = setTimeout(fn, CA.reduced() ? 0 : ms); return () => clearTimeout(t); };
  const MINI = {};
  // a row of sub-steps: a dot walks along them
  MINI.steps = (box, m) => {
    const n = m.items.length, X = (i) => (n === 1 ? W / 2 : 22 + (i / (n - 1)) * (W - 44));
    // labels fit their slot: 6 px per mono character; crowded rows alternate two lines; end labels hug the edges
    const gap = n === 1 ? W - 44 : (W - 44) / (n - 1), two = n > 2 && gap < 64, room = n === 1 ? W - 24 : two ? 2 * gap : gap;
    // a middle label gets its whole slot; an edge label (anchored at the card edge) stops before its same-row neighbour
    const capOf = (i) => Math.max(3, Math.min(18, Math.floor((n > 1 && (i === 0 || i === n - 1) ? 9 + room / 2 : room - 6) / 6)));
    const lx = (i) => (n > 1 && i === 0 ? 12 : n > 1 && i === n - 1 ? W - 12 : X(i)), la = (i) => (n > 1 && i === 0 ? "start" : n > 1 && i === n - 1 ? "end" : "middle");
    const ly = (i) => (two && i % 2 ? 64 : 52);
    box.innerHTML = svgOf(two ? 72 : 60, `<path class="m-line" d="M22 24H${W - 22}"/>${m.items.map((it, i) => `<g class="m-hit" data-i="${i}" tabindex="0" role="button" aria-label="${esc(txt(it.label))}"><circle class="m-box" cx="${X(i)}" cy="24" r="10"/><text class="m-ts" x="${X(i)}" y="27.5" text-anchor="middle">${i + 1}</text><text class="m-ts" x="${lx(i)}" y="${ly(i)}" text-anchor="${la(i)}">${esc(cut(txt(it.label), capOf(i)))}</text></g>`).join("")}<circle class="mdot m-on" r="4.5" cx="22" cy="24"/>`, "Sub-steps")
      + `<div class="ctl"><button type="button" class="mPlay">&#9654; Play</button><button type="button" class="mPrev" aria-label="Previous">&#9664;</button><button type="button" class="mNext" aria-label="Next">&#9654;</button></div><p class="say"></p>`;
    let i = 0, timers = [];
    const show = (j) => { i = Math.max(0, Math.min(n - 1, j)); $$(".m-hit circle", box).forEach((c, k) => c.setAttribute("class", k === i ? "m-on" : k < i ? "m-done" : "m-box")); $(".mdot", box).setAttribute("cx", X(i)); $(".say", box).innerHTML = html(m.items[i].say); };
    const stop = () => { timers.forEach((f) => f()); timers = []; };
    $$(".m-hit", box).forEach((g) => { g.onclick = () => { stop(); show(+g.dataset.i); }; g.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); g.onclick(); } }; });
    $(".mPrev", box).onclick = () => { stop(); show(i - 1); }; $(".mNext", box).onclick = () => { stop(); show(i + 1); };
    $(".mPlay", box).onclick = () => { stop(); if (CA.reduced()) { show(n - 1); return; } show(0); for (let j = 1; j < n; j++) timers.push(later(() => show(j), j * 650)); };
    show(0);
    return stop;
  };
  // a real record: tap a row to read it
  MINI.rows = (box, m) => {
    const n = m.rows.length, H = 14 + n * 24;
    box.innerHTML = svgOf(H, `<rect class="m-box" x="4" y="4" width="${W - 8}" height="${H - 8}" rx="6"/>${m.rows.map((r, i) => `<g class="m-hit mrow" data-i="${i}" tabindex="0" role="button" aria-label="${esc(txt(r.key))}"><rect class="m-off" x="10" y="${9 + i * 24}" width="${W - 20}" height="20" rx="4"/><text class="m-ts" x="18" y="${23 + i * 24}">${esc(cut(txt(r.key), 22))}</text><text class="m-t" x="${W - 18}" y="${23 + i * 24}" text-anchor="end">${esc(cut(txt(r.value), 26))}</text></g>`).join("")}`, m.caption ? txt(m.caption) : "A record")
      + `<div class="ctl"><button type="button" class="mNext">Next row &#9654;</button></div><p class="say"></p>`;
    let i = -1;
    const show = (j) => { i = ((j % n) + n) % n; $$(".mrow", box).forEach((g, k) => g.classList.toggle("m-sel", k === i)); $(".say", box).innerHTML = html(m.rows[i].say || (m.rows[i].key + ": " + m.rows[i].value)); };
    $$(".mrow", box).forEach((g) => { g.onclick = () => show(+g.dataset.i); g.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(+g.dataset.i); } }; });
    $(".mNext", box).onclick = () => show(i + 1);
    $(".say", box).innerHTML = m.caption ? html(m.caption) : "Tap a row.";
  };
  // states: each button lights the items that are on in that state
  MINI.toggle = (box, m) => {
    const n = m.items.length, cols = Math.min(n, 4), rowsN = Math.ceil(n / cols), cw = (W - 8) / cols, H = 10 + rowsN * 34;
    box.innerHTML = svgOf(H, m.items.map((it, i) => `<g class="mit"><rect class="m-off" x="${6 + (i % cols) * cw}" y="${6 + Math.floor(i / cols) * 34}" width="${cw - 6}" height="28" rx="5"/><text class="m-t" x="${6 + (i % cols) * cw + (cw - 6) / 2}" y="${24 + Math.floor(i / cols) * 34}" text-anchor="middle">${esc(cut(txt(it), Math.floor(cw / 7.2)))}</text></g>`).join(""), "States")
      + `<div class="ctl">${m.states.map((s, i) => `<button type="button" class="mSt" data-i="${i}" aria-pressed="false">${esc(txt(s.label))}</button>`).join("")}</div><p class="say"></p>`;
    const show = (j) => { const s = m.states[j], on = new Set(s.on); $$(".mit rect", box).forEach((r, k) => r.setAttribute("class", on.has(k) ? "m-on" : "m-off")); $$(".mSt", box).forEach((b, k) => b.setAttribute("aria-pressed", k === j)); $(".say", box).innerHTML = html(s.say); };
    $$(".mSt", box).forEach((b) => (b.onclick = () => show(+b.dataset.i)));
    show(0);
  };
  // a what-if slider around a logged value and an optional threshold
  MINI.slider = (box, m) => {
    const v0 = CA.num(m.value), lo = m.min, hi = m.max, X = (v) => 20 + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (W - 40);
    const thr = m.threshold ? CA.num(m.threshold) : null, dec = ((String(D.facts[m.value] || "").split(".")[1] || "").match(/\d+/) || [""])[0].length;
    box.innerHTML = svgOf(78, `<path class="m-line" d="M20 40H${W - 20}"/>${thr != null ? `<path class="m-thr" d="M${X(thr)} 24V56"/><text class="m-ts" x="${X(thr)}" y="70" text-anchor="middle">${esc(txt(m.threshold_label || "threshold"))} ${esc(D.facts[m.threshold])}</text>` : ""}<circle class="mlog m-done" cx="${X(v0)}" cy="40" r="4"/><circle class="mdot m-on" cx="${X(v0)}" cy="40" r="7"/><text class="mval m-t" x="${X(v0)}" y="18" text-anchor="middle"></text>`, txt(m.label))
      + `<div class="ctl"><label>${esc(txt(m.label))} <input type="range" class="mR" min="${lo}" max="${hi}" step="${m.step || (hi - lo) / 200}" value="${v0}"></label><button type="button" class="mLog">As logged</button></div><p class="say"></p>`;
    const r = $(".mR", box);
    const draw = (v) => { $(".mdot", box).setAttribute("cx", X(v)); const t = $(".mval", box); t.setAttribute("x", X(v)); const logged = Math.abs(v - v0) < (hi - lo) / 400; t.textContent = logged ? D.facts[m.value] : v.toFixed(dec) + (m.unit ? " " + m.unit : "");
      $(".say", box).innerHTML = thr == null ? html(m.at || "") : html(v >= thr ? m.above : m.below) + (logged ? " (as logged)" : ""); };
    r.oninput = () => draw(+r.value);
    $(".mLog", box).onclick = () => { r.value = v0; draw(v0); };
    draw(v0);
  };
  // items travel from one place to the next
  MINI.flow = (box, m) => {
    const n = m.items.length, A = 70, B = W - 70;
    box.innerHTML = svgOf(96, `<rect class="m-box" x="6" y="18" width="110" height="62" rx="8"/><rect class="m-box" x="${W - 116}" y="18" width="110" height="62" rx="8"/><text class="m-ts" x="61" y="12" text-anchor="middle">${esc(cut(txt(m.from), 20))}</text><text class="m-ts" x="${W - 61}" y="12" text-anchor="middle">${esc(cut(txt(m.to), 20))}</text><path class="m-line" d="M116 49H${W - 116}"/>${m.items.map((it, i) => `<g class="m-hit mfi" data-i="${i}" tabindex="0" role="button" aria-label="${esc(txt(it))}" transform="translate(${A} ${26 + (i % 4) * 13})"><rect class="m-done" x="-40" y="0" width="80" height="11" rx="3"/><text class="m-ts" x="0" y="8.5" text-anchor="middle">${esc(cut(txt(it), 14))}</text></g>`).join("")}`, "Flow")
      + `<div class="ctl"><button type="button" class="mGo">&#9654; Send</button><button type="button" class="mBack">Reset</button></div><p class="say"></p>`;
    let timers = [];
    const put = (g, x) => g.setAttribute("transform", `translate(${x} ${g.getAttribute("transform").match(/ ([\d.]+)\)/)[1]})`);
    const stop = () => { timers.forEach((f) => f()); timers = []; };
    $$(".mfi", box).forEach((g) => (g.onclick = () => ($(".say", box).innerHTML = html(m.items[+g.dataset.i]))));
    $(".mGo", box).onclick = () => { stop(); $$(".mfi", box).forEach((g, i) => { if (CA.reduced() || !CA.hasGsap()) timers.push(later(() => put(g, B), i * 250)); else { const st = { x: A }; const tw = gsap.to(st, { x: B, duration: 0.7, delay: i * 0.25, ease: "power2.inOut", onUpdate: () => put(g, st.x) }); timers.push(() => tw.kill()); } }); $(".say", box).innerHTML = html(m.say); };
    $(".mBack", box).onclick = () => { stop(); $$(".mfi", box).forEach((g) => put(g, A)); };
    $(".say", box).innerHTML = "Press Send, then tap an item.";
    return stop;
  };
  // values side by side: bars scaled to the largest
  MINI.bars = (box, m) => {
    const n = m.bars.length, vals = m.bars.map((b) => CA.num(b.value)), mx = Math.max(1e-9, ...vals.map(Math.abs)), H = 10 + n * 24;
    box.innerHTML = svgOf(H, m.bars.map((b, i) => `<g class="m-hit mbar" data-i="${i}" tabindex="0" role="button" aria-label="${esc(txt(b.label))}"><text class="m-ts" x="6" y="${21 + i * 24}">${esc(cut(txt(b.label), 18))}</text><rect class="m-off" x="120" y="${9 + i * 24}" width="${W - 180}" height="16" rx="3"/><rect class="m-done" x="120" y="${9 + i * 24}" width="${((W - 180) * Math.abs(vals[i])) / mx}" height="16" rx="3"/><text class="m-t" x="${W - 6}" y="${21 + i * 24}" text-anchor="end">${esc(D.facts[b.value])}</text></g>`).join(""), "Bars")
      + `<div class="ctl"><button type="button" class="mNext">Next &#9654;</button></div><p class="say"></p>`;
    let i = -1;
    const show = (j) => { i = ((j % n) + n) % n; $$(".mbar", box).forEach((g, k) => g.classList.toggle("m-sel", k === i)); $$(".mbar rect:nth-of-type(2)", box).forEach((r, k) => r.setAttribute("class", k === i ? "m-on" : "m-done")); $(".say", box).innerHTML = html(m.bars[i].say || m.bars[i].label); };
    $$(".mbar", box).forEach((g) => (g.onclick = () => show(+g.dataset.i)));
    $(".mNext", box).onclick = () => show(i + 1);
    $(".say", box).innerHTML = m.say ? html(m.say) : "Tap a bar.";
  };
  // a lamp board: run the checks, tap a lamp for its words
  MINI.lamps = (box, m) => {
    const n = m.lamps.length, X = (i) => (n === 1 ? W / 2 : 30 + (i / (n - 1)) * (W - 60));
    box.innerHTML = svgOf(62, m.lamps.map((l, i) => `<g class="m-hit mlamp" data-i="${i}" tabindex="0" role="button" aria-label="${esc(txt(l.label))}"><circle class="m-off" cx="${X(i)}" cy="20" r="11"/><text class="m-ts" x="${X(i)}" y="50" text-anchor="middle">${esc(cut(txt(l.label), 12))}</text></g>`).join(""), "Lamp board")
      + `<div class="ctl"><button type="button" class="mGo">&#9654; Run the check</button></div><p class="say"></p>`;
    let timers = [];
    const stop = () => { timers.forEach((f) => f()); timers = []; };
    const lit = (i) => $$(".mlamp circle", box)[i].setAttribute("class", m.lamps[i].pass ? "m-good" : "m-bad");
    $$(".mlamp", box).forEach((g) => (g.onclick = () => { lit(+g.dataset.i); $(".say", box).innerHTML = html(m.lamps[+g.dataset.i].say); }));
    $(".mGo", box).onclick = () => { stop(); $$(".mlamp circle", box).forEach((c) => c.setAttribute("class", "m-off")); m.lamps.forEach((_, i) => timers.push(later(() => lit(i), 200 + i * 300))); timers.push(later(() => ($(".say", box).innerHTML = html(m.say || "")), 200 + n * 300)); };
    $(".say", box).innerHTML = "Press Run, or tap a lamp.";
    return stop;
  };
  // a break-down piece on its own, larger; tap to turn the highlight on and off
  MINI.piece = (box, m) => {
    const p = (D.pieces[m.bd] || [])[m.k];
    box.innerHTML = `<svg class="iso-svg" viewBox="0 0 10 10" role="img" aria-label="This piece"><g class="mpc">${p ? p.svg : ""}</g></svg><div class="ctl"><button type="button" class="mHl">Light it</button></div><p class="say">The piece on its own.</p>`;
    const s = $("svg", box), g = $(".mpc", box);
    try { const b = g.getBBox(); s.setAttribute("viewBox", `${b.x - 6} ${b.y - 6} ${b.width + 12} ${b.height + 12}`); } catch (e) { /* not rendered yet */ }
    g.classList.add("part");
    $(".mHl", box).onclick = () => { const on = g.classList.toggle("on"); $(".say", box).textContent = on ? "Lit: this is the piece you picked." : "The piece on its own."; };
  };
  CA.side = { openStep, openPart, openPiece, show: showPanel, get cur() { return cur; }, MINI, close: () => showPanel(false) };
})();
