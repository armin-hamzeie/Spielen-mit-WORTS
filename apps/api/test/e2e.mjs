// End-to-end smoke test: two players log in, play a classic game and a speed race in real time.
// Usage: API running locally with Kavenegar unset (codes go to the log), then: node test/e2e.mjs [logFile]
import { io } from 'socket.io-client';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const API = process.env.API ?? 'http://localhost:4100';
const LOG = process.argv[2] ?? '/tmp/api.log';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(phone) {
  const r = await fetch(`${API}/api/auth/request-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
  assert.equal(r.status, 200, await r.text());
  await sleep(150);
  const m = [...readFileSync(LOG, 'utf8').matchAll(new RegExp(`Login code for ${phone}: (\\d{4})`, 'g'))].pop();
  const v = await fetch(`${API}/api/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, code: m[1] }) });
  assert.equal(v.status, 200, await v.text());
  const cookie = v.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body) => {
    const res = await fetch(`${API}/api${path}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
  const socket = io(API, { extraHeaders: { cookie }, transports: ['websocket'] });
  await new Promise((res, rej) => (socket.once('connect', res), socket.once('connect_error', rej)));
  const emit = (ev, data) => new Promise((res) => socket.emit(ev, data, res));
  return { cookie, call, socket, emit };
}

const a = await login('09121111111');
const b = await login('09122222222');
await a.call('PATCH', '/auth/profile', { displayName: 'Sara' });
await b.call('PATCH', '/auth/profile', { displayName: 'Reza' });

async function play(mode) {
  const room = await a.call('POST', '/rooms', { name: `Test ${mode}`, level: 'A2', isPrivate: true, mode, questionCount: 5, durationSec: 60, perQuestionSec: 8 });
  assert.match(room.code, /^\d{4}$/);
  const lobby = await b.emit('lobby:list');
  assert.ok(lobby.data.find((r) => r.id === room.id)?.isPrivate);
  const bad = await b.emit('room:join', { roomId: room.id, code: '0000' });
  assert.equal(bad.ok, false);
  const joined = await b.call('POST', '/rooms/by-code', { code: room.code });
  assert.equal(joined.room.players.length, 2);

  const results = Promise.all([a, b].map((p) => new Promise((res) => p.socket.once('game:results', res))));
  const starts = Promise.all([a, b].map((p) => new Promise((res) => p.socket.once('game:start', res))));
  const st = await a.emit('room:start', { roomId: room.id });
  assert.ok(st.ok, JSON.stringify(st));
  const [s1] = await starts;
  assert.equal(s1.question.options.length >= 2, true);
  assert.equal('correctIndex' in s1.question, false, 'correct answer must not leak');
  await sleep(s1.startAt - s1.serverNow + 50);

  if (mode === 'SPEED_RACE') {
    let q = s1.question;
    for (let i = 0; i < 5; i++) {
      const ra = await a.emit('game:answer', { roomId: room.id, index: q.index, choice: 0 });
      const rb = await b.emit('game:answer', { roomId: room.id, index: q.index, choice: 1 });
      assert.ok(ra.ok && rb.ok, JSON.stringify([ra, rb]));
      if (i < 4) q = (await new Promise((res) => a.socket.once('game:question', res))).question;
    }
  } else {
    for (const p of [a, b]) {
      let index = 0;
      while (index < 5) {
        const r = await p.emit('game:answer', { roomId: room.id, index, choice: p === a ? 0 : 1 });
        assert.ok(r.ok, JSON.stringify(r));
        index++;
        if (r.data.finished) break;
      }
    }
  }
  const t0 = Date.now();
  const [ra, rb] = await results;
  assert.deepEqual(ra.results, rb.results);
  console.log(mode, 'results after', Date.now() - t0, 'ms:', ra.results.map((r) => `${r.rank}. ${r.user.displayName} ${r.correct}/${r.total} ${r.points}p +${r.xpGained}xp`).join(' | '));
  const hist = await a.call('GET', `/history/${room.id}`);
  assert.equal(hist.review.items.length, 5);
  console.log('  review insights:', hist.review.insights.join(' / '));
}

await play('CLASSIC');
await play('SPEED_RACE');
await play('ARTICLE_BLITZ');

const lb = await a.call('GET', '/leaderboard');
console.log('leaderboard:', lb.top.map((u) => `${u.displayName}:${u.xp}`).join(', '));
const mistakes = await a.call('GET', '/mistakes');
console.log('mistakes notebook entries for Sara:', mistakes.length);
if (mistakes.length) {
  const pr = await a.call('POST', '/practice');
  assert.ok(pr.roomId);
  await a.emit('room:leave', { roomId: pr.roomId });
}
const daily = await b.call('GET', '/daily');
console.log('daily status:', daily.level, 'streak', daily.streak);
a.socket.close();
b.socket.close();
console.log('E2E OK');
