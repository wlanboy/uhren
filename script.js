let watches = [];
let wishlist = [];
let selectedTags = new Set();
let compareQueue = [];
let cardViews = {};
let detailCode = null;
let compareOnlyDiff = false;
let returnFocus = {};

const MAX_COMPARE = 4;

const BRAND_COLORS = {
  'Bering':    '#1a9bdc',
  'Casio':     '#e85d04',
  'Spinnaker': '#0b7a6e',
};

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function brandColor(brand) {
  return BRAND_COLORS[brand] ?? '#6366f1';
}

function findWatch(code) {
  return watches.find(w => w.code === code) ?? wishlist.find(w => w.code === code);
}

function shortName(w) {
  return w.name.replace(new RegExp(`^${w.brand}\\s+`, 'i'), '');
}

function formatEuro(v) {
  return `${v.toLocaleString('de-DE')} €`;
}

function brandBadge(w) {
  return `<span class="brand-badge" style="--brand-color:${brandColor(w.brand)}">${esc(w.brand)}</span>`;
}

function techRow(key, val) {
  return `<li><span class="tech-key">${esc(key)}</span><span class="tech-val">${esc(val)}</span></li>`;
}

function tagsHtml(w, limit = Infinity) {
  if (!w.tags?.length) return '';
  // aktive Filter-Tags zuerst, damit sie auch gekürzt sichtbar bleiben
  const tags = [...w.tags].sort((a, b) => selectedTags.has(b) - selectedTags.has(a));
  let html = `<div class="tags">`;
  tags.slice(0, limit).forEach(t => {
    html += `<span class="tag${selectedTags.has(t) ? ' tag-active' : ''}">${esc(t)}</span>`;
  });
  if (tags.length > limit) html += `<span class="tag tag-more">+${tags.length - limit}</span>`;
  return html + `</div>`;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function loadData() {
  applySystemThemePreference();
  try {
    [watches, wishlist] = await Promise.all([
      fetchJson('data/watches.json'),
      fetchJson('data/wishlist.json'),
    ]);
  } catch (e) {
    console.error('Fehler beim Laden:', e);
    document.getElementById('gallery').innerHTML =
      `<p class="empty-state">Die Uhrendaten konnten nicht geladen werden (${esc(e.message)}).</p>`;
    return;
  }
  renderStats();
  applyUrl({ full: true });
  urlReady = true;
  syncUrl();
}

/* ─── URL-Zustand ───────────────────────────────────────────── */
// Vergleich und offene Ansicht stehen im Hash, der Tag-Filter nicht, z. B.
// #compare=SP-5088,SP-5062-05&view=compare&watch=SP-5088

let urlReady = false;

function urlList(params, key) {
  return (params.get(key) ?? '').split(',').filter(Boolean);
}

function stateUrl() {
  const parts = [];
  const add = (key, values) => {
    if (values.length) parts.push(`${key}=${values.map(encodeURIComponent).join(',')}`);
  };
  add('compare', compareQueue);
  if (isOpen('compareOverlay')) add('view', ['compare']);
  if (detailCode) add('watch', [detailCode]);
  return parts.length ? `#${parts.join('&')}` : location.pathname + location.search;
}

// push legt einen History-Eintrag für ein Overlay an, damit „Zurück“ es schließt.
function syncUrl(mode = 'replace', overlay = null) {
  if (!urlReady) return;
  if (mode === 'push') {
    history.pushState({ app: true, overlay }, '', stateUrl());
    return;
  }
  const state = { ...history.state, app: true };
  if (overlay && state.overlay) state.overlay = overlay;
  history.replaceState(state, '', stateUrl());
}

function applyUrl({ full }) {
  const params = new URLSearchParams(location.hash.slice(1));

  if (full) {
    compareQueue = [...new Set(urlList(params, 'compare'))]
      .filter(c => findWatch(c))
      .slice(-MAX_COMPARE);
    renderTagChips();
    render();
  }

  if (params.get('view') === 'compare' && compareQueue.length >= 2) {
    renderCompare();
    showOverlay('compareOverlay');
  } else if (isOpen('compareOverlay')) {
    hideOverlay('compareOverlay');
  }

  const watch = params.get('watch');
  if (watch && findWatch(watch)) {
    detailCode = watch;
    renderDetail();
    showOverlay('detailOverlay');
  } else if (isOpen('detailOverlay')) {
    hideOverlay('detailOverlay');
  }
}

function applySystemThemePreference() {
  if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    document.documentElement.dataset.theme = 'dark';
  }
}

