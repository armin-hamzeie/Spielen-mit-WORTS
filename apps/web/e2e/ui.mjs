// UI end-to-end test: real browser (Pixel 7 emulation), real API, real WebSocket.
// Usage: node e2e/ui.mjs <path-to-api-log>   (API must run in development mode so login codes are logged)
// Env: WEB_URL (default http://localhost:3100), API_URL (default http://localhost:4100), SHOTS_DIR (optional)
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, devices } from 'playwright';

const WEB = process.env.WEB_URL ?? 'http://localhost:3100';
const API = process.env.API_URL ?? 'http://localhost:4100';
const LOG = process.argv[2] ?? '/tmp/api.log';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e/screenshots';
const ADMIN = process.env.ADMIN_PHONE ?? '09120000000';
mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Date.now() % 1_000_000;
const phoneNo = (n) => `0913${String(run).padStart(6, '0')}${n}`;
const errors = [];
let step = '';
const check = (ok, msg) => {
  if (!ok) throw new Error(`[${step}] ${msg}`);
  console.log(`  ✓ ${msg}`);
};
async function codeFor(phone) {
  for (let i = 0; i < 40; i++) {
    const m = [...readFileSync(LOG, 'utf8').matchAll(new RegExp(`Login code for ${phone}: (\\d{4})`, 'g'))].pop();
    if (m) return m[1];
    await sleep(150);
  }
  throw new Error(`no login code for ${phone} in ${LOG}`);
}
async function apiLogin(phone, name) {
  await fetch(`${API}/api/auth/request-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
  const code = await codeFor(phone);
  const v = await fetch(`${API}/api/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, code }) });
  const sid = v.headers.get('set-cookie').split(';')[0].split('=')[1];
  if (name) await fetch(`${API}/api/auth/profile`, { method: 'PATCH', headers: { cookie: `worts_sid=${sid}`, 'content-type': 'application/json' }, body: JSON.stringify({ displayName: name }) });
  return sid;
}
const browser = await chromium.launch();
async function phonePage(sid) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, locale: 'fa-IR' });
  if (sid) await ctx.addCookies([{ name: 'worts_sid', value: sid, url: WEB }]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${p.url()} pageerror: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/favicon|ERR_ABORTED|401|Unauthorized/.test(m.text()) && errors.push(`${p.url()} console: ${m.text()}`));
  return p;
}
const sidOf = async (p) => (await p.context().cookies()).find((c) => c.name === 'worts_sid')?.value;
const shot = (p, name) => p.screenshot({ path: `${SHOTS}/${name}.png` });
const latin = (s) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/\D/g, '');

async function playAll(p, pick) {
  for (let i = 0; i < 80; i++) {
    if (await p.getByText('تمامش کردی!').count()) return;
    if (await p.getByRole('button', { name: 'نتایج' }).count()) return;
    const answers = p.locator('[data-answer]:not([disabled])');
    const n = await answers.count();
    if (!n) { await sleep(250); continue; }
    await answers.nth(pick(i, n)).click({ timeout: 2000 }).catch(() => {});
    await sleep(1100);
  }
  throw new Error('did not finish the questions');
}

