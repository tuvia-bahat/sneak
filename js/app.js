/* SNEAK – screens, input, camera and progress. */
(function () {
  'use strict';

  const { engine: E, render: R, audio, LEVELS } = window.SNEAK;
  const $ = (sel) => document.querySelector(sel);
  const canvas = $('#board');
  const ctx = canvas.getContext('2d');

  const TURN_MS = 340;
  const TILE_W = R.HX * 2;  // width of a tile diamond in world units
  const TAP_PX = 36;        // below this on screen, start close to the player
  const CLOSE_PX = 60;
  const MAX_ZOOM = 2.2;

  const REFUSALS = {
    needr: 'הדלת נעולה. צריך מפתח אדום.',
    needb: 'הדלת נעולה. צריך מפתח כחול.',
    needcard: 'דלת מאובטחת. צריך כרטיס גישה.',
    electric: 'נעילה חשמלית. חפשו את לוח החשמל.',
    guard: 'שומר חוסם את הדרך.',
    noammo: 'אין כדורים.',
    empty: 'הכספת ריקה. השלל כבר אצלכם!',
    poweroff: 'החשמל כבר מנותק.',
  };

  /* ---------- progress ---------- */
  let progress = {};
  try { progress = JSON.parse(localStorage.getItem('sneak.progress')) || {}; } catch (e) { progress = {}; }
  const save = () => {
    try { localStorage.setItem('sneak.progress', JSON.stringify(progress)); } catch (e) { /* ignore */ }
  };
  const starsOf = (i) => (progress[i] ? progress[i].stars : 0);
  const unlocked = (i) => i === 0 || !!progress[i - 1];

  /* ---------- game state ---------- */
  let game = null; // { index, L, theme, box, state, history, anim, focus, aiming, moves, movesFor }
  const cam = { x: 0, y: 0, zoom: 1, follow: false, all: true };
  let particles = [];
  let queued = null;
  let toastTimer = 0;

  /* ---------- screens ---------- */
  function show(id) {
    document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === id));
    closeModal();
    if (id !== 'game') game = null;
    if (id === 'levels') buildMap();
  }

  const starRow = (n) => [0, 1, 2].map((i) => (i < n ? '<b>★</b>' : '★')).join('');

  /* Case files pinned up the board, tied with red string: job 1 is at the bottom. */
  function buildMap() {
    const map = $('#map');
    map.textContent = '';
    const shift = (i) => (i % 2 ? 62 : -62);
    let current = null;
    LEVELS.forEach((def, i) => {
      const open = unlocked(i);
      const done = !!progress[i];
      const stop = document.createElement('div');
      stop.className = 'stop';
      const string = i
        ? `<svg class="string"><path d="M${150 + shift(i)} 14 Q150 112 ${150 + shift(i - 1)} 144"/></svg>`
        : '';
      stop.innerHTML = `${string}<button class="file${done ? ' done' : open ? ' current' : ''}"
          style="--x:${shift(i)}px;--tilt:${((i * 37) % 7) - 3}deg">
          <span class="num" dir="ltr">№ ${String(i + 1).padStart(2, '0')}</span>
          <span class="name">${open ? def.name : '<svg><use href="#i-lock"/></svg>'}</span>
          <span class="rating">${starRow(starsOf(i))}</span>
          ${done ? '<span class="mark">בוצע</span>' : ''}
        </button>`;
      const file = stop.querySelector('.file');
      file.disabled = !open;
      file.setAttribute('aria-label', `שלב ${i + 1}: ${def.name}`);
      file.onclick = () => { audio.play('click'); startLevel(i); };
      map.prepend(stop);
      if (open) current = stop;
    });
    const total = LEVELS.reduce((n, _, i) => n + starsOf(i), 0);
    $('#total-stars').textContent = `★ ${total} / ${LEVELS.length * 3}`;
    if (current) map.scrollTop = current.offsetTop - map.offsetTop - map.clientHeight / 2 + 70;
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
    <li>נוגעים במשבצת סמוכה כדי לזוז. נוגעים בעצמכם כדי להמתין.</li>
    <li>מגיעים לכספת, לוקחים את השלל ויוצאים דרך הכניסה או יציאת חירום.</li>
    <li>כספת ולוח חשמל מפעילים בנגיעה בהם ממשבצת צמודה.</li>
    <li>משבצות <b style="color:#a56a00">מוארות</b> נצפות. שומר רואה קדימה, וגם את השורה שמימינו ומשמאלו.</li>
    <li>שומר שמבחין בכם מקבל <b style="color:var(--coral)">!</b> ורודף עד המקום האחרון שבו ראה אתכם. אם לא מצא, חוזר.</li>
    <li>שומרים שבקשר עין מזעיקים זה את זה.</li>
    <li>גוררים כדי להסתכל מסביב, צובטים לזום, ונוגעים בשומר כדי לראות את מה שהוא רואה.</li>
  </ul>`;

  function toast(message, ms = 3200) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  /* ---------- level flow ---------- */
  function startLevel(index) {
    show('game');
    const L = E.parseLevel(LEVELS[index]);
    const theme = R.themeOf(index);
    game = {
      index, L, theme, box: R.bounds(L), state: E.initialState(L),
      history: [], anim: null, focus: null, aiming: false, moves: [], movesFor: null,
    };
    particles = [];
    queued = null;
    $('#level-name').textContent = LEVELS[index].name;
    updateHud();
    resizeCanvas();
    fitCamera(false);
    toast(LEVELS[index].hint, 6000);
  }

  function updateHud() {
    const { state: s, index, history } = game;
    $('#level-stats').textContent = `שלב ${index + 1} · תור ${s.turns} מתוך ${LEVELS[index].par}`;
    const items = [];
    if (s.loot) items.push(['#ffbe3d', 'השלל אצלכם']);
    if (s.keys.includes('r')) items.push(['#ef5468', 'מפתח אדום']);
    if (s.keys.includes('b')) items.push(['#3b82f6', 'מפתח כחול']);
    if (s.card) items.push(['#139e96', 'כרטיס גישה']);
    if (s.gun) items.push(['#141a2e', `כדורים: ${s.ammo}`]);
    $('#inventory').replaceChildren(...items.map(([color, label]) => {
      const chip = document.createElement('span');
      const dot = document.createElement('i');
      dot.style.background = color;
      chip.append(dot, label);
      return chip;
    }));
    $('#btn-shoot').hidden = !(s.gun && s.ammo > 0);
    $('#btn-shoot').classList.toggle('armed', game.aiming);
    $('#btn-undo').disabled = history.length === 0;
  }

  /* Tiles that a tap would act on right now. */
  function legalMoves() {
    const s = game.state;
    if (s.status !== 'play') return [];
    if (game.movesFor !== s) {
      game.movesFor = s;
      game.moves = Object.entries(E.DIRS)
        .filter(([dir]) => !E.takeTurn(game.L, s, dir).refused)
        .map(([, [dx, dy]]) => [s.x + dx, s.y + dy]);
    }
    return game.moves;
  }

  function act(action) {
    if (!game || modalOpen()) return;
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
      if (REFUSALS[result.refused]) toast(REFUSALS[result.refused]);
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
        if (ev.item === 'gun') toast('אקדח! לחצו על "ירי" וגעו בכיוון.');
        if (ev.item === 'card') toast('כרטיס גישה בידיכם.');
      } else if (ev.type === 'loot') {
        audio.play('loot');
        burst(at(s.x, s.y), '#ffbe3d', 18);
        popup(at(s.x, s.y), 'LOOT', '#ffe49a');
        toast('השלל אצלכם! עכשיו לצאת.');
      } else if (ev.type === 'power') {
        audio.play('power');
        popup(at(s.x, s.y), 'POWER OFF', '#ffe49a');
        toast('החשמל נותק. הדלת הצהובה פתוחה.');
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
      } else if (ev.type === 'chain') {
        toast('שומר נוסף הוזעק!');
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
      openModal('נתפסתם', '<p>השומר השיג אתכם.</p>', [
        ['צעד אחורה', undo],
        ['מחדש', () => startLevel(game.index), ''],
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
    const calm = def.calm || 0;
    const quiet = s.spotted <= calm;
    const stars = 1 + fast + quiet;
    const best = progress[index];
    progress[index] = {
      stars: Math.max(stars, starsOf(index)),
      turns: best ? Math.min(best.turns, s.turns) : s.turns,
    };
    save();
    audio.play('win');
    const last = index === LEVELS.length - 1;
    const row = (ok, label) => `<div class="check${ok ? '' : ' no'}">${label}</div>`;
    openModal(last ? 'כל השלבים הושלמו' : 'יצאתם עם השלל', `
      <div class="stars">${starRow(stars)}</div>
      <div class="checks">
        ${row(true, 'המשימה הושלמה')}
        ${row(fast, `עד ${def.par} תורות (עשיתם ${s.turns})`)}
        ${row(quiet, calm ? `לכל היותר ${calm} אזעקות (היו ${s.spotted})` : 'בלי שאף שומר הבחין בכם')}
      </div>`, [
      last ? ['לכל השלבים', () => show('levels')] : ['לשלב הבא', () => startLevel(index + 1)],
      ['שוב', () => startLevel(index), ''],
      ...(last ? [] : [['לכל השלבים', () => show('levels'), '']]),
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
    if (on) toast('געו במשבצת בכיוון הירי. לביטול: שוב על "ירי".');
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
    const fit = Math.min(fitZoom(), 96 / TILE_W);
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
    return Math.abs(w.x - px) < 17 && w.y > py - 50 && w.y < py + 8;
  };

  function tap(p) {
    if (!game) return;
    const w = toWorld(p.x, p.y);
    const [x, y] = R.unproject(w.x, w.y).map(Math.floor);
    const s = game.state;
    const dx = x - s.x, dy = y - s.y;

    if (game.aiming) {
      // any tile in a straight line picks that direction
      const guard = s.guards.find((g) => g.alive && onFigure(w, g.x, g.y) && (g.x === s.x || g.y === s.y));
      const ax = guard ? guard.x - s.x : dx, ay = guard ? guard.y - s.y : dy;
      if (!ax !== !ay) act(ax > 0 ? 'r' : ax < 0 ? 'l' : ay > 0 ? 'd' : 'u');
      return;
    }

    // 1. a ringed tile  2. a figure  3. whatever tile is under the finger
    if (legalMoves().some(([mx, my]) => mx === x && my === y)) {
      game.focus = null;
      act(dx > 0 ? 'r' : dx < 0 ? 'l' : dy > 0 ? 'd' : 'u');
      return;
    }
    const guard = s.guards.find((g) => g.alive && ((g.x === x && g.y === y) || onFigure(w, g.x, g.y)));
    if (guard) { game.focus = game.focus === guard.id ? null : guard.id; return; }
    game.focus = null;
    if ((!dx && !dy) || onFigure(w, s.x, s.y)) act('wait');
    else if (Math.abs(dx) + Math.abs(dy) === 1) act(dx > 0 ? 'r' : dx < 0 ? 'l' : dy > 0 ? 'd' : 'u'); // says why not
    else if (E.cellAt(game.L, x, y) !== '#') toast('אפשר לזוז רק למשבצת סמוכה.', 1600);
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
  $('#btn-help').onclick = () => openModal('איך משחקים?', HELP, [['הבנתי']]);
  $('#btn-info').onclick = () => openModal(LEVELS[game.index].name, `<p>${LEVELS[game.index].hint}</p>${HELP}`, [['חזרה למשחק']]);
  $('#btn-undo').onclick = undo;
  $('#btn-wait').onclick = () => act('wait');
  $('#btn-restart').onclick = () => startLevel(game.index);
  $('#btn-shoot').onclick = () => setAiming(!game.aiming);
  $('#btn-fit').onclick = () => {
    if (!cam.all) { fitCamera(true); return; }
    cam.zoom = Math.min(MAX_ZOOM, Math.max(CLOSE_PX / TILE_W, fitZoom() * 1.5));
    [cam.x, cam.y] = playerPoint();
    cam.all = false;
    cam.follow = true;
    clampCamera();
  };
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
      openModal('התקנה באייפון', '<p>ב-Safari: לחצו על כפתור השיתוף ואז "הוסף למסך הבית".</p>', [['הבנתי']]);
    }
  };
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
  }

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
        focus: game.focus,
        moves: game.anim || game.aiming ? [] : legalMoves(),
        particles,
        time,
      });
      if (game.anim && t >= 1) finishTurn();
    } else if ($('#home').classList.contains('active')) {
      R.drawHero(hero, 340, 240, time);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // handy for debugging and automated checks
  window.SNEAK.app = { startLevel, act, show, get game() { return game; }, cam };
})();
