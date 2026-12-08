export class Sfx {
  start() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext;
    if (C) this.ctx = new C();
  }
  tone(freq, at, len, vol = 0.15, type = 'sine') {
    const { ctx } = this; if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + len + 0.05);
  }
  pop() { if (this.ctx) this.tone(900 + Math.random() * 500, this.ctx.currentTime, 0.12, 0.06, 'triangle'); }
  chime() { if (!this.ctx) return; const t = this.ctx.currentTime; [660, 880, 1320].forEach((f, i) => this.tone(f, t + i * 0.11, 0.5)); }
  fanfare() { if (!this.ctx) return; const t = this.ctx.currentTime; [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, t + i * 0.13, 0.7, 0.18)); }
  speak(text) {
    if (!('speechSynthesis' in window)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.pitch = 1.6; u.rate = 1.05; speechSynthesis.speak(u); } catch {}
  }
}
