// Kompassband am oberen Bildrand.
//
// Wird nur angezeigt, wenn die Datei eine Nordrichtung mitbringt (XMP/GPano
// oder EXIF). Die Striche stehen nicht rechnerisch gleichmäßig verteilt,
// sondern an der Bildschirmposition, an der die jeweilige Himmelsrichtung in
// der aktuellen Projektion tatsächlich liegt.

const POINTS = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO',
                'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** Himmelsrichtung als Kürzel, 16-teilig. */
export function compassPoint(deg) {
  const i = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return POINTS[i];
}

// Jenseits dieser Werte sagt ein waagerechtes Band nichts Sinnvolles mehr aus.
const MAX_PITCH = 70;
const MAX_ROLL = 20;

export class Compass {
  constructor(canvas, viewer) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewer = viewer;
    this.heading = null;
    this.dpr = 1;
    this._raf = 0;

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas);
    this.resize();
  }

  /** @param {{deg:number, magnetic:boolean, source:string}|null} h */
  setHeading(h) {
    this.heading = h;
    this.canvas.classList.toggle('hidden', !h);
    this.wake();
  }

  /** Kompassrichtung der aktuellen Blickmitte, oder null. */
  viewBearing() {
    if (!this.heading) return null;
    return ((this.heading.deg + this.viewer.cur.yaw) % 360 + 360) % 360;
  }

  /** Ob das Band gerade eine sinnvolle Aussage macht. */
  usable() {
    const s = this.viewer.cur;
    return !!this.heading && Math.abs(s.pitch) <= MAX_PITCH && Math.abs(s.roll) <= MAX_ROLL;
  }

  /**
   * Puffergröße an die Anzeigegröße angleichen. Wird auch direkt vor dem
   * Zeichnen aufgerufen: Der ResizeObserver meldet sich erst nach dem Frame,
   * in dem das Band eingeblendet wurde – ohne diesen Abgleich bliebe der
   * erste Frame in der alten Größe liegen.
   */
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

  wake() { if (!this._raf) this._raf = requestAnimationFrame(this._frame); }

  _frame = () => {
    this._raf = 0;
    this._syncSize();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.usable()) return;
    ctx.scale(this.dpr, this.dpr);

    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const head = this.heading.deg;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.85)';
    ctx.shadowBlur = 3;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    let last = -1e9;
    for (let b = 0; b < 360; b += 5) {
      // Weltlänge der Himmelsrichtung b: Blickmitte (Länge 0) zeigt nach `head`.
      const lon = (b - head) * Math.PI / 180;
      const p = this.viewer.dirToScreen({ x: Math.sin(lon), y: 0, z: Math.cos(lon) });
      if (!p || p.x < 2 || p.x > w - 2) continue;

      const cardinal = b % 45 === 0;
      const major = b % 15 === 0;
      if (!major && !cardinal) continue;

      ctx.strokeStyle = cardinal ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.5)';
      ctx.lineWidth = cardinal ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(p.x, 4);
      ctx.lineTo(p.x, cardinal ? 15 : 10);
      ctx.stroke();

      // Beschriftung nur, wenn genug Platz zur vorigen ist
      if (cardinal && p.x - last > 36) {
        last = p.x;
        const label = compassPoint(b);
        ctx.font = `700 ${label === 'N' ? 15 : 13}px system-ui, sans-serif`;
        ctx.fillStyle = label === 'N' ? '#ffd21e' : '#ffffff';
        ctx.fillText(label, p.x, 16);
      }
    }

    // Marke für die Blickmitte – vollständig innerhalb des Bandes
    const mid = w / 2;
    ctx.fillStyle = 'rgba(74,168,255,.98)';
    ctx.beginPath();
    ctx.moveTo(mid, 10); ctx.lineTo(mid - 6, 0); ctx.lineTo(mid + 6, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  };

  dispose() { this._ro.disconnect(); cancelAnimationFrame(this._raf); }
}
