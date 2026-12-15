// End-to-end smoke test: two players log in, play a classic game and a speed race in real time.
// Usage: API running locally with Kavenegar unset (codes go to the log), then: node test/e2e.mjs [logFile]
import { io } from 'socket.io-client';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const API = process.env.API ?? 'http://localhost:4100';
const LOG = process.argv[2] ?? '/tmp/api.log';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(phone, wrongFirst = false) {
  const r = await fetch(`${API}/api/auth/request-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
  assert.equal(r.status, 200, await r.text());
  await sleep(150);
  const m = [...readFileSync(LOG, 'utf8').matchAll(new RegExp(`Login code for ${phone}: (\\d{4})`, 'g'))].pop();
  if (wrongFirst) {
    const wrong = String((Number(m[1]) + 1) % 10000).padStart(4, '0');
    const w = await fetch(`${API}/api/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, code: wrong }) });
    const wb = await w.json();
    assert.equal(w.status, 401);
    assert.equal(wb.code, 'WRONG_CODE');
    assert.equal(wb.attemptsLeft, 4);
  }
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
const b = await login('09122222222', true);
console.log('wrong code then right code OK');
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
// ── friends, invites and chats ──
async function social() {
  const meA = await a.call('GET', '/auth/me');
  const meB = await b.call('GET', '/auth/me');
  assert.match(meA.friendCode, /^\d{6}$/);
  assert.notEqual(meA.friendCode, meB.friendCode);
  await a.call('DELETE', `/friends/${meB.id}`); // clean state for repeated local runs
  await assert.rejects(a.call('POST', '/friends', { code: meA.friendCode }), /400/);
  await assert.rejects(a.call('POST', '/friends', { code: '000000' }), /404/);

  const added = new Promise((res) => b.socket.once('friend:added', res));
  const r = await a.call('POST', '/friends', { code: meB.friendCode });
  assert.equal(r.user.id, meB.id);
  assert.equal((await added).user.id, meA.id);
  assert.ok((await b.call('GET', '/friends')).some((f) => f.id === meA.id), 'friendship is mutual');
  await assert.rejects(a.call('POST', '/friends', { code: meB.friendCode }), /409/);

  // private chat: persistent + real time, with read receipts and resend dedupe
  const { conversationId } = await a.call('POST', `/friends/${meB.id}/chat`);
  assert.equal((await b.call('POST', `/friends/${meA.id}/chat`)).conversationId, conversationId, 'one chat per pair');
  const t0 = Date.now();
  const got = new Promise((res) => b.socket.once('chat:message', res));
  const sent = await a.emit('chat:send', { conversationId, body: 'Hallo Reza! 👋', clientId: 'e2e-1-' + t0 });
  assert.ok(sent.ok, JSON.stringify(sent));
  const ev = await got;
  assert.equal(ev.message.body, 'Hallo Reza! 👋');
  console.log('private message delivered in', Date.now() - t0, 'ms');
  const again = await a.emit('chat:send', { conversationId, body: 'Hallo Reza! 👋', clientId: 'e2e-1-' + t0 });
  assert.equal(again.data.id, sent.data.id, 'a resend with the same clientId is stored once');
  assert.ok((await b.call('GET', '/chats/unread')).unread >= 1);
  const readEv = new Promise((res) => a.socket.once('chat:read', res));
  await b.emit('chat:read', { conversationId, messageId: ev.message.id });
  assert.equal((await readEv).lastReadId, ev.message.id);
  assert.equal((await b.call('GET', '/chats')).items.find((c) => c.id === conversationId).unread, 0);
  const typing = new Promise((res) => a.socket.once('chat:typing', res));
  await b.emit('chat:typing', { conversationId });
  assert.equal((await typing).userId, meB.id);
  const hist = await b.call('GET', `/chats/${conversationId}`);
  assert.ok(hist.messages.some((m) => m.id === sent.data.id), 'messages are stored');
  assert.equal(hist.canSend, true);

  // a stranger cannot read or write
  const c = await login('09123333333');
  await assert.rejects(c.call('GET', `/chats/${conversationId}`), /403/);
  const bad = await c.emit('chat:send', { conversationId, body: 'hi' });
  assert.equal(bad.ok, false);

  // invite a friend to a private room: no code needed, and the room chat stays after it closes
  const room = await a.call('POST', '/rooms', { name: 'Freunde', level: 'A1', isPrivate: true, mode: 'CLASSIC', questionCount: 5, durationSec: 60 });
  const inviteEv = new Promise((res) => b.socket.once('room:invite', res));
  const inv = await a.call('POST', `/rooms/${room.id}/invite`, { userIds: [meB.id, (await c.call('GET', '/auth/me')).id] });
  assert.deepEqual(inv.invited, [meB.id], 'only friends are invited');
  assert.equal((await inviteEv).roomId, room.id);
  const joined = await b.emit('room:join', { roomId: room.id });
  assert.ok(joined.ok, JSON.stringify(joined));
  const strangerJoin = await c.emit('room:join', { roomId: room.id });
  assert.equal(strangerJoin.ok, false, 'uninvited user still needs the code');
  const roomChat = await b.call('GET', `/chats/room/${room.id}`);
  assert.equal(roomChat.kind, 'ROOM');
  assert.equal(roomChat.members.length, 2);
  const roomMsg = new Promise((res) => a.socket.once('chat:message', res));
  assert.ok((await b.emit('chat:send', { conversationId: roomChat.id, body: 'Viel Glück!' })).ok);
  assert.equal((await roomMsg).message.body, 'Viel Glück!');
  await a.emit('room:leave', { roomId: room.id });
  await b.emit('room:leave', { roomId: room.id });
  const after = await b.emit('chat:send', { conversationId: roomChat.id, body: 'GG' });
  assert.ok(after.ok, 'room chat still works after the room is closed');
  assert.ok((await a.call('GET', '/chats')).items.some((x) => x.id === roomChat.id));

  // unfriended: history stays readable but sending stops
  await b.call('DELETE', `/friends/${meA.id}`);
  const blocked = await a.emit('chat:send', { conversationId, body: 'noch da?' });
  assert.equal(blocked.ok, false);
  assert.equal((await a.call('GET', `/chats/${conversationId}`)).canSend, false);
  const push = await a.call('GET', '/push/key');
  assert.ok(push.publicKey.length > 40, 'VAPID key is available');
  c.socket.close();
  console.log('social OK');
}
await social();

