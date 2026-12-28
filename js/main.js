// UI-Verdrahtung des Panorama-Viewers.

import { PanoramaViewer } from './viewer.js';
import { PROJECTIONS, PROJ, projById } from './projections.js';
import { loadPanorama, buildTiles } from './loader.js';
import { exportView } from './exporter.js';
import { makeDemoPanorama } from './demo.js';
import { MAX_TILES } from './shaders.js';
import { VERSION, BUILD_DATE } from './version.js';
import { PointerLayer, COLORS, DURATIONS } from './pointer.js';
import { Compass, compassPoint } from './compass.js';
import { NEWS } from './changelog.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = (v, n = 1) => v.toFixed(n);

let viewer;
try {
  viewer = new PanoramaViewer($('gl'));
} catch (err) {
  document.querySelector('.dz-card').innerHTML =
    `<svg class="i"><use href="icons/sprite.svg#i-alert"/></svg><h1>WebGL 2 nicht verfügbar</h1><p>${err.message}</p>`;
  throw err;
}

let pano = null;
let busy = false;

/* ---------------- Hilfsfunktionen ---------------- */

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

function showLoading(on, text = 'Lade …', p = 0) {
  $('loading').classList.toggle('hidden', !on);
  $('load-text').textContent = text;
  $('load-bar').style.width = `${Math.round(p * 100)}%`;
}

// Native Dialoge: Fokusführung, Esc und Hintergrund übernimmt der Browser.
function setupDialog(id, closeId, onClose = () => $(id).close()) {
  const d = $(id);
  $(closeId).addEventListener('click', onClose);
  d.addEventListener('cancel', (e) => { e.preventDefault(); onClose(); });
  d.addEventListener('click', (e) => { if (e.target === d) onClose(); });
  return d;
}
const showDialog = (d) => { if (!d.open) d.showModal(); };

/* ---------------- Tag / Nacht ---------------- */

const THEME_KEY = 'panorama.theme';   // auch in index.html verwendet
$('btn-theme').addEventListener('click', () => {
  const root = document.documentElement;
  const current = root.dataset.theme
    ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
  const next = current === 'night' ? 'day' : 'night';
  root.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch { /* gilt dann nur für diese Seite */ }
});

/* ---------------- Projektionen & FOV ---------------- */

const sel = $('sel-proj');
for (const p of PROJECTIONS) {
  const o = document.createElement('option');
  o.value = p.id; o.textContent = p.name;
  sel.appendChild(o);
}
$('help-proj').innerHTML = PROJECTIONS
  .map((p, i) => `<li><b>${i + 1} · ${p.name}</b> – ${p.desc}</li>`).join('');

/* ---------------- Version ---------------- */

// An mehreren Stellen sichtbar, damit ein veralteter Browser-Cache auffällt.
const deDate = (iso) => iso.split('-').reverse().join('.');
$('st-version').textContent = `v${VERSION}`;
$('about-version').textContent = `Version ${VERSION} vom ${deDate(BUILD_DATE)}. ` +
  `Steht hier nach einem Update noch die alte Nummer, die Seite mit ` +
  `Strg+Umschalt+R neu laden.`;
$('news-list').innerHTML = NEWS.map(n =>
  `<h3>Version ${n.version} <span class="muted small">${deDate(n.date)}</span></h3>` +
  `<ul class="small">${n.items.map(i => `<li>${i}</li>`).join('')}</ul>`).join('');
console.info(`Panorama Viewer ${VERSION} (${BUILD_DATE})`);

// Logarithmischer FOV-Regler (0…1000)
const fovToSlider = (fov, max) => Math.round(1000 * Math.log(fov / 5) / Math.log(max / 5));
const sliderToFov = (v, max) => 5 * Math.pow(max / 5, v / 1000);

const rngFov = $('rng-fov');
rngFov.min = 0; rngFov.max = 1000; rngFov.step = 1;

