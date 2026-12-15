// Players and room missions. Each player keeps a personal best per room (saved on this headset only).
export const ROOMS = [
  { id: 'living', name: 'Living room', icon: '🛋️' },
  { id: 'kitchen', name: 'Kitchen', icon: '🍳' },
  { id: 'bedroom', name: 'Bedroom', icon: '🛏️' },
  { id: 'hall', name: 'Hallway', icon: '🚪' },
];
export const CREATURES = ['🐙', '🐢', '🦀', '🐠', '🐬', '🦑', '🐳', '🦭'];
export const MAX_PLAYERS = 6;
// Tap-to-add names, so nobody needs the headset keyboard. "Other name…" still allows typing.
export const PRESET_NAMES = ['Jaden', 'Mom', 'Dad', 'Grandma', 'Grandpa', 'Sister', 'Brother', 'Guest'];

import { flickClose, makeFlickable, sheetIn } from './motion.js';

const KEY = 'glowtide.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };

// ---------- players ----------
export function players() { return load().players || []; }
export function currentPlayer() { const d = load(), ps = d.players || []; return ps.find((p) => p.id === d.player) || ps[0] || null; }
export function pickPlayer(id) { const d = load(); d.player = id; save(d); }
export function addPlayer(name, icon) {
  const d = load(); d.players ||= [];
  name = String(name || '').trim().slice(0, 14);
  if (!name) return { error: 'Type a name first.' };
  if (d.players.length >= MAX_PLAYERS) return { error: `Up to ${MAX_PLAYERS} players.` };
  const dup = d.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (dup) return { error: `${dup.name} is already here.` };
  const p = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, icon: icon || CREATURES[d.players.length % CREATURES.length] };
  d.players.push(p); d.player = p.id;
  d.bests ||= {};
  // Bests saved before players existed go to the first player.
  if (d.best && d.players.length === 1) { d.bests[p.id] = d.best; delete d.best; }
  save(d);
  return { player: p };
}
export function removePlayer(id) {
  const d = load();
  d.players = (d.players || []).filter((p) => p.id !== id);
  if (d.bests) delete d.bests[id];
  if (d.player === id) d.player = d.players[0]?.id;
  save(d);
}
export function nextCreature() {
  const used = new Set(players().map((p) => p.icon));
  return CREATURES.find((c) => !used.has(c)) || CREATURES[0];
}

// ---------- rooms ----------
export function currentRoom() { const d = load(); return ROOMS.find((r) => r.id === d.room) || ROOMS[0]; }
export function pickRoom(id) { const d = load(); d.room = id; save(d); }
export function bestFor(roomId, playerId = currentPlayer()?.id) { return (playerId && load().bests?.[playerId]?.[roomId]) || null; }

// Better = more stars, then higher %, then faster. Returns true when this run is a new best for this player.
export function record(roomId, { stars, pct, secs }, playerId = currentPlayer()?.id) {
  if (!playerId) return false;
  const d = load(); d.bests ||= {}; d.bests[playerId] ||= {};
  const b = d.bests[playerId][roomId];
  const better = !b || stars > b.stars || (stars === b.stars && (pct > b.pct || (pct === b.pct && secs < b.secs)));
  if (better) { d.bests[playerId][roomId] = { stars, pct, secs, at: Date.now() }; save(d); }
  return better;
}

