/* Browser and phone version only (does nothing in the desktop app): installs the offline cache (sw.js) and tells the
   player when a new game build is in.
   (1.1.10) The site is checked when the game opens, every 10 minutes and whenever the player comes back to the tab or app.
   (1.1.14) The game never restarts by itself any more. 1.1.10 reloaded at once on the title, hero or creation screen, and
   during play reloaded the moment you came back from another app; players lost their place without being asked. Now a
   new build only shows "A game update is ready" with Restart now / Later. Later hides it for 20 minutes, then it comes
   back. The update also applies on its own the next time the game is opened, because the page is fetched online first. */
(() => {
  if (window.desktop || !('serviceWorker' in navigator) || location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  const BUILD = '1798222755';   // this page's build (filled in by prepare-game.js)
  let pending = false, shown = false, snoozeUntil = 0, reloading = false;
  function restart() {
    if (reloading) return; reloading = true;
    try { typeof save === 'function' && save(); } catch (e) { }
    try { typeof cloudSave === 'function' && cloudSave(); } catch (e) { }
    setTimeout(() => location.reload(), 300);
  }
  function banner() {
    if (shown || Date.now() < snoozeUntil || reloading) return; shown = true;
    if (!document.getElementById('eo-upd-css')) { const st = document.createElement('style'); st.id = 'eo-upd-css'; st.textContent = `
      #eo-upd{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483000;display:flex;gap:14px;align-items:center;padding:12px 14px 12px 18px;border-radius:12px;background:rgba(22,18,34,.97);border:1px solid #c9a24a;color:#f3e6c4;font:600 15px Nunito,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.5);max-width:calc(100vw - 24px);box-sizing:border-box}
      #eo-upd button{font:800 15px Nunito,system-ui,sans-serif;border-radius:10px;min-height:44px;padding:10px 18px;border:1px solid #c9a24a;cursor:pointer;touch-action:manipulation}
      #eo-upd .go{background:#c9a24a;color:#1a1424}#eo-upd .no{background:transparent;color:#f3e6c4;border-color:#5a4c70;margin-left:8px}
      @media (max-width:560px){#eo-upd{flex-direction:column;align-items:stretch;text-align:center;width:calc(100vw - 24px);gap:10px}#eo-upd button{width:100%;min-height:48px}#eo-upd .no{margin:6px 0 0;min-height:44px}}`; document.head.appendChild(st); }
    const b = document.createElement('div'); b.id = 'eo-upd';
    b.innerHTML = '<span>A game update is ready. Restart to apply it (your progress is saved first), or keep playing and it applies the next time you open the game.</span>';
    const go = document.createElement('button'), no = document.createElement('button');
    go.textContent = 'Restart now'; no.textContent = 'Later'; go.className = 'go'; no.className = 'no';
    go.onclick = () => { go.textContent = 'Restarting…'; restart(); };
    no.onclick = () => { b.remove(); shown = false; snoozeUntil = Date.now() + 20 * 60e3; };
    b.append(go, no); document.body.appendChild(b);
  }
  function ready() { pending = true; banner(); }
  // "Later" only hides the notice for a while: bring it back once the snooze is over (never restarts on its own)
  setInterval(() => { if (pending) banner(); }, 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && pending) banner(); });
  // (next run) the offline cache copies game.js when it installs; started before the page had finished downloading the
  // 7.7 MB game.js, that copy was a second full download on every first visit. Wait until the game code has run (up to 60 s).
  const gameIn = () => new Promise(res => { if (!document.getElementById('gload')) return res(); let n = 0; const t = setInterval(() => { if (typeof SCREEN !== 'undefined' || ++n > 120) { clearInterval(t); res(); } }, 500); });
  addEventListener('load', async () => {
    await gameIn();
    const had = !!navigator.serviceWorker.controller;
    let reg; try { reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }); } catch (e) { return; }
    // the worker in charge says which build it holds; a newer one than this page means an update is in
    // (1.1.18) only a NEWER one counts. Opening or restarting the game right after a release loads the new page at once
    // (online first) while the worker of the build before is still in charge for a few seconds; "different" build used to
    // show the notice on a game that was already up to date, so restarting for an update asked for another restart.
    navigator.serviceWorker.addEventListener('message', ev => { const b = ev.data && +ev.data.eoBuild; if (b && b > +BUILD) ready(); });
    // (next run) the art packs this page already fetched before the worker took charge: hand them to the offline cache
    let kept = false;
    const keep = () => { const c = navigator.serviceWorker.controller; if (kept || !c) return; kept = true;
      try { c.postMessage({ eoKeep: performance.getEntriesByType('resource').map(e => e.name).filter(u => /\/pak\/[^/]+\.json\?v=/.test(u) && u.startsWith(location.origin)) }); } catch (e) { } };
    const ask = () => { const c = navigator.serviceWorker.controller; c && c.postMessage('build?'); setTimeout(keep, 15000); };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) ask(); else setTimeout(keep, 15000); });
    navigator.serviceWorker.startMessages && navigator.serviceWorker.startMessages();
    ask();
    // a worker from before 1.1.10 can sit in "waiting"; tell it to take over
    const nudge = () => { if (reg.waiting && navigator.serviceWorker.controller) reg.waiting.postMessage('apply-update'); };
    reg.addEventListener('updatefound', () => { const w = reg.installing; w && w.addEventListener('statechange', () => w.state === 'installed' && nudge()); });
    nudge();
    const check = () => reg.update().catch(() => { });
    setInterval(check, 10 * 60e3);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
  });
})();
