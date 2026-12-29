import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import WebSocket from 'ws';
import { createApp } from '../server/index.js';
import { createStore } from '../server/store.js';
import { createIceProvider } from '../server/turn.js';
import { newDb } from 'pg-mem';
import { areNeighbors, SEATS } from '../shared/layout.js';

async function boot(options) {
  const app = createApp({ graceMs: 150, ringMs: 300, ...options });
  await new Promise((r) => app.server.listen(0, r));
  const url = `ws://127.0.0.1:${app.server.address().port}/ws`;
  return { ...app, url };
}

/** 테스트용 클라이언트: 받은 메시지를 쌓아 두고 조건에 맞는 메시지를 기다린다 */
function connect(url, session = crypto.randomUUID(), extra = {}) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    const i = waiters.findIndex((w) => w.pred(msg));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else inbox.push(msg);
  });
  const next = (pred, label = 'message') =>
    new Promise((resolve, reject) => {
      const i = inbox.findIndex(pred);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), 2000);
      waiters.push({ pred, resolve: (m) => (clearTimeout(t), resolve(m)) });
    });
  const type = (t) => next((m) => m.type === t, t);
  const sendMsg = (msg) => ws.send(JSON.stringify(msg));
  const ready = new Promise((r) => ws.on('open', r)).then(() => {
    sendMsg({ type: 'hello', session, ...extra });
    return type('welcome');
  });
  return { ws, session, next, type, send: sendMsg, ready, inbox };
}

async function enter(url, gender, name) {
  const c = connect(url);
  c.me = await c.ready;
  c.send({ type: 'join', gender, name, drink: 'beer', color: 1 });
  return c;
}

test('입장 → 옆자리 배정 → 1:1 채팅 → 통화 시그널 중계', async () => {
  const app = await boot();
  try {
    const a = await enter(app.url, 'm', '철수');
    const sa = await a.type('seated');
    const b = await enter(app.url, 'f', '영희');
    const sb = await b.type('seated');
    assert.ok(areNeighbors(sa.seatId, sb.seatId));

    // 1:1 채팅
    a.send({ type: 'chat', scope: 'dm', to: b.me.id, text: '  안녕하세요\n<b>!</b> ' });
    const got = await b.next((m) => m.type === 'chat');
    assert.equal(got.text, '안녕하세요 <b>!</b>');
    assert.equal(got.from, a.me.id);
    assert.equal(got.scope, 'dm');

    // 통화 성립 전에는 rtc 중계 안 됨
    a.send({ type: 'rtc', to: b.me.id, data: { sdp: 'x' } });
    a.send({ type: 'call', action: 'invite', to: b.me.id });
    assert.equal((await b.next((m) => m.type === 'call')).action, 'invite');
    assert.equal((await a.next((m) => m.type === 'call')).action, 'ringing');
    b.send({ type: 'call', action: 'accept', to: a.me.id });
    assert.equal((await a.next((m) => m.type === 'call')).action, 'accept');
    a.send({ type: 'rtc', to: b.me.id, data: { sdp: { type: 'offer' } } });
    const rtc = await b.type('rtc');
    assert.deepEqual(rtc.data, { sdp: { type: 'offer' } });
    assert.equal(rtc.from, a.me.id);

    // 통화 중 표시가 상태에 반영
    const st = await a.next((m) => m.type === 'state' && m.users.some((u) => u.busy));
    assert.equal(st.users.filter((u) => u.busy).length, 2);

    // 끊기
    b.send({ type: 'call', action: 'end' });
    const end = await a.next((m) => m.type === 'call' && m.action === 'end');
    assert.equal(end.reason, 'hangup');
  } finally {
    await app.close();
  }
});

test('성비 대기열: 대기 순번 안내 후 이성 입장 시 자동 착석', async () => {
  const app = await boot({ maxGap: 1 });
  try {
    const m1 = await enter(app.url, 'm', '남1');
    await m1.type('seated');
    const m2 = await enter(app.url, 'm', '남2');
    await m2.type('waiting');
    const q = await m2.type('queue');
    assert.equal(q.position, 1);
    assert.equal(q.reason, 'ratio');

    const f1 = await enter(app.url, 'f', '여1');
    await f1.type('seated');
    const seated = await m2.type('seated');
    assert.equal(seated.fromQueue, true);
    assert.deepEqual(app.bar.counts(), { m: 2, f: 1 });
  } finally {
    await app.close();
  }
});

