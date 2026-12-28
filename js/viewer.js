// WebGL2-Renderer und Interaktion des Panorama-Viewers.

import { VERT, FRAG, MAX_TILES } from './shaders.js';
import { PROJ, projById, halfWidthForFov, unproject, project } from './projections.js';

const DEG = Math.PI / 180, RAD = 180 / Math.PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function compile(gl, vsSrc, fsSrc) {
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error('Shader-Fehler: ' + gl.getShaderInfoLog(s));
    }
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('Link-Fehler: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

/* ---------- kleine 3x3-Matrixhelfer (zeilenweise) ---------- */
function mul3(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  }
  return o;
}
/** Rotation aus Gier/Nick (Radiant), zeilenweise – ohne Rollwinkel. */
function rotYP(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return mul3([cy, 0, sy, 0, 1, 0, -sy, 0, cy], [1, 0, 0, 0, cp, sp, 0, -sp, cp]);
}

/** Drehwinkel zwischen zwei Rotationen (geodätischer Abstand in SO(3)). */
function rotDist(a, b) {
  let t = 0;
  for (let i = 0; i < 9; i++) t += a[i] * b[i];   // = Spur(aᵀb)
  return Math.acos(Math.min(1, Math.max(-1, (t - 1) / 2)));
}

function apply3(m, v) {
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
  };
}

