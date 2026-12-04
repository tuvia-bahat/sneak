/* Runs the level checks off the main thread. */
importScripts('../js/engine.js', '../js/levels.js', 'solver.js');

// Objectives in order, for levels with prerequisites.
const STAGES = {
  7: ['r', 'loot', 'win'],
  10: ['power', 'loot', 'win'],
  11: ['gun', 'card', 'win'],
  12: ['r', 'loot', 'win'],
};

function verify(i) {
  const def = SNEAK.LEVELS[i];
  const L = SNEAK.engine.parseLevel(def);
  const stages = STAGES[i + 1] || ['win'];
  const t = performance.now();
  const best = SNEAK.solve(L, { stages });
  let calm = null;
  let quiet = null;
  for (let k = 0; k <= 4 && calm === null; k++) {
    const r = SNEAK.solve(L, { stages, maxSpotted: k });
    if (r.solved) { calm = k; quiet = r; }
  }
  return {
    level: i + 1,
    ok: best.solved && best.moves <= def.par && calm !== null && calm <= (def.calm || 0),
    alarmsOnBest: best.spotted,
    best: best.solved ? best.moves : `FAIL at ${best.stage}${best.limit ? ' (limit)' : ''}`,
    par: def.par, minAlarms: calm, calm: def.calm || 0,
    quietMoves: quiet && quiet.moves,
    path: best.solved ? best.path.join(' ').replace(/shoot-/g, '!') : '',
    ragged: new Set(def.plan.map((r) => r.length)).size > 1,
    ms: Math.round(performance.now() - t),
  };
}

onmessage = (e) => {
  for (let i = e.data; i < SNEAK.LEVELS.length; i++) postMessage(verify(i));
  postMessage('done');
};
