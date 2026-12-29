// 스타베리 온술바 클라이언트: 입장 → (성비 대기) → 착석 → 옆자리와 채팅/통화
import { SEATS, SEAT_BY_ID, neighborSeats, DRINKS, MENU_SECTIONS, WALLET, AVATAR_COLORS, CHARACTER_NAMES } from '/shared/layout.js';
import { cleanNickname, nicknameError, NICK_LIMIT } from '/shared/nickname.js';
import { ZONES, OPTIONS, saveSettings } from './garden-settings.js';
import { SeatMapScene } from './seat-map-scene.js';
import { Net } from './net.js';
import { Voice } from './voice.js';
import { MENU_ART } from './menu-art.js';
import { sfx, unlockAudio } from './sfx.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const GENDER = { m: '남성', f: '여성' };
const SIDE = { left: '왼쪽', right: '오른쪽' };
const drinkOf = (id) => DRINKS.find((d) => d.id === id) || null;
const MIN_PRICE = Math.min(...DRINKS.map((d) => d.price));

const NICK_A = ['조용한', '수줍은', '느긋한', '말랑한', '담백한', '포근한', '엉뚱한', '나른한', '솔직한', '반짝이는'];
const NICK_B = ['하이볼', '소주잔', '맥주거품', '안주왕', '올빼미', '퇴근러', '단골', '달빛', '얼음', '레몬'];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function randomNick(previous) {
  const first = pick(NICK_A);
  const choices = NICK_B.filter((word) => `${first} ${word}` !== previous);
  return `${first} ${pick(choices)}`;
}

const state = {
  phase: 'street', // street(골목) → elevator → arriving(로비 도착) → waiting(문 앞 대기) | seated
  myId: null,
  mySeat: null,
  profile: loadProfile(),
  users: [],
  byId: new Map(),
  neighbors: { left: null, right: null },
  tab: 'bar',
  logs: new Map(), // 'bar' 또는 상대 userId -> 메시지 배열
  unread: new Set(),
  blocked: new Set(),
  moveMode: false,
  view: 'bar',
  wallet: { balance: null, stayUntil: 0, orderBy: 0, skew: 0 }, // 코인, 산 시간의 끝, 첫 주문 마감 (서버 시계 기준)
  calling: false, // 직원을 불러 놓고 기다리는 중
  pendingOrder: null, // 서버 응답을 기다리는 주문
  joinPending: false, // 입장 요청을 보내고 답을 기다리는 중
  lastChat: '', // 마지막으로 보낸 말 (거절되면 되돌려 둔다)
  needOrder: false, // 자리에 앉으면 바로 직원을 불러야 하는지
};

function loadProfile() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('onsulba.profile') || '{}') || {};
  } catch {
    /* 저장된 값이 깨졌으면 새로 만든다 */
  }
  const name = cleanNickname(saved.name);
  return {
    name: nicknameError(name) ? randomNick() : name,
    gender: saved.gender === 'm' || saved.gender === 'f' ? saved.gender : null,
    color: Number.isInteger(saved.color) && AVATAR_COLORS[saved.color] ? saved.color : Math.floor(Math.random() * AVATAR_COLORS.length),
  };
}
const saveProfile = () => {
  try {
    localStorage.setItem('onsulba.profile', JSON.stringify({ name: state.profile.name, gender: state.profile.gender, color: state.profile.color }));
  } catch {
    /* 시크릿 모드 등 */
  }
};

// 닉네임과 성별 선택은 3D 다운로드를 기다리지 않는다.
let scene;
let entryRequested = false;
let toastTimer;
const crowd = window.onsulbaCrowd;
buildEntry();

async function loadScene() {
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('3D 로딩 지연')), 10000);
    });
    const { BarScene } = await Promise.race([import('./scene.js'), timeout]);
    return new BarScene($('stage'), $('labels'));
  } catch (error) {
    console.warn('간편 좌석 화면으로 입장합니다.', error);
    return new SeatMapScene($('stage'));
  } finally {
    clearTimeout(timer);
  }
}
scene = await loadScene();
document.body.classList.add('ready');
const net = new Net();
const voice = new Voice(net, $('remoteAudio'));
if (new URLSearchParams(location.search).has('debug')) window.__onsulba = { state, scene, net, voice };

// ---------- 알림 ----------

