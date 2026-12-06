/* Worker: finds the fastest way through a level (fewest turns) with a breadth-first search
 * over the real game rules. Optimal, but only as far as the state limit allows. */
importScripts('../js/engine.js');
const E = self.SNEAK.engine;

self.onmessage = (e) => {
  const { def, quiet, limit } = e.data;
  try {
    const L = E.parseLevel(def);
    // every entrance is a possible way in: all of them start the search, so it also finds the best one to come in by
    const seen = new Set();
    let frontier = [];
    L.entrances.forEach((_, i) => {
      const start = E.initialState(L, i);
      const key = E.stateKey(start);
      if (!seen.has(key)) { seen.add(key); frontier.push({ s: start, up: null, a: null, from: i }); }
    });
    const actions = ['u', 'r', 'd', 'l', 'wait'];
    let depth = 0, states = frontier.length, lastReport = Date.now();
    while (frontier.length) {
      depth++;
      const next = [];
      // every action counts from the very first one, so it never waits long for the perfect moment
      for (let fi = 0; fi < frontier.length; fi++) {
        const cur = frontier[fi];
        for (const a of actions) {
          const res = E.takeTurn(L, cur.s, a);
          if (res.refused) continue;
          const s = res.state;
          if (s.status === 'caught') continue;
          if (quiet && s.spotted > 0) continue;
          const node = { s, up: cur, a, from: cur.from };
          if (s.status === 'won') {
            const path = [];
            let n = node;
            for (; n.up; n = n.up) path.push(n.a);
            self.postMessage({ done: true, solved: true, start: n.from, path: path.reverse(), states, turns: path.length });
            return;
          }
          const key = E.stateKey(s);
          if (seen.has(key)) continue;
          seen.add(key);
          states++;
          next.push(node);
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
