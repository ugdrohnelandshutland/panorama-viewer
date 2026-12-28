// Laserpointer und verblassende Markierungen.
//
// Die Striche werden nicht am Bildschirm gespeichert, sondern als Richtungen
// im Panorama. Dadurch bleiben sie beim Schwenken und Zoomen auf ihrem Motiv
// und verformen sich korrekt mit der gewählten Projektion.

const FADE_MAX = 1200;   // ms, längste Ausblendzeit am Ende der Standzeit
const FADE_PART = 0.35;  // Anteil der Standzeit, der aufs Ausblenden entfällt
const MIN_STEP = 2;      // px, Mindestabstand zwischen zwei Stützpunkten

export const COLORS = [
  { key: 'rot',    value: '#ff2f45' },
  { key: 'gelb',   value: '#ffd21e' },
  { key: 'grün',   value: '#3ddc6b' },
  { key: 'cyan',   value: '#31d3ff' },
];

// Wie lange eine fertige Markierung sichtbar bleibt (inkl. Ausblenden).
export const DURATIONS = [
  { label: '1 Sekunde',   ms: 1000 },
  { label: '2 Sekunden',  ms: 2000 },
  { label: '3 Sekunden',  ms: 3000 },
  { label: '5 Sekunden',  ms: 5000 },
  { label: '10 Sekunden', ms: 10000 },
  { label: '20 Sekunden', ms: 20000 },
  { label: '60 Sekunden', ms: 60000 },
  { label: 'dauerhaft',   ms: Infinity },
];

/** Ausblendzeit am Ende einer Standzeit. */
function fadeFor(life) { return Math.min(FADE_MAX, life * FADE_PART); }

export class PointerLayer {
  constructor(canvas, viewer) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewer = viewer;
    this.strokes = [];
    this.open = null;      // Strich, der gerade gezogen wird
    this.laser = null;     // Bildschirmposition des Leuchtpunkts
    this.active = false;
    this.color = COLORS[0].value;
    this.visibleMs = 3000;   // Standzeit neuer Markierungen
    this.dpr = 1;
    this._raf = 0;

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas);
    this.resize();
  }

  /** Puffergröße angleichen; auch direkt vor dem Zeichnen, damit kein Frame
   *  in einer veralteten Größe liegen bleibt. */
  _syncSize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.dpr = dpr;
  }

  resize() { this._syncSize(); this.wake(); }

  setActive(on) {
    this.active = on;
    if (!on) { this.laser = null; this.endStroke(); }
    this.wake();
  }

  /* ---------- Striche ---------- */

  startStroke(x, y) {
    const d = this.viewer.screenToDir(x, y);
    if (!d) return;
    this.open = { pts: [d.world], color: this.color, done: 0 };
    this.strokes.push(this.open);
    this.laser = { x, y };
    this.wake();
  }

  extendStroke(x, y) {
    this.laser = { x, y };
    if (!this.open) return;
    const last = this.open.pts[this.open.pts.length - 1];
    const p = this.viewer.dirToScreen(last);
    if (p && Math.hypot(p.x - x, p.y - y) < MIN_STEP) return;
    const d = this.viewer.screenToDir(x, y);
    if (d) this.open.pts.push(d.world);
    this.wake();
  }

  endStroke() {
    if (!this.open) return;
    this.open.done = performance.now();
    // Standzeit beim Zeichnen festhalten: Eine spätere Änderung der
    // Einstellung soll bereits gesetzte Markierungen nicht umdatieren.
    this.open.life = this.visibleMs;
    this.open = null;
    this.wake();
  }

  /** Nimmt die zuletzt gesetzte Markierung zurück. */
  undo() {
    if (this.open) return;
    if (this.strokes.length) { this.strokes.pop(); this.wake(); return true; }
    return false;
  }

  /** Anzahl noch sichtbarer Markierungen. */
  get count() { return this.strokes.length; }

  setLaser(x, y) { if (this.active) { this.laser = { x, y }; this.wake(); } }
  clearLaser() { this.laser = null; this.wake(); }

  clear() { this.strokes = []; this.open = null; this.wake(); }

  /* ---------- Zeichnen ---------- */

  wake() {
    if (!this._raf) this._raf = requestAnimationFrame(this._frame);
  }

  _frame = () => {
    this._raf = 0;
    this._syncSize();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.scale(this.dpr, this.dpr);

    const now = performance.now();
    const w = this.canvas.clientWidth;
    // Ein Liniensegment, das mehr als eine halbe Bildbreite überspannt, führt
    // über die Bildnaht oder hinter die Kamera – es wird nicht gezeichnet.
    const maxSeg = w * 0.5;

    // `animating` nur setzen, wenn sich von selbst etwas ändert. Dauerhafte
    // Markierungen sollen keine Dauerschleife auslösen – sie werden neu
    // gezeichnet, wenn der Viewer eine Änderung meldet (siehe wake()).
    let animating = false;
    for (let i = this.strokes.length - 1; i >= 0; i--) {
      const s = this.strokes[i];
      let alpha = 1;
      if (!s.done) {
        animating = true;                       // wird gerade gezogen
      } else if (isFinite(s.life)) {
        const age = now - s.done;
        if (age >= s.life) { this.strokes.splice(i, 1); continue; }
        const fade = fadeFor(s.life);
        const hold = Math.max(0, s.life - fade);
        if (age > hold) alpha = 1 - (age - hold) / fade;
        animating = true;
      }
      this._drawStroke(s, alpha, maxSeg);
    }

    if (this.laser && this.active) { this._drawLaser(this.laser); animating = true; }
    if (animating) this._raf = requestAnimationFrame(this._frame);
  };

  _drawStroke(s, alpha, maxSeg) {
    const ctx = this.ctx;
    const pts = s.pts.map(d => this.viewer.dirToScreen(d));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.65)';
    ctx.shadowBlur = 4;

    let started = false;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[i - 1];
      if (!p) { started = false; continue; }
      if (!started || !q || Math.hypot(p.x - q.x, p.y - q.y) > maxSeg) {
        ctx.moveTo(p.x, p.y); started = true;
      } else {
        ctx.lineTo(p.x, p.y);
      }
    }
    ctx.stroke();
    // Einzelner Antippen-Punkt bleibt sonst unsichtbar
    if (pts.length === 1 && pts[0]) {
      ctx.fillStyle = s.color;
      ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawLaser(p) {
    const ctx = this.ctx;
    ctx.save();
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 13);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.28, this.color);
    g.addColorStop(0.55, this.color + '80');
    g.addColorStop(1, this.color + '00');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  dispose() { this._ro.disconnect(); cancelAnimationFrame(this._raf); }
}
