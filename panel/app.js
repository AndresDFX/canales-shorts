"use strict";
// Panel de métricas de Datos Salvajes: datos de /api/videos (services/dashboard.py).

const fmt = new Intl.NumberFormat("es-CO");
const fmt1 = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

let DATA = null;
let sortKey = "score";
let sortDir = -1;
let selectedId = null;
let CHANNEL = "datos-salvajes";
let CHANNELS = [];
let SOCIAL = [];

const COLUMNS = [
  { key: "rank", label: "#", num: true, sortable: false },
  { key: "title", label: "Vídeo" },
  { key: "published_date", label: "Publicado" },
  { key: "score", label: "Puntuación", num: true, better: "up" },
  { key: "verdict", label: "Veredicto" },
  { key: "views", label: "Visualizaciones", num: true },
  { key: "stayed_pct", label: "Se quedaron", num: true, better: "up" },
  { key: "avg_pct", label: "% visto", num: true, better: "up" },
  { key: "drop_4_10", label: "Caída 4-10 s", num: true, better: "down" },
  { key: "likes", label: "Me gusta", num: true },
  { key: "comments", label: "Coment.", num: true },
  { key: "shares", label: "Compart.", num: true },
  { key: "subscribers", label: "Subs.", num: true },
];

// --- Formato ------------------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n0 = (v) => (v == null ? "—" : fmt.format(v));
const pct = (v) => (v == null ? "—" : `${fmt1.format(v)} %`);
const secs = (s) => (s == null ? "—" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);

function dateLabel(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function ageLabel(days) {
  if (days == null) return "";
  if (days === 0) return "hoy";
  return days === 1 ? "hace 1 día" : `hace ${days} días`;
}

function timeLabel(iso) {
  if (!iso) return "nunca";
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// Veredicto de la evaluación diaria: icono + texto (nunca solo color).
const VERDICTS = {
  "funciona": { icon: "✓", cls: "good" },
  "regular": { icon: "~", cls: "" },
  "no funciona": { icon: "✕", cls: "bad" },
  "muy pronto": { icon: "…", cls: "" },
};
function verdictChip(verdict) {
  if (!verdict) return `<span class="muted">—</span>`;
  const v = VERDICTS[verdict] || { icon: "", cls: "" };
  return `<span class="chip ${v.cls}"><span aria-hidden="true">${v.icon}</span> ${esc(verdict)}</span>`;
}

// Estado de una lección (services/evaluation.py: lesson_status).
function lessonStatus(lesson, rules, mature) {
  switch (lesson.status) {
    case "aplicada": return { cls: "good", text: "Se aplica sola a los guiones" };
    case "montaje": return { cls: "", text: "Montaje: hay que cambiar el código, para revisar" };
    case "faltan vídeos": return { cls: "", text: `Pendiente: ${mature} de ${rules.min_mature_videos} vídeos maduros` };
    case "poca confianza": return { cls: "", text: "Pendiente: confianza baja" };
    case "sin respaldo": return { cls: "", text: `Pendiente: necesita ${rules.min_evidence} vídeos que la respalden` };
    case "desactivada": return { cls: "", text: "No se aplica (apply_lessons: false)" };
    default: return { cls: "", text: lesson.status || "" };
  }
}

// --- Carga ----------------------------------------------------------------------------------------

async function load() {
  document.getElementById("main").classList.add("loading");
  try {
    const [res, chRes] = await Promise.all([fetch(`/api/videos?channel=${CHANNEL}`, { cache: "no-store" }),
      fetch("/api/channels", { cache: "no-store" })]);
    const accounts = await chRes.json();
    CHANNELS = accounts.filter((c) => c.youtube !== false);
    SOCIAL = accounts.filter((c) => c.social);
    renderSocial();
    renderChannels();
    renderBest();
    renderActions();
    DATA = await res.json();
    DATA.videos.forEach((v) => { v.verdict = v.evaluation ? v.evaluation.verdict : null; });
    render();
  } catch (err) {
    $("updated").textContent = `No pude leer las métricas: ${err}`;
  } finally {
    document.getElementById("main").classList.remove("loading");
  }
}

function render() {
  const { videos, channel, updated_at, weights } = DATA;
  $("updated").textContent = videos.length
    ? `${channel.videos} ${channel.videos === 1 ? "vídeo" : "vídeos"} · última recogida: ${timeLabel(updated_at)}`
    : "Todavía no hay métricas recogidas";
  $("score-hint").textContent =
    `Puntuación (0-100) = ${weights.stayed * 100} % «se quedaron viendo» + ${weights.viewed * 100} % del vídeo visto ` +
    `(hasta el 100 %) + ${weights.likes * 100} % me gusta (un 5 % de me gusta por visualización interesada cuenta como el máximo). ` +
    `Las flechas comparan con la mediana del canal a partir de 3 vídeos.`;
  renderKpis(channel, videos);
  renderReview(DATA.review);
  renderRanking();
  renderGroups(DATA.groups);
  if (selectedId) {
    const v = videos.find((x) => x.video_id === selectedId);
    if (v) renderDetail(v);
  }
}

// --- Indicadores ------------------------------------------------------------------------------------

function renderKpis(c, videos) {
  if (!videos.length) {
    $("kpis").innerHTML = "";
    return;
  }
  const best = videos.find((v) => v.score != null);
  const tiles = [
    { cls: "hero", label: "Visualizaciones totales", value: n0(c.views), note: `${c.videos} ${c.videos === 1 ? "Short" : "Shorts"}` },
    { label: "Se quedaron viendo (media)", value: pct(c.stayed_pct), note: "el resto lo deslizó" },
    { label: "Del vídeo visto (media)", value: pct(c.avg_pct), note: "duración media de cada visualización" },
    { label: "Me gusta", value: n0(c.likes) },
    { label: "Suscriptores ganados", value: n0(c.subscribers) },
    { label: "Mejor puntuación", value: best ? fmt1.format(best.score) : "—", note: best ? (best.animal || best.title || "") : "" },
  ];
  $("kpis").innerHTML = tiles
    .map((t) => `<div class="kpi ${t.cls || ""}"><div class="label">${esc(t.label)}</div><div class="value">${esc(t.value)}</div>${t.note ? `<div class="note">${esc(t.note)}</div>` : ""}</div>`)
    .join("");
}

// --- Evaluación del día ------------------------------------------------------------------------------------

function renderReview(review) {
  const box = $("review");
  if (!review) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const meta = [
    `${review.videos} ${review.videos === 1 ? "vídeo evaluado" : "vídeos evaluados"}`,
    `${review.mature_videos} ${review.mature_videos === 1 ? "maduro" : "maduros"} (48 h o más publicados)`,
    review.model,
    review.cost_usd == null ? "" : `≈ US$${fmt.format(review.cost_usd)}`,
  ].filter(Boolean).join(" · ");
  const lessons = review.lessons.length
    ? `<ul class="lessons">${review.lessons.map((l) => {
        const s = lessonStatus(l, review.rules, review.mature_videos);
        const evidence = (l.evidence || []).length;
        return `<li><p>${esc(l.lesson)}</p>
          <p class="lesson-meta"><span class="chip ${s.cls}">${s.cls === "good" ? '<span aria-hidden="true">✓</span> ' : ""}${esc(s.text)}</span>
          <span>${esc(l.applies_to)} · confianza ${esc(l.confidence)} · ${evidence} ${evidence === 1 ? "vídeo la respalda" : "vídeos la respaldan"}${(l.counter_evidence || []).length ? ` · ${l.counter_evidence.length} en contra` : ""}</span></p></li>`;
      }).join("")}</ul>`
    : `<p class="muted">Todavía no hay lecciones.</p>`;
  box.innerHTML = `
    <div class="card-head">
      <h2 id="review-title">Evaluación del día · ${dateLabel(review.run_date)}</h2>
      <p class="hint">${esc(meta)}</p>
    </div>
    <p class="review-summary">${esc(review.summary)}</p>
    <div class="section"><h3>Lecciones para los vídeos siguientes</h3>
      <p class="hint">Las de guion y de tema se aplican solas a los guiones nuevos con confianza media o alta, ${review.rules.min_evidence} vídeos maduros que las respalden y ${review.rules.min_mature_videos} vídeos maduros evaluados en el canal. Las de montaje quedan para revisarlas.</p>
      ${lessons}</div>`;
}

// --- Ranking --------------------------------------------------------------------------------------------

function cmp(v, key, better) {
  const med = DATA.channel.median[key];
  if (DATA.videos.length < 3 || v == null || med == null || v === med) return "";
  const above = v > med;
  const good = better === "up" ? above : !above;
  const words = `${above ? "por encima" : "por debajo"} de la mediana del canal (${fmt1.format(med)})`;
  return `<span class="cmp ${good ? "up" : "down"}" title="${words}" aria-label="${words}">${above ? "▲" : "▼"}</span>`;
}

function sortedVideos() {
  const list = [...DATA.videos];
  list.sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    if (typeof x === "string") return sortDir * x.localeCompare(y, "es");
    return sortDir * (x - y);
  });
  return list;
}

