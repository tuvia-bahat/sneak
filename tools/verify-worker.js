/* Runs the level checks off the main thread. */
importScripts('../js/engine.js', '../js/levels.js', 'solver.js');

// Objectives in order, for levels with prerequisites.
const STAGES = {
  9: ['r', 'loot', 'win'],
  12: ['power', 'loot', 'win'],
  13: ['gun', 'card', 'loot', 'win'],
  14: ['r', 'loot', 'win'],
};

// A guard without a round stands in a corner, or has a wall beside him and turns about.
// Either way he never faces a wall right in front of him.
function badPosts(L) {
  const E = SNEAK.engine;
  const wall = (g, d) => E.edgeAt(L, g.x, g.y, d) !== ''
    || ['#', 'C', '$'].includes(E.cellAt(L, g.x + E.DIRS[d][0], g.y + E.DIRS[d][1]));
  return L.guards.filter((g) => {
    if (g.route) return false;
    const corner = (wall(g, 'u') || wall(g, 'd')) && (wall(g, 'l') || wall(g, 'r'));
    const turns = new Set(g.spin || [g.dir]);
    const beside = ['u', 'r', 'd', 'l'].some((d) => wall(g, d));
    return !(corner || (beside && turns.size > 1)) || [...turns].some((d) => wall(g, d));
  }).map((g) => `${g.x},${g.y}`);
}

function verify(i) {
  const def = SNEAK.LEVELS[i];
  const L = SNEAK.engine.parseLevel(def);
  const stages = STAGES[i + 1] || ['loot', 'win'];
  const t = performance.now();
  const best = SNEAK.solve(L, { stages });
  let calm = null;
  let quiet = null;
  for (let k = 0; k <= 4 && calm === null; k++) {
    const r = SNEAK.solve(L, { stages, maxSpotted: k });
    if (r.solved) { calm = k; quiet = r; }
  }
  // the quiet solution also proves the level when the open-ended search runs out of room
  const shown = best.solved ? best : quiet;
  const posts = badPosts(L);
  return {
    level: i + 1,
    ok: !!shown && shown.moves <= def.par && !posts.length,
    badPosts: posts,
    alarmsOnBest: best.spotted,
    best: best.solved ? best.moves : `FAIL at ${best.stage}${best.limit ? ' (limit)' : ''}`,
    par: def.par, minAlarms: calm, calm: def.calm || 0,
    quietMoves: quiet && quiet.moves,
    path: shown ? shown.path.join(' ').replace(/shoot-/g, '!') : '',
    ragged: new Set(def.plan.map((r) => r.length)).size > 1,
    ms: Math.round(performance.now() - t),
  };
}

onmessage = (e) => {
  for (let i = e.data; i < SNEAK.LEVELS.length; i++) postMessage(verify(i));
  postMessage('done');
};
