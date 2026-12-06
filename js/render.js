/* SNEAK – canvas renderer: a minimal isometric model.
 * Flat floor, low pale walls, plain blocks for obstacles. Only what affects play is drawn.
 *
 * Grid space is (u, v, z) in tiles; the screen shows it as
 *   x = (u*COS - v*SIN) * EDGE        y = (u*SIN + v*COS) * EDGE * PITCH - z * HZ
 * The floor is turned only a little (YAW), so a long floor plan runs down a tall screen.
 */
(function (root) {
  'use strict';

  const EDGE = 46;               // length of a tile side in world units
  const PITCH = 0.88;            // 1 would be straight from above
  const YAW = (16 * Math.PI) / 180;
  const COS = Math.cos(YAW), SIN = Math.sin(YAW);
  const HX = (EDGE * (COS + SIN)) / 2;   // half the width a tile takes on screen
  const HY = HX * PITCH;
  const HZ = 24;   // screen height of one unit of z
  const SLAB = 0.22;
  const WALL = 0.32;
  const DOOR_H = 0.74;   // doors stand taller than the walls: nobody sees through them
  const FRAME = ['#6b778c', '#4d586c', '#3a4354'];
  const WT = 0.05; // half thickness of a wall
  const JAMB = 0.14;   // how much wall stays on each side of a doorway

  const E = root.SNEAK.engine;
  const FONT = '"Segoe UI", Rubik, system-ui, sans-serif';

  /* One quiet palette: pale slate floor, navy walls, warm light, orange for the player. */
  const THEME = {
    floor: '#9ca7c0', grout: '#6b7592', top: '#2c3557', wl: '#222a47', wr: '#171d33',   // dark walls stand out on the pale floor
    left: '#252e46', right: '#1d2539', ink: '#141a2b',
    core: ['#58638a', '#454f73', '#394261'],   // the closed-off inside of the building, a step lighter than its walls
  };
  const themeOf = () => THEME;

  // one see-through layer per watching guard, so tiles watched by several come out stronger
  const LIT = 'rgba(255, 213, 90, 0.46)';   // a single layer is only a little apart from the floor
  const DANGER = 'rgba(232, 92, 80, 0.5)';  // the same for a guard who is after you
  const GOLD = '#ffbe3d';
  const CORAL = '#e5453b';
  const EXIT = '#2fbf8f';
  // electric sliding doors: steel leaves (top, left face, right face); the stripe says what kind
  const STEEL = ['#e9eff5', '#b9c6d4', '#93a2b3'];
  const DOOR = { '+': '#5f6f84', R: '#e4475c', B: '#3b82f6', Z: '#f0a30a', K: '#139e96' };
  const SENSOR = '#4ff0d0';

  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

  const project = (u, v, z = 0) => [(u * COS - v * SIN) * EDGE, (u * SIN + v * COS) * EDGE * PITCH - z * HZ];
  const unproject = (x, y) => {
    const a = x / EDGE, b = y / (EDGE * PITCH);
    return [a * COS + b * SIN, b * COS - a * SIN];
  };

  /* ---------- ways in and out ----------
   * Every entrance and exit cell gets a real opening in the outer wall, with a step
   * outside it. The side facing the viewer is preferred. */
  const STEP = 0.74;   // how far the step sticks out of the building

  function gatesOf(L) {
    const list = [];
    for (let i = 0; i < L.cells.length; i++) {
      if (L.cells[i] !== 'E' && L.cells[i] !== 'X') continue;
      const x = i % L.w, y = Math.floor(i / L.w);
      const side = ['d', 'r', 'l', 'u'].find((d) => !roomAt(L, x + E.DIRS[d][0], y + E.DIRS[d][1]));
      if (!side) continue;
      const [nx, ny] = E.DIRS[side];
      const mu = x + 0.5 + nx * 0.5, mv = y + 0.5 + ny * 0.5; // middle of the opening
      const far = [mu + nx * STEP, mv + ny * STEP];
      list.push({
        x, y, side, entrance: L.cells[i] === 'E', mu, mv, nx, ny,
        edge: E.edgeId(L, x, y, side),
        step: {
          u0: Math.min(mu - Math.abs(ny) * 0.42, far[0] - Math.abs(ny) * 0.42),
          u1: Math.max(mu + Math.abs(ny) * 0.42, far[0] + Math.abs(ny) * 0.42),
          v0: Math.min(mv - Math.abs(nx) * 0.42, far[1] - Math.abs(nx) * 0.42),
          v1: Math.max(mv + Math.abs(nx) * 0.42, far[1] + Math.abs(nx) * 0.42),
        },
      });
    }
    return list;
  }

  /* The step outside, flush with the floor. It lights up once you carry the loot. */
  function drawStep(c, gate, active) {
    const { u0, v0, u1, v1 } = gate.step;
    const colors = active ? ['#43d39c', '#27a878', '#1d8560'] : ['#2c8f6c', '#1f6c51', '#18543f'];
    prism(c, u0, v0, u1, v1, -SLAB, 0, ...colors);
    const [x, y] = project(gate.mu + gate.nx * STEP * 0.52, gate.mv + gate.ny * STEP * 0.52);
    text(c, gate.entrance ? 'IN' : 'EXIT', x, y, 12, active ? '#06321f' : '#e6fff4', 800);
  }

  /* Screen rectangle taken by the building, figures and slab included. */
  function bounds(L) {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let i = 0; i < L.rooms.length; i++) {
      if (!L.rooms[i]) continue;
      const u = i % L.w, v = Math.floor(i / L.w);
      b.x0 = Math.min(b.x0, project(u, v + 1)[0]);
      b.x1 = Math.max(b.x1, project(u + 1, v)[0]);
      b.y0 = Math.min(b.y0, project(u, v, 1.4)[1]);
      b.y1 = Math.max(b.y1, project(u + 1, v + 1, -SLAB)[1]);
    }
    for (const { step } of gatesOf(L)) {
      for (const [u, v] of [[step.u0, step.v0], [step.u1, step.v0], [step.u0, step.v1], [step.u1, step.v1]]) {
        const [x, y] = project(u, v, -SLAB);
        b.x0 = Math.min(b.x0, x);
        b.x1 = Math.max(b.x1, x);
        b.y0 = Math.min(b.y0, project(u, v)[1]);
        b.y1 = Math.max(b.y1, y);
      }
    }
    return b;
  }

  /* ---------- primitives ---------- */

  function poly(c, points, fill, stroke, width) {
    c.beginPath();
    points.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width || 1; c.lineJoin = 'round'; c.stroke(); }
  }

  /* A flat rectangle lying at height z. */
  function plate(c, u0, v0, u1, v1, z, fill, stroke, width) {
    poly(c, [project(u0, v0, z), project(u1, v0, z), project(u1, v1, z), project(u0, v1, z)], fill, stroke, width);
  }

  /* A box: only its top and the two faces turned to the viewer. */
  function prism(c, u0, v0, u1, v1, z0, z1, top, left, right) {
    poly(c, [project(u0, v1, z1), project(u1, v1, z1), project(u1, v1, z0), project(u0, v1, z0)], left, left, 0.6);
    poly(c, [project(u1, v0, z1), project(u1, v1, z1), project(u1, v1, z0), project(u1, v0, z0)], right, right, 0.6);
    plate(c, u0, v0, u1, v1, z1, top, top, 0.6);
  }

  function ellipse(c, x, y, rx, ry, fill, stroke, width) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width || 1.5; c.stroke(); }
  }

  /* A circle lying on a horizontal plane. */
  function ring(c, u, v, z, r, fill, stroke, width) {
    const [x, y] = project(u, v, z);
    ellipse(c, x, y, r * EDGE, r * EDGE * PITCH, fill, stroke, width);
  }

  function cylinder(c, u, v, z0, z1, r, top, side, shade) {
    const [x, y0] = project(u, v, z0);
    const y1 = project(u, v, z1)[1];
    const rx = r * EDGE, ry = r * EDGE * PITCH;
    const g = c.createLinearGradient(x - rx, 0, x + rx, 0);
    g.addColorStop(0, side);
    g.addColorStop(1, shade);
    c.beginPath();
    c.moveTo(x - rx, y1);
    c.lineTo(x - rx, y0);
    c.ellipse(x, y0, rx, ry, 0, Math.PI, 0, true);
    c.lineTo(x + rx, y1);
    c.closePath();
    c.fillStyle = g;
    c.fill();
    ellipse(c, x, y1, rx, ry, top);
  }

  function line(c, points, color, width) {
    c.beginPath();
    points.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.stroke();
  }

  function text(c, str, x, y, size, color, weight = 600) {
    c.font = `${weight} ${size}px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(str, x, y);
  }

  /* ---------- the slab and its floor ---------- */

  const roomAt = (L, x, y) => (x < 0 || y < 0 || x >= L.w || y >= L.h ? null : L.rooms[y * L.w + x]);

  function drawSlab(c, L, theme) {
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        if (!roomAt(L, x, y)) continue;
        if (!roomAt(L, x, y + 1)) {
          poly(c, [project(x, y + 1), project(x + 1, y + 1), project(x + 1, y + 1, -SLAB), project(x, y + 1, -SLAB)], theme.left, theme.left);
        }
        if (!roomAt(L, x + 1, y)) {
          poly(c, [project(x + 1, y), project(x + 1, y + 1), project(x + 1, y + 1, -SLAB), project(x + 1, y, -SLAB)], theme.right, theme.right);
        }
      }
    }
  }

  function drawTiles(c, L, theme, tiles) {
    for (let i = 0; i < L.cells.length; i++) {
      if (!L.rooms[i]) continue;
      const x = i % L.w, y = Math.floor(i / L.w);
      plate(c, x, y, x + 1, y + 1, 0, theme.grout, theme.grout, 0.8);
      const face = [x + 0.025, y + 0.025, x + 0.975, y + 0.975, 0];
      plate(c, ...face, theme.floor);
      for (let k = tiles[i] & 15; k > 0; k--) plate(c, ...face, LIT);
      for (let k = tiles[i] >> 4; k > 0; k--) plate(c, ...face, DANGER);
    }
  }

  /* ---------- walls and doors ---------- */

  /* Every edge that holds something, with its grid footprint. */
  function* edges(L) {
    const vertical = L.h * (L.w + 1);
    for (let id = 0; id < L.edges.length; id++) {
      const type = L.edges[id];
      if (!type) continue;
      const up = id >= vertical;
      const x = up ? (id - vertical) % L.w : id % (L.w + 1);
      const y = up ? Math.floor((id - vertical) / L.w) : Math.floor(id / (L.w + 1));
      const touches = up ? roomAt(L, x, y - 1) || roomAt(L, x, y) : roomAt(L, x - 1, y) || roomAt(L, x, y);
      if (touches) yield { type, id, x, y, alongU: up };
    }
  }

  /* Tiles with no floor that the building closes in on every side. A building has no
   * empty wells like that, so they are drawn built over, flush with the tops of the walls. */
  function coresOf(L) {
    const outside = new Set();
    // flood in from a ring of tiles around the plan; whatever it cannot reach is closed in
    const queue = [[-1, -1]];
    for (let k = 0; k < queue.length; k++) {
      const [x, y] = queue[k];
      for (const [dx, dy] of Object.values(E.DIRS)) {
        const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
        if (nx < -1 || ny < -1 || nx > L.w || ny > L.h || outside.has(key) || roomAt(L, nx, ny)) continue;
        outside.add(key);
        queue.push([nx, ny]);
      }
    }
    const cores = [];
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) if (!roomAt(L, x, y) && !outside.has(`${x},${y}`)) cores.push([x, y]);
    }
    return cores;
  }

  /* A way from one room into another is a doorway in a wall that carries on. */
  function doorwaysOf(L) {
    const list = [];
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        const here = roomAt(L, x, y);
        if (!here) continue;
        for (const [dir, alongU, other] of [['u', true, roomAt(L, x, y - 1)], ['l', false, roomAt(L, x - 1, y)]]) {
          if (other && other !== here && !E.edgeAt(L, x, y, dir)) list.push({ x, y, alongU });
        }
      }
    }
    return list;
  }

  /* The floor strip lying in each doorway. */
  function drawSills(c, L, theme) {
    for (const { x, y, alongU } of doorwaysOf(L)) {
      if (alongU) plate(c, x + JAMB, y - WT, x + 1 - JAMB, y + WT, 0.005, theme.grout);
      else plate(c, x - WT, y + JAMB, x + WT, y + 1 - JAMB, 0.005, theme.grout);
    }
  }

  /* Scenery never changes during a turn: build its list once per level. */
  const scenery = new WeakMap();

  function sceneryOf(L) {
    let list = scenery.get(L);
    if (list) return list;
    list = [];
    const posts = new Set();
    const openings = new Set(gatesOf(L).map((g) => g.edge));
    for (const e of edges(L)) {
      if (openings.has(e.id)) {
        // no wall here, just a green post on each side of the way through
        for (const k of [0, 1]) {
          const u = e.alongU ? e.x + k : e.x, v = e.alongU ? e.y : e.y + k;
          list.push({ u0: u - 0.09, v0: v - 0.09, u1: u + 0.09, v1: v + 0.09, gatePost: true });
        }
        continue;
      }
      posts.add(`${e.x},${e.y}`);
      posts.add(e.alongU ? `${e.x + 1},${e.y}` : `${e.x},${e.y + 1}`);
      const box = e.alongU
        ? { u0: e.x + WT, v0: e.y - WT, u1: e.x + 1 - WT, v1: e.y + WT }
        : { u0: e.x - WT, v0: e.y + WT, u1: e.x + WT, v1: e.y + 1 - WT };
      list.push({ ...box, edge: e });
    }
    for (const { x, y, alongU } of doorwaysOf(L)) {
      posts.add(`${x},${y}`);
      posts.add(alongU ? `${x + 1},${y}` : `${x},${y + 1}`);
      for (const from of [WT, 1 - WT - JAMB]) {
        list.push({
          ...(alongU
            ? { u0: x + from, v0: y - WT, u1: x + from + JAMB, v1: y + WT }
            : { u0: x - WT, v0: y + from, u1: x + WT, v1: y + from + JAMB }),
          post: true,
        });
      }
    }
    // a plain wall post would poke through a gate post standing on the same corner
    for (const item of list.filter((o) => o.gatePost)) {
      posts.delete(`${Math.round(item.u0 + 0.09)},${Math.round(item.v0 + 0.09)}`);
    }
    for (const key of posts) {
      const [x, y] = key.split(',').map(Number);
      list.push({ u0: x - WT, v0: y - WT, u1: x + WT, v1: y + WT, post: true });
    }
    const cores = coresOf(L);
    const core = new Set(cores.map(String));
    for (const [x, y] of cores) {
      // stops short of the walls around it, and joins up with the masonry next to it
      const to = (dx, dy) => (core.has(String([x + dx, y + dy])) ? 0 : WT);
      list.push({ u0: x + to(-1, 0), v0: y + to(0, -1), u1: x + 1 - to(1, 0), v1: y + 1 - to(0, 1), core: true });
    }
    for (const f of L.furniture) {
      list.push({ u0: f.x + 0.12, v0: f.y + 0.12, u1: f.x + f.w - 0.12, v1: f.y + f.h - 0.12, furniture: f });
    }
    scenery.set(L, list);
    return list;
  }

  function wall(c, b, theme, height = WALL) {
    prism(c, b.u0, b.v0, b.u1, b.v1, 0, height, theme.top, theme.wl, theme.wr);
  }

  /* An electric sliding door in a metal frame. `slide` is 0 closed .. 1 fully open. */
  function drawEdge(c, L, s, item, theme, slide) {
    const { edge } = item;
    if (edge.type === '#') { wall(c, item, theme); return; }
    const color = DOOR[edge.type];
    const from = edge.alongU ? item.u0 : item.v0;
    const to = edge.alongU ? item.u1 : item.v1;
    const across = edge.alongU ? edge.y : edge.x;
    const block = (a, b, half, z0, z1, ...colors) => (edge.alongU
      ? prism(c, a, across - half, b, across + half, z0, z1, ...colors)
      : prism(c, across - half, a, across + half, b, z0, z1, ...colors));

    const jamb = 0.1;
    const middle = (from + to) / 2;
    const width = (middle - from - jamb) * (1 - slide * 0.92);
    block(from, from + jamb, 0.07, 0, DOOR_H, ...FRAME);
    // a band across the face of each leaf that we can see
    const face = across + 0.036;
    const at = (a, z) => (edge.alongU ? project(a, face, z) : project(face, a, z));
    const leaf = (a, b) => {
      block(a, b, 0.035, 0, DOOR_H - 0.1, ...STEEL);
      line(c, [at(a + 0.015, 0.34), at(b - 0.015, 0.34)], color, edge.type === '+' ? 2 : 4.5);
    };
    if (width > 0.02) {
      leaf(from + jamb, from + jamb + width - 0.012);
      leaf(to - jamb - width + 0.012, to - jamb);
    }
    block(to - jamb, to, 0.07, 0, DOOR_H, ...FRAME);
    block(from, to, 0.07, DOOR_H - 0.1, DOOR_H, ...FRAME);

    const locked = edge.type !== '+' && !E.isEdgeOpen(L, s, edge.id);
    const [x, y] = edge.alongU ? project(middle, across, DOOR_H) : project(across, middle, DOOR_H);
    // the motion sensor above the door
    const light = locked ? color : SENSOR;
    ellipse(c, x, y, 6.5, 5, locked ? 'rgba(255,255,255,0.15)' : 'rgba(79,240,208,0.3)');
    ellipse(c, x, y, 3, 2.4, light);
    if (locked) badge(c, edge.type, x, y - 13, color);
  }

  /* Round badge saying what a locked door needs. */
  function badge(c, kind, x, y, color) {
    c.save();
    c.translate(x, y);
    ellipse(c, 0, 0, 9, 9, '#fff', color, 2);
    if (kind === 'Z') {
      line(c, [[1.5, -5], [-2.5, 1], [2, 0], [-1.5, 5]], color, 1.8);
    } else if (kind === 'K') {
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.strokeRect(-5, -3.5, 10, 7);
      line(c, [[-4.5, -1], [4.5, -1]], color, 1.5);
    } else {
      ellipse(c, 0, -1.8, 2.5, 2.5, color);
      line(c, [[0, -1], [0, 4]], color, 2.4);
    }
    c.restore();
  }

  /* ---------- furniture: real things, tall enough to hide behind ---------- */

  const WOOD = ['#d9a978', '#b9854f', '#97683a'];
  const BOOKS = ['#e4475c', '#f2c14e', '#35c9bf', '#6fa8ff', '#e9e2d0'];

  function drawFurniture(c, item, theme, front) {
    const f = item.furniture;
    const { u0, v0, u1, v1 } = item;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
    // a point on the face the piece shows to the room: a runs across it, z up it
    const at = (a, z) => (front === 'u'
      ? project(u1, lerp(v0, v1, a), z)
      : project(lerp(u0, u1, a), v1, z));
    if (f.type === 'plant') {
      cylinder(c, cu, cv, 0, 0.3, 0.22, '#5b3a2c', '#d9825f', '#a65a3d');
      const [x, y] = project(cu, cv, 0.3);
      for (const [dx, dy, rx, ry, turn, color] of [
        [-13, -8, 14, 7, 0.6, '#2f8f63'], [13, -10, 14, 7, -0.6, '#2a7f58'], [-9, -22, 13, 7, 1.0, '#3aa874'],
        [10, -23, 13, 7, -1.0, '#36996b'], [0, -14, 9, 15, 0, '#48b983'], [0, -31, 8, 13, 0, '#5ccb93'],
      ]) {
        c.beginPath();
        c.ellipse(x + dx, y + dy, rx, ry, turn, 0, Math.PI * 2);
        c.fillStyle = color;
        c.fill();
        c.strokeStyle = theme.ink;
        c.lineWidth = 0.8;
        c.stroke();
      }
    } else if (f.type === 'fridge') {
      prism(c, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, 0, 1.05, '#ffffff', '#e3e9ef', '#bcc6d1');
      line(c, [at(0.06, 0.68), at(0.94, 0.68)], '#7e8a99', 1.6);
      line(c, [at(0.8, 0.76), at(0.8, 0.96)], '#5d6878', 3);
      line(c, [at(0.8, 0.3), at(0.8, 0.6)], '#5d6878', 3);
    } else if (f.type === 'bookshelf') {
      prism(c, u0, v0, u1, v1, 0, 0.9, ...WOOD);
      for (let row = 0; row < 3; row++) {
        const z = 0.12 + row * 0.27;
        line(c, [at(0.08, z - 0.04), at(0.92, z - 0.04)], '#4a3020', 1.5);
        for (let k = 0; k < 6; k++) {
          const a = 0.14 + k * 0.13;
          line(c, [at(a, z), at(a, z + 0.14 + ((k + row) % 3) * 0.02)], BOOKS[(k + row * 2) % BOOKS.length], 3.2);
        }
      }
    } else { // wardrobe
      prism(c, u0, v0, u1, v1, 0, 0.9, ...WOOD);
      line(c, [at(0.5, 0.06), at(0.5, 0.84)], '#5d3d22', 1.5);
      line(c, [at(0.08, 0.84), at(0.92, 0.84)], '#5d3d22', 1.5);
      line(c, [at(0.42, 0.4), at(0.42, 0.52)], '#ffe0a8', 2.4);
      line(c, [at(0.58, 0.4), at(0.58, 0.52)], '#ffe0a8', 2.4);
    }
  }

  /* Furniture and the safe turn their front to a side the viewer can see AND that is
   * open floor, never into a wall: downwards ('v') if possible, else to the right ('u'). */
  function frontOf(L, f) {
    const open = (d) => {
      const [dx, dy] = E.DIRS[d];
      return E.edgeAt(L, f.x, f.y, d) !== '#' && !['#', 'C'].includes(E.cellAt(L, f.x + dx, f.y + dy));
    };
    return !open('d') && open('r') ? 'u' : 'v';
  }

  /* ---------- objects ---------- */

  /* The tile just inside an opening: standing here with the loot gets you out. */
  function drawExit(c, x, y, active) {
    plate(c, x + 0.12, y + 0.12, x + 0.88, y + 0.88, 0.01, active ? 'rgba(53,192,140,0.65)' : 'rgba(53,192,140,0.22)', '#14795a', 2);
  }

  /* The goal: a steel safe on short feet, with a combination dial and a spoked handle.
   * The gold "$" over it goes away once it has been emptied and left open. */
  function drawSafe(c, b, opened, front, time) {
    const { u0, v0, u1, v1 } = b;
    const Z0 = 0.09, Z1 = 1;
    // a point on the door side: a runs across it, z up it, out is away from the safe
    const at = (a, z, out = 0) => (front === 'u'
      ? project(u1 + out, lerp(v1, v0, a), z)
      : project(lerp(u0, u1, a), v1 + out, z));
    const panel = (a0, a1, z0, z1, fill, out = 0) => poly(c,
      [at(a0, z0, out), at(a1, z0, out), at(a1, z1, out), at(a0, z1, out)], fill, '#252c3d', 1.2);
    // a circle lying in the door; r is its radius on screen
    const wheel = (a, z, r) => Array.from({ length: 20 }, (_, i) => {
      const turn = (i / 20) * Math.PI * 2;
      return at(a + (Math.cos(turn) * r) / 32, z + (Math.sin(turn) * r) / HZ);
    });

    for (const [u, v] of [[u0 + 0.09, v1 - 0.09], [u1 - 0.09, v1 - 0.09], [u1 - 0.09, v0 + 0.09]]) {
      cylinder(c, u, v, 0, Z0 + 0.02, 0.05, '#2b3244', '#2b3244', '#1b2030');
    }
    prism(c, u0, v0, u1, v1, Z0, Z1, '#cdd5e1', '#8c97ab', '#6d788d');
    if (opened) {
      panel(0.12, 0.88, Z0 + 0.1, Z1 - 0.1, '#141a2b');
      line(c, [at(0.14, 0.52), at(0.86, 0.52)], '#4a5368', 2);
      // the door, swung out on its hinges
      poly(c, [at(0.12, Z0 + 0.1), at(0.12, Z0 + 0.1, 0.34), at(0.12, Z1 - 0.1, 0.34), at(0.12, Z1 - 0.1)],
        '#a9b4c6', '#252c3d', 1.2);
      return;
    }
    panel(0.1, 0.9, Z0 + 0.08, Z1 - 0.08, '#aab5c7');
    for (const z of [0.32, 0.76]) line(c, [at(0.14, z - 0.07), at(0.14, z + 0.07)], '#252c3d', 3); // hinges
    // dial
    poly(c, wheel(0.39, 0.56, 6.5), '#e9eef5', '#252c3d', 1.3);
    poly(c, wheel(0.39, 0.56, 3), '#252c3d');
    line(c, [at(0.39, 0.56), at(0.39, 0.56 + 6 / HZ)], CORAL, 1.6);
    // handle
    for (let k = 0; k < 3; k++) {
      const turn = (k / 3) * Math.PI * 2 + 0.5;
      line(c, [at(0.73, 0.5), at(0.73 + (Math.cos(turn) * 4.5) / 32, 0.5 + (Math.sin(turn) * 4.5) / HZ)], GOLD, 2);
    }
    poly(c, wheel(0.73, 0.5, 1.7), GOLD);
    // the marker that says: this is what you came for
    const [x, y] = project((u0 + u1) / 2, (v0 + v1) / 2, Z1);
    const by = y - 20 + Math.sin(time / 330) * 2;
    ellipse(c, x, by, 10, 10, GOLD, '#fff', 2);
    text(c, '$', x, by + 0.5, 14, '#141a2b', 800);
  }

  function drawPanel(c, b, powered) {
    const { u0, v0, u1, v1 } = b;
    prism(c, u0 + 0.08, v0 + 0.14, u1 - 0.08, v1 - 0.14, 0, 0.55, '#d5d9e4', '#aab1c2', '#8b93a8');
    ellipse(c, ...project((u0 + u1) / 2, (v0 + v1) / 2, 0.56), 5, 4, powered ? '#f0a30a' : '#35c08c');
  }

  /* Pickups float over their tile, with a shadow. */
  function drawItem(c, kind, u, v, time) {
    const color = kind === 'r' ? CORAL : kind === 'b' ? '#3b82f6' : kind === 'g' ? '#3a3550' : '#139e96';
    ring(c, u, v, 0.01, 0.2, 'rgba(40,20,50,0.16)');
    const [x, y] = project(u, v, 0.44 + 0.06 * Math.sin(time / 330 + u * 3));
    c.save();
    c.translate(x, y);
    ellipse(c, 0, 0, 13, 13, '#fff', color, 2);
    c.rotate(-Math.PI / 6);
    if (kind === 'r' || kind === 'b') {
      ellipse(c, -4, 0, 3.6, 3.6, null, color, 2.2);
      line(c, [[0, 0], [8, 0]], color, 2.2);
      line(c, [[5, 0], [5, 3.5]], color, 2.2);
      line(c, [[8, 0], [8, 3.5]], color, 2.2);
    } else if (kind === 'g') {
      c.fillStyle = color;
      c.fillRect(-7, -4, 15, 4.5);
      c.fillRect(-6, 0, 4.5, 7);
    } else {
      c.fillStyle = color;
      c.fillRect(-7.5, -5, 15, 10);
      c.fillStyle = '#fff';
      c.fillRect(-7.5, -2.5, 15, 2.5);
    }
    c.restore();
  }

  /* ---------- figures: board-game pieces ----------
   * Only guards wear a peaked cap: its peak is what shows where they look.
   * The thief goes bare-headed, behind a burglar's eye mask. */

  const screenDir = (dir) => {
    const [dx, dy] = E.DIRS[dir];
    const [x, y] = project(dx, dy);
    const n = Math.hypot(x, y);
    return [x / n, y / n];
  };

  function figure(c, u, v, dir, lift, look) {
    const [fx, fy] = screenDir(dir);
    const front = fy > 0; // facing the viewer
    ring(c, u, v, 0.012, 0.3, 'rgba(40,20,50,0.22)');

    // the base disc it stands on
    cylinder(c, u, v, lift + 0.01, lift + 0.09, 0.27, look.baseTop, look.base, look.baseShade);
    const [x, y] = project(u, v, lift + 0.09);

    if (look.bag && front) ellipse(c, x - fx * 11, y - 17, 8, 9, GOLD, '#fff', 1.2);

    // body
    const g = c.createLinearGradient(x - 12, 0, x + 12, 0);
    g.addColorStop(0, look.coat);
    g.addColorStop(1, look.coatShade);
    c.beginPath();
    c.moveTo(x - 12, y);
    c.bezierCurveTo(x - 12, y - 10, x - 10, y - 18, x, y - 18);
    c.bezierCurveTo(x + 10, y - 18, x + 12, y - 10, x + 12, y);
    c.quadraticCurveTo(x, y + 7, x - 12, y);
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(10,14,32,0.85)';
    c.lineWidth = 1.2;
    c.stroke();

    if (look.bag && !front) ellipse(c, x - fx * 9, y - 14, 9, 10, GOLD, '#fff', 1.2);

    const hy = y - 23;
    if (look.cap) capHead(c, x, hy, dir, front, look);
    else maskHead(c, x, hy, fx, front, look);
  }

  function capHead(c, x, hy, dir, front, look) {
    // the peak lies flat, pointing the way the guard looks
    const peak = () => {
      const [gx, gy] = E.DIRS[dir];
      const at = (ahead, across) => {
        const [px, py] = project(gx * ahead - gy * across, gy * ahead + gx * across);
        return [x + px, hy - 4 + py];
      };
      c.beginPath();
      c.moveTo(...at(0.12, -0.14));
      c.bezierCurveTo(...at(0.43, -0.13), ...at(0.43, 0.13), ...at(0.12, 0.14));
      c.closePath();
      c.fillStyle = look.brim;
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.55)';
      c.lineWidth = 1;
      c.stroke();
    };

    if (!front) peak();
    ellipse(c, x, hy, 9.5, 9.5, front ? look.skin : look.hair);
    if (front) {
      const fx = screenDir(dir)[0];
      ellipse(c, x + fx * 4 - 3, hy + 4, 1.4, 1.5, '#2d2540');
      ellipse(c, x + fx * 4 + 3, hy + 4, 1.4, 1.5, '#2d2540');
    }
    // crown
    c.beginPath();
    c.arc(x, hy - 2, 10.2, Math.PI, 0);
    c.bezierCurveTo(x + 9, hy + 5, x - 9, hy + 5, x - 10.2, hy - 2);
    c.fillStyle = look.cap;
    c.fill();
    ellipse(c, x, hy - 5, 2.4, 2.1, GOLD);
    if (front) peak();
  }

  /* Cropped hair and a black eye mask, tied at the back. */
  function maskHead(c, x, hy, fx, front, look) {
    ellipse(c, x, hy, 9.8, 9.8, front ? look.skin : look.hair, 'rgba(10,14,32,0.85)', 1);
    if (front) {
      c.beginPath();
      c.arc(x, hy, 9.8, Math.PI * 1.1, Math.PI * 1.9);
      c.quadraticCurveTo(x, hy - 5.5, x - 9.3, hy - 3);
      c.fillStyle = look.hair;
      c.fill();
      const gx = x + fx * 3.5;
      line(c, [[x - 8.4, hy + 1.2], [x + 8.4, hy + 1.2]], '#10131f', 6.4);
      for (const side of [-3.4, 3.4]) ellipse(c, gx + side, hy + 1.3, 1.7, 1.4, '#fff');
    } else {
      line(c, [[x - 9.4, hy + 1], [x + 9.4, hy + 1]], '#10131f', 2.6);
      line(c, [[x, hy + 1], [x - 3, hy + 7]], '#10131f', 1.8);
      line(c, [[x, hy + 1], [x + 3, hy + 7]], '#10131f', 1.8);
    }
  }

  function drawThief(c, u, v, dir, loot, lift) {
    figure(c, u, v, dir, lift, {
      baseTop: '#ffb48a', base: '#ff7a3d', baseShade: '#b9471a',
      coat: '#ff8a47', coatShade: '#cc4e17',
      skin: '#f8c9a0', hair: '#4a3148', bag: loot,
    });
  }

  function drawGuard(c, guard, u, v, lift, time) {
    const alert = guard.mode === 'alert';
    const coat = alert ? ['#f0645a', '#a8261f'] : guard.card ? ['#2fb8ae', '#0f766f'] : ['#2b3350', '#11162a'];
    figure(c, u, v, guard.dir, lift, {
      baseTop: '#ece8df', base: '#c9c4b8', baseShade: '#aaa598',
      coat: coat[0], coatShade: coat[1],
      cap: alert ? '#a5203a' : guard.card ? '#0b5f59' : '#1f1b2e',
      brim: alert ? '#7e162b' : guard.card ? '#07433f' : '#100e19',
      // the same light head from every side, so the dark cap and peak stand out
      skin: '#f8c9a0', hair: '#f8c9a0', bag: false,
    });
    if (alert || guard.mode === 'return') {
      const [x, y] = project(u, v, lift);
      const by = y - 62 + Math.sin(time / 200) * 2;
      ellipse(c, x, by, 10.5, 10.5, alert ? CORAL : GOLD, '#fff', 2);
      text(c, alert ? '!' : '?', x, by + 0.5, 15, '#fff', 800);
    }
  }

  /* A fallen piece, tipped over on the board. */
  function drawBody(c, u, v) {
    ring(c, u, v, 0.01, 0.3, 'rgba(40,20,50,0.18)');
    const [x, y] = project(u, v, 0.1);
    c.save();
    c.translate(x, y);
    c.rotate(0.35);
    c.globalAlpha = 0.7;
    ellipse(c, -14, 0, 5, 11, '#25212f');
    ellipse(c, 0, 0, 15, 8, '#55506b');
    ellipse(c, 17, 0, 8, 8, '#f8c9a0');
    ellipse(c, 25, 6, 8, 4, '#1f1b2e');
    c.restore();
  }

  /* ---------- the scene ---------- */

  /* Painter's order for boxes that do not overlap on the floor. */
  function sortBoxes(list) {
    const n = list.length;
    const behind = list.map(() => []);
    const eps = 0.001;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      for (let j = 0; j < n; j++) {
        const b = list[j];
        if (i === j) continue;
        // only boxes sharing screen columns can hide one another
        if (a.u1 * COS - a.v0 * SIN <= b.u0 * COS - b.v1 * SIN + eps
          || b.u1 * COS - b.v0 * SIN <= a.u0 * COS - a.v1 * SIN + eps) continue;
        const aFirst = a.u1 <= b.u0 + eps || a.v1 <= b.v0 + eps;
        const bFirst = b.u1 <= a.u0 + eps || b.v1 <= a.v0 + eps;
        if (aFirst && !bFirst) behind[j].push(i);
      }
    }
    const done = new Uint8Array(n);
    const out = [];
    const visit = (i) => {
      if (done[i]) return;
      done[i] = 1;
      for (const k of behind[i]) visit(k);
      out.push(list[i]);
    };
    list.map((_, i) => i)
      .sort((a, b) => (list[a].u0 + list[a].v0 + list[a].u1 + list[a].v1) - (list[b].u0 + list[b].v0 + list[b].u1 + list[b].v1))
      .forEach(visit);
    return out;
  }

  const spot = (u, v, r, paint) => ({ u0: u - r, v0: v - r, u1: u + r, v1: v + r, paint });

  /* A tile you can move to: a soft orange wash framed by four corner marks that breathe. */
  function drawTarget(c, x, y, time) {
    const inset = 0.13 + 0.025 * Math.sin(time / 380);
    const a = x + inset, b = x + 1 - inset, d = y + inset, e = y + 1 - inset;
    plate(c, a, d, b, e, 0.01, 'rgba(255,122,61,0.16)');
    const arm = 0.2;
    for (const [u, v, su, sv] of [[a, d, 1, 1], [b, d, -1, 1], [b, e, -1, -1], [a, e, 1, -1]]) {
      const corner = [project(u + su * arm, v, 0.012), project(u, v, 0.012), project(u, v + sv * arm, 0.012)];
      line(c, corner, THEME.ink, 5);
      line(c, corner, '#ff8a47', 2.8);
    }
  }

  /* view: { L, theme, prev, mid, next, t (0..1), tiles, moves, particles, time } */
  function draw(c, canvas, cam, view) {
    const { L, theme, prev, mid, next, t, tiles, time } = view;
    const dpr = canvas.width / canvas.clientWidth || 1;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom,
      dpr * (canvas.clientWidth / 2 - cam.x * cam.zoom),
      dpr * (canvas.clientHeight / 2 - cam.y * cam.zoom));

    drawSlab(c, L, theme);
    drawTiles(c, L, theme, tiles);
    drawSills(c, L, theme);
    for (const gate of gatesOf(L)) drawStep(c, gate, next.loot);

    // places you can tap right now
    for (const [x, y] of view.moves) drawTarget(c, x, y, time);

    // flat things first, then everything that stands up, back to front
    for (let i = 0; i < L.cells.length; i++) {
      const cell = L.cells[i];
      if (cell === 'E' || cell === 'X') drawExit(c, i % L.w, Math.floor(i / L.w), next.loot);
    }

    // a door slides open only while somebody is passing through it
    const sliding = new Map();
    const pass = (a, b, k) => {
      const dir = Object.keys(E.DIRS).find((d) => E.DIRS[d][0] === b.x - a.x && E.DIRS[d][1] === b.y - a.y);
      if (dir && k > 0 && k < 1) sliding.set(E.edgeId(L, a.x, a.y, dir), Math.min(1, Math.sin(k * Math.PI) * 1.6));
    };
    pass(prev, next, Math.min(1, t * 2));
    for (const g of next.guards) pass(prev.guards.find((o) => o.id === g.id), g, Math.max(0, t * 2 - 1));

    const items = [];
    for (const item of sceneryOf(L)) {
      let paint;
      if (item.edge) paint = () => drawEdge(c, L, next, item, theme, sliding.get(item.edge.id) || 0);
      else if (item.gatePost) paint = () => prism(c, item.u0, item.v0, item.u1, item.v1, 0, 0.62, '#7ff0c4', '#35c08c', '#27976d');
      else if (item.post) paint = () => wall(c, item, theme, WALL);
      else if (item.core) paint = () => prism(c, item.u0, item.v0, item.u1, item.v1, 0, WALL, ...theme.core);
      else paint = () => drawFurniture(c, item, theme, frontOf(L, item.furniture));
      items.push({ u0: item.u0, v0: item.v0, u1: item.u1, v1: item.v1, paint });
    }

    for (let i = 0; i < L.cells.length; i++) {
      const cell = L.cells[i], x = i % L.w, y = Math.floor(i / L.w);
      if (cell === '$' || cell === 'P') {
        const b = spot(x + 0.5, y + 0.5, cell === '$' ? 0.37 : 0.33);
        b.paint = cell === '$'
          ? () => drawSafe(c, b, next.loot, L.safeFront === 'r' ? 'u' : 'v', time)
          : () => drawPanel(c, b, next.power);
        items.push(b);
      } else if ('rbg'.includes(cell) && !next.taken.includes(i)) {
        items.push(spot(x + 0.5, y + 0.5, 0.18, () => drawItem(c, cell, x + 0.5, y + 0.5, time)));
      }
    }
    for (const i of next.drops) {
      const u = (i % L.w) + 0.5, v = Math.floor(i / L.w) + 0.5;
      items.push(spot(u, v, 0.18, () => drawItem(c, 'card', u, v, time)));
    }

    // The first half of the animation moves the player, the second half the guards.
    const tp = ease(Math.min(1, t * 2));
    const tg = ease(Math.max(0, Math.min(1, t * 2 - 1)));
    const hop = (moved, k) => (moved ? Math.sin(k * Math.PI) * 0.22 : 0);

    for (const g of next.guards) {
      if (!g.alive) {
        items.push(spot(g.x + 0.5, g.y + 0.5, 0.2, () => drawBody(c, g.x + 0.5, g.y + 0.5)));
        continue;
      }
      const before = prev.guards.find((o) => o.id === g.id);
      const look = t < 0.5 ? mid.guards.find((o) => o.id === g.id) : g;
      const u = lerp(before.x, g.x, tg) + 0.5, v = lerp(before.y, g.y, tg) + 0.5;
      const lift = hop(before.x !== g.x || before.y !== g.y, tg);
      items.push(spot(u, v, 0.28, () => drawGuard(c, look, u, v, lift, time)));
    }

    const u = lerp(prev.x, next.x, tp) + 0.5, v = lerp(prev.y, next.y, tp) + 0.5;
    const lift = hop(prev.x !== next.x || prev.y !== next.y, tp);
    items.push(spot(u, v, 0.28, () => drawThief(c, u, v, next.face, next.loot, lift)));

    for (const item of sortBoxes(items)) item.paint();

    for (const p of view.particles) {
      c.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.text) text(c, p.text, p.x, p.y, p.size, p.color, 800);
      else poly(c, [[p.x, p.y - p.size], [p.x + p.size * 0.6, p.y], [p.x, p.y + p.size], [p.x - p.size * 0.6, p.y]], p.color);
    }
    c.globalAlpha = 1;
  }

  /* The model on the home screen: the thief stays where the guard is not looking. */
  function drawHero(c, w, h, time) {
    const theme = THEME;
    const L = {
      w: 5, h: 3,
      rooms: new Array(15).fill('a'),
      cells: new Array(15).fill('.'),
    };
    const right = Math.floor(time / 2200) % 2 === 1;
    const tiles = L.cells.map((_, i) => {
      const x = i % 5, y = Math.floor(i / 5);
      const f = right ? x - 2 : 2 - x, side = Math.abs(y - 1);
      return (f > 0 && side <= f) || (f === 0 && side > 0) ? 1 : 0;
    });
    c.clearRect(0, 0, w, h);
    c.save();
    const [mx, my] = project(2.5, 1.5);
    c.translate(w / 2 - mx, h / 2 - my + 6);
    drawSlab(c, L, theme);
    drawTiles(c, L, theme, tiles);
    for (let x = 0; x < 5; x++) wall(c, { u0: x + WT, v0: -WT, u1: x + 1 - WT, v1: WT }, theme);
    for (let y = 0; y < 3; y++) wall(c, { u0: -WT, v0: y + WT, u1: WT, v1: y + 1 - WT }, theme);
    drawSafe(c, spot(2.5, 0.45, 0.34), false, 'v', time);
    const thief = right ? 0.5 : 4.5;
    const bob = Math.abs(Math.sin(time / 420)) * 0.03;
    if (!right) drawGuard(c, { dir: 'l', mode: 'idle', card: false }, 2.5, 1.5, 0, time);
    drawThief(c, thief, 1.5, right ? 'r' : 'l', true, bob);
    if (right) drawGuard(c, { dir: 'r', mode: 'idle', card: false }, 2.5, 1.5, 0, time);
    c.restore();
  }

  root.SNEAK.render = { HX, HY, themeOf, project, unproject, bounds, draw, drawHero };
})(window);
