/* SNEAK – game rules. Pure and deterministic: no DOM, no randomness, no clocks.
 *
 * One turn = the player acts, then every guard acts.
 *
 * A level is a floor plan:
 *   plan       one character per tile. Each letter is a room, '.' is outside the building.
 *              Walls appear by themselves between different rooms and around the building.
 *   open       edges where such a wall is removed (open-plan rooms)
 *   walls      extra walls inside a room
 *   doors      { '+': [...], R: [...], B: [...], Z: [...], K: [...] }
 *              + plain   R/B need a matching key   Z electric   K needs a keycard
 *              Doors are automatic: they open to let someone through and close behind,
 *              so nobody ever sees through one. An edge with no wall is an open passage.
 *   A guard who loses the thief runs on down a way with only one way on (up to 12 steps),
 *   and gives up at the first choice of ways or a dead end.
 *   safeFront  'd' or 'r': the side of the safe with its door; it opens only from the tile there (default: below it, else to its right)
 *   items      { E, X, $, P, r, b, g } -> "x,y" or a list of them
 *              entrances (every one is also an exit, and you choose which to come in by), emergency exits, safe, power panel, keys, pistol
 *   furniture  "type x,y" – plant, fridge, wardrobe, bookshelf: block walking and sight
 *   guards     [{ at: [x, y], dir, path, route, spin, card }]
 *              route: waypoints [[x, y], ...] he walks between by the shortest way; back the same
 *                     way at the end, unless the last waypoint is his own start (then a loop)
 *
 * Edges are written "v3:0-4" (vertical line on the left of column 3, rows 0..4)
 * or "h2:1-5" (horizontal line on top of row 2, columns 1..5).
 * Inside the engine a tile is '.', '#' (outside), 'C' (tall), 'F' (low furniture) or an item.
 */