export class PanoramaViewer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 wird von diesem Browser nicht unterstützt.');
    this.gl = gl;

    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.maxAniso = this.aniso ? gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.baseLimit = Math.min(this.maxTex, 8192);

    this.prog = compile(gl, VERT, FRAG);
    this.u = {};
    for (const n of ['uWinCenter', 'uWinHalf', 'uRot', 'uProj', 'uPaniniD', 'uPaniniVC',
                     'uSrc', 'uSrcSize', 'uCoreSize', 'uGrid', 'uBgMode', 'uPixScale',
                     'uPixOffset', 'uGridOn']) {
      this.u[n] = gl.getUniformLocation(this.prog, n);
    }
    this.uTileMap = gl.getUniformLocation(this.prog, 'uTileMap[0]');
    this.uTiles = gl.getUniformLocation(this.prog, 'uTiles[0]');
    this.vao = gl.createVertexArray();

    gl.useProgram(this.prog);
    gl.uniform1iv(this.uTiles, new Int32Array(Array.from({ length: MAX_TILES }, (_, i) => i)));

    // Ansichtszustand: `cur` wird gezeichnet, `tgt` ist das Ziel der Animation.
    this.cur = { yaw: 0, pitch: 0, roll: 0, fov: 75 };
    this.tgt = { ...this.cur };
    this.proj = PROJ.RECTILINEAR;
    this.paniniD = 1;
    this.paniniVC = 1;
    this.bgMode = 0;
    this.gridOn = false;
    this.smooth = true;
    this.hidpi = true;

    this.markMode = false;   // Markiermodus: linke Maustaste zeichnet
    this.forcePan = false;   // Leertaste: schwenken trotz Markiermodus
    this.onMark = null;      // { start(x,y), move(x,y), end() }

    this.pano = null;
    this.baseSet = null;
    this.tileSet = null;
    this.srcOverride = null;   // { hFov, lonCenter, latCenter }

    this._dirty = true;
    this._raf = 0;
    this._last = 0;
    this.onChange = () => {};
    this._setupInput();

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas);
    this.resize();
  }

  /* ---------- Texturen ---------- */

  _makeTexture(bitmap, wrapS, maxLevel) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (maxLevel != null) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, maxLevel);
    if (this.aniso) {
      gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, this.maxAniso));
    }
    return t;
  }

  setPanorama(pano) {
    const gl = this.gl;
    this.dispose(false);
    this.pano = pano;
    this.srcOverride = null;

    const wrap = pano.geo.hFov >= 359.99 ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    const tex = this._makeTexture(pano.base, wrap, null);
    this.baseSet = {
      textures: [tex], maps: [[0, 0, 1, 1]],
      cols: 1, rows: 1,
      width: pano.base.width, height: pano.base.height,
      coreW: pano.base.width, coreH: pano.base.height,
      full: !pano.baseScaled,
    };
    pano.base.close?.();
    this.reset();
  }

  /** Übernimmt die für den Export erzeugten Kacheln als Texturmenge. */
  setTiles(built) {
    const gl = this.gl;
    this._freeSet(this.tileSet);
    const wrapFull = this.sourceGeo().hFov >= 359.99 && built.cols === 1;
    const textures = built.tiles.map(t => {
      const tex = this._makeTexture(t.bitmap, wrapFull ? gl.REPEAT : gl.CLAMP_TO_EDGE, 4);
      t.bitmap.close?.();
      return tex;
    });
    this.tileSet = {
      textures, maps: built.tiles.map(t => t.map),
      cols: built.cols, rows: built.rows,
      width: built.width, height: built.height,
      coreW: built.coreW, coreH: built.coreH,
      full: true,
    };
    return this.tileSet;
  }

  _freeSet(set) {
    if (!set) return;
    for (const t of set.textures) this.gl.deleteTexture(t);
  }

  dispose(all = true) {
    this._freeSet(this.baseSet); this.baseSet = null;
    this._freeSet(this.tileSet); this.tileSet = null;
    if (all) { cancelAnimationFrame(this._raf); this._ro.disconnect(); }
  }

  /** Texturmenge mit der höchsten verfügbaren Auflösung. */
  bestSet() { return this.tileSet || this.baseSet; }

  /* ---------- Geometrie der Quelle ---------- */

  sourceGeo() {
    const g = this.pano ? this.pano.geo : { hFov: 360, vFov: 180, lonCenter: 0, latCenter: 0 };
    if (!this.srcOverride) return g;
    // Pixel sind quadratisch: vFov skaliert mit hFov.
    const hFov = this.srcOverride.hFov;
    const vFov = Math.min(180, hFov * (this.pano.height / this.pano.width));
    return { hFov, vFov, lonCenter: g.lonCenter, latCenter: this.srcOverride.latCenter, source: 'manuell' };
  }

  setSourceOverride(hFov, latCenter) {
    this.srcOverride = { hFov, latCenter };
    this.invalidate();
  }

  clearSourceOverride() { this.srcOverride = null; this.invalidate(); }

  /* ---------- Kamera ---------- */

  rotMatrix(s = this.cur) {
    const cy = Math.cos(s.yaw * DEG), sy = Math.sin(s.yaw * DEG);
    const cp = Math.cos(s.pitch * DEG), sp = Math.sin(s.pitch * DEG);
    const cr = Math.cos(s.roll * DEG), sr = Math.sin(s.roll * DEG);
    const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
    const Rp = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
    const Rr = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
    return mul3(mul3(Ry, Rp), Rr);
  }

  rollMatrix(s = this.cur) {
    const cr = Math.cos(s.roll * DEG), sr = Math.sin(s.roll * DEG);
    return [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  }

  maxFov() {
    const m = projById(this.proj).maxFov;
    // Panini ist nur gültig, solange d + cos(phi) > 0 – für kleine d früher begrenzt.
    if (this.proj === PROJ.PANINI && this.paniniD < 1) {
      return Math.min(m, 2 * Math.acos(-this.paniniD) * RAD * 0.92);
    }
    return m;
  }

  /** Halbe Fensterbreite/-höhe in Projektionseinheiten für ein Seitenverhältnis. */
  windowHalf(fovDeg, aspect) {
    const hw = halfWidthForFov(this.proj, fovDeg * DEG, this.paniniD);
    return [hw, hw / aspect];
  }

  /** Bildschirmkoordinaten (CSS-Pixel) -> Blickrichtung in Weltkoordinaten. */
  screenToDir(px, py, state = this.cur) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const [hx, hy] = this.windowHalf(state.fov, w / h);
    const x = (px / w * 2 - 1) * hx;
    const y = (1 - py / h * 2) * hy;
    const local = unproject(this.proj, x, y, this.paniniD, this.paniniVC);
    if (!local) return null;
    return { world: apply3(this.rotMatrix(state), local), local };
  }

  /**
   * Umkehrung von screenToDir: Weltrichtung -> Bildschirmpunkt in CSS-Pixeln.
   * Liefert null, wenn die Richtung in der aktuellen Projektion kein Bild hat
   * (z. B. hinter der Kamera bei rektilinearer Darstellung).
   */
  dirToScreen(dir, state = this.cur) {
    const m = this.rotMatrix(state);
    // Kamerakoordinaten = Rᵀ · dir (R ist orthonormal)
    const local = {
      x: m[0] * dir.x + m[3] * dir.y + m[6] * dir.z,
      y: m[1] * dir.x + m[4] * dir.y + m[7] * dir.z,
      z: m[2] * dir.x + m[5] * dir.y + m[8] * dir.z,
    };
    const p = project(this.proj, local, this.paniniD, this.paniniVC);
    if (!p) return null;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const [hx, hy] = this.windowHalf(state.fov, w / h);
    return { x: (p.x / hx * 0.5 + 0.5) * w, y: (0.5 - p.y / hy * 0.5) * h };
  }

  /** Richtung im rollkorrigierten Kamerasystem (für Drag-Berechnungen). */
  screenToCamDir(px, py, state = this.cur) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const [hx, hy] = this.windowHalf(state.fov, w / h);
    const x = (px / w * 2 - 1) * hx;
    const y = (1 - py / h * 2) * hy;
    const local = unproject(this.proj, x, y, this.paniniD, this.paniniVC);
    if (!local) return null;
    return apply3(this.rollMatrix(state), local);
  }

  /**
   * Bestimmt Gier/Nick so, dass die Weltrichtung `target` genau auf die
   * Kamerarichtung `cam` (Bildschirmpunkt) fällt – „das Bild anfassen“.
   */
  alignDirection(cam, target, state) {
    const LIM = Math.PI / 2;
    const norm = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    // Nach dem Nicken um p gilt für die Höhe: m(p) = R·sin(p + base).
    const R = Math.hypot(cam.y, cam.z);
    const base = Math.atan2(cam.y, cam.z);
    const curYaw = state.yaw * DEG;
    const curPitch = clamp(state.pitch, -90, 90) * DEG;
    const ht = Math.hypot(target.x, target.z);
    const curRot = rotYP(curYaw, curPitch);

    // Mögliche Nickwinkel: die beiden exakten Lösungen (falls |target.y| ≤ R),
    // die Anschläge und der aktuelle Winkel – alle auf ±90° begrenzt.
    const cands = new Set([LIM, -LIM, curPitch,
      clamp(norm(LIM - base), -LIM, LIM), clamp(norm(-LIM - base), -LIM, LIM)]);
    if (R > 1e-9 && Math.abs(target.y) <= R) {
      const s = Math.asin(clamp(target.y / R, -1, 1));
      cands.add(clamp(norm(s - base), -LIM, LIM));
      cands.add(clamp(norm(Math.PI - s - base), -LIM, LIM));
    }

    // Bewertung: zuerst, wie nah der angefasste Punkt an den Zeiger kommt;
    // bei Gleichstand die Lösung, die der jetzigen Orientierung am nächsten
    // liegt. Genau das trennt am Pol die stetige von der gekippten Lösung –
    // beide sind dort exakt, unterscheiden sich aber um eine halbe Drehung
    // um die Blickachse.
    let best = null;
    for (const p of cands) {
      const sp = Math.sin(p), cp = Math.cos(p);
      const m = cam.y * cp + cam.z * sp;          // Höhe nach dem Nicken
      const n = -cam.y * sp + cam.z * cp;         // Tiefe nach dem Nicken
      const h = Math.hypot(cam.x, n);
      let yaw = curYaw;
      if (h > 1e-9 && ht > 1e-9) {
        yaw = norm(Math.atan2(target.x, target.z) - Math.atan2(cam.x, n));
      }
      // Restfehler als Skalarprodukt (1 = Punkt genau unter dem Zeiger).
      // Bewusst ohne acos: dort verstärkt sich Rundungsrauschen so stark,
      // dass gleich gute Lösungen nicht mehr als gleich erkannt würden.
      const err = -(m * target.y + h * ht);
      const move = rotDist(curRot, rotYP(yaw, p));
      if (!best || err < best.err - 1e-9 || (err < best.err + 1e-9 && move < best.move)) {
        best = { err, move, yaw, pitch: p };
      }
    }
    return { yaw: best.yaw * RAD, pitch: best.pitch * RAD };
  }

  /** Beginnt einen Ziehvorgang am Bildschirmpunkt (px, py). */
  startDrag(px, py) {
    const d = this.screenToDir(px, py, this.tgt);
    return {
      world: d ? d.world : null,
      cam: this.screenToCamDir(px, py, this.tgt),
      px, py,
    };
  }

  /**
   * Ein Ziehschritt. Normalerweise wird der angefasste Punkt exakt unter den
   * Zeiger gerechnet. Nahe den Polen ist diese Aufgabe mit Gier und Nick allein
   * unlösbar und die exakte Lösung springt – dort wird stattdessen gleichmäßig
   * nach Mausweg geschwenkt und der Griffpunkt neu verankert.
   */
  dragStep(px, py, drag) {
    const norm180 = (a) => ((a + 180) % 360 + 360) % 360 - 180;
    let done = false;

    const cam = this.screenToCamDir(px, py, this.tgt);
    // Bezugsrichtung des vorigen Zeigerpunktes; notfalls neu bestimmen. Ohne
    // Bezug gibt es keinen Grund, die exakte Lösung zu verwerfen.
    const camPrev = drag.cam || this.screenToCamDir(drag.px, drag.py, this.tgt);
    if (cam && drag.world) {
      const r = this.alignDirection(cam, drag.world, this.tgt);
      const step = camPrev
        ? Math.acos(clamp(camPrev.x * cam.x + camPrev.y * cam.y + camPrev.z * cam.z, -1, 1))
        : Infinity;
      const move = rotDist(rotYP(this.tgt.yaw * DEG, this.tgt.pitch * DEG),
                           rotYP(r.yaw * DEG, r.pitch * DEG));
      // Plausibel ist eine Drehung in der Größenordnung der Zeigerbewegung.
      if (move <= 4 * step + 5 * DEG) {
        this.tgt.yaw = r.yaw; this.tgt.pitch = r.pitch;
        drag.cam = cam;
        done = true;
      }
    }

    if (!done) {
      const scale = this.tgt.fov / Math.max(1, this.canvas.clientWidth);   // Grad je Pixel
      this.tgt.yaw = norm180(this.tgt.yaw - (px - drag.px) * scale);
      this.tgt.pitch = clamp(this.tgt.pitch + (py - drag.py) * scale, -90, 90);
      const d = this.screenToDir(px, py, this.tgt);
      if (d) drag.world = d.world;
      drag.cam = this.screenToCamDir(px, py, this.tgt);
    }

    drag.px = px; drag.py = py;
    this.cur.yaw = this.tgt.yaw;      // Ziehen ohne Nachlauf
    this.cur.pitch = this.tgt.pitch;
    this.invalidate();
  }

  reset() {
    const g = this.sourceGeo();
    this.tgt = { yaw: 0, pitch: 0, roll: 0, fov: Math.min(75, this.maxFov()) };
    if (g.hFov < 359 || g.vFov < 179) this.tgt.pitch = g.latCenter;
    this.cur = { ...this.tgt };
    this.invalidate();
  }

  setFov(fov, anchor) {
    const f = clamp(fov, 5, this.maxFov());
    if (anchor) {
      const before = this.screenToDir(anchor.x, anchor.y, this.tgt);
      this.tgt.fov = f;
      if (before) {
        const cam = this.screenToCamDir(anchor.x, anchor.y, this.tgt);
        if (cam) Object.assign(this.tgt, this.alignDirection(cam, before.world, this.tgt));
      }
    } else {
      this.tgt.fov = f;
    }
    if (!this.smooth) this.cur = { ...this.tgt };
    this.invalidate();
  }

  setProjection(id) {
    this.proj = id;
    this.tgt.fov = Math.min(this.tgt.fov, this.maxFov());
    this.cur.fov = Math.min(this.cur.fov, this.maxFov());
    this.invalidate();
  }

  lookAt(yaw, pitch, animate = true) {
    this.tgt.yaw = yaw; this.tgt.pitch = clamp(pitch, -90, 90);
    if (!animate || !this.smooth) this.cur = { ...this.cur, yaw, pitch: this.tgt.pitch };
    this.invalidate();
  }

  /* ---------- Eingabe ---------- */

  _setupInput() {
    const cv = this.canvas;
    const pointers = new Map();
    let drag = null, pinch = null, marking = false;

    const pos = (e) => {
      const r = cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    cv.addEventListener('pointerdown', (e) => {
      if (!this.pano) return;
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, pos(e));
      cv.classList.add('dragging');
      if (pointers.size === 1) {
        const p = pos(e);
        // Im Markiermodus zeichnet die linke Taste; rechte Taste und
        // Leertaste bleiben zum Schwenken.
        if (this.markMode && !this.forcePan && e.button !== 2) {
          marking = true; drag = null;
          this.onMark?.start(p.x, p.y);
        } else {
          drag = this.startDrag(p.x, p.y);
        }
      } else if (pointers.size === 2) {
        if (marking) { this.onMark?.end(); marking = false; }
        drag = null;
        pinch = this._pinchState(pointers);
      }
    });

    cv.addEventListener('contextmenu', (e) => {
      if (this.markMode) e.preventDefault();   // Rechtsklick schwenkt hier
    });

    cv.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) {
        if (this.pano) this.onChange({ hover: this._hoverInfo(pos(e)) });
        return;
      }
      pointers.set(e.pointerId, pos(e));

      if (marking) {
        const p = pos(e);
        this.onMark?.move(p.x, p.y);
      } else if (pointers.size === 1 && drag) {
        const p = pos(e);
        this.dragStep(p.x, p.y, drag);
      } else if (pointers.size === 2 && pinch) {
        const now = this._pinchState(pointers);
        const scale = now.dist / pinch.dist;
        const hw = halfWidthForFov(this.proj, pinch.fov * DEG, this.paniniD) / scale;
        this.tgt.fov = clamp(this._fovForHalfWidth(hw), 5, this.maxFov());
        this.cur.fov = this.tgt.fov;
        const cam = this.screenToCamDir(now.cx, now.cy, this.tgt);
        if (cam && pinch.world) {
          const r = this.alignDirection(cam, pinch.world, this.tgt);
          this.tgt.yaw = this.cur.yaw = r.yaw;
          this.tgt.pitch = this.cur.pitch = r.pitch;
        }
        this.invalidate();
      }
    });

    const end = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (marking && pointers.size === 0) { this.onMark?.end(); marking = false; }
      if (pointers.size === 0) { drag = null; cv.classList.remove('dragging'); }
      else if (pointers.size === 1) {
        const p = [...pointers.values()][0];
        drag = this.startDrag(p.x, p.y);   // nach dem Zoomen weiterziehen
      }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);

    cv.addEventListener('wheel', (e) => {
      if (!this.pano) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const f = Math.exp((e.deltaY * unit) * 0.0016);
      this.setFov(this.tgt.fov * f, pos(e));
    }, { passive: false });

    cv.addEventListener('dblclick', (e) => {
      if (!this.pano) return;
      const p = pos(e);
      const d = this.screenToDir(p.x, p.y, this.tgt);
      if (!d) return;
      const w = d.world;
      this.lookAt(Math.atan2(w.x, w.z) * RAD, Math.asin(clamp(w.y, -1, 1)) * RAD);
    });

    cv.addEventListener('pointerleave', () => this.onChange({ hover: null }));
  }

  _pinchState(pointers) {
    const [a, b] = [...pointers.values()];
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const d = this.screenToDir(cx, cy, this.tgt);
    return {
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      cx, cy, fov: this.tgt.fov, state: { ...this.tgt },
      world: d ? d.world : null,
    };
  }

  /** Umkehrung von halfWidthForFov (numerisch, monoton). */
  _fovForHalfWidth(hw) {
    let lo = 1, hi = this.maxFov();
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (halfWidthForFov(this.proj, mid * DEG, this.paniniD) < hw) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  _hoverInfo(p) {
    const d = this.screenToDir(p.x, p.y, this.cur);
    if (!d) return null;
    return {
      lon: Math.atan2(d.world.x, d.world.z) * RAD,
      lat: Math.asin(clamp(d.world.y, -1, 1)) * RAD,
    };
  }

  /* ---------- Rendering ---------- */

  resize() {
    const dpr = this.hidpi ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.dpr = dpr;
    this.invalidate();
  }

  invalidate() {
    this._dirty = true;
    if (!this._raf) this._raf = requestAnimationFrame(this._frame);
  }

  _frame = (t) => {
    this._raf = 0;
    const dt = this._last ? Math.min(0.05, (t - this._last) / 1000) : 0.016;
    this._last = t;

    let animating = false;
    if (this.smooth) {
      const k = 1 - Math.exp(-dt / 0.075);
      const step = (key, wrap) => {
        let d = this.tgt[key] - this.cur[key];
        if (wrap) { while (d > 180) d -= 360; while (d < -180) d += 360; }
        if (Math.abs(d) > 1e-4) { this.cur[key] += d * k; animating = true; }
        else this.cur[key] = this.tgt[key];
      };
      step('yaw', true); step('pitch', false); step('roll', true);
      let df = this.tgt.fov - this.cur.fov;
      if (Math.abs(df) > 1e-4) { this.cur.fov += df * k; animating = true; }
      else this.cur.fov = this.tgt.fov;
    } else {
      this.cur = { ...this.tgt };
    }

    if (this._dirty || animating) {
      this._dirty = false;
      this.draw();
      this.onChange({ state: this.cur });
    }
    if (animating) this._raf = requestAnimationFrame(this._frame);
    else this._last = 0;
  };

  /** Setzt alle Uniforms außer dem Bildfenster. */
  applyCommonUniforms(set, pixScale = 1, state = this.cur) {
    const gl = this.gl, u = this.u;
    gl.useProgram(this.prog);

    const m = this.rotMatrix(state);
    // Zeilen -> Spalten (column-major für GL)
    gl.uniformMatrix3fv(u.uRot, false, new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]));
    gl.uniform1i(u.uProj, this.proj);
    gl.uniform1f(u.uPaniniD, this.paniniD);
    gl.uniform1f(u.uPaniniVC, this.paniniVC);

    const g = this.sourceGeo();
    const lonSpan = g.hFov * DEG;
    const latSpan = g.vFov * DEG;
    const lonMin = (g.lonCenter * DEG) - lonSpan / 2;
    const latMax = (g.latCenter * DEG) + latSpan / 2;
    gl.uniform4f(u.uSrc, lonMin, lonSpan, latMax, latSpan);

    gl.uniform2f(u.uSrcSize, set.width, set.height);
    gl.uniform2f(u.uCoreSize, set.coreW, set.coreH);
    gl.uniform2i(u.uGrid, set.cols, set.rows);

    const maps = new Float32Array(MAX_TILES * 4);
    for (let i = 0; i < set.maps.length && i < MAX_TILES; i++) maps.set(set.maps[i], i * 4);
    gl.uniform4fv(this.uTileMap, maps);

    for (let i = 0; i < MAX_TILES; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, set.textures[Math.min(i, set.textures.length - 1)]);
    }

    gl.uniform1i(u.uBgMode, this.bgMode);
    gl.uniform1f(u.uPixScale, pixScale);
    gl.uniform1i(u.uGridOn, this.gridOn ? 1 : 0);
  }

  /** Zeichnet ein (Teil-)Fenster in das aktuell gebundene Framebuffer-Ziel. */
  drawWindow(center, half, pixOffset = [0, 0]) {
    const gl = this.gl;
    gl.uniform2f(this.u.uPixOffset, pixOffset[0], pixOffset[1]);
    gl.uniform2f(this.u.uWinCenter, center[0], center[1]);
    gl.uniform2f(this.u.uWinHalf, half[0], half[1]);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  draw() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (!this.baseSet) {
      gl.clearColor(0.05, 0.06, 0.08, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    this.applyCommonUniforms(this.baseSet, this.dpr || 1);
    const half = this.windowHalf(this.cur.fov, this.canvas.width / this.canvas.height);
    this.drawWindow([0, 0], half);
  }
}