function syncFovSlider() {
  rngFov.value = fovToSlider(clamp(viewer.tgt.fov, 5, viewer.maxFov()), viewer.maxFov());
  $('fov-val').textContent = `${fmt(viewer.tgt.fov)}°`;
}

sel.addEventListener('change', () => {
  viewer.setProjection(parseInt(sel.value, 10));
  updateProjRows();
  syncFovSlider();
});

rngFov.addEventListener('input', () => {
  viewer.setFov(sliderToFov(+rngFov.value, viewer.maxFov()));
  $('fov-val').textContent = `${fmt(viewer.tgt.fov)}°`;
});

function updateProjRows() {
  const isPanini = viewer.proj === PROJ.PANINI;
  $('row-panini-d').style.display = isPanini ? '' : 'none';
  $('row-panini-vc').style.display = isPanini ? '' : 'none';
  sel.value = viewer.proj;
}

$('rng-pd').addEventListener('input', (e) => {
  viewer.paniniD = +e.target.value;
  $('pd-val').textContent = fmt(viewer.paniniD, 2);
  viewer.tgt.fov = clamp(viewer.tgt.fov, 5, viewer.maxFov());
  viewer.invalidate(); syncFovSlider();
});
$('rng-pv').addEventListener('input', (e) => {
  viewer.paniniVC = +e.target.value;
  $('pv-val').textContent = fmt(viewer.paniniVC, 2);
  viewer.invalidate();
});
$('rng-roll').addEventListener('input', (e) => {
  viewer.tgt.roll = +e.target.value;
  $('roll-val').textContent = `${fmt(viewer.tgt.roll)}°`;
  viewer.invalidate();
});

/* ---------------- Quell-Geometrie ---------------- */

$('rng-shfov').addEventListener('input', (e) => {
  const v = +e.target.value;
  $('shfov-val').textContent = `${v}°`;
  viewer.setSourceOverride(v, +$('rng-svoff').value);
  updateSourceInfo();
});
$('rng-svoff').addEventListener('input', (e) => {
  const v = +e.target.value;
  $('svoff-val').textContent = `${fmt(v)}°`;
  viewer.setSourceOverride(+$('rng-shfov').value, v);
  updateSourceInfo();
});
$('btn-srcreset').addEventListener('click', () => {
  viewer.clearSourceOverride();
  const g = viewer.sourceGeo();
  $('rng-shfov').value = g.hFov; $('shfov-val').textContent = `${fmt(g.hFov, 0)}°`;
  $('rng-svoff').value = g.latCenter; $('svoff-val').textContent = `${fmt(g.latCenter)}°`;
  updateSourceInfo();
});

function updateSourceInfo() {
  if (!pano) return;
  const g = viewer.sourceGeo();
  $('src-name').textContent = pano.name;
  $('src-name').title = pano.name;
  $('src-size').textContent = `${pano.width} × ${pano.height} px`;
  $('src-cov').textContent = `${fmt(g.hFov, 0)}° × ${fmt(g.vFov, 0)}° (${g.source})`;

  const h = pano.heading;
  $('row-heading').style.display = h ? '' : 'none';
  if (h) {
    $('src-heading').textContent =
      `${fmt(h.deg, 0)}° ${h.magnetic ? 'magn.' : ''} (${h.source})`.replace('  ', ' ');
    $('src-heading').title = h.magnetic
      ? 'Bezogen auf magnetisch Nord – gegenüber geografisch Nord je nach Ort einige Grad versetzt.'
      : 'Bezogen auf geografisch Nord.';
  }
}

/* ---------------- Darstellung ---------------- */

$('chk-smooth').addEventListener('change', e => { viewer.smooth = e.target.checked; });
$('chk-grid').addEventListener('change', e => { viewer.gridOn = e.target.checked; viewer.invalidate(); });
$('chk-hq').addEventListener('change', e => { viewer.hidpi = e.target.checked; viewer.resize(); });
$('sel-bg').addEventListener('change', e => { viewer.bgMode = +e.target.value; viewer.invalidate(); });

/* ---------------- Statusleiste ---------------- */

const compass = new Compass($('compass'), viewer);

