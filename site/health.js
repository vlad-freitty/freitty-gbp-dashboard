// «Профілі»: profile health checklist per hub, from the GBP Business Information API, posts and reviews.
(function () {
  "use strict";
  const G = window.GBP, C = window.Charts, esc = C.esc;
  const $ = id => document.getElementById(id);
  const DAY = 86400000;
  const H = { sort: { col: "score", asc: true } };
  const digits = s => String(s || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const pagePath = u => { try { return new URL(u).pathname.replace(/\/+$/, "").toLowerCase(); } catch (e) { return ""; } };

  // each check: (ctx) -> true | false | null (not applicable / no data)
  const CHECKS = [
    { key: "primary", group: "Профіль", label: "Основна категорія", why: "Головний сигнал Google, за якими запитами показувати профіль.", fn: c => (c.p ? !!c.p.primary : null) },
    { key: "extra", group: "Профіль", label: "2+ додаткові категорії", why: "Наприклад, Logistics service, Freight forwarding service, Trucking company: більше запитів, за якими профіль з’являється.", fn: c => (c.p ? (c.p.additional || []).length >= 2 : null) },
    { key: "desc", group: "Профіль", label: "Опис від 500 символів", why: "Google дозволяє 750. Опис з послугами й містом допомагає в пошуку за послугою.", fn: c => (c.p ? c.p.desc_len >= 500 : null) },
    { key: "hours", group: "Профіль", label: "Години роботи задані", why: "Без годин Google може показувати «години невідомі» і ставити профіль нижче.", fn: c => (c.p ? c.p.hours_days >= 5 : null) },
    { key: "special", group: "Профіль", label: "Святкові години заплановані", why: "Без них Google пише «години можуть відрізнятися» на свята, а люди не дзвонять.", fn: c => (c.p ? c.p.special_future > 0 : null) },
    { key: "utm", group: "Профіль", label: "Сайт з UTM-міткою", why: "Інакше переходи з профілю в Google Analytics змішуються з органікою.", fn: c => (c.p ? /utm_/i.test(c.p.website || "") : null) },
    { key: "phone", group: "Профіль", label: "Номер CallRail у профілі", why: "Основний номер профілю має бути номером CallRail для Карт з ClickUp, інакше дзвінки з Google не видно в CallRail і CRM.", fn: c => (c.p && c.l.maps_callrail ? digits(c.p.phone) === digits(c.l.maps_callrail) : c.p ? !!c.p.phone : null) },
    { key: "page", group: "Профіль", label: "Сайт веде на сторінку хабу", why: "Посилання в профілі має вести на сторінку цього хабу на freitty.com (з ClickUp), а не на головну.", fn: c => (c.p && c.l.page ? pagePath(c.p.website) === pagePath(c.l.page) : null) },
    { key: "photos", group: "Медіа", label: "10+ фото", why: "Профілі з фото отримують більше запитів маршруту й переходів на сайт.", fn: c => (c.p && c.p.media_total != null ? c.p.media_total >= 10 : null) },
    { key: "fresh", group: "Медіа", label: "Нові фото за 90 днів", why: "Свіжі фото показують Google, що профіль живий.", fn: c => (c.p && c.p.media_total != null ? c.p.photos_90d > 0 : null) },
    { key: "post7", group: "Публікації", label: "Публікація за 7 днів", why: "Регулярні дописи тримають профіль активним і дають кнопку дії в пошуку.", fn: c => c.lastPostDays != null && c.lastPostDays <= 7 },
    { key: "norej", group: "Публікації", label: "Немає відхилених публікацій", why: "Відхилені дописи не показуються; часта причина: телефон чи посилання в тексті.", fn: c => c.rejected === 0 },
    { key: "reply", group: "Відгуки", label: "Відповіді на 90%+ відгуків", why: "Google враховує відповіді в ранжуванні; клієнти бачать, що хаб на зв’язку.", fn: c => (c.nRev ? c.replyRate >= 0.9 : null) },
    { key: "rating", group: "Відгуки", label: "Оцінка 4,5+", why: "Нижче 4,5 помітно падає кількість дзвінків із пошуку.", fn: c => (c.rating != null ? c.rating >= 4.5 : null) },
    { key: "velocity", group: "Відгуки", label: "2+ нових відгуки за 30 днів", why: "Свіжі відгуки важать для Google більше, ніж старі.", fn: c => c.rev30 >= 2 },
    { key: "noedits", group: "Стан", label: "Без змін від Google", why: "Google сам змінив дані профілю (години, адресу, категорію). Перевірте й підтвердьте або виправте в профілі.", fn: c => (c.p ? !c.p.google_updated : null) },
    { key: "open", group: "Стан", label: "Профіль відкритий", why: "Статус не OPEN означає «тимчасово зачинено» чи «закрито» в пошуку.", fn: c => (c.p ? c.p.open_status === "OPEN" : null) },
  ];

  function ctxFor(l) {
    const D = G.D, now = Date.now();
    const posts = D.posts.filter(p => p.locId === l.id);
    const live = posts.filter(p => p.state === "LIVE" && p.t);
    const lastPost = live.reduce((m, p) => (p.t > m ? p.t : m), null);
    const revs = (D.reviews || []).filter(r => r.locId === l.id);
    const rs = (D.reviewSummary || {})[l.id] || {};
    return {
      l, p: (D.profiles || {})[l.id] || null,
      lastPostDays: lastPost ? Math.floor((now - lastPost) / DAY) : null,
      rejected: posts.filter(p => p.state === "REJECTED").length,
      nRev: revs.length, replyRate: revs.length ? revs.filter(r => r.reply).length / revs.length : null,
      rating: rs.avg ?? null, rev30: revs.filter(r => r.ts >= now - 30 * DAY).length,
    };
  }
  function evaluate() {
    return G.L().map(l => {
      const c = ctxFor(l), res = CHECKS.map(ch => ch.fn(c));
      const app = res.filter(v => v != null), ok = app.filter(Boolean).length;
      return { l, c, res, score: app.length ? ok / app.length : null, ok, n: app.length };
    });
  }

  function render() {
    const rows = evaluate();
    if (!Object.keys(G.D.profiles || {}).length) $("hl-banner").innerHTML = `<div class="banner warn"><i class="ph ph-info" aria-hidden="true"></i><span class="body-5">Дані профілів (категорії, години, фото) з’являться після наступного щоденного оновлення. Поки що перевіряються лише публікації й відгуки.</span></div>`;
    else $("hl-banner").innerHTML = "";
    const scored = rows.filter(r => r.score != null);
    const avg = scored.length ? scored.reduce((t, r) => t + r.score, 0) / scored.length : null;
    const failing = CHECKS.map((ch, k) => ({ ch, bad: rows.filter(r => r.res[k] === false) })).filter(x => x.bad.length).sort((x, y) => y.bad.length - x.bad.length);
    G.renderKpis($("hl-kpis"), [
      { label: "Середня повнота профілю", icon: "ph-gauge", value: G.fmtPct(avg, 0), delta: `<span>${CHECKS.length} перевірок на хаб</span>` },
      { label: "Хабів від 80%", icon: "ph-check-circle", value: `${scored.filter(r => r.score >= 0.8).length} з ${rows.length}`, delta: "" },
      { label: "Найчастіша прогалина", icon: "ph-warning", value: failing[0] ? `${failing[0].bad.length}` : "0", delta: failing[0] ? `<span>${esc(failing[0].ch.label)}</span>` : `<span>прогалин немає</span>` },
      { label: "Змінені Google", icon: "ph-pencil-simple", value: G.fmtInt(rows.filter(r => r.c.p && r.c.p.google_updated).length), delta: `<span>треба перевірити дані</span>` },
    ]);

    // what to fix first
    $("hl-fix").innerHTML = failing.length ? failing.map(x => `<div class="fix-row"><div><div class="body-4">${esc(x.ch.label)} <span class="badge ${x.bad.length > rows.length / 2 ? "bad" : "warn"}">${x.bad.length} з ${rows.length}</span></div>
      <div class="caption-5 muted" style="margin-top:2px">${esc(x.ch.why)}</div><div class="caption-5" style="margin-top:4px">${x.bad.map(r => `<a href="${G.hubLink(r.l.name)}">${esc(r.l.name)}</a>`).join(", ")}</div></div></div>`).join("")
      : G.empty("Усі перевірки пройдено.", "ph-check-circle");

    // matrix hubs × checks
    const st = H.sort, list = G.sortRows(rows.map(r => ({ ...r, hub: r.l.name })), st);
    const groups = []; CHECKS.forEach(ch => { const g = groups[groups.length - 1]; if (g && g.name === ch.group) g.n++; else groups.push({ name: ch.group, n: 1 }); });
    const mark = v => (v == null ? `<span class="hc na" title="немає даних">–</span>` : v ? `<span class="hc ok" title="так"><i class="ph-fill ph-check-circle" aria-label="так"></i></span>` : `<span class="hc bad" title="ні"><i class="ph-fill ph-x-circle" aria-label="ні"></i></span>`);
    $("hl-table").innerHTML = `<thead><tr><th rowspan="2" class="sortable" data-col="hub" data-type="text">Хаб <span class="arr">${st.col === "hub" ? (st.asc ? "↑" : "↓") : ""}</span></th><th rowspan="2" class="sortable num" data-col="score">Повнота <span class="arr">${st.col === "score" ? (st.asc ? "↑" : "↓") : ""}</span></th>${groups.map(g => `<th colspan="${g.n}" class="grp-h">${esc(g.name)}</th>`).join("")}<th rowspan="2"></th></tr>
      <tr>${CHECKS.map(ch => `<th class="chk-h" title="${esc(ch.why)}">${esc(ch.label)}</th>`).join("")}</tr></thead><tbody>` +
      list.map(r => `<tr><td class="body-5 nowrap"><a href="${G.hubLink(r.l.name)}">${esc(r.l.name)}</a></td>
        <td class="num"><span class="inline-bar"><span class="bar" style="width:${Math.max(2, 56 * (r.score || 0))}px;background:${C.color((r.score || 0) >= 0.8 ? "--s1" : (r.score || 0) >= 0.6 ? "--s2" : "--s8")}"></span>${G.fmtPct(r.score, 0)}</span></td>
        ${r.res.map(mark).map(h => `<td class="chk">${h}</td>`).join("")}
        <td class="nowrap">${r.c.p && r.c.p.maps_uri ? `<a href="${esc(r.c.p.maps_uri)}" target="_blank" rel="noopener" title="Відкрити на Картах Google"><i class="ph ph-arrow-square-out" aria-hidden="true"></i></a>` : ""}</td></tr>`).join("") + "</tbody>";
    $("hl-table").querySelectorAll("th.sortable").forEach(th => th.addEventListener("click", () => {
      const col = th.dataset.col; if (H.sort.col === col) H.sort.asc = !H.sort.asc; else H.sort = { col, asc: th.dataset.type === "text" || col === "score" }; render();
    }));
  }

  window.Health = { render, CHECKS, evaluate };
})();
