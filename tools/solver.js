/* Search-based level checker. Runs the real game rules from js/engine.js.
 * Guided (best-first) search, one objective at a time (key, power, loot, ...).
 * Move counts are therefore upper bounds on the true optimum.
 */
(function (root) {
  'use strict';

  const GOALS = {
    r: { done: (s) => s.keys.includes('r'), cell: 'r' },
    gun: { done: (s) => s.gun, cell: 'g' },
    card: { done: (s) => s.card, cell: null },
    power: { done: (s) => !s.power, cell: 'P' },
    loot: { done: (s) => s.loot, cell: '$' },
    win: { done: (s) => s.status === 'won', cell: 'EX' },
  };

  /* Walking distance to the targets, ignoring doors and guards. */
  function field(L, targets) {
    const dist = new Array(L.w * L.h).fill(999);
    const queue = targets.slice();
    for (const t of queue) dist[t] = 0;
    for (let head = 0; head < queue.length; head++) {
      const at = queue[head], x = at % L.w, y = (at - x) / L.w;
      for (const [d, [dx, dy]] of Object.entries(root.SNEAK.engine.DIRS)) {
        const nx = x + dx, ny = y + dy, n = ny * L.w + nx;
        const c = root.SNEAK.engine.cellAt(L, nx, ny);
        if (root.SNEAK.engine.blocked(c) || root.SNEAK.engine.edgeAt(L, x, y, d) === '#' || dist[n] <= dist[at] + 1) continue;
        dist[n] = dist[at] + 1;
        queue.push(n);
      }
    }
    return dist;
  }

  function cellsOf(L, chars) {
    return L.cells.map((c, i) => (chars.includes(c) ? i : -1)).filter((i) => i >= 0);
  }

  function solve(L, { stages = ['win'], maxSpotted = Infinity, maxStates = 300000, keep = 40 } = {}) {
    const E = root.SNEAK.engine;
    let starts = [{ s: E.initialState(L), path: null, g: 0 }];
    let states = 0;
    if (starts[0].s.spotted > maxSpotted) return { solved: false, stage: stages[0], states };
    for (const stage of stages) {
      const goal = GOALS[stage];
      const fixed = goal.cell ? field(L, cellsOf(L, goal.cell)) : null;
      const cardFields = new Map();
      // "win" without the loot yet: safe first, then the way out
      const toSafe = field(L, cellsOf(L, '$'));
      const safeToExit = Math.min(...cellsOf(L, '$').map((i) => field(L, cellsOf(L, 'EX'))[i]));
      const estimate = (s) => {
        const here = s.y * L.w + s.x;
        if (stage === 'win' && !s.loot) return toSafe[here] + safeToExit;
        if (fixed) return fixed[here];
        // the keycard lies where its owner fell, otherwise it moves with them
        const owner = s.guards.find((g) => g.card && g.alive);
        const at = owner ? owner.y * L.w + owner.x : s.drops[0];
        if (at === undefined) return 0;
        if (!cardFields.has(at)) cardFields.set(at, field(L, [at]));
        return cardFields.get(at)[here] + (owner ? 6 : 0);
      };
      const seen = new Set();
      const buckets = [];
      let low = 0;
      const push = (n) => {
        const p = n.g + 4 * Math.min(estimate(n.s), 200);
        (buckets[p] = buckets[p] || []).push(n);
        if (p < low) low = p;
      };
      starts.forEach(push);
      // several ways of reaching an objective are kept, so a dead end can be abandoned
      const found = [];
      const wanted = stage === stages[stages.length - 1] ? 1 : keep;
      let patience = 20000;
      while (found.length < wanted && seen.size < maxStates && !(found.length && patience-- < 0)) {
        while (low < buckets.length && !(buckets[low] && buckets[low].length)) low++;
        if (low >= buckets.length) break;
        const cur = buckets[low].pop();
        const actions = ['u', 'r', 'd', 'l', 'wait'];
        if (cur.s.ammo > 0) actions.push('shoot-u', 'shoot-r', 'shoot-d', 'shoot-l');
        for (const a of actions) {
          const res = E.takeTurn(L, cur.s, a);
          if (res.refused) continue;
          const s = res.state;
          if (s.status === 'caught' || s.spotted > maxSpotted) continue;
          const key = E.stateKey(s) + (maxSpotted === Infinity ? '' : '#' + s.spotted);
          if (seen.has(key)) continue;
          seen.add(key);
          const next = { s, path: { a, up: cur.path }, g: cur.g + 1 };
          if (goal.done(s)) found.push(next);
          else if (s.status === 'play') push(next);
        }
      }
      states += seen.size;
      if (!found.length) return { solved: false, stage, limit: seen.size >= maxStates, states };
      starts = found;
    }
    const node = starts.reduce((a, b) => (b.g < a.g ? b : a));
    const path = [];
    for (let p = node.path; p; p = p.up) path.push(p.a);
    return { solved: true, moves: node.g, spotted: node.s.spotted, path: path.reverse(), states };
  }

  root.SNEAK.solve = solve;
})(typeof window !== 'undefined' ? window : globalThis);
