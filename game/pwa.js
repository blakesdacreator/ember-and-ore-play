/* Browser and phone version only (does nothing in the desktop app): installs the offline cache (sw.js) and shows
   "Update ready, restart" when a new game build has been downloaded in the background. */
(() => {
  if (window.desktop || !('serviceWorker' in navigator) || location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  let shown = false;
  function banner(reg) {
    if (shown) return; shown = true;
    if (!document.getElementById('eo-upd-css')) { const st = document.createElement('style'); st.id = 'eo-upd-css'; st.textContent = `
      #eo-upd{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483000;display:flex;gap:14px;align-items:center;padding:12px 14px 12px 18px;border-radius:12px;background:rgba(22,18,34,.97);border:1px solid #c9a24a;color:#f3e6c4;font:600 15px Nunito,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.5);max-width:calc(100vw - 24px);box-sizing:border-box}
      #eo-upd button{font:800 15px Nunito,system-ui,sans-serif;border-radius:10px;min-height:44px;padding:10px 18px;border:1px solid #c9a24a;cursor:pointer;touch-action:manipulation}
      #eo-upd .go{background:#c9a24a;color:#1a1424}#eo-upd .no{background:transparent;color:#f3e6c4;border-color:#5a4c70;margin-left:8px}
      @media (max-width:560px){#eo-upd{flex-direction:column;align-items:stretch;text-align:center;width:calc(100vw - 24px);gap:10px}#eo-upd button{width:100%;min-height:48px}#eo-upd .no{margin:6px 0 0;min-height:44px}}`; document.head.appendChild(st); }
    const b = document.createElement('div'); b.id = 'eo-upd';
    b.innerHTML = '<span>A game update is ready. Restart to apply it.</span>';
    const go = document.createElement('button'), no = document.createElement('button');
    go.textContent = 'Restart now'; no.textContent = 'Later'; go.className = 'go'; no.className = 'no';
    go.onclick = () => { try { typeof save === 'function' && save(); } catch (e) { } go.textContent = 'Restarting…'; reg.waiting && reg.waiting.postMessage('apply-update'); };
    no.onclick = () => { b.remove(); shown = false; };
    b.append(go, no); document.body.appendChild(b);
  }
  addEventListener('load', async () => {
    const reg = await navigator.serviceWorker.register('sw.js');
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
    const watch = () => { if (reg.waiting && navigator.serviceWorker.controller) banner(reg); };
    reg.addEventListener('updatefound', () => { const w = reg.installing; w && w.addEventListener('statechange', () => w.state === 'installed' && watch()); });
    watch(); setInterval(() => reg.update().catch(() => { }), 15 * 60e3);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => { }));
  });
})();