test('옆자리가 아니면 채팅·통화 불가, 통화 무응답은 시간 초과', async () => {
  const app = await boot({ maxGap: 5 });
  try {
    const a = await enter(app.url, 'm', 'a');
    await a.type('seated');
    const b = await enter(app.url, 'f', 'b');
    await b.type('seated');
    const c = await enter(app.url, 'm', 'c');
    const sc = await c.type('seated');
    // c 는 b 옆, a 와는 옆자리가 아님
    assert.ok(!areNeighbors(sc.seatId, app.bar.seatOf(a.me.id)));
    c.send({ type: 'chat', scope: 'dm', to: a.me.id, text: 'hi' });
    assert.equal((await c.type('error')).code, 'not_neighbor');
    c.send({ type: 'call', action: 'invite', to: a.me.id });
    assert.equal((await c.type('error')).code, 'not_neighbor');

    // 바 전체 채팅은 같은 바 모두에게
    c.send({ type: 'chat', scope: 'bar', text: '건배!' });
    assert.equal((await a.next((m) => m.type === 'chat')).text, '건배!');

    // 무응답 → timeout
    c.send({ type: 'call', action: 'invite', to: b.me.id });
    await b.next((m) => m.type === 'call' && m.action === 'invite');
    const end = await c.next((m) => m.type === 'call' && m.action === 'end');
    assert.equal(end.reason, 'timeout');
    assert.equal((await b.next((m) => m.type === 'call' && m.action === 'end')).reason, 'timeout');
  } finally {
    await app.close();
  }
});

test('재접속하면 자리를 유지하고, 오래 끊기면 자리가 비워진다', async () => {
  const app = await boot({ graceMs: 200 });
  try {
    const a = await enter(app.url, 'm', 'a');
    const seat = (await a.type('seated')).seatId;
    a.ws.close();
    await new Promise((r) => setTimeout(r, 50));
    const again = connect(app.url, a.session);
    const w = await again.ready;
    assert.equal(w.status, 'seated');
    assert.equal(w.seatId, seat);
    assert.equal(w.id, a.me.id);

    again.ws.close();
    await new Promise((r) => setTimeout(r, 350));
    assert.deepEqual(app.bar.counts(), { m: 0, f: 0 });
  } finally {
    await app.close();
  }
});

test('통화 중 연결이 잠깐 끊겨도 통화는 유지되고, 돌아오지 않으면 끊긴다', async () => {
  const app = await boot({ graceMs: 200 });
  try {
    const a = await enter(app.url, 'm', 'a');
    await a.type('seated');
    const b = await enter(app.url, 'f', 'b');
    await b.type('seated');
    a.send({ type: 'call', action: 'invite', to: b.me.id });
    await b.next((m) => m.type === 'call' && m.action === 'invite');
    b.send({ type: 'call', action: 'accept', to: a.me.id });
    await a.next((m) => m.type === 'call' && m.action === 'accept');

    a.ws.close();
    await new Promise((r) => setTimeout(r, 50));
    const again = connect(app.url, a.session);
    assert.equal((await again.ready).callPeer, b.me.id, '재접속하면 통화 상대가 그대로');
    again.send({ type: 'rtc', to: b.me.id, data: { candidate: 'x' } });
    assert.deepEqual((await b.type('rtc')).data, { candidate: 'x' });

    again.ws.close();
    const end = await b.next((m) => m.type === 'call' && m.action === 'end');
    assert.equal(end.reason, 'left');
  } finally {
    await app.close();
  }
});

test('잘못된 입력은 무시되고 서버가 죽지 않는다', async () => {
  const app = await boot();
  try {
    const a = connect(app.url);
    await a.ready;
    a.ws.send('not json');
    a.send({ type: '__proto__' });
    a.send({ type: 'constructor' });
    a.send({ type: 'join', gender: 'x' });
    assert.equal((await a.type('error')).code, 'bad_request');
    a.send({ type: 'join', gender: 'f', name: 'ㅋ'.repeat(50), drink: 'nope', color: 99 });
    const s = await a.type('seated');
    assert.equal([...s.profile.name].length, 12);
    assert.equal(s.profile.drink, null, '첫 잔은 앉은 뒤에 주문한다');
    a.send({ type: 'move', seatId: 'zzz' });
    assert.equal((await a.type('error')).code, 'move_failed');
  } finally {
    await app.close();
  }
});