function renderStats() {
  const brands = new Set(watches.map(w => w.brand));
  const total = watches.reduce((sum, w) => sum + (w.value ?? 0), 0);
  const stats = [
    ['Uhren', watches.length],
    ['Marken', brands.size],
  ];
  document.getElementById('stats').innerHTML = stats
    .map(([label, val]) => `<div><dt>${label}</dt><dd>${val}</dd></div>`)
    .join('');
}

function allTags() {
  const tags = new Set();
  watches.forEach(w => w.tags?.forEach(t => tags.add(t)));
  wishlist.forEach(w => w.tags?.forEach(t => tags.add(t)));
  return [...tags].sort();
}

function filterByTags(list) {
  if (selectedTags.size === 0) return list;
  return list.filter(w => w.tags && [...selectedTags].every(t => w.tags.includes(t)));
}

function filteredWatches() {
  return filterByTags(watches);
}

function filteredWishlist() {
  return filterByTags(wishlist);
}

function renderTagChips() {
  const container = document.getElementById('tagChips');
  container.innerHTML = '';

  if (selectedTags.size > 0) {
    const reset = document.createElement('button');
    reset.className = 'chip chip-reset';
    reset.textContent = '✕ Zurücksetzen';
    reset.addEventListener('click', () => {
      selectedTags.clear();
      renderTagChips();
      render();
    });
    container.appendChild(reset);
  }

  allTags().forEach(tag => {
    const btn = document.createElement('button');
    btn.className = 'chip' + (selectedTags.has(tag) ? ' chip-active' : '');
    btn.textContent = tag;
    btn.addEventListener('click', () => {
      selectedTags.has(tag) ? selectedTags.delete(tag) : selectedTags.add(tag);
      renderTagChips();
      render();
    });
    container.appendChild(btn);
  });
}

function updateCompareButton() {
  const btn = document.getElementById('compareBtn');
  btn.disabled = compareQueue.length < 2;
  btn.textContent = compareQueue.length > 0
    ? `Vergleichen (${compareQueue.length})`
    : 'Vergleichen';
}

function buildCard(w) {
  const isSelected = compareQueue.includes(w.code);
  const view = cardViews[w.code] ?? 'images';
  const color = brandColor(w.brand);

  const card = document.createElement('article');
  card.className = 'card' + (isSelected ? ' selected' : '') + (view === 'tech' ? ' card--tech' : '');
  card.style.setProperty('--brand-color', color);
  card.tabIndex = 0;
  card.setAttribute('aria-label', `${w.name} – Details anzeigen`);

  let html = `<button class="compare-toggle" aria-pressed="${isSelected}"
    title="${isSelected ? 'Aus Vergleich entfernen' : 'Zum Vergleich hinzufügen'}"
    aria-label="${esc(w.name)} ${isSelected ? 'aus Vergleich entfernen' : 'zum Vergleich hinzufügen'}">${isSelected ? '✓' : '+'}</button>`;

  if (view === 'tech' && w.tech) {
    html += `<ul class="tech-list">`;
    for (const key in w.tech) html += techRow(key, w.tech[key]);
    html += `</ul>`;
  } else {
    html += `<div class="card-media"><img src="faces/${esc(w.code)}.jpg" loading="lazy" alt="${esc(w.name)}"></div>`;
  }

  html += `<div class="card-body">
    ${brandBadge(w)}
    <h3>${esc(shortName(w))}</h3>
    ${tagsHtml(w, 4)}
    <div class="card-footer">
      <div class="view-toggle" role="group" aria-label="Ansicht">
        <button class="vt${view === 'images' ? ' vt-active' : ''}" data-view="images" aria-pressed="${view === 'images'}">Bild</button>
        <button class="vt${view === 'tech'   ? ' vt-active' : ''}" data-view="tech" aria-pressed="${view === 'tech'}">Technik</button>
      </div>
    </div>
  </div>`;

  card.innerHTML = html;

  const img = card.querySelector('img');
  if (img) {
    if (img.complete) img.classList.add('loaded');
    else img.onload = () => img.classList.add('loaded');
  }

  card.querySelectorAll('.vt').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      cardViews[w.code] = btn.dataset.view;
      card.replaceWith(buildCard(w));
    });
  });

  card.querySelector('.compare-toggle').addEventListener('click', e => {
    e.stopPropagation();
    toggleCompare(w.code);
  });

  card.addEventListener('click', () => openDetail(w.code));
  card.addEventListener('keydown', e => {
    if (e.target === card && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openDetail(w.code);
    }
  });

  return card;
}

