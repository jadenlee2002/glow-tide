// Rooms as missions, with a saved personal best for each one (stays on this headset).
export const ROOMS = [
  { id: 'living', name: 'Living room', icon: '🛋️' },
  { id: 'kitchen', name: 'Kitchen', icon: '🍳' },
  { id: 'bedroom', name: 'Bedroom', icon: '🛏️' },
  { id: 'hall', name: 'Hallway', icon: '🚪' },
];
const KEY = 'glowtide.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };

export function currentRoom() { const d = load(); return ROOMS.find((r) => r.id === d.room) || ROOMS[0]; }
export function pickRoom(id) { const d = load(); d.room = id; save(d); }
export function bestFor(id) { return load().best?.[id] || null; }

// Better = more stars, then higher %, then faster. Returns true when this run is a new best.
export function record(id, { stars, pct, secs }) {
  const d = load(); d.best ||= {};
  const b = d.best[id];
  const better = !b || stars > b.stars || (stars === b.stars && (pct > b.pct || (pct === b.pct && secs < b.secs)));
  if (better) { d.best[id] = { stars, pct, secs, at: Date.now() }; save(d); }
  return better;
}

export function fmtSecs(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

// Room picker on the start card.
export function renderPicker(el, onPick) {
  const cur = currentRoom().id;
  el.innerHTML = '';
  for (const r of ROOMS) {
    const b = bestFor(r.id);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'room'; btn.dataset.room = r.id;
    btn.setAttribute('role', 'radio'); btn.setAttribute('aria-checked', String(r.id === cur));
    btn.innerHTML = `<span class="ic" aria-hidden="true">${r.icon}</span><span class="nm">${r.name}</span>` +
      `<span class="st" aria-label="${b ? `${b.stars} of 3 stars` : 'not played yet'}">${b ? '★'.repeat(b.stars) + '☆'.repeat(3 - b.stars) : 'New'}</span>` +
      `<span class="bt">${b ? `${b.pct}% · ${fmtSecs(b.secs)}` : '&nbsp;'}</span>`;
    btn.onclick = () => { pickRoom(r.id); renderPicker(el, onPick); onPick?.(r); };
    el.appendChild(btn);
  }
}