// ---------- 코인 · 체류 시간 ----------
const DAY = 24 * 3600e3;
const MIN = 60e3;
const device = () => crypto.randomUUID();
const wallet = (c, pred = () => true) => c.next((m) => m.type === 'wallet' && pred(m), 'wallet');

test('코인은 하루에 한 번만 지급되고, 주문할 때마다 값을 내고 그 잔의 시간만큼 머문다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3); // 한국 시간 정오
  const app = await boot({ now: () => clock, dailyCoins: 20, coinCap: 40, tickMs: 20 });
  try {
    const dev = device();
    const a = connect(app.url, undefined, { device: dev });
    await a.ready;
    const w0 = await wallet(a);
    assert.equal(w0.balance, 20);
    assert.equal(w0.granted, true);

    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    const w1 = await wallet(a);
    assert.equal(w1.balance, 20, '앉는 것만으로는 코인이 줄지 않는다');
    assert.equal(w1.orderBy, clock + 3 * MIN, '3분 안에 주문해야 한다');

    a.send({ type: 'order', drink: 'mojito' }); // 5코인 · 20분
    const w2 = await wallet(a);
    assert.equal(w2.balance, 15);
    assert.equal(w2.stayUntil, clock + 20 * MIN);

    clock += 10 * MIN;
    a.send({ type: 'order', drink: 'shirley' }); // 3코인 · 15분 → 남은 10분 + 15분
    const w3 = await wallet(a);
    assert.equal(w3.balance, 12);
    assert.equal(w3.stayUntil, clock + 25 * MIN);

    // 같은 날 다시 접속해도 추가 지급 없음, 같은 기기로 두 자리를 차지할 수 없음
    const again = connect(app.url, undefined, { device: dev });
    await again.ready;
    const w4 = await wallet(again);
    assert.equal(w4.balance, 12);
    assert.equal(w4.granted, false);
    again.send({ type: 'join', gender: 'm', name: 'b', color: 0 });
    assert.equal((await again.type('error')).code, 'duplicate');

    // 다음 날: 접속 중이어도 한 번 지급 (상한 40)
    clock += DAY - 20 * MIN;
    const w5 = await wallet(again, (m) => m.granted);
    assert.equal(w5.balance, 32);
  } finally {
    await app.close();
  }
});

test('앉은 뒤 3분 안에 주문하지 않으면 쫓겨나고, 한동안 다시 올라올 수 없다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3);
  const app = await boot({ now: () => clock, tickMs: 20 });
  try {
    const a = connect(app.url, undefined, { device: device() });
    await a.ready;
    a.send({ type: 'join', gender: 'f', name: 'a', color: 0 });
    await a.type('seated');

    // 나갔다 다시 와도 주문 마감은 늘어나지 않는다
    clock += 2 * MIN;
    a.send({ type: 'leave' });
    await a.type('left');
    a.send({ type: 'join', gender: 'f', name: 'a', color: 0 });
    await a.type('seated');
    assert.equal((await wallet(a, (m) => m.now === clock)).orderBy, clock + 1 * MIN);

    clock += 61e3;
    assert.equal((await a.type('left')).reason, 'noorder');
    assert.deepEqual(app.bar.counts(), { m: 0, f: 0 });

    a.send({ type: 'join', gender: 'f', name: 'a', color: 0 });
    assert.equal((await a.type('error')).code, 'cooldown');
    clock += 5 * MIN;
    a.send({ type: 'join', gender: 'f', name: 'a', color: 0 });
    await a.type('seated');
  } finally {
    await app.close();
  }
});