function renderRanking() {
  const wrap = $("ranking-wrap");
  if (!DATA.videos.length) {
    wrap.innerHTML = `<div class="empty"><strong>Aún no hay métricas</strong>Pulsa «Actualizar métricas»: se abre Chrome con el perfil del canal, lee YouTube Studio
      (unos 30 segundos por vídeo) y guarda una foto de cada vídeo para ver cómo evoluciona.</div>`;
    return;
  }
  const head = COLUMNS.map((c) => {
    const active = c.key === sortKey;
    const aria = active ? (sortDir > 0 ? "ascending" : "descending") : "none";
    const arrow = active ? (sortDir > 0 ? "▲" : "▼") : "";
    const inner = c.sortable === false ? esc(c.label) : `<button type="button" data-sort="${c.key}">${esc(c.label)}<span class="arrow">${arrow}</span></button>`;
    return `<th class="${c.num ? "num" : ""}" aria-sort="${aria}" scope="col">${inner}</th>`;
  }).join("");
  const rows = sortedVideos().map((v, i) => `
    <tr data-id="${esc(v.video_id)}" tabindex="0" class="${v.video_id === selectedId ? "selected" : ""}" aria-selected="${v.video_id === selectedId}">
      <td class="num">${i + 1}</td>
      <td><div class="video-cell"><img class="thumb" src="${esc(v.thumb)}" alt="" loading="lazy">
        <div><div class="video-title">${esc(v.title || v.video_id)}</div>
        <div class="video-meta">${esc([v.animal, v.edit_version !== "—" ? `montaje ${v.edit_version}` : "", v.visibility].filter(Boolean).join(" · "))}</div></div></div></td>
      <td><span class="nowrap">${dateLabel(v.published_date)}</span><span class="sub-num">${ageLabel(v.age_days)}</span></td>
      <td class="num">${v.score == null ? "—" : `<span class="meter" aria-hidden="true"><span style="width:${Math.min(100, v.score)}%"></span></span>${fmt1.format(v.score)}${cmp(v.score, "score", "up")}`}</td>
      <td>${verdictChip(v.verdict)}</td>
      <td class="num">${n0(v.views)}<span class="sub-num">${v.views_per_day == null ? "" : `${fmt1.format(v.views_per_day)}/día`}</span></td>
      <td class="num">${pct(v.stayed_pct)}${cmp(v.stayed_pct, "stayed_pct", "up")}</td>
      <td class="num">${pct(v.avg_pct)}${cmp(v.avg_pct, "avg_pct", "up")}<span class="sub-num">${v.avg_view_s == null ? "" : `${secs(v.avg_view_s)} de ${secs(v.duration_s)}`}</span></td>
      <td class="num">${pct(v.drop_4_10)}${cmp(v.drop_4_10, "drop_4_10", "down")}</td>
      <td class="num">${n0(v.likes)}<span class="sub-num">${v.like_rate == null ? "" : pct(v.like_rate)}</span></td>
      <td class="num">${n0(v.comments)}</td>
      <td class="num">${n0(v.shares)}</td>
      <td class="num">${n0(v.subscribers)}</td>
    </tr>`).join("");
  wrap.innerHTML = `<table id="ranking"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  wrap.querySelectorAll("th button").forEach((b) => b.addEventListener("click", () => {
    const key = b.dataset.sort;
    sortDir = key === sortKey ? -sortDir : (["title", "published_date", "verdict"].includes(key) ? 1 : -1);
    sortKey = key;
    renderRanking();
  }));
  wrap.querySelectorAll("tbody tr").forEach((tr) => {
    const open = () => select(tr.dataset.id);
    tr.addEventListener("click", open);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  });
}

function select(id) {
  selectedId = id;
  const v = DATA.videos.find((x) => x.video_id === id);
  renderRanking();
  if (v) {
    renderDetail(v);
    $("detail").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

// --- Detalle --------------------------------------------------------------------------------------------

function renderDetail(v) {
  const box = $("detail");
  box.hidden = false;
  const media = v.media
    ? `<video class="player" controls preload="metadata" src="${esc(v.media)}" poster="${esc(v.thumb)}"></video>`
    : `<img class="player" src="${esc(v.thumb)}" alt="Miniatura de ${esc(v.title)}" style="object-fit:cover">`;
  const facts = [
    ["Visualizaciones", n0(v.views)],
    ["Interesadas", n0(v.engaged_views)],
    ["Personas distintas", n0(v.unique_viewers)],
    ["Se quedaron viendo", pct(v.stayed_pct)],
    ["Duración media", v.avg_view_s == null ? "—" : `${secs(v.avg_view_s)} (${pct(v.avg_pct)})`],
    ["Me gusta", v.likes == null ? "—" : `${n0(v.likes)} (${pct(v.like_rate)})`],
    ["Comentarios", n0(v.comments)],
    ["Compartidos", n0(v.shares)],
    ["Suscriptores", n0(v.subscribers)],
    ["Horas vistas", v.watch_hours == null ? "—" : fmt1.format(v.watch_hours)],
  ];
  const script = [["Gancho", v.hook], ["Promesa", v.payoff], ["Cierre", v.ending],
    ["Lecciones", (v.lessons_used || []).join(" · ")]].filter(([, t]) => t);
  const ev = v.evaluation;
  const list = (title, items) => (items && items.length ? `<div><h3>${title}</h3><ul class="plain">${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></div>` : "");
  const diagnosis = ev ? `
        <div class="section diagnosis"><h3>Evaluación del ${dateLabel(ev.run_date)}</h3>
          <p>${verdictChip(ev.verdict)} ${esc(ev.summary)}</p>
          ${ev.drop_reason ? `<p><strong>${ev.drop_second == null ? "Dónde se va la gente" : `Mayor caída, del segundo ${fmt.format(ev.drop_second)} al ${fmt.format(ev.drop_second + 3)}`}:</strong> ${esc(ev.drop_reason)}</p>` : ""}
          <div class="two-col">${list("Repetir", ev.keep)}${list("Cambiar", ev.change)}</div>
        </div>` : "";
  box.innerHTML = `
    <div class="card-head">
      <h2>${esc(v.title || v.video_id)}</h2>
      <div class="actions">
        <a href="${esc(v.youtube_url)}" target="_blank" rel="noopener">Ver en YouTube</a>
        <a href="${esc(v.studio_url)}" target="_blank" rel="noopener">Estadísticas en Studio</a>
        <button type="button" id="close-detail">Cerrar</button>
      </div>
    </div>
    <div class="detail-grid">
      <div>${media}<p class="muted" style="font-size:12px">${esc([dateLabel(v.published_date), ageLabel(v.age_days), v.edit_version !== "—" ? `montaje ${v.edit_version}` : "", v.music ? `música: ${v.music}` : ""].filter(Boolean).join(" · "))}</p></div>
      <div>
        <dl class="facts">${facts.map(([k, val]) => `<div><dt>${k}</dt><dd class="num">${esc(val)}</dd></div>`).join("")}</dl>
        ${diagnosis}
        <div class="section"><h3>Retención de la audiencia</h3>${retentionChart(v)}</div>
        <div class="section"><h3>Se quedaron viendo frente a los que lo deslizaron</h3>${segbar(v.stayed_pct)}</div>
        <div class="two-col section">
          <div><h3>De dónde llegan las visualizaciones</h3>${hbars(v.traffic)}</div>
          <div><h3>Países</h3>${hbars(v.regions)}</div>
        </div>
        ${script.length ? `<div class="section"><h3>Guion</h3><dl class="script">${script.map(([k, t]) => `<div><dt>${k}</dt><dd>${esc(t)}</dd></div>`).join("")}</dl></div>` : ""}
        <div class="section"><h3>Visualizaciones en cada recogida</h3>${spark(v.history)}</div>
      </div>
    </div>`;
  $("close-detail").addEventListener("click", () => {
    selectedId = null;
    box.hidden = true;
    renderRanking();
  });
  wireRetention(box, v);
}

// Curva de retención: una serie (azul), franja del segundo 4 al 10 (la caída del colibrí), referencia en 100 %.
const RW = 640, RH = 240, RL = 46, RR = 58, RT = 16, RB = 28;

function retentionGeometry(points, duration) {
  const tMax = Math.max(1, duration || 0, points[points.length - 1][0]);
  const vMax = Math.max(100, Math.ceil(Math.max(...points.map((p) => p[1])) / 50) * 50);
  const iw = RW - RL - RR, ih = RH - RT - RB;
  return { tMax, vMax, iw, ih, x: (t) => RL + (iw * t) / tMax, y: (val) => RT + ih * (1 - val / vMax) };
}

function retentionChart(v) {
  const pts = v.retention || [];
  if (pts.length < 2) return `<p class="muted">Sin curva de retención todavía (YouTube la muestra cuando el vídeo tiene suficientes visualizaciones).</p>`;
  const g = retentionGeometry(pts, v.duration_s);
  let svg = "";
  for (let val = 0; val <= g.vMax; val += 50) {
    svg += `<line x1="${RL}" x2="${RL + g.iw}" y1="${g.y(val)}" y2="${g.y(val)}" stroke="var(--grid)" stroke-width="1"/>`;
    svg += `<text x="${RL - 8}" y="${g.y(val) + 4}" text-anchor="end" class="axis-text">${val} %</text>`;
  }
  const bandEnd = Math.min(10, g.tMax);
  if (bandEnd > 4) {
    svg += `<rect x="${g.x(4)}" y="${RT}" width="${g.x(bandEnd) - g.x(4)}" height="${g.ih}" fill="var(--band)"/>`;
    svg += `<text x="${(g.x(4) + g.x(bandEnd)) / 2}" y="${RT + 12}" text-anchor="middle" class="axis-text">seg. 4-10</text>`;
  }
  svg += `<line x1="${RL}" x2="${RL + g.iw}" y1="${g.y(100)}" y2="${g.y(100)}" stroke="var(--axis)" stroke-width="1"/>`;
  const drop = v.evaluation ? v.evaluation.drop_second : null;
  if (drop != null && drop < g.tMax) {  // mayor caída según la evaluación: rótulo abajo para no chocar con «seg. 4-10»
    svg += `<line x1="${g.x(drop)}" x2="${g.x(drop)}" y1="${RT}" y2="${RT + g.ih}" stroke="var(--ink-2)" stroke-width="1" stroke-dasharray="3 3"/>`;
    svg += `<text x="${g.x(drop) + 4}" y="${RT + g.ih - 6}" class="axis-text">mayor caída</text>`;
  }
  const step = g.tMax > 45 ? 10 : 5;
  for (let t = 0; t <= g.tMax + 0.01; t += step) {
    svg += `<text x="${g.x(t)}" y="${RH - 8}" text-anchor="middle" class="axis-text">${secs(t)}</text>`;
  }
  svg += `<line x1="${RL}" x2="${RL + g.iw}" y1="${g.y(0)}" y2="${g.y(0)}" stroke="var(--axis)" stroke-width="1"/>`;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${g.x(p[0]).toFixed(1)},${g.y(p[1]).toFixed(1)}`).join("");
  const first = pts[0], last = pts[pts.length - 1];
  svg += `<path d="${d}L${g.x(last[0]).toFixed(1)},${g.y(0)}L${g.x(first[0]).toFixed(1)},${g.y(0)}Z" fill="var(--series-1-wash)"/>`;
  svg += `<path d="${d}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  svg += `<circle cx="${g.x(last[0])}" cy="${g.y(last[1])}" r="4" fill="var(--series-1)" stroke="var(--surface)" stroke-width="2"/>`;
  svg += `<text x="${g.x(last[0]) + 8}" y="${g.y(last[1]) + 4}" class="label-text">${pct(last[1])}</text>`;
  svg += `<line class="cross" y1="${RT}" y2="${RT + g.ih}" stroke="var(--axis)" stroke-width="1" visibility="hidden"/>`;
  svg += `<circle class="hover-dot" r="4" fill="var(--series-1)" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>`;
  svg += `<rect class="hit" x="${RL}" y="${RT}" width="${g.iw}" height="${g.ih}" fill="transparent"/>`;
  const label = `Retención de la audiencia: empieza en ${pct(first[1])}, ${pct(pts.find((p) => p[0] >= 10)?.[1])} en el segundo 10 y termina en ${pct(last[1])}`;
  const rows = pts.map((p) => `<tr><td class="num">${secs(p[0])}</td><td class="num">${pct(p[1])}</td></tr>`).join("");
  return `<div class="chart-box" data-chart="retention">
      <svg viewBox="0 0 ${RW} ${RH}" role="img" aria-label="${esc(label)}" tabindex="0">${svg}</svg>
      <div class="tooltip" role="presentation"></div>
    </div>
    <details class="data"><summary>Ver la curva como tabla</summary><div class="data-grid"><table>
      <thead><tr><th class="num" scope="col">Segundo</th><th class="num" scope="col">Retención</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

function wireRetention(root, v) {
  const box = root.querySelector('[data-chart="retention"]');
  if (!box) return;
  const pts = v.retention;
  const g = retentionGeometry(pts, v.duration_s);
  const svg = box.querySelector("svg"), tip = box.querySelector(".tooltip");
  const cross = svg.querySelector(".cross"), dot = svg.querySelector(".hover-dot");
  let index = pts.length - 1;
  const show = (i) => {
    index = Math.max(0, Math.min(pts.length - 1, i));
    const [t, val] = pts[index];
    const r = svg.getBoundingClientRect();
    cross.setAttribute("x1", g.x(t)); cross.setAttribute("x2", g.x(t)); cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", g.x(t)); dot.setAttribute("cy", g.y(val)); dot.setAttribute("visibility", "visible");
    tip.innerHTML = `<strong>${pct(val)}</strong> <span class="muted">en el ${secs(t)}</span>`;
    // Coordenadas dentro de la caja (que en el móvil se desplaza): los SVG no tienen offsetLeft/offsetTop.
    const b = box.getBoundingClientRect();
    tip.style.left = `${r.left - b.left + box.scrollLeft + (g.x(t) / RW) * r.width}px`;
    tip.style.top = `${r.top - b.top + box.scrollTop + (g.y(val) / RH) * r.height}px`;
    tip.style.display = "block";
  };
  const hide = () => { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); tip.style.display = "none"; };
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * RW;
    const t = ((sx - RL) / g.iw) * g.tMax;
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(p[0] - t) < Math.abs(pts[best][0] - t)) best = i; });
    show(best);
  });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("focus", () => show(index));
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); show(index + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); show(index - 1); }
  });
}