viewer.onChange = ({ state, hover }) => {
  if (state) {
    compass.wake();
    // Mit bekannter Nordrichtung ist die Kompassrichtung die nützlichere Angabe.
    const bearing = compass.viewBearing();
    if (bearing == null) {
      $('st-yaw-label').textContent = 'Gier';
      $('st-yaw').textContent = `${fmt(((state.yaw % 360) + 540) % 360 - 180)}°`;
    } else {
      $('st-yaw-label').textContent = 'Blick';
      $('st-yaw').textContent = `${fmt(bearing)}° ${compassPoint(bearing)}`;
    }
    $('st-pitch').textContent = `${fmt(state.pitch)}°`;
    $('st-fov').textContent = `${fmt(state.fov)}°`;
    if (document.activeElement !== rngFov) syncFovSlider();
  }
  if (hover !== undefined) {
    $('st-cursor').textContent = hover
      ? `Länge ${fmt(hover.lon)}° · Breite ${fmt(hover.lat)}°` : '–';
  }
};

/* ---------------- Laden ---------------- */

async function open(blob, name, extra = {}) {
  if (busy) return;
  busy = true;
  try {
    showLoading(true, 'Lade Bild …', 0.02);
    const p = await loadPanorama(blob, name, viewer.baseLimit, (v, t) => showLoading(true, t, v));
    if (extra.heading && !p.heading) p.heading = extra.heading;
    viewer.setPanorama(p);
    pano = p;
    ink.clear();          // Markierungen gehören zum vorigen Bild
    compass.setHeading(p.heading);

    $('dropzone').classList.add('hidden');
    document.body.dataset.pano = '';

    const g = viewer.sourceGeo();
    $('rng-shfov').value = Math.round(g.hFov); $('shfov-val').textContent = `${fmt(g.hFov, 0)}°`;
    $('rng-svoff').value = g.latCenter; $('svoff-val').textContent = `${fmt(g.latCenter)}°`;
    updateSourceInfo();
    updateProjRows();
    syncFovSlider();

    applyViewParams();

    const mp = (p.width * p.height / 1e6).toFixed(1);
    $('st-info').textContent = p.baseScaled
      ? `Anzeige skaliert – Export nutzt volle ${mp} MP`
      : `${mp} MP`;
    if (p.gpano) toast('XMP/GPano-Metadaten erkannt – Abdeckung übernommen.');
  } catch (err) {
    console.error(err);
    toast('Fehler: ' + err.message, 5000);
  } finally {
    showLoading(false);
    busy = false;
  }
}

$('file').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) open(f, f.name);
  e.target.value = '';
});
const pick = () => $('file').click();
$('btn-open').addEventListener('click', pick);
$('dz-open').addEventListener('click', pick);
$('dz-demo').addEventListener('click', async () => {
  showLoading(true, 'Demo-Panorama wird erzeugt …', 0.1);
  const blob = await makeDemoPanorama(4096);
  // Beim Testbild ist die Ausrichtung bekannt: Norden liegt in der Bildmitte.
  open(blob, 'Demo-Panorama (synthetisch)', {
    heading: { deg: 0, magnetic: false, source: 'Demo-Panorama' },
  });
});

// Drag & Drop auf das gesamte Fenster
const dz = $('dropzone');
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault(); dragDepth++;
  if (!pano) dz.classList.add('drag-over');
});
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) dz.classList.remove('drag-over'); });
window.addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; dz.classList.remove('drag-over');
  const f = e.dataTransfer?.files?.[0];
  if (f && f.type.startsWith('image/')) open(f, f.name);
  else if (f) toast('Nur Bilddateien werden unterstützt.');
});

/* ---------------- Laserpointer & Markierungen ---------------- */

const ink = new PointerLayer($('ink'), viewer);

// Dauerhafte Markierungen laufen ohne eigene Animationsschleife – sie müssen
// neu gezeichnet werden, sobald sich die Ansicht bewegt.
const baseOnChange = viewer.onChange;
viewer.onChange = (ev) => { baseOnChange(ev); if (ev.state) ink.wake(); };