test('산 시간이 끝나면 나가야 하고, 남은 시간 안에는 나갔다 와도 다시 주문할 필요가 없다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3);
  const app = await boot({ now: () => clock, tickMs: 20 });
  try {
    const a = connect(app.url, undefined, { device: device() });
    await a.ready;
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    a.send({ type: 'order', drink: 'gintonic' }); // 4코인 · 15분
    await wallet(a, (m) => m.balance === 16);

    clock += 5 * MIN;
    a.send({ type: 'leave' });
    await a.type('left');
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    clock += 4 * MIN; // 주문 없이 3분이 지나도 산 시간이 남아 있으면 그대로
    await new Promise((r) => setTimeout(r, 80));
    assert.deepEqual(app.bar.counts(), { m: 1, f: 0 });

    clock += 7 * MIN;
    assert.equal((await a.type('left')).reason, 'timeup');
  } finally {
    await app.close();
  }
});

test('코인이 모자라면 주문도 입장도 거절된다', async () => {
  const clock = Date.UTC(2026, 10, 18, 3);
  const app = await boot({ now: () => clock, dailyCoins: 8 });
  try {
    const a = connect(app.url, undefined, { device: device() });
    await a.ready;
    a.send({ type: 'join', gender: 'f', name: 'a', color: 0 });
    await a.type('seated');
    a.send({ type: 'order', drink: 'martini' }); // 7코인
    await wallet(a, (m) => m.balance === 1);
    a.send({ type: 'order', drink: 'gintonic' });
    assert.equal((await a.type('error')).code, 'no_coins');

    const poor = connect(app.url, undefined, { device: device() });
    await poor.ready;
    [...app.wallets.values()].at(-1).balance = 2; // 가장 싼 잔(3코인)도 못 사는 손님
    poor.send({ type: 'join', gender: 'm', name: 'p', color: 0 });
    assert.equal((await poor.type('error')).code, 'no_coins');
  } finally {
    await app.close();
  }
});

test('직원 부르기는 모두에게 전달된다', async () => {
  const app = await boot();
  try {
    const a = await enter(app.url, 'm', 'a');
    await a.type('seated');
    const b = await enter(app.url, 'f', 'b');
    await b.type('seated');
    a.send({ type: 'emote', kind: 'call' });
    const e = await b.next((m) => m.type === 'emote');
    assert.equal(e.kind, 'call');
    assert.equal(e.from, a.me.id);
  } finally {
    await app.close();
  }
});

test('서버가 재시작돼도 서명된 지갑 사본으로 잔액과 지급 기록이 이어지고, 위조는 통하지 않는다', async () => {
  const clock = Date.UTC(2026, 10, 18, 3);
  const opts = { now: () => clock, walletSecret: 'test-secret' };
  const dev = device();
  let token;
  const first = await boot(opts);
  try {
    const a = connect(first.url, undefined, { device: dev });
    await a.ready;
    a.send({ type: 'join', gender: 'f', name: 'a', color: 0 });
    await a.type('seated');
    a.send({ type: 'order', drink: 'negroni' }); // 6코인
    token = (await wallet(a, (m) => m.balance === 14)).token;
  } finally {
    await first.close();
  }
  const second = await boot(opts);
  try {
    const b = connect(second.url, undefined, { device: dev, wallet: token });
    await b.ready;
    const w = await wallet(b);
    assert.equal(w.balance, 14, '오늘 이미 받았으므로 다시 지급하지 않는다');
    assert.equal(w.granted, false);
    assert.equal(w.stayUntil, clock + 25 * MIN, '산 시간도 이어진다');

    const forged = { data: token.data.replace('"balance":14', '"balance":40'), sig: token.sig };
    const c = connect(second.url, undefined, { device: device(), wallet: forged });
    await c.ready;
    assert.equal((await wallet(c)).balance, 20, '위조된 사본은 무시하고 새 지갑으로');
  } finally {
    await second.close();
  }
});

test('탭을 닫고 바로 다시 열면(같은 기기, 새 세션) 옛 자리를 비우고 바로 들어온다', async () => {
  const app = await boot({ graceMs: 5000 });
  try {
    const dev = device();
    const a = connect(app.url, undefined, { device: dev });
    await a.ready;
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    a.ws.close(); // 탭 닫음 → 서버는 잠시 자리를 지켜 준다
    await new Promise((r) => setTimeout(r, 50));
    const b = connect(app.url, undefined, { device: dev });
    await b.ready;
    b.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await b.type('seated');
    assert.deepEqual(app.bar.counts(), { m: 1, f: 0 }, '옛 탭의 자리는 정리되고 새 탭만 앉아 있다');

    // 살아 있는 탭이 있으면 여전히 막는다
    const c = connect(app.url, undefined, { device: dev });
    await c.ready;
    c.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    assert.equal((await c.type('error')).code, 'duplicate');
  } finally {
    await app.close();
  }
});

