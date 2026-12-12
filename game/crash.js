/* Ember & Ore crash reporter. Loaded first (before account.js and game.js), so it also catches a game that fails to start.
   Every script error and unhandled promise failure is grouped (same message and place = one report with a count),
   sent to the server a few seconds later (POST /api/crash, see ember-and-ore-server src/safety.js) and shown to the
   owner in the Owner panel > Crashes. Nothing personal is sent: the error, the game version, the platform, which screen
   was open and the hero's class, level and area. Players who turn it off in Settings (G.set.noCrash) send nothing.
   If the game keeps failing (many errors in a short time) the player gets a small notice with a Reload button. */
(function () {
  'use strict';
  const SERVER = 'https://ember-and-ore-server.blakesdayton.workers.dev'.replace(/\/$/, ''), BUILD = '1797092805';
  const MAX_KINDS = 25, SEND_MS = 4000, BURST = 8, BURST_MS = 15000;
  const groups = new Map(), queue = [], seen = [];
  let timer = 0, burst = [], warned = false, last = '';
  const safe = f => { try { return f(); } catch (e) { return ''; } };
  const version = () => safe(() => UPDATES[0][0]) || safe(() => document.querySelector('[data-ver]').dataset.ver) || '?';
  const build = () => /^\d+$/.test(BUILD) ? BUILD : '';
  const platform = () => window.desktop ? 'pc' : safe(() => matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? 'app' : /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'phone' : 'web';
  const where = () => safe(() => { const c = cur(); if (!c) return ''; let z = ''; try { const a = AG.get(c.id); z = REG[zoneAt(a.x, a.z)].n; } catch (e) { } return clsName(c) + ' lv ' + c.lvl + (z ? ', ' + z : '') + (typeof win === 'string' && win ? ', window ' + win : ''); }) || '';
  const off = () => safe(() => !!(G && G.set && G.set.noCrash));
  /* noise that is not our bug: browser extensions, cross-origin "Script error." with no details, resize loop warnings */
  const noise = (msg, src) => /ResizeObserver loop|^Script error\.?$|Non-Error promise rejection captured|NotAllowedError: play\(\)|The play\(\) request was interrupted/i.test(msg) || /^(chrome|moz|safari)-extension:|^webkit-masked-url:/.test(src || '');

  function add(kind, err, msg, src, line, col) {
    msg = String(msg || (err && err.message) || err || 'Unknown error').slice(0, 300);
    const stack = String((err && err.stack) || '').slice(0, 2000);
    if (noise(msg, src)) return;
    const key = kind + '|' + msg + '|' + (line || stack.split('\n')[1] || '');
    const now = Date.now();
    burst = burst.filter(t => now - t < BURST_MS); burst.push(now);
    if (burst.length >= BURST && !warned) { warned = true; notice(); }
    let g = groups.get(key);
    if (g) { g.n++; g.dirty = true; } else {
      if (groups.size >= MAX_KINDS) return;
      g = { kind, msg, stack, src: String(src || '').replace(/\?.*$/, '').split('/').pop(), line: line | 0, col: col | 0, n: 1, dirty: true };
      groups.set(key, g); seen.push(g); last = msg;
    }
    g.ver = version(); g.build = build(); g.plat = platform(); g.screen = safe(() => SCREEN) || 'loading'; g.ctx = where();
    if (!queue.includes(g)) queue.push(g);
    clearTimeout(timer); timer = setTimeout(flush, SEND_MS);
  }
  function payload() { return queue.splice(0).filter(g => g.dirty).map(g => { g.dirty = false; const n = g.n - (g.sent || 0); g.sent = g.n; return { kind: g.kind, msg: g.msg, stack: g.stack, src: g.src, line: g.line, col: g.col, ver: g.ver, build: g.build, plat: g.plat, screen: g.screen, ctx: g.ctx, n }; }).filter(r => r.n > 0); }
  function flush(beacon) {
    if (off() || !queue.length) { queue.length = 0; return; }
    const reports = payload(); if (!reports.length) return;
    const body = JSON.stringify({ reports });
    try {
      if (window.eoAccount && eoAccount.crash && !beacon) return void eoAccount.crash(reports).catch(() => { });
      if (!/^https?:\/\//.test(SERVER)) return;   // the claude.ai version has no game server: reports stay on this device
      if (beacon && navigator.sendBeacon) return void navigator.sendBeacon(SERVER + '/api/crash', new Blob([body], { type: 'application/json' }));
      fetch(SERVER + '/api/crash', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => { });
    } catch (e) { }
  }
  function notice() {
    const show = () => {
      if (!document.body || document.getElementById('eocrash')) return;
      const d = document.createElement('div'); d.id = 'eocrash';
      d.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:99;background:rgba(30,14,20,.96);border:1px solid #ff8a6a;border-radius:8px;padding:10px 14px;color:#ffe0d6;font:600 13px Nunito,sans-serif;max-width:min(92vw,460px);display:flex;gap:10px;align-items:center;box-shadow:0 4px 18px #0008';
      d.innerHTML = '<span style="flex:1">Something keeps going wrong in the game. It has been reported automatically. Reloading usually fixes it, and your progress is saved.</span>';
      const b = document.createElement('button'); b.textContent = 'Reload'; b.style.cssText = 'font:700 13px Nunito,sans-serif;padding:6px 12px;border-radius:6px;border:1px solid #ffb08a;background:#5a2a22;color:#fff;cursor:pointer';
      b.onclick = () => { try { if (typeof save === 'function') save(); } catch (e) { } flush(true); location.reload(); };
      const x = document.createElement('button'); x.textContent = '✕'; x.setAttribute('aria-label', 'Close'); x.style.cssText = 'background:none;border:0;color:#ffb08a;font-size:16px;cursor:pointer';
      x.onclick = () => d.remove(); d.append(b, x); document.body.appendChild(d);
    };
    document.body ? show() : addEventListener('DOMContentLoaded', show);
  }
  addEventListener('error', e => { if (e.target && e.target !== window && !e.error) return; add('error', e.error, e.message, e.filename, e.lineno, e.colno); });   // resource load errors (images) are not crashes
  addEventListener('unhandledrejection', e => { const r = e.reason; add('promise', r instanceof Error ? r : null, r instanceof Error ? r.message : (typeof r === 'string' ? r : safe(() => JSON.stringify(r)) || String(r))); });
  addEventListener('pagehide', () => flush(true));
  /* for the game and its tests: what was caught this session, and a way to report a problem the game caught itself */
  window.eoCrash = { seen: () => seen.map(g => ({ msg: g.msg, n: g.n, kind: g.kind, screen: g.screen })), report: (err, where) => add('caught', err, (where ? where + ': ' : '') + ((err && err.message) || err)), last: () => last };
})();
