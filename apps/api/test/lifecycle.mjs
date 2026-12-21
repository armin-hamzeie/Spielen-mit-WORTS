// Room lifecycle and per-user features, against an API started with short timings, e.g.
//   PORT=4102 ROOM_SWEEP_MS=500 ROOM_WAIT_START_MS=5000 ROOM_AWAY_IN_GAME_MS=2500 ROOM_AWAY_IN_LOBBY_MS=3000 node dist/main.js > /tmp/api-life.log
//   API=http://localhost:4102 node test/lifecycle.mjs /tmp/api-life.log
// Covers: a player whose app closes no longer holds up the results (and the others are told), the host
// closing the app closes the waiting room, a room not started in time closes, «یک دست دیگر» by the host
// brings everybody back to the waiting room, «حذف گفتگو» for one user, and the daily challenge not
// repeating questions answered correctly before.
import { io } from 'socket.io-client';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import pg from 'pg';

const API = process.env.API ?? 'http://localhost:4102';
const LOG = process.argv[2] ?? '/tmp/api-life.log';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Date.now() % 1_000_000;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? 'postgres://worts:worts@localhost:5432/worts' });
await db.connect();

async function login(phone, name) {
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
  const p = { cookie, call };
  p.connect = async () => {
    p.socket = io(API, { extraHeaders: { cookie }, transports: ['websocket'], forceNew: true });
    await new Promise((res, rej) => (p.socket.once('connect', res), p.socket.once('connect_error', rej)));
    p.emit = (ev, data) => new Promise((res) => p.socket.emit(ev, data, res));
  };
  await p.connect();
  await call('PATCH', '/auth/profile', { displayName: name });
  p.me = await call('GET', '/auth/me');
  return p;
}
const once = (p, ev, pred = () => true, ms = 20_000) =>
  new Promise((res, rej) => {
    const t = setTimeout(() => (p.socket.off(ev, h), rej(new Error(`timeout waiting for ${ev}`))), ms);
    const h = (d) => pred(d) && (clearTimeout(t), p.socket.off(ev, h), res(d));
    p.socket.on(ev, h);
  });

const a = await login('09123330001', 'Lena');
const b = await login('09123330002', 'Omid');
const c = await login('09123330003', 'Nima');
const players = [a, b, c];
// leftovers of an earlier, interrupted run
for (const p of players) {
  const cur = await p.call('GET', '/rooms/current');
  if (cur?.roomId) await p.emit('room:leave', { roomId: cur.roomId });
}

async function room(host, guests, extra = {}) {
  const r = await host.call('POST', '/rooms', { name: `Life ${run} ${Math.random().toString(36).slice(2, 6)}`, level: 'A1', isPrivate: true, mode: 'CLASSIC', questionCount: 5, durationSec: 120, ...extra });
  for (const g of guests) await g.call('POST', '/rooms/by-code', { code: r.code });
  return r;
}
async function startGame(host, id, all) {
  const starts = Promise.all(all.map((p) => once(p, 'game:start')));
  const st = await host.emit('room:start', { roomId: id });
  assert.ok(st.ok, JSON.stringify(st));
  const [s] = await starts;
  await sleep(s.startAt - s.serverNow + 60);
}
async function answerAll(p, id, n = 5) {
  const keys = [];
  for (let i = 0; i < n; i++) {
    const r = await p.emit('game:answer', { roomId: id, index: i, choice: 0 });
    assert.ok(r.ok, JSON.stringify(r));
    keys.push(r.data);
    if (r.data.finished) break;
  }
  return keys;
}

// 1) a player closes the app mid-round: the others get their results without waiting for the clock
{
  const r = await room(a, [b]);
  await startGame(a, r.id, [a, b]);
  const gone = once(a, 'room:player-gone', (d) => d.roomId === r.id);
  const results = once(a, 'game:results', (d) => d.roomId === r.id);
  await answerAll(a, r.id);
  const t0 = Date.now();
  b.socket.close();
  const g = await gone;
  assert.equal(g.user.displayName, 'Omid');
  assert.equal(g.reason, 'OFFLINE');
  const res = await results;
  const waited = Date.now() - t0;
  assert.ok(waited < 15_000, `results came after ${waited} ms`);
  assert.ok(res.results.find((x) => x.user.displayName === 'Omid').left, 'the player who left is marked');
  console.log(`player closed the app: told after ${Date.now() - t0} ms, results without waiting OK`);
  await b.connect();
  await a.emit('room:leave', { roomId: r.id });
}

// 2) leaving mid-round with the button: the others are told at once
{
  const r = await room(a, [b, c]);
  await startGame(a, r.id, [a, b, c]);
  const gone = once(a, 'room:player-gone', (d) => d.roomId === r.id);
  await c.emit('room:leave', { roomId: r.id });
  const g = await gone;
  assert.equal(g.reason, 'LEFT');
  assert.equal(g.user.displayName, 'Nima');
  const results = once(a, 'game:results', (d) => d.roomId === r.id);
  await answerAll(a, r.id);
  await answerAll(b, r.id);
  await results;
  console.log('player left with the button: others told OK');

  // 3) «یک دست دیگر» by the host brings everybody back to the same waiting room, and the host can start again
  const back = once(b, 'room:rematch', (d) => d.roomId === r.id);
  const waiting = once(b, 'room:state', (s) => s.id === r.id && s.status === 'WAITING');
  const rm = await a.emit('room:rematch', { roomId: r.id });
  assert.ok(rm.ok, JSON.stringify(rm));
  assert.equal((await back).by.displayName, 'Lena');
  const st = await waiting;
  assert.deepEqual(st.players.map((p) => p.displayName).sort(), ['Lena', 'Omid']);
  assert.ok(st.closesAt > Date.now(), 'the waiting room shows when it closes');
  assert.equal((await b.call('GET', '/rooms/current')).roomId, r.id);
  await startGame(a, r.id, [a, b]);
  console.log('host rematch: everyone back in the same waiting room, host started again OK');
  const results2 = once(a, 'game:results', (d) => d.roomId === r.id);
  await answerAll(a, r.id);
  await answerAll(b, r.id);
  await results2;
  await a.emit('room:leave', { roomId: r.id });
}