test('줄 서는 동안에는 주문 마감이 멈추고, 앉으면 남은 시간부터 이어진다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3);
  const app = await boot({ now: () => clock, maxGap: 1, tickMs: 20 });
  try {
    const a = connect(app.url, undefined, { device: device() });
    const am = await a.ready;
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    await wallet(a, (m) => m.orderBy === clock + 3 * MIN);

    clock += 1 * MIN; // 1분 쓰고 나갔다가
    a.send({ type: 'leave' });
    await a.type('left');
    const other = connect(app.url, undefined, { device: device() });
    await other.ready;
    other.send({ type: 'join', gender: 'm', name: 'o', color: 0 }); // 남성이 먼저 앉아 성비가 기움
    await other.type('seated');
    other.send({ type: 'order', drink: 'martini' }); // 30분 머문다
    await wallet(other, (m) => m.stayUntil > 0);
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('waiting');

    clock += 10 * MIN; // 오래 기다려도 마감은 줄지 않는다
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(app.bar.queueInfo(am.id), { position: 1, total: 1, reason: 'ratio' });

    const f = connect(app.url, undefined, { device: device() });
    await f.ready;
    f.send({ type: 'join', gender: 'f', name: 'f', color: 0 });
    await f.type('seated');
    await a.type('seated');
    const w = await wallet(a, (m) => m.orderBy > 0);
    assert.equal(w.orderBy, clock + 2 * MIN, '남아 있던 2분이 그대로');
  } finally {
    await app.close();
  }
});

test('줄 서는 사이 산 시간이 끝났는데 코인도 없으면 앉히지 않고 돌려보낸다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3);
  // 20분을 건너뛸 때 자리를 지키는 다른 손님까지 첫 주문 마감으로 퇴장하지 않게 한다.
  const app = await boot({ now: () => clock, maxGap: 1, dailyCoins: 3, tickMs: 20, orderGraceMs: 30 * MIN });
  try {
    const a = connect(app.url, undefined, { device: device() });
    await a.ready;
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    a.send({ type: 'order', drink: 'shirley' }); // 3코인 전부 → 15분
    await wallet(a, (m) => m.balance === 0);
    a.send({ type: 'leave' });
    await a.type('left');
    const other = connect(app.url, undefined, { device: device() });
    await other.ready;
    other.send({ type: 'join', gender: 'm', name: 'o', color: 0 });
    await other.type('seated');
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 }); // 산 시간이 있어 줄에는 설 수 있다
    await a.type('waiting');

    clock += 20 * MIN; // 기다리는 동안 산 시간이 끝남
    const f = connect(app.url, undefined, { device: device() });
    await f.ready;
    f.send({ type: 'join', gender: 'f', name: 'f', color: 0 });
    await f.type('seated');
    assert.equal((await a.type('left')).reason, 'no_coins');
    assert.deepEqual(app.bar.counts(), { m: 1, f: 1 });
  } finally {
    await app.close();
  }
});

test('통화가 서버 쪽 사정으로 끝나면(자리 이동·퇴장) 양쪽 모두 알림을 받는다', async () => {
  const app = await boot({ maxGap: 5 });
  try {
    const a = await enter(app.url, 'm', 'a');
    await a.type('seated');
    const b = await enter(app.url, 'f', 'b');
    await b.type('seated');
    a.send({ type: 'call', action: 'invite', to: b.me.id });
    await b.next((m) => m.type === 'call' && m.action === 'invite');
    b.send({ type: 'call', action: 'accept', to: a.me.id });
    await a.next((m) => m.type === 'call' && m.action === 'accept');
    const free = SEATS.find((s) => s.gender === 'm' && s.id !== app.bar.seatOf(a.me.id) && !app.bar.userAt(s.id)).id;
    a.send({ type: 'move', seatId: free });
    const mine = await a.next((m) => m.type === 'call' && m.action === 'end');
    assert.equal(mine.reason, 'moved');
    assert.equal(mine.from, b.me.id);
    assert.equal((await b.next((m) => m.type === 'call' && m.action === 'end')).reason, 'moved');
  } finally {
    await app.close();
  }
});