try {
  step = 'login via UI';
  console.log(step);
  const host = await phonePage();
  await host.goto(`${WEB}/`);
  await host.waitForURL(/\/login/);
  const hostPhone = phoneNo(1);
  await host.locator('#phone').fill(hostPhone);
  await host.getByRole('button', { name: 'دریافت کد' }).click();
  await host.getByLabel('کد تأیید').waitFor({ state: 'attached' });
  await host.getByLabel('کد تأیید').fill(await codeFor(hostPhone));
  await host.waitForURL(/\/onboarding/);
  check(true, 'code accepted, onboarding shown');
  await host.getByPlaceholder('مثلاً سارا').fill('Sara');
  await host.getByRole('button', { name: 'بزن بریم!' }).click();
  await host.waitForURL((u) => u.pathname === '/');
  await host.getByText('Sara').first().waitFor();
  check(true, 'profile saved, home shown');
  await shot(host, '01-home');

  step = 'create room';
  console.log(step);
  await host.getByRole('button', { name: 'ساخت اتاق' }).first().click();
  await host.getByText('ساخت اتاق جدید').waitFor();
  await sleep(500);
  await host.getByRole('button', { name: /^ساخت اتاق$/ }).last().click();
  await host.waitForURL(/\/room\//);
  const codeBtn = host.locator('button[aria-label="کپی کد"]');
  await codeBtn.waitFor();
  const roomCode = latin(await codeBtn.innerText());
  check(/^\d{4}$/.test(roomCode), `room code shown (${roomCode})`);
  await shot(host, '02-lobby');

  step = 'guest joins by code';
  console.log(step);
  const guest = await phonePage(await apiLogin(phoneNo(2), 'Reza'));
  await guest.goto(`${WEB}/`);
  await guest.getByRole('button', { name: 'ورود با کد' }).click();
  await sleep(500);
  await guest.keyboard.type(roomCode);
  await guest.waitForURL(/\/room\//);
  await host.getByText('Reza').first().waitFor();
  check(true, 'host sees guest in lobby in real time');

  step = 'invite link';
  console.log(step);
  const invited = await phonePage();
  await invited.goto(`${WEB}/join/${roomCode}`);
  await invited.waitForURL(/\/login/);
  const invitedPhone = phoneNo(3);
  await invited.locator('#phone').fill(invitedPhone);
  await invited.getByRole('button', { name: 'دریافت کد' }).click();
  await invited.getByLabel('کد تأیید').waitFor({ state: 'attached' });
  await invited.getByLabel('کد تأیید').fill(await codeFor(invitedPhone));
  await invited.waitForURL(/\/onboarding/);
  await invited.getByPlaceholder('مثلاً سارا').fill('Mina');
  await invited.getByRole('button', { name: 'بزن بریم!' }).click();
  await invited.waitForURL(/\/room\//, { timeout: 15000 });
  await host.getByText('Mina').first().waitFor();
  check(true, 'new user opened the invite link, logged in and landed in the room');

  step = 'play';
  console.log(step);
  await host.getByRole('button', { name: /شروع بازی/ }).click();
  await host.locator('[data-answer]').first().waitFor({ timeout: 15000 });
  await guest.locator('[data-answer]').first().waitFor({ timeout: 15000 });
  check(true, 'both players got the first question');
  await shot(host, '03-question');
  await invited.locator('[data-answer]').first().waitFor({ timeout: 15000 });

  step = 'admin kicks a player mid-game';
  console.log(step);
  const adminSid = await apiLogin(ADMIN, 'Admin');
  const roomId = new URL(host.url()).pathname.split('/').pop();
  const minaId = (await (await fetch(`${API}/api/auth/me`, { headers: { cookie: `worts_sid=${await sidOf(invited)}` } })).json()).id;
  const kick = await fetch(`${API}/api/admin/rooms/${roomId}/kick`, { method: 'POST', headers: { cookie: `worts_sid=${adminSid}`, 'content-type': 'application/json' }, body: JSON.stringify({ userId: minaId }) });
  check(kick.ok, 'admin kick accepted');
  await invited.waitForURL((u) => u.pathname === '/', { timeout: 10000 });
  check(true, 'kicked player is sent home right away');

  step = 'play';
  await Promise.all([playAll(host, () => 0), playAll(guest, (i, n) => (i + 1) % n)]);

  step = 'results';
  console.log(step);
  await host.getByRole('button', { name: 'نتایج' }).waitFor({ timeout: 20000 });
  await guest.getByRole('button', { name: 'نتایج' }).waitFor({ timeout: 20000 });
  await sleep(1500);
  const order = async (p) => (await p.locator('body').innerText()).match(/Sara|Reza/g)?.slice(0, 2).join(',');
  const [ho, go] = [await order(host), await order(guest)];
  check(ho && ho === go, `both players see the same ranking (${ho})`);
  await shot(host, '04-results');
  await host.getByRole('button', { name: 'بررسی هوشمند' }).click();
  await sleep(1200);
  await shot(host, '05-review');

  step = 'other pages';
  console.log(step);
  for (const path of ['/history', '/leaderboard', '/profile', '/mistakes']) {
    await host.goto(`${WEB}${path}`);
    await sleep(1200);
    check(new URL(host.url()).pathname === path, `${path} opens`);
  }
  step = 'daily challenge';
  console.log(step);
  await host.goto(`${WEB}/`);
  await host.getByRole('button', { name: 'شروع' }).click();
  await host.waitForURL(/\/room\//);
  await host.locator('[data-answer]').first().waitFor({ timeout: 15000 });
  await playAll(host, () => 0);
  await host.getByRole('button', { name: 'نتایج' }).waitFor({ timeout: 20000 });
  check(true, 'daily challenge played to the end');
  await host.goto(`${WEB}/`);
  await host.getByRole('link', { name: 'نتیجه' }).waitFor();
  check(true, 'home shows the daily challenge as done');

  step = 'mistakes practice';
  console.log(step);
  await host.goto(`${WEB}/mistakes`);
  const practiceBtn = host.getByRole('button', { name: /^تمرین/ });
  await practiceBtn.waitFor();
  await practiceBtn.click();
  await host.waitForURL(/\/room\//);
  await host.locator('[data-answer]').first().waitFor({ timeout: 15000 });
  await playAll(host, () => 0);
  await host.getByRole('button', { name: 'نتایج' }).waitFor({ timeout: 20000 });
  check(true, 'practice round from the mistakes notebook played to the end');
  await shot(host, '07-practice-results');

  await host.goto(`${WEB}/admin`);
  await sleep(1200);
  check(new URL(host.url()).pathname !== '/admin', 'non-admin is kept out of /admin');

  step = 'admin';
  console.log(step);
  const admin = await phonePage(adminSid);
  for (const path of ['/admin', '/admin/users', '/admin/questions', '/admin/words']) {
    await admin.goto(`${WEB}${path}`);
    await admin.getByText('پنل مدیریت').waitFor();
    await sleep(800);
    check(true, `${path} opens for admin`);
  }
  await shot(admin, '06-admin-words');

  step = 'console errors';
  check(errors.length === 0, `no browser errors${errors.length ? `:\n${errors.join('\n')}` : ''}`);
  console.log('UI E2E OK');
} catch (e) {
  console.error('UI E2E FAILED:', e.message);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
