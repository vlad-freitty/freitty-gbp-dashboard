// Overview extras: US map, trends grid (small multiples) and ramp-up curves of new hubs.
(function () {
  "use strict";
  const G = window.GBP, C = window.Charts, esc = C.esc;
  const $ = id => document.getElementById(id);
  const S = { map: "calls", grid: "calls", sort: "delta", cohort: "calls", wired: false };
  const KEYS = { calls: ["calls"], dir: ["dir"], web: ["web"], views: ["dmaps", "dsearch", "mmaps", "msearch"], inter: ["calls", "dir", "web"] };
  const LABEL = { calls: "Дзвінки", dir: "Маршрути", web: "Переходи на сайт", views: "Перегляди", inter: "Взаємодії", rating: "Оцінка" };

  // approximate coordinates of each hub's address (city level is enough for a US map)
  const COORD = {
    "Alsip, IL": [41.669, -87.729], "Arlington, TX": [32.711, -97.068], "Chicago O'Hare, IL": [41.963, -87.979],
    "Columbus, OH": [39.968, -83.123], "Dallas, TX": [32.779, -96.878], "Decatur, GA": [33.717, -84.197],
    "Denver, CO": [39.791, -104.946], "Detroit, MI": [42.405, -83.062], "East Brunswick, NJ": [40.427, -74.404],
    "Fletcher, NC": [35.431, -82.503], "Flowery Branch, GA": [34.183, -83.918], "Fontana, CA": [34.066, -117.497],
    "Fremont, CA": [37.531, -121.963], "Greensboro, NC": [36.026, -79.812], "Greenville, SC": [34.819, -82.389],
    "Houston, TX": [29.951, -95.392], "Huntley, IL": [42.163, -88.432], "Long Island, NY": [40.723, -73.251],
    "Main (Westmont, IL)": [41.797, -87.969], "Markham, IL": [41.588, -87.679], "Memphis, TN": [35.040, -89.968],
    "Portland, OR": [45.607, -122.672], "Reno, NV": [39.531, -119.731], "Riverside, CA": [33.946, -117.432],
    "San Bernardino, CA": [34.074, -117.279], "Stockton, CA": [37.940, -121.291],
  };

  function deltaFor(l, keys) {
    const { a, b } = G.UI.period, [pa, pb] = G.prevRange(), len = b - a + 1;
    if (pa < 0 || G.D.first[l.id] > pa + 3 || G.covDays(l.id, pa, pb) < 0.9 * len) return null;
    const cur = G.sum(l.id, keys, a, b), prev = G.sum(l.id, keys, pa, pb);
    return prev > 0 ? (cur - prev) / prev : null;
  }
  const deltaColor = d => (d == null ? "--neutral-series" : d >= 0.05 ? "--s1" : d <= -0.05 ? "--s8" : "--neutral-series");

  function wire() {
    const seg = (id, key) => document.querySelectorAll(`#${id} button`).forEach(btn => btn.addEventListener("click", () => { S[key] = btn.dataset.v; G.store.set("gbp-ins-" + key, S[key]); renderPart(key); }));
    seg("ov-map-metric", "map"); seg("ov-grid-metric", "grid"); seg("ov-cohort-metric", "cohort");
    $("ov-grid-sort").addEventListener("change", e => { S.sort = e.target.value; renderGrid(); });
    for (const k of ["map", "grid", "cohort"]) { const v = G.store.get("gbp-ins-" + k); if (v) S[k] = v; }
    S.wired = true;
  }
  function pressed(id, v) { document.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === v))); }
  function renderPart(k) { if (k === "map") renderMap(); else if (k === "grid") renderGrid(); else renderCohort(); }

  // ---------- map ----------
  function renderMap() {
    pressed("ov-map-metric", S.map);
    const { a, b } = G.UI.period, rs = G.D.reviewSummary || {};
    const pts = G.L().filter(l => (l.lat != null && l.lng != null) || COORD[l.name]).map(l => {
      const [lat, lng] = l.lat != null ? [l.lat, l.lng] : COORD[l.name];
      if (S.map === "rating") {
        const r = rs[l.id] || {};
        const col = r.avg == null ? "--neutral-series" : r.avg < 4 ? "--s8" : r.avg < 4.5 ? "--s2" : "--s1";
        return { lat, lng, key: l.name, size: r.total || 0, color: col, tip: C.tipRows(l.name, [{ label: "Оцінка", value: r.avg != null ? r.avg.toFixed(1).replace(".", ",") : "—" }, { label: "Відгуків", value: G.fmtInt(r.total || 0) }]) };
      }
      const v = G.sum(l.id, KEYS[S.map], a, b), d = deltaFor(l, KEYS[S.map]);
      return { lat, lng, key: l.name, size: v, color: deltaColor(d), tip: C.tipRows(l.name, [{ label: LABEL[S.map], value: G.fmtInt(v) }, { label: "Зміна", value: d == null ? "немає бази" : G.fmtDelta(d) }]) };
    });
    $("ov-map-note").textContent = S.map === "rating" ? "Розмір кола: кількість відгуків; колір: середня оцінка Google." : `Розмір кола: ${LABEL[S.map].toLowerCase()} за період; колір: зміна ${G.cmpLabel()}.`;
    $("ov-map-legend").innerHTML = S.map === "rating"
      ? [["--s1", "4,5 і вище"], ["--s2", "4,0–4,4"], ["--s8", "нижче 4,0"], ["--neutral-series", "без оцінок"]].map(([c, t]) => `<span><span class="swatch" style="background:${C.color(c)};border-radius:9999px"></span>${t}</span>`).join("")
      : [["--s1", "зростання від 5%"], ["--neutral-series", "стабільно або немає бази"], ["--s8", "падіння від 5%"]].map(([c, t]) => `<span><span class="swatch" style="background:${C.color(c)};border-radius:9999px"></span>${t}</span>`).join("");
    C.usMap($("ov-map"), { points: pts, height: 440, onClick: p => { location.hash = G.hubLink(p.key); } });
  }

  // ---------- trends grid ----------
  function renderGrid() {
    pressed("ov-grid-metric", S.grid); $("ov-grid-sort").value = S.sort;
    const { a, b } = G.UI.period, keys = KEYS[S.grid];
    const cards = G.L().map(l => {
      const weeks = []; for (let e = b; e - 6 >= a; e -= 7) weeks.unshift(G.sum(l.id, keys, e - 6, e));
      return { l, v: G.sum(l.id, keys, a, b), d: deltaFor(l, keys), weeks };
    });
    if (S.sort === "delta") cards.sort((x, y) => (x.d ?? 9) - (y.d ?? 9)); else if (S.sort === "value") cards.sort((x, y) => y.v - x.v); else cards.sort((x, y) => x.l.name.localeCompare(y.l.name, "uk"));
    $("ov-grid").innerHTML = cards.map((c, i) => `<button type="button" class="spark-card" data-hub="${esc(c.l.name)}">
      <span class="nm">${esc(c.l.name)}</span>
      <span class="vl"><b>${G.fmtInt(c.v)}</b><span class="caption-4 ${c.d == null ? "zero" : c.d >= 0.05 ? "pos" : c.d <= -0.05 ? "neg" : "zero"}">${c.d == null ? "нова база" : G.fmtDelta(c.d)}</span></span>
      <span class="kpi-spark" id="sg-${i}"></span></button>`).join("") || G.empty("Немає обраних хабів.");
    cards.forEach((c, i) => C.spark($("sg-" + i), c.weeks));
    $("ov-grid").querySelectorAll(".spark-card").forEach(el => el.addEventListener("click", () => { location.hash = G.hubLink(el.dataset.hub); }));
  }

  // ---------- ramp-up curves (30-day buckets from the first day of Google activity) ----------
  function renderCohort() {
    pressed("ov-cohort-metric", S.cohort);
    const D = G.D, keys = KEYS[S.cohort], last = D.n - 1;
    const known = G.L().filter(l => D.first[l.id] > 3 && D.first[l.id] < D.n);   // launch seen inside our data
    const series = known.map(l => {
      const vals = [];
      for (let s = D.first[l.id]; s + 29 <= last; s += 30) vals.push(G.sum(l.id, keys, s, s + 29));
      return { key: l.name, name: l.name, values: vals };
    }).filter(s => s.values.length >= 1);
    const n = Math.max(0, ...series.map(s => s.values.length));
    if (!series.length) { $("ov-cohort").innerHTML = G.empty("Серед обраних хабів немає таких, чий запуск видно в даних (з листопада 2024)."); return; }
    const median = Array.from({ length: n }, (_, i) => {
      const v = series.map(s => s.values[i]).filter(x => x != null).sort((x, y) => x - y);
      return v.length >= 3 ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null;
    });
    const older = G.L().length - known.length;
    $("ov-cohort-note").textContent = `${LABEL[S.cohort]} за кожні 30 днів від першого дня активності в Google. ${series.length} хабів; пунктир: медіана (коли є щонайменше 3 хаби). ${older ? `${older} старіших хабів не показано: їх запуск був до початку даних.` : ""} Наведіть, щоб побачити хаб; натисніть, щоб відкрити.`;
    const padded = series.map(s => ({ ...s, values: s.values.concat(Array(n - s.values.length).fill(null)) }));
    C.multiLine($("ov-cohort"), { labels: Array.from({ length: n }, (_, i) => `${i + 1}-й міс.`), series: padded, median, fmt: G.fmtInt, height: 320, xTitle: "Місяць від запуску (по 30 днів)",
      onClick: key => { location.hash = G.hubLink(key); }, ariaLabel: "Криві запуску нових хабів" });
  }

  function render() {
    if (!S.wired) wire();
    renderMap(); renderGrid(); renderCohort();
  }
  window.Insights = { render, COORD };
})();