function render() {
  const gallery = document.getElementById('gallery');
  const list = filteredWatches();
  gallery.innerHTML = list.length ? '' : `<p class="empty-state">Keine Uhr der Sammlung hat alle gewählten Tags.</p>`;
  list.forEach(w => gallery.appendChild(buildCard(w)));

  updateCompareButton();
  renderCompareTray();
  renderWishlist();
  syncUrl();
}

function renderWishlist() {
  const area = document.getElementById('wishlistArea');
  const list = filteredWishlist();
  document.getElementById('wishlistSection').hidden = list.length === 0;
  area.innerHTML = '';
  list.forEach(w => area.appendChild(buildCard(w)));
}

/* ─── Vergleichsauswahl ─────────────────────────────────────── */

function toggleCompare(code) {
  if (compareQueue.includes(code)) {
    compareQueue = compareQueue.filter(c => c !== code);
  } else {
    compareQueue.push(code);
    if (compareQueue.length > MAX_COMPARE) compareQueue.shift();
  }

  render();
  if (isOpen('detailOverlay')) renderDetail();
  if (isOpen('compareOverlay')) {
    compareQueue.length === 0 ? closeOverlay('compareOverlay') : renderCompare();
  }
}

function clearCompare() {
  compareQueue = [];
  render();
  if (isOpen('detailOverlay')) renderDetail();
  if (isOpen('compareOverlay')) closeOverlay('compareOverlay');
}

function renderCompareTray() {
  const tray = document.getElementById('compareTray');
  const open = compareQueue.length > 0;
  tray.classList.toggle('open', open);
  tray.inert = !open;
  document.body.classList.toggle('has-tray', open);

  let html = '';
  for (let i = 0; i < MAX_COMPARE; i++) {
    const w = findWatch(compareQueue[i]);
    if (w) {
      html += `<div class="tray-slot" style="--brand-color:${brandColor(w.brand)}">
        <span class="tray-thumb"><img src="faces/${esc(w.code)}.jpg" alt="${esc(w.name)}" data-detail="${esc(w.code)}" title="Details anzeigen"></span>
        <span title="${esc(w.name)}">${esc(shortName(w))}</span>
        <button class="tray-remove" data-remove="${esc(w.code)}" aria-label="${esc(w.name)} entfernen" title="Entfernen">✕</button>
      </div>`;
    } else {
      html += `<div class="tray-slot tray-slot--empty"><span>Uhr wählen</span></div>`;
    }
  }
  document.getElementById('compareTraySlots').innerHTML = html;

  const btn = document.getElementById('trayOpen');
  btn.disabled = compareQueue.length < 2;
  btn.textContent = `Vergleichen (${compareQueue.length}/${MAX_COMPARE})`;
}

/* ─── Overlays ──────────────────────────────────────────────── */

function isOpen(id) {
  return document.getElementById(id).classList.contains('open');
}

function openOverlay(id, mode = 'push') {
  const wasOpen = isOpen(id);
  showOverlay(id);
  syncUrl(wasOpen ? 'replace' : mode, id);
}