viewer.onMark = {
  start: (x, y) => ink.startStroke(x, y),
  move: (x, y) => ink.extendStroke(x, y),
  end: () => ink.endStroke(),
};

const selInk = $('sel-inkcolor');
for (const c of COLORS) {
  const o = document.createElement('option');
  const name = c.key[0].toUpperCase() + c.key.slice(1);
  o.value = c.value; o.textContent = name;
  selInk.appendChild(o);

  const b = document.createElement('button');
  b.type = 'button'; b.className = 'swatch'; b.dataset.color = c.value;
  b.title = name; b.setAttribute('aria-label', `Farbe ${name}`);
  b.style.setProperty('--c', c.value);
  b.addEventListener('click', () => setInkColor(c.value));
  $('ink-swatches').appendChild(b);
}
// Farbwahl gibt es im Panel und in der Markierleiste – beide zeigen dasselbe.
function setInkColor(color) {
  ink.color = color;
  selInk.value = color;
  for (const b of $('ink-swatches').children) b.setAttribute('aria-pressed', b.dataset.color === color);
}
selInk.addEventListener('change', () => setInkColor(selInk.value));
setInkColor(ink.color);

const selLife = $('sel-inklife');
for (const d of DURATIONS) {
  const o = document.createElement('option');
  o.value = String(d.ms); o.textContent = d.label;
  if (d.ms === ink.visibleMs) o.selected = true;
  selLife.appendChild(o);
}
selLife.addEventListener('change', () => {
  ink.visibleMs = Number(selLife.value);
  if (!isFinite(ink.visibleMs)) {
    toast('Markierungen bleiben stehen, bis du sie löschst – Taste C, Strg+Z nimmt die letzte zurück.', 4200);
  }
});

function undoMark() {
  const done = ink.undo();
  toast(done ? 'Letzte Markierung zurückgenommen.' : 'Keine Markierungen vorhanden.', 1500);
}
function clearMarks() {
  const n = ink.count;
  ink.clear();
  toast(n ? `${n} Markierung${n === 1 ? '' : 'en'} gelöscht.` : 'Keine Markierungen vorhanden.', 1800);
}
$('btn-inkclear').addEventListener('click', clearMarks);
$('btn-markclear').addEventListener('click', clearMarks);
$('btn-undo').addEventListener('click', undoMark);
$('btn-markdone').addEventListener('click', () => setMarkMode(false));

let markHintShown = false;
function setMarkMode(on) {
  viewer.markMode = on;
  ink.setActive(on);
  $('btn-mark').classList.toggle('on', on);
  $('btn-mark').setAttribute('aria-pressed', on);
  $('markbar').classList.toggle('hidden', !on);
  document.body.toggleAttribute('data-marking', on);
  $('gl').classList.toggle('marking', on);
  if (on && !markHintShown) {
    markHintShown = true;
    toast(matchMedia('(pointer: coarse)').matches
      ? 'Mit einem Finger zeichnen, mit zwei Fingern schwenken und zoomen.'
      : 'Striche verblassen von selbst. Schwenken mit rechter Maustaste oder Leertaste.', 4200);
  }
}
$('btn-mark').addEventListener('click', () => setMarkMode(!viewer.markMode));

// Leuchtpunkt folgt dem Zeiger, auch ohne gedrückte Taste.
$('gl').addEventListener('pointermove', (e) => {
  if (!viewer.markMode) return;
  const r = $('gl').getBoundingClientRect();
  ink.setLaser(e.clientX - r.left, e.clientY - r.top);
});
$('gl').addEventListener('pointerleave', () => ink.clearLaser());

/* ---------------- Ansicht per URL ---------------- */

