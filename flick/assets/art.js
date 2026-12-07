// art.js — FLICK: todo lo que se dibuja "a mano" en canvas (bloques, piedras, prisma, skins, tablero,
// logo, medallas). Sin imágenes externas. Los colores de los bloques SIEMPRE salen de PALETTE (core.js):
// ninguna skin guarda su propia copia de hex (lección 7 de ORBIT: una copia vieja deshizo el ajuste de
// daltonismo). Las skins cambian el ESTILO de dibujo, no el color base.
(() => {
'use strict';
const { PALETTE } = window.FlickCore;

// ---------- utilidades de color ----------
function hexRgb(h){ return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
function rgbHex(r, g, b){ return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
// mix(hex, amt): amt > 0 aclara hacia blanco, amt < 0 oscurece hacia negro (0..1)
function mix(hex, amt){ const [r, g, b] = hexRgb(hex); const t = amt > 0 ? 255 : 0, k = Math.abs(amt); return rgbHex(r + (t - r) * k, g + (t - g) * k, b + (t - b) * k); }
function rgba(hex, a){ const [r, g, b] = hexRgb(hex); return `rgba(${r},${g},${b},${a})`; }

function rr(g, x, y, w, h, r){
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ---------- glifos (uno por color: accesibilidad, no depender solo del color) ----------
function glyphPath(g, kind, cx, cy, s){
  g.beginPath();
  switch (kind){
    case 'dot': g.arc(cx, cy, s * 0.17, 0, Math.PI * 2); break;
    case 'tri': { const h = s * 0.36; g.moveTo(cx, cy - h * 0.62); g.lineTo(cx + h * 0.58, cy + h * 0.42); g.lineTo(cx - h * 0.58, cy + h * 0.42); g.closePath(); break; }
    case 'square': { const h = s * 0.15; rr(g, cx - h, cy - h, h * 2, h * 2, h * 0.35); break; }
    case 'diamond': { const h = s * 0.21; g.moveTo(cx, cy - h); g.lineTo(cx + h, cy); g.lineTo(cx, cy + h); g.lineTo(cx - h, cy); g.closePath(); break; }
    case 'star': { const R = s * 0.22, r = R * 0.45; for (let i = 0; i < 10; i++){ const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r : R; i ? g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q) : g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } g.closePath(); break; }
    case 'ring': g.arc(cx, cy, s * 0.17, 0, Math.PI * 2); g.moveTo(cx + s * 0.08, cy); g.arc(cx, cy, s * 0.08, 0, Math.PI * 2, true); break;
  }
}

// ---------- bloque de color, por skin ----------
// Dibuja un bloque de lado s con esquina superior izquierda en (x,y). La cara ocupa el 90% superior y el
// 10% inferior es el canto (volumen): luz siempre desde arriba, como una pieza física.
function drawBlock(g, x, y, s, colorIdx, skin, glyphs){
  const p = PALETTE[colorIdx] || PALETTE[0], hex = p.hex;
  switch (skin){
    case 'neon': return neonBlock(g, x, y, s, hex, p.glyph, glyphs);
    case 'candy': return candyBlock(g, x, y, s, hex, p.glyph, glyphs);
    case 'pixel': return pixelBlock(g, x, y, s, hex, p.glyph, glyphs);
    case 'gold': classicBlock(g, x, y, s, hex, p.glyph, glyphs); return goldRim(g, x, y, s);
    default: return classicBlock(g, x, y, s, hex, p.glyph, glyphs);
  }
}
function classicBlock(g, x, y, s, hex, glyph, glyphs){
  const r = s * 0.24, face = s * 0.9;
  g.fillStyle = mix(hex, -0.45); rr(g, x, y + s * 0.05, s, s * 0.95, r); g.fill();           // canto
  const grd = g.createLinearGradient(0, y, 0, y + face);
  grd.addColorStop(0, mix(hex, 0.12)); grd.addColorStop(1, mix(hex, -0.1));
  g.fillStyle = grd; rr(g, x, y, s, face, r); g.fill();                                        // cara
  g.fillStyle = 'rgba(255,255,255,0.30)'; rr(g, x + s * 0.1, y + s * 0.06, s * 0.8, s * 0.22, s * 0.11); g.fill(); // brillo
  g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = Math.max(1, s * 0.025); rr(g, x + s * 0.03, y + s * 0.03, s * 0.94, face - s * 0.06, r * 0.9); g.stroke();
  if (glyphs){ // glifo "grabado": hueco oscuro + filo de luz debajo
    const cx = x + s / 2, cy = y + face * 0.54;
    g.fillStyle = 'rgba(255,255,255,0.22)'; glyphPath(g, glyph, cx, cy + s * 0.025, s); g.fill('evenodd');
    g.fillStyle = mix(hex, -0.38); glyphPath(g, glyph, cx, cy, s); g.fill('evenodd');
  }
}
function neonBlock(g, x, y, s, hex, glyph, glyphs){
  const r = s * 0.22, lw = Math.max(1.5, s * 0.075);
  g.fillStyle = mix(hex, -0.82); rr(g, x + lw / 2, y + lw / 2, s - lw, s - lw, r); g.fill();
  g.save(); g.shadowColor = hex; g.shadowBlur = s * 0.28;
  g.strokeStyle = mix(hex, 0.25); g.lineWidth = lw; rr(g, x + lw / 2, y + lw / 2, s - lw, s - lw, r); g.stroke();
  if (glyphs){ g.fillStyle = mix(hex, 0.35); glyphPath(g, glyph, x + s / 2, y + s / 2, s); g.fill('evenodd'); }
  g.restore();
}
function candyBlock(g, x, y, s, hex, glyph, glyphs){
  const r = s * 0.4, face = s * 0.92;
  g.fillStyle = mix(hex, -0.35); rr(g, x, y + s * 0.06, s, s * 0.94, r); g.fill();
  const grd = g.createRadialGradient(x + s * 0.35, y + s * 0.3, s * 0.05, x + s / 2, y + s / 2, s * 0.75);
  grd.addColorStop(0, mix(hex, 0.45)); grd.addColorStop(0.55, hex); grd.addColorStop(1, mix(hex, -0.18));
  g.fillStyle = grd; rr(g, x, y, s, face, r); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.ellipse(x + s * 0.34, y + s * 0.24, s * 0.2, s * 0.1, -0.5, 0, Math.PI * 2); g.fill();
  if (glyphs){ g.fillStyle = 'rgba(255,255,255,0.62)'; glyphPath(g, glyph, x + s / 2, y + face * 0.56, s * 0.9); g.fill('evenodd'); }
}
function pixelBlock(g, x, y, s, hex, glyph, glyphs){
  const u = Math.max(1, Math.round(s / 10));
  g.fillStyle = mix(hex, -0.5); g.fillRect(x, y, s, s);
  g.fillStyle = hex; g.fillRect(x + u, y + u, s - 2 * u, s - 2 * u);
  g.fillStyle = mix(hex, 0.4); g.fillRect(x + u, y + u, s - 2 * u, u); g.fillRect(x + u, y + u, u, s - 2 * u);
  g.fillStyle = mix(hex, -0.28); g.fillRect(x + u, y + s - 2 * u, s - 2 * u, u); g.fillRect(x + s - 2 * u, y + u, u, s - 2 * u);
  if (glyphs){ // glifo dibujado píxel a píxel (5×5 centrado en una rejilla de 9): rasterizar el trazado no se leía
    const P = PIX[glyph] || PIX.dot, m = 9, cell = (s - 2 * u) / m, ox = x + u + 2 * cell, oy = y + u + 2 * cell;
    g.fillStyle = mix(hex, -0.45);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) if (P[i][j] === '#') g.fillRect(Math.floor(ox + j * cell), Math.floor(oy + i * cell), Math.ceil(cell), Math.ceil(cell));
  }
}
const PIX = {
  dot: ['.###.', '#####', '#####', '#####', '.###.'],
  tri: ['..#..', '.###.', '.###.', '#####', '#####'],
  square: ['#####', '#####', '##.##', '#####', '#####'],
  diamond: ['..#..', '.###.', '#####', '.###.', '..#..'],
  star: ['#.#.#', '.###.', '#####', '.###.', '#.#.#'],
  ring: ['.###.', '#...#', '#...#', '#...#', '.###.'],
};
function goldRim(g, x, y, s){
  g.strokeStyle = '#ffd666'; g.lineWidth = Math.max(1.5, s * 0.055); rr(g, x + s * 0.03, y + s * 0.03, s * 0.94, s * 0.84, s * 0.22); g.stroke();
  g.fillStyle = 'rgba(255,240,190,0.9)'; g.beginPath(); g.arc(x + s * 0.8, y + s * 0.16, s * 0.045, 0, Math.PI * 2); g.fill();
}

// ---------- piedras ----------
// hp 1: roca facetada. hp 2 ("dura"): roca más oscura con dos bandas de metal remachadas; al primer golpe
// pierde las bandas (salen volando) y queda como piedra normal agrietada.
function drawStone(g, x, y, s, hp, cracked){
  const r = s * 0.2, face = s * 0.9;
  const base = hp >= 2 ? '#3d3858' : '#5d5680';
  g.fillStyle = mix(base, -0.45); rr(g, x, y + s * 0.05, s, s * 0.95, r); g.fill();
  g.fillStyle = base; rr(g, x, y, s, face, r); g.fill();
  g.save(); rr(g, x, y, s, face, r); g.clip();
  // facetas (patrón fijo para que la piedra no "hierva" entre fotogramas)
  const F = [[0, 0, 0.55, 0, 0.3, 0.42, 0, 0.5, 0.16], [0.55, 0, 1, 0, 1, 0.45, 0.3, 0.42, 0.08], [0, 0.5, 0.3, 0.42, 0.62, 0.9, 0, 0.9, -0.14], [0.3, 0.42, 1, 0.45, 1, 0.9, 0.62, 0.9, -0.05]];
  for (const f of F){ g.fillStyle = f[8] > 0 ? `rgba(255,255,255,${f[8]})` : `rgba(0,0,0,${-f[8]})`; g.beginPath(); g.moveTo(x + f[0] * s, y + f[1] * s); g.lineTo(x + f[2] * s, y + f[3] * s); g.lineTo(x + f[4] * s, y + f[5] * s); g.lineTo(x + f[6] * s, y + f[7] * s); g.closePath(); g.fill(); }
  if (hp >= 2){
    for (const by of [0.26, 0.62]){
      g.fillStyle = '#8f8ab0'; g.fillRect(x, y + by * s, s, s * 0.11);
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x, y + by * s, s, s * 0.03);
      g.fillStyle = '#2a2640'; for (const bx of [0.18, 0.82]){ g.beginPath(); g.arc(x + bx * s, y + (by + 0.055) * s, s * 0.035, 0, Math.PI * 2); g.fill(); }
    }
  }
  if (cracked){
    g.strokeStyle = 'rgba(20,16,36,0.75)'; g.lineWidth = Math.max(1, s * 0.035); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x + s * 0.2, y + s * 0.12); g.lineTo(x + s * 0.42, y + s * 0.4); g.lineTo(x + s * 0.34, y + s * 0.58); g.lineTo(x + s * 0.55, y + s * 0.84);
    g.moveTo(x + s * 0.42, y + s * 0.4); g.lineTo(x + s * 0.72, y + s * 0.32); g.stroke();
  }
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = Math.max(1, s * 0.025); rr(g, x + s * 0.03, y + s * 0.03, s * 0.94, face - s * 0.06, r * 0.9); g.stroke();
}

// ---------- prisma (comodín): cara blanca con un arcoíris que gira (se dibuja en vivo) ----------
function drawPrism(g, x, y, s, t){
  const r = s * 0.24, face = s * 0.9, cx = x + s / 2, cy = y + face / 2;
  g.fillStyle = '#6b6394'; rr(g, x, y + s * 0.05, s, s * 0.95, r); g.fill();
  g.save(); rr(g, x, y, s, face, r); g.clip();
  g.fillStyle = '#fbf8ff'; g.fillRect(x, y, s, face);
  if (g.createConicGradient){
    const cg = g.createConicGradient(t * 1.6, cx, cy);
    PALETTE.forEach((p, i) => cg.addColorStop(i / PALETTE.length, rgba(p.hex, 0.85)));
    cg.addColorStop(1, rgba(PALETTE[0].hex, 0.85));
    g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, s * 0.7, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(cx, cy, s * 0.26, 0, Math.PI * 2); g.fill();
  g.restore();
  g.fillStyle = 'rgba(255,255,255,0.4)'; rr(g, x + s * 0.1, y + s * 0.06, s * 0.8, s * 0.2, s * 0.1); g.fill();
  // rombo facetado al centro
  const h = s * 0.2; g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx, cy - h); g.lineTo(cx + h * 0.8, cy); g.lineTo(cx, cy + h); g.lineTo(cx - h * 0.8, cy); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(40,30,80,0.35)'; g.lineWidth = Math.max(1, s * 0.03); g.stroke();
  g.beginPath(); g.moveTo(cx - h * 0.8, cy); g.lineTo(cx + h * 0.8, cy); g.stroke();
}

// ---------- caché de sprites (bloques y piedras no cambian entre fotogramas) ----------
const cache = new Map();
function sprite(kind, a, sizePx, skin, glyphs){
  const key = kind + a + ':' + sizePx + ':' + skin + ':' + (glyphs ? 1 : 0);
  let c = cache.get(key);
  if (!c){
    const pad = Math.ceil(sizePx * 0.3); // margen para el brillo neón
    c = document.createElement('canvas'); c.width = c.height = sizePx + pad * 2; c.pad = pad;
    const g = c.getContext('2d');
    if (kind === 'b') drawBlock(g, pad, pad, sizePx, a, skin, glyphs);
    else drawStone(g, pad, pad, sizePx, a === 2 ? 2 : 1, a === 'c');
    cache.set(key, c);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
  }
  return c;
}

// ---------- logo: FLICK con una letra por bloque ----------
function drawLogoTile(g, x, y, s, colorIdx, letter){
  classicBlock(g, x, y, s, PALETTE[colorIdx].hex, PALETTE[colorIdx].glyph, false);
  g.save();
  g.font = `${Math.round(s * 0.62)}px Bungee, Figtree, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = mix(PALETTE[colorIdx].hex, -0.5); g.fillText(letter, x + s / 2, y + s * 0.49 + s * 0.035);
  g.fillStyle = '#ffffff'; g.fillText(letter, x + s / 2, y + s * 0.49);
  g.restore();
}

// ---------- medalla de logro (círculo biselado con el color de un bloque) ----------
function drawMedal(g, cx, cy, R, colorIdx, locked, label){
  const hex = locked ? '#3a3360' : PALETTE[colorIdx % PALETTE.length].hex;
  g.fillStyle = mix(hex, -0.5); g.beginPath(); g.arc(cx, cy + R * 0.09, R, 0, Math.PI * 2); g.fill();
  const grd = g.createLinearGradient(0, cy - R, 0, cy + R); grd.addColorStop(0, mix(hex, 0.15)); grd.addColorStop(1, mix(hex, -0.12));
  g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.28)'; g.beginPath(); g.ellipse(cx, cy - R * 0.5, R * 0.62, R * 0.24, 0, 0, Math.PI * 2); g.fill();
  g.font = `${Math.round(R * 0.72)}px Bungee, Figtree, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = locked ? '#6d6696' : mix(hex, -0.55); g.fillText(label, cx, cy + R * 0.05);
}

window.FlickArt = { mix, rgba, rr, glyphPath, drawBlock, drawStone, drawPrism, sprite, drawLogoTile, drawMedal, clearCache: () => cache.clear() };
})();
