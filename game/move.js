/* Moving to emberandore.net: progress saved only in the browser stays with the old address
   (blakesdacreator.github.io), because browsers keep saved data per address. The first time someone with no save
   opens the game on the new address, this sends them for a moment to a small page on the old address
   (ember-and-ore-move), which reads the old save and sends it back here in the link. Only runs on emberandore.net. */
(() => {
  const HOME = /(^|\.)emberandore\.net$/, OLD = 'https://blakesdacreator.github.io/ember-and-ore-move/';
  const MINE = /^(emberore-|eo-)/, ls = window.localStorage;
  if (!ls || !HOME.test(location.hostname)) return;
  const clean = () => history.replaceState(null, '', location.pathname + location.search);
  const m = /^#eo-import=([jz]?)([A-Za-z0-9_-]*)$/.exec(location.hash) || (/^#eo-import=/.test(location.hash) ? ['', '', ''] : null);
  if (m) {                                   // back from the old address, maybe with a save
    ls.setItem('eo-moved', '1'); clean();
    if (!m[1] || !m[2]) return;
    const bin = atob(m[2].replace(/-/g, '+').replace(/_/g, '/')), u = Uint8Array.from(bin, c => c.charCodeAt(0));
    const text = m[1] === 'z' ? new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : Promise.resolve(new TextDecoder().decode(u));
    text.then(s => {
      const o = JSON.parse(s); let n = 0;
      for (const k in o) if (MINE.test(k) && typeof o[k] === 'string' && ls.getItem(k) == null) { ls.setItem(k, o[k]); n++; }
      if (n) { sessionStorage.setItem('eo-moved-now', '1'); location.reload(); }
    }).catch(e => console.warn('save move failed', e));
    return;
  }
  if (sessionStorage.getItem('eo-moved-now')) { sessionStorage.removeItem('eo-moved-now'); setTimeout(() => { try { toast('Your progress came with you to emberandore.net'); } catch (e) { } }, 4000); }
  if (ls.getItem('eo-moved') || ls.getItem('emberore-save-v1') != null || ls.getItem('eo-accounts') != null || sessionStorage.getItem('eo-moving')) return;
  if (window.desktop) return;
  // search engines have no save to bring, and the move page says noindex: followed there, Google left /game/ out of its results
  if (/Googlebot|Google-InspectionTool|GoogleOther|bingbot|DuckDuckBot|YandexBot|Applebot|Slurp/i.test(navigator.userAgent)) return;
  sessionStorage.setItem('eo-moving', '1');
  // only go if the move page is up, so nobody lands on an error page
  fetch(OLD + 'ok.txt', { cache: 'no-store' }).then(r => { if (r.ok) location.replace(OLD + '?to=' + encodeURIComponent(location.origin + location.pathname)); else ls.setItem('eo-moved', '1'); })
    .catch(() => { });
})();
