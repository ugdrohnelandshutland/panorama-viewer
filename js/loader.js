// Laden von Panoramabildern inkl. GPano-/XMP-Auswertung und Kachelung
// für die Verwendung als WebGL-Textur.

import { readExifDirection } from './exif.js';

const DEG = Math.PI / 180;

/**
 * Sucht den XMP-Block in den ersten Bytes einer Datei und liest die
 * GPano-Felder aus (von Google-Kamera-Apps, Hugin, PTGui u.a. geschrieben).
 */
export function readGPano(head) {
  try {
    const text = new TextDecoder('latin1').decode(new Uint8Array(head));
    const start = text.indexOf('<x:xmpmeta');
    if (start < 0) return null;
    const end = text.indexOf('</x:xmpmeta>', start);
    const xmp = text.slice(start, end < 0 ? start + 65536 : end);
    const num = (name) => {
      const m = xmp.match(new RegExp(`GPano:${name}\\s*=\\s*"([-0-9.]+)"`)) ||
                xmp.match(new RegExp(`<GPano:${name}>\\s*([-0-9.]+)\\s*</GPano:${name}>`));
      return m ? parseFloat(m[1]) : null;
    };
    const g = {
      fullW: num('FullPanoWidthPixels'),
      fullH: num('FullPanoHeightPixels'),
      cropW: num('CroppedAreaImageWidthPixels'),
      cropH: num('CroppedAreaImageHeightPixels'),
      cropL: num('CroppedAreaLeftPixels'),
      cropT: num('CroppedAreaTopPixels'),
      heading: num('PoseHeadingDegrees'),
    };
    return (g.fullW && g.fullH && g.cropW && g.cropH) ? g : null;
  } catch {
    return null;
  }
}

/**
 * Nordrichtung der Aufnahme, sofern die Datei sie mitbringt. Ohne Angabe wird
 * bewusst nichts geraten – der Kompass bleibt dann aus.
 * @returns {{deg:number, magnetic:boolean, source:string}|null}
 *          `deg` ist die Kompassrichtung der Panorama-Mitte (Weltlänge 0°).
 */
function readHeading(head, gpano) {
  if (gpano && gpano.heading != null && isFinite(gpano.heading)) {
    return { deg: ((gpano.heading % 360) + 360) % 360, magnetic: false, source: 'XMP/GPano' };
  }
  const exif = readExifDirection(head);
  if (exif) return { ...exif, source: 'EXIF' };
  return null;
}

/** Leitet die Abdeckung (Winkelbereich) des Bildes ab. */
function deriveGeometry(width, height, gpano) {
  if (gpano) {
    const l = gpano.cropL ?? 0, t = gpano.cropT ?? 0;
    const hFov = 360 * gpano.cropW / gpano.fullW;
    const vFov = 180 * gpano.cropH / gpano.fullH;
    const lonCenter = -180 + 360 * (l + gpano.cropW / 2) / gpano.fullW;
    const latCenter = 90 - 180 * (t + gpano.cropH / 2) / gpano.fullH;
    return { hFov, vFov, lonCenter, latCenter, source: 'XMP/GPano' };
  }
  // Ohne Metadaten: quadratische Pixel annehmen (gleiche Grad pro Pixel in
  // beiden Achsen) und auf 360° × 180° begrenzen. 2:1 ergibt die volle Kugel.
  const hFov = Math.min(360, 180 * width / height);
  const vFov = Math.min(180, 360 * height / width);
  return { hFov, vFov, lonCenter: 0, latCenter: 0, source: 'Seitenverhältnis' };
}

async function decode(blob, opts) {
  if (opts) {
    try { return await createImageBitmap(blob, opts); } catch { /* Fallback unten */ }
  }
  return await createImageBitmap(blob);
}

/** Verkleinert ein Bitmap notfalls über ein Canvas (Fallback ohne resize-Option). */
function scaleViaCanvas(bitmap, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  return createImageBitmap(c);
}

/**
 * Lädt ein Panorama.
 * @param {Blob|File} blob
 * @param {number} maxBase  maximale Kantenlänge der Anzeige-Textur
 */
