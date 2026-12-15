// Motion checks: tap feedback < 0.4 s, flick-close sheets, button-to-spinner. Runs with reduced motion off and on.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const srv = spawn('npx', ['vite', '--port', '4318', '--strictPort'], { shell: true, stdio: 'ignore' });
for (let i = 0; i < 60; i++) { try { await fetch('http://localhost:4318/'); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
const base = 'http://localhost:4318/';
const browser = await chromium.launch({ channel: 'msedge', args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = {}; let fail = 0;
const check = (mode, name, ok, info) => { (results[mode] ||= []).push(`${ok ? 'PASS' : 'FAIL'} ${name}${info !== undefined ? ' ' + JSON.stringify(info) : ''}`); if (!ok) fail++; };

for (const mode of ['no-preference', 'reduce']) {
  const ctx = await browser.newContext({ reducedMotion: mode, viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  // Record every animation that starts (CSS or Web Animations) so short ones can't slip past.
  await page.addInitScript(() => {
    window.__anims = []; const orig = Element.prototype.animate;
    Element.prototype.animate = function (k, o) { const a = orig.call(this, k, o); window.__anims.push({ cls: this.className, dur: typeof o === 'number' ? o : o?.duration, frames: JSON.stringify(k) }); return a; };
    window.__cls = []; new MutationObserver((ms) => ms.forEach((m) => m.target.id === 'enter' && window.__cls.push(m.target.className))).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.goto(base + '?emu');
  check(mode, 'reduced-motion media matches', (await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)) === (mode === 'reduce'));
  // 1. Start button begins as a spinner while the headset check runs, then morphs back.
  check(mode, 'start button was a spinner while checking', (await (await page.request.get(base)).text()).includes('id="enter" class="loading"'));
  await page.waitForFunction(() => document.getElementById('enter').textContent !== 'Checking headset…');
  await sleep(400);
  check(mode, 'start button back to full size', await page.evaluate(() => !document.getElementById('enter').classList.contains('loading') && document.getElementById('enter').offsetWidth > 100));

  // 2. Tap feedback: press shows within 0.4 s.
  const t = await page.evaluate(() => new Promise((res) => {
    const b = document.querySelector('.nmchip'); const t0 = performance.now();
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    requestAnimationFrame(() => res({ ms: performance.now() - t0, cls: b.className })); setTimeout(() => window.__pressT = getComputedStyle(b).transform, 120);
  }));
  await sleep(200); t.transformAt120ms = await page.evaluate(() => window.__pressT);
  check(mode, 'tap shows a press within 0.4 s', t.cls.includes('tap') && t.ms < 400 && t.transformAt120ms !== 'matrix(1, 0, 0, 1, 0, 0)', t);
  await page.evaluate(() => dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 })));
  await sleep(150);
  const pressScale = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--press').trim());
  check(mode, 'press scale is the right strength', pressScale === (mode === 'reduce' ? '.97' : '.93'), pressScale);
  // Disabled room buttons still answer a tap.
  const before = (await page.evaluate(() => window.__anims.length));
  await page.dispatchEvent('.room', 'pointerdown');
  check(mode, 'disabled button nudges', (await page.evaluate(() => window.__anims.length)) > before);

  // 3. Sheet: add first player (form closes with a flick), open Add, Cancel flicks it away.
  await page.click('.nmchip[data-name="Jaden"]');
  await sleep(30);
  const flick = await page.evaluate(() => window.__anims.filter((a) => a.cls.includes('addform') && a.frames.includes('translateY') && a.frames.includes('rotate')).pop());
  check(mode, 'add sheet closes with a flick, not a fade', !!flick, flick);
  await page.waitForSelector('.addform', { state: 'detached', timeout: 2000 });
  check(mode, 'player added', (await page.$$('.player[data-player]')).length === 1);
  await page.click('[data-add]'); await sleep(50);
  check(mode, 'sheet slides in', await page.evaluate(() => window.__anims.some((a) => a.cls === 'addform' && a.frames.includes('scale(.98)'))));
  await page.click('.addform .cancel');
  const t0 = Date.now(); await page.waitForSelector('.addform', { state: 'detached', timeout: 2000 });
  check(mode, 'cancel flick finishes fast', Date.now() - t0 < 600, Date.now() - t0);

  // 4. Drag the sheet down fast: it flicks closed. Short drag: springs back.
  await page.click('[data-add]'); await sleep(300);
  const box = await (await page.$('.addform .step')).boundingBox();
  await page.mouse.move(box.x + 20, box.y + 5); await page.mouse.down(); await page.mouse.move(box.x + 20, box.y + 30, { steps: 3 }); await page.mouse.up();
  await sleep(400);
  check(mode, 'short slow drag springs back', !!(await page.$('.addform')));
  await page.mouse.move(box.x + 20, box.y + 5); await page.mouse.down(); await page.mouse.move(box.x + 20, box.y + 140, { steps: 4 }); await page.mouse.up();
  await page.waitForSelector('.addform', { state: 'detached', timeout: 2000 }).then(() => check(mode, 'swipe down flicks sheet closed', true), () => check(mode, 'swipe down flicks sheet closed', false));
  check(mode, 'no player added by the drag', (await page.$$('.player[data-player]')).length === 1);

  // 5. Remove uses an in-app sheet that flicks away.
  await page.click('[data-remove]'); await sleep(50);
  check(mode, 'remove confirm sheet opens', !!(await page.$('.confirm')));
  await page.click('[data-keep]'); await page.waitForSelector('.confirm', { state: 'detached', timeout: 2000 });
  check(mode, 'keep closes it, player stays', (await page.$$('.player[data-player]')).length === 1);
  await page.click('[data-remove]'); await page.click('[data-confirm-remove]'); await page.waitForSelector('.confirm', { state: 'detached', timeout: 2000 });
  check(mode, 'remove removes', (await page.$$('.player[data-player]')).length === 0);
  await page.click('.nmchip[data-name="Jaden"]'); await page.waitForSelector('.addform', { state: 'detached' });

  // 6. Enter button morphs into a spinner while the session starts (emulated Quest).
  await page.goto(base + '?emu&planes'); await page.waitForFunction(() => !document.getElementById('enter').disabled, null, { timeout: 20000 });
  await page.evaluate(() => { window.__cls = []; });
  await page.click('#enter');
  await page.waitForFunction(() => window.glow.state() !== 'idle', null, { timeout: 15000 });
  check(mode, 'Start morphs into spinner on tap', (await page.evaluate(() => window.__cls)).some((c) => c.includes('loading')));

  // 7. Preview link morphs into a spinner, spinner spins, then the page loads.
  await page.goto(base + '?emu'); await page.waitForFunction(() => document.getElementById('enter').textContent !== 'Checking headset…');
  const nav = page.waitForURL(/\?sim/);
  await page.click('a.btn');
  await sleep(mode === 'reduce' ? 150 : 290);
  const spin = await page.evaluate(() => { const a = document.querySelector('a.btn'); const s = getComputedStyle(a, '::after'); return { loading: a.classList.contains('loading'), width: a.getBoundingClientRect().width, anim: s.animationName, dur: s.animationDuration }; });
  check(mode, 'Preview button is a spinning circle', spin.loading && spin.width < 70 && spin.anim === 'spin' && spin.dur !== '0s', spin);
  await nav;
  check(mode, 'Preview opens', page.url().includes('sim'));
  // 8. Preview HUD buttons and floor taps respond.
  await page.waitForFunction(() => window.glow?.cov);
  await page.dispatchEvent('[data-sim="restart"]', 'pointerdown');
  check(mode, 'HUD button press', await page.evaluate(() => document.querySelector('[data-sim="restart"]').classList.contains('tap')));
  check(mode, 'no page errors', errs.length === 0, errs);
  await ctx.close();
}
console.log(JSON.stringify(results, null, 1));
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
await browser.close(); spawn('taskkill', ['/PID', String(srv.pid), '/T', '/F'], { stdio: 'ignore' }).on('exit', () => process.exit(fail ? 1 : 0)); 
