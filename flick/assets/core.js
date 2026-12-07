// FLICK — lógica de juego pura (sin DOM). Corre igual en el navegador y en Node (sim.js, pruebas).
// Tablero 7×7: se lanza un bloque desde cualquier borde; se desliza hasta chocar; 3+ del mismo color
// conectados explotan; lo que queda se reacomoda y puede encadenar más explosiones.
(function (root) {
'use strict';

const N = 7, CELLS = N * N, CENTER = 3;

// ---------- Paleta: ÚNICA fuente de verdad de los colores (lección 7 de ORBIT) ----------
// La interfaz, las skins, el logo y las capturas leen de aquí; nadie más guarda copias de estos hex.
// Elegida para daltonismo rojo-verde con un optimizador (test/palette.js simula protanopia, deuteranopia y
// tritanopia con las matrices de Machado 2009 y mide CIEDE2000): peor par con visión normal ΔE 38,8;
// protanopia 21,5; deuteranopia 17,4; tritanopia 17,7. La primera versión (azul + violeta) colapsaba a
// ΔE 0,5 con deuteranopia — prácticamente el mismo color para ~5% de los hombres.
// Además cada color lleva su propio glifo (forma) para no depender solo del color.
const PALETTE = [
  { id: 'coral', hex: '#ff4050', glyph: 'dot' },
  { id: 'sun',   hex: '#ffbf2a', glyph: 'tri' },
  { id: 'sky',   hex: '#199fff', glyph: 'square' },
  { id: 'mint',  hex: '#22f4cb', glyph: 'diamond' },
  { id: 'grape', hex: '#7b22ee', glyph: 'star' },
];

// ---------- Reglas (decididas con simulación: ver docs/INFORME-reglas.md) ----------
const RULES = {
  minMatch: 3,          // bloques del mismo color conectados (4 vecinos) que explotan
  gravity: 'launch',    // tras cada explosión todo se desliza hacia: 'launch' (dirección del lanzamiento), 'down', 'center' o 'none'
  stonesSlide: true,    // las piedras también se deslizan al reacomodar ("todo se inclina"): más cadenas, regla más simple
  queueSize: 3,         // bloque actual + 2 próximos visibles
  choices: 2,           // de cuántos bloques de la cola se puede elegir (2 = el actual o el siguiente, tocando para intercambiar)
  bag: true,            // colores repartidos por "bolsa" (cada color 2 veces por bolsa): sin rachas injustas
  rescue: 'ring',       // rescate con video: 'ring' vacía el borde exterior y quita todas las piedras
  prismAt: 4,           // un grupo de este tamaño o más regala un PRISMA (comodín) como próximo bloque (0 = sin prismas)
  pressurePausedInFever: true,
  usefulMinLanes: 3,    // con tantos bordes libres o menos, la garantía se apaga (peligro real)
  usefulCurrent: true,  // el bloque actual SIEMPRE puede caer junto a su color en algún carril (como Block Blast: nunca te toca algo imposible)
  waveForecast: true,   // la oleada anuncia QUÉ entra (color o piedra) además de por dónde, un lanzamiento antes
  waveExplodes: true,   // si lo que entra completa un grupo, explota (y sigue la cadena del lanzamiento): premio a quien lo preparó
  waveSpareLanes: 3,    // la oleada nunca te deja con menos de tantos bordes libres (antes 1: la oleada ya te había matado y solo faltaba tu último lanzamiento)
  waveSpares: true,     // una oleada NUNCA tapa el último borde libre: si pierdes, fue por TU lanzamiento (antes la oleada daba el golpe final en ~70% de las partidas)
};

// ---------- Dificultad: rampa con el número de lanzamientos ----------
const DIFFICULTY = {
  colors: [[0, 4], [15, 5]],           // [desde el lanzamiento, nº de colores] — 6 colores hacían un "muro" (todos morían ahí)
  stoneEvery: [3, 2, 0, 14],           // cada cuántos lanzamientos llega una oleada: 3 → 2 entre el lanzamiento 0 y el 14
  stoneCount: [2, 8, 0, 70],           // cuántos bloques trae cada oleada: 2 → 8 (arranque suave: antes 3 desde el principio; 14% de las partidas torpes acababan antes del lanz. 30)
  hardStone: [0, 0.5, 30, 200],        // de las piedras, cuántas son duras (2 golpes): 0 → 50%
  firstStones: 2,                      // la primera oleada llega tras este nº de lanzamientos
  startBlocks: 12,                     // el tablero empieza sembrado con estos bloques (sin grupos hechos): hay jugadas desde el primer lanzamiento
  stoneShare: [0.25, 0.7, 10, 200],    // de lo que entra en cada oleada, qué parte son piedras (el resto, bloques de color). Antes 30→95%:
                                       // al final más de la mitad del tablero eran piedras (Marcelo: "se ponen muchas piedras"); ahora ~30%
  help: [0.3, 0, 10, 40],              // prob. de repartir un color que ya tiene pareja en el tablero: 30% → 0 (la garantía de jugada útil hace el resto)
};

// ---------- Puntaje ----------
const SCORING = {
  block: 10,            // por bloque que explota
  big: 15,              // por cada bloque por encima de 3 en un mismo grupo
  stone: 25,            // por piedra rota (una dura cuenta al romperse del todo)
  crack: 8,             // por golpe a piedra dura que no la rompe aún
  chain: [1, 3, 5, 8, 12, 16], // multiplicador por paso de cadena: explosión directa x1, 1er rebote x3…
  comboStep: 0.5,       // cada lanzamiento seguido que explota suma +0,5 al multiplicador…
  comboCap: 4,          // …hasta x3 (1 + 4·0,5)
  feverMult: 2,         // puntos x2 durante FRENESÍ
  feverLaunches: 6,     // lanzamientos que dura
  meterPerChain: 17,    // llenado de la barra por cada paso de cadena por encima del primero
  meterPerBig: 4,       // por cada bloque extra (>3) en un grupo
  meterPerStone: 3,     // por piedra rota
  meterBase: 4,         // por cualquier explosión
  meterDecay: 4,        // se descarga un poco en cada lanzamiento sin explosión
};

const SIDES = ['N', 'E', 'S', 'W'];                 // borde por el que ENTRA el bloque
const DIRS = [[1, 0], [0, -1], [-1, 0], [0, 1]];    // hacia dónde viaja: N baja, E va a la izq., S sube, W va a la der.

const STONE = 20;                                    // valor de celda >= STONE: piedra con (v - STONE) golpes restantes
const WILD = 9;                                      // PRISMA (comodín): vale como cualquier color. En la cola se guarda como WILD - 1 = 8
const PRISM = WILD - 1;
const isColor = v => v > 0 && v < STONE;
const isStone = v => v >= STONE;
const idx = (r, c) => r * N + c;
const inb = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

function ramp(a, b, x0, x1, x){ if (x <= x0) return a; if (x >= x1) return b; return a + (b - a) * (x - x0) / (x1 - x0); }
function colorsAt(launches){ let n = DIFFICULTY.colors[0][1]; for (const [from, k] of DIFFICULTY.colors) if (launches >= from) n = k; return Math.min(n, PALETTE.length); }

function entryOf(side, lane){
  switch (side){ case 0: return [0, lane]; case 1: return [lane, N - 1]; case 2: return [N - 1, lane]; default: return [lane, 0]; }
}

// PRNG determinista (mulberry32): mismo estado → misma secuencia. El estado es un entero y viaja en el
// guardado de la partida, así "Continuar" y el reto diario reproducen exactamente los mismos bloques.
function nextRand(g){
  g.rs = (g.rs + 0x6D2B79F5) | 0;
  let t = g.rs;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function hashSeed(str){ let h = 2166136261; for (let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; }

function emptyStats(){
  return { base: 0, big: 0, stones: 0, chain: 0, combo: 0, fever: 0, // de dónde salen los puntos
           explosions: 0, chainSteps: 0, blocks: 0, stonesBroken: 0, stonesIn: 0, chainHist: [0,0,0,0,0,0,0,0], groupHist: [0,0,0,0,0,0,0,0] };
}

class Game {
  constructor(opts = {}){
    if (opts.snapshot){ this._restore(opts.snapshot); return; }
    this.rs = (opts.seed !== undefined ? opts.seed : (Math.random() * 4294967296)) | 0;
    this.grid = new Int8Array(CELLS);
    this.ids = new Int32Array(CELLS);
    this.nextId = 1;
    this.queue = []; this.bag = [];
    this.score = 0; this.launches = 0; this.combo = 0; this.maxCombo = 0; this.maxChain = 0;
    this.fever = { meter: 0, active: false, left: 0 }; this.feverCount = 0;
    this.pressure = { left: DIFFICULTY.firstStones, lanes: [], items: [] };
    this.over = false; this.rescued = false;
    this.stats = emptyStats();
    if (opts.board) this._seedBoard(opts.board);
    else if (DIFFICULTY.startBlocks > 0) for (let k = 0; k < DIFFICULTY.startBlocks; k++) this._dropIn(null, null);
    while (this.queue.length < RULES.queueSize) this.queue.push(this._drawColor());
    this._ensureUseful();
  }

  // ---------- azar ----------
  rand(){ return nextRand(this); }
  _drawColor(){
    const k = colorsAt(this.launches);
    const H = DIFFICULTY.help, help = ramp(H[0], H[1], H[2], H[3], this.launches);
    if (help > 0 && this.rand() < help){ const c = this._pairColor(k); if (c >= 0) return c; }
    if (!RULES.bag) return Math.floor(this.rand() * k);
    // La bolsa se rehace si se vacía o si cambió el nº de colores (la rampa añadió uno).
    if (!this.bag.length || this.bag.k !== k){
      const b = []; for (let c = 0; c < k; c++) b.push(c, c);
      for (let i = b.length - 1; i > 0; i--){ const j = Math.floor(this.rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
      this.bag = b; this.bag.k = k;
    }
    return this.bag.pop();
  }

  // Un color que ya forma pareja (dos juntos) con algún hueco al lado: el tercero puede hacerla explotar.
  _pairColor(k){
    const w = new Array(k).fill(0); let tot = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++){
      const i = idx(r, c), v = this.grid[i]; if (!isColor(v) || v > k || v === WILD) continue;
      const nb = [[r, c + 1], [r + 1, c]];
      for (const [rr, cc] of nb){
        if (!inb(rr, cc) || this.grid[idx(rr, cc)] !== v) continue;
        let open = false;
        for (const [ar, ac] of [[r, c], [rr, cc]]) for (const [dr, dc] of DIRS){ const x = ar + dr, y = ac + dc; if (inb(x, y) && this.grid[idx(x, y)] === 0) open = true; }
        if (open){ w[v - 1]++; tot++; }
      }
    }
    if (!tot) return -1;
    let x = this.rand() * tot;
    for (let c = 0; c < k; c++){ x -= w[c]; if (x < 0) return c; }
    return k - 1;
  }

  // ¿Este bloque de la cola (color 0.. o PRISM) puede caer JUNTO a su color (o a un prisma) en algún carril?
  _useful(q){
    const v = q === PRISM ? WILD : q + 1;
    for (let s = 0; s < 4; s++) for (let l = 0; l < N; l++){
      const to = this.landing(s, l); if (!to) continue;
      for (const [dr, dc] of DIRS){ const r = to[0] + dr, c = to[1] + dc; if (!inb(r, c)) continue; const w = this.grid[idx(r, c)];
        if (isColor(w) && (w === v || w === WILD || v === WILD)) return true; }
    }
    return false;
  }
  // Garantía de jugada útil (como Block Blast, que reparte piezas que caben): al empezar cada turno, si hay holgura,
  // el bloque actual puede juntarse con su color en al menos un lanzamiento; si no, se adelanta uno de la cola que
  // sí pueda (mismos bloques, otro orden; NUNCA se cambia el color). Con ≤ RULES.usefulMinLanes bordes libres no
  // ayuda: en peligro real se pierde por decisiones (reporte de Marcelo, 6 oct: con ayuda hasta el final casi no se perdía).
  _ensureUseful(){
    if (!RULES.usefulCurrent || this.over || !this.hasLaunch() || this.openLanes() <= RULES.usefulMinLanes || this._useful(this.queue[0])) return null;
    for (let j = 1; j < this.queue.length; j++) if (this._useful(this.queue[j])){ const [x] = this.queue.splice(j, 1); this.queue.unshift(x); return 'swap'; }
    return null;
  }

  // ---------- consultas ----------
  get(r, c){ return this.grid[idx(r, c)]; }
  current(){ return this.queue[0]; }
  canLaunch(side, lane){ const [r, c] = entryOf(side, lane); return this.grid[idx(r, c)] === 0; }
  // Casilla donde se detendría un bloque lanzado desde `side` por el carril `lane` (o null si está tapado).
  landing(side, lane){
    let [r, c] = entryOf(side, lane);
    if (this.grid[idx(r, c)]) return null;
    const [dr, dc] = DIRS[side];
    while (inb(r + dr, c + dc) && this.grid[idx(r + dr, c + dc)] === 0){ r += dr; c += dc; }
    return [r, c];
  }
  validLaunches(){
    const out = [];
    for (let s = 0; s < 4; s++) for (let l = 0; l < N; l++) if (this.canLaunch(s, l)) out.push([s, l]);
    return out;
  }
  hasLaunch(){ for (let s = 0; s < 4; s++) for (let l = 0; l < N; l++) if (this.canLaunch(s, l)) return true; return false; }
  openLanes(){ let n = 0; for (let s = 0; s < 4; s++) for (let l = 0; l < N; l++) if (this.canLaunch(s, l)) n++; return n; }
  filled(){ let n = 0; for (let i = 0; i < CELLS; i++) if (this.grid[i]) n++; return n; }
  stoneCount(){ let n = 0; for (let i = 0; i < CELLS; i++) if (isStone(this.grid[i])) n++; return n; }
  colorsNow(){ return colorsAt(this.launches); }
  comboMult(){ return 1 + Math.min(Math.max(this.combo - 1, 0), SCORING.comboCap) * SCORING.comboStep; }
  // Lanzamientos que faltan para la próxima tanda de piedras y cuántas serán (para el aviso del HUD).
  pressureInfo(){ return { left: this.pressure.left, count: this._stoneCount(), lanes: this.pressure.lanes.slice(), items: this.pressure.items.slice(), paused: RULES.pressurePausedInFever && this.fever.active }; }
  _stoneEvery(){ const D = DIFFICULTY.stoneEvery; return Math.max(1, Math.round(ramp(D[0], D[1], D[2], D[3], this.launches))); }
  _stoneCount(){ const D = DIFFICULTY.stoneCount; return Math.max(1, Math.round(ramp(D[0], D[1], D[2], D[3], this.launches))); }
  _hardProb(){ const D = DIFFICULTY.hardStone; return ramp(D[0], D[1], D[2], D[3], this.launches); }

  // Qué pasaría con este lanzamiento, SIN tocar la partida: la interfaz lo usa para mostrar, mientras se
  // arrastra, dónde cae el bloque y qué explotaría (anticipación antes de soltar).
  preview(side, lane, slot = 0){
    if (!this.canLaunch(side, lane)) return null;
    const g = this.clone();
    g._noPressure = true;
    return g.launch(side, lane, slot);
  }
  // Intercambia el bloque actual con el siguiente (el jugador toca el "próximo").
  swap(){ if (RULES.choices < 2 || this.over) return false; [this.queue[0], this.queue[1]] = [this.queue[1], this.queue[0]]; return true; }

  clone(){
    const g = Object.create(Game.prototype);
    g.rs = this.rs; g.grid = this.grid.slice(); g.ids = this.ids.slice(); g.nextId = this.nextId;
    g.queue = this.queue.slice(); g.bag = this.bag.slice(); g.bag.k = this.bag.k;
    g.score = this.score; g.launches = this.launches; g.combo = this.combo; g.maxCombo = this.maxCombo; g.maxChain = this.maxChain;
    g.fever = { meter: this.fever.meter, active: this.fever.active, left: this.fever.left }; g.feverCount = this.feverCount;
    g.pressure = { left: this.pressure.left, lanes: this.pressure.lanes.map(x => x.slice()), items: this.pressure.items.slice() };
    g.over = this.over; g.rescued = this.rescued;
    g.stats = JSON.parse(JSON.stringify(this.stats));
    return g;
  }

  // ---------- mecánica ----------
  // Desliza todo lo que se pueda mover en la dirección (dr,dc); devuelve los movimientos para animarlos.
  _slideAll(dr, dc, moves){
    const order = [];
    if (dr === 1) for (let r = N - 2; r >= 0; r--) for (let c = 0; c < N; c++) order.push(r, c);
    else if (dr === -1) for (let r = 1; r < N; r++) for (let c = 0; c < N; c++) order.push(r, c);
    else if (dc === 1) for (let c = N - 2; c >= 0; c--) for (let r = 0; r < N; r++) order.push(r, c);
    else for (let c = 1; c < N; c++) for (let r = 0; r < N; r++) order.push(r, c);
    for (let k = 0; k < order.length; k += 2) this._slideOne(order[k], order[k + 1], dr, dc, -1, moves);
  }
  // Mueve la celda (r,c) hacia (dr,dc) hasta chocar; `limit` (fila/columna) opcional para la gravedad al centro.
  _slideOne(r0, c0, dr, dc, limit, moves){
    const i0 = idx(r0, c0), v = this.grid[i0];
    if (!v || (isStone(v) && !RULES.stonesSlide)) return;
    let r = r0, c = c0;
    while (inb(r + dr, c + dc) && this.grid[idx(r + dr, c + dc)] === 0){
      if (limit >= 0 && (dr ? r === limit : c === limit)) break;
      r += dr; c += dc;
    }
    if (r === r0 && c === c0) return;
    const i1 = idx(r, c);
    this.grid[i1] = v; this.ids[i1] = this.ids[i0]; this.grid[i0] = 0; this.ids[i0] = 0;
    moves.push({ id: this.ids[i1], from: [r0, c0], to: [r, c], stone: isStone(v) });
  }
  _settle(side, moves){
    const mode = RULES.gravity;
    if (mode === 'none') return;
    if (mode === 'down'){ this._slideAll(1, 0, moves); return; }
    const [dr, dc] = DIRS[side];
    if (mode === 'launch'){ this._slideAll(dr, dc, moves); return; }
    // 'center': sobre el eje del lanzamiento, todo cae hacia la fila/columna central
    for (let d = 1; d <= CENTER; d++){
      for (let k = 0; k < N; k++){
        if (dr){ this._slideOne(CENTER - d, k, 1, 0, CENTER, moves); this._slideOne(CENTER + d, k, -1, 0, CENTER, moves); }
        else { this._slideOne(k, CENTER - d, 0, 1, CENTER, moves); this._slideOne(k, CENTER + d, 0, -1, CENTER, moves); }
      }
    }
  }
  // Grupos de 3+ del mismo color conectados por los 4 lados. Un PRISMA cuenta como cualquier color (puede
  // unirse a dos grupos distintos a la vez); tres prismas juntos también explotan.
  _groups(){
    const seenReal = new Uint8Array(CELLS), out = [], stack = [], stamp = new Int32Array(CELLS);
    let flood = 0, hasWild = false;
    for (let i = 0; i < CELLS; i++) if (this.grid[i] === WILD){ hasWild = true; break; }
    for (let i = 0; i < CELLS; i++){
      const v = this.grid[i];
      if (!isColor(v) || v === WILD || seenReal[i]) continue;
      flood++;
      const grp = []; stack.length = 0; stack.push(i); stamp[i] = flood; seenReal[i] = 1;
      while (stack.length){
        const j = stack.pop(); grp.push(j);
        const r = (j / N) | 0, c = j % N;
        for (let d = 0; d < 4; d++){
          const rr = r + DIRS[d][0], cc = c + DIRS[d][1];
          if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
          const k = rr * N + cc, w = this.grid[k];
          if (stamp[k] === flood || (w !== v && (!hasWild || w !== WILD))) continue;
          stamp[k] = flood; if (w === v) seenReal[k] = 1; stack.push(k);
        }
      }
      if (grp.length >= RULES.minMatch) out.push(grp);
    }
    if (hasWild){ // prismas sueltos: 3+ juntos explotan solos (si no están ya dentro de un grupo de color)
      const inColor = new Uint8Array(CELLS); for (const g of out) for (const i of g) inColor[i] = 1;
      const seenW = new Uint8Array(CELLS);
      for (let i = 0; i < CELLS; i++){
        if (this.grid[i] !== WILD || seenW[i]) continue;
        const grp = []; stack.length = 0; stack.push(i); seenW[i] = 1;
        while (stack.length){ const j = stack.pop(); grp.push(j); const r = (j / N) | 0, c = j % N;
          for (const [dr, dc] of DIRS){ const rr = r + dr, cc = c + dc; if (!inb(rr, cc)) continue; const k = idx(rr, cc); if (!seenW[k] && this.grid[k] === WILD){ seenW[k] = 1; stack.push(k); } } }
        if (grp.length >= RULES.minMatch && !inColor[grp[0]]) out.push(grp);
      }
    }
    return out;
  }
  _place(r, c, v){ const i = idx(r, c); this.grid[i] = v; this.ids[i] = this.nextId++; return this.ids[i]; }

  // Explosiones en cadena hasta que no quede grupo. `out` recibe los pasos (para animarlos); `step0` continúa
  // la numeración de una cadena anterior (una oleada que completa un grupo sigue la cadena del lanzamiento).
  _chain(side, res, comboM, step0, out){
    const S = SCORING, st = this.stats;
    let groups = this._groups(), step = step0;
    while (groups.length){
      step++;
      const cleared = [], hitSet = new Set(), inCleared = new Set();
      let big = 0, biggest = 0;
      for (const grp of groups){
        big += Math.max(0, grp.length - 3); biggest = Math.max(biggest, grp.length);
        if (st.groupHist) st.groupHist[Math.min(grp.length, 7)]++;
        for (const i of grp){
          if (inCleared.has(i)) continue; inCleared.add(i);
          cleared.push({ r: (i / N) | 0, c: i % N, color: this.grid[i] - 1, id: this.ids[i] });
          const r = (i / N) | 0, c = i % N;
          for (const [dr, dc] of DIRS){ const rr = r + dr, cc = c + dc; if (inb(rr, cc) && isStone(this.grid[idx(rr, cc)])) hitSet.add(idx(rr, cc)); }
        }
      }
      for (const cl of cleared){ const i = idx(cl.r, cl.c); this.grid[i] = 0; this.ids[i] = 0; }
      const stones = [];
      let broken = 0, cracked = 0;
      for (const i of hitSet){
        const hp = this.grid[i] - STONE - 1;
        stones.push({ r: (i / N) | 0, c: i % N, id: this.ids[i], hp });
        if (hp <= 0){ this.grid[i] = 0; this.ids[i] = 0; broken++; }
        else { this.grid[i] = STONE + hp; cracked++; }
      }
      const base = cleared.length * S.block + big * S.big + broken * S.stone + cracked * S.crack;
      const cm = S.chain[Math.min(step - 1, S.chain.length - 1)];
      const combo = comboM;
      const fm = this.fever.active ? S.feverMult : 1;
      const pts = Math.round(base * cm * combo * fm);
      st.base += cleared.length * S.block; st.big += big * S.big; st.stones += broken * S.stone + cracked * S.crack;
      st.chain += base * (cm - 1); st.combo += base * cm * (combo - 1); st.fever += base * cm * combo * (fm - 1);
      st.blocks += cleared.length; st.stonesBroken += broken; st.chainSteps++;
      const meter = S.meterBase + (step - 1) * S.meterPerChain + big * S.meterPerBig + broken * S.meterPerStone;
      res.meterGain += meter;
      const moves = [];
      this._settle(side, moves);
      out.push({ cleared, stones, moves, pts, mult: cm * combo * fm, chainMult: cm, big, biggest });
      if (RULES.prismAt && biggest >= RULES.prismAt) res.prism = true;
      res.pts += pts;
      groups = this._groups();
    }
    return step;
  }

  // Lanza el bloque actual. Devuelve todo lo ocurrido, paso a paso, para que la interfaz lo anime.
  launch(side, lane, slot = 0){
    if (this.over) return null;
    const to = this.landing(side, lane);
    if (!to) return null;
    if (slot > 0){ if (slot >= RULES.choices) return null; const [x] = this.queue.splice(slot, 1); this.queue.unshift(x); }
    const color = this.queue.shift();
    this.queue.push(this._drawColor());
    const id = this._place(to[0], to[1], color + 1);
    this.launches++;
    const res = { side, lane, color, id, from: entryOf(side, lane), to, steps: [], pts: 0, chain: 0, combo: 0,
                  feverStart: false, feverEnd: false, stonesIn: [], over: false, meterGain: 0 };
    // --- explosiones y cadena ---
    const S = SCORING, st = this.stats;
    // Si este lanzamiento explota, el combo pasa a combo+1: su multiplicador es 1 + min(combo, tope)·paso.
    const comboM = 1 + Math.min(this.combo, S.comboCap) * S.comboStep;
    res.comboM = comboM;
    const step = this._chain(side, res, comboM, 0, res.steps);
    res.chain = step;
    // Premio por grupo grande: el PRISMA entra como PRÓXIMO bloque (se puede usar ya, intercambiando).
    if (res.prism && this.queue[1] !== PRISM){ this.queue.splice(1, 0, PRISM); this.queue.length = RULES.queueSize; this.stats.prisms = (this.stats.prisms || 0) + 1; }
    // --- combo entre lanzamientos ---
    if (step > 0){
      this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
      st.explosions++; st.chainHist[Math.min(step, 7)]++;
      this.maxChain = Math.max(this.maxChain, step);
    } else this.combo = 0;
    res.combo = this.combo;
    this.score += res.pts;
    // --- FRENESÍ ---
    if (this.fever.active){
      this.fever.left--;
      if (this.fever.left <= 0){ this.fever.active = false; this.fever.meter = 0; res.feverEnd = true; }
    } else {
      this.fever.meter = step > 0 ? Math.min(100, this.fever.meter + res.meterGain) : Math.max(0, this.fever.meter - S.meterDecay);
      if (this.fever.meter >= 100){ this.fever.active = true; this.fever.left = S.feverLaunches; this.feverCount++; res.feverStart = true; }
    }
    // --- presión: piedras que entran solas ---
    if (!this._noPressure && !(RULES.pressurePausedInFever && this.fever.active && !res.feverStart)) this._tickPressure(res);
    // --- lo que entró con la oleada completa un grupo: explota como continuación de la cadena del lanzamiento
    // (el tablero sigue inclinado hacia donde lanzaste). Premio a quien preparó el tablero para lo anunciado.
    res.chainTotal = step;
    if (RULES.waveExplodes && res.stonesIn.length){
      const before = res.pts, hadPrism = !!res.prism;
      res.waveSteps = [];
      const total = this._chain(side, res, comboM, step, res.waveSteps);
      if (res.waveSteps.length){
        res.wavePts = res.pts - before; this.score += res.wavePts; res.chainTotal = total;
        this.maxChain = Math.max(this.maxChain, total);
        if (res.prism && !hadPrism && this.queue[1] !== PRISM){ this.queue.splice(1, 0, PRISM); this.queue.length = RULES.queueSize; this.stats.prisms = (this.stats.prisms || 0) + 1; }
      }
    }
    if (!this.hasLaunch()){ this.over = true; res.over = true; }
    else res.dealt = this._ensureUseful();
    return res;
  }

  // Mete un bloque por un carril (o uno al azar), como si lo lanzara el tablero. `preset` = valor de celda ya
  // anunciado (color+1 o STONE+golpes); sin él (tablero inicial) entra un color que NO forma grupo al caer.
  _dropIn(lane, preset){
    if (!lane || !this.canLaunch(lane[0], lane[1])){
      const v = this.validLaunches(); if (!v.length) return null;
      lane = v[Math.floor(this.rand() * v.length)];
    }
    const to = this.landing(lane[0], lane[1]), i = idx(to[0], to[1]);
    let v = Number.isInteger(preset) && preset > 0 ? preset : 0;
    if (v && isColor(v) && !RULES.waveExplodes){ this.grid[i] = v; const bad = this._groups().length > 0; this.grid[i] = 0; if (bad) v = 0; }
    if (!v){
      const k = colorsAt(this.launches), order = [];
      for (let c = 0; c < k; c++) order.push(c);
      for (let j = order.length - 1; j > 0; j--){ const x = Math.floor(this.rand() * (j + 1)); [order[j], order[x]] = [order[x], order[j]]; }
      for (const c of order){ this.grid[i] = c + 1; const bad = this._groups().length > 0; this.grid[i] = 0; if (!bad){ v = c + 1; break; } }
      // Caso raro (junto a un prisma que toca varios colores): TODOS los colores formarían grupo. Entra una
      // piedra en su lugar: el tablero inicial nunca regala explosiones.
      if (!v) v = STONE + 1;
    }
    const id = this._place(to[0], to[1], v), stone = isStone(v);
    return { id, side: lane[0], lane: lane[1], from: entryOf(lane[0], lane[1]), to, v, stone, hp: stone ? v - STONE : 0, color: stone ? -1 : v - 1 };
  }
  _groupAt(i0){
    const v = this.grid[i0]; if (!isColor(v)) return 0;
    const seen = new Set([i0]), st = [i0];
    while (st.length){ const j = st.pop(), r = (j / N) | 0, c = j % N;
      for (const [dr, dc] of DIRS){ const rr = r + dr, cc = c + dc; if (!inb(rr, cc)) continue; const k = idx(rr, cc); if (!seen.has(k) && this.grid[k] === v){ seen.add(k); st.push(k); } } }
    return seen.size;
  }
  _tickPressure(res){
    const P = this.pressure;
    P.left--;
    if (P.left === 1) this._announce();
    if (P.left > 0) return;
    if (!P.lanes.length) this._announce();
    for (let k = 0; k < P.lanes.length; k++){
      const got = this._dropIn(P.lanes[k], P.items[k]);
      if (!got) break;
      if (RULES.waveSpares && this.openLanes() < RULES.waveSpareLanes){ // esto te dejaría casi sin bordes: no entra (ni lo que falta de la oleada)
        const i = idx(got.to[0], got.to[1]); this.grid[i] = 0; this.ids[i] = 0; break;
      }
      res.stonesIn.push(got);
      if (got.stone) this.stats.stonesIn++;
    }
    P.lanes = []; P.items = [];
    P.left = this._stoneEvery();
    if (P.left === 1) this._announce();
  }
  // Decide por dónde y QUÉ entra en la próxima oleada; se anuncia un lanzamiento antes (RULES.waveForecast).
  _announce(){
    const P = this.pressure;
    P.lanes = this._pickStoneLanes(this._stoneCount());
    P.items = P.lanes.map(() => this._waveItem());
  }
  _waveItem(){
    const D = DIFFICULTY.stoneShare, share = ramp(D[0], D[1], D[2], D[3], this.launches);
    if (this.rand() < share) return STONE + (this.rand() < this._hardProb() ? 2 : 1);
    return Math.floor(this.rand() * colorsAt(this.launches)) + 1;
  }
  _pickStoneLanes(count){
    const v = this.validLaunches(), out = [];
    for (let k = 0; k < count && v.length; k++){ const j = Math.floor(this.rand() * v.length); out.push(v[j]); v.splice(j, 1); }
    return out;
  }

  // Rescate (video con recompensa, una vez por partida): vacía el borde exterior y quita todas las piedras.
  rescue(){
    if (this.rescued) return null;
    this.rescued = true; this.over = false;
    const removed = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++){
      const i = idx(r, c), v = this.grid[i];
      if (!v) continue;
      const edge = r === 0 || c === 0 || r === N - 1 || c === N - 1;
      if (isStone(v) || (RULES.rescue === 'ring' && edge)){ removed.push({ r, c, id: this.ids[i], v }); this.grid[i] = 0; this.ids[i] = 0; }
    }
    this.combo = 0;
    this.pressure.left = this._stoneEvery() + 2; this.pressure.lanes = []; this.pressure.items = [];
    this._ensureUseful();
    return removed;
  }

  // Tablero sembrado (reto diario): lista de { r, c, v } donde v es color (0..) o 's'/'S' piedra normal/dura.
  _seedBoard(cells){
    for (const { r, c, v } of cells) this._place(r, c, v === 's' ? STONE + 1 : v === 'S' ? STONE + 2 : v + 1);
  }

  // ---------- guardado ----------
  snapshot(){
    return { v: 1, rs: this.rs, grid: Array.from(this.grid), ids: Array.from(this.ids), nextId: this.nextId,
      queue: this.queue.slice(), bag: this.bag.slice(), bagK: this.bag.k || 0,
      score: this.score, launches: this.launches, combo: this.combo, maxCombo: this.maxCombo, maxChain: this.maxChain,
      fever: { ...this.fever }, feverCount: this.feverCount,
      pressure: { left: this.pressure.left, lanes: this.pressure.lanes.map(x => x.slice()), items: this.pressure.items.slice() },
      over: this.over, rescued: this.rescued, stats: this.stats };
  }
  _restore(s){
    this.rs = s.rs | 0; this.grid = Int8Array.from(s.grid); this.ids = Int32Array.from(s.ids); this.nextId = s.nextId;
    this.queue = s.queue.slice(); this.bag = s.bag.slice(); this.bag.k = s.bagK;
    this.score = s.score; this.launches = s.launches; this.combo = s.combo; this.maxCombo = s.maxCombo; this.maxChain = s.maxChain;
    this.fever = { meter: s.fever.meter, active: !!s.fever.active, left: s.fever.left }; this.feverCount = s.feverCount;
    this.pressure = { left: s.pressure.left, lanes: (s.pressure.lanes || []).map(x => x.slice()), items: [] };
    // guardados de antes del pronóstico (sin items): se decide ahora qué entra por esos carriles
    const it = s.pressure.items;
    this.pressure.items = Array.isArray(it) && it.length === this.pressure.lanes.length ? it.slice() : this.pressure.lanes.map(() => this._waveItem());
    this.over = !!s.over; this.rescued = !!s.rescued;
    // stats saneadas campo a campo (un guardado con stats rotas hacía fallar la primera explosión)
    const st = emptyStats();
    if (s.stats && typeof s.stats === 'object'){
      for (const k in st){
        if (Array.isArray(st[k])){ const a = s.stats[k]; if (Array.isArray(a) && a.length === st[k].length && a.every(Number.isFinite)) st[k] = a.slice(); }
        else if (Number.isFinite(s.stats[k])) st[k] = s.stats[k];
      }
      if (Number.isFinite(s.stats.prisms)) st.prisms = s.stats.prisms;
    }
    this.stats = st;
  }
}

// ---------- Reto del día ----------
// Mismo tablero, misma misión y mismos primeros bloques para todos (semilla = fecha). La misión rota
// por día (dos días seguidos nunca repiten tipo). Metas calibradas con el bot "decente" en 400 fechas
// (node sim.js --daily): cada tipo se cumple ~80% de los días. Ver docs/INFORME-reglas.md.
const DAILY = {
  types: ['stones', 'score', 'blocks', 'chain', 'prisms', 'combo'],
  missions: {                          // meta y lanzamientos contados de cada tipo (recalibradas el 23 sep con la garantía de jugada útil y menos piedras)
    stones: { goal: 5, moves: 25 },    // rompe 5 piedras
    score:  { goal: 1100, moves: 25 }, // consigue 1.100 puntos
    blocks: { goal: 52, moves: 26 },   // explota 52 bloques
    chain:  { goal: 2, moves: 8 },     // haz una cadena (explosión que provoca otra)
    prisms: { goal: 2, moves: 45 },    // gana 2 prismas (grupos de 4+)
    combo:  { goal: 3, moves: 48 },    // 3 lanzamientos seguidos que explotan
  },
  extraStones: { stones: 5 },          // el reto de piedras arranca con más piedras sembradas
};
function dayNumber(dateStr){ return Math.floor(Date.parse(dateStr + 'T00:00:00Z') / 86400000); }
function dailySetup(dateStr){
  const seed = hashSeed('flick-daily-' + dateStr);
  const n = DAILY.types.length, d = dayNumber(dateStr);
  const type = DAILY.types[((d % n) + n) % n];
  const g = new Game({ seed });
  for (let k = 0; k < (DAILY.extraStones[type] || 0); k++) g._dropIn(null, 'stone', 1);
  const board = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++){
    const v = g.grid[idx(r, c)];
    if (v) board.push({ r, c, v: isStone(v) ? (v === STONE + 2 ? 'S' : 's') : v - 1 });
  }
  const M = DAILY.missions[type];
  return { date: dateStr, seed: hashSeed('flick-play-' + dateStr), type, goal: M.goal, moves: M.moves, board };
}
// Progreso de la misión tras un lanzamiento (la interfaz y el simulador usan la misma cuenta).
function missionProgress(m, g, res){
  switch (m.type){
    case 'stones': for (const st of res.steps.concat(res.waveSteps || [])) for (const x of st.stones) if (x.hp <= 0) m.progress++; break;
    case 'score': m.progress = g.score; break;
    case 'blocks': for (const st of res.steps.concat(res.waveSteps || [])) m.progress += st.cleared.length; break;
    case 'chain': m.progress = Math.max(m.progress, res.chainTotal || res.chain); break;
    case 'prisms': if (res.prism) m.progress++; break;
    case 'combo': m.progress = Math.max(m.progress, g.combo); break;
  }
  return m.progress >= m.goal;
}

// Valida un guardado ANTES de restaurarlo (lección 6 de ORBIT): cualquier campo raro → no se ofrece "Continuar".
function validSnapshot(s){
  try {
    if (!s || s.v !== 1) return false;
    if (!Array.isArray(s.grid) || s.grid.length !== CELLS || !Array.isArray(s.ids) || s.ids.length !== CELLS) return false;
    for (const v of s.grid) if (!Number.isInteger(v) || v < 0 || (v > PALETTE.length && v !== WILD && v !== STONE + 1 && v !== STONE + 2)) return false;
    for (const v of s.ids) if (!Number.isInteger(v) || v < 0 || v > 0x7fffffff) return false;
    if (!Array.isArray(s.queue) || s.queue.length !== RULES.queueSize) return false;
    for (const q of s.queue) if (!Number.isInteger(q) || q < 0 || (q >= PALETTE.length && q !== PRISM)) return false;
    if (!Array.isArray(s.bag) || s.bag.some(q => !Number.isInteger(q) || q < 0 || q >= PALETTE.length)) return false;
    const isCount = v => Number.isSafeInteger(v) && v >= 0;
    for (const k of ['score', 'launches', 'combo', 'maxCombo', 'maxChain', 'feverCount']) if (!isCount(s[k])) return false;
    // Los IDs se restauran en Int32Array; el próximo debe ser representable y no reutilizar ninguno.
    if (!isCount(s.nextId) || s.nextId > 0x7fffffff || s.nextId <= Math.max(...s.ids)) return false;
    // El estado del generador es un entero CON signo, no un contador.
    if (!Number.isInteger(s.rs) || s.rs < -0x80000000 || s.rs > 0x7fffffff) return false;
    if (!s.fever || !Number.isFinite(s.fever.meter) || s.fever.meter < 0 || s.fever.meter > 100 || !isCount(s.fever.left)) return false;
    if (!s.pressure || !isCount(s.pressure.left)) return false;
    const okLane = l => Array.isArray(l) && l.length === 2 && Number.isInteger(l[0]) && l[0] >= 0 && l[0] < 4 && Number.isInteger(l[1]) && l[1] >= 0 && l[1] < N;
    if (s.pressure.lanes && (!Array.isArray(s.pressure.lanes) || !s.pressure.lanes.every(okLane))) return false;
    const okItem = v => Number.isInteger(v) && ((v >= 1 && v <= PALETTE.length) || v === STONE + 1 || v === STONE + 2);
    if (s.pressure.items !== undefined && (!Array.isArray(s.pressure.items) || !s.pressure.items.every(okItem))) return false;
    const seenIds = new Set();
    for (let i = 0; i < CELLS; i++) if (s.grid[i]){ if (!s.ids[i] || seenIds.has(s.ids[i])) return false; seenIds.add(s.ids[i]); }
    if (s.over) return false;
    return true;
  } catch (e){ return false; }
}

const api = { N, CELLS, PALETTE, RULES, DIFFICULTY, SCORING, SIDES, DIRS, STONE, WILD, PRISM, Game, isColor, isStone, entryOf, colorsAt,
              validSnapshot, hashSeed, ramp, DAILY, dailySetup, missionProgress, dayNumber };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FlickCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