// ---------- DB 저장소 · TURN ----------
test('DB 가 있으면 코인·산 시간·주문 마감이 서버를 재시작해도 그대로이고, 옛 사본으로 되돌릴 수 없다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3);
  const { Pool } = newDb().adapters.createPg();
  const pool = new Pool();
  const dev = device();
  let oldToken;
  const first = await boot({ now: () => clock, store: createStore({ pool }) });
  try {
    const a = connect(first.url, undefined, { device: dev });
    await a.ready;
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    oldToken = (await wallet(a, (m) => m.balance === 20)).token;
    a.send({ type: 'order', drink: 'martini' }); // 7코인 · 30분
    await wallet(a, (m) => m.balance === 13);
  } finally {
    await first.close();
  }
  const { rows } = await pool.query('SELECT balance, stay_until FROM wallets WHERE device = $1', [dev]);
  assert.equal(rows[0].balance, 13);
  assert.equal(Number(rows[0].stay_until), clock + 30 * MIN);

  clock += 5 * MIN;
  const second = await boot({ now: () => clock, store: createStore({ pool }) });
  try {
    // 코인을 쓰기 전의 사본을 내밀어도 DB 가 우선
    const b = connect(second.url, undefined, { device: dev, wallet: oldToken });
    await b.ready;
    const w = await wallet(b);
    assert.equal(w.balance, 13);
    assert.equal(w.stayUntil, clock + 25 * MIN);
    assert.equal(w.granted, false);
    b.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await b.type('seated');
    assert.equal((await wallet(b)).orderBy, 0, '산 시간이 남아 있어 주문 마감이 없다');
  } finally {
    await second.close();
  }
});

test('주문 없이 쫓겨난 뒤의 재입장 제한도 DB 에 남는다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3);
  const { Pool } = newDb().adapters.createPg();
  const pool = new Pool();
  const dev = device();
  const first = await boot({ now: () => clock, store: createStore({ pool }), tickMs: 20 });
  try {
    const a = connect(first.url, undefined, { device: dev });
    await a.ready;
    a.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    await a.type('seated');
    clock += 4 * MIN;
    assert.equal((await a.type('left')).reason, 'noorder');
  } finally {
    await first.close();
  }
  const second = await boot({ now: () => clock, store: createStore({ pool }) });
  try {
    const b = connect(second.url, undefined, { device: dev });
    await b.ready;
    b.send({ type: 'join', gender: 'm', name: 'a', color: 0 });
    assert.equal((await b.type('error')).code, 'cooldown');
  } finally {
    await second.close();
  }
});

test('Cloudflare TURN 키가 있으면 접속할 때 TURN 자격을 받아 건네고, 실패하면 STUN 으로 넘어간다', async () => {
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    if (calls === 1) return { ok: true, json: async () => ({ iceServers: { urls: ['turn:turn.example:3478'], username: 'u', credential: 'c' } }) };
    return { ok: false, status: 500 };
  };
  const ice = createIceProvider({ keyId: 'k', keyToken: 't', fetchFn, log: () => {} });
  const app = await boot({ ice });
  try {
    const a = connect(app.url);
    const w1 = await a.ready;
    assert.ok(w1.iceServers.some((s) => String(s.urls).startsWith('turn:')), 'TURN 서버가 포함된다');
    const b = connect(app.url);
    await b.ready;
    assert.equal(calls, 1, '유효한 동안에는 다시 요청하지 않는다');
  } finally {
    await app.close();
  }
  const broken = createIceProvider({ keyId: 'k', keyToken: 't', fetchFn: async () => ({ ok: false, status: 403 }), log: () => {} });
  const servers = await broken.get();
  assert.ok(servers.every((s) => !String(s.urls).startsWith('turn:')) && servers.length > 0, 'STUN 만으로 계속 동작');
});