// Barra segmentada alta: una sola totalidad (las impresiones del feed) partida en dos.
function segbar(stayed) {
  if (stayed == null) return `<p class="muted">Sin datos todavía.</p>`;
  const swiped = Math.max(0, 100 - stayed);
  const block = (value, color, name) =>
    `<div style="flex:${value} 1 0;background:var(${color})" title="${name}: ${pct(value)}">${value >= 14 ? pct(value) : ""}</div>`;
  return `<div class="segbar" role="img" aria-label="Se quedaron viendo ${pct(stayed)}; lo deslizaron ${pct(swiped)}">
      ${block(stayed, "--series-1", "Se quedaron viendo")}${block(swiped, "--series-2", "Lo deslizaron")}
    </div>
    <div class="legend"><span><i class="key" style="background:var(--series-1)"></i>Se quedaron viendo</span><span><i class="key" style="background:var(--series-2)"></i>Lo deslizaron</span></div>`;
}

// Barras horizontales finas (una serie): valor en la punta.
function hbars(obj) {
  const entries = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return `<p class="muted">Sin datos todavía.</p>`;
  return `<div class="hbars">${entries.map(([name, value]) => `
      <div class="hbar"><span class="name" title="${esc(name)}">${esc(name)}</span>
        <span class="bar">${value > 0 ? `<span style="width:${Math.max(0.5, Math.min(100, value))}%"></span>` : ""}</span>
        <span class="val">${pct(value)}</span></div>`).join("")}</div>`;
}