// 4) the host closes the app in the waiting room: the room closes for everyone
{
  const r = await room(a, [b]);
  const closed = once(b, 'room:closed', (d) => d.roomId === r.id);
  a.socket.close();
  assert.equal((await closed).reason, 'HOST_LEFT');
  assert.equal((await b.call('GET', '/rooms/current')).roomId ?? null, null);
  const lobby = await b.call('GET', '/rooms');
  assert.ok(!lobby.some((x) => x.id === r.id), 'gone from the room list');
  console.log('host closed the app in the waiting room: room closed OK');
  await a.connect();
}

// 5) a room nobody starts in time closes and its players are released
{
  const r = await room(a, [b]);
  assert.ok(r.closesAt && r.closesAt - Date.now() <= 5_500);
  const closedA = once(a, 'room:closed', (d) => d.roomId === r.id);
  const closedB = once(b, 'room:closed', (d) => d.roomId === r.id);
  const [ca, cb] = await Promise.all([closedA, closedB]);
  assert.equal(ca.reason, 'NOT_STARTED');
  assert.equal(cb.reason, 'NOT_STARTED');
  assert.equal((await a.call('GET', '/rooms/current')).roomId ?? null, null);
  // both may create or join another room right away
  const again = await room(b, [a]);
  await b.emit('room:leave', { roomId: again.id });
  console.log('room not started in time: closed and players released OK');
}

// 6) «حذف گفتگو»: only for me; a new message brings it back with only the new messages
{
  await a.call('POST', '/friends', { code: b.me.friendCode }).catch(() => undefined);
  const chat = await a.call('POST', `/friends/${b.me.id}/chat`);
  const convId = chat.id ?? chat.conversationId;
  await a.call('POST', `/chats/${convId}/messages`, { body: 'Hallo Omid', clientId: `cx-${run}-${Date.now()}` });
  assert.ok((await a.call('GET', '/chats')).items.some((x) => x.id === convId));
  await a.call('DELETE', `/chats/${convId}`);
  assert.ok(!(await a.call('GET', '/chats')).items.some((x) => x.id === convId), 'gone from my list');
  assert.ok((await b.call('GET', '/chats')).items.some((x) => x.id === convId), 'the other still has it');
  assert.equal((await a.call('GET', `/chats/${convId}`)).messages.length, 0);
  await b.call('POST', `/chats/${convId}/messages`, { body: 'Hallo Lena!', clientId: `cy-${run}-${Date.now()}` });
  const mine = (await a.call('GET', '/chats')).items.find((x) => x.id === convId);
  assert.ok(mine, 'a new message brings the chat back');
  assert.equal(mine.unread, 1);
  const msgs = (await a.call('GET', `/chats/${convId}`)).messages;
  assert.deepEqual(msgs.map((m) => m.body), ['Hallo Lena!']);
  await assert.rejects(c.call('DELETE', `/chats/${convId}`), /403/);
  console.log('delete chat for me only OK');
}

// 7) the daily challenge does not bring back questions answered correctly before (wrong ones may return)
{
  const correctKeys = new Set();
  const wrongKeys = new Set();
  await db.query(`update rooms set daily_date = '2000-01-01' where kind = 'DAILY' and daily_date >= to_char(now() - interval '3 day', 'YYYY-MM-DD') and id in (select room_id from room_players where user_id = $1)`, [c.me.id]);
  for (let day = 0; day < 3; day++) {
    const { roomId } = await c.call('POST', '/daily');
    const [{ questions }] = (await db.query('select questions from rooms where id = $1', [roomId])).rows;
    for (const q of questions) assert.ok(!correctKeys.has(q.key), `daily ${day + 1} repeated a mastered question ${q.key}`);
    const sync = await c.emit('room:join', { roomId });
    await sleep(sync.data.room.startAt - sync.data.room.serverNow + 60);
    // answer: first one wrong on purpose, the rest right
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const choice = i === 0 ? (q.correctIndex + 1) % q.options.length : q.correctIndex;
      const r = await c.emit('game:answer', { roomId, index: i, choice });
      assert.ok(r.ok, JSON.stringify(r));
      (i === 0 ? wrongKeys : correctKeys).add(q.key);
      if (i === 0) correctKeys.delete(q.key);
    }
    await sleep(900);
    // pretend the day is over
    await db.query(`update rooms set daily_date = to_char(now() - interval '${day + 1} day', 'YYYY-MM-DD') where id = $1`, [roomId]);
    await c.emit('room:leave', { roomId });
  }
  console.log(`daily challenge: 3 days, no question answered correctly came back (${correctKeys.size} mastered) OK`);
  await db.query(`update users set last_daily_date = null, streak = 0 where id = $1`, [c.me.id]);
}

for (const p of players) p.socket.close();
await db.end();
console.log('LIFECYCLE OK');
