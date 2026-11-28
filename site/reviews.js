// «Відгуки»: Google reviews for every hub (GBP v4 API, refreshed daily with the rest).
(function () {
  "use strict";
  const G = window.GBP, C = window.Charts, esc = C.esc;
  const $ = id => document.getElementById(id);
  const R = { hub: "all", stars: "all", reply: "all", q: "", sort: { col: "ts", asc: false } };
  const DAY = 86400000;
  // diverging blue <-> red with a gray midpoint: 5★ … 1★
  const STAR_COLORS = { 5: "--seq-500", 4: "--seq-300", 3: "--neutral-series", 2: "--s2", 1: "--s8" };
  const stars = n => `<span class="stars" aria-label="${n} з 5">${"★".repeat(n)}<span class="off">${"★".repeat(5 - n)}</span></span>`;
  const fmtRating = v => (v == null ? "—" : v.toFixed(1).replace(".", ","));
  const trim = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

  function all() { return (G.D.reviews || []).filter(r => G.inSel(r.locId)); }
  function inRange(list, a, b) { const t0 = G.dateAt(a).getTime(), t1 = G.dateAt(b).getTime() + DAY; return list.filter(r => r.ts >= t0 && r.ts < t1); }
  function avg(list) { const s = list.filter(r => r.stars); return s.length ? s.reduce((x, r) => x + r.stars, 0) / s.length : null; }

  function render() {
    const D = G.D, list = all();
    if (!list.length && !Object.keys(D.reviewSummary || {}).length) {
      ["rv-kpis", "rv-todo", "rv-hubs", "rv-dist", "rv-months", "rv-table"].forEach(id => { $(id).innerHTML = ""; });
      $("rv-todo").innerHTML = G.empty("Відгуки ще не завантажені. Вони з’являться після наступного щоденного оновлення.", "ph-chat-circle-dots");
      return;
    }
    const { a, b } = G.UI.period, len = b - a + 1;
    const cur = inRange(list, a, b), prev = inRange(list, a - len, a - 1);
    // Google's own average & total per hub (covers reviews without text too)
    const sum = D.reviewSummary || {};
    let wSum = 0, wN = 0, total = 0;
    for (const l of G.L()) { const s = sum[l.id]; if (s && s.total) { wSum += (s.avg || 0) * s.total; wN += s.total; total += s.total; } }
    const unreplied = list.filter(r => !r.reply);
    const negCur = cur.filter(r => r.stars && r.stars <= 3);
    const replied = list.filter(r => r.reply && r.replyTs);
    const replyDays = replied.map(r => (r.replyTs - r.ts) / DAY).filter(d => d >= 0).sort((x, y) => x - y);
    const median = replyDays.length ? replyDays[Math.floor(replyDays.length / 2)] : null;
    G.renderKpis($("rv-kpis"), [
      { label: "Середня оцінка", icon: "ph-star", value: wN ? fmtRating(wSum / wN) : "—", delta: `<span>за даними Google, усі хаби</span>` },
      { label: "Відгуків усього", icon: "ph-chat-circle-dots", value: G.fmtInt(total || list.length), delta: `<span>на ${G.L().filter(l => (sum[l.id] || {}).total).length} профілях</span>` },
      { label: "Нових за період", icon: "ph-plus-circle", value: G.fmtInt(cur.length), delta: prev.length ? `<span class="${cur.length >= prev.length ? "up" : "down"}">${G.fmtDelta((cur.length - prev.length) / prev.length)}</span><span>до попереднього періоду</span>` : `<span>середня ${fmtRating(avg(cur))}</span>` },
      { label: "Без відповіді", icon: "ph-chat-centered-dots", value: G.fmtInt(unreplied.length), delta: unreplied.length ? `<span class="down">${unreplied.filter(r => r.stars && r.stars <= 3).length} з них на 3★ і нижче</span>` : `<span class="up">на всі відповіли</span>` },
      { label: "Негативні за період", icon: "ph-thumbs-down", value: G.fmtInt(negCur.length), delta: `<span>3★ і нижче</span>` },
      { label: "Відповідаємо за", icon: "ph-timer", value: median == null ? "—" : median < 1 ? "<1 дн." : `${Math.round(median)} дн.`, delta: `<span>медіана, від відгуку до відповіді</span>` },
    ]);

    // needs a reply: negatives first, then newest
    const todo = unreplied.slice().sort((x, y) => ((x.stars || 5) <= 3 ? 0 : 1) - ((y.stars || 5) <= 3 ? 0 : 1) || y.ts - x.ts).slice(0, 30);
    $("rv-todo-note").textContent = unreplied.length ? `${G.fmtInt(unreplied.length)} відгуків без відповіді власника. Спершу негативні, далі найновіші. Відповідати в профілі Google Business.` : "";
    $("rv-todo").innerHTML = todo.length ? `<table class="t"><thead><tr><th>Дата</th><th>Хаб</th><th>Оцінка</th><th>Відгук</th><th>Автор</th></tr></thead><tbody>` +
      todo.map(r => `<tr><td class="nowrap">${G.fmtDate(new Date(r.ts))}<div class="sub">${daysAgo(r.ts)}</div></td><td class="nowrap"><a href="${G.hubLink(r.hub)}">${esc(r.hub)}</a></td><td class="nowrap">${stars(r.stars || 0)}</td>
        <td class="wrap">${r.comment ? esc(trim(r.comment, 220)) : `<span class="muted">без тексту</span>`}</td><td class="nowrap">${esc(r.reviewer || "Анонім")}</td></tr>`).join("") + "</tbody></table>"
      : G.empty("На всі відгуки є відповідь.", "ph-check-circle");

    // rating by hub (Google's figure), worst first
    const hubRows = G.L().map(l => ({ l, s: sum[l.id] || {}, cur: cur.filter(r => r.locId === l.id) })).filter(h => h.s.total);
    hubRows.sort((x, y) => (x.s.avg || 0) - (y.s.avg || 0));
    if (hubRows.length) C.hbars($("rv-hubs"), {
      rows: hubRows.map(h => ({ label: h.l.name, key: h.l.name, value: h.s.avg || 0, valueText: `${fmtRating(h.s.avg)} · ${G.fmtInt(h.s.total)}`,
        color: (h.s.avg || 0) < 4 ? "--s8" : (h.s.avg || 0) < 4.5 ? "--s2" : "--s1",
        tip: C.tipRows(h.l.name, [{ label: "Середня оцінка", value: fmtRating(h.s.avg) }, { label: "Відгуків усього", value: G.fmtInt(h.s.total) }, { label: "Нових за період", value: G.fmtInt(h.cur.length) }, { label: "Без відповіді", value: G.fmtInt(list.filter(r => r.locId === h.l.id && !r.reply).length) }]) })),
      max: 5, onClick: r => { R.hub = G.D.byName[r.key].id; $("rv-hub").value = R.hub; renderTable(); $("rv-table").scrollIntoView({ behavior: "smooth", block: "start" }); },
    });
    else $("rv-hubs").innerHTML = G.empty("Ще немає оцінок.");

    // distribution in period
    const dist = [5, 4, 3, 2, 1].map(s => ({ name: `${s}★`, value: cur.filter(r => r.stars === s).length, color: STAR_COLORS[s] }));
    if (cur.length) C.segmented($("rv-dist"), dist, { valueLabel: "Відгуків" });
    else $("rv-dist").innerHTML = G.empty("За обраний період нових відгуків немає.", "ph-chat-circle");

    // by month (period months), stacked by stars
    const ms = G.months(a, b);
    const series = [5, 4, 3, 2, 1].map(s => ({ name: `${s}★`, color: STAR_COLORS[s], values: ms.map(m => inRange(list, m.a, m.b).filter(r => r.stars === s).length) }));
    $("rv-months-legend").innerHTML = series.map(s => `<span><span class="swatch" style="background:${C.color(s.color)}"></span>${s.name}</span>`).join("");
    C.columns($("rv-months"), { categories: ms.map(m => m.label), series, height: 240, fmt: G.fmtInt, tipTitle: i => `${G.MON_FULL[ms[i].m]} ${ms[i].y}`, ariaLabel: "Нові відгуки за місяцями, за оцінкою" });

    // filters
    const hs = $("rv-hub");
    G.hubOptions(hs, R);
    if (!$("rv-stars").options.length) {
      $("rv-stars").innerHTML = `<option value="all">Будь-яка оцінка</option><option value="neg">3★ і нижче</option>` + [5, 4, 3, 2, 1].map(s => `<option value="${s}">${s}★</option>`).join("");
      $("rv-reply").innerHTML = `<option value="all">З відповіддю і без</option><option value="no">Без відповіді</option><option value="yes">З відповіддю</option>`;
      hs.addEventListener("change", () => { R.hub = hs.value; renderTable(); });
      $("rv-stars").addEventListener("change", e => { R.stars = e.target.value; renderTable(); });
      $("rv-reply").addEventListener("change", e => { R.reply = e.target.value; renderTable(); });
      let t; $("rv-q").addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => { R.q = e.target.value; renderTable(); }, 200); });
    }
    renderReplyTable(list); renderTopics(cur); renderTrend(list);
    if (G.UI.reviewsHub) { const l = D.byName[G.UI.reviewsHub]; if (l) { R.hub = l.id; hs.value = l.id; } G.UI.reviewsHub = null; }
    renderTable();
  }


  // topic rules for English review texts (each review can hit several topics)
  const TOPICS = [
    { key: "speed", label: "Швидкість", rx: /\b(fast|quick(ly)?|efficient(ly)?|on time|in and out|no wait|prompt(ly)?|speedy|smooth)\b/i },
    { key: "wait", label: "Очікування, затримки", rx: /\b(wait(ed|ing)?|hours?|late|delay(ed|s)?|slow|forever|long time|took long)\b/i },
    { key: "staff", label: "Персонал", rx: /\b(staff|friendly|rude|helpful|professional|team|manager|guys|crew|workers?|employees?|polite|nice|attitude)\b/i },
    { key: "comm", label: "Зв’язок", rx: /\b(call(ed|s)?|phone|answer(ed)?|respon(d|se|sive)|communicat\w*|email|text(ed)?|reach)\b/i },
    { key: "cargo", label: "Вантаж", rx: /\b(damage[ds]?|broken|careful(ly)?|freight|load(s|ed)?|pallets?|cargo|shipments?|missing|container)\b/i },
    { key: "price", label: "Ціна", rx: /\b(price[sd]?|pricing|cheap|expensive|fair|cost|rates?|fees?|charged?|affordable)\b/i },
    { key: "place", label: "Об’єкт, локація", rx: /\b(clean|facility|location|parking|docks?|easy to find|gate|yard|space|warehouse|secure|security|address)\b/i },
    { key: "process", label: "Процес, документи", rx: /\b(paperwork|bol|appointment|check[- ]?in|process|organi[sz]ed|system|schedul\w*)\b/i },
  ];
  const topicsOf = r => (r.comment ? TOPICS.filter(t => t.rx.test(r.comment)).map(t => t.key) : []);

  function renderReplyTable(list) {
    const rs = G.D.reviewSummary || {};
    const rows = G.L().map(l => {
      const mine = list.filter(r => r.locId === l.id), rep = mine.filter(r => r.reply);
      const days = rep.map(r => (r.replyTs - r.ts) / DAY).filter(d => d >= 0).sort((x, y) => x - y);
      return { hub: l.name, n: mine.length, rate: mine.length ? rep.length / mine.length : null, med: days.length ? days[Math.floor(days.length / 2)] : null,
        open: mine.length - rep.length, negOpen: mine.filter(r => !r.reply && r.stars && r.stars <= 3).length, rating: (rs[l.id] || {}).avg ?? null };
    }).filter(r => r.n);
    const st = R.replySort || (R.replySort = { col: "rate", asc: true });
    const list2 = G.sortRows(rows, st), tbl = $("rv-reply-table");
    const ok = r => r.rate >= 0.95 && (r.med == null || r.med <= 2);
    tbl.innerHTML = `<thead><tr>${G.th("Хаб", "hub", st, { type: "text" })}${G.th("Відгуків", "n", st, { num: true })}${G.th("З відповіддю", "rate", st, { num: true })}${G.th("Медіана до відповіді", "med", st, { num: true })}${G.th("Без відповіді", "open", st, { num: true })}${G.th("З них 3★ і нижче", "negOpen", st, { num: true })}${G.th("Оцінка", "rating", st, { num: true })}<th>Ціль</th></tr></thead><tbody>` +
      list2.map(r => `<tr class="clickable" data-hub="${esc(r.hub)}"><td class="body-5">${esc(r.hub)}</td><td class="num">${G.fmtInt(r.n)}</td>
        <td class="num"><span class="inline-bar"><span class="bar" style="width:${Math.max(2, 64 * (r.rate || 0))}px;background:${C.color(r.rate >= 0.95 ? "--s1" : r.rate >= 0.5 ? "--s2" : "--s8")}"></span>${G.fmtPct(r.rate, 0)}</span></td>
        <td class="num">${r.med == null ? "—" : r.med < 1 ? "<1 дн." : Math.round(r.med) + " дн."}</td><td class="num">${G.fmtInt(r.open)}</td><td class="num ${r.negOpen ? "neg" : ""}">${G.fmtInt(r.negOpen)}</td>
        <td class="num">${fmtRating(r.rating)}</td><td>${ok(r) ? `<span class="badge ok">виконано</span>` : `<span class="badge warn">ні</span>`}</td></tr>`).join("") + "</tbody>";
    G.sortable(tbl, st, () => renderReplyTable(list));
    tbl.querySelectorAll("tr.clickable").forEach(tr => tr.addEventListener("click", () => { R.hub = G.D.byName[tr.dataset.hub].id; $("rv-hub").value = R.hub; R.reply = "no"; $("rv-reply").value = "no"; renderTable(); $("rv-table").scrollIntoView({ behavior: "smooth", block: "start" }); }));
  }

  function renderTopics(cur) {
    const withText = cur.filter(r => r.comment);
    const rows = TOPICS.map(t => {
      const hit = withText.filter(r => t.rx.test(r.comment));
      return { t, neg: hit.filter(r => r.stars && r.stars <= 3).length, pos: hit.filter(r => r.stars >= 4).length };
    }).filter(r => r.neg + r.pos > 0).sort((x, y) => (y.neg - x.neg) || (y.pos - x.pos));
    $("rv-topics-note").textContent = `${G.fmtInt(withText.length)} відгуків обраного періоду мають текст. Згадки в негативних (3★ і нижче, ліворуч) і позитивних (4–5★, праворуч). Натисніть тему, щоб побачити ці відгуки.`;
    if (!rows.length) { $("rv-topics").innerHTML = G.empty("У відгуках обраного періоду немає тексту."); return; }
    const mx = Math.max(1, ...rows.map(r => Math.max(r.neg, r.pos)));
    const box = $("rv-topics"); box.className = "div-bars";
    box.innerHTML = rows.map(r => `<div class="row${R.topic === r.t.key ? " on" : ""}" data-k="${r.t.key}" tabindex="0" role="button">
      <div class="neg-side"><span class="n">${r.neg || ""}</span><div class="bar" style="width:${(100 * r.neg) / mx}%"></div></div>
      <div class="lab">${esc(r.t.label)}</div>
      <div class="pos-side"><div class="bar" style="width:${(100 * r.pos) / mx}%"></div><span class="n">${r.pos || ""}</span></div></div>`).join("");
    box.querySelectorAll(".row").forEach(el => {
      const go = () => { R.topic = R.topic === el.dataset.k ? null : el.dataset.k; renderTopics(cur); renderTable(); if (R.topic) $("rv-table").scrollIntoView({ behavior: "smooth", block: "start" }); };
      el.addEventListener("click", go); el.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    });
  }

  function renderTrend(list) {
    const { a, b } = G.UI.period, ms = G.months(a, b);
    const vals = ms.map(m => avg(inRange(list, m.a, m.b)));
    const counts = ms.map(m => inRange(list, m.a, m.b).length);
    C.line($("rv-trend"), { labels: ms.map(m => m.label), series: [{ name: "Середня оцінка", color: "--s1", values: vals }], height: 240,
      fmt: v => (v == null ? "—" : v.toFixed(2).replace(".", ",")), tipTitle: i => `${G.MON_FULL[ms[i].m]} ${ms[i].y} · ${counts[i]} відгуків`, ariaLabel: "Середня оцінка нових відгуків за місяцями" });
  }

  function daysAgo(t) { const d = Math.floor((Date.now() - t) / DAY); return d <= 0 ? "сьогодні" : d === 1 ? "учора" : `${d} дн. тому`; }

  function renderTable() {
    let rows = all().slice();
    if (R.hub !== "all") rows = rows.filter(r => r.locId === R.hub);
    if (R.stars === "neg") rows = rows.filter(r => r.stars && r.stars <= 3); else if (R.stars !== "all") rows = rows.filter(r => r.stars === +R.stars);
    if (R.reply === "no") rows = rows.filter(r => !r.reply); else if (R.reply === "yes") rows = rows.filter(r => r.reply);
    const q = R.q.trim().toLowerCase(); if (q) rows = rows.filter(r => [r.comment, r.reviewer, r.reply].some(v => (v || "").toLowerCase().includes(q)));
    if (R.topic) { const t = TOPICS.find(x => x.key === R.topic); rows = rows.filter(r => r.comment && t.rx.test(r.comment)); }
    const st = R.sort, list = G.sortRows(rows, st).slice(0, 400), tbl = $("rv-table");
    tbl.innerHTML = `<thead><tr>${G.th("Дата", "ts", st)}${G.th("Хаб", "hub", st, { type: "text" })}${G.th("Оцінка", "stars", st)}<th>Відгук${R.topic ? ` · тема «${esc(TOPICS.find(x => x.key === R.topic).label)}» <a href="#" id="rv-topic-clear">скинути</a>` : ""}</th><th>Відповідь власника</th></tr></thead><tbody>` +
      (list.length ? list.map(r => `<tr><td class="nowrap">${G.fmtDate(new Date(r.ts))}<div class="sub">${esc(r.reviewer || "Анонім")}</div></td><td class="nowrap"><a href="${G.hubLink(r.hub)}">${esc(r.hub)}</a></td><td class="nowrap">${stars(r.stars || 0)}</td>
        <td class="wrap">${r.comment ? esc(trim(r.comment, 400)) : `<span class="muted">без тексту</span>`}</td>
        <td class="wrap">${r.reply ? `${esc(trim(r.reply, 240))}<div class="sub">${r.replyTs ? G.fmtDate(new Date(r.replyTs)) : ""}</div>` : `<span class="badge ${r.stars && r.stars <= 3 ? "bad" : "warn"}">Без відповіді</span>`}</td></tr>`).join("")
        + (rows.length > list.length ? `<tr><td colspan="5" class="muted caption-5">Показано ${list.length} з ${G.fmtInt(rows.length)}. Звузьте фільтр.</td></tr>` : "")
        : `<tr><td colspan="5">${G.empty("Жоден відгук не відповідає фільтрам.", "ph-magnifying-glass")}</td></tr>`) + "</tbody>";
    G.sortable(tbl, st, renderTable);
    const clr = $("rv-topic-clear"); if (clr) clr.addEventListener("click", e => { e.preventDefault(); R.topic = null; render(); });
  }

  window.Reviews = { render, stars, fmtRating, TOPICS, topicsOf };
})();
