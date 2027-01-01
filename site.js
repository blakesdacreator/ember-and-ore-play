/* Ember & Ore website: menu, before/after sliders, picture viewer, video */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* phone menu */
  const menu = $('.menu'), nav = $('.nav');
  if (menu && nav) {
    menu.addEventListener('click', () => { const o = nav.classList.toggle('open'); menu.setAttribute('aria-expanded', o); });
    $$('a', nav).forEach(a => a.addEventListener('click', () => { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); }));
  }

  /* before / after: drag, tap or use the arrow keys (the range input does the work) */
  window.EOba = root => $$('.ba', root || document).forEach(ba => {
    const r = $('input', ba); if (!r || ba.dataset.ok) return; ba.dataset.ok = 1;
    const set = () => ba.style.setProperty('--x', r.value + '%');
    r.addEventListener('input', set); set();
  });
  window.EOba();

  /* picture viewer for galleries */
  const lb = $('#lb');
  if (lb) {
    const img = $('img', lb), cap = $('p', lb); let list = [], i = 0, back = null;
    const show = k => { i = (k + list.length) % list.length; const b = list[i]; img.src = b.dataset.full; img.alt = $('img', b).alt; cap.textContent = b.dataset.cap || ''; };
    const close = () => { lb.classList.remove('on'); document.body.style.overflow = ''; if (back) back.focus(); };
    window.EOgal = root => $$('.gal button', root || document).forEach(b => {
      if (b.dataset.ok) return; b.dataset.ok = 1;
      b.addEventListener('click', () => { list = $$('button', b.closest('.gal')); back = b; show(list.indexOf(b)); lb.classList.add('on'); document.body.style.overflow = 'hidden'; $('.x', lb).focus(); });
    });
    window.EOgal();
    $('.x', lb).addEventListener('click', close);
    $('.pv', lb).addEventListener('click', () => show(i - 1));
    $('.nx', lb).addEventListener('click', () => show(i + 1));
    lb.addEventListener('click', e => { if (e.target === lb) close(); });
    addEventListener('keydown', e => { if (!lb.classList.contains('on')) return; if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); });
    let sx = null;
    lb.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1)); sx = null; });
  }

  /* video: nothing downloads until it is near the screen (or tapped on a data-saver connection) */
  const v = $('#vid');
  if (v) {
    const talk = v.dataset.talk != null; /* somebody speaks: it waits for a press, then plays once with sound */
    const saver = navigator.connection && navigator.connection.saveData;
    const start = auto => {
      if ($('video', v)) return;
      const e = document.createElement('video');
      e.src = v.dataset.src; e.poster = v.dataset.poster; e.muted = e.loop = !talk; e.playsInline = true; e.setAttribute('playsinline', ''); e.preload = 'auto';
      if (!auto) e.controls = true;
      v.textContent = ''; v.appendChild(e); e.play().catch(() => { e.controls = true; });
    };
    $('.play', v).addEventListener('click', () => start(false));
    if (!talk && !saver && !calm && 'IntersectionObserver' in window) {
      const o = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { o.disconnect(); start(true); } }, { rootMargin: '200px' });
      addEventListener('load', () => o.observe(v));
    }
  }
})();