// Línea mínima de visualizaciones por recogida, con el primer y el último valor rotulados.
function spark(history) {
  const pts = (history || []).filter((h) => h.views != null);
  if (pts.length < 2) return `<p class="muted">Hace falta más de una recogida para ver la evolución.</p>`;
  const W = 320, H = 64, L = 8, R = 70, T = 10, B = 18;
  const times = pts.map((p) => Date.parse(p.captured_at));
  const t0 = Math.min(...times), t1 = Math.max(...times);
  const vMax = Math.max(...pts.map((p) => p.views)), vMin = Math.min(...pts.map((p) => p.views));
  const x = (t) => L + ((W - L - R) * (t - t0)) / Math.max(1, t1 - t0);
  const y = (v) => T + (H - T - B) * (1 - (v - vMin) / Math.max(1, vMax - vMin));
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(times[i]).toFixed(1)},${y(p.views).toFixed(1)}`).join("");
  const last = pts[pts.length - 1];
  return `<div class="chart-box spark"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visualizaciones: de ${n0(pts[0].views)} a ${n0(last.views)} entre ${timeLabel(pts[0].captured_at)} y ${timeLabel(last.captured_at)}">
      <path d="${d}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(t1)}" cy="${y(last.views)}" r="4" fill="var(--series-1)" stroke="var(--surface)" stroke-width="2"/>
      <text x="${x(t1) + 8}" y="${y(last.views) + 4}" class="label-text">${n0(last.views)}</text>
      <text x="${L}" y="${H - 4}" class="axis-text">${timeLabel(pts[0].captured_at)}</text>
    </svg></div>`;
}

// --- Qué funciona -----------------------------------------------------------------------------------------

function renderGroups(groups) {
  const blocks = (groups || []).filter((g) => g.rows.length);
  if (!blocks.length) {
    $("groups").innerHTML = `<p class="muted">Aparecerá cuando haya vídeos con métricas.</p>`;
    return;
  }
  $("groups").innerHTML = blocks.map((g) => `
    <div><h3>${esc(g.name)}</h3><div class="table-scroll"><table>
      <thead><tr><th scope="col">Grupo</th><th class="num" scope="col">Vídeos</th><th class="num" scope="col">Se quedaron</th>
        <th class="num" scope="col">% visto</th><th class="num" scope="col">Vistas/día</th><th class="num" scope="col">Puntuación</th></tr></thead>
      <tbody>${g.rows.map((r) => `<tr><td>${esc(r.value)}</td><td class="num">${r.n}</td><td class="num">${pct(r.stayed_pct)}</td>
        <td class="num">${pct(r.avg_pct)}</td><td class="num">${r.views_per_day == null ? "—" : fmt1.format(r.views_per_day)}</td>
        <td class="num">${r.score == null ? "—" : fmt1.format(r.score)}</td></tr>`).join("")}</tbody></table></div></div>`).join("");
}

// --- Recogida de métricas ------------------------------------------------------------------------------

async function pollCollect(first = false) {
  try {
    const s = await (await fetch("/api/collect", { cache: "no-store" })).json();
    const status = $("collect-status");
    status.classList.toggle("error", Boolean(s.error));
    status.textContent = s.running ? s.message : s.error ? `Error: ${s.error}` : first ? "" : s.message;
    $("collect").disabled = s.running;
    if (s.running) setTimeout(() => pollCollect(), 2000);
    else if (!first) load();
  } catch (err) {
    $("collect-status").textContent = `Sin conexión con el panel: ${err}`;
  }
}

async function startCollect() {
  $("collect").disabled = true;
  $("collect-status").classList.remove("error");
  $("collect-status").textContent = "Abriendo Chrome…";
  await fetch("/api/collect", { method: "POST", headers: { "X-Panel": "1" } });
  pollCollect();
}

function toggleTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("panel-theme", root.dataset.theme); } catch (e) { /* sin almacenamiento: solo esta vez */ }
}

$("collect").addEventListener("click", startCollect);
$("theme").addEventListener("click", toggleTheme);
load();
pollCollect(true);

// --- Los canales (multicanal, 1 dic 2026) ---------------------------------------------------------------

const KIND = { animals: "Animales · español", history: "Historia · inglés", stickman: "Animado · inglés", tips: "Isométrico · español", dilemas: "Dilemas · español", platos: "Carreras de platos · español" };
const NUM = ["", "El canal", "Los dos canales", "Los tres canales", "Los cuatro canales", "Los cinco canales", "Los seis canales"];

function renderChannels() {
  const cur = CHANNELS.find((c) => c.slug === CHANNEL);
  $("channel-name").textContent = cur ? cur.name : "";
  $("channels-title").textContent = NUM[CHANNELS.length] || `Los ${CHANNELS.length} canales`;
  const rows = CHANNELS.map((c) => `
    <tr data-slug="${esc(c.slug)}" tabindex="0" class="${c.slug === CHANNEL ? "selected" : ""}" aria-selected="${c.slug === CHANNEL}">
      <td><strong>${esc(c.name)}</strong><span class="sub-num">${esc(KIND[c.kind] || c.kind)} · <a href="${esc(c.url)}" target="_blank" rel="noopener">ver canal</a></span></td>
      <td>${c.automation ? "Automático" : "En pruebas"}</td>
      <td class="num">${n0(c.public_videos)}</td>
      <td class="num">${n0(c.views)}</td>
      <td class="num">${pct(c.stayed_pct)}</td>
      <td class="num">${pct(c.avg_pct)}</td>
      <td class="num">${c.median_score == null ? "—" : fmt1.format(c.median_score)}</td>
      <td class="num">${n0(c.scheduled_ahead)}</td>
      <td class="num">${n0(c.ready)}<span class="sub-num">${c.in_progress ? `+${c.in_progress} en curso` : ""}</span></td>
    </tr>`).join("");
  $("channels").innerHTML = `<table id="channel-table"><thead><tr>
      <th scope="col">Canal</th><th scope="col">Estado</th><th class="num" scope="col">Vídeos públicos</th>
      <th class="num" scope="col">Visualizaciones</th><th class="num" scope="col">Se quedaron</th><th class="num" scope="col">% visto</th>
      <th class="num" scope="col">Puntuación (mediana)</th><th class="num" scope="col">Programados</th><th class="num" scope="col">Listos</th>
    </tr></thead><tbody>${rows}</tbody></table>${pexelsNote(CHANNELS)}`;
  $("channels").querySelectorAll("tbody tr").forEach((tr) => {
    const go = () => { if (tr.dataset.slug !== CHANNEL) { CHANNEL = tr.dataset.slug; selectedId = null; $("detail").hidden = true; load(); } };
    tr.addEventListener("click", (e) => { if (e.target.tagName !== "A") go(); });
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  });
}


// Cuota mensual de Pexels (vídeos de Datos Salvajes); sin Pexels, el canal usa fotos de Wikimedia (plan B)
function pexelsNote(channels) {
  const q = (channels.find(c => c.pexels) || {}).pexels;
  if (!q) return "";
  const reset = q.reset ? new Date(q.reset).toLocaleDateString("es", { day: "numeric", month: "short" }) : "?";
  const state = q.available ? "disponible" : "no disponible ahora: los vídeos nuevos usan fotos de Wikimedia";
  return `<p class="sub-num">Pexels (Datos Salvajes): quedan ${n0(q.remaining)} de ${n0(q.limit)} búsquedas este mes
    (se renueva el ${reset}) · ${state}</p>`;
}


// --- ¿Qué canal va mejor? (12 dic 2026) ---------------------------------------------------------------------

const MEDALS = ["🥇", "🥈", "🥉", "4º", "5º", "6º"];
const BEST_METRICS = [
  { key: "views_7d", label: "Vistas de los últimos 7 días", why: "lo que crece ahora; manda en la clasificación", fmt: n0 },
  { key: "median_views_per_day", label: "Vistas al día por vídeo (mediana)", why: "cuánto rinde un vídeo típico", fmt: (v) => n0(v == null ? null : Math.round(v)) },
  { key: "avg_pct", label: "Parte del vídeo que se ve (media)", why: "retención: lo que más premia YouTube", fmt: pct },
  { key: "stayed_pct", label: "Se quedaron en vez de deslizar", why: "fuerza del gancho inicial", fmt: pct },
  { key: "subscribers", label: "Suscriptores ganados", why: "público que vuelve", fmt: n0 },
  { key: "trend", label: "Tendencia (7 días frente a los 7 anteriores)", why: "si sube o baja", fmt: (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${fmt1.format(v)} %`) },
];

