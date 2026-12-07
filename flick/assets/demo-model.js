(function (createModel) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) module.exports = createModel;
  else window.FlickWebDemo = createModel(window.FlickCore);
})(function (core) {
  'use strict';
  const { N, DIRS, STONE, entryOf } = core;

  const LIMIT = 12;
  const SEED = 4;
  const BORDER = 0.9;
  const THRESHOLD = 0.3;
  const inside = (value) => value >= 0 && value < N;

  function findTap(game, row, col) {
    if (!inside(row) || !inside(col) || game.get(row, col)) return null;
    let best = null;
    let distance = Infinity;
    for (const [side, lane] of game.validLaunches()) {
      const [r, c] = game.landing(side, lane);
      if (r !== row || c !== col) continue;
      const [entryRow, entryCol] = entryOf(side, lane);
      const travel = Math.abs(row - entryRow) + Math.abs(col - entryCol);
      if (travel < distance) {
        distance = travel;
        best = [side, lane];
      }
    }
    return best;
  }

  function aimMove(game, start, end, dragged, atPiece = false) {
    const [x, y] = end;
    const dx = x - start[0];
    const dy = y - start[1];
    let side;
    let lane;
    if (dragged) {
      if (atPiece || Math.hypot(dx, dy) < THRESHOLD) return null;
      if (Math.abs(dy) >= Math.abs(dx)) {
        side = dy > 0 ? 0 : 2;
        lane = Math.floor(x);
      } else {
        side = dx > 0 ? 3 : 1;
        lane = Math.floor(y);
      }
    } else if (inside(x) && inside(y)) {
      return findTap(game, Math.floor(y), Math.floor(x));
    } else if (inside(x) && y >= -BORDER && y < N + BORDER) {
      side = y < 0 ? 0 : 2;
      lane = Math.floor(x);
    } else if (inside(y) && x >= -BORDER && x < N + BORDER) {
      side = x < 0 ? 3 : 1;
      lane = Math.floor(y);
    }
    return inside(lane) && game.canLaunch(side, lane) ? [side, lane] : null;
  }

  function pieces(game) {
    const result = [];
    for (let i = 0; i < game.grid.length; i++) {
      if (game.grid[i]) result.push({
        id: game.ids[i], row: Math.floor(i / N), col: i % N, value: game.grid[i],
      });
    }
    return result;
  }

  function animation(before, result) {
    const byId = new Map(before.map(piece => [piece.id, piece]));
    const frames = [];
    const checkpoint = () => [...byId.values()];

    function entries(items, kind) {
      const from = checkpoint();
      for (const { id, side, from: entry, to, v } of items) {
        const [dr, dc] = DIRS[side];
        from.push({ id, row: entry[0] - dr, col: entry[1] - dc, value: v });
        byId.set(id, { id, row: to[0], col: to[1], value: v });
      }
      if (items.length) frames.push({ kind, from, to: checkpoint() });
    }

    function resolve(steps) {
      for (const step of steps) {
        const beforePop = checkpoint();
        const popped = new Set(step.cleared.map(({ id }) => id));
        for (const { id, hp } of step.stones) {
          if (hp <= 0) popped.add(id);
          else byId.set(id, { ...byId.get(id), value: STONE + hp });
        }
        for (const id of popped) byId.delete(id);
        const afterPop = checkpoint();
        frames.push({ kind: 'pop', from: beforePop, to: afterPop, popped });
        for (const { id, to: [row, col] } of step.moves) {
          byId.set(id, { ...byId.get(id), row, col });
        }
        if (step.moves.length) frames.push({ kind: 'move', from: afterPop, to: checkpoint() });
      }
    }

    entries([{ ...result, v: result.color + 1 }], 'move');
    resolve(result.steps);
    entries(result.stonesIn, 'wave');
    resolve(result.waveSteps || []);
    return frames;
  }

  function turn(game, side, lane) {
    if (game.over || game.launches >= LIMIT || !Number.isInteger(side) || side < 0 || side > 3 ||
        !Number.isInteger(lane) || !inside(lane) || !game.canLaunch(side, lane)) return null;
    const before = pieces(game);
    const result = game.launch(side, lane);
    const end = game.over ? 'blocked' : game.launches >= LIMIT ? 'limit' : null;
    return { result, end, frames: animation(before, result) };
  }

  return { LIMIT, SEED, BORDER, THRESHOLD, findTap, aimMove, pieces, turn };
});