test('DB 가 있으면 서버 인스턴스끼리 서로를 알아보고 전체 인원을 합산한다', async () => {
  let clock = Date.UTC(2026, 10, 18, 3);
  const { Pool } = newDb().adapters.createPg();
  const pool = new Pool();
  const a = await boot({ now: () => clock, store: createStore({ pool }), heartbeatMs: 30 });
  const b = await boot({ now: () => clock, store: createStore({ pool }), heartbeatMs: 30 });
  try {
    const x = await enter(a.url, 'm', 'x');
    await x.type('seated');
    const y = await enter(b.url, 'f', 'y');
    await y.type('seated');
    await new Promise((r) => setTimeout(r, 120));
    const res = await fetch(`http://127.0.0.1:${a.server.address().port}/api/status`);
    const s = await res.json();
    assert.deepEqual(s.counts, { m: 1, f: 0 });
    assert.deepEqual(s.elsewhere, { instances: 2, guests: 1 }, '다른 인스턴스의 손님 1명');
  } finally {
    await a.close();
    await b.close();
  }
});

// ---------- 검색엔진·대표 주소 ----------
test('robots.txt 와 sitemap.xml 은 대표 주소를 가리키고, 첫 화면에는 소유 확인 메타태그가 끼워진다', async () => {
  const s = await boot({ siteUrl: 'https://bar.example', redirectHosts: [], redirectVercelHosts: false, siteVerification: { naver: 'nv-123', google: 'g-"456' } });
  const base = `http://127.0.0.1:${s.server.address().port}`;
  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.headers.get('content-type').split(';')[0], 'text/plain');
  const robotsText = await robots.text();
  assert.match(robotsText, /Disallow: \/api\//);
  assert.match(robotsText, /Sitemap: https:\/\/bar\.example\/sitemap\.xml/);
  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  assert.match(sitemap, /<loc>https:\/\/bar\.example\/<\/loc>/);
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /<link rel="canonical" href="https:\/\/bar\.example\/" \/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/bar\.example\/img\/og\.png" \/>/);
  assert.match(html, /<meta name="naver-site-verification" content="nv-123" \/>/);
  assert.match(html, /<meta name="google-site-verification" content="g-&quot;456" \/>/); // 값은 이스케이프된다
  assert.doesNotMatch(html, /onsulba\.starberry\.studio/);
  await s.close();
});