export function fmtSecs(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const totalStars = (pid) => Object.values(load().bests?.[pid] || {}).reduce((s, b) => s + b.stars, 0);

// ---------- start card ----------
// "Who's cleaning?" row: one chip per player plus an Add chip that opens a small form.
export function renderPlayers(el, onChange) {
  const ps = players(), cur = currentPlayer();
  el.innerHTML = '';
  const row = document.createElement('div'); row.className = 'players'; row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', "Who's cleaning");
  for (const p of ps) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'player'; b.dataset.player = p.id;
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(p.id === cur?.id));
    b.innerHTML = `<span class="av" aria-hidden="true">${p.icon}</span><span class="nm">${esc(p.name)}</span><span class="tot">★ ${totalStars(p.id)}</span>`;
    b.onclick = () => { pickPlayer(p.id); renderPlayers(el, onChange); onChange?.(); };
    row.appendChild(b);
  }
  const formOpen = ps.length === 0 || el.dataset.adding === '1';
  if (ps.length < MAX_PLAYERS && !formOpen) {
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'player add'; add.dataset.add = '1';
    add.innerHTML = '<span class="av" aria-hidden="true">＋</span><span class="nm">Add</span><span class="tot">&nbsp;</span>';
    add.onclick = () => { el.dataset.adding = '1'; delete el.dataset.typing; renderPlayers(el, onChange); };
    row.appendChild(add);
  }
  if (ps.length) el.appendChild(row);

  if (formOpen) {
    let icon = nextCreature();
    const typing = el.dataset.typing === '1';
    const taken = new Set(ps.map((p) => p.name.toLowerCase()));
    const names = PRESET_NAMES.filter((n) => !taken.has(n.toLowerCase()));
    const f = document.createElement('form'); f.className = 'addform';
    const close = (after) => flickClose(f, () => { delete el.dataset.adding; delete el.dataset.typing; renderPlayers(el, onChange); after?.(); });
    f.innerHTML = `${ps.length ? '' : '<p class="hint">Add everyone who cleans. Each player gets their own stars.</p>'}
      <p class="step">Pick a sea buddy</p>
      <div class="pick" role="radiogroup" aria-label="Pick a sea buddy">${CREATURES.map((c) => `<button type="button" class="cr" role="radio" aria-checked="${c === icon}" data-cr="${c}">${c}</button>`).join('')}</div>
      <p class="step">${typing ? 'Type a name' : 'Tap a name to add them'}</p>
      ${typing
        ? `<div class="namerow"><input name="nm" maxlength="14" placeholder="Name" autocomplete="off" aria-label="Player name" />
           <button type="submit" class="ok">Add</button></div>`
        : `<div class="names">${names.map((n) => `<button type="button" class="nmchip" data-name="${esc(n)}"><span aria-hidden="true">${icon}</span>${esc(n)}</button>`).join('')}</div>`}
      <p class="err" aria-live="polite"></p>
      <div class="formfoot">${typing ? '<button type="button" class="linkbtn" data-presets>Back to names</button>' : '<button type="button" class="linkbtn" data-type>Other name…</button>'}${ps.length ? '<button type="button" class="linkbtn cancel">Cancel</button>' : ''}</div>`;
    const tryAdd = (name) => {
      const r = addPlayer(name, icon);
      if (r.error) { f.querySelector('.err').textContent = r.error; return; }
      close(onChange);
    };
    f.querySelectorAll('.cr').forEach((c) => { c.onclick = () => {
      icon = c.dataset.cr;
      f.querySelectorAll('.cr').forEach((o) => o.setAttribute('aria-checked', String(o === c)));
      f.querySelectorAll('.nmchip > span').forEach((s) => { s.textContent = icon; });
    }; });
    f.querySelectorAll('.nmchip').forEach((b) => { b.onclick = () => tryAdd(b.dataset.name); });
    f.querySelector('[data-type]')?.addEventListener('click', () => { el.dataset.typing = '1'; renderPlayers(el, onChange); el.querySelector('input')?.focus(); });
    f.querySelector('[data-presets]')?.addEventListener('click', () => { delete el.dataset.typing; renderPlayers(el, onChange); });
    f.querySelector('.cancel')?.addEventListener('click', () => close());
    f.onsubmit = (e) => { e.preventDefault(); if (typing) tryAdd(f.nm.value); };
    el.appendChild(f);
    if (ps.length) makeFlickable(f, () => { delete el.dataset.adding; delete el.dataset.typing; renderPlayers(el, onChange); });
    if (!el.dataset.shown) sheetIn(f); // only animate in when the sheet first opens, not on re-renders inside it
    el.dataset.shown = '1';
  } else if (el.dataset.removing === cur?.id) {
    // In-app confirm sheet (the browser's confirm box can't animate or be flicked away).
    const f = document.createElement('div'); f.className = 'addform confirm'; f.setAttribute('role', 'dialog'); f.setAttribute('aria-label', `Remove ${cur.name}`);
    f.innerHTML = `<p>Remove ${esc(cur.name)} and their stars?</p><div class="formfoot"><button type="button" class="danger" data-confirm-remove>Remove</button><button type="button" class="alt keep" data-keep>Keep</button></div>`;
    const close = (after) => flickClose(f, () => { delete el.dataset.removing; delete el.dataset.shown; renderPlayers(el, onChange); after?.(); });
    f.querySelector('[data-keep]').onclick = () => close();
    f.querySelector('[data-confirm-remove]').onclick = () => { removePlayer(cur.id); close(onChange); };
    el.appendChild(f); makeFlickable(f, () => { delete el.dataset.removing; delete el.dataset.shown; renderPlayers(el, onChange); });
    sheetIn(f);
  } else if (cur) {
    delete el.dataset.shown; delete el.dataset.removing;
    const rm = document.createElement('button');
    rm.type = 'button'; rm.className = 'linkbtn'; rm.dataset.remove = cur.id;
    rm.textContent = `Remove ${cur.name}`;
    rm.onclick = () => { el.dataset.removing = cur.id; renderPlayers(el, onChange); };
    el.appendChild(rm);
  }
}

// Room picker: shows the current player's bests.
export function renderPicker(el, onPick) {
  const cur = currentRoom().id, who = currentPlayer();
  el.innerHTML = '';
  for (const r of ROOMS) {
    const b = bestFor(r.id);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'room'; btn.dataset.room = r.id;
    btn.setAttribute('role', 'radio'); btn.setAttribute('aria-checked', String(r.id === cur));
    btn.innerHTML = `<span class="ic" aria-hidden="true">${r.icon}</span><span class="nm">${r.name}</span>` +
      `<span class="st" aria-label="${b ? `${b.stars} of 3 stars` : 'not played yet'}">${b ? '★'.repeat(b.stars) + '☆'.repeat(3 - b.stars) : 'New'}</span>` +
      `<span class="bt">${b ? `${b.pct}% · ${fmtSecs(b.secs)}` : '&nbsp;'}</span>`;
    btn.disabled = !who;
    btn.onclick = () => { pickRoom(r.id); renderPicker(el, onPick); onPick?.(r); };
    el.appendChild(btn);
  }
}
