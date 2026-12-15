import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const srv = spawn('npx', ['vite', '--port', '4317', '--strictPort'], { shell: true, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const base = 'http://localhost:4317/';
const browser = await chromium.launch({ channel: 'msedge', args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {};
try {
  const best = () => page.evaluate(() => JSON.parse(localStorage.getItem('glowtide.v1')));
  const startCard = () => page.evaluate(() => ({ enter: document.getElementById('enter').textContent, disabled: document.getElementById('enter').disabled,
    players: [...document.querySelectorAll('.player[data-player]')].map((b) => b.querySelector('.nm').textContent + ':' + b.getAttribute('aria-checked')),
    rooms: [...document.querySelectorAll('.room')].map((b) => b.dataset.room + ':' + b.querySelector('.st').textContent), form: !!document.querySelector('.addform') }));
  const run = async () => { await page.goto(base + '?sim&auto'); await page.waitForFunction(() => window.glow?.result, null, { timeout: 60000 }); return page.evaluate(() => window.glow.result); };

  // 0. Old save (before players) moves to the first player added.
  await page.goto(base + '?emu');
  await page.evaluate(() => localStorage.setItem('glowtide.v1', JSON.stringify({ room: 'hall', best: { hall: { stars: 1, pct: 60, secs: 90, at: 1 } } })));
  await page.reload(); await page.waitForFunction(() => document.getElementById('enter').textContent !== 'Checking headset…');
  out.fresh = await startCard();
  await page.screenshot({ path: 'shots/start-empty.png' });
  out.freshForm = await page.evaluate(() => ({ input: !!document.querySelector('.addform input'), names: [...document.querySelectorAll('.nmchip')].map((b) => b.textContent) }));
  await page.click('.nmchip[data-name="Jaden"]'); await page.waitForSelector('.addform', { state: 'detached' });
  out.afterAdd = await startCard();
  out.migrated = await best();
  // Add a second player through the Add chip, duplicate name rejected.
  await page.click('[data-add]');
  out.secondNames = await page.evaluate(() => [...document.querySelectorAll('.nmchip')].map((b) => b.dataset.name));
  await page.click('[data-type]'); await page.fill('.addform input', 'jaden'); await page.click('.addform .ok');
  out.dupErr = await page.textContent('.addform .err');
  await page.click('[data-presets]'); await page.click('.cr[data-cr="🐢"]');
  out.chipIcon = await page.textContent('.nmchip[data-name="Mom"] span');
  await page.screenshot({ path: 'shots/add-form.png' });
  await page.setViewportSize({ width: 390, height: 760 }); await page.screenshot({ path: 'shots/add-form-phone.png' }); await page.setViewportSize({ width: 1280, height: 720 });
  await page.click('.nmchip[data-name="Mom"]'); await page.waitForSelector('.addform', { state: 'detached' });
  out.two = await startCard();
  await page.screenshot({ path: 'shots/start-players.png' });

  // 1. Desktop preview runs for Mom in the kitchen, then Jaden in the kitchen.
  await page.click('[data-room="kitchen"]');
  out.momRun = await run();
  await page.goto(base + '?emu'); await page.waitForFunction(() => document.getElementById('enter').textContent !== 'Checking headset…');
  out.momCard = await startCard();
  await page.click('.player[data-player] >> text=Jaden');
  out.jadenCard = await startCard();
  out.jadenRun = await run();
  out.jadenRun2 = await run();
  await page.screenshot({ path: 'shots/sim-done.png' });
  out.saved = await best();
  await page.goto(base + '?emu'); await page.waitForFunction(() => document.getElementById('enter').textContent !== 'Checking headset…');
  out.finalCard = await startCard();
  await page.screenshot({ path: 'shots/start-rooms.png' });
  await page.setViewportSize({ width: 390, height: 760 }); await page.screenshot({ path: 'shots/start-phone.png', fullPage: false }); await page.setViewportSize({ width: 1280, height: 720 });

  // 2. Emulated Quest 2 with a room setup floor + couch
  await page.goto(base + '?emu&planes');
  await page.waitForFunction(() => !document.getElementById('enter').disabled, null, { timeout: 20000 });
  await page.evaluate(() => { const d = window.xrDevice; d.position.set(0, 1.6, 0.5); d.controllers.right.position.set(0.2, 0.9, 0); d.controllers.left.position.set(-0.2, 0.05, -0.25); });
  out.emuStartBtn = await page.textContent('#enter');
  await page.click('#enter');
  await page.waitForFunction(() => window.glow.state() !== 'idle', null, { timeout: 15000 });
  out.emuHello = await page.evaluate(() => window.glow.kelp.text);
  await page.waitForFunction(() => window.glow.state() === 'calib', null, { timeout: 15000 });
  out.floorArea = await page.evaluate(() => window.glow.cov.areaM2.toFixed(2));
  await sleep(300);
  await page.evaluate(() => window.xrDevice.controllers.left.updateButtonValue('trigger', 1)); await sleep(300);
  await page.evaluate(() => window.xrDevice.controllers.left.updateButtonValue('trigger', 0)); await sleep(300);
  out.afterCalib = await page.evaluate(() => ({ state: window.glow.state(), offset: window.glow.offset && window.glow.offset.toArray().map((v) => +v.toFixed(3)) }));
  // Sweep the "vacuum" (right controller) in rows; head = right + offset, so it lands on the floor.
  for (let z = -1.75; z <= 0.8; z += 0.22) {
    for (let x = -1.8; x <= 1.8; x += 0.12) { await page.evaluate(([x, z]) => window.xrDevice.controllers.right.position.set(x + 0.4, 0.9, z + 0.25), [x, z]); await sleep(18); }
  }
  out.midPct = await page.evaluate(() => (window.glow.cov.pct * 100).toFixed(1));
  // Lift the vacuum: no painting
  const before = await page.evaluate(() => window.glow.cov.clean);
  await page.evaluate(() => window.xrDevice.controllers.right.position.set(0, 1.5, 0.9)); await sleep(200);
  await page.evaluate(() => window.xrDevice.controllers.right.position.set(0.5, 1.5, 1.0)); await sleep(200);
  out.liftedPainted = (await page.evaluate(() => window.glow.cov.clean)) - before;
  await page.evaluate(() => window.xrDevice.controllers.left.updateButtonValue('x-button', 1)); await sleep(300);
  await page.evaluate(() => window.xrDevice.controllers.left.updateButtonValue('x-button', 0)); await sleep(500);
  out.emu = await page.evaluate(() => ({ state: window.glow.state(), ...window.glow.result }));
  out.emuKelp = await page.evaluate(() => window.glow.kelp.text);
  await page.screenshot({ path: 'shots/emu-done.png' });
} catch (e) { out.error = e.message; }
out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await browser.close(); spawn('taskkill', ['/PID', String(srv.pid), '/T', '/F'], { stdio: 'ignore' }).on('exit', () => process.exit(0)); 
