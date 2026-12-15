// Motion polish: tap feedback, flick-close sheets, buttons that morph into their own spinner.
// Reduced motion never turns these off: it plays a shorter, smaller version of the same animation.
const mq = matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => mq.matches;

// ---------- tap feedback (visible on pointerdown, well under 0.4 s) ----------
const TAPPABLE = 'button, a.btn, [role="radio"]';
addEventListener('pointerdown', (e) => {
  const el = e.target.closest?.(TAPPABLE); if (!el) return;
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') { nudge(el); return; }
  el.classList.add('tap');
  const up = () => { el.classList.remove('tap'); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true); };
  addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  // Quick taps release before the press shows; keep it on screen for at least ~90 ms.
  el.dataset.tapAt = performance.now();
}, true);
// Keyboard and controller-select presses get the same pulse.
addEventListener('click', (e) => {
  const el = e.target.closest?.(TAPPABLE); if (!el || el.disabled) return;
  if (performance.now() - (+el.dataset.tapAt || 0) < 400) return;
  el.animate([{ transform: 'scale(1)' }, { transform: `scale(${reduced() ? 0.97 : 0.93})` }, { transform: 'scale(1)' }], { duration: reduced() ? 140 : 200, easing: 'ease-out' });
}, true);

// A disabled control still answers: a small "not yet" shake.
export function nudge(el) {
  const d = reduced() ? 3 : 7;
  el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(-${d}px)` }, { transform: `translateX(${d}px)` }, { transform: 'translateX(0)' }],
    { duration: reduced() ? 160 : 260, easing: 'ease-out' });
}

// ---------- sheets ----------
export function sheetIn(el) {
  el.animate([{ opacity: 0, transform: `translateY(${reduced() ? 6 : 18}px) scale(.98)` }, { opacity: 1, transform: 'none' }],
    { duration: reduced() ? 140 : 240, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
}
// Throw the sheet down and away (accelerating, slight tilt), then call done.
export function flickClose(el, done, fromY = 0) {
  el.style.pointerEvents = 'none';
  const r = reduced(), dy = fromY + (r ? 18 : 90), rot = r ? 1 : 4;
  const a = el.animate([{ transform: `translateY(${fromY}px)`, opacity: 1 }, { transform: `translateY(${dy}px) rotate(${rot}deg)`, opacity: 0 }],
    { duration: r ? 150 : 240, easing: 'cubic-bezier(.55,0,.9,.45)', fill: 'forwards' });
  a.onfinish = done;
}
// Drag a sheet down and let go fast or far to flick it closed; otherwise it springs back.
export function makeFlickable(el, onClose) {
  let id = null, y0 = 0, t0 = 0, dy = 0, moved = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input')) return;
    id = e.pointerId; y0 = e.clientY; t0 = performance.now(); dy = 0; moved = false;
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    dy = Math.max(0, e.clientY - y0);
    if (!moved && dy > 8) { moved = true; el.setPointerCapture?.(id); }
    if (moved) el.style.transform = `translateY(${dy}px) rotate(${dy / 60}deg)`;
  });
  const end = (e) => {
    if (e.pointerId !== id) return; id = null;
    if (!moved) return;
    el.addEventListener('click', (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
    const v = dy / Math.max(1, performance.now() - t0);
    if (dy > 70 || v > 0.6) { el.style.transform = ''; flickClose(el, onClose, dy); return; }
    const from = el.style.transform; el.style.transform = '';
    el.animate([{ transform: from }, { transform: 'none' }], { duration: reduced() ? 120 : 260, easing: 'cubic-bezier(.2,.9,.3,1.3)' });
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

// ---------- button to spinner ----------
export function startLoading(btn) {
  if (btn.classList.contains('loading')) return;
  btn.style.width = btn.offsetWidth + 'px'; void btn.offsetWidth;
  btn.classList.add('loading'); btn.setAttribute('aria-busy', 'true');
  btn.style.width = '';
}
export function stopLoading(btn) {
  if (!btn.classList.contains('loading')) return;
  const from = btn.offsetWidth;
  btn.classList.remove('loading'); btn.removeAttribute('aria-busy');
  const to = btn.offsetWidth;
  btn.animate([{ width: from + 'px' }, { width: to + 'px' }], { duration: reduced() ? 140 : 280, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
}
// Links that load a page morph into a spinner until the next page takes over.
export function spinOnNavigate(a) {
  a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    startLoading(a);
    if (e.defaultPrevented) return;
    e.preventDefault(); const href = a.href;
    setTimeout(() => { location.href = href; }, reduced() ? 170 : 310); // let the morph finish before the page swaps
  });
  addEventListener('pageshow', (e) => { if (e.persisted) { a.classList.remove('loading'); a.removeAttribute('aria-busy'); } });
}