// Unterstützte Parameter: proj, fov, yaw, pitch, roll, d, vc, grid, bg
let viewParamsUsed = false;
function applyViewParams() {
  if (viewParamsUsed) return;      // nur für das zuerst geöffnete Bild
  viewParamsUsed = true;
  const q = new URLSearchParams(location.search);
  const num = (k) => (q.has(k) && isFinite(+q.get(k)) ? +q.get(k) : null);

  const proj = num('proj');
  if (proj !== null && projById(proj)) viewer.setProjection(clamp(Math.round(proj), 0, 6));
  const d = num('d');   if (d !== null) { viewer.paniniD = clamp(d, 0, 2); $('rng-pd').value = viewer.paniniD; $('pd-val').textContent = fmt(viewer.paniniD, 2); }
  const vc = num('vc'); if (vc !== null) { viewer.paniniVC = clamp(vc, 0, 1); $('rng-pv').value = viewer.paniniVC; $('pv-val').textContent = fmt(viewer.paniniVC, 2); }
  const fov = num('fov');
  if (fov !== null) viewer.tgt.fov = clamp(fov, 5, viewer.maxFov());
  const yaw = num('yaw');     if (yaw !== null) viewer.tgt.yaw = yaw;
  const pitch = num('pitch'); if (pitch !== null) viewer.tgt.pitch = clamp(pitch, -90, 90);
  const roll = num('roll');
  if (roll !== null) { viewer.tgt.roll = roll; $('rng-roll').value = roll; $('roll-val').textContent = `${fmt(roll)}°`; }
  if (q.has('grid')) { viewer.gridOn = q.get('grid') !== '0'; $('chk-grid').checked = viewer.gridOn; }
  const bg = num('bg'); if (bg !== null) { viewer.bgMode = clamp(bg | 0, 0, 2); $('sel-bg').value = viewer.bgMode; }

  viewer.cur = { ...viewer.tgt };
  updateProjRows(); syncFovSlider(); viewer.invalidate();
}

function currentViewUrl() {
  const s = viewer.tgt;
  const q = new URLSearchParams();
  const src = new URLSearchParams(location.search);
  if (src.has('img')) q.set('img', src.get('img'));
  if (src.has('demo')) q.set('demo', '1');
  q.set('proj', viewer.proj);
  q.set('yaw', fmt(s.yaw, 2)); q.set('pitch', fmt(s.pitch, 2)); q.set('fov', fmt(s.fov, 2));
  if (s.roll) q.set('roll', fmt(s.roll, 2));
  if (viewer.proj === PROJ.PANINI) { q.set('d', fmt(viewer.paniniD, 2)); q.set('vc', fmt(viewer.paniniVC, 2)); }
  return `${location.origin}${location.pathname}?${q}`;
}

$('btn-link').addEventListener('click', async () => {
  const url = currentViewUrl();
  try {
    await navigator.clipboard.writeText(url);
    toast('Link zur aktuellen Ansicht kopiert.');
  } catch {
    history.replaceState(null, '', url);
    toast('Ansicht in der Adresszeile abgelegt.');
  }
});

/* ---------------- Export ---------------- */

let exBusy = false;
const exModal = setupDialog('export-modal', 'ex-close', closeExport);

function viewAspect() {
  return $('gl').clientWidth / Math.max(1, $('gl').clientHeight);
}

function setExportSize(w, h) {
  $('ex-w').value = Math.round(w);
  $('ex-h').value = Math.round(h);
  updateExportNote();
}

const PRESETS = [
  { label: '1× Ansicht', f: 1 }, { label: '2×', f: 2 }, { label: '4×', f: 4 }, { label: '8×', f: 8 },
  { label: '4K', w: 3840 },
];
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn'; b.textContent = p.label;
  b.addEventListener('click', () => {
    const dpr = viewer.dpr || 1;
    const w = p.w ?? Math.round($('gl').clientWidth * dpr * p.f);
    setExportSize(w, w / viewAspect());
    for (const el of $('ex-presets').children) el.classList.toggle('on', el === b);
  });
  $('ex-presets').appendChild(b);
}

