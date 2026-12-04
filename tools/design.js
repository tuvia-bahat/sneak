/* Level design helper: builds a maze of narrow corridors, places patrols in it and keeps
 * only puzzles that need real planning. Load after js/engine.js and tools/solver.js, then
 *   SNEAK.design(spec, milliseconds)
 * repeatedly; the best candidates per level name are kept in SNEAK.designBest.
 *
 * A candidate is rejected unless:
 *   - it can be solved with at most `calm` alarms (and not with fewer),
 *   - a careful but short-sighted player rarely wins it (`easy` is the highest share),
 *   - every guard changes the answer,
 *   - no two patrols share floor and no patrol ever stands blocked.
 */
(function (root) {
  'use strict';
  const E = root.SNEAK.engine;
  const rand = (n) => Math.floor(Math.random() * n);
  const pick = (list) => list[rand(list.length)];

  /* ---------- the maze ---------- */

  /* Walls between tiles: a spanning tree of corridors that likes to run straight for a
   * while, plus a share of extra openings so there are loops to dodge around. Never an
   * open 2x2 square. */
  function carve(w, h, cut, loops) {
    const floor = new Set();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!cut.includes(`${x},${y}`)) floor.add(y * w + x);
    const key = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
    const near = (i) => [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => {
        const x = (i % w) + dx, y = Math.floor(i / w) + dy;
        return x >= 0 && y >= 0 && x < w && y < h && floor.has(y * w + x) ? y * w + x : null;
      })
      .filter((n) => n !== null);
    const open = new Set();
    const seen = new Set();
    const stack = [[pick([...floor]), 0]];
    seen.add(stack[0][0]);
    while (stack.length) {
      const [at, step] = stack[stack.length - 1];
      const next = near(at).filter((n) => !seen.has(n));
      if (!next.length) { stack.pop(); continue; }
      const straight = next.find((n) => n - at === step);
      const n = straight !== undefined && Math.random() < 0.55 ? straight : pick(next);
      seen.add(n);
      open.add(key(at, n));
      stack.push([n, n - at]);
    }
    const square = (i) => i % w < w - 1 && [i, i + 1, i + w, i + w + 1].every((c) => floor.has(c))
      && [[i, i + 1], [i, i + w], [i + 1, i + w + 1], [i + w, i + w + 1]].every(([a, b]) => open.has(key(a, b)));
    const closed = [];
    for (const i of floor) for (const n of near(i)) if (n > i && !open.has(key(i, n))) closed.push([i, n]);
    closed.sort(() => Math.random() - 0.5);
    let extra = Math.round(closed.length * loops);
    for (const [a, b] of closed) {
      if (extra <= 0) break;
      open.add(key(a, b));
      if ([a, a - 1, a - w, a - w - 1].some((i) => i >= 0 && square(i))) open.delete(key(a, b));
      else extra--;
    }
    const links = (i) => near(i).filter((n) => open.has(key(i, n)));
    return { w, h, floor, near, links, key, open };
  }

  const xy = (m, i) => [i % m.w, Math.floor(i / m.w)];
  const edgeSpec = (m, a, b) => {
    const [x, y] = xy(m, Math.max(a, b));
    return Math.abs(a - b) === 1 ? `v${x}:${y}` : `h${y}:${x}`;
  };

  /* Wall list, neighbouring pieces joined into ranges. */
  function wallSpecs(m) {
    const lines = new Map();
    for (const i of m.floor) {
      for (const n of m.near(i)) {
        if (n < i || m.open.has(m.key(i, n))) continue;
        const [line, at] = edgeSpec(m, i, n).split(':');
        if (!lines.has(line)) lines.set(line, []);
        lines.get(line).push(Number(at));
      }
    }
    const out = [];
    for (const [line, list] of lines) {
      list.sort((a, b) => a - b);
      for (let i = 0; i < list.length;) {
        let j = i;
        while (list[j + 1] === list[j] + 1) j++;
        out.push(`${line}:${list[i]}${j > i ? '-' + list[j] : ''}`);
        i = j + 1;
      }
    }
    return out.sort();
  }

  /* Shortest path between two floor cells, both ends included. */
  function route(m, from, to, banned = new Set()) {
    const back = new Map([[from, null]]);
    const queue = [from];
    for (let k = 0; k < queue.length && !back.has(to); k++) {
      for (const n of m.links(queue[k])) {
        if (!back.has(n) && !banned.has(n)) { back.set(n, queue[k]); queue.push(n); }
      }
    }
    if (!back.has(to)) return null;
    const path = [];
    for (let at = to; at !== null; at = back.get(at)) path.unshift(at);
    return path;
  }

  /* Entrance, safe and the rest. Returns a level definition without guards, or null. */
  function furnish(spec, m) {
    const cells = [...m.floor];
    const outer = (i) => m.near(i).length < 4;
    const bottom = cells.filter((i) => xy(m, i)[1] === m.h - 1);
    const start = pick(bottom.length ? bottom : cells.filter(outer));
    const far = (a, b) => (route(m, a, b) || []).length;
    // the safe sits at the end of a two-tile dead end, its front towards the viewer
    const safes = cells.filter((i) => {
      const links = m.links(i);
      return i !== start && links.length === 1 && (links[0] === i + 1 || links[0] === i + m.w)
        && m.links(links[0]).length === 2;
    }).sort((a, b) => far(start, b) - far(start, a));
    if (!safes.length) return null;
    const safe = safes[rand(Math.min(2, safes.length))];
    const used = new Set([start, safe, m.links(safe)[0]]);
    const take = (list, score) => {
      const options = list.filter((i) => !used.has(i)).sort((a, b) => score(b) - score(a));
      if (!options.length) return null;
      const chosen = options[rand(Math.min(3, options.length))];
      used.add(chosen);
      return chosen;
    };
    const def = {
      name: spec.name,
      plan: Array.from({ length: m.h }, (_, y) => Array.from({ length: m.w }, (__, x) => (m.floor.has(y * m.w + x) ? 'a' : '.')).join('')),
      walls: wallSpecs(m),
      doors: {},
      items: {},
      furniture: [],
    };
    const at = (i) => xy(m, i).join();
    def.items.E = at(start);
    def.items.$ = at(safe);

    // the one door that guards the safe, when the level has a lock
    const neck = m.links(safe)[0];
    const lockEdge = edgeSpec(m, neck, m.links(neck).find((n) => n !== safe));
    const deadEnds = cells.filter((i) => m.links(i).length === 1);
    const apart = (i) => Math.min(far(start, i), far(safe, i));
    if (spec.lock === 'R') {
      const key = take(deadEnds.concat(cells.filter(outer)), apart);
      if (key === null || route(m, start, key).includes(neck)) return null;
      def.items.r = at(key);
      def.doors.R = [lockEdge];
    }
    if (spec.lock === 'Z') {
      const panel = take(deadEnds, apart);
      if (panel === null) return null;
      def.items.P = at(panel);
      def.doors.Z = [lockEdge];
    }
    // a keycard door: the card is on a guard, the pistol lies somewhere
    if (spec.lock === 'K') {
      const gun = take(deadEnds, apart);
      if (gun === null) return null;
      def.items.g = at(gun);
      def.doors.K = [lockEdge];
    }
    if (spec.exits) {
      def.items.X = [];
      for (let k = 0; k < spec.exits; k++) {
        const exit = take(cells.filter(outer), (i) => Math.min(far(start, i), far(safe, i)));
        if (exit === null) return null;
        def.items.X.push(at(exit));
      }
    }
    // now and then an ordinary automatic door in a corridor
    if (spec.doors) {
      const passages = [];
      for (const i of cells) {
        for (const n of m.links(i)) {
          if (n > i && !used.has(i) && !used.has(n) && m.links(i).length === 2 && m.links(n).length === 2) passages.push(edgeSpec(m, i, n));
        }
      }
      passages.sort(() => Math.random() - 0.5);
      if (passages.length) def.doors['+'] = passages.slice(0, spec.doors);
    }
    return { def, start, safe, neck, used };
  }

  /* ---------- guards ---------- */

  const dirOf = (m, a, b) => (b - a === 1 ? 'r' : a - b === 1 ? 'l' : b > a ? 'd' : 'u');

  /* Longest clear look from a tile. */
  function look(L, x, y, d) {
    let n = 0;
    while (E.edgeAt(L, x, y, d) === '' && !['#', 'C', '$'].includes(E.cellAt(L, x + E.DIRS[d][0], y + E.DIRS[d][1]))) {
      x += E.DIRS[d][0]; y += E.DIRS[d][1]; n++;
    }
    return n;
  }

  /* One guard of the wanted kind, keeping off the floor already taken. */
  function makeGuard(kind, m, base, L, taken) {
    const startX = xy(m, base.start);
    const free = [...m.floor].filter((i) => {
      const [x, y] = xy(m, i);
      return !taken.has(i) && i !== base.safe && i !== base.neck && L.cells[i] === '.'
        && Math.abs(x - startX[0]) + Math.abs(y - startX[1]) > 2;
    });
    if (!free.length) return null;
    const from = pick(free);
    const [x, y] = xy(m, from);
    if (kind === 'patrol' || kind === 'loop') {
      const banned = new Set([...taken, base.safe, base.start]);
      const to = pick(free);
      const path = route(m, from, to, banned);
      if (!path || path.length < 4 || path.length > 9) return null;
      return {
        cfg: { at: [x, y], dir: dirOf(m, from, path[1]), route: [xy(m, to)] },
        tiles: path,
      };
    }
    const dirs = 'urdl'.split('').filter((d) => look(L, x, y, d) >= 1);
    const long = dirs.filter((d) => look(L, x, y, d) >= 2);
    if (!long.length) return null;
    if (kind === 'static') return { cfg: { at: [x, y], dir: pick(long) }, tiles: [from] };
    if (dirs.length < 2) return null;
    const a = pick(long), b = pick(dirs.filter((d) => d !== a));
    return { cfg: { at: [x, y], dir: a, spin: [a, a, a, b, b, b] }, tiles: [from] };
  }

  function guardsFor(spec, m, base, L, keep) {
    const taken = new Set(base.start === undefined ? [] : [base.start]);
    const list = [];
    for (let k = 0; k < spec.guards.length; k++) {
      let guard = keep && keep[k];
      for (let tries = 0; !guard && tries < 30; tries++) guard = makeGuard(spec.guards[k], m, base, L, taken);
      if (!guard || guard.tiles.some((t) => taken.has(t))) return null;
      guard.tiles.forEach((t) => taken.add(t));
      list.push(guard);
    }
    return list;
  }

  /* Left alone, does every patrol keep moving? */
  function flows(L) {
    let s = { ...E.initialState(L), x: -50, y: -50 };
    for (let t = 0; t < 40; t++) {
      const r = E.takeTurn(L, s, 'wait');
      if (r.refused) return false;
      for (const g of r.state.guards) {
        const was = s.guards.find((o) => o.id === g.id);
        if (g.route && g.x === was.x && g.y === was.y) return false;
      }
      s = r.state;
    }
    return true;
  }

  /* ---------- judging ---------- */

  function field(L, chars) {
    const dist = new Array(L.w * L.h).fill(999);
    const queue = [];
    L.cells.forEach((c, i) => { if (chars.includes(c)) { dist[i] = 0; queue.push(i); } });
    for (let head = 0; head < queue.length; head++) {
      const at = queue[head], x = at % L.w, y = (at - x) / L.w;
      for (const [d, [dx, dy]] of Object.entries(E.DIRS)) {
        const n = (y + dy) * L.w + x + dx;
        if (E.edgeAt(L, x, y, d) === '#' || E.blocked(E.cellAt(L, x + dx, y + dy)) || dist[n] <= dist[at] + 1) continue;
        dist[n] = dist[at] + 1;
        queue.push(n);
      }
    }
    return dist;
  }

  /* A careful but short-sighted player: heads for the goal and only avoids being seen on
   * the very next turn. The share of games it wins says how easy a level is. */
  function beginner(L, stages, calm, games = 40) {
    const fields = { r: field(L, 'r'), power: field(L, 'P'), loot: field(L, '$'), win: field(L, 'EX') };
    let won = 0;
    for (let game = 0; game < games; game++) {
      let s = E.initialState(L);
      let stage = 0;
      const visits = new Map();
      for (let turn = 0; turn < 110 && s.status === 'play'; turn++) {
        const goal = stages[stage];
        let chosen = null, value = Infinity;
        for (const a of ['u', 'r', 'd', 'l', 'wait']) {
          const r = E.takeTurn(L, s, a);
          if (r.refused || r.state.status === 'caught' || r.state.spotted > calm) continue;
          const n = r.state;
          const done = (goal === 'r' && n.keys.includes('r')) || (goal === 'power' && !n.power)
            || (goal === 'loot' && n.loot) || (goal === 'win' && n.status === 'won');
          const here = n.y * L.w + n.x;
          const score = (done ? -1000 : fields[goal][here]) + 0.6 * (visits.get(here) || 0) + Math.random() * 1.5;
          if (score < value) { value = score; chosen = n; }
        }
        if (!chosen) break;
        s = chosen;
        const here = s.y * L.w + s.x;
        visits.set(here, (visits.get(here) || 0) + 1);
        if ((goal === 'r' && s.keys.includes('r')) || (goal === 'power' && !s.power) || (goal === 'loot' && s.loot)) {
          stage++;
          visits.clear();
        }
      }
      if (s.status === 'won') won++;
    }
    return won / games;
  }

  /* ---------- search ---------- */

  const best = {};
  const why = {};

  function judge(spec, base, guards) {
    const { stages = ['loot', 'win'], calm = 0, easy = 1, min = 0, max = 80 } = spec;
    const count = (reason) => { why[spec.name] = why[spec.name] || {}; why[spec.name][reason] = (why[spec.name][reason] || 0) + 1; };
    const def = { ...base.def, guards: guards.map((g, i) => (spec.lock === 'K' && i === 0 ? { ...g.cfg, card: true } : g.cfg)) };
    const L = E.parseLevel(def);
    // sight lines depend only on the walls, so candidates in one maze share them
    if (!base.los) base.los = new Uint8Array((L.w * L.h) ** 2);
    L.los = base.los;
    if (E.initialState(L).spotted) return count('seen at start');
    if (!flows(L)) return count('patrol blocked');
    const solve = (level, maxSpotted) => root.SNEAK.solve(level, { stages, maxSpotted, maxStates: 30000, keep: 10 });
    const armed = spec.lock === 'K'; // the beginner does not know how to shoot
    const rate = armed ? 0 : beginner(L, stages, calm, 12);
    if (rate > easy) return count('too easy');
    const sol = solve(L, calm);
    if (!sol.solved) return count('no solution');
    if (sol.moves < min || sol.moves > max) return count('length ' + (sol.moves < min ? 'short' : 'long'));
    if (calm > 0 && solve(L, calm - 1).solved) return count('trick not needed');
    const full = armed ? 0 : beginner(L, stages, calm, 40);
    if (full > easy) return count('too easy');
    let needed = 0;
    for (let k = 0; k < guards.length; k++) {
      const without = { ...L, guards: L.guards.filter((_, i) => i !== k) };
      const r = solve(without, calm);
      if (r.solved && r.moves < sol.moves) needed++;
    }
    if (needed < guards.length - (spec.spare || 0)) return count('idle guard');
    const waits = sol.path.filter((a) => a === 'wait').length;
    // difficulty first; long waiting is dull
    // the opening levels aim at a gentle win rate for the beginner, the rest at none
    const score = (spec.aim === undefined ? (1 - full) * 50 + sol.moves * 0.4 : -Math.abs(full - spec.aim) * 80 - sol.moves * 0.2)
      + needed * 8 - Math.max(0, waits - 5) * 3;
    return { def, score, rate: full, moves: sol.moves, waits, needed, path: sol.path.join(' ') };
  }

  function design(spec, ms = 22000) {
    const list = best[spec.name] || (best[spec.name] = []);
    const t0 = Date.now();
    let tries = 0;
    const add = (result, m, base, guards) => {
      if (!result) return;
      list.push({ ...result, m, base, guards });
      list.sort((a, b) => b.score - a.score);
      list.length = Math.min(list.length, 6);
    };
    while (Date.now() - t0 < ms) {
      tries++;
      if (list.length && Math.random() < 0.35) {
        // change one guard of a good candidate
        const old = list[rand(Math.min(3, list.length))];
        const keep = old.guards.slice();
        keep[rand(keep.length)] = null;
        const L = E.parseLevel(old.base.def);
        const guards = guardsFor(spec, old.m, old.base, L, keep);
        if (guards) add(judge(spec, old.base, guards), old.m, old.base, guards);
        continue;
      }
      const m = carve(spec.w, spec.h, spec.cut || [], spec.loops);
      const base = furnish(spec, m);
      if (!base) continue;
      const L = E.parseLevel(base.def);
      // (a keycard door cannot be checked before the guard who carries the card exists)
      if (spec.lock !== 'K' && !root.SNEAK.solve(L, { stages: spec.stages || ['loot', 'win'], maxStates: 5000 }).solved) continue;
      for (let k = 0; k < 8 && Date.now() - t0 < ms; k++) {
        const guards = guardsFor(spec, m, base, L);
        if (!guards) break;
        const result = judge(spec, base, guards);
        add(result, m, base, guards);
        if (result) break;
      }
    }
    const top = list[0];
    return {
      name: spec.name, tries, found: list.length,
      top: top && { moves: top.moves, waits: top.waits, rate: top.rate, needed: top.needed },
      why: why[spec.name],
    };
  }

  /* The ten-plus levels: size, what is in them and how hard they have to be. */
  const SPECS = [
    { name: 'First Job', w: 5, h: 6, loops: 0.25, guards: ['patrol'], easy: 1, aim: 0.65, min: 12, max: 26 },
    { name: 'Behind His Back', w: 5, h: 7, loops: 0.3, guards: ['static'], easy: 0.8, aim: 0.4, min: 14, max: 30 },
    { name: 'Night Round', w: 6, h: 7, loops: 0.3, guards: ['patrol'], easy: 0.6, aim: 0.2, min: 18, max: 36 },
    { name: 'Spinner', w: 6, h: 8, loops: 0.3, guards: ['spin', 'patrol'], easy: 0.4, min: 22, max: 46 },
    { name: 'Bait', w: 6, h: 8, loops: 0.35, guards: ['static'], calm: 1, easy: 0.3, min: 20, max: 50 },
    { name: 'Two Rounds', w: 7, h: 8, loops: 0.3, guards: ['patrol', 'patrol'], easy: 0.3, min: 26, max: 55, doors: 1 },
    { name: 'The Red Key', w: 7, h: 9, loops: 0.32, guards: ['patrol', 'patrol'], lock: 'R', stages: ['r', 'loot', 'win'], easy: 0.25, min: 34, max: 75 },
    { name: 'Crossfire', w: 7, h: 9, loops: 0.34, guards: ['patrol', 'patrol', 'spin'], easy: 0.2, min: 28, max: 65 },
    { name: 'Emergency Exit', w: 8, h: 9, loops: 0.32, guards: ['patrol', 'patrol', 'patrol'], exits: 2, easy: 0.15, min: 28, max: 70, doors: 1, spare: 1 },
    { name: 'Blackout', w: 8, h: 10, loops: 0.32, guards: ['patrol', 'patrol', 'patrol'], lock: 'Z', stages: ['power', 'loot', 'win'], easy: 0.15, min: 36, max: 85, spare: 1 },
    { name: 'Keycard', w: 7, h: 9, loops: 0.34, guards: ['patrol', 'patrol'], lock: 'K', stages: ['gun', 'card', 'loot', 'win'], min: 30, max: 90, spare: 1 },
    { name: 'The House', w: 8, h: 11, loops: 0.34, guards: ['patrol', 'patrol', 'patrol', 'spin'], lock: 'R', exits: 2, doors: 2, stages: ['r', 'loot', 'win'], easy: 0.15, min: 40, max: 100, spare: 2 },
  ];

  Object.assign(root.SNEAK, { design, designBest: best, SPECS, beginner });
})(typeof window !== 'undefined' ? window : globalThis);
