// Projektionen: Abbildung Bildebene <-> Blickrichtung.
// Die JS-Implementierung spiegelt exakt den GLSL-Code in shaders.js.

export const PROJ = {
  RECTILINEAR: 0,
  PANINI: 1,
  CYLINDRICAL: 2,
  MERCATOR: 3,
  STEREOGRAPHIC: 4,
  FISHEYE: 5,
  EQUIRECT: 6,
};

export const PROJECTIONS = [
  { id: 0, key: 'rectilinear',   name: 'Rektilinear (Perspektive)', maxFov: 165,
    desc: 'Klassische Perspektive – alle Geraden bleiben gerade, wird zu den Rändern hin stark gedehnt.' },
  { id: 1, key: 'panini',        name: 'Panini (Vedutismo)',        maxFov: 320,
    desc: 'Vertikale bleiben gerade, radiale Linien ebenfalls – sehr weite Blickfelder ohne störende Verzerrung.' },
  { id: 2, key: 'cylindrical',   name: 'Zylindrisch',               maxFov: 350,
    desc: 'Vertikale bleiben gerade, der Horizont bleibt eine Gerade – gut für breite Panoramastreifen.' },
  { id: 3, key: 'mercator',      name: 'Mercator',                  maxFov: 350,
    desc: 'Zylindrisch mit winkeltreuer Höhenstauchung – ausgewogener Kompromiss bei großen Blickfeldern.' },
  { id: 4, key: 'stereographic', name: 'Stereografisch (Little Planet)', maxFov: 350,
    desc: 'Winkeltreu, Kreise bleiben Kreise – nach unten gerichtet entsteht der „kleine Planet“.' },
  { id: 5, key: 'fisheye',       name: 'Fischauge (äquidistant)',   maxFov: 350,
    desc: 'Gleichmäßige Winkelverteilung vom Bildzentrum aus – kompakter Rundumblick.' },
  { id: 6, key: 'equirect',      name: 'Equirektangular (flach)',   maxFov: 350,
    desc: 'Zeigt die Quelldaten direkt: Länge/Breite linear auf x/y – die klassische „ausgerollte“ Ansicht.' },
];

export function projById(id) {
  return PROJECTIONS.find(p => p.id === id) || PROJECTIONS[0];
}

/**
 * Halbe Breite des Bildfensters in Projektionseinheiten für ein gegebenes
 * horizontales Blickfeld. Damit ist "Zoom" für alle Projektionen einheitlich
 * über den Winkel definiert.
 */
export function halfWidthForFov(proj, fovRad, paniniD = 1) {
  const p = fovRad * 0.5;
  switch (proj) {
    case PROJ.RECTILINEAR:   return Math.tan(Math.min(p, 1.55334));
    case PROJ.PANINI: {
      const d = paniniD;
      const c = Math.cos(p);
      // Jenseits des Grenzwinkels existiert keine gültige Abbildung mehr.
      if (d + c <= 1e-4) return 1e4;
      return (d + 1) * Math.sin(p) / (d + c);
    }
    case PROJ.STEREOGRAPHIC: return 2 * Math.tan(Math.min(p, 3.0) * 0.5);
    case PROJ.CYLINDRICAL:
    case PROJ.MERCATOR:
    case PROJ.FISHEYE:
    case PROJ.EQUIRECT:      return p;
    default:                 return Math.tan(p);
  }
}

/**
 * Inverse Projektion: Punkt der Bildebene -> Blickrichtung im Kamerasystem
 * (x rechts, y oben, z nach vorn). Gibt null zurück, wenn der Punkt außerhalb
 * des gültigen Bereichs der Projektion liegt.
 */
export function unproject(proj, x, y, paniniD = 1, paniniVC = 1) {
  let phi, theta;
  switch (proj) {
    case PROJ.RECTILINEAR: {
      const n = Math.hypot(x, y, 1);
      return { x: x / n, y: y / n, z: 1 / n };
    }
    case PROJ.PANINI: {
      const d = paniniD;
      const k = (x * x) / ((d + 1) * (d + 1));
      const dscr = 1 + k * (1 - d * d);
      if (dscr < 0) return null;
      const c = (-k * d + Math.sqrt(dscr)) / (k + 1);   // cos(phi)
      if (c < -1 || c > 1) return null;
      const S = (d + 1) / (d + c);
      const s = x / S;                                   // sin(phi)
      phi = Math.atan2(s, c);
      theta = Math.atan(y / (1 + paniniVC * (S - 1)));
      break;
    }
    case PROJ.CYLINDRICAL: phi = x; theta = Math.atan(y); break;
    case PROJ.MERCATOR:    phi = x; theta = Math.atan(Math.sinh(y)); break;
    case PROJ.EQUIRECT:    phi = x; theta = y; break;
    case PROJ.STEREOGRAPHIC:
    case PROJ.FISHEYE: {
      const r = Math.hypot(x, y);
      const a = proj === PROJ.FISHEYE ? r : 2 * Math.atan(r * 0.5);
      if (a > Math.PI) return null;
      if (r < 1e-9) return { x: 0, y: 0, z: 1 };
      const sa = Math.sin(a);
      return { x: sa * x / r, y: sa * y / r, z: Math.cos(a) };
    }
    default: return null;
  }
  if (Math.abs(phi) > Math.PI || Math.abs(theta) > Math.PI / 2 + 1e-6) return null;
  const ct = Math.cos(theta);
  return { x: Math.sin(phi) * ct, y: Math.sin(theta), z: Math.cos(phi) * ct };
}

/** Vorwärtsprojektion: Blickrichtung -> Bildebene (oder null). */
export function project(proj, dir, paniniD = 1, paniniVC = 1) {
  const phi = Math.atan2(dir.x, dir.z);
  const theta = Math.asin(Math.max(-1, Math.min(1, dir.y)));
  switch (proj) {
    case PROJ.RECTILINEAR:
      if (dir.z <= 1e-6) return null;
      return { x: dir.x / dir.z, y: dir.y / dir.z };
    case PROJ.PANINI: {
      const d = paniniD, c = Math.cos(phi);
      if (d + c <= 1e-6) return null;
      const S = (d + 1) / (d + c);
      return { x: S * Math.sin(phi), y: Math.tan(theta) * (1 + paniniVC * (S - 1)) };
    }
    case PROJ.CYLINDRICAL: return { x: phi, y: Math.tan(theta) };
    case PROJ.MERCATOR:    return { x: phi, y: Math.asinh(Math.tan(theta)) };
    case PROJ.EQUIRECT:    return { x: phi, y: theta };
    case PROJ.STEREOGRAPHIC:
    case PROJ.FISHEYE: {
      const a = Math.acos(Math.max(-1, Math.min(1, dir.z)));
      const r = proj === PROJ.FISHEYE ? a : 2 * Math.tan(a * 0.5);
      const h = Math.hypot(dir.x, dir.y);
      if (h < 1e-9) return { x: 0, y: 0 };
      return { x: r * dir.x / h, y: r * dir.y / h };
    }
    default: return null;
  }
}