function updateExportNote() {
  const w = +$('ex-w').value || 0, h = +$('ex-h').value || 0;
  const mp = w * h / 1e6;
  const note = $('ex-note');
  const ss = +$('ex-ss').value;
  const parts = [`${w} × ${h} px · ${mp.toFixed(1)} MP`];

  let warn = false;
  if (mp > 200) { parts.push('sehr groß – der Browser bricht den Export womöglich ab'); warn = true; }
  if (pano) {
    const g = viewer.sourceGeo();
    const srcPpd = pano.width / g.hFov;
    const outPpd = w / viewer.tgt.fov;
    if (outPpd > srcPpd * 1.05) {
      parts.push(`über der Quellauflösung (max. sinnvoll ≈ ${Math.round(srcPpd * viewer.tgt.fov)} px breit)`);
      warn = true;
    }
    if (pano.baseScaled && !viewer.tileSet) {
      parts.push('Originaldaten werden beim ersten Export nachgeladen');
    }
  }
  if (ss > 1) parts.push(`${ss}× Supersampling`);
  note.textContent = parts.join(' · ');
  note.classList.toggle('warn', warn);
}

$('ex-w').addEventListener('input', () => {
  if ($('ex-lockaspect').checked) $('ex-h').value = Math.round((+$('ex-w').value || 0) / viewAspect());
  updateExportNote();
});
$('ex-h').addEventListener('input', () => {
  if ($('ex-lockaspect').checked) $('ex-w').value = Math.round((+$('ex-h').value || 0) * viewAspect());
  updateExportNote();
});
$('ex-ss').addEventListener('change', updateExportNote);
$('ex-fmt').addEventListener('change', () => {
  $('ex-qrow').style.display = $('ex-fmt').value === 'image/png' ? 'none' : '';
});
$('ex-q').addEventListener('input', e => { $('ex-q-val').textContent = e.target.value; });

function openExport() {
  if (!pano) return;
  showDialog(exModal);
  const dpr = viewer.dpr || 1;
  const w = Math.round($('gl').clientWidth * dpr * 2);
  setExportSize(w, w / viewAspect());
  for (const el of $('ex-presets').children) el.classList.remove('on');
  $('ex-presets').children[1]?.classList.add('on');
}
function closeExport() { if (!exBusy) exModal.close(); }

$('btn-export').addEventListener('click', openExport);
$('ex-cancel').addEventListener('click', closeExport);

$('ex-go').addEventListener('click', async () => {
  if (exBusy || !pano) return;
  const width = clamp(Math.round(+$('ex-w').value || 0), 16, 30000);
  const height = clamp(Math.round(+$('ex-h').value || 0), 16, 30000);
  const ss = +$('ex-ss').value;
  const mime = $('ex-fmt').value;
  const quality = +$('ex-q').value / 100;

  exBusy = true;
  $('ex-go').disabled = true; $('ex-cancel').disabled = true;
  $('ex-progress-wrap').style.display = '';
  const prog = (p, t) => {
    $('ex-progress').style.width = `${Math.round(p * 100)}%`;
    $('ex-note').textContent = t;
  };

  try {
    // Für maximale Detailtreue die Originaldaten in Kacheln laden.
    if (pano.baseScaled && !viewer.tileSet) {
      prog(0, 'Originaldaten werden geladen …');
      const built = await buildTiles(pano, viewer.maxTex, MAX_TILES,
        (p) => prog(p * 0.35, 'Originaldaten werden geladen …'),
        viewer.sourceGeo().hFov >= 359.99);
      viewer.setTiles(built);
      if (built.scale < 1) {
        toast(`Hinweis: Quelle für den Export auf ${Math.round(built.scale * 100)} % begrenzt (Texturlimit).`, 5000);
      }
    }

    const blob = await exportView(viewer, { width, height, ss, mime, quality },
      (p, t) => prog(0.35 + p * 0.6, t));

    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const base = (pano.name || 'panorama').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_');
    const s = viewer.cur;
    const fname = `${base}_${projById(viewer.proj).key}_y${Math.round(s.yaw)}_p${Math.round(s.pitch)}_f${Math.round(s.fov)}.${ext}`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fname; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 20000);

    toast(`Exportiert: ${fname} (${(blob.size / 1048576).toFixed(1)} MB)`, 4000);
    exModal.close();
  } catch (err) {
    console.error(err);
    $('ex-note').textContent = 'Fehler: ' + err.message;
    $('ex-note').classList.add('warn');
  } finally {
    exBusy = false;
    $('ex-go').disabled = false; $('ex-cancel').disabled = false;
    $('ex-progress-wrap').style.display = 'none';
    $('ex-progress').style.width = '0';
    updateExportNote();
  }
});

