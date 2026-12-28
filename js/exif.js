// Minimaler EXIF-Leser: liest die Aufnahmerichtung aus dem GPS-Block einer
// JPEG-Datei. Bewusst auf das Nötige beschränkt – EXIF ist eine binäre
// TIFF-Struktur und lässt sich nicht wie XMP als Text durchsuchen.

const TAG_GPS_IFD   = 0x8825;
const TAG_DIR_REF   = 0x0010;   // 'T' = geografisch Nord, 'M' = magnetisch
const TAG_DIRECTION = 0x0011;   // RATIONAL, Grad

/** Sucht das APP1-Segment mit EXIF und liefert den Offset des TIFF-Kopfes. */
function findTiffHeader(dv) {
  if (dv.byteLength < 4 || dv.getUint16(0) !== 0xFFD8) return -1;   // kein JPEG
  let off = 2;
  while (off + 4 <= dv.byteLength) {
    if (dv.getUint8(off) !== 0xFF) return -1;
    const marker = dv.getUint8(off + 1);
    // Marker ohne Nutzdaten
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD9)) { off += 2; continue; }
    if (marker === 0xDA) return -1;                 // ab hier Bilddaten
    const size = dv.getUint16(off + 2);
    if (size < 2) return -1;
    if (marker === 0xE1 && off + 10 <= dv.byteLength) {
      // "Exif\0\0" – das zweite APP1 mit XMP beginnt anders und wird übersprungen
      const sig = String.fromCharCode(
        dv.getUint8(off + 4), dv.getUint8(off + 5), dv.getUint8(off + 6), dv.getUint8(off + 7));
      if (sig === 'Exif') return off + 10;
    }
    off += 2 + size;
  }
  return -1;
}

/** Liest einen IFD-Eintrag; unterstützt die hier gebrauchten Typen. */
function readValue(dv, entry, le, tiff) {
  const type = dv.getUint16(entry + 2, le);
  const count = dv.getUint32(entry + 4, le);
  const sizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const unit = sizes[type];
  if (!unit) return null;
  const total = unit * count;
  const at = total <= 4 ? entry + 8 : tiff + dv.getUint32(entry + 8, le);
  if (at < 0 || at + total > dv.byteLength) return null;

  switch (type) {
    case 2: {                                   // ASCII
      let s = '';
      for (let i = 0; i < count; i++) {
        const c = dv.getUint8(at + i);
        if (!c) break;
        s += String.fromCharCode(c);
      }
      return s;
    }
    case 3: return dv.getUint16(at, le);
    case 4: return dv.getUint32(at, le);
    case 5: {                                   // RATIONAL
      const num = dv.getUint32(at, le), den = dv.getUint32(at + 4, le);
      return den ? num / den : null;
    }
    case 10: {                                  // SRATIONAL
      const num = dv.getInt32(at, le), den = dv.getInt32(at + 4, le);
      return den ? num / den : null;
    }
    default: return null;
  }
}

/** Sucht einen Tag in einem IFD. */
function findTag(dv, ifd, le, tiff, tag) {
  if (ifd + 2 > dv.byteLength) return null;
  const n = dv.getUint16(ifd, le);
  for (let i = 0; i < n; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > dv.byteLength) break;
    if (dv.getUint16(entry, le) === tag) return readValue(dv, entry, le, tiff);
  }
  return null;
}

/**
 * @param {ArrayBuffer} buffer – Anfang der Datei (einige hundert kB genügen)
 * @returns {{deg:number, magnetic:boolean}|null} Aufnahmerichtung
 */
export function readExifDirection(buffer) {
  try {
    const dv = new DataView(buffer);
    const tiff = findTiffHeader(dv);
    if (tiff < 0 || tiff + 8 > dv.byteLength) return null;

    const bom = dv.getUint16(tiff);
    if (bom !== 0x4949 && bom !== 0x4D4D) return null;
    const le = bom === 0x4949;
    if (dv.getUint16(tiff + 2, le) !== 42) return null;

    const ifd0 = tiff + dv.getUint32(tiff + 4, le);
    const gpsOff = findTag(dv, ifd0, le, tiff, TAG_GPS_IFD);
    if (!gpsOff) return null;

    const gps = tiff + gpsOff;
    const deg = findTag(dv, gps, le, tiff, TAG_DIRECTION);
    if (deg == null || !isFinite(deg)) return null;
    const ref = findTag(dv, gps, le, tiff, TAG_DIR_REF);

    return { deg: ((deg % 360) + 360) % 360, magnetic: ref === 'M' };
  } catch {
    return null;
  }
}