// Wurde das Overlay per pushState geöffnet, schließt history.back() es,
// und popstate gleicht die Ansicht an.
function closeOverlay(id) {
  if (history.state?.overlay === id) {
    history.back();
    return;
  }
  hideOverlay(id);
  syncUrl();
}

function showOverlay(id) {
  const overlay = document.getElementById(id);
  if (overlay.classList.contains('open')) return;
  returnFocus[id] = document.activeElement;
  overlay.classList.add('open');
  overlay.querySelector('.overlay-close').focus();
  syncBodyScroll();
}

function hideOverlay(id) {
  document.getElementById(id).classList.remove('open');
  if (id === 'detailOverlay') detailCode = null;
  syncBodyScroll();
  const el = returnFocus[id];
  if (el?.isConnected) el.focus();
}

function syncBodyScroll() {
  document.body.style.overflow = document.querySelector('.overlay.open') ? 'hidden' : '';
}

/* ─── Detailansicht ─────────────────────────────────────────── */

function detailList(w) {
  const [all, list] = wishlist.includes(w)
    ? [wishlist, filteredWishlist()]
    : [watches, filteredWatches()];
  return list.includes(w) ? list : all;
}

function openDetail(code) {
  detailCode = code;
  renderDetail();
  openOverlay('detailOverlay');
}

function stepDetail(dir) {
  const w = findWatch(detailCode);
  const list = detailList(w);
  if (list.length < 2) return;
  const idx = list.indexOf(w);
  detailCode = list[(idx + dir + list.length) % list.length].code;
  renderDetail(dir);
  syncUrl();
}

/* Bildzoom: Klick oder Tippen vergrößert an dieser Stelle, Bewegen verschiebt den Ausschnitt */

const ZOOM_MOVE_TOLERANCE = 6;
let zoomPointer = null;

function zoomMedia() {
  return document.querySelector('#detailContent .detail-media');
}

function isZoomed() {
  return zoomMedia()?.classList.contains('zoomed') ?? false;
}

function setZoomOrigin(media, e) {
  const rect = media.getBoundingClientRect();
  const x = Math.min(100, Math.max(0, (e.clientX - rect.left) / rect.width * 100));
  const y = Math.min(100, Math.max(0, (e.clientY - rect.top) / rect.height * 100));
  media.style.setProperty('--zoom-x', `${x}%`);
  media.style.setProperty('--zoom-y', `${y}%`);
}

function setZoom(on, e) {
  const media = zoomMedia();
  if (!media) return;
  if (on && e) setZoomOrigin(media, e);
  media.classList.toggle('zoomed', on);
  media.setAttribute('aria-pressed', on);
}

function initDetailGestures() {
  const content = document.getElementById('detailContent');

  content.addEventListener('pointerdown', e => {
    if (!e.target.closest('.detail-media')) return;
    zoomPointer = { x: e.clientX, y: e.clientY, moved: false };
  });

  content.addEventListener('pointermove', e => {
    const media = e.target.closest('.detail-media');
    if (!media?.classList.contains('zoomed')) return;
    if (e.pointerType === 'mouse' || zoomPointer) setZoomOrigin(media, e);
    if (zoomPointer && Math.hypot(e.clientX - zoomPointer.x, e.clientY - zoomPointer.y) > ZOOM_MOVE_TOLERANCE) {
      zoomPointer.moved = true;
    }
  });

  content.addEventListener('click', e => {
    if (!e.target.closest('.detail-media')) return;
    const dragged = zoomPointer?.moved;
    zoomPointer = null;
    if (!dragged) setZoom(!isZoomed(), e);
  });

  content.addEventListener('keydown', e => {
    if (e.target.matches('.detail-media') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setZoom(!isZoomed());
    }
  });

  // Wischen nach links/rechts blättert, solange weder Bild noch Seite gezoomt sind
  const inner = document.querySelector('#detailOverlay .overlay-inner');
  let touch = null;

  inner.addEventListener('touchstart', e => {
    touch = e.touches.length === 1 && !isZoomed() && (window.visualViewport?.scale ?? 1) <= 1
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
      : null;
  }, { passive: true });

  inner.addEventListener('touchmove', e => {
    if (e.touches.length > 1) touch = null;
  }, { passive: true });

  inner.addEventListener('touchend', e => {
    if (!touch) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) stepDetail(dx < 0 ? 1 : -1);
  });
}