/* ---------------- Panel, Hilfe, Vollbild ---------------- */

const togglePanel = () => $('panel').classList.toggle('hidden');
$('btn-panel').addEventListener('click', togglePanel);
$('panel-close').addEventListener('click', togglePanel);

const helpModal = setupDialog('help-modal', 'help-close');
const aboutModal = setupDialog('about-modal', 'about-close');
const newsModal = setupDialog('news-modal', 'news-close');
$('btn-help').addEventListener('click', () => showDialog(helpModal));
$('btn-about').addEventListener('click', () => showDialog(aboutModal));
$('st-version').addEventListener('click', () => showDialog(newsModal));

/* Vollbild: Die Leisten liegen über dem Bild und blenden sich nach kurzer Zeit
   aus. Zurück holt sie ein Tippen ins Bild, die Maus am Rand oder die Tastatur. */
const BARS_MS = 3000;
const EDGE = 90;             // px am oberen und unteren Rand
let barsTimer = 0;
const inFullscreen = () => !!document.fullscreenElement;

function hideBars() {
  clearTimeout(barsTimer);
  if (!inFullscreen()) return;
  // Nicht wegblenden, was gerade benutzt wird.
  if (document.querySelector('#topbar:hover, #status:hover, #topbar select:focus, #topbar :focus-visible, dialog[open]')
      || !$('panel').classList.contains('hidden')) {
    barsTimer = setTimeout(hideBars, BARS_MS);
    return;
  }
  document.body.dataset.bars = 'off';
}
function showBars() {
  document.body.dataset.bars = 'on';
  clearTimeout(barsTimer);
  barsTimer = setTimeout(hideBars, BARS_MS);
}

$('btn-full').addEventListener('click', () => {
  if (inFullscreen()) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast('Vollbild ist hier nicht möglich.'));
});
// Auf dem iPhone gibt es kein Vollbild für Webseiten.
if (!document.fullscreenEnabled) $('btn-full').classList.add('hidden');

document.addEventListener('fullscreenchange', () => {
  const on = inFullscreen();
  document.body.toggleAttribute('data-fullscreen', on);
  $('btn-full').querySelector('use').setAttribute('href', `icons/sprite.svg#i-${on ? 'fullexit' : 'full'}`);
  $('btn-full').setAttribute('aria-label', on ? 'Vollbild beenden' : 'Vollbild');
  $('btn-full').title = on ? 'Vollbild beenden (F)' : 'Vollbild (F)';
  if (on) showBars();
  else { clearTimeout(barsTimer); delete document.body.dataset.bars; }
});

window.addEventListener('pointermove', (e) => {
  if (!inFullscreen() || e.pointerType !== 'mouse' || e.buttons) return;
  if (e.clientY < EDGE || e.clientY > innerHeight - EDGE) showBars();
});
window.addEventListener('keydown', (e) => { if (inFullscreen() && e.key === 'Tab') showBars(); });

// Kurzes Tippen ins Bild schaltet die Leisten um; Ziehen, Zoomen und Markieren nicht.
let tap = null;
$('gl').addEventListener('pointerdown', (e) => {
  tap = e.isPrimary && e.pointerType !== 'mouse' && !viewer.markMode
    ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
});
$('gl').addEventListener('pointerup', (e) => {
  if (!tap || !inFullscreen()) return;
  const quick = e.timeStamp - tap.t < 300 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10;
  tap = null;
  if (!quick) return;
  if (document.body.dataset.bars === 'off') showBars(); else hideBars();
});

