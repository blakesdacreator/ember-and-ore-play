/* Ember & Ore wiki: the search box. The list of all articles loads when somebody starts to search. */
(() => {
  let IX = null, C = {}, load = null;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const wkIndex = () => IX;

const wkNorm=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
/* "how do i get mounts" searches for "mounts" */
const WKSTOP=new Set('a an the to of in on is are am i my me do does did how what where when why who which can cant cannot you your it for and or with get got find be there'.split(' '));
const wkStem=w=>w.length>4&&w.endsWith('ies')?w.slice(0,-3)+'y':w.length>3&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w;
/* one letter wrong, missing, extra or swapped */
function wkNear(a,b){if(Math.abs(a.length-b.length)>1||a[0]!==b[0])return false;let i=0;while(i<a.length&&a[i]===b[i])i++;const s=(x,y)=>a.slice(i+x)===b.slice(i+y);return s(1,1)||s(1,0)||s(0,1)||(a[i]===b[i+1]&&a[i+1]===b[i]&&s(2,2))}
function wkFind(q,max=40){const nq=wkNorm(q);if(!nq)return[];let W=nq.split(' ');const w2=W.filter(w=>!WKSTOP.has(w));if(w2.length)W=w2;W=W.map(wkStem);const ix=wkIndex(),pq=W.join(' ');
 /* the start of a word counts more the more of the word it is: "bar" is most of "bars" and little of "barony" */
 const pre=(T,w,lo,add)=>lo+add*Math.max(0,...T.filter(x=>x.startsWith(w)).map(x=>w.length/x.length));
 const run=fz=>{const out=[];for(const e of ix){let s=0,ok=1;const tw=e.t.split(' ');for(const w of W){const sw=x=>(' '+x).includes(' '+w);let p=0;
    if(tw.some(x=>wkStem(x)===w))p=60;else if(e.k.split(' ').some(x=>wkStem(x)===w))p=34;else if(sw(e.t))p=pre(tw,w,18,24);else if(w.length>2&&e.t.includes(w))p=26;else if(sw(e.k))p=pre(e.k.split(' '),w,8,14);else if(sw(e.d))p=14;else if(sw(e.b))p=6;
    else if(fz&&w.length>3&&(tw.some(x=>wkNear(wkStem(x),w))||e.k.split(' ').some(x=>wkNear(wkStem(x),w))))p=10;
    if(!p){ok=0;break}s+=p}
   if(!ok)continue;const st=tw.map(wkStem).join(' ');if(e.t===nq||st===pq)s+=80;else if(st.startsWith(pq))s+=25;s-=Math.min(12,tw.length*2);if(!e.a.auto)s+=16;if(e.a.min)s-=14;out.push([s,e.a])}
  return out.sort((a,b)=>b[0]-a[0]||a[1].t.length-b[1].t.length)};
 let r=run(0);if(!r.length)r=run(1);return r.slice(0,max).map(x=>x[1])}

  const q = document.getElementById('wq'), r = document.getElementById('wr'); if (!q) return;
  const get = () => load || (load = fetch('/wiki/search.json').then(x => { if (!x.ok) throw 0; return x.json(); }).then(d => {
    C = d.c; IX = d.a.map(([t, dd, k, c, u, f, b]) => ({ a: { t, d: dd, c, u, auto: f & 1, min: f & 2 }, t: wkNorm(t), k: wkNorm(k), d: wkNorm(dd), b: wkNorm(b) }));
  }).catch(() => { load = null; }));
  let L = [], at = -1;
  const draw = () => {
    const v = q.value.trim(); if (!v) { r.hidden = true; r.innerHTML = ''; return; }
    if (!IX) { r.hidden = false; r.innerHTML = '<p>Searching…</p>'; get().then(() => IX ? draw() : (r.innerHTML = '<p>The search did not load. Check your connection and try again.</p>')); return; }
    L = wkFind(v, 30); at = -1; r.hidden = false;
    r.innerHTML = L.length ? L.map(a => `<a href="/wiki/${esc(a.u)}"><b>${esc(a.t)}</b><small><i>${esc(C[a.c] || '')}</i> ${esc(a.d)}</small></a>`).join('') : `<p>Nothing found for "${esc(v)}". Try one word, such as "mount" or "bags".</p>`;
  };
  const mark = n => { const A = r.querySelectorAll('a'); if (!A.length) return; at = (n + A.length) % A.length; A.forEach((x, i) => x.classList.toggle('on', i === at)); A[at].scrollIntoView({ block: 'nearest' }); };
  q.addEventListener('focus', get, { once: true });
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { e.preventDefault(); mark(at + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); mark(at - 1); } else if (e.key === 'Escape') { q.value = ''; draw(); } });
  q.form.addEventListener('submit', e => { e.preventDefault(); const a = L[at < 0 ? 0 : at]; if (a) { r.hidden = true; location.href = '/wiki/' + a.u; } });
  r.addEventListener('click', e => { if (e.target.closest('a')) r.hidden = true; });
  document.addEventListener('click', e => { if (!e.target.closest('.find')) r.hidden = true; });
  q.addEventListener('focus', () => { if (q.value && r.innerHTML) r.hidden = false; });
  const p = new URLSearchParams(location.search).get('q'); if (p) { q.value = p; draw(); }
})();
