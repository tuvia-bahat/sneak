/* Worker: finds the fastest way through a level (fewest turns) with a breadth-first search
 * over the real game rules. Optimal, but only as far as the state limit allows. */
importScripts('../js/engine.js');
const E = self.SNEAK.engine;

self.onmessage = (e) => {
  const { def, quiet, limit } = e.data;
  try {
    const L = E.parseLevel(def);
    const start = E.initialState(L);
    const seen = new Set([E.stateKey(start)]);
    let frontier = [{ s: start, up: null, a: null }];
    const actions = ['u', 'r', 'd', 'l', 'wait'];
    let depth = 0, states = 1, lastReport = Date.now();
    while (frontier.length) {
      depth++;
      const next = [];
      // waiting before the first move costs nothing, so those turns stay in this level
      for (let fi = 0; fi < frontier.length; fi++) {
        const cur = frontier[fi];
        for (const a of actions) {
          const res = E.takeTurn(L, cur.s, a);
          if (res.refused) continue;
          const s = res.state;
          if (s.status === 'caught') continue;
          if (quiet && s.spotted > 0) continue;
          const node = { s, up: cur, a };
          const free = s.turns === cur.s.turns;
          if (s.status === 'won') {
            const path = [];
            for (let n = node; n.up; n = n.up) path.push(n.a);
            self.postMessage({ done: true, solved: true, path: path.reverse(), states, turns: s.turns });
            return;
          }
          const key = E.stateKey(s);
          if (seen.has(key)) continue;
          seen.add(key);
          states++;
          (free ? frontier : next).push(node);
        }
        if (states > limit) {
          self.postMessage({ done: true, solved: false, gaveUp: true, states, depth });
          return;
        }
      }
      frontier = next;
      if (Date.now() - lastReport > 200) {
        lastReport = Date.now();
        self.postMessage({ progress: true, states, depth });
      }
    }
    self.postMessage({ done: true, solved: false, states, depth });
  } catch (err) {
    self.postMessage({ done: true, error: String(err.message || err) });
  }
};
