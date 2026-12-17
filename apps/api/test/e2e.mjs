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

// one admin login for the whole run (a phone may ask for a new code only once a minute)
let adminSession;
const adminLogin = async () => (adminSession ??= await login(process.env.ADMIN_PHONE ?? '09120000000'));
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

// ── speed race: only the first correct answer scores; a room lives on between rounds ──
const once = (p, ev) => new Promise((res) => p.socket.once(ev, res));
async function speedAndRooms() {
  const room = await a.call('POST', '/rooms', { name: 'Speed 3s', level: 'A1', isPrivate: true, mode: 'SPEED_RACE', questionCount: 5, durationSec: 60, perQuestionSec: 3 });
  assert.equal(room.settings.perQuestionSec, 3);
  await b.call('POST', '/rooms/by-code', { code: room.code });
  // the host edits the room in the waiting room; a guest may not
  const renamed = new Promise((res) => b.socket.on('room:state', (st) => st.name === 'Blitzrunde' && res(st)));
  await a.call('PATCH', `/rooms/${room.id}`, { name: 'Blitzrunde', settings: { perQuestionSec: 4 } });
  const st = await renamed;
  assert.equal(st.settings.perQuestionSec, 4);
  await assert.rejects(b.call('PATCH', `/rooms/${room.id}`, { name: 'Hack' }), /403/);
  b.socket.off('room:state');

  const results = once(a, 'game:results');
  const start = once(a, 'game:start');
  assert.ok((await a.emit('room:start', { roomId: room.id })).ok);
  const s1 = await start;
  await sleep(s1.startAt - s1.serverNow + 50);
  let q = s1.question;
  const firsts = { a: 0, b: 0 };
  for (let i = 0; i < 5; i++) {
    let ra = await a.emit('game:answer', { roomId: room.id, index: q.index, choice: 0 });
    // an answer that arrives before the question is open on every screen is ignored; send it again
    for (let t = 0; t < 10 && ra.ok && ra.data.stale; t++) {
      await sleep(150);
      ra = await a.emit('game:answer', { roomId: room.id, index: q.index, choice: 0 });
    }
    assert.ok(ra.ok && !ra.data.stale, JSON.stringify(ra));
    const ci = ra.data.correctIndex;
    const rb = await b.emit('game:answer', { roomId: room.id, index: q.index, choice: ci });
    assert.ok(rb.ok, JSON.stringify(rb));
    if (ra.data.correct) {
      firsts.a++;
      assert.equal(rb.data.taken, true, 'second correct answer must not score');
      assert.ok(!rb.data.points);
    } else {
      firsts.b++;
      assert.equal(rb.data.correct, true);
      assert.equal(rb.data.points, 100);
    }
    if (i < 4) {
      const ev = await once(a, 'game:question');
      await sleep(ev.qStartAt - ev.serverNow + 50);
      q = ev.question;
    }
  }
  const res = await results;
  const pts = Object.fromEntries(res.results.map((r) => [r.user.displayName, r.points]));
  assert.equal(pts.Sara, firsts.a * 100);
  assert.equal(pts.Reza, firsts.b * 100);
  console.log('speed race: only first correct scores OK', JSON.stringify(pts));

  // another round: the guest asks, everybody is back in the same room, a new game id
  const backA = once(a, 'room:rematch');
  const r2 = await b.emit('room:rematch', { roomId: room.id });
  assert.ok(r2.ok, JSON.stringify(r2));
  const rm = await backA;
  assert.equal(rm.roomId, room.id);
  const cur = await a.call('GET', '/rooms/current');
  assert.equal(cur.roomId, room.id);
  const sync = await b.emit('room:sync', { roomId: room.id });
  assert.equal(sync.data.room.status, 'WAITING');
  assert.notEqual(sync.data.room.gameId, res.gameId);
  assert.equal(sync.data.room.players.length, 2);
  console.log('rematch keeps the same room OK');

  // the host leaves: the room closes and the guest is released
  const closed = once(b, 'room:closed');
  await a.emit('room:leave', { roomId: room.id });
  assert.equal((await closed).reason, 'HOST_LEFT');
  const lobby = await b.emit('lobby:list');
  assert.ok(!lobby.data.find((r) => r.id === room.id));
  const bcur = await b.call('GET', '/rooms/current');
  assert.ok(!bcur.roomId);
  console.log('host leaving closes the room OK');

  // admin deletes a room; its players are released
  const admin = await adminLogin();
  const r3 = await b.call('POST', '/rooms', { name: 'Admin del', level: 'A1', isPrivate: false, mode: 'CLASSIC', types: ['ARTICLE'], questionCount: 5, durationSec: 120 });
  const closed2 = once(b, 'room:closed');
  await admin.call('POST', `/admin/rooms/${r3.id}/close`);
  assert.equal((await closed2).reason, 'ADMIN');
  console.log('admin room delete OK');

  // only the chosen question types; MIX and PICTURE build fine
  for (const [mode, types, check] of [
    ['CLASSIC', ['ARTICLE'], (qs) => qs.every((x) => x.type === 'ARTICLE')],
    ['CLASSIC', ['PICTURE'], (qs) => qs.every((x) => x.type === 'PICTURE' && /^\/pics\/[a-z0-9-]+\.svg$/.test(x.image))],
    ['MIX', ['VOCAB'], (qs) => new Set(qs.map((x) => x.type)).size >= 2],
  ]) {
    const rr = await b.call('POST', '/rooms', { name: `T ${mode}`, level: 'A1', isPrivate: true, mode, types, questionCount: 12, durationSec: 300 });
    const stt = once(b, 'game:start');
    assert.ok((await b.emit('room:start', { roomId: rr.id })).ok);
    const s = await stt;
    await sleep(s.startAt - s.serverNow + 50);
    const qs = [s.question];
    for (let i = 0; i < 11; i++) {
      const r = await b.emit('game:answer', { roomId: rr.id, index: i, choice: 0 });
      if (r.data?.next) qs.push(r.data.next);
    }
    assert.ok(check(qs), `${mode} ${types} → ${qs.map((x) => x.type).join(',')}`);
    await b.emit('room:leave', { roomId: rr.id });
  }
  console.log('question types, PICTURE and MIX OK');

  // friend requests: decline cancels, accept makes friends
  const meA = await a.call('GET', '/auth/me');
  const meB = await b.call('GET', '/auth/me');
  await a.call('DELETE', `/friends/${meB.id}`).catch(() => undefined);
  const req = once(b, 'friend:request');
  await a.call('POST', '/friends/requests', { userId: meB.id });
  assert.equal((await req).from.id, meA.id);
  assert.equal((await a.call('POST', '/friends/relations', { userIds: [meB.id] }))[meB.id], 'SENT');
  assert.equal((await b.call('POST', '/friends/relations', { userIds: [meA.id] }))[meA.id], 'RECEIVED');
  const declined = once(a, 'friend:declined');
  await b.call('POST', `/friends/requests/${meA.id}/decline`);
  await declined;
  assert.equal((await a.call('POST', '/friends/relations', { userIds: [meB.id] }))[meB.id], 'NONE');
  await a.call('POST', '/friends/requests', { userId: meB.id });
  const added = once(a, 'friend:added');
  await b.call('POST', `/friends/requests/${meA.id}/accept`);
  await added;
  assert.equal((await a.call('POST', '/friends/relations', { userIds: [meB.id] }))[meB.id], 'FRIENDS');
  console.log('friend requests OK');

  // admin writes in a private chat as «مدیر Frage», then deletes the chat
  const { conversationId } = await a.call('POST', `/friends/${meB.id}/chat`);
  await a.call('POST', `/chats/${conversationId}/messages`, { body: 'Hallo!' });
  const got = once(b, 'chat:message');
  await admin.call('POST', `/chats/${conversationId}/messages`, { body: 'پیام مدیر' });
  const gm = await got;
  assert.equal((gm.message ?? gm).asAdmin, true);
  const removed = once(b, 'chat:removed');
  await admin.call('DELETE', `/admin/chats/${conversationId}`);
  await removed;
  assert.ok(!(await b.call('GET', '/chats')).items.find((c) => c.id === conversationId));
  console.log('admin chat send + delete OK');

  // announcements: only for users that exist now, once each
  const ann = once(b, 'announcement:new');
  const row = await admin.call('POST', '/admin/announcements', { title: 'Test', body: 'Hallo alle' });
  await ann;
  assert.ok((await b.call('GET', '/announcements')).find((x) => x.id === row.id));
  assert.ok(!(await admin.call('GET', '/announcements')).find((x) => x.id === row.id), 'the author does not get it');
  await b.call('POST', `/announcements/${row.id}/read`);
  assert.ok(!(await b.call('GET', '/announcements')).find((x) => x.id === row.id));
  const late = await login(`0912${String(Date.now()).slice(-7)}`);
  assert.ok(!(await late.call('GET', '/announcements')).find((x) => x.id === row.id), 'users who sign up later do not get it');
  await admin.call('DELETE', `/admin/announcements/${row.id}`);
  late.socket.close();
  console.log('announcements OK');
}
await speedAndRooms();

// ── content editors: the main admin lets a user add questions and words (nothing else) ──
async function editors() {
  const admin = await adminLogin();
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
