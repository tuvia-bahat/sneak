/* SNEAK – screens, input, camera and progress. */
(function () {
  'use strict';

  const { engine: E, render: R, audio } = window.SNEAK;
  let LEVELS = window.SNEAK.LEVELS;
  // ?test: the level editor plays the level it is drawing, in this very game (nothing is kept)
  const TEST = new URLSearchParams(location.search).has('test');
  if (TEST) {
    try { LEVELS = [{ par: 9999, ...JSON.parse(localStorage.getItem('sneak.test.level')), name: 'Your level' }]; } catch (e) { /* the normal levels */ }
    document.body.classList.add('test');
  }
  const $ = (sel) => document.querySelector(sel);
  const canvas = $('#board');
  const ctx = canvas.getContext('2d');

  const TURN_MS = 340;
  const TILE_W = R.HX * 2;  // width of a tile diamond in world units
  const TAP_PX = 36;        // below this on screen, start close to the player
  const CLOSE_PX = 60;
  const MAX_ZOOM = 2.2;

  /* ---------- progress ---------- */
  // kept by level name, so that adding or moving levels never hands out stars for one not played
  const STORE = TEST ? 'sneak.test.progress' : 'sneak.progress.part1.v12';
  const read = (key) => {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  };
  const progress = read(STORE) || {};
  const save = () => {
    try { localStorage.setItem(STORE, JSON.stringify(progress)); } catch (e) { /* ignore */ }
  };
  const resultOf = (i) => progress[LEVELS[i].name];
  const starsOf = (i) => (resultOf(i) ? resultOf(i).stars : 0);
  const unlocked = (i) => i === 0 || !!resultOf(i) || !!resultOf(i - 1);

  /* ---------- game state ---------- */
  let game = null; // { index, L, theme, box, state, history, anim, aiming, moves, movesFor }
  const cam = { x: 0, y: 0, zoom: 1, follow: false, all: true };
  let particles = [];
  let queued = null;

  /* ---------- screens ---------- */
  function show(id) {
    document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === id));
    closeModal();
    if (id !== 'game') game = null;
    if (id === 'levels') buildMap();
  }

  const starRow = (n) => [0, 1, 2].map((i) => (i < n ? '<b>★</b>' : '★')).join('');

  /* ---------- the level trail: a climb from the way in, at the bottom, to the safe at the top ---------- */
  const STOP = 132; // height of one step of the trail
  const swing = (i) => Math.round(Math.sin(i * 1.15) * 86);

  // a floor tile as a block, turned like the board
  const BLOCK = `<polygon class="left" points="6,24 70,40 70,56 6,40"/>
    <polygon class="right" points="70,40 90,14 90,30 70,56"/>
    <polygon class="top" points="26,0 90,14 70,40 6,24"/>`;
  const THIEF = `<svg class="thief" viewBox="0 0 40 52" aria-hidden="true">
    <ellipse cx="20" cy="47" rx="15" ry="5" fill="rgba(0,0,0,.25)"/>
    <path d="M6 44 Q6 22 20 22 Q34 22 34 44 Q20 52 6 44Z" fill="#f2662b"/>
    <circle cx="20" cy="15" r="12" fill="#ffb48a"/>
    <path d="M8 15 Q8 3 20 3 Q32 3 32 15Z" fill="#43293f"/>
    <rect x="7.5" y="12" width="25" height="7" rx="3.5" fill="#10131f"/>
    <circle cx="15" cy="15.5" r="2" fill="#fff"/><circle cx="25" cy="15.5" r="2" fill="#fff"/></svg>`;
  const SAFE = `<svg viewBox="0 0 96 92" aria-hidden="true">
    <polygon points="14,30 62,40 62,86 14,76" fill="#9aa6b8"/>
    <polygon points="62,40 84,20 84,66 62,86" fill="#6f7b90"/>
    <polygon points="36,10 84,20 62,40 14,30" fill="#ccd4e0"/>
    <circle cx="36" cy="55" r="11" fill="#eef1f6" stroke="#252c3d" stroke-width="3"/>
    <path d="M36 55 L36 47" stroke="#e5453b" stroke-width="2.5"/>
    <path d="M52 52 L52 70" stroke="#ffc247" stroke-width="4" stroke-linecap="round"/>
    <circle cx="48" cy="13" r="11" fill="#ffc247" stroke="#fff" stroke-width="2"/>
    <text x="48" y="18" text-anchor="middle" font-size="14" font-weight="800" fill="#141a2b">$</text></svg>`;

  // the stretch of trail from the middle of one block down to the one below
  const trail = (from, to, walked) => `<svg class="trail${walked ? ' walked' : ''}" viewBox="0 0 320 ${STOP}">
    <path d="M${160 + from} 46 C${160 + from} 112 ${160 + to} 112 ${160 + to} ${46 + STOP}"/></svg>`;

  function buildMap() {
    const map = $('#map');
    map.textContent = '';
    let current = null;
    LEVELS.forEach((def, i) => {
      const open = unlocked(i);
      const done = !!resultOf(i);
      const x = swing(i);
      const stop = document.createElement('div');
      stop.className = 'stop';
      stop.innerHTML = `${i ? trail(x, swing(i - 1), open) : ''}
        <button class="level ${done ? 'done' : open ? 'current' : 'locked'}" style="--x:${x}px">
          <svg class="block" viewBox="0 0 96 58">${BLOCK}<text x="48" y="26">${i + 1}</text></svg>
          ${open && !done ? THIEF : ''}
        </button>
        <div class="label ${x > 0 ? 'before' : 'after'}${open ? '' : ' locked'}" style="--x:${x}px">
          <span class="name">${def.name}</span>
          ${open ? `<span class="rating">${starRow(starsOf(i))}</span>` : '<svg><use href="#i-lock"/></svg>'}
        </div>`;
      const button = stop.querySelector('.level');
      button.disabled = !open;
      button.setAttribute('aria-label', `Level ${i + 1}: ${def.name}`);
      button.onclick = () => { audio.play('click'); startLevel(i); };
      if (open) stop.querySelector('.label').onclick = button.onclick;
      map.prepend(stop);
      if (open) current = stop;
    });
    const goal = document.createElement('div');
    goal.className = 'goal';
    goal.style.setProperty('--x', `${swing(LEVELS.length)}px`);
    goal.innerHTML = `${trail(swing(LEVELS.length), swing(LEVELS.length - 1), false)}${SAFE}`;
    map.prepend(goal);
    const total = LEVELS.reduce((n, _, i) => n + starsOf(i), 0);
    $('#total-stars').textContent = `★ ${total} / ${LEVELS.length * 3}`;
    if (current) current.scrollIntoView({ block: 'center' });
  }

  /* ---------- dialog ---------- */
  function openModal(title, html, buttons) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = html;
    const bar = $('#modal-buttons');
    bar.textContent = '';
    buttons.forEach(([label, action, cls]) => {
      const b = document.createElement('button');
      b.className = 'btn ' + (cls === undefined ? 'primary' : cls);
      b.textContent = label;
      b.onclick = () => { audio.play('click'); closeModal(); if (action) action(); };
      bar.append(b);
    });
    $('#modal').hidden = false;
    const first = bar.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }
  const closeModal = () => { $('#modal').hidden = true; };
  const modalOpen = () => !$('#modal').hidden;

  const HELP = `<ul>
    <li>Tap a neighbouring tile to move. Press Wait to stay where you are.</li>
    <li>Reach the safe, take the loot, leave the way you came.</li>
    <li>Open the safe from the tile in front of it, the side with its door.</li>
    <li><b style="color:#a56a00">Lit</b> tiles are watched. A guard sees everything ahead and beside him that no wall or tall object hides. A stronger colour means more than one guard.</li>
    <li>Only a guard who sees you himself comes after you.</li>
    <li>He shows <b style="color:var(--coral)">!</b> and walks to the last tile where he saw you. If he saw you step away from it, he follows that one step.</li>
    <li>Nobody there? He shows <b style="color:#a56a00">?</b> and walks back to his post.</li>
    <li>Drag to look around, pinch or scroll to zoom.</li>
    <li>Keyboard: arrows / WASD move, Space waits, Z undoes, R restarts.</li>
  </ul>`;

  /* ---------- level flow ---------- */
  function startLevel(index) {
    show('game');
    const L = E.parseLevel(LEVELS[index]);
    const theme = R.themeOf(index);
    game = {
      index, L, theme, box: R.bounds(L), state: E.initialState(L),
      history: [], anim: null, aiming: false, moves: [], movesFor: null,
      choosing: L.entrances.length > 1, // several entrances: tap the one to come in by
    };
    particles = [];
    queued = null;
    $('#level-name').textContent = LEVELS[index].name;
    updateHud();
    resizeCanvas();
    fitCamera(false);
  }

  function updateHud() {
    const { state: s, index } = game;
    $('#level-stats').textContent = game.choosing ? `Level ${index + 1} · Tap the way in` : `Level ${index + 1} · Turn ${s.turns}`;
    const items = [];
    if (s.loot) items.push(['#ffbe3d', 'Loot']);
    if (s.keys.includes('r')) items.push(['#ef5468', 'Red key']);
    if (s.keys.includes('b')) items.push(['#3b82f6', 'Blue key']);
    if (s.card) items.push(['#139e96', 'Keycard']);
    if (s.gun) items.push(['#141a2e', `Bullets: ${s.ammo}`]);
    $('#inventory').replaceChildren(...items.map(([color, label]) => {
      const chip = document.createElement('span');
      const dot = document.createElement('i');
      dot.style.background = color;
      chip.append(dot, label);
      return chip;
    }));
    $('#btn-shoot').hidden = !(s.gun && s.ammo > 0);
    $('#btn-shoot').classList.toggle('armed', game.aiming);
  }

  /* Tiles that a tap would act on right now. */
  function legalMoves() {
    const s = game.state;
    if (game.choosing) return game.L.entrances;
    if (s.status !== 'play') return [];
    if (game.movesFor !== s) {
      game.movesFor = s;
      game.moves = Object.entries(E.DIRS)
        .filter(([dir]) => !E.takeTurn(game.L, s, dir).refused)
        .map(([, [dx, dy]]) => [s.x + dx, s.y + dy]);
    }
    return game.moves;
  }

  function chooseEntrance(i) {
    game.state = E.initialState(game.L, i);
    game.choosing = false;
    game.movesFor = null;
    cam.follow = !cam.all;
    audio.play('click');
    updateHud();
  }

  function act(action) {
    if (!game || modalOpen() || game.choosing) return;
    if (game.anim) { queued = action; return; }
    if (game.state.status !== 'play') return;
    if (game.aiming) {
      if (action === 'wait') { setAiming(false); return; }
      action = 'shoot-' + action;
      game.aiming = false;
    }
    const result = E.takeTurn(game.L, game.state, action);
    if (result.refused) {
      audio.play('blocked');
      updateHud();
      return;
    }
    game.history.push(game.state);
    game.anim = { prev: game.state, mid: result.mid, start: performance.now() };
    game.state = result.state;
    cam.follow = !cam.all;
    playEvents(result.events, action);
    updateHud();
  }

  function playEvents(events, action) {
    const { state: s } = game;
    const at = (x, y) => {
      const [px, py] = R.project(x + 0.5, y + 0.5, 0.4);
      return { x: px, y: py };
    };
    if (action === 'wait') audio.play('wait');
    for (const ev of events) {
      if (ev.type === 'step') audio.play('step');
      else if (ev.type === 'door') audio.play('door');
      else if (ev.type === 'pickup') {
        audio.play('pickup');
        burst(at(s.x, s.y), '#ffffff', 10);
      } else if (ev.type === 'loot') {
        audio.play('loot');
        burst(at(s.x, s.y), '#ffbe3d', 18);
        popup(at(s.x, s.y), 'LOOT', '#ffe49a');
      } else if (ev.type === 'power') {
        audio.play('power');
        popup(at(s.x, s.y), 'POWER OFF', '#ffe49a');
      } else if (ev.type === 'shot') {
        audio.play('shot');
        const [x0, y0] = ev.from, [x1, y1] = ev.to;
        const n = Math.abs(x1 - x0) + Math.abs(y1 - y0);
        for (let i = 1; i <= n; i++) {
          const p = at(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
          particles.push({ ...p, vx: 0, vy: 0, life: 0.5 + (0.5 * i) / n, size: 5, color: '#ffbe3d' });
        }
      } else if (ev.type === 'spot') {
        audio.play('spot');
        if (navigator.vibrate) navigator.vibrate(60);
      } else if (ev.type === 'lost') {
        audio.play('lost');
      } else if (ev.type === 'kill') {
        const g = s.guards.find((o) => o.id === ev.id);
        burst(at(g.x, g.y), '#ef5468', 10);
      }
    }
  }

  function burst(p, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 110;
      particles.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, size: 3 + Math.random() * 3, color });
    }
  }

  function popup(p, str, color) {
    particles.push({ x: p.x, y: p.y - 30, vx: 0, vy: -34, life: 1.5, size: 15, color, text: str });
  }

  function finishTurn() {
    game.anim = null;
    const s = game.state;
    if (s.status === 'won') return win();
    if (s.status === 'caught') {
      queued = null;
      audio.play('caught');
      openModal('Caught', '<p>The guard got you.</p>', [
        ['Step back', undo],
        ['Restart', () => startLevel(game.index), ''],
      ]);
      return;
    }
    if (queued) {
      const next = queued;
      queued = null;
      act(next);
    }
  }

  function win() {
    queued = null;
    const { index, state: s } = game;
    const def = LEVELS[index];
    const fast = s.turns <= def.par;
    // being seen costs nothing: luring guards is part of the game
    const ace = def.ace || Math.round(def.par * 0.85);
    const sharp = s.turns <= ace;
    const stars = 1 + fast + sharp;
    const best = resultOf(index);
    progress[def.name] = {
      stars: Math.max(stars, starsOf(index)),
      turns: best ? Math.min(best.turns, s.turns) : s.turns,
    };
    save();
    audio.play('win');
    const last = index === LEVELS.length - 1;
    if (TEST) {
      openModal('Clean getaway', `<div class="checks"><div class="check">Job done in ${s.turns} turns</div></div>`, [['Replay', () => startLevel(0)]]);
      return;
    }
    const row = (ok, label) => `<div class="check${ok ? '' : ' no'}">${label}</div>`;
    openModal(last ? 'Part 1 complete' : 'Clean getaway', `
      <div class="stars">${starRow(stars)}</div>
      <div class="checks">
        ${row(true, `Job done in ${s.turns} turns`)}
        ${row(fast, 'Quick work')}
        ${row(sharp, 'Master thief')}
      </div>`, [
      last ? ['All levels', () => show('levels')] : ['Next level', () => startLevel(index + 1)],
      ['Replay', () => startLevel(index), ''],
      ...(last ? [] : [['All levels', () => show('levels'), '']]),
    ]);
  }

  function undo() {
    if (!game || game.anim || !game.history.length) return;
    game.state = game.history.pop();
    game.aiming = false;
    particles = [];
    queued = null;
    cam.follow = !cam.all;
    closeModal();
    audio.play('click');
    updateHud();
  }

  function setAiming(on) {
    if (!game || !game.state.ammo) on = false;
    game.aiming = on;
    updateHud();
  }

  /* ---------- camera (works in projected, on-screen world units) ---------- */
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
  }

  const fitZoom = () => Math.min(
    (canvas.clientWidth - 16) / (game.box.x1 - game.box.x0),
    (canvas.clientHeight - 24) / (game.box.y1 - game.box.y0),
  );
  const minZoom = () => Math.min(fitZoom(), 24 / TILE_W);

  const playerPoint = () => R.project(game.state.x + 0.5, game.state.y + 0.5, 0.3);

  /* Show the whole model; on big ones start close to the player unless "all" was asked. */
  function fitCamera(all) {
    const fit = Math.min(fitZoom(), 124 / TILE_W);
    const close = !all && fit < TAP_PX / TILE_W;
    const b = game.box;
    cam.zoom = close ? CLOSE_PX / TILE_W : fit;
    [cam.x, cam.y] = close ? playerPoint() : [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    cam.follow = close;
    cam.all = !close;
    clampCamera();
  }

  function clampCamera() {
    const b = game.box, margin = 24;
    const clamp = (value, lo, hi, half) => {
      if (hi - lo <= half * 2) return (lo + hi) / 2;
      return Math.max(lo + half - margin, Math.min(hi - half + margin, value));
    };
    cam.x = clamp(cam.x, b.x0, b.x1, canvas.clientWidth / 2 / cam.zoom);
    cam.y = clamp(cam.y, b.y0, b.y1, canvas.clientHeight / 2 / cam.zoom);
  }

  // Keep the player near the middle of the screen on boards bigger than the view.
  function followPlayer(dt) {
    if (!cam.follow || pointers.size) return;
    const [px, py] = playerPoint();
    const slackX = (canvas.clientWidth * 0.15) / cam.zoom, slackY = (canvas.clientHeight * 0.15) / cam.zoom;
    const tx = Math.max(px - slackX, Math.min(px + slackX, cam.x));
    const ty = Math.max(py - slackY, Math.min(py + slackY, cam.y));
    const k = Math.min(1, dt * 7);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    clampCamera();
  }

  const toWorld = (sx, sy) => ({
    x: cam.x + (sx - canvas.clientWidth / 2) / cam.zoom,
    y: cam.y + (sy - canvas.clientHeight / 2) / cam.zoom,
  });

  function zoomAt(factor, sx = canvas.clientWidth / 2, sy = canvas.clientHeight / 2) {
    if (!game) return;
    const before = toWorld(sx, sy);
    cam.zoom = Math.max(minZoom(), Math.min(MAX_ZOOM, cam.zoom * factor));
    const after = toWorld(sx, sy);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
    cam.follow = false;
    cam.all = false;
    clampCamera();
  }

  /* ---------- pointer input: tap, drag to pan, pinch to zoom ---------- */
  const pointers = new Map();
  let gesture = null;

  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) gesture = { start: local(e), dragged: false };
    else if (gesture) gesture.dragged = true;
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!game || !pointers.has(e.pointerId)) return;
    const before = pointers.get(e.pointerId);
    const now = local(e);
    if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(before.x - other.x, before.y - other.y);
      const d1 = Math.hypot(now.x - other.x, now.y - other.y);
      if (d0 > 0) zoomAt(d1 / d0, (now.x + other.x) / 2, (now.y + other.y) / 2);
    }
    if (gesture && Math.hypot(now.x - gesture.start.x, now.y - gesture.start.y) > 10) gesture.dragged = true;
    if (gesture && gesture.dragged) {
      cam.x -= (now.x - before.x) / cam.zoom / pointers.size;
      cam.y -= (now.y - before.y) / cam.zoom / pointers.size;
      cam.follow = false;
      clampCamera();
    }
    pointers.set(e.pointerId, now);
  });

  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (!pointers.size) {
      if (e.type === 'pointerup' && gesture && !gesture.dragged) tap(local(e));
      gesture = null;
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    zoomAt(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  }, { passive: false });

  /* Figures stand above their tile, so a touch on the body counts too. */
  const onFigure = (w, x, y) => {
    const [px, py] = R.project(x + 0.5, y + 0.5);
    return Math.abs(w.x - px) < 17 && w.y > py - 40 && w.y < py + 9;
  };

  function tap(p) {
    if (!game) return;
    const w = toWorld(p.x, p.y);
    const [x, y] = R.unproject(w.x, w.y).map(Math.floor);
    const s = game.state;
    const dx = x - s.x, dy = y - s.y;

    if (game.choosing) {
      const i = game.L.entrances.findIndex(([ex, ey]) => ex === x && ey === y);
      if (i >= 0) chooseEntrance(i);
      return;
    }

    if (game.aiming) {
      // any tile in a straight line picks that direction
      const guard = s.guards.find((g) => g.alive && onFigure(w, g.x, g.y) && (g.x === s.x || g.y === s.y));
      const ax = guard ? guard.x - s.x : dx, ay = guard ? guard.y - s.y : dy;
      if (!ax !== !ay) act(ax > 0 ? 'r' : ax < 0 ? 'l' : ay > 0 ? 'd' : 'u');
      return;
    }

    // 1. a ringed tile  2. a figure  3. whatever tile is under the finger
    if (legalMoves().some(([mx, my]) => mx === x && my === y)) {
      act(dx > 0 ? 'r' : dx < 0 ? 'l' : dy > 0 ? 'd' : 'u');
      return;
    }
    const guard = s.guards.find((g) => g.alive && ((g.x === x && g.y === y) || onFigure(w, g.x, g.y)));
    if (guard) return; // a tap on a guard is never read as a move or a wait
    if ((!dx && !dy) || onFigure(w, s.x, s.y)) return; // waiting is only done with the Wait button
    if (Math.abs(dx) + Math.abs(dy) === 1) act(dx > 0 ? 'r' : dx < 0 ? 'l' : dy > 0 ? 'd' : 'u'); // says why not
  }

  /* ---------- keyboard and buttons ---------- */
  const KEYS = {
    ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r',
    KeyW: 'u', KeyS: 'd', KeyA: 'l', KeyD: 'r', Space: 'wait',
  };

  window.addEventListener('keydown', (e) => {
    if (!game || e.ctrlKey || e.metaKey || e.altKey) return;
    if (modalOpen()) {
      if (e.code === 'KeyZ' && game.state.status === 'caught') undo();
      return;
    }
    if (KEYS[e.code]) { e.preventDefault(); act(KEYS[e.code]); }
    else if (e.code === 'KeyZ') undo();
    else if (e.code === 'KeyR') startLevel(game.index);
    else if (e.code === 'KeyF') setAiming(!game.aiming);
    else if (e.code === 'Escape') setAiming(false);
    else if (e.key === '+' || e.key === '=') zoomAt(1.25);
    else if (e.key === '-') zoomAt(0.8);
  });

  // blur after click so that Space keeps meaning "wait" rather than "press the button again"
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.closest('#modal')) b.blur();
  });

  document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { audio.play('click'); show(b.dataset.go); }; });
  $('#btn-play').onclick = () => { audio.play('click'); show('levels'); };
  $('#btn-help').onclick = () => openModal('How to play', HELP, [['Got it']]);
  $('#btn-info').onclick = () => openModal('How to play', HELP, [['Back to the game']]);
  $('#btn-wait').onclick = () => act('wait');
  $('#btn-restart').onclick = () => startLevel(game.index);
  $('#btn-shoot').onclick = () => setAiming(!game.aiming);
  const soundIcon = () => { $('#sound-icon').setAttribute('href', audio.muted ? '#i-mute' : '#i-sound'); };
  $('#btn-sound').onclick = () => { audio.toggle(); soundIcon(); audio.play('click'); };
  soundIcon();

  // the stage changes size with the window and with the browser's own bars
  new ResizeObserver(() => {
    if (!game || !canvas.clientWidth) return;
    resizeCanvas();
    fitCamera(false);
  }).observe($('#stage'));

  /* ---------- install as an app ---------- */
  let installPrompt = null;
  const installButton = $('#btn-install');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (ios && !standalone) installButton.hidden = false;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    installButton.hidden = false;
  });
  window.addEventListener('appinstalled', () => { installButton.hidden = true; });
  installButton.onclick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      installButton.hidden = true;
    } else {
      openModal('Install on iPhone', '<p>In Safari, tap Share, then "Add to Home Screen".</p>', [['Got it']]);
    }
  };
  /* ---------- main loop ---------- */
  const hero = $('#hero').getContext('2d');
  hero.setTransform(2, 0, 0, 2, 0, 0);

  let last = performance.now();
  function frame(time) {
    const dt = Math.min(0.05, (time - last) / 1000);
    last = time;
    if (game) {
      const t = game.anim ? Math.max(0, Math.min(1, (time - game.anim.start) / TURN_MS)) : 1;
      particles = particles.filter((p) => p.life > 0);
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt * (p.text ? 0.9 : 1.6);
      }
      followPlayer(dt);
      // While the player's half is playing, show the light as it was when they landed.
      const lightState = t < 0.75 && game.anim ? game.anim.mid : game.state;
      R.draw(ctx, canvas, cam, {
        L: game.L,
        theme: game.theme,
        prev: game.anim ? game.anim.prev : game.state,
        mid: game.anim ? game.anim.mid : game.state,
        next: game.state,
        t,
        tiles: E.visibleTiles(game.L, lightState),
        moves: game.anim || game.aiming ? [] : legalMoves(),
        particles,
        time,
      });
      if (game.anim && t >= 1) finishTurn();
    } else if ($('#home').classList.contains('active')) {
      R.drawHero(hero, 340, 300, time);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  if (TEST) startLevel(0);

  // handy for debugging and automated checks
  window.SNEAK.app = { startLevel, act, show, get game() { return game; }, cam };
})();