function trendOf(c) {
  return c.views_prev_7d ? Math.round(1000 * (c.views_7d - c.views_prev_7d) / c.views_prev_7d) / 10 : null;
}

function renderBest() {
  const chans = CHANNELS.map((c) => ({ ...c, trend: trendOf(c) }));
  if (!chans.length) return;
  const sum = (k) => chans.reduce((a, c) => a + (c[k] || 0), 0);
  const v7 = sum("views_7d"), prev = sum("views_prev_7d");
  const tr = prev ? Math.round(1000 * (v7 - prev) / prev) / 10 : null;
  const trTxt = tr == null ? "" : `<span class="trend ${tr >= 0 ? "up" : "down"}">${tr >= 0 ? "▲ +" : "▼ "}${fmt1.format(tr)} % frente a la semana anterior</span>`;
  const tiles = [
    { cls: "hero", label: "Visualizaciones totales (todos los canales)", value: n0(sum("views")), note: `${n0(sum("public_videos"))} Shorts publicados` },
    { label: "Vistas últimos 7 días", value: n0(v7), html: trTxt },
    { label: "Suscriptores ganados", value: n0(sum("subscribers")) },
    { label: "Me gusta", value: n0(sum("likes")) },
    { label: "Programados", value: n0(sum("scheduled_ahead")), note: `${n0(sum("ready"))} listos en disco` },
  ];
  $("totals").innerHTML = tiles.map((t) => `<div class="kpi ${t.cls || ""}"><div class="label">${esc(t.label)}</div>
    <div class="value">${esc(t.value)}</div>${t.html ? `<div class="note">${t.html}</div>` : t.note ? `<div class="note">${esc(t.note)}</div>` : ""}</div>`).join("");

  // Puntos: en cada indicador el 1º suma N, el último 1; empate en vistas de 7 días decide
  const points = Object.fromEntries(chans.map((c) => [c.slug, 0]));
  const wins = Object.fromEntries(chans.map((c) => [c.slug, []]));
  for (const m of BEST_METRICS) {
    const ranked = chans.filter((c) => c[m.key] != null).sort((a, b) => b[m.key] - a[m.key]);
    ranked.forEach((c, i) => { points[c.slug] += ranked.length - i; if (i === 0) wins[c.slug].push(m.label.toLowerCase()); });
  }
  const order = [...chans].sort((a, b) => points[b.slug] - points[a.slug] || (b.views_7d || 0) - (a.views_7d || 0));
  const top = order[0], last = order[order.length - 1];
  $("best-verdict").innerHTML = `<strong>${esc(top.name)}</strong> es el que mejor va` +
    (wins[top.slug].length ? ` (gana en ${esc(wins[top.slug].join(", "))})` : "") +
    (order.length > 1 ? `. El que más flojea es <strong>${esc(last.name)}</strong>.` : ".");
  $("podium").innerHTML = `<table class="podium"><thead><tr><th></th><th>Canal</th><th class="num">Puntos</th>
      <th class="num">Vistas 7 días</th><th class="num">Tendencia</th><th class="num">% visto</th><th class="num">Vídeos</th></tr></thead><tbody>
    ${order.map((c, i) => `<tr><td class="pos">${MEDALS[i] || `${i + 1}º`}</td>
      <td><strong>${esc(c.name)}</strong><span class="sub-num">${esc(KIND[c.kind] || c.kind)}</span></td>
      <td class="num">${points[c.slug]}</td><td class="num">${n0(c.views_7d)}</td>
      <td class="num"><span class="trend ${c.trend == null ? "" : c.trend >= 0 ? "up" : "down"}">${BEST_METRICS[5].fmt(c.trend)}</span></td>
      <td class="num">${pct(c.avg_pct)}</td><td class="num">${n0(c.public_videos)}</td></tr>`).join("")}
    </tbody></table>`;

  $("compare").innerHTML = BEST_METRICS.map((m) => {
    const ranked = chans.filter((c) => c[m.key] != null).sort((a, b) => b[m.key] - a[m.key]);
    const max = Math.max(...ranked.map((c) => Math.abs(c[m.key])), 1);
    const bars = ranked.map((c, i) => `<div class="hbar ${i === 0 ? "best" : ""}" title="${esc(c.name)}: ${esc(m.fmt(c[m.key]))}">
        <span class="name">${i === 0 ? "🏆 " : ""}${esc(c.name)}</span>
        <span class="bar"><span style="width:${Math.max(0, 100 * c[m.key] / max)}%"></span></span>
        <span class="val">${esc(m.fmt(c[m.key]))}</span></div>`).join("");
    return `<div><h3>${esc(m.label)}</h3><p class="why">${esc(m.why)}</p><div class="hbars">${bars || "<p class='why'>Sin datos todavía</p>"}</div></div>`;
  }).join("");
}

