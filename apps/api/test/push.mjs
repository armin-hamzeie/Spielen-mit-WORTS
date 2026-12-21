// Push notification test: a fake push service (local HTTPS) receives the real Web Push requests the API sends,
// decrypts them (RFC 8291, aes128gcm) and checks that every important event reaches a user who is not in the app.
// Usage: the API must trust the test certificate, e.g.
//   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout /tmp/push-key.pem -out /tmp/push-cert.pem \
//     -days 2 -subj /CN=localhost -addext subjectAltName=DNS:localhost,IP:127.0.0.1
//   NODE_EXTRA_CA_CERTS=/tmp/push-cert.pem node dist/main.js > /tmp/api.log &
//   node test/push.mjs /tmp/api.log
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { io } from 'socket.io-client';

const API = process.env.API ?? 'http://localhost:4100';
const LOG = process.argv[2] ?? '/tmp/api.log';
const KEY = process.env.PUSH_KEY ?? '/tmp/push-key.pem';
const CERT = process.env.PUSH_CERT ?? '/tmp/push-cert.pem';
const PORT = Number(process.env.PUSH_PORT ?? 4443);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = String(Date.now()).slice(-6);

async function login(phone, name, withSocket = true) {
  for (let t = 0; t < 3; t++) {
    const r = await fetch(`${API}/api/auth/request-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
    if (r.status !== 429) break;
    // the same phone may ask for a new code only once a minute (the e2e test may have just logged in as admin)
    const { retryAfter = 60 } = await r.json();
    await sleep((retryAfter + 1) * 1000);
  }
  let code;
  for (let i = 0; i < 40 && !code; i++) {
    code = [...readFileSync(LOG, 'utf8').matchAll(new RegExp(`Login code for ${phone}: (\\d{4})`, 'g'))].pop()?.[1];
    if (!code) await sleep(150);
  }
  const v = await fetch(`${API}/api/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, code }) });
  assert.equal(v.status, 200, await v.text());
  const cookie = v.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body) => {
    const res = await fetch(`${API}/api${path}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
  if (name) await call('PATCH', '/auth/profile', { displayName: name });
  const me = await call('GET', '/auth/me');
  let socket = null;
  let emit = null;
  if (withSocket) {
    socket = io(API, { extraHeaders: { cookie }, transports: ['websocket'] });
    await new Promise((res, rej) => (socket.once('connect', res), socket.once('connect_error', rej)));
    emit = (ev, data) => new Promise((res) => socket.emit(ev, data, res));
  }
  return { me, cookie, call, socket, emit };
}

// ── the receiving browser: its own keys, as a real push subscription has ──
const ua = createECDH('prime256v1');
ua.generateKeys();
const uaPublic = ua.getPublicKey();
const authSecret = randomBytes(16);

function decrypt(body) {
  const salt = body.subarray(0, 16);
  const idLen = body[20];
  const asPublic = body.subarray(21, 21 + idLen);
  const data = body.subarray(21 + idLen);
  const secret = ua.computeSecret(asPublic);
  const ikm = Buffer.from(hkdfSync('sha256', secret, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  // the record ends with a 0x02 delimiter followed by optional zero padding
  let end = plain.length - 1;
  while (end > 0 && plain[end] === 0) end--;
  return JSON.parse(plain.subarray(0, end).toString('utf8'));
}

const received = [];
const waiting = [];
const server = createServer({ key: readFileSync(KEY), cert: readFileSync(CERT) }, (req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    // subscriptions left by earlier runs (other keys) also get the announcement: accept and ignore them
    if (req.url !== `/push/${run}`) return res.writeHead(201).end();
    try {
      assert.equal(req.headers['content-encoding'], 'aes128gcm');
      assert.match(req.headers.authorization ?? '', /^vapid t=.+, k=.+/);
      const msg = decrypt(Buffer.concat(chunks));
      received.push(msg);
      for (const w of [...waiting]) {
        if (!w.test(msg)) continue;
        waiting.splice(waiting.indexOf(w), 1);
        w.res(msg);
      }
      res.writeHead(201).end();
    } catch (e) {
      console.error('bad push request:', e.message);
      res.writeHead(400).end();
    }
  });
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

/** Runs `action` and waits until a push whose title or body matches arrives. */
async function expectPush(label, match, action) {
  const test = (m) => match.test(`${m.title} ${m.body}`);
  const got = new Promise((res, rej) => {
    const w = { test, res };
    waiting.push(w);
    setTimeout(() => rej(new Error(`no push for: ${label} (got ${received.length}: ${received.map((m) => m.title).join(' | ')})`)), 10000);
  });
  await action();
  const m = await got;
  assert.ok(m.url, 'a push always says which page to open');
  console.log(`  ✓ ${label}: «${m.title}» — ${m.body}`);
  return m;
}

try {
  const admin = await login(process.env.ADMIN_PHONE ?? '09120000000');
  const sara = await login(`0915${run}1`, 'Sara P');
  // Reza has closed the app: no socket, only a push subscription
  const reza = await login(`0915${run}2`, 'Reza P', false);
  await reza.call('POST', '/push/subscribe', { endpoint: `https://localhost:${PORT}/push/${run}`, keys: { p256dh: uaPublic.toString('base64url'), auth: authSecret.toString('base64url') } });
  assert.equal((await reza.call('GET', '/push/key')).subscribed, true);

  await expectPush('friend request', /درخواست دوستی/, () => sara.call('POST', '/friends/requests', { userId: reza.me.id }));
  await reza.call('POST', `/friends/requests/${sara.me.id}/decline`);
  await reza.call('POST', '/friends/requests', { userId: sara.me.id });
  await expectPush('friend request accepted', /پذیرفت/, () => sara.call('POST', `/friends/requests/${reza.me.id}/accept`));

  const { conversationId } = await sara.call('POST', `/friends/${reza.me.id}/chat`);
  await expectPush('private message', /Hallo Reza/, () => sara.call('POST', `/chats/${conversationId}/messages`, { body: 'Hallo Reza!' }));
  await expectPush('admin message', /مدیر Frage/, () => admin.call('POST', `/chats/${conversationId}/messages`, { body: 'سلام از مدیر' }));

  const room = await sara.call('POST', '/rooms', { name: `Push ${run}`, level: 'A1', isPrivate: true, mode: 'SPEED_RACE', questionCount: 5, durationSec: 60, perQuestionSec: 3 });
  await expectPush('invite to a room', new RegExp(`Push ${run}`), () => sara.call('POST', `/rooms/${room.id}/invite`, { userIds: [reza.me.id] }));
  await reza.call('POST', '/rooms/by-code', { code: room.code });
  const results = new Promise((res) => sara.socket.once('game:results', res));
  await expectPush('game started', /بازی شروع شد/, async () => assert.ok((await sara.emit('room:start', { roomId: room.id })).ok));
  // Reza comes back to the app for the round (a player whose app stays closed mid-round is let go),
  // then closes it again once the results are out
  const rezaApp = io(API, { extraHeaders: { cookie: reza.cookie }, transports: ['websocket'] });
  await new Promise((res, rej) => (rezaApp.once('connect', res), rezaApp.once('connect_error', rej)));
  // nobody answers: each question closes after its 3 seconds
  await results;
  rezaApp.close();
  await sleep(300);
  await expectPush('another round', /دست|دوباره/, async () => assert.ok((await sara.emit('room:rematch', { roomId: room.id })).ok));
  await expectPush('room closed by its host', /بسته/, () => sara.emit('room:leave', { roomId: room.id }));

  const ann = await expectPush('admin announcement', new RegExp(`Wochenende ${run}`), () => admin.call('POST', '/admin/announcements', { title: `Wochenende ${run}`, body: 'Turnier am Freitag!' }));
  assert.equal(ann.url, '/');
  await admin.call('DELETE', `/admin/announcements/${(await admin.call('GET', '/admin/announcements')).find((a) => a.title === `Wochenende ${run}`).id}`);

  // a user who is in the app gets the in-app notice instead of a push
  const before = received.length;
  const live = await login(`0915${run}2`, null, true);
  await sleep(8500); // past the short window in which several messages share one push
  await sara.call('POST', `/chats/${conversationId}/messages`, { body: 'Bist du da?' });
  await sleep(1500);
  assert.equal(received.length, before, 'no push while the user has the app open');
  console.log('  ✓ no push while the app is open');
  live.socket.close();

  sara.socket.close();
  admin.socket.close();
  console.log('PUSH OK');
} catch (e) {
  console.error('PUSH FAILED:', e.message);
  process.exitCode = 1;
} finally {
  server.close();
  setTimeout(() => process.exit(), 200).unref();
}