function toast(text, ms = 3200, kind = '') {
  const t = $('toast');
  t.dataset.kind = kind;
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function hint(text) {
  $('hint').textContent = text || '';
  $('hint').hidden = !text;
}

// ---------- 화면 전환 ----------
function setPhase(phase) {
  if (phase !== state.phase) renameDialog.close?.();
  state.phase = phase;
  document.body.dataset.phase = phase;
  $('entry').hidden = phase !== 'street';
  $('ride').hidden = phase !== 'elevator';
  showGarden(phase === 'seated');
  $('waiting').hidden = phase !== 'waiting';
  $('dock').hidden = phase !== 'seated';
  $('leaveBtn').hidden = phase !== 'seated';
  $('recenterBtn').hidden = phase !== 'seated'; // 언제든 손으로 돌려볼 수 있으니 자리에 앉아 있는 동안은 늘 보인다
  if (phase !== 'seated') {
    state.mySeat = null;
    setMoveMode(false);
    closeProfile();
    closeMenu();
  }
}

function showGarden(visible) {
  setPhoto(false);
  $('peekBack').hidden = !visible || state.phase !== 'street';
  $('gardenBtn').hidden = $('gardenNav').hidden = $('viewBtn').hidden = !visible;
  document.body.classList.toggle('garden', visible);
}

function setPhoto(on) {
  if (on && voice.state !== 'idle') return toast('통화를 마친 뒤 감상 모드를 사용할 수 있어요.');
  document.body.classList.toggle('photo', on);
  $('viewBtn').textContent = on ? '메뉴 보기' : '감상 모드';
  $('viewBtn').setAttribute('aria-pressed', on);
  scene.setPanel(!on && (!$('entry').hidden || state.phase === 'waiting' || state.phase === 'seated'));
  if (on) {
    closeProfile();
    if (state.moveMode) setMoveMode(false);
  }
  toggleOptions(false);
}
function toggleOptions(on) {
  $('gardenOptions').hidden = !on;
  $('gardenBtn').setAttribute('aria-expanded', on);
}
function markView(view) {
  state.view = view;
  for (const button of $('gardenNav').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', button.dataset.view === String(view));
  }
}
function setView(view) {
  const seat = SEAT_BY_ID.get(state.mySeat);
  if (view === 'bar' && !seat) return;
  if (view === 'bar' && state.moveMode) setMoveMode(false);
  closeProfile();
  markView(view);
  scene.follow = false;
  scene.setView(view === 'bar' ? { bar: seat.bar, seatId: seat.id } : view === 'overview' ? view : { bar: Number(view) });
}
for (const button of $('gardenNav').querySelectorAll('button')) button.onclick = () => setView(button.dataset.view);
$('gardenBtn').onclick = () => toggleOptions($('gardenOptions').hidden);
$('gardenClose').onclick = () => {
  toggleOptions(false);
  $('gardenBtn').focus();
};
$('viewBtn').onclick = () => setPhoto(!document.body.classList.contains('photo'));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('gardenOptions').hidden) $('gardenClose').click();
  else if (document.body.classList.contains('photo')) setPhoto(false);
});
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#gardenOptions,#gardenBtn')) toggleOptions(false);
});
const garden = scene.roof?.garden;
const selects = $('gardenOptions').querySelectorAll('select');
for (const select of garden ? selects : []) {
  for (const [value, label] of Object.entries(OPTIONS[select.name])) select.add(new Option(label, value));
  select.value = garden.settings[select.name];
  select.onchange = () => {
    garden.setSettings({ [select.name]: select.value });
    saveSettings(garden.settings);
  };
}
$('gardenAuto').onclick = () => {
  for (const select of selects) select.value = 'auto';
  garden.setSettings({ sky: 'auto', weather: 'auto', season: 'auto' });
  saveSettings(garden.settings);
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** 장면이 바뀌는 순간을 가리는 암전 */
async function fade(dark, ms = 450) {
  const f = $('fade');
  f.style.transitionDuration = `${ms}ms`;
  f.classList.toggle('on', dark);
  await wait(ms);
}

/** 문을 두드림 → 엘리베이터 → 루프탑 로비에 도착해서 명단 확인(입장 요청) */
async function goUp() {
  setPhase('elevator');
  $('ride').classList.remove('show');
  sfx.knock();
  await scene.openStreetDoor();
  await fade(true);
  scene.setView('foyer');
  $('floor').textContent = '1';
  $('ride').classList.add('show');
  $('rideText').textContent = '스타베리 온술바로 올라가는 중';
  // 처음 한 번은 엘리베이터를 온전히, 다시 온 손님은 빠르게
  let seenRide = false;
  try {
    seenRide = localStorage.getItem('onsulba.seenRide') === '1';
    localStorage.setItem('onsulba.seenRide', '1');
  } catch {
    /* 저장 불가 환경 */
  }
  setTimeout(() => seenRide && scene.skipRide(3.5), 50);
  const ride = scene.rideElevator((floor) => {
    $('rideMoon').style.setProperty('--phase', ((floor-1)/16)*100+'%');
    $('floor').textContent = floor >= 17 ? 'R' : floor;
    if (floor >= 17) $('rideText').textContent = '스타베리 온술바에 도착했어요';
  });
  await fade(false, 700);
  await ride;
  sfx.ding();
  if (state.phase !== 'elevator') return;
  setPhase('arriving');
  join();
  await scene.stepOut();
}

/** 다시 1층 골목으로 */
async function goStreet() {
  state.wantsIn = false;
  state.joinPending = false;
  voice.hangup(); // 바를 떠나면 통화·마이크도 끝난다
  if (state.phase === 'street') return;
  await fade(true, 350);
  setPhase('street');
  syncEntry();
  scene.enterStreet(false);
  await fade(false, 600);
}

// ---------- 입장 카드 ----------
function buildEntry() {
  $('nick').value = state.profile.name;
  $('reroll').onclick = () => {
    $('nick').value = randomNick($('nick').value);
  };
  $('custom').open = window.innerWidth >= 860 && window.innerHeight >= 880; // 화면이 넉넉할 때만 꾸미기 옵션을 펼쳐 둔다

  const sw = $('swatches');
  AVATAR_COLORS.forEach((c, i) => {
    const b = el('button', 'swatch');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.style.setProperty('--c', c);
    b.onclick = () => {
      state.profile.color = i;
      syncEntry();
    };
    sw.appendChild(b);
  });
  for (const b of $('genderSeg').children) {
    b.onclick = () => {
      state.profile.gender = b.dataset.gender;
      syncEntry();
    };
  }
  $('entryForm').onsubmit = (e) => {
    e.preventDefault();
    if (state.phase !== 'street' || !state.profile.gender) return;
    unlockAudio();
    const name = cleanNickname($('nick').value) || randomNick();
    const error = nicknameError(name);
    if (error) {
      $('nick').focus();
      return toast(error);
    }
    $('nick').value = name;
    if (!scene) {
      entryRequested = true;
      syncEntry();
      return;
    }
    state.profile.name = name;
    goUp();
  };
  $('skipRide').onclick = () => scene.skipRide();
  $('peekMenu').disabled = true;
  $('peekMenu').onclick = () => openMenu('view');
  // 입장하지 않고 루프탑을 내려다본다 (얼마나 붐비는지 직접 확인)
  $('peekBar').onclick = async () => {
    if (!scene) return toast('잠시만요, 루프탑을 준비하고 있어요.');
    await fade(true, 300);
    if (state.phase !== 'street') return fade(false, 300);
    $('entry').hidden = true;
    showGarden(true);
    const small = innerWidth < 700;
    markView(small ? '1' : 'overview');
    scene.showRoof(small ? {bar:1} : 'overview');
    await fade(false, 500);
  };
  $('peekBack').onclick = async () => {
    await fade(true, 300);
    if (state.phase !== 'street') return fade(false, 300);
    $('entry').hidden = false;
    showGarden(false);
    scene.enterStreet(false);
    await fade(false, 500);
  };
  syncEntry();
}

function syncEntry() {
  crowd?.setGender(state.profile.gender);
  const g = state.profile.gender || 'm';
  scene?.setSelfPreview({ gender: g, variant: state.profile.color }); // 골목에 서 있는 내 모습도 바뀐다
  [...$('swatches').children].forEach((b, i) => {
    b.setAttribute('aria-checked', String(i === state.profile.color));
    b.style.backgroundImage = `url(/img/chars/${g}-${i}.png)`;
    b.setAttribute('aria-label', CHARACTER_NAMES[g][i]);
    b.title = CHARACTER_NAMES[g][i];
  });
  for (const b of $('genderSeg').children) b.setAttribute('aria-checked', String(b.dataset.gender === state.profile.gender));
  $('sumDot').style.backgroundImage = `url(/img/chars/${g}-${state.profile.color}.png)`;
  $('sumText').textContent = CHARACTER_NAMES[g][state.profile.color];
  // 산 시간이 남아 있으면 그대로 입장, 없으면 올라가서 3분 안에 첫 잔을 주문해야 한다
  const w = state.wallet;
  const { left, paid } = stayInfo();
  const known = w.balance !== null;
  const enough = (paid && left > 5) || !known || w.balance >= MIN_PRICE;
  // 주문 없이 쫓겨난 직후에는 잠시 올라갈 수 없다
  const sinceKick = Date.now() + w.skew - w.orderBy;
  const blockedMin = !paid && w.orderBy && sinceKick >= 0 && sinceKick < (w.cooldownMs || 0) ? Math.ceil((w.cooldownMs - sinceKick) / 60000) : 0;
  // 주문 전에 나왔다가 다시 온 경우: 남은 주문 마감이 그대로 이어진다
  const deadlineLeft = !paid && w.orderBy > Date.now() + w.skew ? Math.ceil(-sinceKick / 1000) : 0;
  const tooLate = deadlineLeft > 0 && deadlineLeft < 25; // 올라가는 동안 마감이 끝난다
  const adm = crowd?.admitFor?.(state.profile.gender);
  const willQueue = adm && !adm.ok; // 올라가면 바로 앉지 못하고 줄을 선다
  $('walletLine').textContent = !known
    ? `자리에 앉으면 3분 안에 첫 잔을 주문해요. 값은 하루에 한 번 ${WALLET.daily}개씩 채워지는 ${WALLET.unit}으로 내요.`
    : paid && left > 5
      ? `⏳ 남은 시간 ${Math.ceil(left / 60)}분 — 바로 올라가서 이어 마셔요 · 🪙 ${w.balance}${WALLET.unit}`
      : deadlineLeft
        ? `⏰ 주문 마감까지 ${deadlineLeft}초 — 주문 전에 나오셨어요. 올라가면 바로 주문해야 해요 · 🪙 ${w.balance}${WALLET.unit}`
        : `🪙 ${w.balance}${WALLET.unit} 보유 (하루 한 번 ${WALLET.daily}${WALLET.unit} 충전) · 자리에 앉으면 3분 안에 첫 잔을 주문해요`;
  const btn = $('enterBtn');
  if (entryRequested) {
    btn.disabled = true;
    btn.textContent = '17층 입장 준비 중…';
    return;
  }
  btn.disabled = !state.profile.gender || !enough || blockedMin > 0 || tooLate;
  btn.textContent = !state.profile.gender
    ? '성별을 선택해 주세요'
    : !enough
      ? `${WALLET.unit}이 부족해요 · 내일 다시 채워져요`
      : blockedMin
        ? `주문 없이 나가셨어요 · ${blockedMin}분 뒤에 다시 올라갈 수 있어요`
        : tooLate
          ? '주문 마감이 거의 끝났어요 · 잠시 뒤 다시 올라올 수 있어요'
          : willQueue
            ? `올라가서 줄 서기${adm.ahead ? ` · 앞에 ${adm.ahead}명` : ''}`
            : '문 두드리고 올라가기';
}

/** "3분 안에" 대신 실제 남은 마감 시간으로 */
function stayDeadlineText() {
  const { left, paid } = stayInfo();
  if (paid || !left) return '3분 안에 첫 잔을 주문해 주세요.';
  return left >= 150 ? '3분 안에 첫 잔을 주문해 주세요.' : `${Math.ceil(left / 10) * 10}초 안에 첫 잔을 주문해 주세요.`;
}

// ---------- 코인 · 머무는 시간 ----------
/** 남은 시간(초). paid 면 산 시간, 아니면 첫 주문 마감까지 */
function stayInfo() {
  const now = Date.now() + state.wallet.skew;
  const paid = (state.wallet.stayUntil - now) / 1000;
  if (paid > 0) return { left: paid, paid: true };
  return { left: Math.max(0, (state.wallet.orderBy - now) / 1000), paid: false };
}

let warned = 0; // 이번 체류에서 이미 알린 단계
let needOrderTimer;
function tickStay() {
  const { left, paid } = stayInfo();
  $('coins').textContent = state.wallet.balance ?? '–';
  $('stayLabel').textContent = paid ? '⏳ 남은 시간' : '⏰ 주문 마감';
  $('timeLeft').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  $('stay').classList.toggle('low', !paid || left < 180);
  if (state.phase === 'street') syncEntry(); // 입장 카드의 남은 시간·버튼 문구를 최신으로
  if (state.phase !== 'seated' || left <= 0) return;
  const say = (step, text) => {
    if (warned >= step) return;
    warned = step;
    toast(text, 5000);
    sfx.pop();
  };
  if (!paid && left <= 60) say(2, '1분 안에 주문하지 않으면 자리에서 일어나야 해요. 주문하기를 눌러 주세요 🍸');
  else if (paid && left <= 60) say(2, '1분 남았어요. 시간이 끝나면 자리에서 일어나야 해요');
  else if (paid && left <= 180) say(1, '3분 남았어요. 한 잔 더 주문하면 시간이 늘어나요 🍸');
}
setInterval(tickStay, 1000);

net.on('wallet', (m) => {
  const longer = m.stayUntil > state.wallet.stayUntil || m.orderBy > state.wallet.orderBy;
  state.wallet = { balance: m.balance, stayUntil: m.stayUntil, orderBy: m.orderBy || 0, cooldownMs: m.cooldownMs || 0, skew: m.now - Date.now() };
  if (longer) warned = 0;
  if (state.pendingOrder && longer) {
    const d = state.pendingOrder;
    state.pendingOrder = null;
    toast(`${d.label} 주문 받았습니다. +${d.minutes}분, 금방 가져다 드릴게요 🍸`, 4000);
  }
  if (m.granted && m.balance > 0 && (scene.roof || state.phase !== 'street')) toast(`오늘의 ${WALLET.unit} ${WALLET.daily}개가 채워졌어요 🪙 (보유 ${m.balance})`, 4500);
  tickStay();
  syncEntry();
  if (!$('menu').hidden) renderMenu();
});

function join() {
  state.wantsIn = true;
  state.joinPending = true;
  net.send({ type: 'join', ...state.profile });
}

// 닉네임은 서버에서 확정된 값만 다음 입장에 사용한다.
function applyProfile({ name, gender, color }) {
  state.profile = { name, gender, color };
  $('nick').value = name;
  saveProfile();
}

const renameDialog = $('renameDialog');
const renameInput = $('renameInput');
let renaming = false;
function renderRename(error = '') {
  const name = cleanNickname(renameInput.value);
  $('renameCount').textContent = `${[...name].length} / ${NICK_LIMIT}`;
  const invalid = nicknameError(name);
  $('renameError').textContent = error || invalid;
  $('renameSave').disabled = renaming || !!invalid || name === state.profile.name;
  $('renameSave').textContent = renaming ? '변경 중…' : '변경하기';
  renameInput.readOnly = renaming;
  $('renameRandom').disabled = $('renameCancel').disabled = renaming;
}
function openRename() {
  if (!net.connected) return toast('연결이 복구된 뒤에 변경해 주세요.');
  closeProfile();
  renameInput.value = state.profile.name;
  renderRename();
  renameDialog.showModal();
  renameInput.select();
}
$('waitRename').onclick = $('renameBtn').onclick = openRename;
$('renameCancel').onclick = () => renameDialog.close?.();
renameDialog.oncancel = (event) => {
  if (renaming) event.preventDefault();
};
renameInput.oninput = () => renderRename();
$('renameRandom').onclick = () => {
  renameInput.value = randomNick(renameInput.value);
  renderRename();
  renameInput.focus();
};
$('renameForm').onsubmit = (event) => {
  event.preventDefault();
  if ($('renameSave').disabled || renaming) return;
  if (!net.connected) return renderRename('연결이 복구된 뒤에 변경해 주세요.');
  renaming = true;
  renderRename();
  net.send({ type: 'rename', name: cleanNickname(renameInput.value) });
};
net.on('renameResult', ({ name, error }) => {
  renaming = false;
  if (error) {
    if (!renameDialog.open) return toast(error);
    renderRename(error);
    renameInput.focus();
    return;
  }
  applyProfile({ ...state.profile, name });
  renameDialog.close?.();
  toast(`닉네임을 ‘${name}’으로 변경했어요.`);
});

// ---------- 서버 이벤트 ----------
let offlineTimer;
net.on('status', ({ connected, replaced }) => {
  clearTimeout(offlineTimer);
  if (!connected) {
    renaming = false;
    renameDialog.close?.();
  }
  if (connected) $('offline').hidden = true;
  else if (replaced) {
    $('offline').textContent = '다른 탭에서 접속해 이 탭의 연결이 종료됐어요.';
    $('offline').hidden = false;
    for (const b of document.querySelectorAll('#dock button, #dock input, #entryForm button, #cancelWait')) b.disabled = true;
  } else {
    // 서버가 주기적으로 연결을 갈아 끼우는 짧은 끊김은 알리지 않는다
    offlineTimer = setTimeout(() => ($('offline').hidden = false), 2500);
  }
});

net.on('welcome', (m) => {
  state.myId = m.id;
  voice.iceServers = m.iceServers || [];
  if (m.status !== 'lobby' && m.profile) applyProfile(m.profile);
  if (m.status === 'seated') {
    onSeated(m.seatId, { silent: true });
  } else if (m.status === 'waiting') {
    // 대기 중에 새로고침: 바로 문 앞 줄로
    state.wantsIn = true;
    if (state.phase !== 'waiting') scene.showRoof('foyer');
    setPhase('waiting');
  } else if (state.wantsIn && state.profile.gender) {
    join(); // 서버가 내 자리를 잊었으면(재시작 등) 다시 입장
  } else if (state.phase === 'waiting' || state.phase === 'seated') {
    goStreet();
  }
});

net.on('seated', (m) => {
  state.joinPending = false;
  const renamed = m.profile && m.profile.name !== state.profile.name;
  if (m.profile) applyProfile(m.profile);
  onSeated(m.seatId, m);
  if (renamed) toast(`같은 이름이 있어 ‘${m.profile.name}’으로 입장했어요.`);
});

net.on('waiting', (m) => {
  if (m.profile && m.profile.name !== state.profile.name) toast(`같은 이름이 있어 ‘${m.profile.name}’으로 입장했어요.`);
  if (m.profile) applyProfile(m.profile);
  state.joinPending = false;
  setPhase('waiting');
  scene.setView('foyer');
});

net.on('queue', (q) => {
  $('queuePos').textContent = q.position;
  const mine = state.profile.gender;
  const otherLabel = GENDER[mine === 'm' ? 'f' : 'm'];
  $('queueWhy').textContent =
    q.reason === 'full'
      ? `${GENDER[mine]} 자리가 모두 찼어요. 자리가 나면 바로 안내해 드릴게요.`
      : `지금은 ${GENDER[mine]} 손님이 더 많아요. ${otherLabel} 손님이 들어오면 바로 자리가 나요.`;
  const total = Math.max(1, q.counts.m + q.counts.f);
  $('ratioM').style.width = `${(q.counts.m / total) * 100}%`;
  $('ratioF').style.width = `${(q.counts.f / total) * 100}%`;
  $('waitM').textContent = q.counts.m;
  $('waitF').textContent = q.counts.f;
});

net.on('left', async (m) => {
  await goStreet();
  if (m.reason === 'timeup') toast('시간이 다 됐어요. 한 잔 더 하려면 다시 올라오세요 🌙', 6000);
  if (m.reason === 'noorder') toast('3분 안에 주문하지 않아 자리에서 일어났어요. 잠시 뒤에 다시 올라올 수 있어요', 7000);
  if (m.reason === 'no_coins') toast(`${WALLET.unit}이 없어 자리에 앉을 수 없었어요. 내일 다시 채워져요`, 7000);
});

net.on('error', (m) => {
  const joinRejected = ['no_coins', 'cooldown', 'duplicate', 'queue_full', 'bad_request'].includes(m.code);
  // 로비까지 올라왔는데 입장이 거절된 경우(코인 부족 등), 또는 재접속 후 다시 입장이 거절된 경우에는 1층으로
  if (joinRejected && (state.phase === 'arriving' || state.joinPending)) {
    toast(m.message || '입장할 수 없어요.', 6000);
    return goStreet();
  }
  if (state.joinPending && m.code === 'rate_limited') return setTimeout(join, 1500);
  if (state.pendingOrder && (m.code === 'no_coins' || m.code === 'rate_limited')) {
    // 주문이 거절됨: 메뉴판을 다시 펼친다
    state.pendingOrder = null;
    toast(m.message, 5000);
    if (state.phase === 'seated') openMenu('order');
    return;
  }
  if (m.code === 'rate_limited' || m.code === 'not_neighbor') {
    // 보내지 못한 말은 입력창에 돌려 둔다
    const input = $('msg');
    if (!input.value && state.lastChat) input.value = state.lastChat;
  }
  toast(m.message || '문제가 생겼어요.', 4500);
});

net.on('state', (m) => {
  const previous = state.byId;
  state.users = m.users;
  state.byId = new Map(m.users.map((u) => [u.id, u]));
  crowd?.fromState(m);
  $('countM').textContent = m.counts.m;
  $('countF').textContent = m.counts.f;
  $('countFree').textContent = SEATS.length - m.counts.m - m.counts.f;
  const waiting = m.waiting.m + m.waiting.f;
  $('waitStat').hidden = waiting === 0;
  $('countWait').textContent = waiting;
  scene.setUsers(m.users, m.queue || [], state.myId, m.now);
  if (state.phase === 'seated') {
    refreshNeighbors();
    const bar = SEAT_BY_ID.get(state.mySeat).bar;
    for (const user of state.users) {
      const old = previous.get(user.id);
      if (!old || old.name === user.name || old.seatId !== user.seatId || SEAT_BY_ID.get(user.seatId).bar !== bar) continue;
      const notice = { system: true, text: `${old.name} 님이 닉네임을 ‘${user.name}’으로 변경했어요.` };
      pushLog('bar', notice);
      for (const peer of Object.values(state.neighbors)) {
        if (peer && (peer.id === user.id || user.id === state.myId) && (state.logs.has(peer.id) || tabKey() === peer.id)) pushLog(peer.id, notice);
      }
      if (voice.peerId === user.id) updateCallName(voice.state, user.id);
    }
  }
  if (!$('profile').hidden) renderProfile();
});

net.on('chat', (m) => {
  if (state.blocked.has(m.from)) return;
  const mine = m.from === state.myId;
  const key = m.scope === 'dm' ? (mine ? m.to : m.from) : 'bar';
  pushLog(key, { from: m.from, name: m.name, text: m.text, mine });
  scene.say(m.from, m.text, m.scope === 'dm' ? 'dm' : '');
  if (!mine) sfx.pop();
});

net.on('emote', (m) => {
  if (m.kind === 'call') return scene.summonStaff(m.from); // 직원이 그 자리로 걸어간다
  scene.cheers(m.from);
  const u = state.byId.get(m.from);
  const me = SEAT_BY_ID.get(state.mySeat);
  if (u && me && SEAT_BY_ID.get(u.seatId)?.bar === me.bar) {
    scene.say(m.from, '🍻 건배!');
    sfx.clink();
  }
});

function onSeated(seatId, { fromQueue, moved, silent } = {}) {
  const firstTime = state.phase !== 'seated';
  const sameSeat = !firstTime && state.mySeat === seatId;
  const seat = SEAT_BY_ID.get(seatId);
  state.mySeat = seatId;
  state.wantsIn = true;
  if (sameSeat && silent) {
    // 잠깐 끊겼다 다시 붙은 것뿐: 보고 있던 화면을 그대로 둔다
    refreshNeighbors();
    return;
  }
  if (firstTime || moved) {
    state.logs.clear();
    state.unread.clear();
    $('log').replaceChildren();
    $('log').dataset.key = '';
    state.prevNeighbors = null;
    state.tab = 'bar';
    warned = 0;
    const paidNow = stayInfo().paid;
    // 아직 첫 잔을 주문하지 않았으면(자리를 옮겼든, 새로고침했든) 앉는 순간 직원이 주문을 받으러 온다
    state.needOrder = !paidNow && !state.calling;
    clearTimeout(needOrderTimer);
    if (state.needOrder) needOrderTimer = setTimeout(() => state.needOrder && state.phase === 'seated' && (scene.onSelfSeated?.(), 0), 20000); // 화면이 멈춰 있어도 20초 안에는 부른다
    pushLog('bar', {
      system: true,
      text: paidNow ? `${ZONES[seat.bar]} 바 자리예요. 남은 시간 동안 편히 계세요.` : `${ZONES[seat.bar]} 바 자리예요. ${stayDeadlineText()} 앉으면 직원이 주문을 받으러 와요.`,
    });
  }
  setPhase('seated');
  setMoveMode(false);
  markView('bar');
  if (silent) {
    // 새로고침으로 돌아온 경우: 연출 없이 바로 내 자리
    if (firstTime) scene.showRoof({ bar: seat.bar });
    scene.focusSeat(seatId, true);
  } else {
    scene.focusSeat(seatId); // 로비에 있으면 문을 지나는 순간 카메라가 따라 들어간다
  }
  refreshNeighbors();
  if (silent) return;
  sfx.seated();
  if (fromQueue) {
    navigator.vibrate?.([120, 60, 120]);
    toast('자리가 났어요! 호스트가 문을 열어 줍니다 🍶', 4500, 'arrival');
  } else if (moved) {
    toast(`${ZONES[seat.bar]} 바로 걸어가는 중이에요`);
  } else {
    toast(`호스트가 문을 열어 줍니다. ${ZONES[seat.bar]} 바로 안내할게요`, 4000, 'arrival');
  }
}

// ---------- 옆자리 ----------
function refreshNeighbors() {
  if (!state.mySeat) return;
  const ids = neighborSeats(state.mySeat);
  const bySeat = new Map(state.users.map((u) => [u.seatId, u]));
  const next = { left: bySeat.get(ids.left) || null, right: bySeat.get(ids.right) || null };
  const prev = state.prevNeighbors;
  if (prev) {
    for (const side of ['left', 'right']) {
      if (prev[side] === (next[side]?.id || null)) continue;
      if (next[side]) {
        pushLog('bar', { system: true, text: `${next[side].name} 님이 ${SIDE[side]} 자리에 앉았어요.` });
        toast(`${SIDE[side]} 자리에 ${next[side].name} 님이 앉았어요`);
      } else {
        pushLog('bar', { system: true, text: `${SIDE[side]} 자리 손님이 떠났어요.` });
      }
    }
  }
  state.prevNeighbors = { left: next.left?.id || null, right: next.right?.id || null };
  state.neighbors = next;
  renderTabs();
}

const tabKey = (tab = state.tab) => (tab === 'bar' ? 'bar' : state.neighbors[tab]?.id || null);

function renderTabs() {
  for (const btn of document.querySelectorAll('#dock .tabs button')) {
    const tab = btn.dataset.tab;
    const peer = tab === 'bar' ? null : state.neighbors[tab];
    const label = btn.querySelector('.tab-label');
    if (tab === 'bar') label.textContent = state.mySeat ? ZONES[SEAT_BY_ID.get(state.mySeat).bar]+' 바' : '우리 바';
    else label.textContent = peer ? peer.name : '빈자리'; // 방향은 캡션이 늘 보여 준다
    btn.dataset.gender = peer?.gender || '';
    btn.classList.toggle('empty', tab !== 'bar' && !peer);
    btn.classList.toggle('busy', !!peer?.busy);
    btn.setAttribute('aria-selected', String(tab === state.tab));
    btn.querySelector('.unread').hidden = !state.unread.has(tabKey(tab));
  }
  const peer = state.tab === 'bar' ? null : state.neighbors[state.tab];
  const input = $('msg');
  input.disabled = state.tab !== 'bar' && !peer;
  input.placeholder =
    state.tab === 'bar' ? '우리 바 손님들에게 한마디' : peer ? `${peer.name} 님에게만 보여요` : `${SIDE[state.tab]} 자리가 비어 있어요`;
  $('callBtn').hidden = !peer || voice.state !== 'idle';
  scene.setFocusUser(peer?.id || null); // 고른 탭의 손님을 3D 에서도 강조
  renderLog();
}

function selectTab(tab) {
  state.tab = tab;
  state.unread.delete(tabKey());
  renderTabs();
}

// ---------- 대화 기록 ----------
function pushLog(key, entry) {
  if (!state.logs.has(key)) state.logs.set(key, []);
  const list = state.logs.get(key);
  list.push(entry);
  if (list.length > 200) list.shift();
  if (key === tabKey()) appendLog(entry, true);
  else if (!entry.system && !entry.mine) {
    state.unread.add(key);
    renderTabs();
  }
}

function appendLog(entry, scroll) {
  const log = $('log');
  log.querySelector('.empty')?.remove();
  const row = el('div', `msg ${entry.system ? 'sys' : entry.mine ? 'me' : 'them'}`);
  if (!entry.system && !entry.mine) row.appendChild(el('span', 'who', entry.name));
  row.appendChild(el('span', 'text', entry.text));
  log.appendChild(row);
  if (scroll) log.scrollTop = log.scrollHeight;
}

function renderLog() {
  const log = $('log');
  const key = tabKey();
  const cacheKey = key || `empty:${state.tab}`;
  if (log.dataset.key === cacheKey && log.childElementCount) return;
  log.dataset.key = cacheKey;
  log.replaceChildren();
  const list = (key && state.logs.get(key)) || [];
  if (list.length === 0) {
    const peer = state.tab === 'bar' ? null : state.neighbors[state.tab];
    const text =
      state.tab === 'bar'
        ? '같은 바에 앉은 손님 모두에게 보이는 대화예요.'
        : peer
          ? `${peer.name} 님과 둘만 보는 대화예요. 먼저 인사를 건네 보세요. 📞 버튼으로 통화도 걸 수 있어요.`
          : `${SIDE[state.tab]} 자리가 아직 비어 있어요. 누군가 앉으면 여기서 1:1로 대화할 수 있어요.`;
    log.appendChild(el('div', 'empty', text));
  }
  for (const entry of list) appendLog(entry, false);
  log.scrollTop = log.scrollHeight;
}

// ---------- 도크 조작 ----------
for (const btn of document.querySelectorAll('#dock .tabs button')) btn.onclick = () => selectTab(btn.dataset.tab);

$('composer').onsubmit = (e) => {
  e.preventDefault();
  const input = $('msg');
  const text = input.value.trim();
  if (!text) return;
  if (state.tab === 'bar') net.send({ type: 'chat', scope: 'bar', text });
  else if (state.neighbors[state.tab]) net.send({ type: 'chat', scope: 'dm', to: state.neighbors[state.tab].id, text });
  else return;
  state.lastChat = text;
  input.value = '';
};

$('cheersBtn').onclick = () => net.send({ type: 'emote', kind: 'cheers' });

// ---------- 메뉴판 · 직원 부르기 ----------
let menuMode = 'view'; // view = 구경만, order = 직원에게 주문
let callTimer;

/** 실제 바의 메뉴판처럼: 장(章)별로 이름 · 재료 · 값. 한 잔 = 코인 차감 + 머무는 시간 */
function renderMenu() {
  const ordering = menuMode === 'order';
  const balance = state.wallet.balance ?? 0;
  $('menuSub').textContent = ordering ? '“주문하시겠어요?” — 한 잔을 골라 주세요' : '한 잔마다 머무는 시간이 더해집니다';
  const list = $('menuList');
  list.replaceChildren();
  for (const sec of MENU_SECTIONS) {
    const head = el('div', 'menu-section');
    head.append(el('span', '', sec.title), el('small', '', sec.ko));
    list.appendChild(head);
    for (const d of DRINKS.filter((x) => x.section === sec.id)) {
      const row = el('button', 'menu-row');
      row.type = 'button';
      row.disabled = !ordering || balance < d.price;
      row.dataset.drink = d.id;
      const art = el('div', 'menu-art');
      art.innerHTML = MENU_ART[d.id] || '';
      const text = el('div', 'menu-text');
      const line = el('div', 'menu-line');
      line.append(el('b', '', d.label), el('i', 'dots'), el('span', 'price', `${d.price}`));
      const sub = el('div', 'menu-desc');
      sub.append(el('em', '', d.en), el('span', '', d.note), el('span', 'time', `+${d.minutes}분`));
      text.append(line, sub);
      row.append(art, text);
      row.onclick = () => {
        state.pendingOrder = d;
        net.send({ type: 'order', drink: d.id });
        closeMenu(true);
        toast(`${d.label} 주문하는 중…`, 2500);
      };
      list.appendChild(row);
    }
  }
  $('menuFoot').textContent = `값은 ${WALLET.unit}으로 · 보유 ${balance}${WALLET.unit} · 하루에 한 번 ${WALLET.daily}${WALLET.unit}씩 채워집니다`;
}

function openMenu(mode) {
  if (document.body.classList.contains('photo')) setPhoto(false);
  if ($('toast').dataset.kind === 'arrival') $('toast').hidden = true;
  menuMode = mode;
  renderMenu();
  $('menu').hidden = false;
}

function closeMenu(ordered = false) {
  const wasOrdering = !$('menu').hidden && menuMode === 'order';
  $('menu').hidden = true;
  clearTimeout(callTimer);
  if (state.calling || wasOrdering) {
    state.calling = false;
    if (!ordered) scene.dismissStaff(state.myId); // 주문 없이 덮으면 직원이 물러난다
  }
  syncCallBtn();
}

function syncCallBtn() {
  $('orderBtn').textContent = state.calling ? '직원이 오는 중…' : '🍸 주문하기';
  $('orderBtn').disabled = state.calling;
}

/** 직원을 부른다 → 직원이 내 자리로 걸어와 메뉴판을 건넨다 */
function callStaff() {
  if (state.calling || state.phase !== 'seated') return;
  state.calling = true;
  syncCallBtn();
  net.send({ type: 'emote', kind: 'call' });
  clearTimeout(callTimer);
  callTimer = setTimeout(() => state.calling && openMenu('order'), 14000); // 직원이 늦어도 메뉴판은 열린다
}
scene.onStaffArrived = () => {
  if (state.calling && state.phase === 'seated') openMenu('order');
};
scene.onSelfSeated = () => {
  if (!state.needOrder) return;
  state.needOrder = false;
  callStaff();
};
$('orderBtn').onclick = callStaff;
$('menuClose').onclick = () => closeMenu();
$('menu').onclick = (e) => {
  if (e.target === $('menu')) closeMenu();
};

function setMoveMode(on) {
  state.moveMode = on;
  scene.setMoveMode(on ? state.profile.gender : null);
  $('moveBtn').classList.toggle('on', on);
  $('moveBtn').textContent = on ? '✕ 옮기기 취소' : '💺 자리 옮기기';
  hint(on ? `${state.profile.gender === 'm' ? '파란색 남성석' : '분홍색 여성석'}의 ＋를 누르면 이동해요` : '');
  if (on) {
    closeProfile();
    setView(String(SEAT_BY_ID.get(state.mySeat).bar));
  }
}
$('moveBtn').onclick = () => {
  setMoveMode(!state.moveMode);
  if (!state.moveMode) setView('bar');
};

$('leaveBtn').onclick = () => {
  voice.hangup();
  net.send({ type: 'leave' });
};
$('cancelWait').onclick = () => net.send({ type: 'leave' });

// ---------- 손님/빈자리 누르기 ----------
let profileTarget = null;
function closeProfile() {
  profileTarget = null;
  $('profile').hidden = true;
}

function renderProfile() {
  const actions = $('pfActions');
  actions.replaceChildren();
  const add = (label, cls, fn) => {
    const b = el('button', cls, label);
    b.type = 'button';
    b.onclick = fn;
    actions.appendChild(b);
    return b;
  };
  const mySeat = SEAT_BY_ID.get(state.mySeat);

  if (profileTarget?.seatId) {
    // 빈자리
    const seat = SEAT_BY_ID.get(profileTarget.seatId);
    if (state.byId.size && state.users.some((u) => u.seatId === seat.id)) return closeProfile();
    $('pfDot').style.background = 'transparent';
    $('pfName').textContent = `${ZONES[seat.bar]} 바 · ${GENDER[seat.gender]}석`;
    if (seat.gender === state.profile.gender) {
      $('pfMeta').textContent = '여기로 옮겨 앉을 수 있어요';
      add('여기로 옮기기', 'primary', () => {
        voice.hangup();
        net.send({ type: 'move', seatId: seat.id });
        closeProfile();
      });
    } else {
      $('pfMeta').textContent = `성비를 맞추기 위해 ${GENDER[seat.gender]} 손님 자리로 비워 두었어요`;
    }
    return;
  }

  const u = state.byId.get(profileTarget?.userId);
  if (!u) return closeProfile();
  const seat = SEAT_BY_ID.get(u.seatId);
  $('pfDot').style.backgroundImage = `url(/img/chars/${u.gender}-${u.color % AVATAR_COLORS.length}.png)`;
  $('pfName').textContent = u.id === state.myId ? `${u.name} (나)` : u.name;
  const meta = [GENDER[u.gender], drinkOf(u.drink)?.label || '주문 전', `${ZONES[seat.bar]} 바`];
  if (u.busy) meta.push('통화 중');
  $('pfMeta').textContent = meta.join(' · ');
  if (u.id === state.myId) return add('닉네임 변경', 'primary', openRename);

  const side = state.neighbors.left?.id === u.id ? 'left' : state.neighbors.right?.id === u.id ? 'right' : null;
  if (side) {
    add('💬 말 걸기', 'secondary', () => {
      selectTab(side);
      closeProfile();
      $('msg').focus();
    });
    if (voice.state === 'idle') {
      add('📞 통화 걸기', 'primary', () => {
        closeProfile();
        startCall(u.id);
      });
    }
  } else if (mySeat) {
    // 옆자리가 아니면: 그 손님 옆 빈자리로 옮길 수 있는지 안내
    const n = neighborSeats(u.seatId);
    const free = [n.left, n.right].find((id) => id && SEAT_BY_ID.get(id).gender === state.profile.gender && !state.users.some((x) => x.seatId === id));
    if (free) {
      $('pfMeta').textContent += ' · 옆자리에 앉으면 대화할 수 있어요';
      add('옆자리로 옮기기', 'primary', () => {
        voice.hangup();
        net.send({ type: 'move', seatId: free });
        closeProfile();
      });
    } else {
      $('pfMeta').textContent += ' · 옆자리 손님과만 대화할 수 있어요';
    }
  }
  const blocked = state.blocked.has(u.id);
  add(blocked ? '차단 해제' : '차단', 'ghost', () => {
    if (blocked) state.blocked.delete(u.id);
    else {
      state.blocked.add(u.id);
      if (voice.peerId === u.id) voice.hangup();
    }
    toast(blocked ? '차단을 해제했어요' : `${u.name} 님의 메시지와 통화를 받지 않아요`);
    closeProfile();
  });
}

scene.onPickUser = (userId) => {
  if (document.body.classList.contains('photo')) return;
  if (state.phase !== 'seated' || !userId) return closeProfile();
  // 옆자리 손님을 누르면 그 손님의 대화 탭이 바로 열린다
  const side = state.neighbors.left?.id === userId ? 'left' : state.neighbors.right?.id === userId ? 'right' : null;
  if (side && state.tab !== side) selectTab(side);
  profileTarget = { userId };
  $('profile').hidden = false;
  renderProfile();
};
scene.onPickSeat = (seatId) => {
  if (document.body.classList.contains('photo')) return;
  if (state.phase !== 'seated') return;
  const seat = SEAT_BY_ID.get(seatId);
  if (state.moveMode) {
    if (seat.gender !== state.profile.gender) return toast(`${GENDER[seat.gender]} 손님 자리예요. 빛나는 자리를 골라 주세요.`);
    voice.hangup();
    net.send({ type: 'move', seatId });
    return;
  }
  profileTarget = { seatId };
  $('profile').hidden = false;
  renderProfile();
};

// ---------- 통화 ----------
const nameOf = (id) => state.byId.get(id)?.name || '손님';
let ringTimer = null;
let callClock = null;

function startCall(userId) {
  unlockAudio();
  if (state.blocked.has(userId)) return toast('차단한 손님이에요.');
  voice.invite(userId);
}
$('callBtn').onclick = () => {
  const peer = state.neighbors[state.tab];
  if (peer) startCall(peer.id);
};
$('acceptBtn').onclick = () => {
  unlockAudio();
  voice.accept();
};
$('declineBtn').onclick = () => voice.decline();
$('hangBtn').onclick = () => voice.hangup();
// 통화 중 왼쪽 상태 표시를 누르면 음소거를 켜고 끈다
$('callStatus').onclick = () => {
  if (voice.state !== 'active') return;
  const muted = voice.toggleMute();
  toast(muted ? '음소거했어요. 다시 누르면 해제돼요' : '음소거를 해제했어요', 2500);
};

const END_REASON = {
  declined: '상대가 통화를 거절했어요.',
  busy: '상대가 다른 통화 중이에요.',
  unavailable: '상대가 잠시 자리를 비웠어요.',
  timeout: '응답이 없어 통화를 종료했어요.',
  hangup: '통화가 끝났어요.',
  moved: '상대가 자리를 옮겨 통화가 끝났어요.',
  left: '상대가 바를 떠나 통화가 끝났어요.',
  disconnected: '연결이 끊겨 통화가 끝났어요.',
};

function updateCallName(vs, peerId) {
  if (vs === 'ringing') $('incTitle').textContent = `${nameOf(peerId)} 님이 통화를 걸었어요`;
  if (vs === 'calling') $('callStatus').title = `${nameOf(peerId)} 님에게 거는 중`;
  if (vs === 'connecting') $('callStatus').title = `${nameOf(peerId)} 님과 연결 중`;
  if (vs === 'active') $('callStatus').title = `${nameOf(peerId)} 님과 통화 중 · 누르면 음소거`;
}

voice.addEventListener('change', (e) => {
  const { state: vs, peerId, reason, message, lastPeer } = e.detail;
  const wasActive = $('callPill').dataset.state === 'active';
  clearInterval(ringTimer);
  clearInterval(callClock);
  if (vs === 'ringing') renameDialog.close?.();
  updateCallName(vs, peerId);
  $('incoming').hidden = vs !== 'ringing';
  // 통화 버튼 자리(입력창 왼쪽)에 내 통화 상태를 보여 준다
  const pill = $('callPill');
  pill.hidden = vs === 'idle' || vs === 'ringing';
  pill.dataset.state = vs;
  if (vs === 'idle') $('soundBtn').hidden = true;
  $('hangBtn').textContent = vs === 'calling' ? '취소' : '끊기';
  $('hangBtn').setAttribute('aria-label', vs === 'calling' ? '통화 취소' : '통화 끊기');
  $('callStatus').classList.toggle('muted', vs === 'active' && voice.muted);
  $('callStatus').setAttribute('aria-pressed', String(vs === 'active' && voice.muted));

  if (vs === 'ringing') {
    if (state.blocked.has(peerId)) return voice.decline();
    if (document.body.classList.contains('photo')) setPhoto(false);
    sfx.ring();
    navigator.vibrate?.([200, 100, 200]);
    ringTimer = setInterval(() => sfx.ring(), 2600);
  } else if (vs === 'calling') {
    $('callText').textContent = '거는 중…';
  } else if (vs === 'connecting') {
    $('callText').textContent = '연결 중…';
  } else if (vs === 'active') {
    if (!wasActive) toast(`${nameOf(peerId)} 님과 통화가 연결됐어요`);
    const tick = () => {
      const s = Math.floor((Date.now() - voice.startedAt) / 1000);
      const time = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      $('callText').textContent = voice.muted ? `🔇 ${time}` : time;
    };
    tick();
    callClock = setInterval(tick, 1000);
  } else {
    scene.setSpeaking(state.myId, false);
    if (lastPeer) scene.setSpeaking(lastPeer, false);
    if (reason) sfx.hangup();
    const text = message || END_REASON[reason];
    if (text) toast(text);
  }
  if (state.phase === 'seated') renderTabs();
});

voice.addEventListener('audio', (e) => {
  $('soundBtn').hidden = !e.detail.blocked;
  if (e.detail.blocked) toast('소리가 꺼져 있어요. "소리 켜기"를 눌러 주세요', 5000);
});
$('soundBtn').onclick = () => voice.resumeAudio();

voice.addEventListener('level', (e) => {
  scene.setSpeaking(state.myId, e.detail.local);
  if (voice.peerId) scene.setSpeaking(voice.peerId, e.detail.remote);
});

// 팝오버 바깥을 누르면 닫기
document.addEventListener('pointerdown', (e) => {
  if (!$('profile').hidden && !e.target.closest('#profile, #stage')) closeProfile();
});

// 모바일 키보드가 올라오면 보이는 영역에 맞춰 화면 높이를 줄인다
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fit = () => {
    const app = $('app');
    app.style.height = `${vv.height}px`;
    app.style.top = `${vv.offsetTop}px`;
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}

document.addEventListener('pointerdown', () => unlockAudio(), { once: true });
document.addEventListener('visibilitychange', () => {
  // 다른 앱에 갔다 돌아왔는데 아직 주문 전이면 바로 직원을 부른다 (화면이 멈춘 동안 아바타가 못 앉았을 수 있음)
  if (!document.hidden && state.needOrder && state.phase === 'seated') scene.onSelfSeated?.();
});

$('peekMenu').disabled = false;
setPhase('street');
const startOnLoad = entryRequested;
entryRequested = false;
syncEntry();
if (startOnLoad) $('enterBtn').click();