test('옛 주소로 들어온 페이지 요청은 대표 주소로 301 이동하고, 상태·API 는 그대로 응답한다', async () => {
  const s = await boot({ siteUrl: 'https://bar.example', redirectHosts: ['old.example', 'bar.example'], redirectVercelHosts: true });
  const base = `http://127.0.0.1:${s.server.address().port}`;
  const r = await fetch(`${base}/?x=1`, { headers: { 'x-forwarded-host': 'old.example' }, redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'https://bar.example/?x=1');
  const v = await fetch(`${base}/`, { headers: { 'x-forwarded-host': 'bar-abc123-team.vercel.app' }, redirect: 'manual' });
  assert.equal(v.status, 301, 'Vercel 기본 주소도 대표 주소로');
  const ok = await fetch(`${base}/`, { headers: { 'x-forwarded-host': 'bar.example' }, redirect: 'manual' });
  assert.equal(ok.status, 200);
  const health = await fetch(`${base}/healthz`, { headers: { 'x-forwarded-host': 'old.example' }, redirect: 'manual' });
  assert.equal(health.status, 200);
  const status = await fetch(`${base}/api/status`, { headers: { 'x-forwarded-host': 'old.example' }, redirect: 'manual' });
  assert.equal(status.status, 200);
  await s.close();
});

test('소유 확인 코드가 없으면 메타태그 없이, 기본 대표 주소로 첫 화면이 나간다', async () => {
  const s = await boot({ redirectHosts: [], redirectVercelHosts: false });
  const base = `http://127.0.0.1:${s.server.address().port}`;
  const html = await (await fetch(`${base}/`)).text();
  assert.doesNotMatch(html, /site-verification/);
  assert.match(html, /<link rel="canonical" href="https:\/\/onsulba\.starberry\.studio\/" \/>/);
  const fav = await fetch(`${base}/favicon.ico`);
  assert.equal(fav.status, 200);
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  const brand = '스타베리 온술바';
  assert.equal(manifest.name, brand);
  assert.equal(manifest.short_name, brand);
  assert.ok(html.includes(`<title>${brand}</title>`));
  assert.ok(html.includes(`class="brand">${brand}`));
  assert.ok(html.includes(`class="menu-brand">${brand}`));
  for (const key of ['og:title', 'og:site_name', 'twitter:title', 'application-name', 'apple-mobile-web-app-title']) {
    assert.ok(html.includes(`"${key}" content="${brand}"`), key);
  }
  assert.doesNotMatch(html, /달의 정원|MOON GARDEN|간판 없는/);
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  for (const type of ['WebSite', 'WebApplication']) assert.equal(graph.find((item) => item['@type'] === type).name, brand);
  await s.close();
});

test('닉네임 변경은 좌석·주문·지갑·통화·대화 상대를 유지하고 재접속에 반영된다', async () => {
  const app = await boot();
  try {
    const a = await enter(app.url, 'm', '여름');
    const { seatId } = await a.type('seated');
    const b = await enter(app.url, 'f', '소나기');
    await b.type('seated');
    a.send({ type: 'order', drink: 'mojito' });
    const wallet = await a.next((m) => m.type === 'wallet' && m.stayUntil > 0);
    b.send({ type: 'call', action: 'invite', to: a.me.id });
    await a.type('call');
    a.send({ type: 'call', action: 'accept', to: b.me.id });
    await b.next((m) => m.type === 'call' && m.action === 'accept');
    a.send({ type: 'rename', name: '  봄날\n  달빛 ', gender: 'f', color: 5 });
    assert.equal((await a.type('renameResult')).name, '봄날 달빛');
    const state = await b.next((m) => m.type === 'state' && m.users.some((u) => u.name === '봄날 달빛'));
    const user = state.users.find((u) => u.name === '봄날 달빛');
    assert.equal(user.id, a.me.id);
    assert.equal(user.seatId, seatId);
    assert.equal(user.gender, 'm');
    assert.equal(user.color, 1);
    assert.equal(user.drink, 'mojito');
    assert.ok(user.busy);
    a.send({ type: 'chat', scope: 'dm', to: b.me.id, text: '반가워요' });
    const chat = await b.type('chat');
    assert.equal(chat.from, a.me.id);
    assert.equal(chat.name, '봄날 달빛');
    const c = connect(app.url, a.session);
    const restored = await c.ready;
    assert.equal(restored.profile.name, '봄날 달빛');
    assert.equal(restored.seatId, seatId);
    assert.equal(restored.callPeer, b.me.id);
    const after = await c.type('wallet');
    assert.equal(after.balance, wallet.balance);
    assert.equal(after.stayUntil, wallet.stayUntil);
  } finally {
    await app.close();
  }
});

test('대기 중 이름 중복·길이·빈칸과 변경 간격을 검사하고 원래 순번으로 입장한다', async () => {
  let now = Date.now();
  const app = await boot({ maxGap: 1, now: () => now });
  try {
    const a = await enter(app.url, 'm', '달빛');
    await a.type('seated');
    const b = connect(app.url);
    const { id } = await b.ready;
    const rename = async (name) => {
      b.send({ type: 'rename', name });
      return b.type('renameResult');
    };
    assert.ok((await rename('로비')).error);
    b.send({ type: 'join', gender: 'm', name: '달빛' });
    assert.equal((await b.type('waiting')).profile.name, '달빛2');
    const c = await enter(app.url, 'm', '세번째');
    await c.type('waiting');
    for (const bad of [null, ' \u200B ', 'ㅤ', '별'.repeat(13), '달빛'.normalize('NFD')]) {
      assert.ok((await rename(bad)).error);
    }
    assert.equal((await rename('🌙'.repeat(12))).name, '🌙'.repeat(12));
    assert.match((await rename('초승달')).error, /30초/);
    now += 30000;
    assert.equal((await rename('초승달')).name, '초승달');
    const state = await a.next((m) => m.type === 'state' && m.queue[0]?.name === '초승달');
    assert.equal(state.queue[0].id, id);
    const reconnected = connect(app.url, b.session);
    const welcome = await reconnected.ready;
    assert.equal(welcome.status, 'waiting');
    assert.equal(welcome.profile.name, '초승달');
    assert.equal((await reconnected.type('queue')).position, 1);
    const f = await enter(app.url, 'f', '바다');
    await f.type('seated');
    assert.ok((await reconnected.type('seated')).seatId);
  } finally {
    await app.close();
  }
});