// ── content editors: the main admin lets a user add questions and words (nothing else) ──
async function editors() {
  const admin = await login(process.env.ADMIN_PHONE ?? '09120000000');
  const ed = await login('09124444444');
  await ed.call('PATCH', '/auth/profile', { displayName: 'Editor' });
  const edMe = await ed.call('GET', '/auth/me');
  assert.equal(edMe.canEditContent, false);
  await assert.rejects(ed.call('GET', '/admin/questions'), /403/);
  const changed = new Promise((res) => ed.socket.once('me:changed', res));
  await admin.call('POST', `/admin/users/${edMe.id}/editor`, { editor: true });
  await changed;
  const me2 = await ed.call('GET', '/auth/me');
  assert.equal(me2.isEditor, true);
  assert.equal(me2.canEditContent, true);
  assert.equal(me2.isAdmin, false);
  const q = await ed.call('POST', '/admin/questions', { type: 'GRAMMAR', level: 'A1', prompt: 'Ich ___ müde.', options: ['bin', 'bist', 'ist', 'sind'], correctIndex: 0 });
  const w = await ed.call('POST', '/admin/words', { level: 'A1', german: `Testwort${Date.now()}`, article: 'das', persian: 'واژه آزمایشی' });
  const imp = await ed.call('POST', '/admin/words/import', { csv: `A2,Prüfwort${Date.now()},das,,واژه دوم,` });
  assert.equal(imp.imported, 1);
  const list = await ed.call('GET', '/admin/questions?q=müde');
  assert.equal(list.items.find((x) => x.id === q.id)?.createdByName, 'Editor');
  // editing, deleting and the rest of the panel stay with the main admin
  await assert.rejects(ed.call('PATCH', `/admin/questions/${q.id}`, { type: 'GRAMMAR', level: 'A1', prompt: 'x', options: ['a', 'b'], correctIndex: 0 }), /403/);
  await assert.rejects(ed.call('DELETE', `/admin/words/${w.id}`), /403/);
  await assert.rejects(ed.call('GET', '/admin/users'), /403/);
  await assert.rejects(ed.call('GET', '/admin/chats'), /403/);
  await assert.rejects(ed.call('GET', '/admin/overview'), /403/);
  // take the role away again
  await admin.call('POST', `/admin/users/${edMe.id}/editor`, { editor: false });
  await assert.rejects(ed.call('POST', '/admin/questions', { type: 'GRAMMAR', level: 'A1', prompt: 'y', options: ['a', 'b'], correctIndex: 0 }), /403/);
  // the admin can add and edit words repeatedly; a clash with another word gives a clear 409, never a 500
  const base = { level: 'B1', article: null, plural: null, persian: 'تصمیم گرفتن ، تصمیم ( خود را ) گرفتن', example: 'Ich kann mich für keinen von beiden entscheiden.', active: true };
  const w1 = await admin.call('POST', '/admin/words', { ...base, german: `sich prüfen ${Date.now()}` });
  for (let i = 0; i < 5; i++) await admin.call('PATCH', `/admin/words/${w1.id}`, { ...base, german: w1.german, example: `${base.example} ${i}` });
  const w2 = await admin.call('POST', '/admin/words', { ...base, german: `${w1.german} 2` });
  await assert.rejects(admin.call('PATCH', `/admin/words/${w2.id}`, { ...base, german: w1.german }), (e) => /409/.test(e.message) && /قبلاً ثبت شده/.test(e.message));
  await assert.rejects(admin.call('POST', '/admin/words', { ...base, german: w1.german }), (e) => /400/.test(e.message) && /قبلاً ثبت شده/.test(e.message));
  await admin.call('DELETE', `/admin/words/${w1.id}`);
  await admin.call('DELETE', `/admin/words/${w2.id}`);
  await admin.call('DELETE', `/admin/questions/${q.id}`);
  await admin.call('DELETE', `/admin/words/${w.id}`);
  admin.socket.close();
  ed.socket.close();
  console.log('content editors OK');
}
await editors();

a.socket.close();
b.socket.close();
console.log('E2E OK');
