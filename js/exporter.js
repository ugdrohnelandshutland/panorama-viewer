// Hochauflösender Export des aktuellen Ausschnitts.
// Der Ausschnitt wird blockweise neu gerendert (beliebig groß, geringer
// Speicherbedarf) und optional per Box-Filter aus einem Supersampling-Puffer
// heruntergerechnet.

import { VERT, FRAG_DOWNSAMPLE } from './shaders.js';
import { compile } from './viewer.js';

function makeTarget(gl, w, h) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Render-Ziel konnte nicht angelegt werden (' + st + ').');
  return { tex, fb, w, h };
}

function freeTarget(gl, t) {
  if (!t) return;
  gl.deleteFramebuffer(t.fb);
  gl.deleteTexture(t.tex);
}

/**
 * @param {PanoramaViewer} viewer
 * @param {{width:number,height:number,ss:number,mime:string,quality:number}} opts
 * @param {(p:number,text:string)=>void} onProgress
 * @returns {Promise<Blob>}
 */
export async function exportView(viewer, opts, onProgress = () => {}) {
  const gl = viewer.gl;
  const { width, height, ss } = opts;
  const set = viewer.bestSet();
  if (!set) throw new Error('Kein Panorama geladen.');

  // Laufende Animation für einen definierten Ausschnitt festsetzen.
  viewer.cur = { ...viewer.tgt };

  const maxRB = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096;
  const block = Math.max(256, Math.min(2048, Math.floor(maxRB / ss), Math.floor(4096 / ss)));

  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });

  let hi = null, lo = null, dsProg = null;
  try {
    lo = makeTarget(gl, block, block);
    if (ss > 1) {
      hi = makeTarget(gl, block * ss, block * ss);
      dsProg = compile(gl, VERT, FRAG_DOWNSAMPLE);
    }

    const half = viewer.windowHalf(viewer.cur.fov, width / height);
    viewer.applyCommonUniforms(set, ss);

    const cols = Math.ceil(width / block), rows = Math.ceil(height / block);
    const total = cols * rows;
    const buf = new Uint8Array(block * block * 4);
    let done = 0;

    for (let by = 0; by < rows; by++) {
      for (let bx = 0; bx < cols; bx++) {
        const x0 = bx * block, y0 = by * block;
        const bw = Math.min(block, width - x0), bh = Math.min(block, height - y0);

        // Teilfenster in normalisierten Ansichtskoordinaten [-1,1]
        const nx0 = (x0 / width) * 2 - 1, nx1 = ((x0 + bw) / width) * 2 - 1;
        const ny1 = 1 - (y0 / height) * 2, ny0 = 1 - ((y0 + bh) / height) * 2;
        const center = [half[0] * (nx0 + nx1) / 2, half[1] * (ny0 + ny1) / 2];
        const hsize = [half[0] * (nx1 - nx0) / 2, half[1] * (ny1 - ny0) / 2];

        // 1) Ausschnitt (ggf. überabgetastet) rendern
        gl.useProgram(viewer.prog);
        gl.bindFramebuffer(gl.FRAMEBUFFER, ss > 1 ? hi.fb : lo.fb);
        gl.viewport(0, 0, bw * (ss > 1 ? ss : 1), bh * (ss > 1 ? ss : 1));
        // Versatz, damit ein Karo-Hintergrund über Blockgrenzen hinweg durchläuft.
        const off = ss > 1 ? [x0 * ss, (height - y0 - bh) * ss] : [x0, height - y0 - bh];
        viewer.drawWindow(center, hsize, off);

        // 2) Supersampling per Box-Filter auflösen
        if (ss > 1) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, lo.fb);
          gl.viewport(0, 0, bw, bh);
          gl.useProgram(dsProg);
          // Einheiten 0..7 gehören den Panorama-Kacheln – Einheit 8 verwenden.
          gl.activeTexture(gl.TEXTURE8);
          gl.bindTexture(gl.TEXTURE_2D, hi.tex);
          gl.uniform1i(gl.getUniformLocation(dsProg, 'uSrc'), 8);
          gl.uniform1i(gl.getUniformLocation(dsProg, 'uSS'), ss);
          gl.uniform2f(gl.getUniformLocation(dsProg, 'uTexel'), 1 / hi.w, 1 / hi.h);
          gl.bindVertexArray(viewer.vao);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        // 3) Auslesen und (zeilenweise gespiegelt) einsetzen
        gl.bindFramebuffer(gl.FRAMEBUFFER, lo.fb);
        gl.readPixels(0, 0, bw, bh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const img = ctx.createImageData(bw, bh);
        const stride = bw * 4;
        for (let y = 0; y < bh; y++) {
          const src = (bh - 1 - y) * stride;
          img.data.set(buf.subarray(src, src + stride), y * stride);
        }
        ctx.putImageData(img, x0, y0);

        done++;
        onProgress(done / total, `Rendere Kachel ${done} / ${total}`);
        await new Promise(r => setTimeout(r, 0));
      }
    }
  } finally {
    freeTarget(gl, hi); freeTarget(gl, lo);
    if (dsProg) gl.deleteProgram(dsProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    viewer.invalidate();
  }

  onProgress(1, 'Bild wird kodiert …');
  const blob = await new Promise((res, rej) => {
    canvas.toBlob(b => b ? res(b) : rej(new Error('Kodierung fehlgeschlagen.')),
      opts.mime, opts.quality);
  });
  canvas.width = canvas.height = 1;   // Speicher freigeben
  return blob;
}
