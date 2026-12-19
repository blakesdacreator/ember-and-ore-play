/* Ember & Ore accounts for the Windows app and the browser/phone version (not used on claude.ai).
   - Sign in, create an account, switch between accounts on one device, sign out, or play offline.
   - Holdfasts: separate game servers. After signing in the player picks one; each has its own heroes, gold, market
     and chat (purchases belong to the account and work everywhere). A full Holdfast puts the player in a line.
     Heroes can move between Holdfasts.
   - Gives the game the same window.claude.use('db' | 'user' | 'room') it uses on claude.ai, backed by our own
     server (ember-and-ore-server), so cloud saves, the market, chat, loot sharing and parties work unchanged.
     Game documents go to the chosen Holdfast; account-wide ones (admin, inspect, reports) go to the main server.
   - Each account and Holdfast keeps its own copy of the local save on this device, so progress never mixes. */
(() => {
  const SERVER = 'https://ember-and-ore-server.blakesdayton.workers.dev'.replace(/\/$/, '');
  if (window.claude || !/^https?:\/\//.test(SERVER)) return;
  const WORD = 'Holdfast', WORDS = 'Holdfasts', FIRST = 'ashenhold';   // FIRST keeps the progress from before Holdfasts
  const SAVE = 'emberore-save-v1', ACC = 'eo-accounts', ACT = 'eo-active';
  const ls = localStorage, accounts = () => { try { return JSON.parse(ls.getItem(ACC)) || []; } catch (e) { return []; } };
  const setAccounts = a => ls.setItem(ACC, JSON.stringify(a));
  const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  /* "Stay signed in" off: the sign-in token lives only until the game is closed (sessionStorage survives the reloads
     that switching does, not closing the app or tab). "Remember my name" fills the name in on the sign-in card. */
  const ss = sessionStorage, tokKey = uid => 'eo-tok@' + uid, NAME = 'eo-name', REMEMBER = 'eo-remember-name', STAY = 'eo-stay';
  const tokOf = a => a && (a.token || ss.getItem(tokKey(a.uid))) || '';
  const lastName = () => ls.getItem(REMEMBER) === '0' ? '' : ls.getItem(NAME) || '';
  let active = ls.getItem(ACT) || '';                    // uid, 'offline', or '' (not chosen yet)
  let me = accounts().find(a => a.uid === active) || null;
  if (active && active !== 'offline' && !me) active = '';
  if (me && !tokOf(me)) {
    /* the game was closed without "Stay signed in": put this account's progress away and ask them to sign in again
       (account.js runs before game.js, so the game has not read the save yet) */
    const cur = ls.getItem(SAVE); if (cur != null) ls.setItem(SAVE + '@' + me.uid + '|' + (ls.getItem('eo-srv@' + me.uid) || FIRST), cur);
    const off = ls.getItem(SAVE + '@offline'); if (off != null) ls.setItem(SAVE, off); else ls.removeItem(SAVE);
    ls.setItem(ACT, ''); active = ''; me = null;
  }
  if (me) me = { ...me, token: tokOf(me) };

  /* ---- a separate local save per account and Holdfast ---- */
  const srvKey = uid => 'eo-srv@' + uid, srvOf = uid => ls.getItem(srvKey(uid)) || '';
  const slot = id => !id || id === 'offline' ? 'offline' : id + '|' + (srvOf(id) || FIRST);
  for (const a of accounts()) {         // saves from before Holdfasts belong to the first one
    const o = ls.getItem(SAVE + '@' + a.uid); if (o == null) continue;
    if (ls.getItem(SAVE + '@' + a.uid + '|' + FIRST) == null) ls.setItem(SAVE + '@' + a.uid + '|' + FIRST, o);
    ls.removeItem(SAVE + '@' + a.uid);
  }
  let srv = me ? srvOf(me.uid) : '';
  /* hero safety: a returning player whose heroes are from before Holdfasts goes straight to the first Holdfast,
     where those heroes are, instead of being asked to pick (picking the other one looked like the heroes were gone) */
  const heroesIn = j => { try { return (JSON.parse(j).chars || []).filter(c => c && typeof c === 'object').map(c => c.name || 'a hero'); } catch (e) { return []; } };
  if (me && !srv && (heroesIn(ls.getItem(SAVE + '@' + me.uid + '|' + FIRST)).length || (active === me.uid && heroesIn(ls.getItem(SAVE)).length))) { ls.setItem(srvKey(me.uid), FIRST); srv = FIRST; }
  const realSet = Storage.prototype.setItem; let frozen = false;
  Storage.prototype.setItem = function (k, v) { if (frozen && this === ls && k === SAVE) return; return realSet.call(this, k, v); };
  function stash() {
    try { if (typeof save === 'function' && document.getElementById('hud') && !document.getElementById('hud').hidden) save(); } catch (e) { }
    const cur = ls.getItem(SAVE); if (cur != null) realSet.call(ls, SAVE + '@' + slot(active), cur);
  }
  function useSave(json) { if (json != null) realSet.call(ls, SAVE, json); else ls.removeItem(SAVE); }
  function reload() { frozen = true; bye(); location.reload(); }
  function switchTo(next) { stash(); useSave(ls.getItem(SAVE + '@' + slot(next))); realSet.call(ls, ACT, next); reload(); }

  /* ---- server calls ---- */
  /* a random id kept on this device; only /api/me sends it, and the server stores only its hash (Owner panel > alt account finder) */
  const devId = () => { try { let d = ls.getItem('eo-dev'); if (!d || !/^[A-Za-z0-9_-]{12,64}$/.test(d)) { d = [...crypto.getRandomValues(new Uint8Array(16))].map(b => (b % 36).toString(36)).join(''); ls.setItem('eo-dev', d); } return d; } catch (e) { return ''; } };
  async function api(path, body, token) {
    const r = await fetch(SERVER + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(path === '/api/me' && devId() ? { 'x-eo-dev': devId() } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Server error ' + r.status), { status: r.status }); return j;
  }
  async function keyOf(name, pass) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
    const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('emberore|' + name.trim().toLowerCase()), iterations: 150000 }, k, 256);
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  let pendingCode = null;
  let keepIn = false, prefill = '';
  async function signIn(name, pass, create) {
    const j = await api(create ? '/api/signup' : '/api/login', { name: name.trim(), key: await keyOf(name, pass) });
    keepIn = ls.getItem(STAY) === '1';
    if (j.recovery) { pendingCode = { j }; return render('code'); }
    finishSignIn(j);
  }
  async function recoverAccount(name, code, pass) {
    const j = await api('/api/recover', { name: name.trim(), code, newKey: await keyOf(name, pass) });
    keepIn = ls.getItem(STAY) === '1';
    pendingCode = { j, reset: true }; render('code');
  }
  function finishSignIn(j) {
    const list = accounts().filter(a => a.uid !== j.uid); list.unshift({ uid: j.uid, name: j.name, role: j.role || 'player', ...(keepIn ? { token: j.token } : {}) }); setAccounts(list);
    if (keepIn) ss.removeItem(tokKey(j.uid)); else ss.setItem(tokKey(j.uid), j.token);
    if (ls.getItem(REMEMBER) !== '0') ls.setItem(NAME, j.name);
    // first sign-in on this device: the progress played offline here moves into this account (in the first Holdfast)
    if (!ls.getItem(SAVE + '@' + slot(j.uid)) && (active === 'offline' || !active) && ls.getItem(SAVE) && !list.slice(1).length) { realSet.call(ls, srvKey(j.uid), FIRST); realSet.call(ls, ACT, j.uid); reload(); return; }
    switchTo(j.uid);
  }
  async function signOut() {
    if (me) { api('/api/logout', {}, me.token).catch(() => { }); ss.removeItem(tokKey(me.uid)); setAccounts(accounts().filter(a => a.uid !== me.uid)); }
    switchTo('');
  }

  /* ---- the save: never let an old copy overwrite a newer generation (hero transfers raise it) ---- */
  const SAVE_RE = /^data\/users\/[^/]+\/save\/main$/;
  const savePath = () => 'data/users/' + me.uid + '/save/main';
  const game = () => { try { return G; } catch (e) { return null; } };   // the game's state (a global in game.js)
  const newer = (d, local) => { if (local == null) return true; let L; try { L = JSON.parse(local); } catch (e) { return true; } return (+d.gen || 0) > (+L.sgen || 0) || (+d.t || 0) > (+L.t || 0) + 5000; };
  async function cloudSave(sid) { return (await api(`/api/s/${sid}/db`, { op: 'get', path: savePath() }, me.token)).data; }
  let recovering = false;
  async function recover() {          // the server has a newer generation: take it and restart
    if (recovering) return; recovering = true;
    try { const d = await cloudSave(srv); if (d && d.json) { useSave(d.json); realSet.call(ls, SAVE + '@' + slot(me.uid), d.json); } } catch (e) { recovering = false; return; }
    reload();
  }

  /* ---- live connections: the main server (account-wide) and the chosen Holdfast (game, room) ---- */
  /* server steps that live in the Holdfast whatever path they carry (world bosses, auction house, relics, guilds, group finder, arena) */
  const HOLD_OPS = ['wboss', 'ah', 'relic', 'guild', 'buy', 'claim', 'lfg', 'arena', 'hall'];
  const GAME_COLL = c => c === 'players' || c === 'market' || c === 'payouts' || c === 'guilds' || c === 'gbank' || c === 'gmem' || c === 'gwars' || String(c).split('/')[0] === 'data';
  const evs = new Map(), peerCbs = [], PEERS = new Map(); let peerId = '', reqN = 0, line = null, admitted = null;
  const holdReady = new Promise(r => admitted = r);
  function emitPeers() { const list = [...PEERS.values()].map(p => ({ ...p, isMe: p.peer === peerId })); for (const cb of peerCbs) try { cb({ peers: list }); } catch (e) { } }
  function Conn(url, on) {
    const c = { ws: null, live: false, stop: false, pending: new Map(), subs: new Map(), backoff: 1000 };
    c.ok = () => c.ws && c.ws.readyState === 1 && c.live;
    c.send = o => c.ws.send(JSON.stringify(o));
    c.connect = () => {
      const ws = c.ws = new WebSocket(SERVER.replace(/^http/, 'ws') + url() + '?token=' + me.token + '&pb=1'); c.live = false;   // pb=1: this game takes gathered 'peers' updates
      ws.onmessage = e => {
        let m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.t === 'hello') { c.live = true; c.backoff = 1000; if (m.role) me.role = m.role; for (const [sid, s] of c.subs) c.send({ t: 'sub', sub: sid, q: s.q }); }
        else if (m.t === 'res') { const p = c.pending.get(m.id); if (p) { c.pending.delete(m.id); m.ok ? p.res(m) : p.rej(Object.assign(new Error(m.error), { status: m.status })); } }
        else if (m.t === 'snap') { const s = c.subs.get(m.sub); if (s) try { s.cb(snap(s.q.coll, m.docs)); } catch (x) { } }
        else if (m.t === 'banned') alert(m.why || 'This account is banned');
        /* no alert(): a tab in the background would wait on it until the player comes back. The reason shows after the reload. */
        else if (m.t === 'kicked') { try { sessionStorage.setItem('eo-kicked', m.why || 'The owner sent you back to the title screen'); } catch (x) { } reload(); }
        on(m);
      };
      ws.onclose = ev => { if (c.ws !== ws) return; c.live = false; for (const p of c.pending.values()) p.rej(new Error('offline')); c.pending.clear(); if (c.stop || ev.code === 1008 || ev.code === 4001 || ev.code === 4003) return; setTimeout(() => { if (!c.stop) c.connect(); }, c.backoff); c.backoff = Math.min(c.backoff * 2, 30000); };
    };
    c.close = () => { c.stop = true; try { if (c.ws && c.ws.readyState === 1) c.send({ t: 'bye' }); c.ws && c.ws.close(1000); } catch (e) { } };
    return c;
  }
  const hub = me && Conn(() => '/api/ws', () => { });
  const hold = me && srv && Conn(() => `/api/s/${srv}/ws`, m => {
    if (m.t === 'hello') {
      peerId = m.peer; PEERS.clear(); for (const p of m.peers) PEERS.set(p.peer, p); emitPeers();
      const was = line; line = null; showLine(); admitted();
      // let in after waiting: the game started offline, so bring it online now
      if (was) { try { if (typeof NET !== 'undefined' && NET.state === 'offline' && typeof netInit === 'function') netInit(); } catch (e) { } }
    }
    else if (m.t === 'queue') { line = m; showLine(); }
    else if (m.t === 'peer') { PEERS.set(m.peer, m); emitPeers(); }
    else if (m.t === 'peers') { for (const p of m.l || []) PEERS.set(p.peer, p); emitPeers(); }   // many players' moves in one message (server: presOut)
    else if (m.t === 'leave') { PEERS.delete(m.peer); emitPeers(); }
    else if (m.t === 'ev') { for (const cb of evs.get(m.ev) || []) try { cb({ data: m.data, peer: m.peer, isMe: false, sameTab: false }); } catch (x) { } }
    else if (m.t === 'reload') recover();
  });
  function bye() { try { hold && hold.close(); } catch (e) { } }
  addEventListener('pagehide', () => { try { if (hold && hold.ok()) hold.send({ t: 'bye' }); } catch (e) { } });
  setInterval(() => { for (const c of [hub, hold]) if (c && c.ws && c.ws.readyState === 1) c.ws.send('{"t":"ping"}'); }, 30000);

  /* a hero name another account already has: the server refuses the save until that hero is renamed or deleted */
  let takenAt = 0;
  function nameTaken(msg) {
    if (Date.now() - takenAt < 60000) return; takenAt = Date.now();
    const text = msg + ' Your progress is only saved on this device until you rename or delete that hero.';
    try { if (typeof toast === 'function') toast(msg); } catch (e) { }
    let el = document.getElementById('eo-taken');
    if (!el) { el = document.createElement('div'); el.id = 'eo-taken'; el.style.cssText = 'position:fixed;left:50%;top:60px;transform:translateX(-50%);z-index:2147482500;max-width:520px;padding:10px 14px;border-radius:10px;background:rgba(60,16,16,.96);border:1px solid #ff8f7a;color:#ffe2dc;font:600 14px Nunito,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.5);cursor:pointer'; el.title = 'Click to close'; el.onclick = () => el.remove(); document.body.appendChild(el); }
    el.textContent = text;
  }
  async function call(m) {
    const coll = m.op === 'query' ? String(m.q?.coll || '') : String(m.path).split('/').slice(0, -1).join('/');
    const inHold = GAME_COLL(coll) || HOLD_OPS.includes(m.op), c = inHold ? hold : hub, isSave = m.op === 'set' && SAVE_RE.test(String(m.path));
    if (isSave) { const g = game(); m = { ...m, data: { ...m.data, gen: +(g && g.sgen) || 0, roster: ((g && g.chars) || []).map(h => ({ id: h.id, n: h.name, c: h.cls, l: h.lvl })) } }; }
    try {
      const big = m.op === 'set' && JSON.stringify(m.data || null).length > 200000;
      if (big || !c || !c.ok()) return await api(inHold ? `/api/s/${srv}/db` : '/api/db', m, me.token);
      const id = ++reqN; return await new Promise((res, rej) => { c.pending.set(id, { res, rej }); c.send({ t: 'db', id, ...m }); setTimeout(() => { if (c.pending.delete(id)) rej(new Error('timeout')); }, 20000); });
    } catch (e) { if (isSave && /already taken/.test(e.message || '')) { nameTaken(e.message); throw e; } if (isSave && e.status === 409) recover(); throw e; }
  }
  const docSnap = (coll, id, data) => ({ id, exists: data != null, data: () => data, ref: docRef(coll + '/' + id) });
  const snap = (coll, docs) => { const d = docs.map(x => docSnap(coll, x.id, x.data)); return { docs: d, size: d.length, empty: !d.length, forEach: f => d.forEach(f) }; };
  function docRef(path) {
    const parts = path.split('/'), id = parts.pop(), coll = parts.join('/');
    return { id, path, get: async () => docSnap(coll, id, (await call({ op: 'get', path })).data), set: data => call({ op: 'set', path, data }).then(() => { }), delete: () => call({ op: 'del', path }).then(() => { }), update: async data => { const cur = (await call({ op: 'get', path })).data || {}; return call({ op: 'set', path, data: { ...cur, ...data } }); } };
  }
  function query(coll, q = {}) {
    const c = () => GAME_COLL(coll) ? hold : hub;
    return {
      orderBy: (f, dir = 'asc') => query(coll, { ...q, orderBy: f, dir }), limit: n => query(coll, { ...q, limit: n }),
      where: (f, op, v) => query(coll, { ...q, where: [...(q.where || []), [f, op, v]] }),
      doc: id => docRef(coll + '/' + (id || Date.now().toString(36) + Math.random().toString(36).slice(2, 8))),
      add: async data => { const r = docRef(coll + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)); await r.set(data); return r; },
      get: async () => snap(coll, (await call({ op: 'query', q: { coll, ...q } })).docs),
      onSnapshot: (cb, err) => { const k = c(); if (!k) return () => { }; const sid = 's' + (++reqN); k.subs.set(sid, { q: { coll, ...q }, cb }); if (k.ok()) k.send({ t: 'sub', sub: sid, q: { coll, ...q } }); return () => { k.subs.delete(sid); if (k.ok()) k.send({ t: 'unsub', sub: sid }); }; }
    };
  }
  /* op: server-side steps that must happen in one go ({op:'buy', path:'market/<id>'}, {op:'claim', path:'payouts/x'}) */
  const DB = { doc: docRef, collection: c => query(c), op: m => call(m) };
  const ROOM = {
    presence: st => { if (hold && hold.ok()) hold.send({ t: 'presence', st }); },
    emit: (ev, data) => { if (!hold || !hold.ok()) throw new Error('offline'); hold.send({ t: 'emit', ev, data }); },
    on: (ev, cb) => { if (!evs.has(ev)) evs.set(ev, []); evs.get(ev).push(cb); return () => evs.set(ev, (evs.get(ev) || []).filter(x => x !== cb)); },
    onPeers: cb => { peerCbs.push(cb); emitPeers(); return () => { const i = peerCbs.indexOf(cb); if (i >= 0) peerCbs.splice(i, 1); }; }
  };
  const USER = { id: async () => me.uid, me: async () => ({ id: me.uid, name: me.name, displayName: me.name, role: me.role || 'player' }) };

  /* ---- the Holdfast list ---- */
  let LIST = null, listErr = '';
  async function refreshList() {
    try { LIST = await api('/api/servers', null, me.token); listErr = ''; } catch (e) { listErr = e.message === 'Failed to fetch' ? 'Cannot reach the server.' : e.message; }
    if (LIST && srv && !LIST.servers.some(s => s.id === srv)) { ls.removeItem(srvKey(me.uid)); srv = ''; if (hold) hold.close(); }
    if (document.readyState !== 'loading' && (mode === 'servers' || !srv)) render(srv ? mode : 'servers');
  }
  const srvName = id => (LIST && LIST.servers.find(s => s.id === id) || {}).name || (id ? id[0].toUpperCase() + id.slice(1) : '');
  async function pickServer(sid) {
    if (sid === srv) return render();
    // starting over in an empty Holdfast while heroes live in another: say where they are first
    const to = LIST && LIST.servers.find(s => s.id === sid);
    if (to && !to.heroes.length) {
      const where = LIST.servers.filter(s => s.id !== sid && s.heroes.length).map(s => `${s.heroes.map(h => h.n).join(', ')} in ${s.name}`);
      const here = heroesIn(ls.getItem(SAVE)); if (!where.length && here.length) where.push(`${here.join(', ')} in ${srvName(srv || FIRST)}`);
      if (where.length && !confirm(`Your heroes are in another ${WORD}: ${where.join('; ')}.\n\nEach ${WORD} has its own heroes, so you start with none in ${to.name}. Your heroes stay safe where they are, and you can come back or move them.\n\nStart in ${to.name}?`)) return render('servers');
    }
    stash(); bye(); realSet.call(ls, srvKey(me.uid), sid);
    let local = ls.getItem(SAVE + '@' + slot(me.uid));
    try { const d = await cloudSave(sid); if (d && d.json && newer(d, local)) local = d.json; } catch (e) { }
    useSave(local); reload();
  }
  async function moveHero(from, id, to, box) {
    const near = from === srv || to === srv;
    if (near) { bye(); await new Promise(r => setTimeout(r, 600)); }     // both Holdfasts must be offline for this account
    try {
      const r = await api('/api/servers/transfer', { from, to, id }, me.token);
      if (near) { try { const d = await cloudSave(srv); useSave(d && d.json || null); } catch (e) { } }
      for (const s of [from, to]) if (s !== srv) ls.removeItem(SAVE + '@' + me.uid + '|' + s);   // the server copy is newer
      const left = LIST && LIST.needToken ? ` Server Transfer tokens left: ${r.tokens | 0}.` : '';
      if (near) { alert(`${r.name} moved to ${r.to}.${left}`); return reload(); }
      flash = `${r.name} moved to ${r.to}.${left}`; await refreshList();
    } catch (e) { if (near) { hold.stop = false; hold.connect(); } flash = ''; render('servers', e.message); }
  }
  let flash = '';

  if (me) {
    window.claude = srv ? { use: async k => { try { await Promise.race([holdReady, new Promise((_, r) => setTimeout(r, 8000))]); } catch (e) { return null; } return k === 'db' ? DB : k === 'room' ? ROOM : k === 'user' ? USER : null; } } : undefined;
    hub.connect(); if (hold) hold.connect();
    api('/api/me', null, me.token).then(j => { me.role = j.role || 'player'; me.helper = Array.isArray(j.helper) ? j.helper : null; try { window.dispatchEvent(new Event('eo-me')); } catch (e) { } me.hasRec = !!j.hasRecovery; if (!me.hasRec && !mode) render(); if (j.banned) render(null, j.banned); }).catch(e => { if (e.status === 401) { setAccounts(accounts().filter(a => a.uid !== me.uid)); switchTo(''); } });
    refreshList(); setInterval(() => { if (mode === 'servers') refreshList(); }, 20000);
  }

  /* ---- account panel on the title screen ---- */
  const css = `#eo-acct{position:fixed;left:12px;top:12px;z-index:2147482000;font:600 14px Nunito,system-ui,sans-serif;color:#f3e6c4}
   #eo-acct.fold .card>*:not(h3){display:none}#eo-acct.fold .card{min-width:0;padding:8px 12px}#eo-acct.fold h3{margin:0;font-size:13px}#eo-acct h3{cursor:pointer}#eo-acct.fold h3::after{content:' ▾';color:#c9a24a}
   #eo-acct .card{background:rgba(22,18,34,.96);border:1px solid #c9a24a;border-radius:12px;padding:12px 14px;box-shadow:0 6px 24px rgba(0,0,0,.5);min-width:240px;max-width:300px;max-height:calc(100vh - 40px);overflow:auto}
   #eo-acct .card.wide{max-width:360px}
   #eo-acct h3{margin:0 0 8px;font-size:15px;color:#ffd27a}#eo-acct input,#eo-acct select,#eo-acct textarea{width:100%;box-sizing:border-box;margin:4px 0;padding:8px 10px;border-radius:8px;border:1px solid #5a4c70;background:#120e1c;color:#f3e6c4;font:inherit}
   #eo-acct button{font:700 13px Nunito,system-ui,sans-serif;border-radius:8px;padding:7px 12px;cursor:pointer;border:1px solid #c9a24a;background:transparent;color:#f3e6c4;margin:4px 4px 0 0}
   #eo-acct button.go{background:#c9a24a;color:#1a1424}#eo-acct button:disabled{opacity:.45;cursor:default}#eo-acct .err{color:#ff8f7a;font-size:13px;min-height:16px;margin-top:4px}#eo-acct .ok{color:#9fe08a;font-size:13px;margin-top:4px}#eo-acct .mut{opacity:.7;font-weight:500;font-size:12px}
   #eo-acct .pw{position:relative}#eo-acct .pw input{padding-right:40px}#eo-acct .eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);margin:0;padding:4px 8px;border:0;font-size:15px;opacity:.75}#eo-acct .code{font:800 20px ui-monospace,Consolas,monospace;letter-spacing:1px;color:#ffd27a;background:#120e1c;border:1px dashed #c9a24a;border-radius:8px;padding:10px;text-align:center;margin:8px 0;user-select:all}#eo-acct a.lnk{color:#ffd27a;font-size:12px;cursor:pointer;text-decoration:underline;display:inline-block;margin-top:6px}
   #eo-acct label.chk{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13px;margin:4px 0;cursor:pointer}#eo-acct label.chk input{width:auto;margin:0;accent-color:#c9a24a}
   #eo-acct .acc{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:3px 0}#eo-acct .pill{padding:6px 10px}
   #eo-acct .srv{border:1px solid #3d3352;border-radius:10px;padding:8px 10px;margin:6px 0}#eo-acct .srv.here{border-color:#c9a24a}#eo-acct .srv,#eo-acct .acc{text-align:left}
   #eo-acct .pop{font-size:11px;padding:1px 7px;border-radius:9px;margin-left:6px;background:#2c2540}#eo-acct .pop.Low{color:#9fe08a}#eo-acct .pop.Medium{color:#ffd27a}#eo-acct .pop.High{color:#ffaa66}#eo-acct .pop.Full,#eo-acct .pop.Closed{color:#ff8f7a}
   #eo-line{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147482001;font:600 15px Nunito,system-ui,sans-serif;color:#f3e6c4;background:rgba(22,18,34,.97);border:1px solid #c9a24a;border-radius:14px;padding:18px 22px;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,.6);min-width:260px}
   #eo-line b{color:#ffd27a;font-size:28px;display:block;margin:6px 0}#eo-line button{font:700 13px Nunito,system-ui,sans-serif;border-radius:8px;padding:7px 12px;cursor:pointer;border:1px solid #c9a24a;background:transparent;color:#f3e6c4;margin-top:10px}`;
  let mode = null;
  function panel() {
    let box = document.getElementById('eo-acct');
    if (!box) { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); box = document.createElement('div'); box.id = 'eo-acct'; document.body.appendChild(box); }
    const title = document.getElementById('title'), onTitle = !title || !title.hidden && getComputedStyle(title).display !== 'none';
    /* step aside while a game window (Settings, What's new...) is open over the title, so it never covers their buttons */
    const w = document.getElementById('win'), winOpen = !!(w && w.classList.contains('open'));
    box.style.display = (onTitle || !active) && !winOpen ? '' : 'none';
    /* phones: once signed in, fold the card to its heading so the title screen stays clear; tap the heading to open it */
    const signed = !!(box.querySelector('h3') && /^Signed in/.test(box.querySelector('h3').textContent));
    box.classList.toggle('fold', signed && innerWidth < 700 && box.dataset.open !== '1');
    return box;
  }
  function showLine() {
    let el = document.getElementById('eo-line');
    if (!line) { if (el) el.remove(); return; }
    if (!document.body) return;
    if (!el) { panel(); el = document.createElement('div'); el.id = 'eo-line'; document.body.appendChild(el); el.onclick = e => { if (e.target.closest('button')) { el.style.display = 'none'; render('servers'); } }; }
    el.style.display = '';
    el.innerHTML = `${esc(line.server?.name || srvName(srv))} is full<b>#${line.pos|0} in line</b><div style="opacity:.75;font-size:13px">${line.of > 1 ? `${line.of|0} players are waiting. ` : ''}Keep the game open. You get in on your own as soon as a place frees up.</div><button>Pick another ${WORD}</button>`;
  }
  function serversHtml(err) {
    const L = LIST || { servers: [], transferWait: 0 }, heroes = [];
    for (const s of L.servers) for (const h of s.heroes) heroes.push({ s, h });
    const rows = L.servers.map(s => `<div class="srv${s.id === srv ? ' here' : ''}"><div class="acc"><span>${esc(s.name)}<span class="pop ${esc(s.pop)}">${esc(s.pop)}${s.queued ? ' · ' + (s.queued|0) + ' waiting' : ''}</span></span>
      ${s.id === srv ? '<span class="mut">Playing here</span>' : `<button class="pill${srv ? '' : ' go'}" data-pick="${esc(s.id)}">${s.heroes.length ? 'Play here' : 'Start here'}</button>`}</div>
      <div class="mut">${s.heroes.length ? s.heroes.map(h => `${esc(h.n)} Lv ${h.l|0}`).join(', ') : 'No heroes yet'}</div></div>`).join('');
    const wait = L.transferWait > 0 ? `<div class="mut">You can move another hero in ${Math.ceil(L.transferWait / 60000)} min.</div>` : '';
    const move = heroes.length && L.servers.length > 1 ? `<div style="margin-top:10px"><h3>Move a hero</h3>
      <select id="eo-hero">${heroes.map(({ s, h }) => `<option value="${esc(s.id)}|${h.id|0}">${esc(h.n)} Lv ${h.l|0} (${esc(s.name)})</option>`).join('')}</select>
      <select id="eo-to">${L.servers.filter(s => s.open).map(s => `<option value="${esc(s.id)}"${heroes[0] && s.id !== heroes[0].s.id && !L.servers.slice(0, L.servers.indexOf(s)).some(x => x.open && x.id !== heroes[0].s.id) ? ' selected' : ''}>to ${esc(s.name)}</option>`).join('')}</select>
      <button data-a="move"${L.transferWait > 0 || (L.needToken && !(L.tokens > 0)) ? ' disabled' : ''}>Move hero</button>
      ${L.needToken ? `<div class="mut">${L.tokens > 0 ? `Uses 1 Server Transfer token (you have ${L.tokens | 0}).` : 'Moving a hero needs a Server Transfer token. Get one in the game: Gem shop, Special offers.'}</div>` : ''}
      <div class="mut">The gear the hero wears goes with them. Gold, bags and materials stay in the ${WORD} they are in.</div>${wait}</div>` : '';
    return `<div class="card wide"><h3>${srv ? 'Your ' + WORDS : 'Pick a ' + WORD}</h3>
      <div class="mut">Each ${WORD} is its own world with its own heroes, gold and market. Purchases belong to your account and work in every ${WORD}.</div>
      ${LIST ? rows : `<div class="mut" style="margin:8px 0">${esc(listErr || 'Loading…')}</div>`}${move}
      ${flash ? `<div class="ok">${esc(flash)}</div>` : ''}<div class="err">${esc(err || '')}</div>
      ${srv ? '<button data-a="back">Back</button>' : '<button data-a="out">Sign out</button>'}</div>`;
  }
  function render(m, err) {
    mode = m || null;
    const box = panel(), others = accounts().filter(a => !me || a.uid !== me.uid);
    const pw = (id, ph, ac) => `<div class="pw"><input id="${id}" type="password" placeholder="${ph}" autocomplete="${ac}"><button class="eye" data-eye="${id}" title="Show password" aria-label="Show password">👁</button></div>`;
    const FORMS = ['add', 'signup', 'forgot', 'lost', 'code', 'acct'];
    if (mode === 'code' && pendingCode) {
      box.innerHTML = `<div class="card"><h3>${pendingCode.onlyCode ? 'Your new recovery code' : pendingCode.reset ? 'Password changed' : 'Account created'}</h3>
        <div class="mut">This is your <span style="color:#ffd27a">recovery code</span>. If you ever forget your password, it lets you set a new one. Write it down or take a screenshot, and keep it private. It is shown only now.</div>
        <div class="code">${esc(pendingCode.j.recovery)}</div><button class="go" data-a="codeok">I saved it</button></div>`;
    } else if (me && mode === 'acct') {
      box.innerHTML = `<div class="card"><h3>Password</h3>
        ${pw('eo-cur', 'Current password', 'current-password')}${pw('eo-new', 'New password (6+ characters)', 'new-password')}${pw('eo-new2', 'New password again', 'new-password')}
        <button class="go" data-a="chpw">Change password</button>
        <div class="mut" style="margin-top:10px">${me.hasRec ? 'You have a recovery code. Making a new one stops the old one working.' : '<span style="color:#ffd27a">You have no recovery code yet.</span> Make one so you can reset your password if you forget it.'}</div>
        <button data-a="newrec">${me.hasRec ? 'New recovery code' : 'Make a recovery code'}</button><button data-a="back">Back</button>
        <div class="mut">Changing your password signs you out on your other devices. Both buttons use the current password above.</div>
        ${flash ? `<div class="ok">${esc(flash)}</div>` : ''}<div class="err">${esc(err || '')}</div></div>`;
    } else if (mode === 'signup') {
      box.innerHTML = `<div class="card"><h3>Create an account</h3>
        <input id="eo-n" placeholder="Name (3-16 letters, numbers or _)" maxlength="16" autocomplete="username">${pw('eo-p', 'Password (6+ characters)', 'new-password')}${pw('eo-p2', 'Password again', 'new-password')}
        <button class="go" data-a="create">Create account</button><button data-a="toin">Back</button>
        <div class="mut">Names are not case sensitive. Names that look like staff (Owner, Admin, Mod...) are reserved. You get a recovery code next, in case you forget your password.</div>
        <div class="mut">By creating an account you agree to the <a href="https://emberandore.net/terms.html" target="_blank" rel="noopener" style="color:#ffd27a">Terms of service</a> and <a href="https://emberandore.net/privacy.html" target="_blank" rel="noopener" style="color:#ffd27a">Privacy policy</a>.</div><div class="err">${esc(err || '')}</div></div>`;
    } else if (mode === 'forgot') {
      box.innerHTML = `<div class="card"><h3>Forgot password</h3>
        <input id="eo-n" placeholder="Name" maxlength="16" autocomplete="username"><input id="eo-rc" placeholder="Recovery code (XXXX-XXXX-XXXX-XXXX)" autocomplete="off" spellcheck="false">
        ${pw('eo-p', 'New password (6+ characters)', 'new-password')}${pw('eo-p2', 'New password again', 'new-password')}
        <button class="go" data-a="recover">Set new password</button><button data-a="toin">Back</button>
        <div class="mut">No recovery code? <a class="lnk" data-a="lost">Ask the game owner for help</a>.</div><div class="err">${esc(err || '')}</div></div>`;
    } else if (mode === 'lost') {
      box.innerHTML = `<div class="card"><h3>Can't sign in?</h3>
        <div class="mut">The game owner checks that the account is yours, then sends you a one-time code to set a new password.</div>
        <input id="eo-n" placeholder="Account name you sign in with" maxlength="16" autocomplete="username">
        <input id="eo-ct" placeholder="Email or Discord name to reach you" maxlength="120" autocomplete="email">
        <input id="eo-hr" placeholder="Names of your heroes (helps prove it is you)" maxlength="200" autocomplete="off">
        <input id="eo-ls" placeholder="When did you last play? (roughly)" maxlength="60" autocomplete="off">
        <textarea id="eo-nt" placeholder="Anything else (optional)" maxlength="500" rows="2"></textarea>
        <button class="go" data-a="lostgo">Send</button><button data-a="forgot">Back</button>
        ${flash ? `<div class="ok">${esc(flash)}</div>` : ''}<div class="err">${esc(err || '')}</div></div>`;
    } else if (me && (mode === 'servers' || (!srv && !FORMS.includes(mode)))) { mode = 'servers'; box.innerHTML = serversHtml(err); }
    else if (me && mode !== 'add') {
      const cur = LIST && LIST.servers.find(s => s.id === srv);
      box.innerHTML = `<div class="card"><h3>Signed in as ${esc(me.name)}</h3><div class="mut">Your progress is saved online and works on PC and phone.</div>
        <div class="acc" style="margin-top:6px"><span>${WORD}: ${esc(srvName(srv))}${cur ? `<span class="pop ${esc(cur.pop)}">${esc(cur.pop)}</span>` : ''}</span><button class="pill" data-a="servers">Change</button></div>
        ${others.map(a => `<div class="acc"><span>${esc(a.name)}</span><button class="pill" data-sw="${esc(a.uid)}">${tokOf(a) ? 'Switch' : 'Sign in'}</button></div>`).join('')}
        ${me.hasRec === false ? '<div class="mut" style="margin-top:6px">Tip: make a recovery code under Password, in case you forget it.</div>' : ''}
        <button data-a="acct">Password</button><button data-a="add">Add account</button><button data-a="out">Sign out</button><div class="err">${esc(err || '')}</div></div>`;
    } else {
      box.innerHTML = `<div class="card"><h3>${me ? 'Add an account' : 'Sign in to play online'}</h3>
        <input id="eo-n" placeholder="Name" maxlength="16" autocomplete="username" value="${esc(prefill || (me ? '' : lastName()))}">${pw('eo-p', 'Password', 'current-password')}
        <label class="chk"><input type="checkbox" id="eo-rem"${ls.getItem(REMEMBER) === '0' ? '' : ' checked'}> Remember my name</label>
        <label class="chk"><input type="checkbox" id="eo-stay"${ls.getItem(STAY) === '1' ? ' checked' : ''}> Stay signed in</label>
        <button class="go" data-a="in">Sign in</button><button data-a="new">Create account</button><a class="lnk" data-a="forgot">Forgot password?</a><br>${me ? '<button data-a="back">Back</button>' : '<button data-a="off">Play offline</button>'}
        ${others.length ? '<div class="mut" style="margin-top:8px">Accounts on this device:</div>' + others.map(a => `<div class="acc"><span>${esc(a.name)}</span><button class="pill" data-sw="${esc(a.uid)}">${tokOf(a) ? 'Switch' : 'Sign in'}</button></div>`).join('') : ''}
        ${active === 'offline' ? '<div class="mut" style="margin-top:6px">Playing offline. Sign in to keep your progress online; this device\'s progress comes with you the first time.</div>' : ''}
        <div class="err">${esc(err || '')}</div></div>`;
    }
    box.onclick = async e => {
      if (e.target.closest('h3') && /^Signed in/.test(e.target.closest('h3').textContent)) { box.dataset.open = box.dataset.open === '1' ? '' : '1'; panel(); return; }
      const b = e.target.closest('button, a.lnk'); if (!b || b.disabled) return;
      if (b.dataset.eye) { const i = box.querySelector('#' + b.dataset.eye); if (i) { i.type = i.type === 'password' ? 'text' : 'password'; b.style.opacity = i.type === 'text' ? '1' : '.75'; } return; }
      const v = id => (box.querySelector('#' + id) || {}).value || '';
      const fail = x => render(mode, x.message === 'Failed to fetch' ? 'Cannot reach the server. Check your internet, or play offline.' : x.message);
      const busy = () => { b.textContent = '…'; b.disabled = true; };
      if (b.dataset.sw) {
        const acc = accounts().find(x => x.uid === b.dataset.sw);
        if (acc && !tokOf(acc)) { prefill = acc.name; return render(me ? 'add' : null); }   // signed out when the game closed: type the password again
        return switchTo(b.dataset.sw);
      }
      if (b.dataset.pick) { b.textContent = '…'; return pickServer(b.dataset.pick); }
      const a = b.dataset.a;
      if (a === 'add') return render('add');
      if (a === 'new') return render('signup');
      if (a === 'toin') return render(me ? 'add' : null);
      if (a === 'forgot') { flash = ''; return render('forgot'); }
      if (a === 'lost') { flash = ''; return render('lost'); }
      if (a === 'lostgo') {
        const n = v('eo-n').trim(), ct = v('eo-ct').trim();
        if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) return render(mode, 'Type the account name you sign in with (3 to 16 letters, numbers or _)');
        if (ct.length < 3) return render(mode, 'Leave an email address or Discord name so the owner can reach you');
        busy(); try { await api('/api/help/lost', { name: n, contact: ct, heroes: v('eo-hr'), last: v('eo-ls'), note: v('eo-nt') }); flash = 'Sent. The game owner will contact you at ' + ct + ' with a one-time code. Use it on the Forgot password page as your recovery code.'; render('lost'); } catch (x) { fail(x); } return;
      }
      if (a === 'acct') { flash = ''; return render('acct'); }
      if (a === 'codeok') { const pc = pendingCode; pendingCode = null; if (pc && pc.onlyCode) { flash = 'Recovery code saved. The old one no longer works.'; return render('acct'); } if (pc) finishSignIn(pc.j); return; }
      if (a === 'create' || a === 'recover') {
        const n = v('eo-n').trim(), p = v('eo-p');
        if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) return render(mode, 'Names are 3 to 16 letters, numbers or _');
        if (a === 'recover' && v('eo-rc').replace(/[^A-Za-z0-9]/g, '').length !== 16) return render(mode, 'Recovery codes have 16 letters and numbers');
        if (p.length < 6) return render(mode, 'Passwords need at least 6 characters');
        if (p !== v('eo-p2')) return render(mode, 'The two passwords do not match');
        busy(); try { a === 'create' ? await signIn(n, p, true) : await recoverAccount(n, v('eo-rc'), p); } catch (x) { fail(x); } return;
      }
      if (a === 'chpw' || a === 'newrec') {
        const cur = v('eo-cur'); if (!cur) return render(mode, 'Type your current password first');
        if (a === 'chpw') {
          const p = v('eo-new'); if (p.length < 6) return render(mode, 'New passwords need at least 6 characters'); if (p !== v('eo-new2')) return render(mode, 'The two new passwords do not match');
          busy(); try { await api('/api/password', { oldKey: await keyOf(me.name, cur), newKey: await keyOf(me.name, p) }, me.token); flash = 'Password changed. Your other devices are signed out.'; render('acct'); } catch (x) { flash = ''; fail(x); }
        } else {
          busy(); try { const j = await api('/api/recovery', { key: await keyOf(me.name, cur) }, me.token); me.hasRec = true; flash = ''; pendingCode = { j: { recovery: j.recovery }, onlyCode: true }; render('code'); } catch (x) { fail(x); }
        }
        return;
      }
      if (a === 'back') { flash = ''; const el = document.getElementById('eo-line'); if (el) el.style.display = ''; return render(); }
      if (a === 'servers') { render('servers'); return refreshList(); }
      if (a === 'move') {
        const [from, id] = box.querySelector('#eo-hero').value.split('|'), to = box.querySelector('#eo-to').value;
        if (from === to) return render('servers', 'That hero is already in ' + srvName(to));
        if (!confirm(`Move this hero to ${srvName(to)}?`)) return;
        b.textContent = '…'; return moveHero(from, +id, to);
      }
      if (a === 'out') return signOut(); if (a === 'off') return switchTo('offline');
      if (a === 'in') {
        const n = box.querySelector('#eo-n').value, p = box.querySelector('#eo-p').value;
        const rem = box.querySelector('#eo-rem').checked; ls.setItem(REMEMBER, rem ? '1' : '0'); if (!rem) ls.removeItem(NAME);
        ls.setItem(STAY, box.querySelector('#eo-stay').checked ? '1' : '0');
        if (!/^[A-Za-z0-9_]{3,16}$/.test(n.trim())) return render(mode, 'Names are 3 to 16 letters, numbers or _');
        if (p.length < 6) return render(mode, 'Passwords need at least 6 characters');
        b.textContent = '…'; try { await signIn(n, p, false); } catch (x) { render(mode, x.message === 'Failed to fetch' ? 'Cannot reach the server. Check your internet, or play offline.' : x.message); }
      }
    };
    box.onkeydown = e => { if (e.key === 'Enter') box.querySelector('button.go')?.click(); };
  }
  addEventListener('DOMContentLoaded', () => {
    render();
    // only show the panel on the title screen (and always until the player chooses online or offline)
    setInterval(() => panel(), 500);
    const play = document.querySelector('[data-a="play"]');
    if (play) play.addEventListener('click', e => {
      const why = !ls.getItem(ACT) ? 'Sign in, create an account, or choose Play offline first' : me && !srv ? `Pick a ${WORD} first` : me && line ? `${srvName(srv)} is full. You are #${line.pos|0} in line.` : '';
      if (!why) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (me && line) { const el = document.getElementById('eo-line'); if (el) el.style.display = ''; return; }
      render(mode, why);
    }, true);
  });
  /* real-money shop (game: js/features/shop.js). Prices and what each product gives live on the server only */
  window.eoShop = me ? {
    get: () => api('/api/shop', null, me.token),
    ack: gids => api('/api/shop/ack', { gids }, me.token),
    buy: (sku, via) => api('/api/shop/buy', { sku, via }, me.token),
    steamLink: ticket => api('/api/shop/steam/link', { ticket }, me.token),
    steamFinalize: oid => api('/api/shop/steam/finalize', { oid }, me.token)
  } : null;
  window.eoAccount = { server: SERVER, signOut, switchTo, accounts: () => accounts().map(a => ({ uid: a.uid, name: a.name })), current: () => me && { uid: me.uid, name: me.name, helper: me.helper || null, server: srv, serverName: srvName(srv) }, servers: () => LIST, pickServer: sid => me && pickServer(sid),
    call: (path, body) => me ? api(path, body || null, me.token) : Promise.reject(new Error('Sign in to an online account first')),
    crash: reports => api('/api/crash', { reports }, me && me.token),   // web/crash.js sends through here so reports carry who it was
    keyOf,
    admin: body => me && me.role === 'owner' ? api('/api/servers/admin', body || null, me.token) : Promise.reject(new Error('Owner only')) };
})();
