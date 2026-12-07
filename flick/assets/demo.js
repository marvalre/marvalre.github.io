(() => {
  'use strict';

  const C = window.FlickCore;
  const M = window.FlickWebDemo;
  const art = window.FlickArt;
  const query = name => document.querySelector(`[data-${name}]`);
  const lobby = query('game');
  const text = JSON.parse(query('demo-copy').dataset.demoCopy);
  const board = query('board');
  const ctx = board.getContext('2d');
  const queue = [...document.querySelectorAll('[data-piece]')];
  const stats = { score: query('score'), moves: query('moves'), wave: query('wave') };
  const status = query('status');
  const end = query('end');
  const swap = query('swap');
  const launchControl = query('launch');
  const select = query('lane');
  const access = query('access');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const pitch = 60;
  const margin = M.BORDER * pitch;
  const sideLength = C.N * pitch;
  const size = 2 * margin + sideLength;
  const fmt = new Intl.NumberFormat(document.documentElement.lang);
  const fillText = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => values[key]);
  const emit = (name, detail = {}) => window.dispatchEvent(new CustomEvent(`flick.webdemo.v1:${name}`, { detail }));
  let game;
  let aim = null;
  let busy = false;
  let ended = false;
  let keyboardLane = 3;
  let activeFrame = null;

  function pieceName(value) {
    if (!value) return text.empty;
    if (C.isStone(value)) return text.stone;
    return value === C.WILD ? text.prism : text.blocks[value - 1];
  }

  function tile(g, x, y, size, value) {
    if (C.isStone(value)) art.drawStone(g, x, y, size, value - C.STONE, false);
    else if (value === C.WILD) art.drawPrism(g, x, y, size, 0);
    else art.drawBlock(g, x, y, size, value - 1, 'classic', true);
  }

  function drawTile({ row, col, value }, alpha = 1, scale = 1) {
    const width = (pitch - 6) * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    tile(ctx, margin + (col + 0.5) * pitch - width / 2, margin + (row + 0.5) * pitch - width / 2, width, value);
    ctx.restore();
  }

  function arrows() {
    const active = aim?.move;
    const forecast = game.pressureInfo();
    for (let side = 0; side < C.SIDES.length; side++) {
      const [dr, dc] = C.DIRS[side];
      for (let lane = 0; lane < C.N; lane++) {
        const [row, col] = C.entryOf(side, lane);
        const x = margin + (col + 0.5 - dc * 0.93) * pitch;
        const y = margin + (row + 0.5 - dr * 0.93) * pitch;
        const chosen = active?.[0] === side && active?.[1] === lane;
        const allowed = !busy && !ended && game.canLaunch(side, lane);
        ctx.fillStyle = chosen ? '#3f3c59' : '#211b36';
        art.rr(ctx, x - 22, y - 22, 44, 44, 12);
        ctx.fill();
        const item = !busy && !ended && !forecast.paused
          ? forecast.lanes.findIndex(([s, l]) => s === side && l === lane) : -1;
        if (item >= 0 && forecast.items[item]) {
          tile(ctx, x - 10, y - 10, 20, forecast.items[item]);
          continue;
        }
        ctx.strokeStyle = chosen ? '#ffbf2a' : allowed ? '#c2b9dc' : '#514765';
        ctx.lineWidth = chosen ? 3.4 : 2.3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(x - dc * 3 + dr * 5, y - dr * 3 + dc * 5);
        ctx.lineTo(x + dc * 3, y + dr * 3);
        ctx.lineTo(x - dc * 3 - dr * 5, y - dr * 3 - dc * 5);
        ctx.stroke();
      }
    }
  }

  function draw() {
    const ratio = board.width / size;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const gradient = ctx.createLinearGradient(margin, margin, margin + sideLength, margin + sideLength);
    C.PALETTE.forEach(({ hex }, index) => gradient.addColorStop(index / (C.PALETTE.length - 1), hex));
    ctx.fillStyle = gradient;
    art.rr(ctx, margin - 3, margin - 3, sideLength + 6, sideLength + 6, 17);
    ctx.fill();
    ctx.fillStyle = '#100e1d';
    art.rr(ctx, margin, margin, sideLength, sideLength, 14);
    ctx.fill();
    for (let row = 0; row < C.N; row++) {
      for (let col = 0; col < C.N; col++) {
        ctx.fillStyle = '#221d37';
        art.rr(ctx, margin + col * pitch + 3, margin + row * pitch + 3, pitch - 6, pitch - 6, 11);
        ctx.fill();
      }
    }
    arrows();
    ctx.save();
    art.rr(ctx, margin, margin, sideLength, sideLength, 14);
    ctx.clip();
    if (activeFrame) {
      const { frame, progress, beforeById } = activeFrame;
      for (const piece of frame.to) {
        const start = beforeById.get(piece.id);
        drawTile({ ...piece,
          row: start.row + (piece.row - start.row) * progress,
          col: start.col + (piece.col - start.col) * progress,
        });
      }
      if (frame.kind === 'pop') {
        for (const piece of frame.from) {
          if (!frame.popped.has(piece.id)) continue;
          drawTile(piece, 1 - progress, 1 - progress * 0.38);
        }
      }
    } else {
      M.pieces(game).forEach(piece => drawTile(piece));
      if (aim?.move) {
        const [row, col] = game.landing(...aim.move);
        drawTile({ row, col, value: game.current() + 1 }, 0.55);
        ctx.strokeStyle = '#ffda7f';
        ctx.lineWidth = 3;
        art.rr(ctx, margin + col * pitch + 3, margin + row * pitch + 3, pitch - 6, pitch - 6, 11);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function resize() {
    const width = Math.max(1, Math.round(board.clientWidth * Math.min(window.devicePixelRatio || 1, 2.5)));
    if (board.width !== width) board.width = board.height = width;
    draw();
  }

  function refreshTextBoard() {
    const textBoard = query('board-text');
    const accessibleRow = index => Array.from({ length: C.N }, (_, col) => pieceName(game.get(index, col))).join(' · ');
    textBoard.replaceChildren(...Array.from({ length: C.N }, (_, row) => {
      const item = document.createElement('li');
      item.setAttribute('aria-label', fillText(text.rows, { n: row + 1 }));
      item.textContent = accessibleRow(row);
      return item;
    }));
    query('queue-text').textContent = queue.map((_, i) =>
      `${[text.current, text.next, text.later][i]} · ${pieceName(game.queue[i] + 1)}`).join(' / ');
  }

  function updateControls() {
    swap.disabled = launchControl.disabled = select.disabled = busy || ended;
    board.setAttribute('aria-disabled', String(ended));
  }

  function refresh() {
    const wave = game.pressureInfo();
    stats.score.textContent = fmt.format(game.score);
    stats.moves.textContent = `${game.launches} / ${M.LIMIT}`;
    stats.wave.textContent = wave.paused ? text.paused : fillText(text.after, { n: wave.left });
    queue.forEach((canvas, i) => {
      const g = canvas.getContext('2d');
      g.clearRect(0, 0, canvas.width, canvas.height);
      tile(g, 2, 2, canvas.width - 4, game.queue[i] + 1);
    });
    const chosen = select.value;
    select.replaceChildren(...(ended ? [] : game.validLaunches().map(([side, lane]) =>
      new Option(`${text.sides[side]} · ${lane + 1}`, `${side},${lane}`))));
    if ([...select.options].some(option => option.value === chosen)) select.value = chosen;
    if (access.open) refreshTextBoard();
    updateControls();
    draw();
  }

  function frameAnimation(frame) {
    const beforeById = new Map(frame.from.map(piece => [piece.id, piece]));
    const duration = frame.kind === 'pop' ? 145 : 160;
    return new Promise(resolve => {
      const start = performance.now();
      const tick = now => {
        const fraction = Math.min(1, (now - start) / duration);
        activeFrame = { beforeById, frame, progress: 1 - (1 - fraction) ** 2 };
        draw();
        if (fraction < 1) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
  }

  async function launch(side, lane) {
    if (busy || ended) return;
    const replay = M.turn(game, side, lane);
    if (!replay) {
      status.textContent = text.blocked;
      return;
    }
    aim = null; // La jugada puede venir del selector mientras sigue activo un puntero.
    busy = true;
    updateControls();
    if (game.launches === 1) emit('first_valid');
    if (!reduce.matches) {
      for (const frame of replay.frames) await frameAnimation(frame);
    }
    activeFrame = null;
    busy = false;
    ended = Boolean(replay.end);
    const points = fmt.format(replay.result.pts);
    const chain = replay.result.chainTotal;
    status.textContent = chain > 1 ? fillText(text.chain, { n: chain, points }) :
      chain ? fillText(text.pop, { points }) : text.noPop;
    refresh();
    if (ended) {
      query('reason').textContent = replay.end === 'limit' ? text.limit : text.noLanes;
      query('total').textContent = fillText(text.total, { points: fmt.format(game.score), moves: game.launches, chain: game.maxChain });
      end.hidden = false;
      end.focus();
      emit('end', { reason: replay.end, launches: game.launches });
    }
  }

  function reset(focus = false) {
    aim = null;
    game = new C.Game({ seed: M.SEED });
    ended = false;
    keyboardLane = 3;
    status.textContent = text.ready;
    end.hidden = true;
    lobby.hidden = false;
    refresh();
    resize();
    if (focus) board.focus();
    emit('opening');
  }

  function doSwap() {
    if (busy || ended || !game.swap()) return;
    status.textContent = text.swapped;
    refresh();
  }

  function findPoint(event) {
    const rect = board.getBoundingClientRect();
    return [(event.clientX - rect.x) * size / rect.width / pitch - M.BORDER,
      (event.clientY - rect.y) * size / rect.height / pitch - M.BORDER];
  }

  function atCurrent(event) {
    const rect = queue[0].getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom;
  }

  function aimAt(event) {
    const point = findPoint(event);
    const travel = Math.max(Math.abs(point[0] - aim.start[0]), Math.abs(point[1] - aim.start[1]));
    aim.dragged ||= travel >= M.THRESHOLD;
    aim.move = M.aimMove(game, aim.start, point, aim.dragged, atCurrent(event));
  }

  function cancelAim() {
    if (!aim) return;
    aim = null;
    status.textContent = text.cancel;
    draw();
  }

  board.addEventListener('pointerdown', event => {
    if (busy || ended || aim || event.button !== 0) return;
    aim = { id: event.pointerId, start: findPoint(event), dragged: false, move: null };
    board.setPointerCapture(event.pointerId);
    aimAt(event);
    draw();
  });
  board.addEventListener('pointermove', event => {
    if (aim?.id !== event.pointerId) return;
    aimAt(event);
    draw();
  });
  board.addEventListener('pointerup', event => {
    if (aim?.id !== event.pointerId) return;
    aimAt(event);
    const { move, dragged } = aim;
    aim = null;
    if (move) launch(...move);
    else {
      status.textContent = dragged ? text.cancel : text.blocked;
      draw();
    }
  });
  board.addEventListener('pointercancel', event => { if (aim?.id === event.pointerId) cancelAim(); });
  board.addEventListener('lostpointercapture', event => { if (aim?.id === event.pointerId) cancelAim(); });
  window.addEventListener('blur', cancelAim);
  board.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancelAim();
    if (busy || ended || aim) return;
    if (/^[1-7]$/.test(event.key)) {
      keyboardLane = Number(event.key) - 1;
      return;
    }
    const side = ['ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight'].indexOf(event.key);
    if (side !== -1) {
      event.preventDefault();
      launch(side, keyboardLane);
    }
  });
  launchControl.addEventListener('click', () => {
    if (select.value) launch(...select.value.split(',').map(Number));
  });
  swap.addEventListener('click', doSwap);
  access.addEventListener('toggle', () => { if (access.open) refreshTextBoard(); });
  query('retry').addEventListener('click', () => reset(true));
  document.querySelectorAll('[data-store-link]').forEach(link => {
    link.addEventListener('click', () => emit('store_click'));
  });

  reset();
  new ResizeObserver(resize).observe(board);
})();