(function (root) {
  'use strict';

  const DIRS = { u: [0, -1], r: [1, 0], d: [0, 1], l: [-1, 0] };
  const ORDER = ['u', 'r', 'd', 'l']; // fixed tie-break order
    const TALL = ['plant', 'fridge', 'wardrobe', 'bookshelf']; // all furniture should hide you
  /* Edge ids: vertical edges first (h rows of w+1), then horizontal (h+1 rows of w). */
  function edgeId(L, x, y, dir) {
    if (dir === 'l' || dir === 'r') return y * (L.w + 1) + x + (dir === 'r' ? 1 : 0);
    return L.h * (L.w + 1) + (y + (dir === 'd' ? 1 : 0)) * L.w + x;
  }

  function parseEdges(L, spec, type) {
    const m = /^([vh])(\d+):(\d+)(?:-(\d+))?$/.exec(spec);
    if (!m) throw new Error('Bad edge "' + spec + '" in ' + L.def.name);
    const line = Number(m[2]), from = Number(m[3]), to = Number(m[4] ?? m[3]);
    for (let i = from; i <= to; i++) {
      const id = m[1] === 'v' ? edgeId(L, line, i, 'l') : edgeId(L, i, line, 'u');
      L.edges[id] = type;
    }
  }

  function parseFurniture(spec) {
    const m = /^(\w+) (\d+),(\d+)(?: (\d+)x(\d+))?$/.exec(spec);
    if (!m) throw new Error('Bad furniture "' + spec + '"');
    return { type: m[1], x: +m[2], y: +m[3], w: +(m[4] || 1), h: +(m[5] || 1), tall: TALL.includes(m[1]) };
  }

  function parseLevel(def) {
    const h = def.plan.length;
    const w = Math.max(...def.plan.map((row) => row.length));
    const rooms = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = def.plan[y][x] || '.';
        rooms.push(ch === '.' || ch === ' ' ? null : ch);
      }
    }
    const cells = rooms.map((r) => (r ? '.' : '#'));
    const put = (x, y, ch) => {
      const i = y * w + x;
      if (x >= w || y >= h || cells[i] !== '.') throw new Error(`${def.name}: cannot place ${ch} at ${x},${y}`);
      cells[i] = ch;
    };
    const entrances = []; // every entrance is also an exit; the player picks which one to come in by
    for (const [ch, value] of Object.entries(def.items || {})) {
      for (const spec of [].concat(value)) {
        const [x, y] = spec.split(',').map(Number);
        put(x, y, ch);
        if (ch === 'E') entrances.push([x, y]);
      }
    }
    if (!entrances.length) throw new Error('Level ' + def.name + ' has no entrance');
    const start = entrances[0];
    const furniture = (def.furniture || []).map(parseFurniture);
    for (const f of furniture) {
      for (let y = f.y; y < f.y + f.h; y++) {
        for (let x = f.x; x < f.x + f.w; x++) put(x, y, f.tall ? 'C' : 'F');
      }
    }
    const guards = (def.guards || []).map((cfg, i) => makeGuard(String(i + 1), cfg.at[0], cfg.at[1], cfg));

    const L = { def, w, h, cells, rooms, start, entrances, guards, furniture, edges: new Array(h * (w + 1) + (h + 1) * w).fill('') };
    const room = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? null : rooms[y * w + x]);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x <= w; x++) if (room(x - 1, y) !== room(x, y)) L.edges[edgeId(L, x, y, 'l')] = '#';
    }
    for (let y = 0; y <= h; y++) {
      for (let x = 0; x < w; x++) if (room(x, y - 1) !== room(x, y)) L.edges[edgeId(L, x, y, 'u')] = '#';
    }
    // the safe has a front, and it opens only from the tile in front of it: `safeFront` in the level, else the visible side with open floor
    const si = cells.indexOf('$');
    if (si >= 0) {
      L.safe = [si % w, Math.floor(si / w)];
    }
    for (const spec of def.open || []) parseEdges(L, spec, '');
    for (const spec of def.walls || []) parseEdges(L, spec, '#');
    for (const [type, list] of Object.entries(def.doors || {})) for (const spec of list) parseEdges(L, spec, type);
    if (L.safe) {
      const [sx, sy] = L.safe;
      const open = (d) => L.edges[edgeId(L, sx, sy, d)] !== '#' && !['#', 'C'].includes(cellAt(L, sx + DIRS[d][0], sy + DIRS[d][1]));
      L.safeFront = def.safeFront || (!open('d') && open('r') ? 'r' : 'd');
    }
    return L;
  }

  function makeGuard(id, x, y, cfg) {
    // path "r5 d3" = waypoints relative to the previous one; the start is waypoint 0.
    const route = [];
    if (cfg.route) {
      route.push([x, y], ...cfg.route.map((p) => p.slice()));
    } else if (cfg.path) {
      let cx = x, cy = y;
      route.push([cx, cy]);
      for (const step of cfg.path.trim().split(/\s+/)) {
        const [dx, dy] = DIRS[step[0]];
        const n = Number(step.slice(1));
        cx += dx * n;
        cy += dy * n;
        route.push([cx, cy]);
      }
    }
    // The round: if it ends back on the start it is a loop. Otherwise the guard walks it to
    // the end and back the same way (start, A, B, A, start, ...).
    const last = route[route.length - 1];
    if (route.length > 2 && last[0] === x && last[1] === y) route.pop();
    else if (route.length > 2) route.push(...route.slice(1, -1).reverse());
    return {
      id, x, y,
      dir: cfg.dir || 'd',
      route: route.length > 1 ? route : null,
      spin: cfg.spin || null,
      card: !!cfg.card,
      wp: route.length > 1 ? 1 : 0,
      si: 0,
      mode: 'idle',     // idle | alert | return
      seen: null,       // last tile where the player was seen
      watching: false,  // had the player in view at the last look
      lead: null,       // the tile he saw the player slip into from there
      home: null,       // where the chase started
      run: 0,           // steps he went on past the last known tile, down a one-way way
      alive: true,
    };
  }

  /* `from` is the number of the entrance he comes in by (the first one if not given) */
  function initialState(level, from = 0) {
    const at = level.entrances[from] || level.start;
    const s = {
      x: at[0], y: at[1], face: 'u',
      loot: false, gun: false, ammo: 0, card: false, power: true,
      keys: '',          // collected key letters
      opened: [],        // cell indexes of doors that are now open
      taken: [],         // cell indexes of picked-up items
      drops: [],         // cell indexes of dropped keycards
      guards: level.guards.map((g) => ({ ...g })),
      turns: 0, started: false, spotted: 0, status: 'play', // play | won | caught
    };
    detect(level, s, 'guards', []);
    return s;
  }

  function cloneState(s) {
    return {
      ...s,
      opened: s.opened.slice(),
      taken: s.taken.slice(),
      drops: s.drops.slice(),
      guards: s.guards.map((g) => ({ ...g })),
    };
  }

  const inside = (L, x, y) => x >= 0 && y >= 0 && x < L.w && y < L.h;
  const cellAt = (L, x, y) => (inside(L, x, y) ? L.cells[y * L.w + x] : '#');

  /* What sits on the side `dir` of tile (x,y): '' nothing, '#' wall, or a door letter. */
  const edgeAt = (L, x, y, dir) => L.edges[edgeId(L, x, y, dir)];

  /* Can this edge be walked through without a key? s.opened lists unlocked doors. */
  function isEdgeOpen(L, s, id) {
    const type = L.edges[id];
    if (type === '' || type === '+') return true;
    if (type === '#') return false;
    if (type === 'Z' && !s.power) return true;
    return s.opened.includes(id);
  }

  // only a passage with neither wall nor door lets bullets through
  const clear = (L, x, y, dir) => L.edges[edgeId(L, x, y, dir)] === '';

  function opaque(L, x, y) {
    const c = cellAt(L, x, y);
    return c === '#' || c === 'C' || c === '$';
  }

  // nothing and nobody can stand on these
  const blocked = (c) => c === '#' || c === 'C' || c === 'F';

  /* ---------- line of sight ----------
   * Geometry on the floor plan: walls and doors are thin strips on the tile edges,
   * tall furniture and the safe fill their tile. A tile counts as seen only if the eye (the middle
   * of the guard's tile) reaches its middle AND most of it: at least 3 of 4 points
   * around the middle. So a tile that is mostly in the shadow of a corner is hidden.
   * A tile that the look to a seen tile passes over is seen too, so a view has no holes.
   * Nothing that blocks sight ever moves, so each view is worked out once per level. */
  const WALL_HALF = 0.02;
  const CELL_INSET = 0.08;
  const SPREAD = 0.3;

  /* Does the segment from (x0,y0) to (x1,y1) touch the rectangle? */
  function hits(x0, y0, x1, y1, r) {
    let near = 0, far = 1;
    for (const [from, delta, lo, hi] of [[x0, x1 - x0, r[0], r[2]], [y0, y1 - y0, r[1], r[3]]]) {
      if (delta === 0) {
        if (from < lo || from > hi) return false;
        continue;
      }
      const a = (lo - from) / delta, b = (hi - from) / delta;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
      if (near > far) return false;
    }
    return true;
  }

  function blockers(L) {
    if (L.blockers) return L.blockers;
    const list = [];
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        if (L.cells[y * L.w + x] === 'C' || L.cells[y * L.w + x] === '$') list.push([x + CELL_INSET, y + CELL_INSET, x + 1 - CELL_INSET, y + 1 - CELL_INSET]);
      }
    }
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x <= L.w; x++) {
        if (L.edges[edgeId(L, x, y, 'l')]) list.push([x - WALL_HALF, y, x + WALL_HALF, y + 1]);
      }
    }
    for (let y = 0; y <= L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        if (L.edges[edgeId(L, x, y, 'u')]) list.push([x, y - WALL_HALF, x + 1, y + WALL_HALF]);
      }
    }
    L.blockers = list;
    return list;
  }

  /* Everything visible from one tile, worked out once per level. */
  function viewFrom(L, x0, y0) {
    const n = L.w * L.h;
    const eye = y0 * L.w + x0;
    if (!L.los) L.los = new Array(n);
    if (L.los[eye]) return L.los[eye];
    const view = new Uint8Array(n);
    const ex = x0 + 0.5, ey = y0 + 0.5;
    const reach = (px, py) => !blockers(L).some((r) => hits(ex, ey, px, py, r));
    for (let y1 = 0; y1 < L.h; y1++) {
      for (let x1 = 0; x1 < L.w; x1++) {
        if (!inside(L, x1, y1) || !reach(x1 + 0.5, y1 + 0.5)) continue;
        let points = 0;
        for (const dx of [-SPREAD, SPREAD]) {
          for (const dy of [-SPREAD, SPREAD]) points += reach(x1 + 0.5 + dx, y1 + 0.5 + dy) ? 1 : 0;
        }
        if (points < 3) continue;
        // No gaps: whatever the look to this tile passes over is seen as well
        // (not counting a mere clip of a corner).
        const steps = 8 * (Math.abs(x1 - x0) + Math.abs(y1 - y0));
        for (let k = 1; k <= steps; k++) {
          const px = ex + ((x1 - x0) * k) / steps, py = ey + ((y1 - y0) * k) / steps;
          const fx = px % 1, fy = py % 1;
          if (fx > 0.1 && fx < 0.9 && fy > 0.1 && fy < 0.9) view[Math.floor(py) * L.w + Math.floor(px)] = 1;
        }
        view[y1 * L.w + x1] = 1;
      }
    }
    L.los[eye] = view;
    return view;
  }

  const lineClear = (L, x0, y0, x1, y1) => viewFrom(L, x0, y0)[y1 * L.w + x1] === 1;

  /* Is tile (tx,ty) seen by a guard at (g.x,g.y) facing dir?
   * He sees everything level with him or ahead of him that has a clear line of sight:
   * no range limit, only walls, closed doors and tall furniture hide. */
  function sees(L, s, g, tx, ty, dir = g.dir) {
    const [fx, fy] = DIRS[dir];
    const dx = tx - g.x, dy = ty - g.y;
    const forward = dx * fx + dy * fy;
    if (forward < 0 || (dx === 0 && dy === 0)) return false;
    return lineClear(L, g.x, g.y, tx, ty);
  }

  function dirToward(g, tx, ty) {
    const dx = tx - g.x, dy = ty - g.y;
    const horizontal = dx > 0 ? 'r' : 'l';
    const vertical = dy > 0 ? 'd' : 'u';
    if (Math.abs(dx) > Math.abs(dy)) return horizontal;
    if (Math.abs(dy) > Math.abs(dx)) return vertical;
    return g.dir === horizontal || g.dir === vertical ? g.dir : horizontal;
  }

  function alertGuard(s, g, phase, events) {
    if (g.mode === 'alert') return false;
    if (g.mode === 'idle') g.home = [g.x, g.y, g.dir];
    g.mode = 'alert';
    s.spotted++;
    events.push({ type: 'spot', id: g.id });
    return true;
  }

  function track(s, g) {
    g.seen = [s.x, s.y];
    g.watching = true;
    g.lead = null;
    g.run = 0;
    g.dir = dirToward(g, s.x, s.y);
  }

  /* A guard is alerted only by what he sees himself; guards do not tell each other. */
  function detect(L, s, phase, events) {
    for (const g of s.guards) {
      if (g.alive && sees(L, s, g, s.x, s.y)) {
        alertGuard(s, g, phase, events);
        track(s, g);
      } else if (g.alive && g.watching) {
        // The player just left his view. If that was one step on from where he was
        // last seen, the guard saw which way it went.
        g.watching = false;
        const oneStep = Math.abs(s.x - g.seen[0]) + Math.abs(s.y - g.seen[1]) === 1;
        if (phase === 'player' && oneStep) g.lead = [s.x, s.y];
      }
    }
  }

  /* Can this guard walk from (x,y) one tile in direction d? */
  function guardCanStep(L, s, g, x, y, d) {
    const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
    const c = cellAt(L, nx, ny);
    if (blocked(c) || c === '$' || c === 'P') return false;
    const id = edgeId(L, x, y, d);
    if (isEdgeOpen(L, s, id)) return true;
    const type = L.edges[id];
    return type === 'K' && g.card;
  }

  // a guard without a round, at his post: the others walk round him
  const standing = (g) => g.alive && g.mode === 'idle' && !g.route;
  const guardOn = (s, g, x, y) => s.guards.find((o) => o !== g && o.alive && o.x === x && o.y === y);

  /* First step of a shortest way that keeps off the `avoid` tiles. Ties: a free tile,
   * then keep facing, else up, right, down, left. */
  function pathStep(L, s, g, tx, ty, avoid) {
    if (g.x === tx && g.y === ty) return null;
    if (avoid.includes(ty * L.w + tx)) return undefined;
    const dist = new Int16Array(L.w * L.h).fill(-1);
    const queue = [ty * L.w + tx];
    dist[queue[0]] = 0;
    const goal = g.y * L.w + g.x;
    for (let head = 0; head < queue.length && dist[goal] < 0; head++) {
      const at = queue[head];
      const ax = at % L.w, ay = (at - ax) / L.w;
      for (const d of ORDER) {
        const nx = ax + DIRS[d][0], ny = ay + DIRS[d][1];
        if (!inside(L, nx, ny)) continue;
        const n = ny * L.w + nx;
        // the search runs from the target outwards, so test the step back towards (ax,ay)
        const back = ORDER[(ORDER.indexOf(d) + 2) % 4];
        if (dist[n] >= 0 || avoid.includes(n) || (n !== goal && cellAt(L, nx, ny) === '$') || !guardCanStep(L, s, g, nx, ny, back)) continue;
        dist[n] = dist[at] + 1;
        queue.push(n);
      }
    }
    if (dist[goal] < 0) return undefined; // unreachable
    let held = null;
    for (const d of [g.dir, ...ORDER.filter((o) => o !== g.dir)]) {
      const nx = g.x + DIRS[d][0], ny = g.y + DIRS[d][1];
      if (!inside(L, nx, ny) || dist[ny * L.w + nx] !== dist[goal] - 1) continue;
      if (!guardCanStep(L, s, g, g.x, g.y, d)) continue;
      const step = { d, x: nx, y: ny };
      if (!guardOn(s, g, nx, ny)) return step;
      held = held || step;
    }
    return held;
  }

  /* Where a moving guard is heading right now. */
  function heading(g) {
    if (g.mode === 'return') return g.home;
    if (g.mode === 'alert') return g.lead && g.x === g.seen[0] && g.y === g.seen[1] ? g.lead : g.seen;
    const here = g.x === g.route[g.wp][0] && g.y === g.route[g.wp][1];
    return g.route[here ? (g.wp + 1) % g.route.length : g.wp];
  }

  /* The step a guard takes towards (tx,ty): null = a colleague is in the way,
   * undefined = no way there. Two guards coming at each other squeeze past (step.pass):
   * giving way could go on for ever. */
  function nextStep(L, s, g, tx, ty) {
    // whoever stands at his post is not going to move: plan the whole way round him
    const posts = s.guards.filter((o) => o !== g && standing(o)).map((o) => o.y * L.w + o.x);
    let step = pathStep(L, s, g, tx, ty, posts);
    if (step === undefined && posts.length) step = pathStep(L, s, g, tx, ty, []);
    if (!step) return step;
    const other = guardOn(s, g, step.x, step.y);
    if (!other) return step;
    if (standing(other)) return undefined; // no way round him
    const [hx, hy] = heading(other);
    const wants = pathStep(L, s, other, hx, hy, []);
    return wants && wants.x === g.x && wants.y === g.y ? { ...step, pass: other } : null;
  }

  function moveGuard(L, s, g, step, events, passed) {
    if (step.pass) {
      // the colleague takes the tile just left; that was his move
      const o = step.pass;
      o.x = g.x;
      o.y = g.y;
      o.dir = ORDER[(ORDER.indexOf(step.d) + 2) % 4];
      passed.add(o.id);
    }
    // a guard with the keycard unlocks card doors
    const id = edgeId(L, g.x, g.y, step.d);
    if (!isEdgeOpen(L, s, id)) openEdge(s, id);
    g.x = step.x;
    g.y = step.y;
    g.dir = step.d;
    if (g.x === s.x && g.y === s.y) {
      s.status = 'caught';
      events.push({ type: 'caught', id: g.id });
    }
  }

  function openEdge(s, id) {
    s.opened.push(id);
    s.opened.sort((a, b) => a - b);
  }

  function guardTurn(L, s, g, events, passed) {
    if (g.mode === 'alert') {
      let [tx, ty] = g.seen;
      // at the last seen tile: carry on the way the player was seen to go
      if (g.lead && g.x === tx && g.y === ty) {
        [tx, ty] = g.seen = g.lead;
        g.lead = null;
      }
      const step = nextStep(L, s, g, tx, ty);
      if (step) {
        moveGuard(L, s, g, step, events, passed);
      } else if (step === null && !(g.x === tx && g.y === ty)) {
        return; // blocked by a colleague
      } else if (!sees(L, s, g, s.x, s.y)) {
        // reached the last known tile and nobody is there. If the only way on is one
        // way (no turn-off to choose between), he runs on down it; at a choice he gives up.
        if (g.x === tx && g.y === ty && g.run < 12) {
          const back = ORDER[(ORDER.indexOf(g.dir) + 2) % 4];
          const exits = ORDER.filter((d) => d !== back && guardCanStep(L, s, g, g.x, g.y, d));
          if (exits.length === 1) {
            const d = exits[0], nx = g.x + DIRS[d][0], ny = g.y + DIRS[d][1];
            if (!guardOn(s, g, nx, ny)) {
              g.run++;
              g.seen = [nx, ny];
              moveGuard(L, s, g, { d, x: nx, y: ny }, events, passed);
              return;
            }
          }
        }
        g.mode = 'return';
        g.run = 0;
        events.push({ type: 'lost', id: g.id });
      }
      return;
    }
    if (g.mode === 'return') {
      const [hx, hy, hd] = g.home;
      const step = nextStep(L, s, g, hx, hy);
      if (step) {
        moveGuard(L, s, g, step, events, passed);
        if (g.x !== hx || g.y !== hy) return;
      } else if (g.x !== hx || g.y !== hy) {
        return;
      }
      g.mode = 'idle';
      g.home = null;
      g.seen = null;
      g.lead = null;
      if (!g.route) g.dir = hd;
      return;
    }
    if (g.route) {
      if (g.x === g.route[g.wp][0] && g.y === g.route[g.wp][1]) g.wp = (g.wp + 1) % g.route.length;
      let step = nextStep(L, s, g, g.route[g.wp][0], g.route[g.wp][1]);
      if (!step) {
        // a colleague is in the way: turn round and walk the route the other way
        for (let k = 0; k < g.route.length && !step; k++) {
          g.wp = (g.wp + 1) % g.route.length;
          step = nextStep(L, s, g, g.route[g.wp][0], g.route[g.wp][1]);
        }
      }
      if (step) moveGuard(L, s, g, step, events, passed);
      if (g.x === g.route[g.wp][0] && g.y === g.route[g.wp][1]) g.wp = (g.wp + 1) % g.route.length;
    } else if (g.spin) {
      g.si = (g.si + 1) % g.spin.length;
      g.dir = g.spin[g.si];
    }
  }

  function pickUp(L, s, events) {
    const i = s.y * L.w + s.x;
    const drop = s.drops.indexOf(i);
    if (drop >= 0) {
      s.drops.splice(drop, 1);
      s.card = true;
      events.push({ type: 'pickup', item: 'card' });
    }
    const c = L.cells[i];
    if ((c === 'r' || c === 'b' || c === 'g') && !s.taken.includes(i)) {
      s.taken.push(i);
      s.taken.sort((a, b) => a - b);
      if (c === 'g') { s.gun = true; s.ammo++; events.push({ type: 'pickup', item: 'gun' }); }
      else { s.keys = (s.keys + c).split('').sort().join(''); events.push({ type: 'pickup', item: c }); }
    }
  }

  /* The player's half of the turn. Returns a refusal reason, or null if the turn was used. */
  function playerAct(L, s, action, events) {
    if (action === 'wait') return null;

    if (action.startsWith('shoot-')) {
      if (!s.gun || s.ammo < 1) return 'noammo';
      const d = action.slice(6);
      s.face = d;
      s.ammo--;
      let x = s.x, y = s.y;
      for (;;) {
        if (!clear(L, x, y, d)) break;
        x += DIRS[d][0];
        y += DIRS[d][1];
        if (opaque(L, x, y)) break;
        const hit = s.guards.find((g) => g.alive && g.x === x && g.y === y);
        if (hit) {
          hit.alive = false;
          if (hit.card) s.drops.push(y * L.w + x);
          events.push({ type: 'kill', id: hit.id });
          break;
        }
      }
      events.push({ type: 'shot', from: [s.x, s.y], to: [x, y] });
      return null;
    }

    const delta = DIRS[action];
    if (!delta) return 'bad';
    s.face = action;
    const x = s.x + delta[0], y = s.y + delta[1];
    const id = edgeId(L, s.x, s.y, action);
    const type = L.edges[id];
    if (type === '#') return 'wall';
    const c = cellAt(L, x, y);
    if (blocked(c)) return 'wall';
    const shut = !isEdgeOpen(L, s, id);
    if (shut) {
      if (type === 'Z') return 'electric';
      if (type === 'R' && !s.keys.includes('r')) return 'needr';
      if (type === 'B' && !s.keys.includes('b')) return 'needb';
      if (type === 'K' && !s.card) return 'needcard';
    }
    if (s.guards.some((g) => g.alive && g.x === x && g.y === y)) return 'guard';
    // unlocking a door and stepping through is one move
    const door = type !== '';
    if (c !== '$' && c !== 'P') {
      if (shut) openEdge(s, id);
      if (door) events.push({ type: 'door' });
    }
    if (c === '$' || c === 'P') {
      if (shut) {
        openEdge(s, id);
        events.push({ type: 'door' });
        return null;
      }
      if (c === '$') {
        // the door of the safe is on its front only: from the side or the back there is nothing to open
        if (L.safeFront && !(s.x === L.safe[0] + DIRS[L.safeFront][0] && s.y === L.safe[1] + DIRS[L.safeFront][1])) return 'wrongside';
        if (s.loot) return 'empty';
        s.loot = true;
        events.push({ type: 'loot' });
      } else {
        if (!s.power) return 'poweroff';
        s.power = false;
        events.push({ type: 'power' });
      }
      return null;
    }
    s.x = x;
    s.y = y;
    events.push({ type: 'step' });
    pickUp(L, s, events);
    return null;
  }

  /* Returns { state, events, guardsBefore } or { refused }. The input state is not changed. */
  function takeTurn(L, prev, action) {
    if (prev.status !== 'play') return { refused: 'over' };
    const s = cloneState(prev);
    const events = [];
    const refused = playerAct(L, s, action, events);
    if (refused) return { refused };
    // Waiting at the entrance is free: counting starts with the first move.
    if (action !== 'wait') s.started = true;
    if (s.started) s.turns++;

    const c = cellAt(L, s.x, s.y);
    if (s.loot && (c === 'E' || c === 'X')) {
      s.status = 'won';
      events.push({ type: 'win' });
      return { state: s, events, mid: cloneState(s) };
    }

    detect(L, s, 'player', events);
    const mid = cloneState(s); // snapshot between the two halves, for animation
    const passed = new Set(); // moved already, by being squeezed past
    for (const g of s.guards) {
      if (!g.alive || s.status !== 'play' || passed.has(g.id)) continue;
      guardTurn(L, s, g, events, passed);
    }
    if (s.status === 'play') detect(L, s, 'guards', events);
    return { state: s, events, mid };
  }

  /* Map of cell index -> how many guards watch it: calm ones + 16 * alerted ones. */
  function visibleTiles(L, s, onlyId) {
    const out = new Uint8Array(L.w * L.h);
    for (const g of s.guards) {
      if (!g.alive || (onlyId && g.id !== onlyId)) continue;
      const one = g.mode === 'alert' ? 16 : 1;
      out[g.y * L.w + g.x] += one; // the tile he stands on is lit too
      for (let y = 0; y < L.h; y++) {
        for (let x = 0; x < L.w; x++) {
          if (!inside(L, x, y) || opaque(L, x, y)) continue;
          if (sees(L, s, g, x, y)) out[y * L.w + x] += one;
        }
      }
    }
    return out;
  }

  function stateKey(s) {
    let k = `${+s.started}${s.x},${s.y},${+s.loot}${+s.gun}${s.ammo}${+s.card}${+s.power}${s.keys}|${s.opened}|${s.taken}|${s.drops}`;
    for (const g of s.guards) {
      if (!g.alive) { k += ';x'; continue; }
      k += `;${g.x},${g.y},${g.dir},${g.wp},${g.si},${g.mode[0]}`;
      if (g.mode !== 'idle') k += `,${g.seen},${g.home},${+g.watching},${g.lead},${g.run}`;
    }
    return k;
  }

  root.SNEAK = root.SNEAK || {};
  root.SNEAK.engine = {
    DIRS, parseLevel, initialState, cloneState, takeTurn, visibleTiles,
    cellAt, blocked, edgeAt, edgeId, isEdgeOpen, sees, stateKey,
  };
})(typeof window !== 'undefined' ? window : globalThis);