$('btn-reset').addEventListener('click', () => {
  viewer.reset();
  $('rng-roll').value = 0; $('roll-val').textContent = '0.0°';
  syncFovSlider();
});

/* ---------------- Tastatur ---------------- */

window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  if (document.querySelector('dialog[open]')) return;   // Esc behandelt der Dialog selbst
  const mod = e.ctrlKey || e.metaKey || e.altKey;

  // Strg+Z nimmt die letzte Markierung zurück
  if (mod && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
    if (ink.undo()) { e.preventDefault(); toast('Letzte Markierung zurückgenommen.', 1500); }
    return;
  }
  if (mod) return;

  if (e.key === 'Escape') {
    if (viewer.markMode) setMarkMode(false);
    else if (!$('panel').classList.contains('hidden')) togglePanel();
    return;
  }
  if (!pano) return;

  // Leertaste schwenkt auch im Markiermodus.
  if (e.key === ' ') {
    viewer.forcePan = true;
    if (viewer.markMode) e.preventDefault();
    return;
  }

  const step = Math.max(0.5, viewer.tgt.fov / 12);
  switch (e.key) {
    case 'ArrowLeft':  viewer.lookAt(viewer.tgt.yaw - step, viewer.tgt.pitch); break;
    case 'ArrowRight': viewer.lookAt(viewer.tgt.yaw + step, viewer.tgt.pitch); break;
    case 'ArrowUp':    viewer.lookAt(viewer.tgt.yaw, viewer.tgt.pitch + step); break;
    case 'ArrowDown':  viewer.lookAt(viewer.tgt.yaw, viewer.tgt.pitch - step); break;
    case '+': case '=': viewer.setFov(viewer.tgt.fov / 1.2); syncFovSlider(); break;
    case '-': case '_': viewer.setFov(viewer.tgt.fov * 1.2); syncFovSlider(); break;
    case '[': case ']': {
      viewer.tgt.roll += (e.key === '[' ? -1 : 1) * 2;
      viewer.tgt.roll = ((viewer.tgt.roll + 180) % 360 + 360) % 360 - 180;
      $('rng-roll').value = viewer.tgt.roll;
      $('roll-val').textContent = `${fmt(viewer.tgt.roll)}°`;
      viewer.invalidate();
      break;
    }
    case 'r': case 'R': $('btn-reset').click(); break;
    case 'e': case 'E': openExport(); break;
    case 'o': case 'O': pick(); break;
    case 's': case 'S': togglePanel(); break;
    case 'f': case 'F': $('btn-full').click(); break;
    case 'l': case 'L': $('btn-link').click(); break;
    case 'p': case 'P': setMarkMode(!viewer.markMode); break;
    case 'c': case 'C': clearMarks(); break;
    case 'g': case 'G': $('chk-grid').checked = !$('chk-grid').checked;
                        $('chk-grid').dispatchEvent(new Event('change')); break;
    case '?': showDialog(helpModal); break;
    default:
      if (e.key >= '1' && e.key <= '7') {
        viewer.setProjection(+e.key - 1);
        updateProjRows(); syncFovSlider();
        toast(projById(+e.key - 1).name, 1400);
      }
      return;
  }
  e.preventDefault();
});

window.addEventListener('keyup', (e) => { if (e.key === ' ') viewer.forcePan = false; });
window.addEventListener('blur', () => { viewer.forcePan = false; });

/* ---------------- Start ---------------- */

const params = new URLSearchParams(location.search);
const imgUrl = params.get('img');
if (params.has('demo')) {
  $('dz-demo').click();
} else if (imgUrl) {
  showLoading(true, 'Lade Bild von URL …', 0.05);
  fetch(imgUrl)
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); })
    .then(b => open(b, imgUrl.split('/').pop() || 'Panorama'))
    .catch(err => { showLoading(false); toast('URL konnte nicht geladen werden: ' + err.message, 5000); });
}

updateProjRows();