function renderDetail(slideDir = 0) {
  const w = findWatch(detailCode);
  if (!w) return;
  const list = detailList(w);
  const idx = list.indexOf(w);
  const inCompare = compareQueue.includes(w.code);

  document.querySelector('#detailOverlay .overlay-inner')
    .style.setProperty('--brand-color', brandColor(w.brand));

  let tech = '';
  if (w.tech) for (const key in w.tech) tech += techRow(key, w.tech[key]);

  const compareLabel = inCompare
    ? '✓ Im Vergleich – entfernen'
    : '+ Zum Vergleich';
  const compareTitle = !inCompare && compareQueue.length >= MAX_COMPARE
    ? ` title="Ersetzt ${esc(findWatch(compareQueue[0]).name)}"`
    : '';

  document.getElementById('detailContent').innerHTML = `
    <div class="detail">
      <figure class="detail-media${slideDir ? (slideDir > 0 ? ' slide-next' : ' slide-prev') : ''}"
        role="button" tabindex="0" aria-pressed="false" aria-label="Bild vergrößern" title="Klicken zum Vergrößern">
        <img src="faces/${esc(w.code)}.jpg" alt="${esc(w.name)}" draggable="false">
      </figure>
      <div class="detail-body">
        <div class="detail-head">
          ${brandBadge(w)}
          <h2 id="detailTitle">${esc(w.name)}</h2>
          <div class="detail-meta">
            <span class="detail-code">${esc(w.code)}</span>
            ${w.value ? `<span class="detail-value">${formatEuro(w.value)}</span>` : ''}
          </div>
        </div>
        ${tagsHtml(w)}
        ${tech ? `<ul class="tech-list detail-tech">${tech}</ul>` : ''}
        <div class="detail-actions">
          <button class="${inCompare ? 'btn-ghost' : 'btn-primary'}" data-action="compare"${compareTitle}>${compareLabel}</button>
          ${compareQueue.length >= 2
            ? `<button class="btn-ghost" data-action="open-compare">Vergleich öffnen (${compareQueue.length})</button>`
            : ''}
        </div>
      </div>
    </div>
    ${list.length > 1 ? `<div class="detail-nav">
      <button class="btn-ghost" data-action="prev" aria-label="Vorherige Uhr">‹ Vorherige</button>
      <span>${idx + 1} / ${list.length}<span class="swipe-hint"> · wischen zum Blättern</span></span>
      <button class="btn-ghost" data-action="next" aria-label="Nächste Uhr">Nächste ›</button>
    </div>` : ''}`;
}

/* ─── Vergleich ─────────────────────────────────────────────── */

function openCompareOverlay(mode = 'push') {
  if (compareQueue.length < 2) return;
  renderCompare();
  openOverlay('compareOverlay', mode);
}

