/* SNEAK – canvas renderer: the heist planning table.
 * The building is a card model standing on a night-blue drawing sheet; walls are
 * white card with an ink line, guards carry torches and light up what they watch.
 *
 * Grid space is (u, v, z) in tiles; the screen shows it as
 *   x = (u - v) * HX        y = (u + v) * HY - z * HZ
 */
(function (root) {
  'use strict';

  const HX = 34;   // half width of a tile diamond
  const HY = 30;   // half height of a tile diamond: the higher, the more from above
  const HZ = 24;   // screen height of one unit of z
  const SLAB = 0.28;
  const WALL = 0.4;
  const WT = 0.07; // half thickness of a wall

  const E = root.SNEAK.engine;
  const FONT = '"Segoe UI", Rubik, system-ui, sans-serif';
  const MONO = '"Courier Prime", "Courier New", monospace';

  /* One look for the whole game: night, card, ink. */
  const THEME = {
    floor: '#48587f', floor2: '#435279', top: '#f6f0e1', wl: '#cfc4aa', wr: '#a99d84',
    left: '#b98f5e', right: '#8f6b43', ink: '#141a2e',
  };
  const themeOf = () => THEME;

  const LIT = '#f7dc86';
  const LIT2 = '#f2d377';
  const DANGER = '#f07a6a';
  const GOLD = '#ffbe3d';
  const CORAL = '#e5453b';
  const EXIT = '#2fbf8f';
  const DOOR = { '+': '#8d6a55', R: '#e4475c', B: '#3b82f6', Z: '#f0a30a', K: '#139e96' };

  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

  const project = (u, v, z = 0) => [(u - v) * HX, (u + v) * HY - z * HZ];
  const unproject = (x, y) => [(x / HX + y / HY) / 2, (y / HY - x / HX) / 2];

  /* Screen rectangle taken by the building, figures and slab included. */
  function bounds(L) {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let i = 0; i < L.rooms.length; i++) {
      if (!L.rooms[i]) continue;
      const u = i % L.w, v = Math.floor(i / L.w);
      b.x0 = Math.min(b.x0, project(u, v + 1)[0]);
      b.x1 = Math.max(b.x1, project(u + 1, v)[0]);
      b.y0 = Math.min(b.y0, project(u, v, 1.2)[1]);
      b.y1 = Math.max(b.y1, project(u + 1, v + 1, -SLAB)[1]);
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
    ellipse(c, x, y, r * HX * 1.41, r * HY * 1.41, fill, stroke, width);
  }

  function cylinder(c, u, v, z0, z1, r, top, side, shade) {
    const [x, y0] = project(u, v, z0);
    const y1 = project(u, v, z1)[1];
    const rx = r * HX * 1.41, ry = r * HY * 1.41;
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

  const CHALK = 'rgba(205,225,255,';

  /* The drawing sheet: a drafting grid and dimension lines around the building. */
  function drawSheet(c, L) {
    const pad = 9;
    for (let u = -pad; u <= L.w + pad; u++) line(c, [project(u, -pad, -SLAB), project(u, L.h + pad, -SLAB)], CHALK + '0.10)', 1);
    for (let v = -pad; v <= L.h + pad; v++) line(c, [project(-pad, v, -SLAB), project(L.w + pad, v, -SLAB)], CHALK + '0.10)', 1);

    const dimension = (a, b, tick, label) => {
      const A = project(a[0], a[1], -SLAB), B = project(b[0], b[1], -SLAB);
      line(c, [A, B], CHALK + '0.55)', 1);
      for (const p of [a, b]) {
        line(c, [project(p[0] - tick[0], p[1] - tick[1], -SLAB), project(p[0] + tick[0], p[1] + tick[1], -SLAB)], CHALK + '0.55)', 1);
      }
      c.direction = 'ltr'; // the page is right-to-left; measurements are not
      c.font = `700 11px ${MONO}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = CHALK + '0.75)';
      c.fillText(label, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2 + 12);
      c.direction = 'inherit';
    };
    dimension([0, L.h + 0.7], [L.w, L.h + 0.7], [0, 0.2], `${(L.w * 1.2).toFixed(1)} m`);
    dimension([L.w + 0.7, 0], [L.w + 0.7, L.h], [0.2, 0], `${(L.h * 1.2).toFixed(1)} m`);
  }

  function drawSlab(c, L, theme) {
    // the model casts a shadow on the sheet
    c.beginPath();
    for (let i = 0; i < L.rooms.length; i++) {
      if (!L.rooms[i]) continue;
      const u = i % L.w, v = Math.floor(i / L.w);
      const z = -SLAB;
      const pts = [project(u + 0.25, v, z), project(u + 1.28, v, z), project(u + 1.28, v + 1.03, z), project(u + 0.25, v + 1.03, z)];
      pts.forEach((p, k) => (k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
      c.closePath();
    }
    c.fillStyle = 'rgba(5,9,25,0.35)';
    c.fill();

    // cut edges of the cardboard baseboard
    const face = (a, b, color) => {
      poly(c, [project(a[0], a[1]), project(b[0], b[1]), project(b[0], b[1], -SLAB), project(a[0], a[1], -SLAB)], color, color);
      line(c, [project(a[0], a[1], -SLAB / 2), project(b[0], b[1], -SLAB / 2)], 'rgba(40,24,8,0.35)', 1);
      line(c, [project(a[0], a[1], -SLAB), project(b[0], b[1], -SLAB)], theme.ink, 1.4);
    };
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        if (!roomAt(L, x, y)) continue;
        if (!roomAt(L, x, y + 1)) face([x, y + 1], [x + 1, y + 1], theme.left);
        if (!roomAt(L, x + 1, y)) face([x + 1, y], [x + 1, y + 1], theme.right);
      }
    }
  }

  function drawTiles(c, L, theme, tiles) {
    for (let i = 0; i < L.cells.length; i++) {
      if (!L.rooms[i]) continue;
      const x = i % L.w, y = Math.floor(i / L.w);
      const odd = (x + y) % 2;
      const base = tiles[i] === 2 ? DANGER : tiles[i] ? (odd ? LIT2 : LIT) : odd ? theme.floor2 : theme.floor;
      plate(c, x, y, x + 1, y + 1, 0, base, base, 0.8);
      plate(c, x + 0.03, y + 0.03, x + 0.97, y + 0.97, 0, null, tiles[i] ? 'rgba(110,70,10,0.28)' : CHALK + '0.17)', 1);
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

  /* Scenery never changes during a turn: build its list once per level. */
  const scenery = new WeakMap();

  function sceneryOf(L) {
    let list = scenery.get(L);
    if (list) return list;
    list = [];
    const posts = new Set();
    for (const e of edges(L)) {
      posts.add(`${e.x},${e.y}`);
      posts.add(e.alongU ? `${e.x + 1},${e.y}` : `${e.x},${e.y + 1}`);
      const box = e.alongU
        ? { u0: e.x + WT, v0: e.y - WT, u1: e.x + 1 - WT, v1: e.y + WT }
        : { u0: e.x - WT, v0: e.y + WT, u1: e.x + WT, v1: e.y + 1 - WT };
      list.push({ ...box, edge: e });
    }
    for (const key of posts) {
      const [x, y] = key.split(',').map(Number);
      list.push({ u0: x - WT, v0: y - WT, u1: x + WT, v1: y + WT, post: true });
    }
    for (const f of L.furniture) {
      list.push({ u0: f.x + 0.12, v0: f.y + 0.12, u1: f.x + f.w - 0.12, v1: f.y + f.h - 0.12, furniture: f });
    }
    scenery.set(L, list);
    return list;
  }

  function wall(c, b, theme, height = WALL) {
    prism(c, b.u0, b.v0, b.u1, b.v1, 0, height, theme.top, theme.wl, theme.wr);
    const du = b.u1 - b.u0, dv = b.v1 - b.v0;
    const cu = (b.u0 + b.u1) / 2, cv = (b.v0 + b.v1) / 2;
    if (du > dv * 2) line(c, [project(b.u0, cv, height), project(b.u1, cv, height)], theme.ink, 2.6);
    else if (dv > du * 2) line(c, [project(cu, b.v0, height), project(cu, b.v1, height)], theme.ink, 2.6);
    else plate(c, b.u0 + 0.03, b.v0 + 0.03, b.u1 - 0.03, b.v1 - 0.03, height, theme.ink);
  }

  function drawEdge(c, L, s, item, theme) {
    const { edge } = item;
    if (edge.type === '#') { wall(c, item, theme); return; }
    const color = DOOR[edge.type];
    const { u0, v0, u1, v1 } = item;
    const thin = 0.022;
    const leaf = edge.alongU
      ? [u0, edge.y - thin, u1, edge.y + thin]
      : [edge.x - thin, v0, edge.x + thin, v1];
    if (E.isEdgeOpen(L, s, edge.id)) {
      // open: the leaf has sunk into the floor and leaves a coloured threshold
      plate(c, ...leaf, 0.005, color);
      return;
    }
    prism(c, ...leaf, 0, WALL * 0.82, color, color, 'rgba(40,20,40,0.55)');
    const [x, y] = project((leaf[0] + leaf[2]) / 2, (leaf[1] + leaf[3]) / 2, WALL * 0.42);
    if (edge.type === '+') ellipse(c, x, y, 2.4, 2.4, '#ffe3b0');
    else badge(c, edge.type, x, y - 12, color);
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

  /* ---------- furniture: small sculpted blocks ---------- */

  const CREAM = ['#ece4d0', '#cdc1a6', '#a89c82'];
  const WOOD = ['#c9a06a', '#a97f4d', '#85623a'];

  function drawFurniture(c, item, theme) {
    const f = item.furniture;
    const { u0, v0, u1, v1 } = item;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
    const alongU = f.w >= f.h;
    const accent = [theme.top, theme.wl, theme.wr];
    const fabric = ['#8f9fc4', '#6f7fa6', '#566488'];
    switch (f.type) {
      case 'bed':
        prism(c, u0, v0, u1, v1, 0, 0.18, ...CREAM);
        if (alongU) {
          prism(c, u0 + 0.04, v0 + 0.04, u1 - 0.42, v1 - 0.04, 0.18, 0.26, ...fabric);
          prism(c, u1 - 0.34, v0 + 0.1, u1 - 0.06, v1 - 0.1, 0.18, 0.28, '#ffffff', '#e8e2ee', '#d2c9dc');
        } else {
          prism(c, u0 + 0.1, v0 + 0.06, u1 - 0.1, v0 + 0.34, 0.18, 0.28, '#ffffff', '#e8e2ee', '#d2c9dc');
          prism(c, u0 + 0.04, v0 + 0.42, u1 - 0.04, v1 - 0.04, 0.18, 0.26, ...fabric);
        }
        break;
      case 'sofa':
        if (alongU) {
          prism(c, u0, v0, u1, v0 + 0.22, 0, 0.46, ...fabric);
          prism(c, u0, v0 + 0.22, u1, v1, 0, 0.22, ...fabric);
          plate(c, u0 + 0.08, v0 + 0.3, u1 - 0.08, v1 - 0.08, 0.221, '#a3b2d4', 'rgba(255,255,255,0.6)', 1);
        } else {
          prism(c, u0, v0, u0 + 0.22, v1, 0, 0.46, ...fabric);
          prism(c, u0 + 0.22, v0, u1, v1, 0, 0.22, ...fabric);
          plate(c, u0 + 0.3, v0 + 0.08, u1 - 0.08, v1 - 0.08, 0.221, '#a3b2d4', 'rgba(255,255,255,0.6)', 1);
        }
        break;
      case 'table':
        cylinder(c, cu, cv, 0, 0.27, 0.07, WOOD[1], WOOD[1], WOOD[2]);
        if (f.w === 1 && f.h === 1) cylinder(c, cu, cv, 0.27, 0.34, 0.33, ...WOOD);
        else prism(c, u0 + 0.03, v0 + 0.08, u1 - 0.03, v1 - 0.08, 0.27, 0.34, ...WOOD);
        break;
      case 'desk':
        prism(c, u0, v0 + 0.06, u1, v1 - 0.06, 0, 0.3, ...WOOD);
        prism(c, cu - 0.17, cv - 0.06, cu + 0.17, cv, 0.3, 0.56, theme.ink, '#9fc4ff', theme.ink);
        break;
      case 'bath':
        prism(c, u0, v0, u1, v1, 0, 0.25, '#ffffff', '#e7eef2', '#cbd8de');
        plate(c, u0 + 0.1, v0 + 0.1, u1 - 0.1, v1 - 0.1, 0.251, '#8fd6e8');
        break;
      case 'toilet':
        prism(c, u0 + 0.18, v0 + 0.06, u1 - 0.18, v0 + 0.26, 0, 0.42, '#ffffff', '#e7eef2', '#cbd8de');
        cylinder(c, cu, cv + 0.1, 0, 0.2, 0.19, '#ffffff', '#e7eef2', '#cbd8de');
        ring(c, cu, cv + 0.1, 0.205, 0.11, '#8fd6e8');
        break;
      case 'washer':
        prism(c, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, 0, 0.5, '#ffffff', '#e7eef2', '#cbd8de');
        ring(c, cu, cv, 0.501, 0.22, '#8fd6e8', '#9fb3bd', 2);
        break;
      case 'counter':
        prism(c, u0, v0, u1, v1, 0, 0.36, '#5d5668', CREAM[1], CREAM[2]);
        for (let i = 0; i < Math.max(f.w, f.h); i++) {
          ring(c, alongU ? f.x + i + 0.5 : cu, alongU ? cv : f.y + i + 0.5, 0.361, 0.14, null, '#d9d2e3', 1.5);
        }
        break;
      case 'plant': {
        cylinder(c, cu, cv, 0, 0.2, 0.17, '#5a4632', '#b98f5e', '#8f6b43');
        const [x, y] = project(cu, cv, 0.34);
        for (const [dx, dy, r, color] of [[-7, 0, 9, '#3f7d5c'], [8, -2, 9, '#356b50'], [0, -9, 11, '#55a075'], [1, 2, 8, '#478b66']]) {
          ellipse(c, x + dx, y + dy, r, r, color, theme.ink, 1);
        }
        break;
      }
      case 'pillar':
        prism(c, cu - 0.29, cv - 0.29, cu + 0.29, cv + 0.29, 0, 0.1, ...accent);
        cylinder(c, cu, cv, 0.1, 0.92, 0.19, theme.top, theme.wl, theme.wr);
        prism(c, cu - 0.29, cv - 0.29, cu + 0.29, cv + 0.29, 0.92, 1.04, ...accent);
        break;
      default: // closet, shelf: tall, blocks sight
        prism(c, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.03, 0, 0.9, '#a97f4d', '#7c5a37', '#5d422a');
        line(c, [project(cu, v1 + 0.03, 0.82), project(cu, v1 + 0.03, 0.08)], 'rgba(255,255,255,0.4)', 1.2);
        ellipse(c, ...project(cu - 0.12, v1 + 0.03, 0.46), 2, 2, GOLD);
        ellipse(c, ...project(cu + 0.12, v1 + 0.03, 0.46), 2, 2, GOLD);
    }
  }

  /* ---------- objects ---------- */

  function drawExit(c, x, y, entrance, active, time) {
    const pulse = 0.5 + 0.5 * Math.sin(time / 280);
    const color = active ? '#35d39a' : '#6fe0b6';
    plate(c, x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0.01, active ? `rgba(53,211,154,${0.75 + pulse * 0.25})` : 'rgba(53,211,154,0.18)');
    c.setLineDash([6, 4]);
    plate(c, x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0.012, null, color, 2);
    c.setLineDash([]);
    const [px, py] = project(x + 0.5, y + 0.5);
    c.font = `700 12px ${MONO}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = active ? '#06351f' : '#b9ffe0';
    c.fillText(entrance ? 'IN' : 'EXIT', px, py);
  }

  function drawSafe(c, b, opened, time, theme) {
    const { u0, v0, u1, v1 } = b;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
    if (!opened) ring(c, cu, cv, 0.01, 0.46 + 0.04 * Math.sin(time / 320), 'rgba(255,190,61,0.4)');
    prism(c, u0, v0, u1, v1, 0, 0.55, '#6d6788', '#4c4668', '#35304c');
    const [x, y] = project(cu, v1, 0.29);
    if (opened) {
      poly(c, [project(u0 + 0.1, v1, 0.46), project(u1 - 0.1, v1, 0.46), project(u1 - 0.1, v1, 0.1), project(u0 + 0.1, v1, 0.1)], '#1b1830');
      return;
    }
    ellipse(c, x, y, 7.5, 8.5, GOLD, '#fff2c9', 1.5);
    ellipse(c, x, y, 2.4, 2.8, '#4c4668');
    // a spark so that the goal catches the eye
    const [sx, sy] = project(cu, cv, 0.95 + 0.07 * Math.sin(time / 330));
    poly(c, [[sx, sy - 9], [sx + 5, sy], [sx, sy + 9], [sx - 5, sy]], GOLD, '#fff', 1.5);
  }

  function drawPanel(c, b, powered) {
    const { u0, v0, u1, v1 } = b;
    prism(c, u0 + 0.06, v0 + 0.12, u1 - 0.06, v1 - 0.12, 0, 0.62, '#f2f4f8', '#cfd5e2', '#a7aec0');
    const [x, y] = project((u0 + u1) / 2, v1 - 0.12, 0.34);
    line(c, [[x + 2, y - 10], [x - 4, y + 1], [x + 3, y - 1], [x - 2, y + 11]], powered ? '#f0a30a' : '#8f96a8', 2.8);
    const [lx, ly] = project((u0 + u1) / 2, (v0 + v1) / 2, 0.72);
    ellipse(c, lx, ly, 4, 4, powered ? CORAL : EXIT, '#fff', 1.5);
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

  /* ---------- figures: board-game pieces with a peaked cap ---------- */

  const screenDir = (dir) => {
    const [dx, dy] = E.DIRS[dir];
    const x = (dx - dy) * HX, y = (dx + dy) * HY;
    const n = Math.hypot(x, y);
    return [x / n, y / n];
  };

  function figure(c, u, v, dir, lift, look) {
    const [fx, fy] = screenDir(dir);
    const front = fy > 0; // facing the viewer
    ring(c, u, v, 0.012, 0.3, 'rgba(40,20,50,0.22)');

    // base disc with a pointer showing the way it faces
    cylinder(c, u, v, lift + 0.01, lift + 0.09, 0.27, look.baseTop, look.base, look.baseShade);
    const [dx, dy] = E.DIRS[dir];
    const z = lift + 0.092;
    poly(c, [
      project(u + dx * 0.4, v + dy * 0.4, z),
      project(u + dx * 0.2 - dy * 0.11, v + dy * 0.2 + dx * 0.11, z),
      project(u + dx * 0.2 + dy * 0.11, v + dy * 0.2 - dx * 0.11, z),
    ], look.pointer);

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
    const brim = () => {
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

    if (!front) brim();
    ellipse(c, x, hy, 9.5, 9.5, front ? look.skin : look.hair);
    if (front) {
      ellipse(c, x + fx * 4 - 3, hy + 4, 1.4, 1.5, '#2d2540');
      ellipse(c, x + fx * 4 + 3, hy + 4, 1.4, 1.5, '#2d2540');
    }
    // crown
    c.beginPath();
    c.arc(x, hy - 2, 10.2, Math.PI, 0);
    c.bezierCurveTo(x + 9, hy + 5, x - 9, hy + 5, x - 10.2, hy - 2);
    c.fillStyle = look.cap;
    c.fill();
    ellipse(c, x, hy - 5, 2.4, 2.1, look.button);
    if (front) brim();
  }

  function drawThief(c, u, v, dir, loot, lift) {
    figure(c, u, v, dir, lift, {
      baseTop: '#ffb48a', base: '#ff7a3d', baseShade: '#b9471a', pointer: '#fff',
      coat: '#ff8a47', coatShade: '#cc4e17', cap: '#1d2540', brim: '#0d1224', button: '#ff8a47',
      skin: '#f8c9a0', hair: '#4a3148', bag: loot,
    });
  }

  function torch(c, u, v, dir, lift) {
    const [dx, dy] = E.DIRS[dir];
    const at = (ahead, across, z) => project(u + dx * ahead - dy * across, v + dy * ahead + dx * across, lift + z);
    const hand = at(0.2, 0.2, 0.4), tip = at(0.38, 0.2, 0.4);
    const g = c.createLinearGradient(...tip, ...at(1.05, 0.2, 0.1));
    g.addColorStop(0, 'rgba(255,240,170,0.8)');
    g.addColorStop(1, 'rgba(255,240,170,0)');
    poly(c, [tip, at(1.05, -0.1, 0.05), at(1.05, 0.5, 0.05)], g);
    line(c, [hand, tip], '#d9dde8', 4.5);
    ellipse(c, tip[0], tip[1], 2.6, 2.6, '#fff6bf');
  }

  function drawGuard(c, guard, u, v, lift, time) {
    const alert = guard.mode === 'alert';
    const coat = alert ? ['#f0645a', '#a8261f'] : guard.card ? ['#2fb8ae', '#0f766f'] : ['#2b3350', '#11162a'];
    // the torch is behind the body when he faces away from us
    const away = screenDir(guard.dir)[1] < 0;
    if (away) torch(c, u, v, guard.dir, lift);
    figure(c, u, v, guard.dir, lift, {
      baseTop: '#f6f0e1', base: '#e4dcc6', baseShade: '#a99d84', pointer: alert ? CORAL : GOLD,
      coat: coat[0], coatShade: coat[1],
      cap: alert ? '#a5203a' : guard.card ? '#0b5f59' : '#1f1b2e',
      brim: alert ? '#7e162b' : guard.card ? '#07433f' : '#100e19',
      button: GOLD, skin: '#eab088', hair: '#3a2a2a', bag: false,
    });
    if (!away) torch(c, u, v, guard.dir, lift);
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
    ellipse(c, 17, 0, 8, 8, '#eab088');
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
        if (a.u1 - a.v0 <= b.u0 - b.v1 + eps || b.u1 - b.v0 <= a.u0 - a.v1 + eps) continue;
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

  function drawLabels(c, L, theme) {
    const names = L.def.labels;
    if (!names) return;
    for (const [room, name] of Object.entries(names)) {
      const own = [];
      for (let i = 0; i < L.rooms.length; i++) if (L.rooms[i] === room) own.push([i % L.w, Math.floor(i / L.w), i]);
      if (!own.length) continue;
      const mx = own.reduce((n, o) => n + o[0], 0) / own.length;
      const my = own.reduce((n, o) => n + o[1], 0) / own.length;
      const free = own.filter((o) => L.cells[o[2]] === '.');
      const [x, y] = (free.length ? free : own).sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my))[0];
      const own1 = project(x + 0.5, y + 0.5);
      text(c, name, own1[0], own1[1], 12, '#ffffff', 600);
    }
  }

  /* Highlight one guard's own view and patrol route (tap a guard). */
  function drawFocus(c, L, view, theme) {
    const guard = view.next.guards.find((o) => o.id === view.focus && o.alive);
    if (!guard) return;
    const own = E.visibleTiles(L, view.next, guard.id);
    for (let i = 0; i < own.length; i++) {
      if (!own[i]) continue;
      const x = i % L.w, y = Math.floor(i / L.w);
      plate(c, x + 0.12, y + 0.12, x + 0.88, y + 0.88, 0.01, 'rgba(255,255,255,0.22)', '#fff', 1.8);
    }
    if (guard.route) {
      const points = [...guard.route, guard.route[0]].map(([x, y]) => project(x + 0.5, y + 0.5));
      c.setLineDash([2, 8]);
      c.lineDashOffset = -view.time / 50;
      line(c, points, '#fff', 4);
      c.setLineDash([]);
      for (const [x, y] of guard.route) ring(c, x + 0.5, y + 0.5, 0.01, 0.09, '#fff', theme.ink, 1.5);
    }
    if (guard.mode === 'alert' && guard.seen) {
      const [x, y] = guard.seen;
      line(c, [project(x + 0.3, y + 0.3), project(x + 0.7, y + 0.7)], CORAL, 4);
      line(c, [project(x + 0.7, y + 0.3), project(x + 0.3, y + 0.7)], CORAL, 4);
    }
  }

  /* view: { L, theme, prev, mid, next, t (0..1), tiles, focus, moves, particles, time } */
  function draw(c, canvas, cam, view) {
    const { L, theme, prev, mid, next, t, tiles, time } = view;
    const dpr = canvas.width / canvas.clientWidth || 1;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom,
      dpr * (canvas.clientWidth / 2 - cam.x * cam.zoom),
      dpr * (canvas.clientHeight / 2 - cam.y * cam.zoom));

    drawSheet(c, L);
    drawSlab(c, L, theme);
    drawTiles(c, L, theme, tiles);
    drawLabels(c, L, theme);
    if (view.focus) drawFocus(c, L, view, theme);

    // places you can tap right now
    const pulse = 0.5 + 0.5 * Math.sin(time / 300);
    for (const [x, y] of view.moves) {
      ring(c, x + 0.5, y + 0.5, 0.012, 0.23 + pulse * 0.03, 'rgba(255,138,71,0.35)', '#ffd2b8', 2);
    }

    // flat things first, then everything that stands up, back to front
    for (let i = 0; i < L.cells.length; i++) {
      const cell = L.cells[i];
      if (cell === 'E' || cell === 'X') drawExit(c, i % L.w, Math.floor(i / L.w), cell === 'E', next.loot, time);
    }

    const items = [];
    for (const item of sceneryOf(L)) {
      let paint;
      if (item.edge) paint = () => drawEdge(c, L, next, item, theme);
      else if (item.post) paint = () => wall(c, item, theme, WALL);
      else paint = () => drawFurniture(c, item, theme);
      items.push({ u0: item.u0, v0: item.v0, u1: item.u1, v1: item.v1, paint });
    }

    for (let i = 0; i < L.cells.length; i++) {
      const cell = L.cells[i], x = i % L.w, y = Math.floor(i / L.w);
      if (cell === '$' || cell === 'P') {
        const b = spot(x + 0.5, y + 0.5, 0.33);
        b.paint = cell === '$' ? () => drawSafe(c, b, next.loot, time, theme) : () => drawPanel(c, b, next.power);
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
    c.translate(w / 2 - HX, h / 2 - 4 * HY + 6);
    drawSlab(c, L, theme);
    drawTiles(c, L, theme, tiles);
    for (let x = 0; x < 5; x++) wall(c, { u0: x + WT, v0: -WT, u1: x + 1 - WT, v1: WT }, theme);
    for (let y = 0; y < 3; y++) wall(c, { u0: -WT, v0: y + WT, u1: WT, v1: y + 1 - WT }, theme);
    drawSafe(c, spot(2.5, 0.45, 0.3), false, time, theme);
    const thief = right ? 0.5 : 4.5;
    const bob = Math.abs(Math.sin(time / 420)) * 0.03;
    if (!right) drawGuard(c, { dir: 'l', mode: 'idle', card: false }, 2.5, 1.5, 0, time);
    drawThief(c, thief, 1.5, right ? 'r' : 'l', true, bob);
    if (right) drawGuard(c, { dir: 'r', mode: 'idle', card: false }, 2.5, 1.5, 0, time);
    c.restore();
  }

  root.SNEAK.render = { HX, HY, themeOf, project, unproject, bounds, draw, drawHero };
})(window);
