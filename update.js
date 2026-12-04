/* Auto-update: every open page reloads itself soon after a new deploy.
 * version.json changes on each commit (see bump.sh).
 * Paths are relative because the site lives under /sneak/. */
(function () {
  'use strict';

  const CHECK_MS = 60000;
  const PREFIX = 'sneak-'; // other sites on the same origin keep their caches
  let current = null;
  let busy = false;
  let reloading = false;
  let registration = null;

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => { registration = reg; return reg.update(); })
      .catch(() => { /* offline support is optional */ });
  }

  function notice() {
    const el = document.createElement('div');
    el.textContent = 'New version, updating…';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;z-index:100;left:50%;top:calc(12px + env(safe-area-inset-top));'
      + 'transform:translateX(-50%);padding:10px 18px;border-radius:999px;background:#ece8df;color:#141a2b;'
      + 'font:600 14px "Segoe UI",system-ui,sans-serif;white-space:nowrap;box-shadow:0 6px 20px rgba(0,0,0,.35)';
    document.body.append(el);
  }

  async function update() {
    reloading = true;
    notice();
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith(PREFIX)).map((k) => caches.delete(k)));
    } catch (e) { /* no CacheStorage: a reload is enough */ }
    setTimeout(() => location.reload(), 900);
  }

  async function check() {
    if (busy || reloading) return;
    busy = true;
    try {
      const response = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (response.ok) {
        const { v } = await response.json();
        if (current === null) current = v;
        else if (v && v !== current) await update();
      }
    } catch (e) { /* offline: try again later */ }
    busy = false;
  }

  function wake() {
    if (document.visibilityState !== 'visible') return;
    if (registration) registration.update().catch(() => {});
    check();
  }

  check();
  setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('online', wake);
})();