function normalizeValue(v) {
  return v == null ? '' : String(v).replace(/[−–]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
}

function compareRows(items) {
  const keys = [];
  items.forEach(w => Object.keys(w.tech ?? {}).forEach(k => {
    if (!keys.includes(k)) keys.push(k);
  }));

  const rows = [
    { key: 'Hersteller', values: items.map(w => w.brand) },
    { key: 'Wert', values: items.map(w => w.value ? formatEuro(w.value) : null) },
    ...keys.map(k => ({ key: k, values: items.map(w => w.tech?.[k] ?? null) })),
  ];
  rows.forEach(r => r.diff = new Set(r.values.map(normalizeValue)).size > 1);
  return rows;
}

/* Größenvergleich: Draufsicht und Seitenansicht, für alle Uhren im selben Maßstab (1 Einheit = 1 mm) */

const SIZE_PAD = 3;
const SIZE_GAP = 7;
const LUG_RATIO = 0.48;   // Bandbreite, wenn kein Bandanstoß angegeben ist
const SHAPES = new Set(['rund', 'eckig', 'achteckig']);

function parseMm(value) {
  const m = /(\d+(?:[.,]\d+)?)\s*mm/.exec(value ?? '');
  return m ? parseFloat(m[1].replace(',', '.')) : null;
}

function watchSize(w) {
  const t = w.tech ?? {};
  const d = parseMm(t['Durchmesser']);
  if (!d) return null;
  const l2l = parseMm(t['Lug-to-Lug']);
  return {
    d,
    l2l,
    h: parseMm(t['Höhe']),
    lug: parseMm(t['Bandanstoß']) ?? d * LUG_RATIO,
    length: l2l ?? d,
    shape: SHAPES.has(t['Form']) ? t['Form'] : 'rund',
  };
}

// Umriss in der Draufsicht. Bei eckig und achteckig ist der Durchmesser die Breite über die Flächen.
function caseOutline(cls, cx, cy, d, shape) {
  const n = v => +v.toFixed(2);
  const r = d / 2;
  if (shape === 'eckig') {
    return `<rect class="${cls}" x="${n(cx - r)}" y="${n(cy - r)}" width="${n(d)}" height="${n(d)}" rx="${n(d * 0.16)}"/>`;
  }
  if (shape === 'achteckig') {
    const R = r / Math.cos(Math.PI / 8);
    const points = Array.from({ length: 8 }, (_, i) => {
      const a = Math.PI / 8 + i * Math.PI / 4;
      return `${n(cx + R * Math.cos(a))},${n(cy + R * Math.sin(a))}`;
    });
    return `<polygon class="${cls}" points="${points.join(' ')}" stroke-linejoin="round"/>`;
  }
  return `<circle class="${cls}" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"/>`;
}

function sizeFrame(sizes) {
  const valid = sizes.filter(Boolean);
  const maxH = Math.max(0, ...valid.map(s => s.h ?? 0));
  const frame = {
    width: Math.max(...valid.map(s => Math.max(s.d, s.length))) + SIZE_PAD * 2,
    topHeight: Math.max(...valid.map(s => Math.max(s.d, s.length))),
    maxH,
    ref: valid.reduce((a, b) => (b.d > a.d ? b : a)),
  };
  frame.height = SIZE_PAD * 2 + frame.topHeight + (maxH ? SIZE_GAP + maxH : 0);
  return frame;
}

function fmtMm(v) {
  return `${v.toLocaleString('de-DE')} mm`;
}

function sizeSvg(w, s, f) {
  const cx = f.width / 2;
  const cy = SIZE_PAD + f.topHeight / 2;
  const n = v => +v.toFixed(2);
  const label = [
    `Ø ${fmtMm(s.d)}`,
    s.l2l ? `Lug-to-Lug ${fmtMm(s.l2l)}` : null,
    s.h ? `Höhe ${fmtMm(s.h)}` : null,
  ].filter(Boolean).join(', ');

  let svg = `<svg class="size-svg" viewBox="0 0 ${n(f.width)} ${n(f.height)}" role="img"
    aria-label="${esc(shortName(w))}: ${esc(label)}"><title>${esc(shortName(w))}: ${esc(label)}</title>`;

  // Draufsicht: Bandanstoß, Gehäuse, gestrichelt die größte Uhr im Vergleich
  if (s.l2l) {
    svg += `<rect class="size-lugs" x="${n(cx - s.lug / 2)}" y="${n(cy - s.l2l / 2)}"
      width="${n(s.lug)}" height="${n(s.l2l)}" rx="2"/>`;
  }
  svg += caseOutline('size-case', cx, cy, s.d, s.shape);
  svg += caseOutline('size-dial', cx, cy, s.d * 0.72, s.shape === 'eckig' ? 'eckig' : 'rund');
  if (f.ref.d - s.d > 0.05) {
    svg += caseOutline('size-ref', cx, cy, f.ref.d, f.ref.shape);
  }

  // Seitenansicht auf gemeinsamer Grundlinie
  if (f.maxH) {
    const base = f.height - SIZE_PAD;
    if (s.h) {
      svg += `<rect class="size-case" x="${n(cx - s.length / 2)}" y="${n(base - s.h)}"
        width="${n(s.length)}" height="${n(s.h)}" rx="${n(Math.min(3, s.h / 3))}"/>`;
    }
    if (s.h && f.maxH - s.h > 0.05) {
      svg += `<line class="size-ref" x1="${n(SIZE_PAD)}" x2="${n(f.width - SIZE_PAD)}"
        y1="${n(base - f.maxH)}" y2="${n(base - f.maxH)}"/>`;
    }
    svg += `<line class="size-base" x1="${n(SIZE_PAD)}" x2="${n(f.width - SIZE_PAD)}" y1="${n(base)}" y2="${n(base)}"/>`;
  }
  return svg + `</svg>`;
}

function sizeRowHtml(items) {
  const sizes = items.map(watchSize);
  if (sizes.filter(Boolean).length < 2) return '';
  const frame = sizeFrame(sizes);

  let html = `<tr class="is-size"><th scope="row">Größe<span class="ct-hint">maßstabsgetreu</span></th>`;
  items.forEach((w, i) => {
    const s = sizes[i];
    const missing = !s ? 'Keine Maße' : [!s.l2l && 'Lug-to-Lug', !s.h && 'Höhe'].filter(Boolean).join(', ');
    html += `<td style="--brand-color:${brandColor(w.brand)}">
      ${s ? sizeSvg(w, s, frame) : ''}
      ${missing ? `<span class="ct-hint">${s ? `fehlt: ${missing}` : missing}</span>` : ''}
    </td>`;
  });
  return html + `</tr>`;
}

function renderCompare() {
  const items = compareQueue.map(findWatch).filter(Boolean);
  const rows = compareRows(items);

  const shared = new Set(items[0]?.tags ?? []);
  items.forEach(w => [...shared].forEach(t => { if (!w.tags?.includes(t)) shared.delete(t); }));
  const tagsDiff = items.some(w => (w.tags?.length ?? 0) !== shared.size);

  const diffCount = rows.filter(r => r.diff).length + (tagsDiff ? 1 : 0);
  const candidates = [...watches, ...wishlist].filter(w => !compareQueue.includes(w.code));

  let html = `<div class="compare-toolbar">
    <label class="diff-switch">
      <input type="checkbox" id="onlyDiff"${compareOnlyDiff ? ' checked' : ''}> Nur Unterschiede
    </label>
    <span class="compare-stats">${diffCount} von ${rows.length + 1} Merkmalen unterschiedlich</span>`;

  if (items.length < MAX_COMPARE && candidates.length) {
    html += `<select id="compareAdd" aria-label="Uhr zum Vergleich hinzufügen">
      <option value="">+ Uhr hinzufügen</option>
      ${candidates.map(w => `<option value="${esc(w.code)}">${esc(w.name)}</option>`).join('')}
    </select>`;
  }
  html += `</div>`;

  html += `<div class="compare-scroll">
    <table class="compare-table${compareOnlyDiff ? ' only-diff' : ''}" style="--cols:${items.length}">
      <colgroup><col class="ct-key-col">${items.map(() => '<col>').join('')}</colgroup>
      <thead><tr><th class="ct-key" scope="col"><span class="visually-hidden">Merkmal</span></th>`;

  items.forEach(w => {
    html += `<th class="ct-watch" scope="col" style="--brand-color:${brandColor(w.brand)}">
      <button class="ct-remove" data-remove="${esc(w.code)}" aria-label="${esc(w.name)} entfernen" title="Aus Vergleich entfernen">✕</button>
      <div class="ct-media"><img src="faces/${esc(w.code)}.jpg" alt="${esc(w.name)}" data-detail="${esc(w.code)}" title="Details anzeigen"></div>
      ${brandBadge(w)}
      <div class="ct-name">${esc(shortName(w))}</div>
    </th>`;
  });
  html += `</tr></thead><tbody>`;
  html += sizeRowHtml(items);

  rows.forEach(r => {
    html += `<tr class="${r.diff ? 'is-diff' : 'is-same'}"><th scope="row">${esc(r.key)}</th>`;
    r.values.forEach(v => { html += `<td>${v == null ? '<span class="ct-missing">—</span>' : esc(v)}</td>`; });
    html += `</tr>`;
  });

  html += `<tr class="${tagsDiff ? 'is-diff' : 'is-same'}"><th scope="row">Tags</th>`;
  items.forEach(w => {
    const tags = (w.tags ?? []).map(t => shared.has(t)
      ? `<span class="tag tag-shared">${esc(t)}</span>`
      : `<span class="tag tag-active" style="--brand-color:${brandColor(w.brand)}">${esc(t)}</span>`
    ).join('');
    html += `<td><div class="tags">${tags || '<span class="ct-missing">—</span>'}</div></td>`;
  });
  html += `</tr></tbody></table></div>
    <p class="compare-legend">
      <span class="legend-mark"></span> abweichende Werte ·
      gestrichelt: größte Uhr im Vergleich ·
      blasse Tags haben alle Uhren gemeinsam ·
      Bild anklicken für Details
    </p>`;

  document.getElementById('compareArea').innerHTML = html;
}

/* ─── Events ────────────────────────────────────────────────── */

document.addEventListener('DOMContentLoaded', () => {
  const themeToggle = document.getElementById('themeToggle');

  themeToggle.addEventListener('click', () => {
    const html = document.documentElement;
    html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
  });

  document.getElementById('compareBtn').addEventListener('click', openCompareOverlay);
  document.getElementById('trayOpen').addEventListener('click', openCompareOverlay);
  document.getElementById('trayClear').addEventListener('click', clearCompare);

  document.querySelectorAll('.overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-close]')) closeOverlay(overlay.id);
    });
  });

  document.getElementById('detailOverlay').addEventListener('click', e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'prev') stepDetail(-1);
    if (action === 'next') stepDetail(1);
    if (action === 'compare') {
      toggleCompare(detailCode);
      document.querySelector('#detailContent [data-action="compare"]')?.focus();
    }
    if (action === 'open-compare') {
      if (isOpen('compareOverlay')) {
        closeOverlay('detailOverlay');
      } else {
        // Detail-Eintrag in der History durch den Vergleich ersetzen
        hideOverlay('detailOverlay');
        openCompareOverlay('replace');
      }
    }
  });

  document.getElementById('compareOverlay').addEventListener('change', e => {
    if (e.target.id === 'onlyDiff') {
      compareOnlyDiff = e.target.checked;
      document.querySelector('.compare-table').classList.toggle('only-diff', compareOnlyDiff);
    }
    if (e.target.id === 'compareAdd' && e.target.value) {
      toggleCompare(e.target.value);
    }
  });

  // Entfernen- und Detail-Links in Vergleichstabelle und Leiste
  document.addEventListener('click', e => {
    const remove = e.target.closest('[data-remove]');
    if (remove) return toggleCompare(remove.dataset.remove);
    const detail = e.target.closest('[data-detail]');
    if (detail) openDetail(detail.dataset.detail);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (isOpen('detailOverlay') && isZoomed()) setZoom(false);
      else if (isOpen('detailOverlay')) closeOverlay('detailOverlay');
      else if (isOpen('compareOverlay')) closeOverlay('compareOverlay');
      return;
    }
    if (isOpen('detailOverlay') && !e.target.matches('input, select, textarea')) {
      if (e.key === 'ArrowLeft') stepDetail(-1);
      if (e.key === 'ArrowRight') stepDetail(1);
    }
  });

  window.addEventListener('popstate', e => {
    if (!urlReady) return;
    // Eigene Einträge: nur Overlays angleichen, Filter und Vergleich bleiben aktuell.
    // Von Hand geänderter Hash: alles aus der URL übernehmen.
    applyUrl({ full: !e.state?.app });
    syncUrl();
  });

  initDetailGestures();
  loadData();
});