// --- TikTok e Instagram (services.social_panel, 24 dic 2026) ------------------------------------------

const POST_ICON = { WAITING_USER: "!", SCHEDULED: "◷", PUBLISHED: "✓", FAILED: "✕", SKIPPED: "–" };
const plural = (n, one, many) => `${n0(n)} ${n === 1 ? one : many}`;

function shortWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function postCell(post) {
  if (!post) return `<span class="muted">—</span>`;
  const cls = post.status === "PUBLISHED" ? "good" : post.status === "FAILED" ? "bad" : "";
  const figures = post.views == null ? (post.status === "PUBLISHED" ? "cifras mañana" : "")
    : [plural(post.views, "vista", "vistas"), `${n0(post.likes ?? 0)} me gusta`, plural(post.comments ?? 0, "comentario", "comentarios"),
      post.watch_s == null ? "" : `se ve ${secs(post.watch_s)}`].filter(Boolean).join(" · ");
  const link = post.url ? ` <a href="${esc(post.url)}" target="_blank" rel="noopener">ver</a>` : "";
  return `<span class="chip ${cls}"><span aria-hidden="true">${POST_ICON[post.status] || "…"}</span> ${esc(post.label)}</span>${link}
    <span class="sub-num">${esc([shortWhen(post.when), figures].filter(Boolean).join(" · "))}</span>
    ${post.error ? `<span class="sub-num error">${esc(post.error)}</span>` : ""}`;
}

