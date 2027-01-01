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
  const ss = sessionStorage, tokKey = uid => 'eo-tok@' + uid, NAME = 'eo-name', REMEMBER = 'eo-remember-name', STAY = 'eo-stay2';   // '0' = sign out when the game closes. Asked on (the old key 'eo-stay' was off unless ticked)
  const tokOf = a => a && (a.token || ss.getItem(tokKey(a.uid))) || '';
  const lastName = () => ls.getItem(REMEMBER) === '0' ? '' : ls.getItem(NAME) || '';
  /* an invite link (…/game/?f=CODE&s=holdfast): kept until the new player is online, where features/newcomer.js uses it */
  const INV = 'eo-inv';
  try {
    const q = new URLSearchParams(location.search), c = (q.get('f') || '').toUpperCase(), s = q.get('s') || '';
    if (q.has('f')) {
      if (/^[A-Z0-9]{4,8}$/.test(c)) ls.setItem(INV, JSON.stringify({ c, s: /^[a-z0-9-]{1,40}$/.test(s) ? s : '', t: Date.now() }));
      q.delete('f'); q.delete('s'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    }
  } catch (e) { }
  const invite = () => { try { const v = JSON.parse(ls.getItem(INV)); return v && Date.now() - v.t < 60 * 864e5 ? v : null; } catch (e) { return null; } };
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
    keepIn = ls.getItem(STAY) !== '0';
    if (j.recovery) { pendingCode = { j }; return render('code'); }
    await finishSignIn(j);
  }
  async function recoverAccount(name, code, pass) {
    const j = await api('/api/recover', { name: name.trim(), code, newKey: await keyOf(name, pass) });
    keepIn = ls.getItem(STAY) !== '0';
    pendingCode = { j, reset: true }; render('code');
  }
  /* the account's own heroes always win over what was played on this device before signing in: a guest save is newer, so
     moving it into an account that already has heroes would replace them online. It moves in only when the account is
     known to have none; otherwise it stays under Play offline. The Holdfast with the heroes is opened straight away. */
  async function accountHeroes(j) {
    try { const L = await api('/api/servers', null, j.token), w = (L.servers || []).filter(s => (s.heroes || []).length); return { known: true, on: w.map(s => s.id), open: (L.servers || []).filter(s => s.open).map(s => s.id) }; } catch (e) { return { known: false, on: [], open: [] }; }
  }
  async function finishSignIn(j) {
    if (j.restored) ss.setItem('eo-note', 'Welcome back! Your account will not be deleted.');
    const fresh = !ls.getItem(srvKey(j.uid)), H = await accountHeroes(j);
    const list = accounts().filter(a => a.uid !== j.uid); list.unshift({ uid: j.uid, name: j.name, role: j.role || 'player', ...(keepIn ? { token: j.token } : {}) }); setAccounts(list);
    if (keepIn) ss.removeItem(tokKey(j.uid)); else ss.setItem(tokKey(j.uid), j.token);
    if (ls.getItem(REMEMBER) !== '0') ls.setItem(NAME, j.name);
    // first sign-in on this device: the progress played offline here moves into this account (in the first Holdfast)
    if (!ls.getItem(SAVE + '@' + slot(j.uid)) && (active === 'offline' || !active) && ls.getItem(SAVE) && !list.slice(1).length && H.known && !H.on.length) { const v = invite(); realSet.call(ls, srvKey(j.uid), v && H.open.includes(v.s) ? v.s : FIRST); realSet.call(ls, ACT, j.uid); reload(); return; }
    if (fresh && H.on.length === 1) {   // a new device: bring the heroes down now, so the title screen already shows them
      realSet.call(ls, srvKey(j.uid), H.on[0]);
      try { const d = (await api(`/api/s/${H.on[0]}/db`, { op: 'get', path: 'data/users/' + j.uid + '/save/main' }, j.token)).data; if (d && d.json && !ls.getItem(SAVE + '@' + slot(j.uid))) realSet.call(ls, SAVE + '@' + slot(j.uid), d.json); } catch (e) { }
    }
    switchTo(j.uid);
  }
  async function signOut() {
    if (me) { api('/api/logout', {}, me.token).catch(() => { }); ss.removeItem(tokKey(me.uid)); setAccounts(accounts().filter(a => a.uid !== me.uid)); }
    switchTo('');
  }

  /* the account asked to be deleted: take it, its saves and its name off this device, then back to the title screen */
  let leaving = false;
  function forget(uid, note) {
    frozen = true; bye(); ss.removeItem(tokKey(uid)); setAccounts(accounts().filter(a => a.uid !== uid));
    for (const k of Object.keys(ls)) if (k.startsWith(SAVE + '@' + uid)) ls.removeItem(k);
    ls.removeItem(srvKey(uid)); if (lastName() === me.name) ls.removeItem(NAME);
    useSave(ls.getItem(SAVE + '@offline')); realSet.call(ls, ACT, ''); ss.setItem('eo-note', note); location.reload();
  }

  /* ---- Sign in with Discord or Google (server: src/signin.js). This device keeps one secret (poll) and the browser that
     finishes there gets another (fin); both are needed, so a sign-in link someone sends a player gives nothing away.
     Browser and phone version: this page goes there and comes back with fin after the #. The PC and Android apps
     open it in another program, so its page shows 6 letters to paste here (the PC app picks a copied code up itself). ---- */
  const DLP = 'eo-dlogin', ELECTRON = /electron/i.test(navigator.userAgent), INAPP = ELECTRON || !!window.Capacitor || /; wv\)/.test(navigator.userAgent);
  const VIA = { discord: 'Discord', google: 'Google' };
  let ways = { discord: true, google: false }; try { ways = { ...ways, ...JSON.parse(ls.getItem('eo-ways')) }; } catch (e) { }   // which ones the server has set up
  let dcWait = null;   // { via, link, poll, url, t, ready, dname }
  async function dcStart(via, link) {
    const j = await api('/api/signin/' + (link ? 'link' : 'start'), INAPP ? { via } : { via, ret: location.origin + location.pathname }, link ? me.token : undefined);
    if (j.back) { ls.setItem(DLP, JSON.stringify({ via, link, poll: j.poll, t: Date.now() })); location.href = j.url; return; }
    dcWait = { via, link, poll: j.poll, url: j.url, t: Date.now() };
    try { const w = window.open(j.url, '_blank'); if (w) w.opener = null; } catch (e) { }
    render('dcwait'); dcTick(dcWait);
  }
  const dcOver = (w, msg) => { if (dcWait === w) { dcWait = null; render(w.link && me ? 'acct' : me ? 'add' : null, msg); } };
  /* waits for the player to finish in Discord, only to say so and to hear about a cancelled sign-in */
  async function dcTick(w) {
    if (dcWait !== w || w.ready) return;
    try { const j = await api('/api/signin/poll', { poll: w.poll }); if (j.ready) { w.ready = true; return; } }
    catch (e) { if (e.status === 410 || e.status === 400) return dcOver(w, e.message); }   // anything else: offline for a moment
    setTimeout(() => dcTick(w), 3000);
  }
  async function dcFinish(w, fin) {
    const j = await api('/api/signin/poll', { poll: w.poll, fin });
    if (dcWait !== w) return;
    if (j.linked) { dcWait = null; me[j.linked] = j.who || VIA[j.linked]; flash = VIA[j.linked] + ' connected. It opens this account on any device now.'; return render('acct'); }
    if (j.need === 'name') { w.dname = j.dname || ''; return render('dcname'); }
    if (!j.token) throw new Error('Finish on the page that opened first');
    dcWait = null; keepIn = ls.getItem(STAY) !== '0'; await finishSignIn(j);
  }
  const dcCode = t => (/^\s*EO-([A-Z2-9]{6})\s*$/.exec(String(t || '')) || [])[1];
  if (ELECTRON) addEventListener('focus', async () => {
    const w = dcWait; if (!w || mode !== 'dcwait') return;
    try { const c = dcCode(await navigator.clipboard.readText()); if (c && c !== w.tried) { w.tried = c; await dcFinish(w, c); } } catch (e) { }   // they can still type it
  });
  /* back from Discord in the browser version */
  async function dcReturn(fin) {
    let p = null; try { p = JSON.parse(ls.getItem(DLP)); } catch (e) { } ls.removeItem(DLP);
    if (!p || !p.poll || Date.now() - p.t > 10 * 60e3) return render(me ? 'add' : null, 'That sign-in was not started here. Press the button to start it again.');
    const w = dcWait = { via: p.via, link: p.link, poll: p.poll, t: p.t, back: true }; render('dcwait');
    try { await dcFinish(w, fin); } catch (e) { dcOver(w, e.message === 'Failed to fetch' ? 'Cannot reach the server. Check your internet and try again.' : e.message); }
  }
  async function dcCreate(name) {
    const j = await api('/api/signin/create', { poll: dcWait.poll, name: name.trim() });
    dcWait = null; keepIn = ls.getItem(STAY) !== '0'; await finishSignIn(j);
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
  const HOLD_OPS = ['wboss', 'ah', 'relic', 'guild', 'buy', 'claim', 'lfg', 'arena', 'hall', 'gems', 'zep', 'mentor', 'band', 'proj'];
  const GAME_COLL = c => c === 'players' || c === 'market' || c === 'payouts' || c === 'guilds' || c === 'gbank' || c === 'gmem' || c === 'gwars' || String(c).split('/')[0] === 'data';
  const evs = new Map(), peerCbs = [], PEERS = new Map(); let peerId = '', reqN = 0, line = null, admitted = null;
  const holdReady = new Promise(r => admitted = r);
  /* a hero's look can be 1 KB (character designer), far more than where they stand: it is sent only when it changes, and the
     server passes it on only then. lkSrv: this server does that; an older one gets the look every time, as before. */
  let lkSrv = false, lkSent = '';
  function keepLook(p) { const q = p.presence, was = PEERS.get(p.peer); if (q && !q.look && was && was.presence && was.presence.look) q.look = was.presence.look; return p; }
  /* (2.5) a full Holdfast (server: src/crowd.js). dlSrv: this server takes and sends only what changed. PEERS holds everyone;
     the big parts (look, gear, house) come along while few play, else they are asked for (askNear) for players close enough
     to be drawn: h = which version there is, k = which version is here. lastSt: what the server knows about this hero. */
  const BIG = ['look', 'gd', 'hs'], deltaCbs = []; let dlSrv = false, lastSt = null, askAt = 0; const asked = new Map(), wantU = new Set();
  function tellDelta(upd, gone, all) { const o = { upd, gone, all: !!all, n: PEERS.size }; for (const cb of deltaCbs) try { cb(o); } catch (e) { console.warn('players', e); } }
  function takeOne(p) {
    let e = PEERS.get(p.p); const d = p.d || {};
    if (p.f) { const pr = { ...d }; if (!p.i && e && e.presence) for (const f of BIG) if (e.presence[f] != null) pr[f] = e.presence[f]; e = { peer: p.p, uid: p.u, presence: pr, k: p.i ? p.h : e ? e.k : 0 }; PEERS.set(p.p, e); }
    else { if (!e) return null; Object.assign(e.presence, d); }
    if (p.h) { e.h = p.h; if (p.i) e.k = p.h; } return e;
  }
  function takeMany(m) {
    const upd = new Set(), gone = m.x || []; for (const p of m.l || []) { const e = takeOne(p); if (e) upd.add(e); }
    for (const id of gone) { PEERS.delete(id); asked.delete(id); } tellDelta([...upd], gone); askNear();
  }
  /* who is close enough to be drawn (or in my party, or asked for by the game) and not fully known yet */
  function askNear() {
    const now = Date.now(); if (!dlSrv || !lastSt || now - askAt < 700 || !hold.ok()) return; askAt = now; const L = [];
    for (const e of PEERS.values()) { if (!e.h || e.k === e.h || e.peer === peerId) continue; const a = asked.get(e.peer); if (a && a.h === e.h && now - a.t < 8000) continue;
      const q = e.presence, d = Math.hypot((+q.x || 0) - lastSt.x, (+q.z || 0) - lastSt.z), mine = (lastSt.pl && q.pl === lastSt.pl) || wantU.has(e.uid); if (mine || d < 110) L.push([mine ? -1 : d, e]); }
    if (!L.length) return; L.sort((a, b) => a[0] - b[0]); const l = L.slice(0, 30).map(x => x[1]); for (const e of l) asked.set(e.peer, { h: e.h, t: now }); hold.send({ t: 'who', l: l.map(e => e.peer) });
  }
  function takeWho(m) { const upd = []; for (const w of m.l || []) { const e = PEERS.get(w.p); if (!e) continue; Object.assign(e.presence, w.v); e.k = w.h; if (!(e.h > w.h)) e.h = w.h; wantU.delete(e.uid); upd.push(e); } if (upd.length) tellDelta(upd, []); }
  const sameV = (a, b) => a === b || (a && b && typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
  function sendPresence(st) {
    if (hold && hold.ok() && dlSrv) {
      askNear(); const was = lastSt; lastSt = JSON.parse(JSON.stringify(st)); if (!was) { hold.send({ t: 'presence', st }); return; }
      const d = {}, r = []; let n = 0; for (const k in lastSt) if (!sameV(was[k], lastSt[k])) { d[k] = lastSt[k]; n++; } for (const k in was) if (!(k in lastSt)) r.push(k);
      if (n || r.length) hold.send(r.length ? { t: 'p', d, r } : { t: 'p', d }); return;
    }
    if (!hold || !hold.ok()) return; const l = lkSrv && st && st.look ? JSON.stringify(st.look) : '';
    if (l && l === lkSent) { const { look, ...rest } = st; hold.send({ t: 'presence', st: rest, lk: 1 }); } else { lkSent = l; hold.send({ t: 'presence', st }); }
  }
  function emitPeers() { if (deltaCbs.length) tellDelta([...PEERS.values()], [], true); if (!peerCbs.length) return; const list = [...PEERS.values()].map(p => ({ ...p, isMe: p.peer === peerId })); for (const cb of peerCbs) try { cb({ peers: list }); } catch (e) { } }
  function Conn(url, on) {
    const c = { ws: null, live: false, stop: false, pending: new Map(), subs: new Map(), backoff: 1000 };
    c.ok = () => c.ws && c.ws.readyState === 1 && c.live;
    c.send = o => c.ws.send(JSON.stringify(o));
    c.connect = () => {
      const ws = c.ws = new WebSocket(SERVER.replace(/^http/, 'ws') + url() + '?token=' + me.token + '&pb=1&fp=1&lk=1&dl=1'); c.live = false;   // dl=1: it sends and takes only what changed (takeMany); lk=1: this game remembers other players' looks (keepLook); pb=1: this game takes gathered 'peers' updates; fp=1: it knows 'taken'
      ws.onmessage = e => {
        let m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.t === 'hello') { c.live = true; c.backoff = 1000; if (m.role) me.role = m.role; for (const [sid, s] of c.subs) c.send({ t: 'sub', sub: sid, q: s.q }); }
        else if (m.t === 'res') { const p = c.pending.get(m.id); if (p) { c.pending.delete(m.id); m.ok ? p.res(m) : p.rej(Object.assign(new Error(m.error), { status: m.status })); } }
        else if (m.t === 'snap') { const s = c.subs.get(m.sub); if (s) try { s.cb(snap(s.q.coll, m.docs)); } catch (x) { } }
        else if (m.t === 'banned') alert(m.why || 'This account is banned');
        /* no alert(): a tab in the background would wait on it until the player comes back. The reason shows after the reload. */
        else if (m.t === 'kicked' && leaving) return;   // this very game asked: forget() below says it with the date
        else if (m.t === 'kicked') { try { sessionStorage.setItem('eo-kicked', m.why || 'The owner sent you back to the title screen'); } catch (x) { } reload(); }
        on(m);
      };
      ws.onclose = ev => { if (c.ws !== ws) return; c.live = false; for (const p of c.pending.values()) p.rej(new Error('offline')); c.pending.clear(); if (c.stop || ev.code === 1008 || ev.code === 4001 || ev.code === 4003) return; setTimeout(() => { if (!c.stop) c.connect(); }, c.backoff * (.5 + Math.random()) + Math.random() * Math.min(12000, PEERS.size * 6));   // after a server update everyone comes back: spread out over a few seconds when many play
        c.backoff = Math.min(c.backoff * 2, 30000); };
    };
    c.close = () => { c.stop = true; try { if (c.ws && c.ws.readyState === 1) c.send({ t: 'bye' }); c.ws && c.ws.close(1000); } catch (e) { } };
    return c;
  }
  const hub = me && Conn(() => '/api/ws', () => { });
  const hold = me && srv && Conn(() => `/api/s/${srv}/ws`, m => {
    if (m.t === 'hello') {
      peerId = m.peer; lkSrv = !!m.lk; lkSent = ''; dlSrv = !!m.dl; lastSt = null; asked.clear(); PEERS.clear(); for (const p of m.peers) { if (dlSrv) p.k = p.h; PEERS.set(p.peer, p); } emitPeers();
      const was = line; line = null; showLine(); admitted();
      // let in after waiting: the game started offline, so bring it online now
      if (was) { try { if (typeof NET !== 'undefined' && NET.state === 'offline' && typeof netInit === 'function') netInit(); } catch (e) { } }
    }
    else if (m.t === 'queue') { line = m; showLine(); }
    else if (m.t === 'peer') { PEERS.set(m.peer, keepLook(m)); emitPeers(); }
    else if (m.t === 'look?') { lkSent = ''; if (dlSrv && lastSt) hold.send({ t: 'presence', st: lastSt }); }
    else if (m.t === 'who') takeWho(m);
    else if (m.t === 'peers' && dlSrv) takeMany(m);
    else if (m.t === 'peers') { for (const p of m.l || []) PEERS.set(p.peer, keepLook(p)); emitPeers(); }   // many players' moves in one message (server: presOut)
    else if (m.t === 'leave') { PEERS.delete(m.peer); emitPeers(); }
    else if (m.t === 'ev') { for (const cb of evs.get(m.ev) || []) try { cb({ data: m.data, peer: m.peer, isMe: false, sameTab: false }); } catch (x) { } }
    else if (m.t === 'reload') recover();
    else if (m.t === 'taken') taken(m.why);
  });
  /* the account started playing on another device: the newest one plays, so this one stops saving online (it would write
     older progress over the newer device's) and offers to play here again, which loads the server's copy first */
  let takenNow = false;
  function taken(why) {
    if (takenNow) return; takenNow = true; frozen = true;
    try { if (hold) hold.stop = true; } catch (e) { }
    let el = document.getElementById('eo-taken2');
    if (!el) {
      el = document.createElement('div'); el.id = 'eo-taken2';
      el.style.cssText = 'position:fixed;inset:0;z-index:2147482600;display:flex;align-items:center;justify-content:center;background:rgba(10,8,16,.82);font:600 15px Nunito,system-ui,sans-serif;color:#f3e6c4';
      el.innerHTML = '<div style="max-width:440px;margin:16px;padding:18px 22px;border-radius:14px;background:rgba(22,18,34,.98);border:1px solid #c9a24a;text-align:center"><div style="font-size:18px;margin-bottom:8px">Playing on another device</div><div class="t" style="opacity:.85;margin-bottom:14px"></div><button style="font:700 15px Nunito,system-ui,sans-serif;padding:9px 18px;border-radius:10px;border:0;background:#c9a24a;color:#1a1424;cursor:pointer">Play on this device</button></div>';
      document.body.appendChild(el);
      el.querySelector('button').onclick = () => { el.querySelector('button').disabled = true; recovering = false; recover(); };
    }
    el.querySelector('.t').textContent = (why || 'Your account is now playing on another device.') + ' Your progress there is safe. Playing here loads it first.';
  }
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
    if (isSave && takenNow) throw Object.assign(new Error('Playing on another device'), { status: 423 });   // see taken()
    if (isSave) { const g = game(); m = { ...m, data: { ...m.data, gen: +(g && g.sgen) || 0, roster: ((g && g.chars) || []).map(h => ({ id: h.id, n: h.name, c: h.cls, l: h.lvl, ...(h.asc > 0 ? { a: h.asc | 0 } : {}) })) } }; }
    try {
      /* over the socket `id` is the number of the request, so a step with an id of its own (calendar sign-ups, mentor answers) goes by post */
      const big = m.op === 'set' && JSON.stringify(m.data || null).length > 200000;
      if (big || !c || !c.ok() || 'id' in m) return await api(inHold ? `/api/s/${srv}/db` : '/api/db', m, me.token);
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
    presence: st => sendPresence(st),
    emit: (ev, data) => { if (!hold || !hold.ok()) throw new Error('offline'); hold.send({ t: 'emit', ev, data }); },
    on: (ev, cb) => { if (!evs.has(ev)) evs.set(ev, []); evs.get(ev).push(cb); return () => evs.set(ev, (evs.get(ev) || []).filter(x => x !== cb)); },
    /* the same players, but only what changed: cb({upd: [{peer, uid, presence}], gone: [peer], all: the whole list, n}) */
    onPeerDelta: cb => { deltaCbs.push(cb); tellDelta([...PEERS.values()], [], true); return () => { const i = deltaCbs.indexOf(cb); if (i >= 0) deltaCbs.splice(i, 1); }; },
    me: () => peerId, want: uid => { wantU.add(uid); askAt = 0; askNear(); },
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
    api('/api/me', null, me.token).then(j => { me.role = j.role || 'player'; me.helper = Array.isArray(j.helper) ? j.helper : null; try { window.dispatchEvent(new Event('eo-me')); } catch (e) { } me.hasRec = !!j.hasRecovery; me.discord = 'discord' in j ? j.discord || false : undefined; me.google = j.google || false; me.pwFree = !!j.pwFree; me.nopw = !!j.nopw; if (!mode) render(); if (j.banned) render(null, j.banned); }).catch(e => { if (e.status === 401) { setAccounts(accounts().filter(a => a.uid !== me.uid)); switchTo(''); } });
    refreshList(); setInterval(() => { if (mode === 'servers') refreshList(); }, 20000);
  }

  /* ---- account panel on the title screen ---- */
  const css = `#eo-acct{position:fixed;left:12px;top:12px;z-index:2147482000;font:600 14px Nunito,system-ui,sans-serif;color:#f3e6c4}
   #eo-acct.fold .card>*:not(h3){display:none}#eo-acct.fold .card{min-width:0;padding:8px 12px}#eo-acct.fold h3{margin:0;font-size:13px}#eo-acct h3{cursor:pointer}#eo-acct.fold h3::after{content:' ▾';color:#c9a24a}
   #eo-acct .card{background:rgba(22,18,34,.96);border:1px solid #c9a24a;border-radius:12px;padding:12px 14px;box-shadow:0 6px 24px rgba(0,0,0,.5);min-width:240px;max-width:300px;max-height:calc(100vh - 40px);overflow:auto}
   #eo-acct.over{left:50%;top:50%;transform:translate(-50%,-50%)}
   #eo-acct .card.wide{max-width:360px}
   #eo-acct h3{margin:0 0 8px;font-size:15px;color:#ffd27a}#eo-acct input,#eo-acct select,#eo-acct textarea{width:100%;box-sizing:border-box;margin:4px 0;padding:8px 10px;border-radius:8px;border:1px solid #5a4c70;background:#120e1c;color:#f3e6c4;font:inherit}
   #eo-acct button{font:700 13px Nunito,system-ui,sans-serif;border-radius:8px;padding:7px 12px;cursor:pointer;border:1px solid #c9a24a;background:transparent;color:#f3e6c4;margin:4px 4px 0 0}
   #eo-acct button.go{background:#c9a24a;color:#1a1424}#eo-acct button.dc{display:flex!important;align-items:center;justify-content:center;gap:8px;width:100%;margin:2px 0 8px;padding:9px 12px;background:#5865f2;border-color:#5865f2;color:#fff;font-size:14px}#eo-acct button.dc svg{width:20px;height:20px;fill:#fff}#eo-acct .or{display:flex;align-items:center;gap:8px;opacity:.6;font-size:11px;margin:2px 0}#eo-acct .or::before,#eo-acct .or::after{content:'';flex:1;border-top:1px solid #5a4c70}#eo-acct button:disabled{opacity:.45;cursor:default}#eo-acct .err{color:#ff8f7a;font-size:13px;min-height:16px;margin-top:4px}#eo-acct .ok{color:#9fe08a;font-size:13px;margin-top:4px}#eo-acct .mut{opacity:.7;font-weight:500;font-size:12px}
   #eo-acct .pw{position:relative}#eo-acct .pw input{padding-right:40px}#eo-acct .eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);margin:0;padding:4px 8px;border:0;font-size:15px;opacity:.75}#eo-acct .code{font:800 20px ui-monospace,Consolas,monospace;letter-spacing:1px;color:#ffd27a;background:#120e1c;border:1px dashed #c9a24a;border-radius:8px;padding:10px;text-align:center;margin:8px 0;user-select:all}#eo-acct a.lnk{color:#ffd27a;font-size:12px;cursor:pointer;text-decoration:underline;display:inline-block;margin-top:6px}
   #eo-acct label.chk{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13px;margin:4px 0;cursor:pointer}#eo-acct label.chk input{width:auto;margin:0;accent-color:#c9a24a}
   #eo-acct .acc{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:3px 0}#eo-acct .pill{padding:6px 10px}
   #eo-acct .srv{border:1px solid #3d3352;border-radius:10px;padding:8px 10px;margin:6px 0}#eo-acct .srv.here{border-color:#c9a24a}#eo-acct .srv,#eo-acct .acc{text-align:left}
   #eo-acct .pop{font-size:11px;padding:1px 7px;border-radius:9px;margin-left:6px;background:#2c2540}#eo-acct .pop.Low{color:#9fe08a}#eo-acct .pop.Medium{color:#ffd27a}#eo-acct .pop.High{color:#ffaa66}#eo-acct .pop.Full,#eo-acct .pop.Closed{color:#ff8f7a}
   #eo-line{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147482001;font:600 15px Nunito,system-ui,sans-serif;color:#f3e6c4;background:rgba(22,18,34,.97);border:1px solid #c9a24a;border-radius:14px;padding:18px 22px;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,.6);min-width:260px}
   #eo-line b{color:#ffd27a;font-size:28px;display:block;margin:6px 0}#eo-line button{font:700 13px Nunito,system-ui,sans-serif;border-radius:8px;padding:7px 12px;cursor:pointer;border:1px solid #c9a24a;background:transparent;color:#f3e6c4;margin-top:10px}`;
  let mode = null, over = false;   // over: opened from Settings, so it also shows over the running game until Back
  function panel() {
    let box = document.getElementById('eo-acct');
    if (!box) { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); box = document.createElement('div'); box.id = 'eo-acct'; document.body.appendChild(box); }
    const title = document.getElementById('title'), onTitle = !title || !title.hidden && getComputedStyle(title).display !== 'none';
    /* step aside while a game window (Settings, What's new...) is open over the title, so it never covers their buttons */
    const w = document.getElementById('win'), winOpen = !!(w && w.classList.contains('open'));
    box.style.display = (onTitle || !active || over) && !winOpen && !((mode === 'acct' || mode === 'del') && (document.getElementById('modal') || {}).innerHTML) ? '' : 'none'; box.classList.toggle('over', over && !onTitle);
    /* phones: once signed in, fold the card to its heading so the title screen stays clear; tap the heading to open it */
    const signed = !!(box.querySelector('h3') && /^Signed in/.test(box.querySelector('h3').textContent));
    box.classList.toggle('fold', signed && innerWidth < 700 && box.dataset.open !== '1' && !over);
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
    const L = LIST || { servers: [], transferWait: 0 }, heroes = [], fr = (invite() || {}).s;
    for (const s of L.servers) for (const h of s.heroes) heroes.push({ s, h });
    const rows = L.servers.map(s => `<div class="srv${s.id === srv ? ' here' : ''}"><div class="acc"><span>${esc(s.name)}<span class="pop ${esc(s.pop)}">${esc(s.pop)}${s.queued ? ' · ' + (s.queued|0) + ' waiting' : ''}</span></span>
      ${s.id === srv ? '<span class="mut">Playing here</span>' : `<button class="pill${srv ? '' : ' go'}" data-pick="${esc(s.id)}">${s.heroes.length ? 'Play here' : 'Start here'}</button>`}</div>
      ${s.id === fr ? '<div class="ok">🎁 The friend who invited you plays here</div>' : ''}<div class="mut">${s.heroes.length ? s.heroes.map(h => `${esc(h.n)} Lv ${h.l|0}`).join(', ') : 'No heroes yet'}</div></div>`).join('');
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
    const GD = ways.google ? 'Google or Discord' : 'Discord';
    const FORMS = ['add', 'signup', 'forgot', 'lost', 'code', 'acct', 'del', 'dcwait', 'dcname'];
    const Y = t => `<span style="color:#ffd27a">${esc(t)}</span>`;
    const ICO = { discord: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.4C.6 9-.3 13.6.1 18.1a19.7 19.7 0 0 0 6 3l1.3-2a12.7 12.7 0 0 1-2-1l.5-.4a14 14 0 0 0 12.1 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.6 19.6 0 0 0 6-3c.5-5.2-.9-9.8-3.5-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z"/></svg>', google: '<svg viewBox="0 0 24 24" aria-hidden="true"><path style="fill:#4285f4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.500 5.500 0 0 1-2.400 3.600v3h3.900c2.300-2.100 3.500-5.200 3.500-8.800z"/><path style="fill:#34a853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24z"/><path style="fill:#fbbc05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600h-4a12 12 0 0 0 0 10.800z"/><path style="fill:#ea4335" d="M12 4.800c1.800 0 3.300.6 4.600 1.800L20 3.100A12 12 0 0 0 1.300 6.600l4 3.100c.9-2.900 3.600-4.900 6.700-4.900z"/></svg>' };
    const DCB = verb => ['google', 'discord'].filter(k => ways[k]).map(k => `<button class="dc" data-a="dc" data-via="${k}">${ICO[k]}${verb} with ${VIA[k]}</button>`).join('');
    const OR = t => ways.google || ways.discord ? `<div class="or">${t}</div>` : '';
    if (mode === 'code' && pendingCode) {
      box.innerHTML = `<div class="card"><h3>${pendingCode.onlyCode ? 'Your new recovery code' : pendingCode.reset ? 'Password changed' : 'Account created'}</h3>
        <div class="mut">This is your <span style="color:#ffd27a">recovery code</span>. If you ever forget your password, it sets a new one. It is shown only now. <span style="color:#ffd27a">You don't have to keep it:</span> connect ${GD} under Sign-in and that gets you back in any time.</div>
        <div class="code">${esc(pendingCode.j.recovery)}</div><button class="go" data-a="codeok">${pendingCode.onlyCode ? 'I saved it' : 'Continue'}</button></div>`;
    } else if (mode === 'dcwait' && dcWait) {
      box.innerHTML = dcWait.back ? '<div class="card"><h3>' + (dcWait.link ? 'Connecting ' : 'Signing in with ') + VIA[dcWait.via] + '</h3><div class="mut">One moment…</div></div>' : `<div class="card"><h3>${dcWait.link ? 'Connecting' : 'Signing in with'} ${VIA[dcWait.via]}</h3>
        <div class="mut">${VIA[dcWait.via]} opened in your browser. ${ELECTRON ? 'Press <span style="color:#ffd27a">Copy code</span> there and come back: the game does the rest.' : 'Press <span style="color:#ffd27a">Copy code</span> there, come back and paste it here.'}</div>
        <input id="eo-dcc" placeholder="Code from that page" maxlength="12" autocomplete="off" spellcheck="false" style="text-transform:uppercase">
        <button class="go" data-a="dcfin">${dcWait.link ? 'Connect' : 'Sign in'}</button><button data-a="dccancel">Cancel</button>
        <div class="mut">No page opened? <a class="lnk" href="${esc(dcWait.url)}" target="_blank" rel="noopener">Open it again</a></div><div class="err">${esc(err || '')}</div></div>`;
    } else if (mode === 'dcname' && dcWait) {
      box.innerHTML = `<div class="card"><h3>New account</h3>
        <div class="mut">Hi ${esc(dcWait.dname || 'there')}! This ${VIA[dcWait.via]} has no Ember &amp; Ore account yet. Pick a name and you're in. From now on ${VIA[dcWait.via]} brings you back to it on any device, with nothing to write down.</div>
        <input id="eo-n" placeholder="Name (3-16 letters, numbers or _)" maxlength="16" autocomplete="username">
        <button class="go" data-a="dcmake">Create account</button><button data-a="dccancel">Back</button>
        <div class="mut">Already have an account? Go back, sign in with your password, then connect ${VIA[dcWait.via]} under Sign-in. After that it opens that account.</div>
        <div class="mut">By creating an account you agree to the <a href="https://emberandore.net/terms.html" target="_blank" rel="noopener" style="color:#ffd27a">Terms of service</a> and <a href="https://emberandore.net/privacy.html" target="_blank" rel="noopener" style="color:#ffd27a">Privacy policy</a>.</div><div class="err">${esc(err || '')}</div></div>`;
    } else if (me && mode === 'acct') {
      box.innerHTML = `<div class="card"><h3>Sign-in</h3>
        <div class="mut">Every way in opens this same account, on any PC, phone or browser.</div>
        ${ways.google || me.google ? `<div class="acc"><span>Google: ${me.google ? Y(me.google) : 'not connected'}</span><button class="pill" data-a="${me.google ? 'gounlink' : 'golink'}">${me.google ? 'Disconnect' : 'Connect'}</button></div>` : ''}
        <div class="acc"><span>Discord: ${me.discord ? Y(me.discord) : 'not connected'}</span>${me.discord ? '' : '<button class="pill" data-a="dclink">Connect</button>'}</div>
        <div class="or">password</div>
        ${me.pwFree ? '<div class="mut">You signed in with ' + GD + ', so you can set a new password without the old one.</div>' : pw('eo-cur', 'Current password', 'current-password')}${pw('eo-new', 'New password (6+ characters)', 'new-password')}${pw('eo-new2', 'New password again', 'new-password')}
        <button class="go" data-a="chpw">Change password</button>
        <div class="mut" style="margin-top:10px">${me.google || me.discord ? 'You need no recovery code while one of these is connected. Not yours? Disconnect it and change your password. ' : ''}${me.nopw && !me.pwFree ? 'This account has no password yet. To set one, sign out, sign in again and come back here. ' : ''}${(me.google || me.discord) && !me.hasRec ? '' : me.hasRec ? 'You have a recovery code. Making a new one stops the old one working.' : '<span style="color:#ffd27a">You have no recovery code yet.</span> Make one so you can reset your password if you forget it.'}</div>
        <button data-a="newrec">${me.hasRec ? 'New recovery code' : 'Make a recovery code'}</button><button data-a="back">Back</button><br><a class="lnk" data-a="del">Delete my account</a>
        <div class="mut">Changing your password signs you out on your other devices. ${me.pwFree ? '' : 'Both buttons use the current password above.'}</div>
        ${flash ? `<div class="ok">${esc(flash)}</div>` : ''}<div class="err">${esc(err || '')}</div></div>`;
    } else if (me && mode === 'del') {
      /* a password account types its password; Discord and Google accounts need a sign-in from the last half hour (me.pwFree) */
      const again = me.nopw && !me.pwFree;
      box.innerHTML = `<div class="card"><h3>Delete your account</h3>
        <div class="mut">This deletes the account ${Y(me.name)} with all its heroes, gear, gems and purchases, in every ${WORD}. You are signed out at once.</div>
        <div class="mut" style="margin:8px 0"><span style="color:#ffd27a">You have 14 days to change your mind:</span> sign in again and everything is back. After that it is gone for good, and nobody can bring it back.</div>
        ${again ? `<div class="mut">To prove it is you, sign out, sign in again with ${GD}, and come back here within 30 minutes.</div>`
          : `<input id="eo-dn" placeholder="Type your account name" maxlength="16" autocomplete="off" spellcheck="false">${me.pwFree ? '' : pw('eo-cur', 'Your password', 'current-password')}
        <button class="go" style="background:#b8433a;border-color:#b8433a;color:#fff" data-a="delgo">Delete my account</button>`}<button data-a="back">Keep it</button>
        <div class="mut"><a href="https://emberandore.net/delete-account.html" target="_blank" rel="noopener" style="color:#ffd27a">What is deleted and what is kept</a></div><div class="err">${esc(err || '')}</div></div>`;
    } else if (mode === 'signup') {
      box.innerHTML = `<div class="card"><h3>Create an account</h3>
        ${DCB('Create')}${OR('or with a password')}
        <input id="eo-n" placeholder="Name (3-16 letters, numbers or _)" maxlength="16" autocomplete="username">${pw('eo-p', 'Password (6+ characters)', 'new-password')}${pw('eo-p2', 'Password again', 'new-password')}
        <button class="go" data-a="create">Create account</button><button data-a="toin">Back</button>
        <div class="mut">Names are not case sensitive. Names that look like staff (Owner, Admin, Mod...) are reserved. You get a recovery code next, in case you forget your password (with ${GD} you need none).</div>
        <div class="mut">By creating an account you agree to the <a href="https://emberandore.net/terms.html" target="_blank" rel="noopener" style="color:#ffd27a">Terms of service</a> and <a href="https://emberandore.net/privacy.html" target="_blank" rel="noopener" style="color:#ffd27a">Privacy policy</a>.</div><div class="err">${esc(err || '')}</div></div>`;
    } else if (mode === 'forgot') {
      box.innerHTML = `<div class="card"><h3>Forgot password</h3>
        <div class="mut">Connected ${GD}? Sign in with it, then set a new password under Sign-in.</div>${DCB('Sign in')}${OR('or with your recovery code')}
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
        ${me.discord === false && !me.google ? '<div class="mut" style="margin-top:6px">Tip: connect ' + GD + ' under Sign-in. Then it gets you back in on any device, with no password or code.</div>' : ''}
        <button data-a="acct">Sign-in</button><button data-a="add">Add account</button><button data-a="out">Sign out</button><div class="err">${esc(err || '')}</div></div>`;
    } else {
      box.innerHTML = `<div class="card"><h3>${me ? 'Add an account' : 'Sign in to play online'}</h3>
        ${!me && invite() ? '<div class="ok" style="margin:0 0 8px">🎁 A friend invited you! Once you have an account, you both get bonus experience.</div>' : ''}${!me && !active && !over && !others.length ? '<div class="mut" style="margin:-2px 0 8px">New here? Just press <span style="color:#ffd27a;font-weight:800">Play</span>. You can make a free account later.</div>' : ''}${DCB('Sign in')}${OR('or with your name and password')}
        <input id="eo-n" placeholder="Name" maxlength="16" autocomplete="username" value="${esc(prefill || (me ? '' : lastName()))}">${pw('eo-p', 'Password', 'current-password')}
        <label class="chk"><input type="checkbox" id="eo-rem"${ls.getItem(REMEMBER) === '0' ? '' : ' checked'}> Remember my name</label>
        <label class="chk"><input type="checkbox" id="eo-stay"${ls.getItem(STAY) === '0' ? '' : ' checked'}> Stay signed in</label>
        <button class="go" data-a="in">Sign in</button><button data-a="new">Create account</button><a class="lnk" data-a="forgot">Forgot password?</a><br>${me ? '<button data-a="back">Back</button>' : '<button data-a="' + (over ? 'back' : 'off') + '">' + (over ? 'Back' : 'Play offline') + '</button>'}
        ${others.length ? '<div class="mut" style="margin-top:8px">Accounts on this device:</div>' + others.map(a => `<div class="acc"><span>${esc(a.name)}</span><button class="pill" data-sw="${esc(a.uid)}">${tokOf(a) ? 'Switch' : 'Sign in'}</button></div>`).join('') : ''}
        ${active === 'offline' ? '<div class="mut" style="margin-top:6px">Playing as a guest: your heroes are saved only on this device. Sign in to keep them safe online; they come with you into an account that has no heroes yet.</div>' : ''}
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
      if (a === 'dc') {
        if (!me) { const st = box.querySelector('#eo-stay'); if (st) ls.setItem(STAY, st.checked ? '1' : '0'); }
        const via = b.dataset.via; busy(); try { await dcStart(via); } catch (x) { fail(x); } return;
      }
      if (a === 'golink') { flash = ''; busy(); try { await dcStart('google', true); } catch (x) { fail(x); } return; }
      if (a === 'gounlink') { flash = ''; busy(); try { await api('/api/signin/unlink', { via: 'google' }, me.token); me.google = false; flash = 'Google disconnected.'; render('acct'); } catch (x) { fail(x); } return; }
      if (a === 'dccancel') { const l = dcWait && dcWait.link; dcWait = null; return render(l && me ? 'acct' : me ? 'add' : null); }
      if (a === 'dcfin') {
        const c = v('eo-dcc').toUpperCase().replace(/^\s*EO-/, '').replace(/[^A-Z0-9]/g, ''); if (c.length !== 6) return render(mode, 'The code is the 6 letters on the page in your browser');
        const w = dcWait; busy(); try { await dcFinish(w, c); } catch (x) { if (x.status === 410) return dcOver(w, x.message); fail(x); } return;
      }
      if (a === 'dcmake') {
        const n = v('eo-n').trim(); if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) return render(mode, 'Names are 3 to 16 letters, numbers or _');
        busy(); try { await dcCreate(n); } catch (x) { if (x.status === 410) return dcOver(dcWait, x.message); fail(x); } return;
      }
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
      if (a === 'del') { flash = ''; return render('del'); }
      if (a === 'delgo') {
        const n = v('eo-dn').trim(), p = v('eo-cur');
        if (n.toLowerCase() !== me.name.toLowerCase()) return render(mode, 'Type your account name exactly: ' + me.name);
        if (!me.pwFree && !p) return render(mode, 'Type your password');
        busy(); leaving = true; let j; try { j = await api('/api/account/delete', { name: n, key: p ? await keyOf(me.name, p) : undefined }, me.token); } catch (x) { leaving = false; return fail(x); }
        return forget(me.uid, 'Your account is set to be deleted on ' + new Date(j.at).toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' }) + '. If you change your mind, sign in before then and everything is back.');
      }
      if (a === 'codeok') { const pc = pendingCode; pendingCode = null; if (pc && pc.onlyCode) { flash = 'Recovery code saved. The old one no longer works.'; return render('acct'); } if (pc) { busy(); await finishSignIn(pc.j); } return; }
      if (a === 'create' || a === 'recover') {
        const n = v('eo-n').trim(), p = v('eo-p');
        if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) return render(mode, 'Names are 3 to 16 letters, numbers or _');
        if (a === 'recover' && v('eo-rc').replace(/[^A-Za-z0-9]/g, '').length !== 16) return render(mode, 'Recovery codes have 16 letters and numbers');
        if (p.length < 6) return render(mode, 'Passwords need at least 6 characters');
        if (p !== v('eo-p2')) return render(mode, 'The two passwords do not match');
        busy(); try { a === 'create' ? await signIn(n, p, true) : await recoverAccount(n, v('eo-rc'), p); } catch (x) { fail(x); } return;
      }
      if (a === 'chpw' || a === 'newrec') {
        const cur = v('eo-cur'); if (!cur && !(me.pwFree && a === 'chpw')) return render(mode, me.pwFree ? 'Set a password first, then make a code with it' : 'Type your current password first');
        if (a === 'chpw') {
          const p = v('eo-new'); if (p.length < 6) return render(mode, 'New passwords need at least 6 characters'); if (p !== v('eo-new2')) return render(mode, 'The two new passwords do not match');
          busy(); try { await api('/api/password', { oldKey: cur ? await keyOf(me.name, cur) : undefined, newKey: await keyOf(me.name, p) }, me.token); me.pwFree = false; flash = 'Password set. Your other devices are signed out.'; render('acct'); } catch (x) { flash = ''; fail(x); }
        } else {
          busy(); try { const j = await api('/api/recovery', { key: await keyOf(me.name, cur) }, me.token); me.hasRec = true; flash = ''; pendingCode = { j: { recovery: j.recovery }, onlyCode: true }; render('code'); } catch (x) { fail(x); }
        }
        return;
      }
      if (a === 'back') { flash = ''; over = false; const el = document.getElementById('eo-line'); if (el) el.style.display = ''; return render(); }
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
    box.onkeydown = e => { if (e.key === 'Escape' && over) { over = false; return render(); } if (e.key === 'Enter') box.querySelector('button.go')?.click(); };
  }
  /* the secret leaves the address bar at once, before anything else can read or share it */
  const dlBack = (/^#eo-dl=([0-9a-f]+)$/.exec(location.hash) || [])[1];
  if (dlBack) history.replaceState(null, '', location.pathname + location.search);
  addEventListener('DOMContentLoaded', () => {
    render(); if (dlBack) dcReturn(dlBack);
    api('/api/signin/options').then(o => { const n = { discord: !!o.discord, google: !!o.google }, ch = n.google !== ways.google || n.discord !== ways.discord; ways = n; ls.setItem('eo-ways', JSON.stringify(n)); const f = box => [...box.querySelectorAll('input')].some(i => i.type !== 'checkbox' && i.value); if (ch && !f(panel())) render(mode); }).catch(() => { });
    // only show the panel on the title screen (and always until the player chooses online or offline)
    setInterval(() => panel(), 500);
    const play = document.querySelector('[data-a="play"]');
    if (play) play.addEventListener('click', e => {
      /* a new visitor plays straight away as a guest (the same as Play offline): the account is offered later, in the game
         (features/guestsave.js reminds them), and the first sign-in only brings this progress along into an account with no heroes */
      /* someone who has signed in on this device before is asked to sign in instead, so their heroes never seem to be gone */
      if (!ls.getItem(ACT) && !accounts().length) { realSet.call(ls, ACT, 'offline'); active = 'offline'; try { render(mode); } catch (x) { } }
      const why = !ls.getItem(ACT) ? 'Sign in to see your heroes, or choose Play offline' : me && !srv ? `Pick a ${WORD} first` : me && line ? `${srvName(srv)} is full. You are #${line.pos|0} in line.` : '';
      if (!why) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (me && line) { const el = document.getElementById('eo-line'); if (el) el.style.display = ''; return; }
      render(mode, why);
      const er = panel().querySelector('.err'); if (er) try { er.scrollIntoView({ block: 'nearest' }); } catch (x) { }   // sideways phones: the card scrolls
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
  window.eoAccount = { server: SERVER,
    signIn: () => { over = !!me || active === 'offline'; flash = ''; render(me ? 'acct' : null); },   // Settings > Account
    remove: () => { if (!me) return; over = true; flash = ''; render('del'); },   // Menu > Safety > Delete account
    /* the game's own Discord link (features/discord.js, data-a dclink) says here how it went */
    discord: n => { if (!me) return; me.discord = n || false; if (mode === 'acct' && ![...panel().querySelectorAll('input')].some(i => i.value)) render('acct'); },
    ways: () => ({ ...ways, name: me ? me.name : null, linked: me ? { google: me.google || null, discord: me.discord || null } : {} }),
    signOut, switchTo, accounts: () => accounts().map(a => ({ uid: a.uid, name: a.name })), current: () => me && { uid: me.uid, name: me.name, helper: me.helper || null, server: srv, serverName: srvName(srv) }, servers: () => LIST, pickServer: sid => me && pickServer(sid),
    call: (path, body) => me ? api(path, body || null, me.token) : Promise.reject(new Error('Sign in to an online account first')),
    crash: reports => api('/api/crash', { reports }, me && me.token),   // web/crash.js sends through here so reports carry who it was
    keyOf,
    admin: body => me && me.role === 'owner' ? api('/api/servers/admin', body || null, me.token) : Promise.reject(new Error('Owner only')) };
})();
