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
async function phonePage(sid, { install = false } = {}) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, locale: 'fa-IR' });
  if (sid) await ctx.addCookies([{ name: 'worts_sid', value: sid, url: WEB }]);
  // the "install the app" dialog shows once per device; only the host's phone sees it in this test
  if (!install) await ctx.addInitScript(() => localStorage.setItem('frage-install-v1', '1'));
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
  const host = await phonePage(undefined, { install: true });
  await host.goto(`${WEB}/`);
  await host.waitForURL(/\/login/);
  const hostPhone = phoneNo(1);
  await host.locator('#phone').fill(hostPhone);
  await host.getByRole('button', { name: 'دریافت کد' }).click();
  await host.getByLabel('کد تأیید').waitFor({ state: 'attached' });
  await host.getByLabel('کد تأیید').fill(await codeFor(hostPhone));
  await host.waitForURL(/\/onboarding/);
  check(true, 'code accepted, onboarding shown');
  // a "bigSmile" avatar (capital letter in its id) used to make saving the profile fail
  await host.locator('button[aria-pressed]:has(img[src*="/avatar/bigSmile/"])').first().click();
  await host.getByPlaceholder('مثلاً سارا').fill('Sara Müller');
  check((await host.locator('#name').getAttribute('dir')) === 'auto', 'name field follows the typed language');
  await host.getByPlaceholder('مثلاً سارا').fill('Sara');
  await host.getByRole('button', { name: 'بزن بریم!' }).click();
  await host.waitForURL((u) => u.pathname === '/');
  await host.getByText('Sara').first().waitFor();
  check(true, 'profile saved with a bigSmile avatar and an English name, home shown');
  check((await host.locator('img[src*="/avatar/bigSmile/"]').count()) > 0, 'avatars are drawn on the server, not in the browser');
  {
    const dlg = host.locator('[data-app-dialog="install"]');
    await dlg.waitFor({ timeout: 8000 });
    await sleep(500);
    await shot(host, '01-install-dialog');
    check(await host.locator('[data-install-app]').isVisible(), 'install dialog offers an install button after login');
    await host.locator('[data-install-later]').click();
    await dlg.waitFor({ state: 'detached' });
    await host.reload();
    await host.getByText('Sara').first().waitFor();
    await sleep(2000);
    check((await dlg.count()) === 0, 'install dialog is shown only once per device');
  }
  await shot(host, '01-home');

  step = 'create room';
  console.log(step);
  await host.getByRole('button', { name: 'ساخت اتاق' }).first().click();
  await host.getByText('ساخت اتاق جدید').waitFor();
  await sleep(500);
  {
    // the sheet body must scroll on its own and the create button must stay on screen
    const body = host.locator('[data-sheet-body]');
    const m = await body.evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight }));
    await body.hover();
    await host.mouse.wheel(0, 2000);
    await sleep(400);
    const top = await body.evaluate((e) => e.scrollTop);
    check(m.sh <= m.ch || top > 0, `create-room sheet scrolls (${top}px of ${m.sh - m.ch}px)`);
    const btn = await host.locator('[data-create-room]').boundingBox();
    const vh = host.viewportSize().height;
    check(btn && btn.y + btn.height <= vh, 'create button stays visible at the bottom of the sheet');
    await shot(host, '02-create-room-bottom');
  }
  // only articles: tapping one type while all are on keeps just that type
  await host.locator('[data-type="ARTICLE"]').click();
  await sleep(200);
  const onTypes = await host.locator('[data-type][aria-pressed="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-type')));
  check(onTypes.join() === 'ARTICLE', `only the article type is selected (${onTypes.join()})`);
  await host.locator('[data-create-room]').click();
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
  {
    // a compact dialog in the middle of the screen (not a bottom sheet)
    const box = await guest.locator('[data-dialog]').boundingBox();
    const vp = guest.viewportSize();
    check(box && Math.abs(box.y + box.height / 2 - vp.height / 2) < vp.height * 0.12 && box.height < vp.height * 0.6, 'room-code dialog is centred and compact');
    await shot(guest, '02-join-code-dialog');
  }
  await guest.keyboard.type(roomCode);
  await guest.waitForURL(/\/room\//);
  await host.getByText('Reza').first().waitFor();
  check(true, 'host sees guest in lobby in real time');

  step = 'host edits the room in the waiting room';
  console.log(step);
  await host.locator('[data-edit-room]').click();
  await host.locator('[data-save-room]').waitFor();
  await host.locator('[data-sheet-body] input').first().fill('Artikel-Runde');
  await host.locator('[data-save-room]').click();
  await guest.getByText('Artikel-Runde').first().waitFor({ timeout: 8000 });
  check(true, 'guest sees the new room name live');
  await shot(host, '02-lobby-edited');

  step = 'room chat in the lobby';
  console.log(step);
  await host.locator('[data-room-chat]').click();
  await host.getByLabel('متن پیام').fill('Viel Glück! 🍀');
  await host.keyboard.press('Enter');
  await host.locator('[data-msg]').filter({ hasText: 'Viel Glück!' }).waitFor();
  await guest.getByText('Viel Glück! 🍀').first().waitFor({ timeout: 8000 });
  check(true, 'guest sees a live preview of the room message');
  await guest.locator('[data-room-chat]').click();
  await guest.locator('[data-msg]').filter({ hasText: 'Viel Glück!' }).waitFor();
  await guest.getByLabel('متن پیام').fill('Danke, dir auch! مرسی');
  await guest.getByLabel('ارسال').click();
  await host.locator('[data-msg]').filter({ hasText: 'Danke, dir auch!' }).waitFor({ timeout: 8000 });
  check(true, 'room chat works both ways in real time');
  await shot(host, '08-room-chat');
  await host.getByLabel('بستن چت').click();
  await guest.getByLabel('بستن چت').click();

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
  // own picture from the phone: cropped to a square and shrunk before upload
  const picture = await invited.screenshot({ clip: { x: 0, y: 0, width: 400, height: 260 } });
  await invited.locator('input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: picture });
  await invited.locator('button[aria-pressed="true"] img[src^="/api/avatars/"]').waitFor({ timeout: 10000 });
  check(true, 'own photo uploaded and selected as avatar');
  await shot(invited, '00-onboarding-photo');
  await invited.getByRole('button', { name: 'بزن بریم!' }).click();
  await invited.waitForURL(/\/room\//, { timeout: 15000 });
  await host.getByText('Mina').first().waitFor();
  check(true, 'new user opened the invite link, logged in and landed in the room');
  const minaId = (await (await fetch(`${API}/api/auth/me`, { headers: { cookie: `worts_sid=${await sidOf(invited)}` } })).json()).id;
  const rezaId = (await (await fetch(`${API}/api/auth/me`, { headers: { cookie: `worts_sid=${await sidOf(guest)}` } })).json()).id;
  await host.locator(`[data-player-avatar="${minaId}"] img[src^="/api/avatars/"]`).waitFor({ timeout: 8000 });
  check(true, "Mina's own photo is her avatar in the host's lobby too");

  step = 'friend request from the room';
  console.log(step);
  await invited.locator(`[data-player-avatar="${rezaId}"]`).click();
  await invited.locator('[data-friend-request]').click();
  await invited.locator('[data-friend-state="sent"]').waitFor();
  check(true, 'Mina sees that her request was sent');
  const fcard = guest.locator('[data-notice="friend"]');
  await fcard.waitFor({ timeout: 8000 });
  await sleep(500);
  await shot(guest, '15-friend-request');
  await fcard.locator('[data-friend-decline]').click();
  await fcard.waitFor({ state: 'detached' });
  await invited.locator('[data-friend-request]').waitFor({ timeout: 8000 });
  check(true, "Mina's sheet updates live after the decline: the request is cancelled and can be sent again");
  await invited.locator('[data-friend-request]').click();
  await guest.locator('[data-notice="friend"] [data-friend-accept]').click({ timeout: 8000 });
  await invited.getByText('Reza').first().waitFor();
  const rel = await (await fetch(`${API}/api/friends/relations`, { method: 'POST', headers: { cookie: `worts_sid=${await sidOf(invited)}`, 'content-type': 'application/json' }, body: JSON.stringify({ userIds: [rezaId] }) })).json();
  check(JSON.stringify(rel).includes('FRIEND'), `accepted request makes them friends (${JSON.stringify(rel)})`);
  await invited.keyboard.press('Escape');
  await sleep(400);

  step = 'play';
  console.log(step);
  await host.getByRole('button', { name: /شروع بازی/ }).click();
  await host.locator('[data-answer]').first().waitFor({ timeout: 15000 });
  await guest.locator('[data-answer]').first().waitFor({ timeout: 15000 });
  check(true, 'both players got the first question');
  {
    const opts = (await host.locator('[data-answer]').allInnerTexts()).map((t) => t.trim());
    check(opts.every((o) => ['der', 'die', 'das'].includes(o)), `article-only room asks article questions (${opts.join('/')})`);
  }
  await shot(host, '03-question');
  await invited.locator('[data-answer]').first().waitFor({ timeout: 15000 });

  step = 'admin kicks a player mid-game';
  console.log(step);
  const adminSid = await apiLogin(ADMIN, 'Admin');
  const roomId = new URL(host.url()).pathname.split('/').pop();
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
  await guest.locator('[data-mistakes-nudge]').waitFor({ timeout: 5000 });
  check((await guest.locator('[data-mistakes-nudge]').getAttribute('href')) === '/mistakes', 'after the game the mistakes notebook is suggested');
  await shot(guest, '04-results-mistakes-nudge');
  await host.getByRole('button', { name: 'بررسی هوشمند' }).click();
  await sleep(1200);
  await shot(host, '05-review');
  await host.goBack();
  await host.locator('[data-rematch]').waitFor({ timeout: 5000 });
  check(/\/room\//.test(host.url()), 'back from the review returns to the results of the same room');

  step = 'another round in the same room';
  console.log(step);
  const roomPath = new URL(host.url()).pathname;
  await guest.locator('[data-rematch]').click();
  await host.locator('[data-rematch-note], [data-rematch-banner]').first().waitFor({ timeout: 8000 });
  await guest.getByRole('button', { name: /شروع بازی|منتظر/ }).first().waitFor({ timeout: 8000 }).catch(() => undefined);
  check(new URL(guest.url()).pathname === roomPath && new URL(host.url()).pathname === roomPath, 'both players are back in the same room');
  await sleep(600);
  await shot(host, '05-rematch-lobby');
  await host.locator('[data-close-countdown]').waitFor({ timeout: 5000 });
  check(/۴:|۵:/.test(await host.locator('[data-close-countdown]').innerText()), 'waiting room shows when it closes if not started (5 minutes)');

  step = 'friends by 6-digit code';
  console.log(step);
  await host.goto(`${WEB}/friends`);
  const codeEl = host.locator('[data-friend-code]');
  await codeEl.waitFor();
  const saraCode = await codeEl.getAttribute('data-friend-code');
  check(/^\d{6}$/.test(saraCode), `friend code shown (${saraCode})`);
  await guest.goto(`${WEB}/friends`);
  await guest.getByLabel('افزودن دوست').first().click();
  await sleep(500);
  {
    const box = await guest.locator('[data-dialog]').boundingBox();
    const vp = guest.viewportSize();
    check(box && Math.abs(box.y + box.height / 2 - vp.height / 2) < vp.height * 0.12, 'add-friend dialog is centred');
    await shot(guest, '09-add-friend-dialog');
  }
  await guest.keyboard.type(saraCode);
  await guest.locator('[data-friend]').filter({ hasText: 'Sara' }).waitFor({ timeout: 8000 });
  check(true, 'Reza added Sara by her code');
  await host.locator('[data-friend]').filter({ hasText: 'Reza' }).waitFor({ timeout: 8000 });
  check(true, "Sara's list updated live (friendship is mutual)");
  await shot(guest, '09-friends');

  step = 'private chat';
  console.log(step);
  await guest.getByLabel('چت با Sara').click();
  await guest.waitForURL(/\/chats\//);
  await guest.getByLabel('متن پیام').fill('Hallo Sara! Lust auf noch eine Runde? 😄');
  await guest.keyboard.press('Enter');
  const notice = host.locator('[data-notice="message"]');
  await notice.waitFor({ timeout: 8000 });
  check(true, 'Sara gets an in-app message notice');
  await host.locator('[data-unread]').waitFor();
  check(true, 'unread badge appears on the chats tab');
  await notice.click();
  await host.waitForURL(/\/chats\//);
  await host.locator('[data-msg]').filter({ hasText: 'Lust auf noch eine Runde' }).waitFor();
  await host.getByLabel('متن پیام').fill('Klar! بزن بریم');
  await host.keyboard.press('Enter');
  await guest.locator('[data-msg]').filter({ hasText: 'Klar!' }).waitFor({ timeout: 8000 });
  check(true, 'private chat is real time both ways');
  await host.reload();
  await host.locator('[data-msg]').filter({ hasText: 'Klar!' }).waitFor();
  check(true, 'messages are kept after a reload');
  await sleep(600);
  await shot(guest, '10-private-chat');

  step = 'invite a friend from room creation';
  console.log(step);
  await host.goto(`${WEB}/`);
  await host.getByRole('button', { name: 'ساخت اتاق' }).first().click();
  await host.getByText('ساخت اتاق جدید').waitFor();
  const pick = host.locator('[data-pick]').first();
  await pick.waitFor();
  await pick.click();
  await sleep(300);
  await shot(host, '11-create-with-invite');
  check(/دعوت/.test(await host.locator('[data-create-room]').innerText()), 'create button mentions the invite');
  await host.locator('[data-create-room]').click();
  await host.waitForURL(/\/room\//);
  const inviteCard = guest.locator('[data-notice="invite"]');
  await inviteCard.waitFor({ timeout: 8000 });
  await sleep(600);
  await shot(guest, '12-invite');
  await inviteCard.getByRole('button', { name: 'بزن بریم' }).click();
  await guest.waitForURL(/\/room\//);
  check(new URL(guest.url()).pathname === new URL(host.url()).pathname, 'invited friend joined the private room without the code');
  await host.getByText('Reza').first().waitFor();
  step = 'host leaves: the room closes for everyone';
  console.log(step);
  await host.locator('[data-room-exit]').click();
  await host.locator('[data-confirm-close]').click();
  await host.waitForURL((u) => u.pathname === '/');
  await guest.waitForURL((u) => u.pathname === '/', { timeout: 10000 });
  check(true, 'guest is released when the host closes the room');
  await guest.goto(`${WEB}/chats`);
  await guest.locator('[data-chat-item]').first().waitFor();
  check((await guest.locator('[data-chat-item]').count()) >= 2, 'chat list shows private and room chats');
  await shot(guest, '13-chats');
  {
    step = 'delete a chat from my list';
    console.log(step);
    const before = await guest.locator('[data-chat-item]').count();
    const id = await guest.locator('[data-chat-delete]').last().getAttribute('data-chat-delete');
    await guest.locator(`[data-chat-delete="${id}"]`).click();
    await guest.locator('[data-dialog] [data-chat-delete-confirm]').waitFor();
    await sleep(400);
    await shot(guest, '13-chats-delete-dialog');
    await guest.locator('[data-chat-delete-confirm]').click();
    await guest.locator(`[data-chat-item="${id}"]`).waitFor({ state: 'detached', timeout: 5000 });
    check((await guest.locator('[data-chat-item]').count()) === before - 1, 'chat removed from my list');
    await guest.reload();
    await guest.locator('[data-chat-item]').first().waitFor();
    check((await guest.locator(`[data-chat-item="${id}"]`).count()) === 0, 'stays removed after reload');
  }

  step = 'other pages';
  console.log(step);
  for (const path of ['/history', '/leaderboard', '/profile', '/mistakes']) {
    await host.goto(`${WEB}${path}`);
    await sleep(1200);
    check(new URL(host.url()).pathname === path, `${path} opens`);
    if (path === '/leaderboard') {
      await host.locator('[data-leaderboard="v2"] [data-lb-podium]').waitFor();
      await sleep(1400);
      await shot(host, '18-leaderboard');
      const rows = await host.locator('[data-lb-row]').count();
      // long list: scroll to the very end; the last row must be reachable and nothing wider than the screen
      await host.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await sleep(700);
      const last = rows ? await host.locator('[data-lb-row]').last().boundingBox() : null;
      const vp = host.viewportSize();
      check(rows < 1 || (last && last.y + last.height <= vp.height), `leaderboard scrolls to its last row (${rows + 3} players)`);
      const wide = await host.evaluate(() => [...document.querySelectorAll('[data-leaderboard] *, [data-lb-list] *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length);
      check(wide === 0, 'leaderboard has nothing wider than the screen');
      await shot(host, '18-leaderboard-bottom');
      await host.locator('[data-lb-tab="top"]').click();
      await sleep(1300);
      await host.evaluate(() => window.scrollTo(0, 0));
      await sleep(300);
      await shot(host, '18-leaderboard-alltime');
    }
    if (path === '/profile') {
      // design 1 «کارت قهرمان»: hero card, masked phone, stats, level picker and settings rows
      await host.locator('[data-profile="hero-v1"] [data-profile-stats] .text-xl').first().waitFor();
      check((await host.locator('[data-profile-stats] > div').count()) === 4, 'profile shows four stats');
      check(/•••/.test(await host.locator('[data-profile="hero-v1"] p[dir=ltr]').first().innerText()), 'profile phone is masked');
      await host.locator('[data-profile-level] button').nth(2).click();
      await sleep(400);
      check((await host.locator('[data-profile-level] button').nth(2).getAttribute('aria-pressed')) === 'true', 'profile level picker works');
      const wide = await host.evaluate(() => [...document.querySelectorAll('[data-profile] *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length);
      check(wide === 0, 'profile has nothing wider than the screen');
      await shot(host, '14-profile');
    }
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
  await admin.goto(`${WEB}/`);
  await sleep(2000);
  while (await admin.locator('[data-announcement-ok]').count()) {
    await admin.locator('[data-announcement-ok]').click();
    await sleep(600);
  }
  for (const path of ['/admin', '/admin/users', '/admin/questions', '/admin/words', '/admin/chats']) {
    await admin.goto(`${WEB}${path}`);
    await admin.getByText('پنل مدیریت').waitFor();
    await sleep(800);
    check(true, `${path} opens for admin`);
  }
  await admin.locator('[data-admin-chat]').first().waitFor();
  const firstChat = await admin.locator('[data-admin-chat]').first().getAttribute('data-admin-chat');
  await admin.locator('[data-admin-chat]').first().click();
  await admin.locator('[data-msg]').first().waitFor();
  await sleep(700);
  check(true, 'admin can open and read any chat');
  await shot(admin, '14-admin-chats');
  await admin.getByLabel('متن پیام').fill('سلام، اینجا مدیر است 👋');
  await admin.keyboard.press('Enter');
  await admin.locator('[data-admin-msg]').first().waitFor({ timeout: 8000 });
  check(true, 'admin writes in any chat as «مدیر Frage»');
  await admin.locator('[data-admin-delete-chat]').click();
  await admin.locator('[data-confirm-delete-chat]').click();
  await admin.locator(`[data-admin-chat="${firstChat}"]`).waitFor({ state: 'detached', timeout: 8000 });
  await admin.reload();
  await admin.locator('[data-admin-chat]').first().waitFor();
  check((await admin.locator(`[data-admin-chat="${firstChat}"]`).count()) === 0, 'admin deleted the whole chat (gone after a reload too)');

  step = 'admin deletes a room from the home list';
  console.log(step);
  await guest.goto(`${WEB}/`);
  await guest.getByRole('button', { name: 'ساخت اتاق' }).first().click();
  await guest.locator('[data-sheet-body] input').first().fill(`Raum ${run}`);
  await guest.locator('[data-create-room]').click();
  await guest.waitForURL(/\/room\//);
  await admin.goto(`${WEB}/`);
  const card = admin.locator('[data-lobby-room]').filter({ hasText: `Raum ${run}` });
  await card.waitFor({ timeout: 8000 });
  check(true, 'new room shows up in the live room list');
  await admin.locator(`[data-home-delete-room="${await card.getAttribute('data-lobby-room')}"]`).click();
  await sleep(400);
  await shot(admin, '17-admin-delete-room');
  await admin.locator('[data-confirm-delete-room]').click();
  await card.waitFor({ state: 'detached', timeout: 8000 });
  await guest.waitForURL((u) => u.pathname === '/', { timeout: 10000 });
  check(true, 'deleted room left the list and its player was released');

  step = 'admin announcement';
  console.log(step);
  await admin.goto(`${WEB}/admin/announcements`);
  await admin.locator('[data-ann-title]').fill('مسابقه آخر هفته');
  await admin.locator('[data-ann-body]').fill('جمعه ساعت ۲۰ مسابقه بزرگ داریم!');
  await admin.locator('[data-ann-send]').click();
  await admin.locator('[data-ann-confirm]').click();
  const ann = guest.locator('[data-app-dialog="announcement"]');
  await ann.waitFor({ timeout: 10000 });
  await sleep(500);
  await shot(guest, '16-announcement');
  check(/مسابقه آخر هفته/.test(await ann.innerText()), 'existing user sees the admin announcement live');
  await guest.locator('[data-announcement-ok]').click();
  await ann.waitFor({ state: 'detached' });
  await guest.reload();
  await sleep(2500);
  check((await ann.count()) === 0, 'announcement is shown only once');
  await admin.goto(`${WEB}/admin/words`);
  await admin.getByText('پنل مدیریت').waitFor();
  await sleep(800);
  await shot(admin, '06-admin-words');

  step = 'console errors';
  check(errors.length === 0, `no browser errors${errors.length ? `:\n${errors.join('\n')}` : ''}`);
  console.log('UI E2E OK');
} catch (e) {
  console.error('UI E2E FAILED:', e.message);
  let i = 0;
  for (const ctx of browser.contexts()) for (const pg of ctx.pages()) await pg.screenshot({ path: `${SHOTS}/fail-${i++}.png` }).catch(() => undefined);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