export async function loadPanorama(blob, name, maxBase, onProgress = () => {}) {
  onProgress(0.05, 'Metadaten lesen …');
  // Dateianfang einmal lesen, daraus XMP und EXIF auswerten.
  const head = await blob.slice(0, Math.min(blob.size, 4 << 20)).arrayBuffer();
  const gpano = readGPano(head);
  const heading = readHeading(head, gpano);

  onProgress(0.15, 'Bild dekodieren …');
  const full = await decode(blob);
  const width = full.width, height = full.height;
  const geo = deriveGeometry(width, height, gpano);

  onProgress(0.6, 'Textur vorbereiten …');
  let base = full, baseScaled = false;
  const maxSide = Math.max(width, height);
  if (maxSide > maxBase) {
    const s = maxBase / maxSide;
    const bw = Math.max(1, Math.round(width * s)), bh = Math.max(1, Math.round(height * s));
    try {
      base = await createImageBitmap(full, { resizeWidth: bw, resizeHeight: bh, resizeQuality: 'high' });
    } catch {
      base = await scaleViaCanvas(full, bw, bh);
    }
    baseScaled = true;
    full.close?.();
  }

  onProgress(1, 'Fertig');
  return {
    blob, name: name || 'Panorama',
    width, height,
    base, baseScaled,
    geo,
    gpano,
    heading,          // null, wenn die Datei keine Nordrichtung mitbringt
    tiles: null,      // wird beim Export bei Bedarf erzeugt
  };
}

/**
 * Zerlegt das Originalbild in Kacheln, die jeweils in eine Textur passen.
 * Jede Kachel erhält einen Überlapp (Border), damit die bilineare Filterung
 * an den Kachelgrenzen keine Nähte erzeugt.
 */
export async function buildTiles(pano, maxTex, maxTiles, onProgress = () => {}, wrapX = true) {
  // 16 px Rand decken die Mip-Stufen 0–4 nahtfrei ab.
  const BORDER = 16;
  const W = pano.width, H = pano.height;
  const core = maxTex - 2 * BORDER;

  let cols = Math.ceil(W / core), rows = Math.ceil(H / core);
  let scale = 1;
  // Notfalls verkleinern, damit die Kachelanzahl in die Shader-Grenze passt.
  while (cols * rows > maxTiles) {
    scale *= 0.75;
    cols = Math.ceil(W * scale / core);
    rows = Math.ceil(H * scale / core);
  }
  const sw = Math.round(W * scale), sh = Math.round(H * scale);
  const coreW = Math.ceil(sw / cols), coreH = Math.ceil(sh / rows);

  /** Holt einen Ausschnitt des Originals; x darf bei 360°-Bildern überlaufen. */
  async function crop(bx0, by0, bx1, by1) {
    const tw = bx1 - bx0, th = by1 - by0;
    const seg = [];
    for (let x = bx0; x < bx1;) {
      const m = ((x % sw) + sw) % sw;
      const len = Math.min(bx1 - x, sw - m);
      seg.push({ at: x - bx0, from: m, len });
      x += len;
    }
    const src = async (s) => {
      const ox = Math.round(s.from / scale), oy = Math.round(by0 / scale);
      const ow = Math.max(1, Math.min(W - ox, Math.round(s.len / scale)));
      const oh = Math.max(1, Math.min(H - oy, Math.round(th / scale)));
      const opts = scale === 1 ? undefined
        : { resizeWidth: s.len, resizeHeight: th, resizeQuality: 'high' };
      return createImageBitmap(pano.blob, ox, oy, ow, oh, opts);
    };
    if (seg.length === 1) return src(seg[0]);
    // Über die Bildnaht hinweg: Teilstücke auf einer Leinwand zusammensetzen.
    const cv = document.createElement('canvas');
    cv.width = tw; cv.height = th;
    const ctx = cv.getContext('2d');
    for (const s of seg) {
      const bmp = await src(s);
      ctx.drawImage(bmp, s.at, 0, s.len, th);
      bmp.close?.();
    }
    return createImageBitmap(cv);
  }

  const tiles = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * coreW, y0 = r * coreH;
      const x1 = Math.min(sw, x0 + coreW), y1 = Math.min(sh, y0 + coreH);
      // Bei 360°-Panoramen läuft der Rand über die Naht hinweg weiter.
      let bx0 = x0 - BORDER, bx1 = x1 + BORDER;
      if (!wrapX || cols === 1) { bx0 = Math.max(0, bx0); bx1 = Math.min(sw, bx1); }
      const by0 = Math.max(0, y0 - BORDER), by1 = Math.min(sh, y1 + BORDER);

      tiles.push({
        bitmap: await crop(bx0, by0, bx1, by1),
        // Abbildung globale UV -> Kachel-UV: (uv - u0) / du
        map: [bx0 / sw, by0 / sh, (bx1 - bx0) / sw, (by1 - by0) / sh],
      });
      onProgress((r * cols + c + 1) / (cols * rows));
    }
  }
  return { tiles, cols, rows, coreW, coreH, width: sw, height: sh, scale };
}

export function fovToRad(deg) { return deg * DEG; }
