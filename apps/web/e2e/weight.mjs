// Page weight budget (Moh's rule: a page may cost at most 200 KB).
// Measures bytes over the wire on a phone profile:
//   firstVisit = cold load of the first page (framework, font, styles; cached afterwards)
//   page       = opening each page after that
// Usage: node e2e/weight.mjs /tmp/api.log   (WEB_URL / API_URL like ui.mjs)
import { chromium, devices } from 'playwright';
import { readFileSync } from 'fs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3100';
const API = process.env.API_URL ?? 'http://localhost:4100';
const LOG = process.argv[2] ?? '/tmp/api.log';
const PAGE_BUDGET_KB = 200;
const FIRST_VISIT_BUDGET_KB = Number(process.env.FIRST_VISIT_BUDGET_KB ?? 300);
const pages = ['/', '/friends', '/chats', '/leaderboard', '/profile', '/history', '/mistakes', '/onboarding'];

const b = await chromium.launch();
const phone = '09' + String(Math.floor(Math.random() * 9e8 + 1e8));
await fetch(`${API}/api/auth/request-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
await new Promise((r) => setTimeout(r, 300));
const code = [...readFileSync(LOG, 'utf8').matchAll(new RegExp(`Login code for ${phone}: (\\d{4})`, 'g'))].pop()[1];
const v = await fetch(`${API}/api/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, code }) });
const [name, value] = v.headers.get('set-cookie').split(';')[0].split('=');
await fetch(`${API}/api/auth/profile`, { method: 'PATCH', headers: { cookie: `${name}=${value}`, 'content-type': 'application/json' }, body: JSON.stringify({ displayName: 'Weight' }) });

const rows = [];
let failed = false;
for (const path of pages) {
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.addCookies([{ name, value, url: WEB }]);
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable');
  let total = 0;
  cdp.on('Network.loadingFinished', (e) => (total += e.encodedDataLength));
  await p.goto(WEB + path, { waitUntil: 'networkidle' });
  const first = Math.round(total / 1024);
  total = 0;
  await p.goto(WEB + (path === '/' ? '/profile' : '/'), { waitUntil: 'networkidle' });
  await p.goto(WEB + path, { waitUntil: 'networkidle' });
  const again = Math.round(total / 1024);
  const ok = first <= FIRST_VISIT_BUDGET_KB && again <= PAGE_BUDGET_KB;
  if (!ok) failed = true;
  rows.push({ page: path, firstVisitKb: first, pageKb: again, ok: ok ? '✓' : '✗' });
  await ctx.close();
}
console.table(rows);
await b.close();
if (failed) {
  console.error(`page weight over budget (page ≤ ${PAGE_BUDGET_KB} KB, first visit ≤ ${FIRST_VISIT_BUDGET_KB} KB)`);
  process.exit(1);
}
console.log('WEIGHT OK');
