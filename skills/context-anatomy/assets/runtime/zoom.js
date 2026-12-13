// context-anatomy runtime: zoom.js. Loads first: it sets up window.CA (the page data and shared helpers), the theme,
// the camera fit and the reader's own zoom and pan: wheel (ctrl = pinch on a trackpad), two-finger pinch, drag to
// move (a drag over 6 px is not a click), the + - Fit buttons and the + - 0 keys. The reader's zoom U = {z, dx, dy}
// sits on top of the camera; play and step jumps in the Story reset it.
(function () {
  const CA = (window.CA = window.CA || {});
  CA.D = JSON.parse(document.getElementById("ca-data").textContent);
  CA.$ = (s, r = document) => r.querySelector(s);
  CA.$$ = (s, r = document) => [...r.querySelectorAll(s)];
  CA.esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  CA.reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  CA.hasGsap = () => typeof window.gsap !== "undefined";
  CA.phone = () => window.innerWidth <= 700;
  const PH = /\{\{([A-Za-z][A-Za-z0-9_-]{0,39})\}\}/g;
  const show = (id) => (id in CA.D.facts ? CA.D.facts[id] : "(missing fact " + id + ")");
  // text with fact placeholders: html() for the sidebar (each fact marked), txt() for SVG labels
  CA.html = (s) => CA.esc(s).replace(PH, (m, id) => `<span class="fact" data-fact="${id}">${CA.esc(show(id))}</span>`);
  CA.txt = (s) => String(s == null ? "" : s).replace(PH, (m, id) => show(id));
  CA.num = (id) => { const v = parseFloat(String(show(id)).replace(/[,\s+%]/g, "").replace(/^[^\d.-]+/, "")); return Number.isFinite(v) ? v : 0; };
  CA.cut = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

  // theme: follow the host page (data-theme on <html>) or the system
  const app = CA.$("#app"), sys = window.matchMedia("(prefers-color-scheme: dark)");
  const theme = () => { app.dataset.theme = document.documentElement.dataset.theme || (sys.matches ? "dark" : "light"); };
  theme(); sys.addEventListener("change", theme);
  new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const svg = CA.$("#stage > svg");
  CA.svg = svg;
  const U = { z: 1, dx: 0, dy: 0 }, base = { x: 0, y: 0, w: 100, h: 100 };
  const ZMIN = 0.6, ZMAX = 8;
  // the part of the stage the sidebar leaves free: left of the panel on a laptop, above the sheet on a phone
  CA.freeRect = () => {
    const st = CA.$("#stage").getBoundingClientRect(), side = CA.$("#side");
    const r = { left: st.left, top: st.top, width: st.width, height: st.height };
    if (!side.classList.contains("open")) return r;
    if (CA.phone()) {
      const max = side.classList.contains("mini-sheet") ? 64 : Math.min(0.46 * window.innerHeight, 420);
      const h = Math.min(side.scrollHeight || max, max);
      r.height = Math.max(80, st.height - h);
    } else if (st.width > 760) r.width = st.width - 396;
    return r;
  };
  // fit a world rectangle [x, y, w, h] into the free part of the stage; the viewBox keeps the stage's own aspect
  CA.fit = (c) => {
    const st = CA.$("#stage").getBoundingClientRect(), R = CA.freeRect();
    if (!st.width || !st.height) { Object.assign(base, c); return; }
    const k = Math.min(R.width / c.w, R.height / c.h) * 0.92, w = st.width / k, h = st.height / k;
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2, rx = R.left - st.left + R.width / 2, ry = R.top - st.top + R.height / 2;
    Object.assign(base, { x: cx - rx / k, y: cy - ry / k, w, h });
  };
  CA.setVB = () => {
    const w = base.w / U.z, h = base.h / U.z, x = base.x + base.w / 2 + U.dx - w / 2, y = base.y + base.h / 2 + U.dy - h / 2;
    svg.setAttribute("viewBox", `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
    CA.fixLabels();
  };
  // part names keep at most MAXPX on screen however far the camera zooms in (each is counter-scaled about its own
  // anchor), and while a part is the close-up subject (CA.labelFocus, set by story.js) the names of other parts that
  // would sit on it, and its own names that would sit on its opened pieces, are hidden (class lab-off)
  const MAXPX = { "part-name": 14, "part-kind": 11 };
  let LBL = null;
  CA.labelFocus = null;
  CA.fixLabels = () => {
    if (!LBL) LBL = [...svg.querySelectorAll("text.part-name, text.part-kind")].map((el) => ({ el, x: parseFloat(el.getAttribute("x")) || 0, y: parseFloat(el.getAttribute("y")) || 0, fs: 0, own: el.dataset.for || (el.closest("[data-part]") ? el.closest("[data-part]").dataset.part : null), max: MAXPX[el.getAttribute("class")] || 12 }));
    const vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect();
    if (!vb || !vb.width || !r.width) return;
    const kpx = Math.min(r.width / vb.width, r.height / vb.height);
    for (const L of LBL) {
      if (!L.fs) L.fs = parseFloat(getComputedStyle(L.el).fontSize) || 10;
      const s = Math.min(1, L.max / (L.fs * kpx));
      if (s < 0.999) L.el.setAttribute("transform", `translate(${L.x} ${L.y}) scale(${s.toFixed(4)}) translate(${-L.x} ${-L.y})`); else L.el.removeAttribute("transform");
    }
    const f = CA.labelFocus, pe = f ? svg.querySelector(`[data-part="${CSS.escape(f)}"]`) : null;
    const box = (els) => els.reduce((u, el) => { const b = el.getBoundingClientRect(); return !b.width && !b.height ? u : u ? { left: Math.min(u.left, b.left), top: Math.min(u.top, b.top), right: Math.max(u.right, b.right), bottom: Math.max(u.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; }, null);
    const partBox = pe ? box([...pe.children].filter((c) => c.tagName !== "text")) : null, pcBox = pe ? box([...pe.querySelectorAll(".pc")]) : null;
    const hit = (a, b) => !!a && !!b && a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
    for (const L of LBL) { const b = pe ? L.el.getBoundingClientRect() : null; L.el.classList.toggle("lab-off", !!pe && (L.own !== f ? hit(b, partBox) || hit(b, pcBox) : hit(b, pcBox))); }
  };
  const toWorld = (cx, cy) => { const m = svg.getScreenCTM(); if (!m) return { x: 0, y: 0 }; const p = svg.createSVGPoint(); p.x = cx; p.y = cy; return p.matrixTransform(m.inverse()); };
  const stopStory = () => { if (CA.story && CA.story.playing) CA.story.pause(); };
  function zoomAt(cx, cy, f) {
    const z = Math.max(ZMIN, Math.min(ZMAX, U.z * f)); if (z === U.z) return;
    stopStory(); const p0 = toWorld(cx, cy); U.z = z; CA.setVB(); const p1 = toWorld(cx, cy); U.dx += p0.x - p1.x; U.dy += p0.y - p1.y; CA.setVB();
  }
  const zoomMid = (f) => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
  function resetZoom() { if (U.z === 1 && !U.dx && !U.dy) return; Object.assign(U, { z: 1, dx: 0, dy: 0 }); CA.setVB(); }
  svg.addEventListener("wheel", (ev) => { ev.preventDefault(); const d = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY; zoomAt(ev.clientX, ev.clientY, Math.exp(-Math.max(-120, Math.min(120, d)) * (ev.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });
  let moved = false;
  (function gestures() {
    const pts = new Map(); let pan = null, pinch = null;
    svg.addEventListener("pointerdown", (ev) => {
      if (ev.button > 0) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); moved = false;
      if (pts.size === 1) pan = { x: ev.clientX, y: ev.clientY, dx: U.dx, dy: U.dy, id: ev.pointerId };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; pan = null; }
    });
    window.addEventListener("pointermove", (ev) => {
      if (!pts.has(ev.pointerId)) return; pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        zoomAt(mx, my, d / pinch.d); const m = svg.getScreenCTM(); if (m) { U.dx -= (mx - pinch.mx) / m.a; U.dy -= (my - pinch.my) / m.d; CA.setVB(); }
        pinch.d = d; pinch.mx = mx; pinch.my = my; moved = true; return;
      }
      if (pan && ev.pointerId === pan.id) {
        const ddx = ev.clientX - pan.x, ddy = ev.clientY - pan.y;
        if (!moved && Math.hypot(ddx, ddy) < 6) return;
        if (!moved) stopStory(); moved = true; svg.classList.add("panning");
        const m = svg.getScreenCTM(); if (!m) return; U.dx = pan.dx - ddx / m.a; U.dy = pan.dy - ddy / m.d; CA.setVB();
      }
    });
    const up = (ev) => { if (!pts.has(ev.pointerId)) return; pts.delete(ev.pointerId); if (pts.size < 2) pinch = null; if (pts.size === 0) { pan = null; svg.classList.remove("panning"); } else if (pts.size === 1 && !pinch) { const [id, p] = [...pts.entries()][0]; pan = { x: p.x, y: p.y, dx: U.dx, dy: U.dy, id }; } };
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    // a drag or a pinch is not a click on the part under the finger
    svg.addEventListener("click", (ev) => { if (moved) { ev.stopPropagation(); ev.preventDefault(); moved = false; } }, true);
  })();
  CA.$("#zIn").onclick = () => zoomMid(1.4); CA.$("#zOut").onclick = () => zoomMid(1 / 1.4); CA.$("#zFit").onclick = resetZoom;
  document.addEventListener("keydown", (ev) => {
    if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const tg = ev.target; if (tg.closest && tg.closest("input,select,textarea")) return;
    if (!CA.$("#bd").hidden) return;
    if (ev.key === "+" || ev.key === "=") { ev.preventDefault(); zoomMid(1.25); }
    else if (ev.key === "-" || ev.key === "_") { ev.preventDefault(); zoomMid(1 / 1.25); }
    else if (ev.key === "0") { ev.preventDefault(); resetZoom(); }
  });
  CA.zoom = { U, base, zoomAt, zoomMid, resetZoom, toWorld, ZMIN, ZMAX };
})();
