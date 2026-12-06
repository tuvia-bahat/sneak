/* SNEAK level editor: draw a map, place guards, find the fastest solution and watch it. */
(function () {
  'use strict';
  const E = window.SNEAK.engine, R = window.SNEAK.render;
  const $ = (s) => document.querySelector(s);
  const DIRS = E.DIRS, TURN = ['u', 'r', 'd', 'l'];
  const ARROW = { u: '↑', r: '→', d: '↓', l: '←', wait: '·' };
  const DRAFT = 'sneak.editor.draft', SLOTS = 'sneak.editor.levels';
  const TURN_MS = 340;
  const FURN = ['plant', 'fridge', 'wardrobe', 'bookshelf'];
  const SHORT = { plant: 'P', fridge: 'F', wardrobe: 'W', bookshelf: 'B' };

  const view = $('#view'), vctx = view.getContext('2d');
  const cam = { x: 0, y: 0, zoom: 1 };
  let L = null, sol = null, cur = null, cursor = 0, anim = null, playing = false, watching = false, mine = false;

  /* ---------- the model ---------- */
  let M;
  function blank(w, h) {
    return { name: '', w, h, floor: new Array(w * h).fill(0), wv: new Set(), wh: new Set(), dv: new Set(), dh: new Set(), E: [], S: null, Sf: null, furn: [], guards: [] };
  }
  const idx = (x, y) => y * M.w + x;
  const isFloor = (x, y) => x >= 0 && y >= 0 && x < M.w && y < M.h && !!M.floor[idx(x, y)];
  const same = (a, x, y) => a && a[0] === x && a[1] === y;
  const furnAt = (x, y) => M.furn.findIndex((f) => f.x === x && f.y === y);
  const guardAt = (x, y) => M.guards.findIndex((g) => g.x === x && g.y === y);

  /* The painted tiles of a guard (plus the tile he stands on) make one walk, worked out here.
   * He keeps one hand on the wall: at every tile he takes the first of right, straight on, left,
   * and only turns back at a dead end. So a ring is gone round for ever, a line is walked end to end
   * and back without a stop in the middle, and a shape with branches is gone along the same way every
   * round. Where he starts does not matter; the walk is the same cycle. When one such round misses
   * some tiles (a branch inside a ring and another outside it), the missed rounds are joined in.
   * Returns the waypoints after his own tile, the last one his own tile again (a loop). */
  function walkOf(g) {
    g.loose = 0;
    if (!g.route.length) return [];
    const key = (x, y) => x + ',' + y, T = new Map([[key(g.x, g.y), [g.x, g.y]]]);
    g.route.forEach((p) => T.set(key(p[0], p[1]), p));
    const step = (p, h) => [p[0] + DIRS[TURN[h]][0], p[1] + DIRS[TURN[h]][1]];
    const has = (p) => T.has(key(p[0], p[1]));
    // the tiles joined to his own
    const comp = new Set([key(g.x, g.y)]), queue = [[g.x, g.y]];
    for (let k = 0; k < queue.length; k++) for (let h = 0; h < 4; h++) { const q = step(queue[k], h); if (has(q) && !comp.has(key(q[0], q[1]))) { comp.add(key(q[0], q[1])); queue.push(q); } }
    g.loose = T.size - comp.size;
    if (comp.size < 2) return [];
    const open = (p, h) => comp.has(key(...step(p, h)));
    // one round: from tile p going in direction h, until the same step comes round again
    const round = (p0, h0) => {
      const tiles = []; let p = p0, h = h0;
      do {
        tiles.push(p);
        const q = step(p, h);
        // arriving at q going h: right, straight on, left, back
        const nh = [1, 0, 3, 2].map((t) => (h + t) % 4).find((d) => open(q, d));
        p = q; h = nh;
      } while (p[0] !== p0[0] || p[1] !== p0[1] || h !== h0);
      return tiles;
    };
    // the same shape always gives the same cycle: it is laid out from its top-left tile, and only then turned to start at the guard
    const order = [...comp].map((k) => k.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const startH = [0, 1, 2, 3].map((t) => (TURN.indexOf(g.dir) + t) % 4).find((d) => open([g.x, g.y], d));
    const topH = [1, 2, 3, 0].find((d) => open(order[0], d));
    let walk = round(order[0], topH);
    const covered = new Set(walk.map((p) => key(p[0], p[1])));
    // other rounds: start one from any tile and direction
    const same = (a, b) => a[0] === b[0] && a[1] === b[1];
    for (let guard = 0; guard < 50 && covered.size < comp.size; guard++) {
      // the best way in: join a round that adds tiles at a meeting tile where the walk does not have to turn straight back
      let best = null;
      for (const p of order) {
        for (let h = 0; h < 4; h++) {
          if (!open(p, h)) continue;
          const O = round(p, h);
          if (O.every((q) => covered.has(key(q[0], q[1])))) continue;
          for (let i = 0; i < O.length; i++) {
            if (!covered.has(key(O[i][0], O[i][1]))) continue;
            const R = O.slice(i).concat(O.slice(0, i));
            for (let at = 0; at < walk.length; at++) {
              if (!same(walk[at], R[0])) continue;
              const before = walk[(at + walk.length - 1) % walk.length], after = walk[(at + 1) % walk.length];
              const turns = (same(before, R[1]) ? 1 : 0) + (same(R[R.length - 1], after) ? 1 : 0);
              const gain = O.filter((q) => !covered.has(key(q[0], q[1]))).length;
              if (!best || turns < best.turns || (turns === best.turns && gain > best.gain)) best = { O, R, at, turns, gain };
            }
          }
        }
      }
      if (!best) break;
      walk = walk.slice(0, best.at + 1).concat(best.R.slice(1), [best.R[0]], walk.slice(best.at + 1));
      best.O.forEach((q) => covered.add(key(q[0], q[1])));
    }
    // begin at his own tile (the visit that leads on in the direction he faces)
    let at = walk.findIndex((q, i) => q[0] === g.x && q[1] === g.y && (() => { const n = walk[(i + 1) % walk.length]; return n[0] === g.x + DIRS[TURN[startH]][0] && n[1] === g.y + DIRS[TURN[startH]][1]; })());
    if (at < 0) at = walk.findIndex((q) => q[0] === g.x && q[1] === g.y);
    const seq = walk.slice(at + 1).concat(walk.slice(0, at));
    return seq.map((q) => [q[0], q[1]]).concat([[g.x, g.y]]);
  }

  function toDef() {
    const plan = [];
    for (let y = 0; y < M.h; y++) {
      let row = '';
      for (let x = 0; x < M.w; x++) row += M.floor[idx(x, y)] ? 'a' : '.';
      plan.push(row);
    }
    const walls = [];
    for (const key of M.wv) { const [x, y] = key.split(',').map(Number); if (isFloor(x - 1, y) && isFloor(x, y)) walls.push(`v${x}:${y}`); }
    for (const key of M.wh) { const [x, y] = key.split(',').map(Number); if (isFloor(x, y - 1) && isFloor(x, y)) walls.push(`h${y}:${x}`); }
    const doors = [];
    for (const key of M.dv) { const [x, y] = key.split(',').map(Number); if (isFloor(x - 1, y) && isFloor(x, y)) doors.push(`v${x}:${y}`); }
    for (const key of M.dh) { const [x, y] = key.split(',').map(Number); if (isFloor(x, y - 1) && isFloor(x, y)) doors.push(`h${y}:${x}`); }
    const items = {};
    if (M.E.length) items.E = M.E.map((p) => p.join(','));
    if (M.S) items.$ = M.S.join(',');
    const def = { name: M.name, plan, walls, items, furniture: M.furn.map((f) => `${f.type} ${f.x},${f.y}`) };
    if (doors.length) def.doors = { '+': doors };
    if (M.S && M.Sf) def.safeFront = M.Sf;
    def.guards = M.guards.map((g) => {
      const o = { at: [g.x, g.y], dir: g.dir };
      const walk = walkOf(g);
      if (walk.length) o.route = walk;
      if (g.route.length) o.tiles = g.route.map((p) => p.slice()); // the painted tiles, so the editor can show them again
      return o;
    });
    return def;
  }

  function fromDef(def) {
    const L = E.parseLevel(def);
    M = blank(L.w, L.h);
    M.name = def.name || '';
    for (let i = 0; i < L.rooms.length; i++) M.floor[i] = L.rooms[i] ? 1 : 0;
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        if (!isFloor(x, y)) continue;
        if (x > 0 && isFloor(x - 1, y)) { const t = L.edges[E.edgeId(L, x, y, 'l')]; if (t === '#') M.wv.add(`${x},${y}`); else if (t === '+') M.dv.add(`${x},${y}`); }
        if (y > 0 && isFloor(x, y - 1)) { const t = L.edges[E.edgeId(L, x, y, 'u')]; if (t === '#') M.wh.add(`${x},${y}`); else if (t === '+') M.dh.add(`${x},${y}`); }
        const c = L.cells[idx(x, y)];
        if (c === 'E') M.E.push([x, y]);
        if (c === '$') { M.S = [x, y]; M.Sf = def.safeFront || null; }
      }
    }
    for (const spec of def.furniture || []) {
      const m = /^(\w+) (\d+),(\d+)(?: (\d+)x(\d+))?$/.exec(spec);
      if (!m) continue;
      for (let yy = 0; yy < +(m[5] || 1); yy++) for (let xx = 0; xx < +(m[4] || 1); xx++) M.furn.push({ type: m[1], x: +m[2] + xx, y: +m[3] + yy });
    }
    M.guards = (def.guards || []).map((g) => ({ x: g.at[0], y: g.at[1], dir: g.dir || 'd', route: (g.tiles || g.route || []).map((p) => p.slice()) }));
  }

  function resize(w, h) {
    const old = M;
    M = blank(w, h);
    M.name = old.name;
    const keep = (x, y) => x < w && y < h;
    for (let y = 0; y < Math.min(h, old.h); y++) for (let x = 0; x < Math.min(w, old.w); x++) M.floor[y * w + x] = old.floor[y * old.w + x];
    for (const k of old.wv) { const [x, y] = k.split(',').map(Number); if (keep(x, y)) M.wv.add(k); }
    for (const k of old.wh) { const [x, y] = k.split(',').map(Number); if (keep(x, y)) M.wh.add(k); }
    for (const k of old.dv) { const [x, y] = k.split(',').map(Number); if (keep(x, y)) M.dv.add(k); }
    for (const k of old.dh) { const [x, y] = k.split(',').map(Number); if (keep(x, y)) M.dh.add(k); }
    M.E = old.E.filter((p) => keep(...p));
    M.S = old.S && keep(...old.S) ? old.S : null;
    M.Sf = M.S ? old.Sf : null;
    M.furn = old.furn.filter((f) => keep(f.x, f.y));
    M.guards = old.guards.filter((g) => keep(g.x, g.y)).map((g) => ({ ...g, route: g.route.filter((p) => keep(p[0], p[1])) }));
    sel = -1;
  }

  /* ---------- tools ---------- */
  const TOOLS = [
    ['floor', 'Floor', 'Click or drag to add floor. Start on a floor tile to erase floor.'],
    ['wall', 'Wall', 'Click an edge between two floor tiles to add or remove a wall. Outer walls are automatic.'],
    ['door', 'Door', 'Click an edge between two floor tiles for an automatic door: it opens only while someone passes, and blocks sight. Click again to remove.'],
    ['entrance', 'Entrance', 'Click a floor tile next to the outside to add an entrance. Every entrance is also an exit, and the player chooses which one to come in by. Click an entrance again to remove it.'],
    ['safe', 'Safe', 'Click a floor tile for the safe. It opens only from the tile in front of its door: click the safe again to turn the door to its other side.'],
    ['furniture', 'Furniture', 'Click to place the chosen piece, click it again to remove. It blocks walking and sight.'],
    ['guard', 'Guard', 'Click a free tile to add a guard. Click a guard to select him; click again to turn him.'],
    ['route', 'Patrol route', 'Choose a guard with the numbered buttons, then paint the tiles he walks (click or drag). Click a painted tile again to take it off. At the end he walks back the same way; paint his own tile last to make the round a loop. Click his number again to put his route away.'],
    ['erase', 'Erase', 'Click a tile to remove what is on it (guard, furniture, entrance, safe).'],
  ];
  let tool = 'floor', sel = -1;
  const toolBox = $('#tools');
  for (const [id, label] of TOOLS) {
    const b = document.createElement('button');
    b.textContent = label; b.dataset.tool = id;
    b.onclick = () => { tool = id; paintTools(); draw2d(); };
    toolBox.appendChild(b);
  }
  function paintTools() {
    for (const b of toolBox.children) b.classList.toggle('on', b.dataset.tool === tool);
    $('#hint').textContent = TOOLS.find((t) => t[0] === tool)[2];
  }

  /* clearing a tile of everything standing on it, except patrol waypoints */
  function clearTile(x, y) {
    M.E = M.E.filter((p) => !same(p, x, y));
    if (same(M.S, x, y)) { M.S = null; M.Sf = null; }
    const f = furnAt(x, y); if (f >= 0) M.furn.splice(f, 1);
    const g = guardAt(x, y); if (g >= 0) { M.guards.splice(g, 1); if (sel === g) sel = -1; else if (sel > g) sel--; }
  }
  function dropWaypoints(x, y) { for (const g of M.guards) g.route = g.route.filter((p) => !(p[0] === x && p[1] === y)); }

  function setFloor(x, y, on) {
    if (!(x >= 0 && y >= 0 && x < M.w && y < M.h) || !!M.floor[idx(x, y)] === on) return;
    M.floor[idx(x, y)] = on ? 1 : 0;
    if (!on) { clearTile(x, y); dropWaypoints(x, y); }
  }

  /* a guard's route is the list of tiles painted for him, in the order they were painted */
  const routeIndex = (x, y) => (sel >= 0 ? M.guards[sel].route.findIndex((p) => p[0] === x && p[1] === y) : -1);
  function setRouteTile(x, y, on) {
    if (sel < 0 || !isFloor(x, y) || furnAt(x, y) >= 0) return;
    const r = M.guards[sel].route, i = routeIndex(x, y);
    if (on && i < 0) r.push([x, y]);
    else if (!on && i >= 0) r.splice(i, 1);
  }
  function clickTile(x, y, first) {
    if (tool === 'floor') return;
    if (!isFloor(x, y)) return;
    if (tool === 'entrance') { if (M.E.some((p) => same(p, x, y))) M.E = M.E.filter((p) => !same(p, x, y)); else { clearTile(x, y); M.E.push([x, y]); } }
    else if (tool === 'safe') {
      // click the safe again to turn its door to the other visible side
      if (same(M.S, x, y)) M.Sf = (L && L.safeFront === 'r') ? 'd' : 'r';
      else { clearTile(x, y); M.S = [x, y]; M.Sf = null; }
    }
    else if (tool === 'furniture') {
      const f = furnAt(x, y);
      if (f >= 0) { const n = FURN.indexOf(M.furn[f].type) + 1; if (n < FURN.length) M.furn[f].type = FURN[n]; else M.furn.splice(f, 1); } else { clearTile(x, y); M.furn.push({ type: FURN[0], x, y }); dropWaypoints(x, y); }
    } else if (tool === 'guard') {
      const g = guardAt(x, y);
      if (g >= 0) { if (sel === g) M.guards[g].dir = TURN[(TURN.indexOf(M.guards[g].dir) + 1) % 4]; sel = g; }
      else { clearTile(x, y); M.guards.push({ x, y, dir: 'd', route: [] }); sel = M.guards.length - 1; }
    } else if (tool === 'route') {
      if (sel >= 0) setRouteTile(x, y, routeIndex(x, y) < 0);
    } else if (tool === 'erase') {
      clearTile(x, y); dropWaypoints(x, y);
    }
  }

  /* the wall tool: the tile edge nearest to the pointer (fu, fv in tile units) */
  function edgeAt(fu, fv) {
    const x = Math.floor(fu), y = Math.floor(fv), dx = fu - x, dy = fv - y;
    if (x < 0 || y < 0 || x >= M.w || y >= M.h) return null;
    const best = [[dx, 'l'], [1 - dx, 'r'], [dy, 'u'], [1 - dy, 'd']].sort((p, q) => p[0] - q[0])[0];
    if (best[0] > 0.3) return null;
    const side = best[1];
    if (side === 'l') return { set: M.wv, dset: M.dv, key: `${x},${y}`, a: [x - 1, y], b: [x, y] };
    if (side === 'r') return { set: M.wv, dset: M.dv, key: `${x + 1},${y}`, a: [x, y], b: [x + 1, y] };
    if (side === 'u') return { set: M.wh, dset: M.dh, key: `${x},${y}`, a: [x, y - 1], b: [x, y] };
    return { set: M.wh, dset: M.dh, key: `${x},${y + 1}`, a: [x, y], b: [x, y + 1] };
  }

  /* ---------- editing right on the game's own picture ---------- */
  let hover = null, hoverEdge = null;
  const edgeTool = () => tool === 'wall' || tool === 'door';
  // an edge is a wall, a door or open, never two at once
  function setEdge(ed, on) {
    const [mine, other] = tool === 'door' ? [ed.dset, ed.set] : [ed.set, ed.dset];
    if (on) { mine.add(ed.key); other.delete(ed.key); } else mine.delete(ed.key);
  }
  const hasEdge = (ed) => (tool === 'door' ? ed.dset : ed.set).has(ed.key);
  const draw2d = () => {};

  /* where the editing hints sit on screen: same transform as the game's drawing */
  function overlay(c, canvas, now) {
    const dpr = canvas.width / canvas.clientWidth || 1;
    c.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom,
      dpr * (canvas.clientWidth / 2 - cam.x * cam.zoom), dpr * (canvas.clientHeight / 2 - cam.y * cam.zoom));
    const P = (u, v, z = 0) => R.project(u, v, z);
    const diamond = (x, y, inset, fill, stroke, width) => {
      const pts = [P(x + inset, y + inset), P(x + 1 - inset, y + inset), P(x + 1 - inset, y + 1 - inset), P(x + inset, y + 1 - inset)];
      c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.closePath();
      if (fill) { c.fillStyle = fill; c.fill(); }
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
    };
    // the ground plan: empty tiles are dotted, so there is something to click on
    c.setLineDash([3, 5]);
    for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) {
      if (!M.floor[idx(x, y)]) diamond(x, y, 0.04, 'rgba(120,130,160,.10)', 'rgba(90,100,130,.55)', 1.2);
    }
    c.setLineDash([]);
    if (anim || playing || mine || (cursor > 0)) return;
    // routes show only while building one: the chosen guard's tiles are coloured
    if (tool === 'route' || tool === 'guard') M.guards.forEach((g, i) => { if (i === sel) diamond(g.x, g.y, 0.06, 'rgba(255,122,61,.22)', '#ff7a3d', 3); });
    if (tool === 'route') {
      if (sel >= 0) for (const q of M.guards[sel].route) diamond(q[0], q[1], 0.07, 'rgba(255,122,61,.5)', '#ff7a3d', 2.5);
      M.guards.forEach((g, i) => {
        const [bx, by] = P(g.x + 0.5, g.y + 0.5, 1.15);
        c.fillStyle = i === sel ? '#ff7a3d' : '#2f395a'; c.beginPath(); c.arc(bx, by, 11, 0, 7); c.fill();
        c.fillStyle = i === sel ? '#141a2b' : '#ece8df'; c.font = 'bold 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(i + 1, bx, by + 0.5);
      });
    }
    if (hover && !edgeTool()) diamond(hover[0], hover[1], 0.03, 'rgba(255,122,61,.25)', '#ff7a3d', 2.5);
    if (edgeTool() && hoverEdge) {
      const [x, y] = hoverEdge.key.split(',').map(Number), vertical = hoverEdge.set === M.wv;
      c.strokeStyle = '#ff7a3d'; c.lineWidth = 6; c.lineCap = 'round';
      c.beginPath();
      c.moveTo(...P(x, y, 0.32)); c.lineTo(...P(vertical ? x : x + 1, vertical ? y + 1 : y, 0.32));
      c.stroke();
    }
  }

  /* pointer handling: drags paint floor and walls */
  let drag = null;
  const tileOf = (e) => {
    const r = view.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const wx = cam.x + (sx - view.clientWidth / 2) / cam.zoom, wy = cam.y + (sy - view.clientHeight / 2) / cam.zoom;
    const [fu, fv] = R.unproject(wx, wy);
    return { fu, fv, x: Math.floor(fu), y: Math.floor(fv) };
  };
  view.addEventListener('pointerdown', (e) => {
    if (mine) return;
    const t = tileOf(e);
    view.setPointerCapture(e.pointerId);
    if (tool === 'floor') {
      if (t.x < 0 || t.y < 0 || t.x >= M.w || t.y >= M.h) return;
      drag = { mode: 'floor', on: !isFloor(t.x, t.y), last: [t.x, t.y] };
      setFloor(t.x, t.y, drag.on);
    } else if (edgeTool()) {
      const ed = edgeAt(t.fu, t.fv);
      if (!ed || !isFloor(...ed.a) || !isFloor(...ed.b)) return;
      drag = { mode: 'wall', on: !hasEdge(ed) };
      setEdge(ed, drag.on);
    } else if (tool === 'route') {
      if (sel < 0 || t.x < 0 || t.y < 0 || t.x >= M.w || t.y >= M.h) return;
      drag = { mode: 'route', on: routeIndex(t.x, t.y) < 0 };
      setRouteTile(t.x, t.y, drag.on);
    } else {
      drag = { mode: 'click' };
      clickTile(t.x, t.y, true);
    }
    changed();
  });
  view.addEventListener('pointermove', (e) => {
    const t = tileOf(e);
    hover = t.x >= 0 && t.y >= 0 && t.x < M.w && t.y < M.h ? [t.x, t.y] : null;
    hoverEdge = edgeTool() ? edgeAt(t.fu, t.fv) : null;
    if (hoverEdge && !(isFloor(...hoverEdge.a) && isFloor(...hoverEdge.b))) hoverEdge = null;
    if (drag && drag.mode === 'floor' && hover) {
      // fill the line from the previous tile, so a fast drag leaves no gaps
      const [x0, y0] = drag.last, steps = Math.max(Math.abs(hover[0] - x0), Math.abs(hover[1] - y0), 1);
      for (let i = 1; i <= steps; i++) setFloor(Math.round(x0 + (hover[0] - x0) * i / steps), Math.round(y0 + (hover[1] - y0) * i / steps), drag.on);
      drag.last = hover.slice(); changed();
    } else if (drag && drag.mode === 'wall' && hoverEdge) { setEdge(hoverEdge, drag.on); changed(); }
    else if (drag && drag.mode === 'route' && hover) { setRouteTile(hover[0], hover[1], drag.on); changed(); }
  });
  view.addEventListener('pointerup', () => { drag = null; });
  view.addEventListener('pointerleave', () => { hover = null; hoverEdge = null; });

  /* ---------- checks ---------- */
  function problemsOf(L) {
    const out = [];
    if (!M.floor.some(Boolean)) out.push('Draw some floor first.');
    if (!M.E.length) out.push('Place an entrance.');
    if (!M.S) out.push('Place the safe.');
    if (M.E.some((e) => !['u', 'r', 'd', 'l'].some((d) => !isFloor(e[0] + DIRS[d][0], e[1] + DIRS[d][1])))) out.push('An entrance does not touch the outside.');
    M.guards.forEach((g, i) => {
      if (walkOf(g).length && g.loose) out.push(`Guard ${i + 1}: part of his route is not joined to the rest.`);
      if (!walkOf(g).length) {
        const [dx, dy] = DIRS[g.dir], x = g.x + dx, y = g.y + dy;
        const wall = !isFloor(x, y) || (L && (['#', '+'].includes(E.edgeAt(L, g.x, g.y, g.dir)) || ['C', 'F'].includes(E.cellAt(L, x, y))));
        if (wall) out.push(`Guard ${i + 1} stares at a wall.`);
      }
    });
    if (L && M.S && L.safeFront) {
      const [fx, fy] = [M.S[0] + DIRS[L.safeFront][0], M.S[1] + DIRS[L.safeFront][1]];
      if (!isFloor(fx, fy) || E.edgeAt(L, M.S[0], M.S[1], L.safeFront) === '#' || ['#', 'C', 'F'].includes(E.cellAt(L, fx, fy))) out.push('Nothing can stand in front of the safe: click it with the Safe tool to turn its door.');
    }
    if (L && M.E.length && M.S) {
      // the safe must be reachable by walking from every entrance
      for (const e0 of M.E) {
        const seen = new Set([`${e0[0]},${e0[1]}`]), q = [e0];
        for (let k = 0; k < q.length; k++) {
          for (const d of TURN) {
            const [x, y] = [q[k][0] + DIRS[d][0], q[k][1] + DIRS[d][1]], key = `${x},${y}`;
            if (seen.has(key) || x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
            const c = E.cellAt(L, x, y);
            if (c === '#' || c === 'C' || c === 'F' || E.edgeAt(L, q[k][0], q[k][1], d) === '#') continue;
            seen.add(key); q.push([x, y]);
          }
        }
        if (!seen.has(`${M.S[0]},${M.S[1]}`)) { out.push('The safe cannot be reached from every entrance.'); break; }
      }
    }
    return out;
  }

  /* ---------- the model changed ---------- */
  let worker = null;
  function changed() {
    if (mine) { mine = false; $('#mine').textContent = 'Play it myself'; $('#mine').classList.remove('on'); $('#view').hidden = false; $('#gameframe').hidden = true; $('#gameframe').src = 'about:blank'; }
    const wasWatching = watching;
    watching = false;
    sel = Math.min(sel, M.guards.length - 1);
    if (typeof paintList === 'function') paintList();
    stopSolver();
    sol = null;
    const def = toDef();
    try { localStorage.setItem(DRAFT, JSON.stringify(def)); } catch (e) { /* ignore */ }
    L = null; let err = '';
    let seen = def;
    if (!M.E.length) { // the picture needs an entrance: borrow a free tile until a real one is placed
      let spot = null;
      for (let y = 0; y < M.h && !spot; y++) for (let x = 0; x < M.w && !spot; x++) if (isFloor(x, y) && furnAt(x, y) < 0 && guardAt(x, y) < 0 && !same(M.S, x, y)) spot = [x, y];
      if (spot) seen = { ...def, items: { ...def.items, E: spot.join(',') } };
    }
    if (M.E.length || seen !== def) { try { L = E.parseLevel(seen); } catch (e) { err = e.message; } }
    const problems = problemsOf(L);
    if (err) problems.push(err);
    $('#msg').textContent = problems.length ? problems[0] : 'Ready. Press "Find the fastest solution".';
    cur = L ? { states: [E.initialState(L)], results: [] } : null;
    cursor = 0; anim = null; playing = false;
    box = { x0: R.project(0, M.h)[0] - 70, x1: R.project(M.w, 0)[0] + 70, y0: R.project(0, 0, 1.4)[1] - 20, y1: R.project(M.w, M.h, -0.22)[1] + 50 };
    $('#solve').disabled = !(L && M.E.length && M.S);
    $('#watch').disabled = !(L && M.guards.length);
    if (wasWatching && L && M.guards.length) startWatch();
    $('#watch').textContent = watching ? 'Stop watching' : 'Watch guards';
    syncControls();
  }

  /* ---------- watching the guards: the thief stays away, the guards walk their rounds ---------- */
  function startWatch() {
    const s0 = E.initialState(L);
    s0.x = -50; s0.y = -50; s0.spotted = 0;
    s0.guards = L.guards.map((g) => ({ ...g }));
    cur = { states: [s0], results: [] }; cursor = 0; anim = null; playing = false; sol = null;
    watching = true;
    $('#msg').textContent = 'Guards on their rounds. Edit freely, or press Stop.';
    $('#watch').textContent = 'Stop watching';
  }
  function stopWatch() {
    if (!watching) return;
    watching = false;
    cur = { states: [E.initialState(L)], results: [] }; cursor = 0; anim = null;
    $('#watch').textContent = 'Watch guards';
    $('#msg').textContent = 'Ready. Press "Find the fastest solution".';
  }
  $('#watch').onclick = () => { if (mine) setMine(false); if (watching) stopWatch(); else if (L && M.guards.length) startWatch(); };

  /* ---------- solver ---------- */
  function stopSolver() { if (worker) { worker.terminate(); worker = null; } $('#solve').textContent = 'Find the fastest solution'; }
  $('#solve').onclick = () => {
    if (mine) setMine(false);
    if (worker) { stopSolver(); $('#msg').textContent = 'Stopped.'; return; }
    stopWatch();
    if (!L || !M.E.length || !M.S) return;
    $('#solve').textContent = 'Stop';
    $('#msg').textContent = 'Searching…';
    const def = toDef();
    worker = new Worker('editor-solver.js?' + Date.now());
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.progress) { $('#msg').textContent = `Searching… ${m.depth} turns deep, ${m.states.toLocaleString()} situations checked`; return; }
      stopSolver();
      if (m.error) { $('#msg').textContent = 'Error: ' + m.error; return; }
      if (!m.solved) {
        $('#msg').textContent = m.gaveUp
          ? `Gave up after ${m.states.toLocaleString()} situations. Try a bigger search limit, or a smaller level.`
          : `No solution exists. (${m.states.toLocaleString()} situations checked)`;
        return;
      }
      const states = [E.initialState(L, m.start || 0)], results = [];
      for (const a of m.path) { const r = E.takeTurn(L, states[states.length - 1], a); results.push(r); states.push(r.state); }
      sol = { path: m.path, states, results, turns: m.path.length };
      watching = false; $('#watch').textContent = 'Watch guards';
      cur = sol; cursor = 0; anim = null; playing = true; lastTick = performance.now();
      syncControls();
    };
    worker.postMessage({ def, quiet: false, limit: 1000000 });
  };
  /* ---------- playback ---------- */
  let box = null, lastTick = 0, animStart = 0;
  const speed = () => 1;

  function syncControls() {
    $('#play').disabled = !sol;
    $('#play').textContent = playing ? 'Pause' : 'Play';
    const s = cur && cur.states[cursor];
    if (sol && s) $('#msg').textContent = `Fastest solution: ${sol.turns} turns` + (cur === sol ? ` · turn ${cursor}` : '');
  }

  function startTurn(a) { // manual or stepped turn from the cursor
    if (!cur || anim) return;
    const prev = cur.states[cursor];
    if (prev.status !== 'play') return;
    if (cursor === cur.states.length - 1) {
      const r = E.takeTurn(L, prev, a);
      if (r.refused) return;
      if (cur === sol) cur = { states: sol.states.slice(), results: sol.results.slice() };
      cur.states.push(r.state); cur.results.push(r);
    } else if (cur !== sol || a !== sol.path[cursor]) {
      // playing something else than the stored line: cut it off here
      const r = E.takeTurn(L, prev, a);
      if (r.refused) return;
      cur = { states: cur.states.slice(0, cursor + 1), results: cur.results.slice(0, cursor) };
      cur.states.push(r.state); cur.results.push(r);
    }
    anim = { start: performance.now() };
  }

  /* ---------- playing it yourself: the real game, with this level ---------- */
  function setMine(on) {
    if (on && (!L || !M.E.length || !M.S)) { $('#msg').textContent = 'Place the entrance and the safe first.'; return; }
    stopWatch(); stopSolver();
    mine = on;
    $('#mine').textContent = on ? 'Back to editing' : 'Play it myself';
    $('#mine').classList.toggle('on', on);
    $('#view').hidden = on; $('#gameframe').hidden = !on;
    if (on) {
      localStorage.setItem('sneak.test.level', JSON.stringify(toDef()));
      $('#gameframe').src = '../index.html?test=1&t=' + Date.now();
      $('#msg').textContent = 'The real game, with your level.';
    } else {
      $('#gameframe').src = 'about:blank';
      cur = { states: [E.initialState(L)], results: [] }; cursor = 0; anim = null; playing = false;
      $('#msg').textContent = 'Ready. Press "Find the fastest solution".';
    }
  }
  $('#mine').onclick = () => setMine(!mine);

  $('#play').onclick = () => {
    if (!sol) return;
    stopWatch();
    if (cur !== sol) { cur = sol; cursor = 0; anim = null; }
    if (!playing && cursor >= sol.path.length) cursor = 0;
    playing = !playing; lastTick = performance.now(); syncControls();
  };
  window.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && document.activeElement.type !== 'range') return;
    const map = { ArrowUp: 'u', w: 'u', ArrowRight: 'r', d: 'r', ArrowDown: 'd', s: 'd', ArrowLeft: 'l', a: 'l', ' ': 'wait' };
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (cur && cursor > 0 && !anim) { cursor--; playing = false; if (cur !== sol && cursor < cur.states.length - 1) { cur = { states: cur.states.slice(0, cursor + 1), results: cur.results.slice(0, cursor) }; } syncControls(); }
      return;
    }
    const a = map[e.key] || map[e.key.toLowerCase()];
    if (!a || !L) return;
    e.preventDefault();
    stopWatch();
    playing = false; startTurn(a); syncControls();
  });

  function fitView() {
    const dpr = window.devicePixelRatio || 1, w = view.clientWidth, h = view.clientHeight;
    if (view.width !== Math.round(w * dpr) || view.height !== Math.round(h * dpr)) { view.width = Math.round(w * dpr); view.height = Math.round(h * dpr); }
    if (box) {
      cam.zoom = Math.min((w - 16) / (box.x1 - box.x0), (h - 24) / (box.y1 - box.y0), 2.4);
      cam.x = (box.x0 + box.x1) / 2; cam.y = (box.y0 + box.y1) / 2;
    }
  }

  window.SNEAK_EDITOR = { walkOf, clickTile, setTool: (t) => { tool = t; }, get sel() { return sel; }, get M() { return M; } }; // for checking
  let pickKey = '';
  function syncPicker() {
    if (!M) return;
    const box = $('#picker'), key = tool + '|' + M.guards.length + '|' + sel;
    if (key === pickKey) return;
    pickKey = key;
    box.innerHTML = '';
    if (tool !== 'route') return;
    if (!M.guards.length) { box.textContent = 'Add a guard first (Guard tool).'; return; }
    box.append('Guard: ');
    M.guards.forEach((g, i) => {
      const b = document.createElement('button');
      b.textContent = i + 1; b.className = i === sel ? 'on' : '';
      b.title = i === sel ? 'Put his route away' : 'Draw the route of this guard';
      b.onclick = () => { sel = sel === i ? -1 : i; };
      box.append(b);
    });
  }
  const syncLoop = syncPicker;
  function frame(now) {
    fitView(); syncLoop();
    if (!L || !cur) {
      vctx.setTransform(1, 0, 0, 1, 0, 0);
      vctx.clearRect(0, 0, view.width, view.height);
      if (M) overlay(vctx, view, now);
      requestAnimationFrame(frame); return;
    }
    if (watching && !anim) { // endless rounds: always one more turn of waiting
      cur = { states: [cur.states[cur.states.length - 1]], results: [] }; cursor = 0;
      startTurn('wait');
    }
    // playback: start the next turn when idle
    if (playing && !anim && cursor < cur.states.length - 1 && cur.states[cursor].status === 'play') anim = { start: now };
    if (playing && !anim && cursor >= cur.states.length - 1) { playing = false; syncControls(); }
    let t = 1;
    if (anim) {
      t = Math.min(1, (now - anim.start) * speed() / TURN_MS);
      if (t >= 1) { cursor++; anim = null; t = 1; syncControls(); }
    }
    const i = anim ? cursor : Math.max(0, cursor);
    const show = anim ? { prev: cur.states[i], next: cur.states[i + 1], mid: cur.results[i].mid, t } : { prev: cur.states[i], next: cur.states[i], mid: cur.states[i], t: 1 };
    const lightState = anim && t < 0.75 ? show.mid : show.next;
    R.draw(vctx, view, cam, {
      L, theme: R.themeOf(0), prev: show.prev, mid: show.mid, next: show.next, t: show.t,
      tiles: E.visibleTiles(L, lightState), moves: [], particles: [], time: now,
    });
    overlay(vctx, view, now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  $('#clear').onclick = () => { if (confirm('Start a new empty level?')) { M = blank(12, 12); sel = -1; changed(); } };
  /* ---------- saved levels: kept in the repository itself (editor-levels.json) ----------
   * Reading needs nothing. Writing needs a GitHub token, asked for once and kept only in this browser. */
  const API = 'https://api.github.com/repos/tuvia-bahat/sneak/contents/editor-levels.json';
  const CACHE = 'sneak.editor.levels', TOKEN = 'sneak.editor.token';
  const say = (t) => { $('#msg').textContent = t; };
  let store = { order: [], defs: {} };
  try { const t = JSON.parse(localStorage.getItem(CACHE)); if (t && t.defs && t.order) store = t; } catch (e) { /* ignore */ }
  let names = store.order;
  const b64d = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
  const b64e = (t) => { let r = ''; new TextEncoder().encode(t).forEach((c) => { r += String.fromCharCode(c); }); return btoa(r); };
  const head = () => { const t = localStorage.getItem(TOKEN); return { Accept: 'application/vnd.github+json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }; };
  async function pull() {
    const r = await fetch(API + '?ref=main&t=' + Date.now(), { headers: head(), cache: 'no-store' });
    if (r.status === 404) return { st: { order: [], defs: {} }, sha: null };
    if (!r.ok) throw new Error('GitHub said ' + r.status);
    const j = await r.json(), t = JSON.parse(b64d(j.content));
    return { st: { order: t.order || [], defs: t.defs || {} }, sha: j.sha };
  }
  function adopt(st) {
    store = st; names = st.order;
    localStorage.setItem(CACHE, JSON.stringify(st));
    paintList();
  }
  function load() {
    // without a token the levels live in this browser; the file on GitHub only fills an empty list
    if (!localStorage.getItem(TOKEN) && store.order.length) return;
    pull().then((r) => adopt(r.st)).catch((e) => say('Could not reach GitHub (' + e.message + '); showing the last copy.'));
  }
  /* change the saved levels. With a GitHub token (optional, set with the Sync button) the change goes
   * to the file in the repository; without one it is kept in this browser. */
  async function update(change, done, label) {
    const token = localStorage.getItem(TOKEN);
    if (!token) {
      const st = JSON.parse(JSON.stringify(store));
      change(st); adopt(st); say(done + ' (in this browser)');
      return true;
    }
    say('Saving…');
    try {
      const { st, sha } = await pull();
      change(st);
      const r = await fetch(API, {
        method: 'PUT', headers: head(),
        body: JSON.stringify({ message: 'Editor: ' + label, branch: 'main', content: b64e(JSON.stringify(st, null, 1)), ...(sha ? { sha } : {}) }),
      });
      if (r.status === 401 || r.status === 403 || r.status === 404) { localStorage.removeItem(TOKEN); throw new Error('GitHub refused the token, so it was forgotten'); }
      if (!r.ok) throw new Error('GitHub said ' + r.status);
      adopt(st); say(done + ' (on GitHub)');
      return true;
    } catch (e) { say('Could not save: ' + e.message); load(); return false; }
  }
  $('#sync').onclick = () => {
    const t = (prompt('Optional: paste a GitHub token to keep the levels on GitHub for every device. Leave empty to keep them in this browser only.') || '').trim();
    if (t) {
      localStorage.setItem(TOKEN, t);
      // what is saved in this browser goes up to GitHub first (this browser's levels win), then the list lives there
      const mine = JSON.parse(JSON.stringify(store));
      update((st) => {
        st.defs = { ...st.defs, ...mine.defs };
        st.order = mine.order.concat(st.order.filter((k) => !mine.order.includes(k)));
      }, 'Sync is on: ' + mine.order.length + ' levels are on GitHub', 'sync levels');
    } else { localStorage.removeItem(TOKEN); say('Levels stay in this browser.'); }
  };
  /* a level opened from the list is saved over itself; anything else becomes a new level at the end */
  function saveLevel(asNew) {
    const key = !asNew && M.name && store.defs[M.name] ? M.name : 'l' + Date.now().toString(36);
    M.name = key;
    const def = toDef();
    const at = names.includes(key) ? names.indexOf(key) + 1 : names.length + 1;
    update((st) => { st.defs[key] = def; if (!st.order.includes(key)) st.order.push(key); }, 'Saved as level ' + at, 'save level');
  }
  $('#save').onclick = () => saveLevel(false);
  $('#savenew').onclick = () => saveLevel(true);
  function syncSave() {
    const at = M && M.name ? names.indexOf(M.name) : -1;
    $('#save').textContent = at >= 0 ? `Save changes to level ${at + 1}` : 'Save as a new level';
    $('#savenew').hidden = at < 0;
  }
  function refreshList() { names = store.order; paintList(); }
  function paintList() {
    const box = $('#list');
    box.innerHTML = names.length ? '' : '<div class="empty">Nothing saved yet. Use "Save level".</div>';
    names.forEach((n, i) => {
      const row = document.createElement('div');
      row.className = 'lv' + (M && n === M.name ? ' cur' : '');
      const mk = (text, title, fn, cls) => { const b = document.createElement('button'); b.textContent = text; b.title = title; b.className = cls; b.onclick = fn; return b; };
      const num = document.createElement('span'); num.className = 'n'; num.textContent = i + 1;
      row.append(num, mk('Level ' + (i + 1), 'Open this level', () => openSaved(n), 't'),
        mk('▲', 'Move up (a lower number)', () => move(i, -1), 'm'), mk('▼', 'Move down', () => move(i, 1), 'm'),
        mk('✕', 'Delete', () => {
          if (!confirm(`Delete level ${i + 1}?`)) return;
          update((st) => { delete st.defs[n]; st.order = st.order.filter((x) => x !== n); }, 'Deleted', 'delete level');
        }, 'm'));
      box.appendChild(row);
    });
    syncSave();
  }
  function move(i, d) {
    const j = i + d;
    if (j < 0 || j >= names.length) return;
    const a = names[i], b = names[j];
    update((st) => { const x = st.order.indexOf(a), y = st.order.indexOf(b); if (x >= 0 && y >= 0) [st.order[x], st.order[y]] = [st.order[y], st.order[x]]; }, 'New order saved', 'reorder');
  }
  function openSaved(n) {
    const def = store.defs[n];
    if (!def) return;
    def.name = n; fromDef(JSON.parse(JSON.stringify(def))); sel = -1; changed(); paintList();
  }
  $('#copyall').onclick = () => {
    if (!store.order.length) { say('Nothing saved yet.'); return; }
    const text = JSON.stringify(store.order.map((n, i) => ({ number: i + 1, level: store.defs[n] })), null, 1);
    navigator.clipboard.writeText(text).then(() => say('Copied ' + store.order.length + ' levels.'), () => { prompt('Copy all levels:', text); });
  };

  $('#copy').onclick = () => {
    const def = toDef(), text = JSON.stringify(def, null, 1);
    navigator.clipboard.writeText(text).then(() => { $('#msg').textContent = 'Level copied.'; }, () => { prompt('Copy the level:', text); });
  };

  /* ---------- start ---------- */
  function boot() {
    paintTools(); refreshList(); load();
    let def = null;
    try { def = JSON.parse(localStorage.getItem(DRAFT)); } catch (e) { /* ignore */ }
    M = blank(12, 12);
    if (def && def.plan) { try { fromDef(def); } catch (e) { M = blank(12, 12); } }
    changed();
  }
  const script = document.createElement('script');
  script.src = '../js/levels.js';
  script.onload = boot;
  document.head.appendChild(script);
})();
