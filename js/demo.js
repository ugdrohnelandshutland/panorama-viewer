// Erzeugt ein synthetisches equirektangulares Testpanorama (360°×180°).
// Nützlich zum Ausprobieren der Projektionen: Vertikalen, Horizont und
// Gradnetz zeigen sofort, wie eine Projektion den Raum verformt.

export function makeDemoPanorama(W = 4096) {
  const H = W / 2;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');

  const lon2x = (d) => (d + 180) / 360 * W;
  const lat2y = (d) => (90 - d) / 180 * H;

  // Himmel
  const sky = g.createLinearGradient(0, 0, 0, H / 2);
  sky.addColorStop(0, '#0b1c3a');
  sky.addColorStop(0.55, '#2f6ea8');
  sky.addColorStop(1, '#a9cfe4');
  g.fillStyle = sky; g.fillRect(0, 0, W, H / 2);

  // Boden
  const gnd = g.createLinearGradient(0, H / 2, 0, H);
  gnd.addColorStop(0, '#6f7a53');
  gnd.addColorStop(0.4, '#4a5238');
  gnd.addColorStop(1, '#20241a');
  g.fillStyle = gnd; g.fillRect(0, H / 2, W, H / 2);

  // Sonne mit Schein
  const sx = lon2x(-35), sy = lat2y(38);
  const glow = g.createRadialGradient(sx, sy, 0, sx, sy, W * 0.11);
  glow.addColorStop(0, '#fffbe8'); glow.addColorStop(0.12, '#ffe9a8cc');
  glow.addColorStop(1, '#ffd06600');
  g.fillStyle = glow; g.fillRect(sx - W * 0.12, sy - W * 0.12, W * 0.24, W * 0.24);

  // Wolkenbänder
  g.globalAlpha = 0.5;
  for (let i = 0; i < 90; i++) {
    const lon = Math.random() * 360 - 180;
    const lat = 8 + Math.random() * 50;
    const rx = (6 + Math.random() * 22) * W / 360;
    const ry = rx * (0.16 + Math.random() * 0.12) * (1 + lat / 45);
    g.fillStyle = `rgba(255,255,255,${0.12 + Math.random() * 0.2})`;
    g.beginPath();
    g.ellipse(lon2x(lon), lat2y(lat), rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // Gebäude/Säulen am Horizont – Kanten mit konstanter Länge sind echte Vertikalen.
  const palette = ['#8d6e63', '#7e8b99', '#9c8b6a', '#6b7f6e', '#96736b', '#6d7b8d'];
  for (let i = 0; i < 26; i++) {
    const lon = -180 + i * (360 / 26) + (Math.random() * 5 - 2.5);
    const wDeg = 5 + Math.random() * 8;
    const hDeg = 8 + Math.random() * 26;
    const x = lon2x(lon), w = wDeg / 360 * W;
    const yTop = lat2y(hDeg), yBot = lat2y(-6 - Math.random() * 5);
    g.fillStyle = palette[i % palette.length];
    g.fillRect(x - w / 2, yTop, w, yBot - yTop);
    g.fillStyle = 'rgba(0,0,0,.22)';
    g.fillRect(x - w / 2, yTop, w * 0.28, yBot - yTop);
    // Fensterraster
    g.fillStyle = 'rgba(255,240,200,.55)';
    const rows = Math.max(2, Math.round(hDeg / 3)), colsN = Math.max(2, Math.round(wDeg / 1.6));
    for (let r = 0; r < rows; r++) for (let k = 0; k < colsN; k++) {
      if (Math.random() < 0.35) continue;
      const fw = w / colsN * 0.5, fh = (yBot - yTop) / rows * 0.45;
      g.fillRect(x - w / 2 + (k + 0.25) * w / colsN, yTop + (r + 0.3) * (yBot - yTop) / rows, fw, fh);
    }
  }

  // Bodenkacheln (Auflösungs- und Aliasing-Test)
  g.save();
  g.beginPath(); g.rect(0, lat2y(-12), W, H - lat2y(-12)); g.clip();
  g.globalAlpha = 0.28;
  for (let lat = -12; lat > -90; lat -= 3) {
    for (let lon = -180; lon < 180; lon += 6) {
      if (((lon / 6 + lat / 3) | 0) % 2) continue;
      g.fillStyle = '#000';
      g.fillRect(lon2x(lon), lat2y(lat), 6 / 360 * W + 1, (3 / 180 * H) + 1);
    }
  }
  g.restore();
  g.globalAlpha = 1;

  // Gradnetz
  g.lineWidth = Math.max(1, W / 2048);
  for (let lon = -180; lon <= 180; lon += 10) {
    g.strokeStyle = lon % 90 === 0 ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.18)';
    g.beginPath(); g.moveTo(lon2x(lon), 0); g.lineTo(lon2x(lon), H); g.stroke();
  }
  for (let lat = -80; lat <= 80; lat += 10) {
    g.strokeStyle = lat === 0 ? 'rgba(255,220,120,.85)' : 'rgba(255,255,255,.18)';
    g.lineWidth = lat === 0 ? Math.max(2, W / 1024) : Math.max(1, W / 2048);
    g.beginPath(); g.moveTo(0, lat2y(lat)); g.lineTo(W, lat2y(lat)); g.stroke();
  }

  // Himmelsrichtungen
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${Math.round(W / 34)}px system-ui, sans-serif`;
  const dirs = [[0, 'N'], [90, 'O'], [180, 'S'], [-90, 'W']];
  for (const [lon, label] of dirs) {
    const x = lon2x(lon === 180 ? 179.99 : lon), y = lat2y(-2);
    g.fillStyle = 'rgba(0,0,0,.45)';
    g.fillText(label, x + W / 500, y + W / 500);
    g.fillStyle = '#fff';
    g.fillText(label, x, y);
  }
  g.font = `500 ${Math.round(W / 90)}px system-ui, sans-serif`;
  g.fillStyle = 'rgba(255,255,255,.75)';
  for (let lon = -180; lon < 180; lon += 30) {
    if (lon % 90 === 0) continue;
    g.fillText(`${((lon % 360) + 360) % 360}°`, lon2x(lon), lat2y(-2));
  }
  // Zenit/Nadir markieren
  g.font = `600 ${Math.round(W / 70)}px system-ui, sans-serif`;
  g.fillStyle = 'rgba(255,255,255,.8)';
  g.fillText('ZENIT', W / 2, lat2y(84));
  g.fillStyle = 'rgba(255,255,255,.6)';
  g.fillText('NADIR', W / 2, lat2y(-84));

  return new Promise((res) => c.toBlob(b => res(b), 'image/png'));
}
