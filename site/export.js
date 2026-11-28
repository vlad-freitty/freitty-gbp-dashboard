// «Експорт»: download any dataset as Excel / CSV / JSON, scoped by the global hub filter and period.
(function () {
  "use strict";
  const G = window.GBP, C = window.Charts, esc = C.esc;
  const $ = id => document.getElementById(id);
  const DAY = 86400000;
  const X = { set: "metrics", gran: "month", fmt: "xlsx", sep: ";", agg: false, metrics: null, wired: false };
  const iso = d => d.toISOString().slice(0, 10);

  const METRICS = [
    { key: "views", label: "Перегляди разом", keys: ["dmaps", "dsearch", "mmaps", "msearch"], on: true },
    { key: "mmaps", label: "Перегляди: Карти, мобільні", keys: ["mmaps"] },
    { key: "msearch", label: "Перегляди: Пошук, мобільні", keys: ["msearch"] },
    { key: "dmaps", label: "Перегляди: Карти, комп’ютер", keys: ["dmaps"] },
    { key: "dsearch", label: "Перегляди: Пошук, комп’ютер", keys: ["dsearch"] },
    { key: "calls", label: "Дзвінки", keys: ["calls"], on: true },
    { key: "dir", label: "Маршрути", keys: ["dir"], on: true },
    { key: "web", label: "Переходи на сайт", keys: ["web"], on: true },
    { key: "inter", label: "Взаємодії", keys: ["calls", "dir", "web"], on: true },
    { key: "rate", label: "Коефіцієнт взаємодії", ratio: true, on: true },
  ];
  const SETS = [
    { key: "metrics", icon: "ph-chart-bar", title: "Метрики за періодами", desc: "Перегляди, дзвінки, маршрути, сайт по днях, тижнях чи місяцях, по кожному хабу або разом.", opts: ["gran", "metrics", "agg"] },
    { key: "hubs", icon: "ph-map-pin", title: "Підсумки хабів", desc: "Один рядок на хаб за період: метрики, зміна, оцінка, відгуки, публікації, повнота профілю, номери й посилання з ClickUp.", opts: [] },
    { key: "keywords", icon: "ph-magnifying-glass", title: "Пошукові запити", desc: "Місяць, хаб, запит, кількість пошуків, прихований поріг 15 і намір.", opts: [] },
    { key: "posts", icon: "ph-megaphone", title: "Публікації", desc: "Усі дописи періоду й заплановані: дата, статус, кнопка, медіа, текст, посилання.", opts: [] },
    { key: "reviews", icon: "ph-star", title: "Відгуки", desc: "Відгуки періоду: оцінка, автор, текст, відповідь, скільки днів до відповіді, теми.", opts: [] },
    { key: "health", icon: "ph-list-checks", title: "Чеклист профілів", desc: "Повнота профілю й результат кожної перевірки по хабах.", opts: [] },
  ];

  const typeLabel = l => (l.type === "FREITTY" ? "FREITTY" : l.type ? "Партнерський" : "");

  // ---------- builders: () -> {cols, rows} ----------
  function bucketsOf(a, b) {
    if (X.gran === "total") return [{ a, b }];
    const out = [];
    let i = a;
    while (i <= b) {
      const d = G.dateAt(i);
      let end;
      if (X.gran === "day") end = i;
      else if (X.gran === "week") end = i + (6 - ((d.getUTCDay() + 6) % 7));
      else end = G.idxOf(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
      end = Math.min(end, b);
      out.push({ a: i, b: end });
      i = end + 1;
    }
    return out;
  }
  function metricsSet() {
    const { a, b } = G.UI.period, ms = METRICS.filter(m => X.metrics.has(m.key));
    const groups = X.agg ? [{ name: `Обрані хаби (${G.L().length})`, locs: G.L(), l: null }] : G.L().map(l => ({ name: l.name, locs: [l], l }));
    const wk = X.gran === "week";
    const cols = ["Початок", "Кінець", ...(wk ? ["ISO-тиждень"] : []), "Хаб", "Тип", "Регіон", ...ms.map(m => m.label)];
    const rows = [];
    for (const bk of bucketsOf(a, b)) for (const g of groups) {
      const v = k => G.sumAll(k, bk.a, bk.b, g.locs);
      const views = v(["dmaps", "dsearch", "mmaps", "msearch"]), inter = v(["calls", "dir", "web"]);
      rows.push([iso(G.dateAt(bk.a)), iso(G.dateAt(bk.b)), ...(wk ? [G.isoWeek(G.dateAt(bk.a)).label] : []), g.name, g.l ? typeLabel(g.l) : "", g.l ? G.regionOf(g.l) : "",
        ...ms.map(m => (m.ratio ? (views ? Math.round((inter / views) * 10000) / 10000 : null) : v(m.keys)))]);
    }
    return { cols, rows };
  }
  function hubsSet() {
    const { a, b } = G.UI.period, [pa, pb] = G.prevRange(), D = G.D, t0 = G.dateAt(a).getTime(), t1 = G.dateAt(b).getTime() + DAY;
    const health = window.Health ? Object.fromEntries(window.Health.evaluate().map(r => [r.l.id, r.score])) : {};
    const cols = ["Хаб", "Тип", "Оператор", "Регіон", "Адреса", "Перегляди", "Дзвінки", "Маршрути", "Переходи на сайт", "Взаємодії", "Коефіцієнт взаємодії", "Частка Карт",
      `Дзвінки: зміна (${G.cmpLabel()})`, "Оцінка Google", "Відгуків усього", "Відгуків без відповіді", "Публікацій за період", "Днів з останньої публікації", "Повнота профілю",
      "CallRail: Карти", "CallRail: реклама в Картах", "Google Ads", "Посилання на Карти", "Сторінка на сайті", "Форма відгуку"];
    const rows = G.L().map(l => {
      const s = G.hubStats(l.id, a, b), prev = G.sum(l.id, ["calls"], pa, pb);
      const rs = (D.reviewSummary || {})[l.id] || {}, revs = (D.reviews || []).filter(r => r.locId === l.id);
      const posts = D.posts.filter(p => p.locId === l.id && p.state === "LIVE" && p.t);
      const last = posts.reduce((m, p) => (p.t > m ? p.t : m), null);
      return [l.name, typeLabel(l), l.operator || "", G.regionOf(l), l.address, s.views, s.calls, s.dir, s.web, s.inter, s.rate != null ? Math.round(s.rate * 10000) / 10000 : null,
        s.mapsShare != null ? Math.round(s.mapsShare * 10000) / 10000 : null, prev > 0 && pa >= 0 ? Math.round(((s.calls - prev) / prev) * 10000) / 10000 : null,
        rs.avg != null ? Math.round(rs.avg * 100) / 100 : null, rs.total ?? null, revs.filter(r => !r.reply).length,
        posts.filter(p => p.t.getTime() >= t0 && p.t.getTime() < t1).length, last ? Math.floor((Date.now() - last) / DAY) : null,
        health[l.id] != null ? Math.round(health[l.id] * 100) / 100 : null, l.maps_callrail || "", l.ads_callrail || "", l.google_ads ? "так" : "ні", l.maps_url || "", l.page || "", l.review_url || ""];
    });
    return { cols, rows };
  }
  function keywordsSet() {
    const { a, b } = G.UI.period, yms = new Set(G.months(a, b).map(m => m.ym));
    const name = id => (G.D.locs.find(l => l.id === id) || {}).name || id;
    const rows = G.D.kw.filter(r => yms.has(r.ym) && G.inSel(r.loc)).map(r => [`${r.y}-${String(r.m).padStart(2, "0")}`, name(r.loc), r.kw, r.v, r.thr ? "так" : "ні",
      (window.Intent.CAT[r.cat] || {}).label || "", (window.Intent.GROUPS.find(g => g.key === r.grp) || {}).label || ""]);
    return { cols: ["Місяць", "Хаб", "Запит", "Пошуки", "Приховано (≤15)", "Намір", "Група наміру"], rows };
  }
  function postsSet() {
    const { a, b } = G.UI.period, t0 = G.dateAt(a).getTime(), t1 = G.dateAt(b).getTime() + DAY;
    const ST = { LIVE: "Опубліковано", SCHEDULED: "Заплановано", REJECTED: "Відхилено", PROCESSING: "Обробляється" };
    const rows = G.D.posts.filter(p => G.inSel(p.locId) && (p.state === "SCHEDULED" || (p.t && p.t.getTime() >= t0 && p.t.getTime() < t1)))
      .sort((x, y) => (y.t || 0) - (x.t || 0))
      .map(p => [p.t ? iso(p.t) : "", p.hub, ST[p.state] || p.state, p.topic_type, p.cta_type, p.cta_url, p.media_format, p.media_count, p.summary, p.search_url]);
    return { cols: ["Дата", "Хаб", "Статус", "Тип", "Кнопка", "Посилання кнопки", "Медіа", "Кількість медіа", "Текст", "Посилання на допис"], rows };
  }
  function reviewsSet() {
    const { a, b } = G.UI.period, t0 = G.dateAt(a).getTime(), t1 = G.dateAt(b).getTime() + DAY;
    const T = window.Reviews ? window.Reviews.TOPICS : [];
    const rows = (G.D.reviews || []).filter(r => G.inSel(r.locId) && r.ts >= t0 && r.ts < t1).sort((x, y) => y.ts - x.ts).map(r => [
      iso(new Date(r.ts)), r.hub, r.stars, r.reviewer || "Анонім", r.comment || "", r.reply || "", r.replyTs ? iso(new Date(r.replyTs)) : "",
      r.replyTs ? Math.round(((r.replyTs - r.ts) / DAY) * 10) / 10 : null, T.filter(t => r.comment && t.rx.test(r.comment)).map(t => t.label).join(", ")]);
    return { cols: ["Дата", "Хаб", "Оцінка", "Автор", "Відгук", "Відповідь власника", "Дата відповіді", "Днів до відповіді", "Теми"], rows };
  }
  function healthSet() {
    if (!window.Health) return { cols: [], rows: [] };
    const CH = window.Health.CHECKS;
    const rows = window.Health.evaluate().map(r => [r.l.name, typeLabel(r.l), r.score != null ? Math.round(r.score * 100) / 100 : null, ...r.res.map(v => (v == null ? "–" : v ? "так" : "ні"))]);
    return { cols: ["Хаб", "Тип", "Повнота профілю", ...CH.map(c => c.label)], rows };
  }
  const BUILD = { metrics: metricsSet, hubs: hubsSet, keywords: keywordsSet, posts: postsSet, reviews: reviewsSet, health: healthSet };

  // ---------- writers ----------
  function csvCell(v) {
    if (v == null) return "";
    if (typeof v === "number") return X.sep === ";" ? String(v).replace(".", ",") : String(v);
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;                    // no spreadsheet formula injection
    return new RegExp(`["\\n\\r${X.sep}]`).test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function download(name, blob) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  let xlsxReady = null;
  function loadXlsx() {
    if (!xlsxReady) xlsxReady = new Promise((ok, bad) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; s.onload = () => ok(window.XLSX); s.onerror = () => bad(new Error("бібліотека Excel не завантажилась")); document.head.appendChild(s); });
    return xlsxReady;
  }
  const SHEET = { metrics: "Метрики", hubs: "Хаби", keywords: "Запити", posts: "Публікації", reviews: "Відгуки", health: "Чеклист" };
  function fileBase(set) { const { a, b } = G.UI.period; return `freitty_gbp_${set}_${iso(G.dateAt(a))}_${iso(G.dateAt(b))}`; }
  async function exportSets(keys, fmt) {
    const msg = $("ex-msg");
    try {
      msg.textContent = "Готуємо файл…";
      if (fmt === "xlsx") {
        const XLSX = await loadXlsx();
        const wb = XLSX.utils.book_new();
        keys.forEach(k => { const d = BUILD[k](); const ws = XLSX.utils.aoa_to_sheet([d.cols, ...d.rows]); ws["!cols"] = d.cols.map(c => ({ wch: Math.min(48, Math.max(10, c.length + 2)) })); XLSX.utils.book_append_sheet(wb, ws, SHEET[k]); });
        XLSX.writeFile(wb, (keys.length > 1 ? fileBase("all") : fileBase(keys[0])) + ".xlsx");
      } else if (fmt === "csv") {
        const d = BUILD[keys[0]]();
        const text = [d.cols, ...d.rows].map(r => r.map(csvCell).join(X.sep)).join("\r\n");
        download(fileBase(keys[0]) + ".csv", new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
      } else {
        const d = BUILD[keys[0]]();
        download(fileBase(keys[0]) + ".json", new Blob([JSON.stringify(d.rows.map(r => Object.fromEntries(d.cols.map((c, i) => [c, r[i]]))), null, 2)], { type: "application/json" }));
      }
      msg.textContent = "Файл завантажено.";
    } catch (e) { msg.innerHTML = `<span class="neg">Не вийшло: ${esc(e.message)}. Спробуйте CSV.</span>`; }
  }

  // ---------- UI ----------
  function wire() {
    X.metrics = new Set(METRICS.filter(m => m.on).map(m => m.key));
    const seg = (id, key) => document.querySelectorAll(`#${id} button`).forEach(btn => btn.addEventListener("click", () => { X[key] = btn.dataset.v; render(); }));
    seg("ex-gran", "gran"); seg("ex-format", "fmt"); seg("ex-sep", "sep");
    $("ex-agg").addEventListener("change", e => { X.agg = e.target.checked; render(); });
    $("ex-go").addEventListener("click", () => exportSets([X.set], X.fmt));
    $("ex-all").addEventListener("click", () => exportSets(SETS.map(s => s.key), "xlsx"));
    X.wired = true;
  }
  function render() {
    if (!X.wired) wire();
    const set = SETS.find(s => s.key === X.set);
    $("ex-sets").innerHTML = SETS.map(s => `<button type="button" class="ex-set" aria-pressed="${s.key === X.set}" data-k="${s.key}"><span class="t"><i class="ph ${s.icon}" aria-hidden="true"></i>${esc(s.title)}</span><span class="d">${esc(s.desc)}</span></button>`).join("");
    $("ex-sets").querySelectorAll(".ex-set").forEach(b => b.addEventListener("click", () => { X.set = b.dataset.k; render(); }));
    ["gran", "format", "sep"].forEach(id => document.querySelectorAll(`#ex-${id} button`).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === X[id === "format" ? "fmt" : id]))));
    $("ex-gran-row").style.display = set.opts.includes("gran") ? "" : "none";
    $("ex-metrics-row").style.display = set.opts.includes("metrics") ? "" : "none";
    $("ex-agg-row").style.display = set.opts.includes("agg") ? "" : "none";
    $("ex-sep-row").style.display = X.fmt === "csv" ? "" : "none";
    $("ex-agg").checked = X.agg;
    $("ex-metrics").innerHTML = METRICS.map(m => `<button type="button" class="chip" aria-pressed="${X.metrics.has(m.key)}" data-k="${m.key}">${esc(m.label)}</button>`).join("");
    $("ex-metrics").querySelectorAll(".chip").forEach(ch => ch.addEventListener("click", () => { const k = ch.dataset.k; if (X.metrics.has(k)) { if (X.metrics.size > 1) X.metrics.delete(k); } else X.metrics.add(k); render(); }));
    $("ex-go-label").textContent = `Завантажити ${({ xlsx: "Excel", csv: "CSV", json: "JSON" })[X.fmt]}`;
    const d = BUILD[X.set]();
    const { a, b } = G.UI.period;
    $("ex-desc").innerHTML = `<p class="body-6"><b>${esc(set.title)}.</b> ${esc(set.desc)}</p>
      <p class="body-6">Хаби: ${G.L().length} з ${G.D.locs.length}. Період: ${G.fmtDate(G.dateAt(a))} – ${G.fmtDate(G.dateAt(b))}.${X.set === "health" ? " Чеклист не залежить від періоду." : ""}</p>
      <p class="body-6">${d.rows.length.toLocaleString("uk-UA")} рядків × ${d.cols.length} стовпців. Частки (коефіцієнт, частка Карт, зміна) записані десятковим дробом: 0,25 = 25%.</p>`;
    $("ex-count").textContent = d.rows.length > 15 ? `Перші 15 з ${d.rows.length.toLocaleString("uk-UA")} рядків.` : `${d.rows.length} рядків.`;
    const cell = v => (v == null ? `<span class="muted">—</span>` : typeof v === "number" ? v.toLocaleString("uk-UA") : esc(String(v).length > 80 ? String(v).slice(0, 79) + "…" : v));
    $("ex-preview").innerHTML = d.rows.length ? `<thead><tr>${d.cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${d.rows.slice(0, 15).map(r => `<tr>${r.map(v => `<td class="${typeof v === "number" ? "num" : ""}">${cell(v)}</td>`).join("")}</tr>`).join("")}</tbody>`
      : `<tbody><tr><td>${G.empty("За цими фільтрами даних немає.", "ph-tray")}</td></tr></tbody>`;
  }
  window.Export = { render };
})();
