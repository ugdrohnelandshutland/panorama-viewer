// GLSL-Quellen (WebGL2 / GLSL ES 3.00)

export const MAX_TILES = 8;

export const VERT = `#version 300 es
precision highp float;
out vec2 vPos;
void main(){
  // Vollflächiges Dreieck, vPos deckt [-1,1] ab.
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vPos = p;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const FRAG = `#version 300 es
precision highp float;
#define MAX_TILES ${MAX_TILES}
#define PI 3.14159265358979
in vec2 vPos;
out vec4 fragColor;

uniform vec2  uWinCenter;    // Fensterzentrum in Projektionseinheiten
uniform vec2  uWinHalf;      // halbe Fenstergröße
uniform mat3  uRot;          // Kamera -> Welt
uniform int   uProj;
uniform float uPaniniD;
uniform float uPaniniVC;

uniform vec4  uSrc;          // lonMin, lonSpan, latMax, latSpan  (Radiant)
uniform vec2  uSrcSize;      // Quellgröße in Pixeln
uniform vec2  uCoreSize;     // Kachel-Kerngröße in Pixeln
uniform ivec2 uGrid;         // Kachelraster (cols, rows)
uniform vec4  uTileMap[MAX_TILES];  // u0, v0, du, dv (normalisiert auf Quellgröße)
uniform sampler2D uTiles[MAX_TILES];

uniform int   uBgMode;       // 0 dunkel, 1 schwarz, 2 Karo
uniform float uPixScale;     // Pixelgröße für das Karomuster
uniform vec2  uPixOffset;    // Versatz beim blockweisen Export
uniform int   uGridOn;

vec3 unproject(vec2 p, out bool ok){
  ok = true;
  float phi, theta;
  if (uProj == 0) {                      // rektilinear
    return normalize(vec3(p, 1.0));
  } else if (uProj == 1) {               // Panini
    float d = uPaniniD;
    float k = (p.x * p.x) / ((d + 1.0) * (d + 1.0));
    float dscr = 1.0 + k * (1.0 - d * d);
    if (dscr < 0.0) { ok = false; return vec3(0,0,1); }
    float c = (-k * d + sqrt(dscr)) / (k + 1.0);
    if (c < -1.0 || c > 1.0) { ok = false; return vec3(0,0,1); }
    float S = (d + 1.0) / (d + c);
    phi = atan(p.x / S, c);
    theta = atan(p.y / (1.0 + uPaniniVC * (S - 1.0)));
  } else if (uProj == 2) {               // zylindrisch
    phi = p.x; theta = atan(p.y);
  } else if (uProj == 3) {               // Mercator
    phi = p.x; theta = atan(sinh(p.y));
  } else if (uProj == 6) {               // equirektangular
    phi = p.x; theta = p.y;
  } else {                               // stereografisch / Fischauge
    float r = length(p);
    float a = (uProj == 5) ? r : 2.0 * atan(r * 0.5);
    if (a > PI) { ok = false; return vec3(0,0,1); }
    if (r < 1e-9) return vec3(0,0,1);
    return vec3(sin(a) * p / r, cos(a));
  }
  if (abs(phi) > PI || abs(theta) > PI * 0.5 + 1e-5) { ok = false; return vec3(0,0,1); }
  float ct = cos(theta);
  return vec3(sin(phi) * ct, sin(theta), cos(phi) * ct);
}

vec4 sampleTile(int idx, vec2 uv, vec2 ddx, vec2 ddy){
  vec4 m = uTileMap[idx];
  vec2 tuv = (uv - m.xy) / m.zw;
  vec2 gx = ddx / m.zw, gy = ddy / m.zw;
  // Sampler-Arrays dürfen in GLSL ES 3.00 nur konstant indiziert werden.
${Array.from({ length: MAX_TILES }, (_, i) =>
  `  ${i ? 'else ' : ''}if (idx == ${i}) return textureGrad(uTiles[${i}], tuv, gx, gy);`).join('\n')}
  return vec4(0.0);
}

vec3 background(){
  if (uBgMode == 1) return vec3(0.0);
  if (uBgMode == 2) {
    vec2 g = floor((gl_FragCoord.xy + uPixOffset) / (16.0 * uPixScale));
    return mod(g.x + g.y, 2.0) < 0.5 ? vec3(0.16) : vec3(0.11);
  }
  return vec3(0.055, 0.063, 0.078);
}

void main(){
  vec2 p = uWinCenter + vPos * uWinHalf;
  bool ok;
  vec3 dir = unproject(p, ok);
  if (!ok) { fragColor = vec4(background(), 1.0); return; }

  vec3 w = uRot * dir;
  float lon = atan(w.x, w.z);
  float lat = asin(clamp(w.y, -1.0, 1.0));

  vec2 uv;
  uv.x = fract((lon - uSrc.x) / (2.0 * PI)) * (2.0 * PI / uSrc.y);
  uv.y = (uSrc.z - lat) / uSrc.w;

  vec3 col;
  if (uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    col = background();
  } else {
    // Ableitungen an der 360°-Naht korrigieren (fract() erzeugt dort einen Sprung).
    vec2 alt = fract(uv + 0.5);
    vec2 ddx = dFdx(uv), ddy = dFdy(uv);
    vec2 ax = dFdx(alt), ay = dFdy(alt);
    if (abs(ax.x) < abs(ddx.x)) ddx.x = ax.x;
    if (abs(ay.x) < abs(ddy.x)) ddy.x = ay.x;

    ivec2 cell = ivec2(clamp(floor(uv * uSrcSize / uCoreSize), vec2(0.0), vec2(uGrid - 1)));
    col = sampleTile(cell.y * uGrid.x + cell.x, uv, ddx, ddy).rgb;
  }

  if (uGridOn == 1) {
    float lonD = degrees(lon), latD = degrees(lat);
    float fw = max(fwidth(latD), 1e-4);
    float fwl = min(max(fwidth(lonD), 1e-4), 30.0);
    float a = 0.0;
    float dLat = abs(fract(latD / 15.0 + 0.5) - 0.5) * 15.0;
    float dLon = abs(fract(lonD / 15.0 + 0.5) - 0.5) * 15.0;
    a = max(1.0 - smoothstep(0.0, fw * 1.2, dLat), 1.0 - smoothstep(0.0, fwl * 1.2, dLon));
    float horizon = 1.0 - smoothstep(0.0, fw * 2.0, abs(latD));
    float meridian = 1.0 - smoothstep(0.0, fwl * 2.0, abs(lonD));
    col = mix(col, vec3(0.345, 0.835, 0.8), a * 0.38);
    col = mix(col, vec3(1.0, 0.85, 0.35), max(horizon, meridian) * 0.55);
  }

  fragColor = vec4(col, 1.0);
}`;

// Box-Downsampling für das Supersampling beim Export.
export const FRAG_DOWNSAMPLE = `#version 300 es
precision highp float;
in vec2 vPos;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform int uSS;
uniform vec2 uTexel;   // 1 / Größe der hochaufgelösten Textur
void main(){
  vec4 sum = vec4(0.0);
  for (int j = 0; j < 4; ++j) {
    if (j >= uSS) break;
    for (int i = 0; i < 4; ++i) {
      if (i >= uSS) break;
      vec2 c = (gl_FragCoord.xy - 0.5) * float(uSS) + vec2(float(i) + 0.5, float(j) + 0.5);
      sum += texture(uSrc, c * uTexel);
    }
  }
  fragColor = sum / float(uSS * uSS);
}`;