// Los formatos de una cuenta, frente a frente: cada vídeo con sus cifras de a los dos días de publicarse
function formatsTable(formats) {
  if (!(formats || []).length) return "";
  const rows = formats.map((f) => f.rows.map((r, i) => `<tr>${i ? "" : `<th scope="rowgroup" rowspan="${f.rows.length}">${esc(f.network)}</th>`}
      <td>${esc(r.name)}</td><td class="num" data-label="Publicados">${n0(r.published)}</td><td class="num" data-label="Medidos">${n0(r.measured)}</td>
      <td class="num" data-label="Vistas (mediana)"><strong>${n0(r.views)}</strong></td><td class="num" data-label="Alcance">${n0(r.reach)}</td>
      <td class="num" data-label="Se ve">${r.watch_s == null ? "—" : `${fmt1.format(r.watch_s)} s`}</td><td class="num" data-label="% visto">${pct(r.seen_pct)}</td>
      <td class="num" data-label="Reacciones por 100 vistas">${r.acts_per_100 == null ? "—" : fmt1.format(r.acts_per_100)}</td></tr>`).join("")).join("");
  return `<div class="formats"><h4>¿Qué formato va mejor?</h4>
    <p class="why">${formats.map((f) => `<strong>${esc(f.network)}:</strong> ${esc(f.verdict)}`).join(" ")}</p>
    <div class="table-scroll"><table class="format-table"><thead><tr><th scope="col">Red</th><th scope="col">Formato</th><th scope="col" class="num">Publicados</th>
      <th scope="col" class="num">Medidos</th><th scope="col" class="num">Vistas (mediana)</th><th scope="col" class="num">Alcance</th><th scope="col" class="num">Se ve</th>
      <th scope="col" class="num">% visto</th><th scope="col" class="num">Reacciones por 100 vistas</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">Cuentan los vídeos publicados desde que hay dos formatos. Medidos: los que llevan dos días o más; todos se comparan con sus cifras de ese momento. Los formatos se turnan de hora para que no decida el horario.</p></div>`;
}

function renderSocial() {
  $("social-card").hidden = $("social-link").hidden = !SOCIAL.length;
  $("social").innerHTML = SOCIAL.map((c) => {
    const s = c.social;
    const tiles = s.networks.map((n) => {
      const goal = n.median_views == null ? "" : `mediana ${n0(n.median_views)}${n.goal_views ? ` · meta ${n0(n.goal_views)}` : ""} · ${plural(n.mature, "vídeo", "vídeos")}`;
      const state = [[n.published, "publicado", "publicados"], [n.scheduled, "programado", "programados"], [n.waiting, "por aprobar", "por aprobar"], [n.failed, "falló", "fallaron"]]
        .filter(([k]) => k).map(([k, one, many]) => plural(k, one, many)).join(" · ");
      return `<div class="kpi"><div class="label">Vistas en ${esc(n.name)} · <a href="${esc(n.url)}" target="_blank" rel="noopener">@${esc(n.handle)}</a></div>
        <div class="value">${n0(n.views)}</div><div class="note">${esc(state || "aún sin vídeos")}</div>${goal ? `<div class="note">${esc(goal)}</div>` : ""}</div>`;
    }).join("");
    const waiting = s.videos.filter((v) => Object.values(v.posts).some((p) => p.status === "WAITING_USER"));
    const next = waiting[waiting.length - 1];  // el más antiguo: cada vídeo anuncia el siguiente
    const rows = s.videos.map((v) => {
      const img = v.thumb ? `<img class="thumb" src="${esc(v.thumb)}" alt="" loading="lazy" onerror="this.removeAttribute('src')">` : `<span class="thumb"></span>`;
      const text = Object.values(v.posts)[0]?.caption || "";
      const act = v === next ? `<button type="button" class="primary approve" data-channel="${esc(c.slug)}" data-job="${esc(v.job_id)}" data-title="${esc(v.title)}">Aprobar</button>`
        : waiting.includes(v) ? `<span class="sub-num">después del anterior</span>` : "";
      return `<tr><td><div class="video-cell">${v.media ? `<a href="${esc(v.media)}" target="_blank" title="Ver el vídeo">${img}</a>` : img}
          <div><div class="video-title">${esc(v.title)}</div><div class="video-meta">${esc(v.detail)}</div>
          <details class="data"><summary>Texto</summary><p class="post-text">${esc(text)}</p></details></div></div></td>
        ${s.networks.map((n) => `<td data-net="${esc(n.name)}">${postCell(v.posts[n.key])}</td>`).join("")}<td class="act">${act}</td></tr>`;
    }).join("");
    return `<div class="social-account"><h3>${esc(c.name)} · ${esc(KIND[c.kind] || c.kind)}${c.in_progress ? ` · ${n0(c.in_progress)} en curso` : ""}</h3>
      <div class="kpis">${tiles}</div>
      ${formatsTable(s.formats)}
      ${rows ? `<div class="table-scroll"><table><thead><tr><th scope="col">Vídeo</th>${s.networks.map((n) => `<th scope="col">${esc(n.name)}</th>`).join("")}<th scope="col"></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<p class="muted">Todavía no hay vídeos.</p>`}</div>`;
  }).join("");
  $("social").querySelectorAll("button.approve").forEach((b) => b.addEventListener("click", () => approvePost(b)));
}

async function approvePost(button) {
  if (!confirm(`¿Aprobar «${button.dataset.title}»? Se publicará solo en la próxima hora libre de cada cuenta.`)) return;
  button.disabled = true;
  button.textContent = "Aprobando…";
  try {
    const res = await fetch("/api/social/approve", { method: "POST", headers: { "X-Panel": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ channel: button.dataset.channel, job_id: button.dataset.job }) });
    const data = await res.json();
    if (res.status === 409) load();  // cambió en Buffer: se enseña cómo está ahora
    if (!res.ok) throw new Error(data.error || "ya no estaba por aprobar");
    load();
  } catch (err) {
    button.disabled = false;
    button.textContent = "Aprobar";
    alert(`No pude aprobarlo: ${err.message}`);
  }
}

// --- Accionables semanales (services.insights, 19 dic 2026) ----------------------------------------

const IMPACT = { alto: "Impacto alto", medio: "Impacto medio", bajo: "Impacto bajo" };

function renderActions() {
  const withData = CHANNELS.filter((c) => c.insights && (c.insights.actions || []).length);
  if (!withData.length) {
    $("actions").innerHTML = "<p class='why'>Todavía no hay accionables: salen el martes a las 8:00 (o con «orchestrator.py insights»).</p>";
    return;
  }
  $("actions").innerHTML = withData.map((c) => {
    const ins = c.insights;
    const when = ins.generated_at ? new Date(ins.generated_at).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) : "";
    const rivals = (ins.competitors || []).slice(0, 5).map((r) =>
      `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a> · ${esc(r.channel)} · ${n0(r.views_per_day)}/día</li>`).join("");
    const items = ins.actions.map((a, i) => `<li class="action">
        <div class="action-head"><strong>${esc(a.title)}</strong><span class="impact ${esc(a.impact)}">${esc(IMPACT[a.impact] || a.impact)}</span></div>
        <p class="why">${esc(a.why)}</p>
        <div class="prompt"><code id="p-${esc(c.slug || "ds")}-${i}">${esc(a.prompt)}</code>
          <button type="button" class="copy" data-target="p-${esc(c.slug || "ds")}-${i}">Copiar</button></div></li>`).join("");
    return `<details class="actions-ch" open><summary><strong>${esc(c.name)}</strong> <span class="sub-num">${esc(when)}</span></summary>
      <p>${esc(ins.summary || "")}</p><ol class="action-list">${items}</ol>
      ${rivals ? `<details><summary>Shorts de la competencia que más crecen</summary><ul class="rivals">${rivals}</ul></details>` : ""}</details>`;
  }).join("");
}

document.addEventListener("click", async (ev) => {
  const btn = ev.target.closest("button.copy");
  if (!btn) return;
  const text = document.getElementById(btn.dataset.target)?.textContent || "";
  try { await navigator.clipboard.writeText(text); btn.textContent = "Copiado ✓"; }
  catch (e) { btn.textContent = "Selecciónalo a mano"; }
  setTimeout(() => { btn.textContent = "Copiar"; }, 2000);
});
