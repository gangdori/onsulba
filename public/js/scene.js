// 3D 연출 총괄: 골목 → 엘리베이터 → 루프탑 로비 → 바. 카메라, 손님(걷기/앉기), 직원, 이름표를 움직인다.
import { cameraLimits } from './camera-limits.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { THREE, hash, ease, clamp01, G, M, TOP_Y, mesh, buildDrink } from './kit.js';
import { loadCharacters, charactersReady, createPerson, setPose, walkCycle, SCALE as CHAR_SCALE, SIT_Y, TAG_Y } from './chars.js';
import { buildCity, GROUND_Y, BUILDING } from './world-city.js';
import { buildElevator } from './world-elevator.js';
import { buildRoof } from './world-roof.js';
import { GEO, SEATS, SEAT_BY_ID, neighborSeats, BAR_COUNT, SEATS_PER_BAR, barCenterX, NAV, QUEUE_VISIBLE, queueSlot, walkRoute } from '/shared/layout.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** 그룹에서 떼어 내고 그 안의 도형을 GPU에서 지운다 (재질은 공유하므로 남긴다) */
function disposeGroup(parent, obj) {
  parent.remove(obj);
  obj.traverse((o) => o.geometry?.dispose());
}
const FOV = 42;
const DRINK_Y = TOP_Y + 0.007;
const coasterShape = new THREE.CylinderGeometry(0.136, 0.136, 0.006, 22);
const coasterMat = new THREE.MeshBasicMaterial({ color: 0x263245 });
const WALK_SPEED = 2.3; // 손님 걸음 (m/s)
const FACE_DOOR = -Math.PI / 2; // 줄 선 사람은 문(-x) 쪽을 본다

// 정해진 카메라 자리들
const SHOT = {
  streetUp: { pos: V(1.7, GROUND_Y + 1.5, BUILDING.z1 + 10.2), look: V(0.4, GROUND_Y + 46, BUILDING.z1), fov: 50 },
  street: { pos: V(1.7, GROUND_Y + 1.5, BUILDING.z1 + 10.2), look: V(0.25, GROUND_Y + 2.25, BUILDING.z1), fov: 50 },
  doorway: { pos: V(1.4, GROUND_Y + 3.0, BUILDING.z1 + 7.6), look: V(0, GROUND_Y + 1.0, BUILDING.z1 - 1.6), fov: 56 }, // 내 뒤에서 문 안쪽(홀·엘리베이터)을 본다
  // 엘리베이터: 유리창 바깥 공중에서, 건물 외벽을 타고 오르는 유리 엘리베이터 속의 나를 본다 (cab 기준 좌표)
  cabView: { pos: V(3.5, 2.0, 1.2), look: V(0, 0.9, -0.15), fov: 62 },
  cabDoor: { pos: V(3.0, 2.1, 1.0), look: V(-0.7, 0.85, 0.05), fov: 62 }, // 문 앞으로 가 선 나
  stepOut: { pos: V(17.5, 1.62, NAV.doorZ), look: V(13.2, 1.2, NAV.doorZ), fov: 52 },
};

// ---------- 직원이 다니는 길 ----------
const laneOf = (x, z) => {
  if (z <= GEO.frontZ + 0.05) return -1; // 가로 통로
  let best = 0;
  for (let b = 1; b < BAR_COUNT; b++) if (Math.abs(x - barCenterX(b)) < Math.abs(x - barCenterX(best))) best = b;
  return best;
};
function staffRoute(from, to) {
  const a = laneOf(from.x, from.z);
  const b = laneOf(to.x, to.z);
  const pts = [];
  if (a !== b) {
    if (a >= 0) pts.push({ x: barCenterX(a), z: GEO.corridorZ });
    if (b >= 0) pts.push({ x: barCenterX(b), z: GEO.corridorZ });
  }
  pts.push({ x: to.x, z: to.z });
  return pts;
}

export class BarScene {
  constructor(container, labelLayer) {
    this.container = container;
    this.labelLayer = labelLayer;
    this.avatars = new Map(); // userId -> 손님
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.pins = new Map();
    this.focusUser = null; // 도크에서 고른 1:1 상대
    this.preview = null; // 1층·엘리베이터에서 보이는 내 분신 (서버가 내 자리를 정하기 전까지)
    this.previewProfile = null;
    this.ghosts = []; // 나가는 중인 손님
    this.seatUser = new Map(); // seatId -> userId
    this.orders = []; // 직원이 배달할 주문
    this.calls = []; // 직원을 부른 손님 (userId)
    this.onStaffArrived = null; // 내가 부른 직원이 자리에 도착했을 때
    this.onSelfSeated = null; // 내 아바타가 실제로 자리에 앉았을 때
    this.tweens = [];
    this.myId = null;
    this.live = false; // 첫 상태를 받은 뒤부터는 변화가 걸어서 일어난다
    this.onPickUser = null;
    this.onPickSeat = null;
    this.moveMode = null;
    this.panel = true; // 넓은 화면 왼쪽에 패널이 떠 있는지
    this.fast = 1; // 건너뛰기 배속
    this.lastFrame = performance.now();
    this.time = 0;
    this.quality = new URLSearchParams(location.search).has('px') ? 0 : 2; // 느린 기기에서는 자동으로 낮춘다 (2 → 0)
    this.perf = { n: 0, sum: 0, hold: 4 };

    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    this.lowPower = Math.min(window.innerWidth, window.innerHeight) < 600;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    // 자동화 테스트용: ?px=0.4 처럼 주면 해상도를 고정하고 그림자를 끈다 (GPU 없는 환경에서 빨리 돌리려고)
    const px = Number(new URLSearchParams(location.search).get('px'));
    if (px > 0) renderer.setPixelRatio(px);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !(px > 0);
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);

    const scene = (this.scene = new THREE.Scene());
    const camera = (this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 950));
    const controls = (this.controls = new OrbitControls(camera, renderer.domElement));
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.addEventListener('start', () => {
      if (this.follow) Object.assign(controls, this.#viewPose(this.view).limits);
      this.goal = null;
      this.follow = false; // 손님이 직접 시점을 잡으면 따라가기를 멈춘다
    });

    this.city = buildCity(scene);
    this.roof = buildRoof(scene, this.lowPower);
    this.cab = buildElevator(scene);
    this.#buildSun();
    for (const s of SEATS) {
      const pin = document.createElement('button');
      pin.className = 'seat-pin';
      pin.type = 'button';
      pin.hidden = true;
      pin.textContent = '＋';
      pin.dataset.seatGender = s.gender;
      pin.setAttribute('aria-label', `${s.bar + 1}번 바 ${s.order + 1}번 ${s.gender === 'm' ? '남성석' : '여성석'}으로 이동`);
      pin.onclick = () => {
        if (this.roof.seatMarkers.get(s.id).visible) this.onPickSeat?.(s.id);
      };
      container.appendChild(pin);
      this.pins.set(s.id, pin);
    }
    this.staff = [];
    this.host = null;
    // 캐릭터 모델이 준비되면 직원·호스트를 세우고, 그 사이 받은 손님 상태를 반영한다
    this.ready = loadCharacters()
      .then(() => {
        this.staff = Array.from({ length: BAR_COUNT }, (_, i) => this.#makeStaff(i));
        this.host = createPerson({ gender: 'm', variant: 4, staff: true });
        const spot = this.roof.hostSpot;
        this.host.group.position.set(spot.x, 0, spot.z);
        this.host.group.rotation.y = spot.rotY;
        this.roof.group.add(this.host.group);
        if (this.pendingUsers) {
          const args = this.pendingUsers;
          this.pendingUsers = null;
          this.setUsers(...args);
        }
        if (this.previewProfile) this.setSelfPreview(this.previewProfile);
      })
      .catch((err) => console.error('characters', err));

    this.look = V(0, 0, 0); // 연출 중 카메라가 보는 점
    this.view = 'overview';
    this.resize();
    this.enterStreet(true);
    new ResizeObserver(() => this.resize()).observe(container);
    this.#bindPicking();
    renderer.setAnimationLoop(() => this.#frame());
  }

  #buildSun() {
    // 황동·유리에 은은한 반사가 생기도록 주변 반사 환경을 깐다 (three.js 내장, 별도 파일 없음)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();
    this.ambient = new THREE.HemisphereLight(0xa9b8ff, 0x2a1a10, 0.75);
    this.scene.add(this.ambient);
    const key = new THREE.DirectionalLight(0xffe6cf, 1.5);
    key.position.set(-5, 13, 9);
    key.target.position.set(0, 0, -2.5);
    key.castShadow = true;
    const size = this.lowPower ? 1024 : 2048;
    key.shadow.mapSize.set(size, size);
    Object.assign(key.shadow.camera, { left: -13, right: 23, top: 11, bottom: -10, near: 1, far: 44 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    this.scene.add(key, key.target);
  }

  // ===== 장면 전환 =====
  /** 지금 무대에 필요한 것만 켠다 (조명 수를 줄여 휴대폰에서도 가볍게) */
  #setStage(stage) {
    this.stage = stage;
    this.ambient.intensity = stage === 'roof' ? 1.35 : 0.75;
    this.ambient.color.set(stage === 'roof' ? 0xffe1f4 : 0xa9b8ff);
    this.ambient.groundColor.set(stage === 'roof' ? 0xad95c4 : 0x2a1a10);
    const street = stage === 'street';
    this.city.roofGlow.visible = street;
    this.city.street.group.visible = street;
    for (const l of this.city.street.lights) l.visible = street;
    this.roof.group.visible = !street;
    for (const l of this.roof.lights) l.visible = !street;
    this.cab.group.visible = !street;
    this.cab.light.visible = !street;
    this.labelLayer.style.display = stage === 'roof' && !this.labelsHold ? '' : 'none';
    this.perf = { n: 0, sum: 0, hold: 3 }; // 장면이 바뀐 직후의 끊김은 성능 측정에서 뺀다
  }

  /** 프레임이 계속 느리면 해상도를 낮추고, 그래도 느리면 그림자를 끈다 */
  #adaptQuality(elapsed) {
    const p = this.perf;
    if (document.hidden || this.quality === 0) return;
    if (p.hold > 0) {
      p.hold -= elapsed;
      return;
    }
    p.n++;
    p.sum += elapsed;
    if (p.n < 45) return;
    const avg = p.sum / p.n;
    this.perf = { n: 0, sum: 0, hold: 2 };
    if (avg < 0.045) return; // 22fps 이상이면 그대로
    this.quality--;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(this.quality === 1 ? Math.min(dpr, 1.25) : 1);
    if (this.quality === 0) {
      this.renderer.shadowMap.enabled = false;
      this.scene.traverse((o) => {
        if (o.material) o.material.needsUpdate = true;
      });
    }
    this.resize(); // 버퍼 크기만 다시 맞춘다 (카메라는 그대로)
  }

  #scripted(on) {
    this.script = on;
    this.controls.enabled = !on;
    if (on) this.goal = null;
  }

  #pose(p, attach = null) {
    this.attach = attach;
    this.camPos = p.pos.clone();
    this.look.copy(p.look);
    this.camFov = p.fov;
    this.shot = null;
  }

  /** 카메라를 지금 자리에서 to 까지 부드럽게 옮긴다 */
  #shotTo(to, dur) {
    return new Promise((done) => {
      this.shot = { from: { pos: this.camPos.clone(), look: this.look.clone(), fov: this.camFov }, to, t: 0, dur, done };
    });
  }

  #tween(dur, fn = () => {}) {
    return new Promise((done) => this.tweens.push({ t: 0, dur, fn, done }));
  }

  /** 1층 골목 (입장 전). intro 면 빌딩 꼭대기를 올려다보다가 문으로 내려온다 */
  enterStreet(intro = true) {
    this.follow = false;
    this.#setStage('street');
    this.#scripted(true);
    this.fast = 1;
    const s = this.city.street;
    s.hinge.rotation.y = 0;
    s.setLiftOpen(0);
    s.slotMat.color.set('#1b1611');
    this.#placePreview();
    this.#pose(intro ? SHOT.streetUp : SHOT.street);
    const token = (this.streetIntro = {});
    if (intro) {
      this.#tween(0.9).then(() => {
        if (this.streetIntro === token) this.#shotTo(SHOT.street, 3.4);
      });
    }
  }

  /** 문틈으로 눈이 한번 살피고, 문이 열린다 */
  async openStreetDoor() {
    this.streetIntro = null;
    const s = this.city.street;
    s.slotMat.color.set('#ffc37a');
    await this.#tween(0.55);
    this.#shotTo(SHOT.doorway, 1.9);
    const open = this.#tween(1.1, (k) => (s.hinge.rotation.y = ease(k) * 1.45));
    // 문이 열리면 안쪽 엘리베이터 문도 열리고, 내 분신이 걸어 들어간다
    this.#tween(0.5).then(() => this.#tween(0.9, (k) => s.setLiftOpen(ease(k))));
    if (this.preview) {
      this.preview.path = [
        { x: 0, z: s.zf + 0.2 },
        { x: 0, z: s.hallZ - 1.3 },
      ];
      this.preview.step = 0;
    }
    await open;
    await this.#tween(0.9);
  }

  /** 엘리베이터를 타고 루프탑까지. onFloor(층) 으로 층수를 알려 준다 */
  async rideElevator(onFloor) {
    this.#setStage('elevator');
    this.#scripted(true);
    this.cab.group.position.y = GROUND_Y;
    this.cab.setOpen(0);
    this.cabHold = true;
    this.#placePreview();
    this.#pose(SHOT.cabView, this.cab.group);
    this.riding = true;
    this.labelsHold = true; // 엘리베이터 문이 열리기 전에는 이름표가 문 위로 비치지 않게
    onFloor(1);
    await this.#tween(0.8);
    const rise = this.#tween(6, (k) => {
      const e = ease(k);
      this.cab.group.position.y = GROUND_Y * (1 - e);
      onFloor(1 + Math.round(e * 16));
    });
    await this.#tween(4.4);
    this.#shotTo(SHOT.cabDoor, 1.7);
    if (this.preview) {
      // 내릴 준비: 문 앞으로 가서 문 쪽을 본다
      this.preview.path = [{ x: -0.5, z: 0.1 }];
      this.preview.step = 0;
      this.preview.faceAfter = -Math.PI / 2;
    }
    await rise;
    this.riding = false;
    await this.#tween(0.4);
    this.fast = 1;
    this.#setStage('roof');
    await this.#tween(0.9, (k) => this.cab.setOpen(ease(k)));
    this.labelsHold = false;
    this.labelLayer.style.display = '';
  }

  /** 건너뛰기(기본) 또는 다시 온 손님을 위한 빠른 탑승 */
  skipRide(speed = 14) {
    if (this.riding) this.fast = Math.max(this.fast, speed);
  }

  /** 엘리베이터에서 걸어 나와 로비를 내려다보는 시점으로 */
  async stepOut() {
    const base = this.cab.group.position;
    this.camPos.add(base);
    this.look.add(base);
    this.attach = null;
    await this.#shotTo(SHOT.stepOut, 1.5);
    const v = this.#viewPose(this.view);
    await this.#shotTo({ pos: v.pos, look: v.target, fov: FOV }, 1.7);
    this.#handOver();
    this.#tween(1.2).then(() => (this.cabHold = false));
  }

  /** 연출 없이 바로 루프탑으로 (새로고침으로 자리에 돌아온 경우 등) */
  showRoof(view) {
    this.streetIntro = null;
    this.follow = false;
    this.#setStage('roof');
    this.#dropPreview();
    this.fast = 1;
    this.riding = false;
    this.cabHold = false;
    this.cab.group.position.y = 0;
    this.cab.setOpen(0);
    this.labelsHold = false;
    this.labelLayer.style.display = '';
    this.attach = null;
    this.shot = null;
    this.camFov = FOV;
    this.view = view;
    this.#handOver(true);
  }

  #handOver(instant = false) {
    this.#scripted(false);
    this.camera.fov = FOV;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(this.look);
    this.setView(this.view, instant);
  }

  // ===== 직원 =====
  #makeStaff(index) {
    const person = createPerson({ gender: index % 2 ? 'f' : 'm', variant: index + 3, staff: true });
    person.group.position.set(barCenterX(index), 0, GEO.frontZ + 0.45);
    this.roof.group.add(person.group);
    const tray = new THREE.Group();
    tray.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 16), M.metal, 0, 0, 0, false));
    tray.position.set(0.17, 0.5, 0.17); // 모델 좌표 (그룹이 확대되어 있다)
    tray.scale.setScalar(1 / CHAR_SCALE);
    tray.visible = false;
    person.body.add(tray);
    // 직원 머리 위 말풍선 ("주문하시겠어요?")
    const tag = document.createElement('div');
    tag.className = 'tag staff';
    tag.innerHTML = '<div class="bubble" hidden></div>';
    this.labelLayer.appendChild(tag);
    return {
      ...person,
      tray,
      tag,
      bubbleEl: tag.firstChild,
      index,
      path: [],
      wait: 1 + index * 2,
      job: null,
      attend: null,
      phase: 'idle',
      heading: 0,
      step: 0,
    };
  }

  #staffIdleTarget(st) {
    // 자기 구역 근처의 통로를 어슬렁거림
    const b = st.index;
    if (Math.random() < 0.18) return { x: barCenterX(b) + (Math.random() - 0.5) * 3, z: GEO.corridorZ + 0.15 };
    return { x: barCenterX(b) + (Math.random() - 0.5) * 0.5, z: GEO.frontZ + 0.6 + Math.random() * 1.8 };
  }

  /** 경로를 따라 한 걸음. 도착해서 더 갈 곳이 없으면 false */
  #stepAlong(p, dt, speed) {
    const pos = p.group.position;
    if (p.path.length === 0) {
      walkCycle(p, 0, 0);
    } else {
      const tgt = p.path[0];
      const dx = tgt.x - pos.x;
      const dz = tgt.z - pos.z;
      const dist = Math.hypot(dx, dz);
      const stepLen = speed * dt;
      if (dist <= stepLen) {
        pos.x = tgt.x;
        pos.z = tgt.z;
        p.path.shift();
      } else {
        pos.x += (dx / dist) * stepLen;
        pos.z += (dz / dist) * stepLen;
        p.heading = Math.atan2(dx, dz);
      }
      p.step += dt * speed * 3.6;
      walkCycle(p, p.step, 1);
    }
    // 부드럽게 방향 전환
    let d = p.heading - p.group.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.group.rotation.y += d * Math.min(1, dt * 10);
    return p.path.length > 0;
  }

  #updateStaff(st, dt) {
    st.update(dt);
    if (!this.#stepAlong(st, dt, 3.0)) {
      if (st.phase === 'idle') st.heading = 0;
      st.wait -= dt;
      if (st.wait <= 0) this.#staffNext(st);
    }
  }

  #staffNext(st) {
    const pos = st.group.position;
    if (st.phase === 'toBackbar') {
      // 백바에서 음료 준비 완료 → 손님 자리로
      st.tray.visible = true;
      st.tray.add((st.cargo = buildDrink(st.job.drink)));
      st.cargo.scale.setScalar(1.2);
      const seat = SEAT_BY_ID.get(st.job.seatId);
      st.path = staffRoute(pos, { x: seat.laneX, z: seat.laneZ });
      st.phase = 'toSeat';
      st.wait = 0.01;
    } else if (st.phase === 'toSeat') {
      const seat = SEAT_BY_ID.get(st.job.seatId);
      st.heading = Math.atan2(seat.x - pos.x, seat.z - pos.z);
      st.phase = 'serve';
      st.wait = 0.55;
    } else if (st.phase === 'serve') {
      st.tray.visible = false;
      if (st.cargo) disposeGroup(st.tray, st.cargo);
      st.cargo = null;
      this.#placeDrink(st.job.userId, st.job.drink, st.job.orderedAt);
      st.job = null;
      st.phase = 'idle';
      st.wait = 0.5;
    } else if (st.phase === 'attendGo') {
      // 부른 손님 앞에 도착: 주문을 기다린다
      const seat = SEAT_BY_ID.get(st.attend.seatId);
      st.heading = Math.atan2(seat.x - pos.x, seat.z - pos.z);
      st.phase = 'attending';
      st.wait = 25;
      st.bubbleEl.textContent = '주문하시겠어요?';
      st.bubbleEl.hidden = false;
      if (st.attend.userId === this.myId) this.onStaffArrived?.();
    } else if (st.phase === 'attending') {
      this.#endAttend(st);
    } else {
      const caller = this.calls.shift();
      const job = caller ? null : this.orders.shift();
      if (caller) {
        this.#attend(st, caller);
      } else if (job) {
        this.#takeJob(st, job);
      } else {
        st.path = staffRoute(pos, this.#staffIdleTarget(st));
        st.wait = 1.5 + Math.random() * 4;
      }
    }
  }

  #takeJob(st, job) {
    st.job = job;
    const x = THREE.MathUtils.clamp(barCenterX(SEAT_BY_ID.get(job.seatId).bar) + (st.index ? 0.5 : -0.5), -9, 9);
    st.path = staffRoute(st.group.position, { x, z: GEO.corridorZ - 0.25 });
    st.phase = 'toBackbar';
    st.wait = 0.45;
  }

  #attend(st, userId) {
    const av = this.avatars.get(userId);
    if (!av?.seatId) return;
    const seat = SEAT_BY_ID.get(av.seatId);
    st.attend = { userId, seatId: av.seatId };
    st.path = staffRoute(st.group.position, { x: seat.laneX, z: seat.laneZ });
    st.phase = 'attendGo';
    st.wait = 0.01;
  }

  #endAttend(st) {
    st.attend = null;
    st.bubbleEl.hidden = true;
    st.phase = 'idle';
    st.wait = 0.4;
  }

  /** 손님이 직원을 불렀다: 한가한 직원이 그 자리로 걸어간다 */
  summonStaff(userId) {
    const av = this.avatars.get(userId);
    if (!av?.seatId || this.calls.includes(userId) || this.staff.some((st) => st.attend?.userId === userId)) return;
    const seat = SEAT_BY_ID.get(av.seatId);
    const free = this.staff
      .filter((st) => !st.job && !st.attend)
      .sort((a, b) => Math.abs(a.group.position.x - seat.laneX) - Math.abs(b.group.position.x - seat.laneX));
    if (free.length) this.#attend(free[0], userId);
    else this.calls.push(userId); // 모두 바쁘면 일이 끝나는 대로
  }

  /** 주문 없이 메뉴판을 덮었을 때: 직원이 물러난다 */
  dismissStaff(userId) {
    this.calls = this.calls.filter((id) => id !== userId);
    for (const st of this.staff) {
      if (st.attend?.userId !== userId) continue;
      if (st.phase === 'attending') st.wait = 0.3;
      else {
        st.path = [];
        this.#endAttend(st);
      }
    }
  }

  // ===== 손님 =====
  /**
   * 서버 상태에 맞춘다. 처음 받은 상태는 그대로 배치하고,
   * 그 뒤의 변화(입장·대기 줄·자리 옮기기·퇴장)는 전부 걸어서 일어난다.
   */
  setUsers(users, queue, myId, now) {
    this.myId = myId;
    if (!charactersReady()) {
      this.pendingUsers = [users, queue, myId, now];
      return;
    }
    const want = new Map();
    this.seatUser.clear();
    for (const u of users) {
      want.set(u.id, { u, seatId: u.seatId, slot: null });
      this.seatUser.set(u.seatId, u.id);
    }
    queue.forEach((q, i) => want.set(q.id, { u: q, seatId: null, slot: Math.min(i, QUEUE_VISIBLE - 1) }));

    for (const [id, w] of want) {
      const u = w.u;
      let av = this.avatars.get(id);
      const isNew = !av;
      if (!av) av = this.#makeAvatar(u);
      if (isNew && id === myId) this.#dropPreview();
      av.user = u;
      av.nameEl.textContent = u.name;
      av.tag.classList.toggle('me', id === myId);
      av.tag.classList.toggle('busy', !!u.busy);
      av.tag.classList.toggle('away', !!u.away);
      av.tag.classList.toggle('focus', id === this.focusUser);
      av.tag.dataset.gender = u.gender;
      av.selfRing.visible = id === myId;

      const goal = w.seatId ? `seat:${w.seatId}` : `slot:${w.slot}`;
      if (av.goal !== goal) {
        av.goal = goal;
        av.seatId = w.seatId;
        av.slot = w.slot;
        if (w.seatId) {
          const s = SEAT_BY_ID.get(w.seatId);
          av.drinkGroup.position.set(s.drinkX, DRINK_Y, s.drinkZ);
          av.coaster.position.set(s.drinkX, TOP_Y + 0.004, s.drinkZ);
          av.drinkGroup.rotation.y = Math.atan2(s.face[0], s.face[1]);
          for (const o of this.orders) if (o.userId === id) o.seatId = w.seatId;
          // 이미 이 손님에게 가고 있던 직원도 새 자리로
          for (const st of this.staff) {
            const target = st.job?.userId === id ? st.job : st.attend?.userId === id ? st.attend : null;
            if (!target) continue;
            target.seatId = w.seatId;
            if (st.phase === 'toSeat' || st.phase === 'attendGo') st.path = staffRoute(st.group.position, { x: s.laneX, z: s.laneZ });
            else if (st.phase === 'attending') {
              st.phase = 'attendGo';
              st.path = staffRoute(st.group.position, { x: s.laneX, z: s.laneZ });
              st.bubbleEl.hidden = true;
            }
          }
        }
        if (this.live) this.#walk(av);
        else this.#place(av);
      }
      if (w.seatId && u.drink && u.orderedAt && av.orderedAt !== u.orderedAt) {
        av.orderedAt = u.orderedAt;
        this.orders = this.orders.filter((o) => o.userId !== id);
        const job = { userId: id, seatId: w.seatId, drink: u.drink, orderedAt: u.orderedAt };
        const waiter = this.staff.find((st) => st.attend?.userId === id); // 주문을 받고 있던 직원이 바로 만들러 간다
        if (isNew && now - u.orderedAt > 9000) this.#placeDrink(id, u.drink, u.orderedAt);
        else if (waiter) {
          waiter.path = [];
          this.#endAttend(waiter);
          this.#takeJob(waiter, job);
        } else this.orders.push(job);
      }
    }

    for (const [id, av] of this.avatars) {
      if (want.has(id)) continue;
      this.avatars.delete(id);
      this.orders = this.orders.filter((o) => o.userId !== id);
      this.dismissStaff(id);
      for (const st of this.staff) {
        if (st.job?.userId !== id) continue;
        st.path = [];
        st.tray.visible = false;
        if (st.cargo) disposeGroup(st.tray, st.cargo);
        st.cargo = null;
        st.job = null;
        st.phase = 'idle';
        st.wait = 0.3;
      }
      av.tag.remove();
      this.roof.group.remove(av.drinkGroup, av.coaster);
      for (const drink of [...av.drinkGroup.children]) disposeGroup(av.drinkGroup, drink);
      av.selfRing.visible = false;
      // 인사하고 엘리베이터로 걸어 나간다
      setPose(av, 'stand');
      av.path = walkRoute({ x: av.group.position.x, z: av.group.position.z }, av.atSeat, { point: NAV.elevator });
      av.atSeat = null;
      av.group.position.y = 0;
      av.selfRing.visible = false;
      this.ghosts.push(av);
    }
    this.live = true;
    this.#refreshMarkers();
  }

  #makeAvatar(u) {
    const person = createPerson({ gender: u.gender, variant: u.color });
    const drinkGroup = new THREE.Group();
    drinkGroup.visible = false;
    const selfRing = new THREE.Mesh(
      G.ring,
      new THREE.MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.95, toneMapped: false, side: THREE.DoubleSide, depthWrite: false }),
    );
    selfRing.rotation.x = -Math.PI / 2;
    selfRing.position.y = 0.025 / CHAR_SCALE;
    selfRing.scale.setScalar(1.25 / CHAR_SCALE);
    person.group.add(selfRing);
    // 새로 온 손님은 엘리베이터에서 내린다
    person.group.position.set(NAV.elevator.x, 0, NAV.elevator.z);
    person.group.rotation.y = FACE_DOOR;
    const coaster = new THREE.Mesh(coasterShape, coasterMat);
    coaster.visible = false;
    this.roof.group.add(person.group, drinkGroup, coaster);

    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.innerHTML = '<div class="bubble" hidden></div><div class="plate"><i class="dot"></i><span class="name"></span><span class="badge">통화 중</span></div>';
    this.labelLayer.appendChild(tag);
    const av = {
      ...person,
      id: u.id,
      drinkGroup,
      coaster,
      selfRing,
      tag,
      nameEl: tag.querySelector('.name'),
      bubbleEl: tag.querySelector('.bubble'),
      goal: null,
      seatId: null, // 서버가 정해 준 자리
      atSeat: null, // 지금 실제로 앉아 있는 자리
      slot: null,
      path: [],
      heading: FACE_DOOR,
      step: 0,
      settle: 1,
      talk: 0,
      cheers: 0,
      speaking: false,
      seed: hash(u.id) % 100,
      orderedAt: null,
    };
    this.avatars.set(u.id, av);
    return av;
  }

  /** 걷지 않고 바로 제자리에 */
  #place(av) {
    av.path = [];
    if (av.seatId) {
      this.#sit(av);
    } else {
      const p = queueSlot(av.slot);
      setPose(av, 'stand');
      av.atSeat = null;
      av.group.position.set(p.x, 0, p.z);
      av.heading = av.group.rotation.y = FACE_DOOR;
    }
  }

  #walk(av) {
    const target = av.seatId ? { seatId: av.seatId } : { point: queueSlot(av.slot) };
    av.path = walkRoute({ x: av.group.position.x, z: av.group.position.z }, av.atSeat, target);
    av.atSeat = null;
    av.group.position.y = 0;
    av.cheers = 0;
    av.coaster.visible = false;
    av.drinkGroup.visible = false; // 잔은 자리에 앉으면 다시 보인다
    setPose(av, 'stand');
  }

  #sit(av) {
    const s = SEAT_BY_ID.get(av.seatId);
    setPose(av, 'sit');
    av.atSeat = av.seatId;
    av.group.position.set(s.x, SIT_Y, s.z);
    av.heading = av.group.rotation.y = Math.atan2(s.face[0], s.face[1]);
    av.drinkGroup.visible = true;
    av.coaster.visible = av.drinkGroup.children.length > 0;
    av.settle = 0;
    if (av.id === this.myId) this.onSelfSeated?.();
  }

  #placeDrink(userId, kind, orderedAt) {
    const av = this.avatars.get(userId);
    if (!av || av.orderedAt !== orderedAt) return;
    for (const old of [...av.drinkGroup.children]) disposeGroup(av.drinkGroup, old);
    av.drinkGroup.add(buildDrink(kind));
    av.coaster.visible = !!av.atSeat;
    av.drinkPop = 0;
  }

  /** 말풍선 */
  say(userId, text, kind = '') {
    const av = this.avatars.get(userId);
    if (!av) return;
    av.bubbleEl.textContent = text;
    av.bubbleEl.className = `bubble ${kind}`;
    av.bubbleEl.hidden = false;
    av.talk = 1.2;
    clearTimeout(av.bubbleTimer);
    av.bubbleTimer = setTimeout(() => (av.bubbleEl.hidden = true), Math.min(9000, 3500 + text.length * 90));
  }

  cheers(userId) {
    const av = this.avatars.get(userId);
    if (!av?.atSeat) return;
    av.cheers = 1.3;
    av.partner = null;
    // 서로 건배를 눌렀을 때만 두 잔을 중간에서 맞댄다.
    for (const id of Object.values(neighborSeats(av.atSeat))) {
      const peer = this.avatars.get(this.seatUser.get(id));
      if (!peer?.atSeat || !peer.cheers || (peer.partner && peer.partner !== av.id)) continue;
      peer.cheers = av.cheers;
      peer.partner = av.id;
      av.partner = peer.id;
      break;
    }
  }

  /** 입장 카드에서 고른 내 모습: 1층 골목과 엘리베이터에서 3인칭으로 보인다 */
  setSelfPreview(profile) {
    this.previewProfile = profile;
    if (!charactersReady()) return;
    this.#dropPreview();
    const p = createPerson({ gender: profile.gender || 'm', variant: profile.variant || 0 });
    p.path = [];
    p.step = 0;
    p.heading = 0;
    this.preview = p;
    this.#placePreview();
  }

  #dropPreview() {
    if (!this.preview) return;
    this.preview.group.parent?.remove(this.preview.group);
    this.preview = null;
  }

  /** 지금 무대에 맞는 자리에 분신을 세운다 */
  #placePreview() {
    const p = this.preview;
    if (!p) return;
    p.path = [];
    p.faceAfter = null;
    if (this.stage === 'elevator') {
      this.cab.group.add(p.group);
      p.group.position.set(0.2, 0, -0.1);
      p.heading = p.group.rotation.y = Math.PI / 2; // 유리창(+x) 너머 도시를 본다
    } else if (this.stage === 'street') {
      const s = this.city.street;
      s.group.add(p.group);
      p.group.position.set(0.3, 0.16, s.zf + 2.6);
      p.heading = p.group.rotation.y = Math.PI; // 문(-z)을 본다
    } else {
      p.group.parent?.remove(p.group);
    }
    walkCycle(p, 0, 0);
  }

  setSpeaking(userId, on) {
    const av = this.avatars.get(userId);
    if (!av || av.speaking === on) return;
    av.speaking = on;
    av.tag.classList.toggle('speaking', on);
  }

  /** 도크에서 고른 1:1 상대(또는 null): 3D 이름표를 강조해 어느 손님과 대화 중인지 보여 준다 */
  setFocusUser(userId) {
    if (this.focusUser === userId) return;
    this.avatars.get(this.focusUser)?.tag.classList.remove('focus');
    this.focusUser = userId;
    this.avatars.get(userId)?.tag.classList.add('focus');
  }

  /** 자리 옮기기 모드: 앉을 수 있는 빈자리를 표시 */
  setMoveMode(gender) {
    this.moveMode = gender || null;
    if (!gender) for (const pin of this.pins.values()) pin.hidden = true;
    this.#refreshMarkers();
  }

  #refreshMarkers() {
    for (const s of SEATS) {
      this.roof.seatMarkers.get(s.id).visible = !!this.moveMode && s.gender === this.moveMode && !this.seatUser.has(s.id);
    }
    // 누르는 영역을 보이는 모습에 맞춘다: 빈자리는 스툴 높이, 손님이 있으면 사람 키
    for (const hit of this.roof.hits) {
      const taken = this.seatUser.has(hit.userData.seatId);
      hit.scale.y = taken ? 1 : 0.5;
      hit.position.y = taken ? 0.95 : 0.475;
    }
  }

  // ===== 카메라 =====
  #viewPose(view) {
    // 넓은 화면에서는 왼쪽 패널을 뺀 영역에 맞춘다
    const aspect = (this.size.w - this.inset) / this.size.h;
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    let target;
    let dir;
    let dist;
    if (view === 'overview') {
      target = V(0, this.moveMode ? 0.8 : 1.49, -2.1);
      dir = this.moveMode ? V(0, 0.76, 0.65) : V(0, 0.365, 0.931);
      dist = THREE.MathUtils.clamp(Math.max(10.8 / (t * aspect), 5.3 / t), 14.6, 84);
    } else if (view === 'foyer') {
      target = V(15.2, 1.0, 5.4);
      dir = V(-0.1, 0.6, 0.8);
      dist = THREE.MathUtils.clamp(Math.max(4.9 / (t * aspect), 3.3 / t), 9, 26);
    } else if (view.seatId && !this.moveMode) {
      const seat = SEAT_BY_ID.get(view.seatId);
      const adjacent = Object.values(neighborSeats(seat.id))
        .filter(Boolean)
        .map((id) => SEAT_BY_ID.get(id));
      const group = [seat, ...adjacent];
      target = V(0, 1.13, 0);
      for (const s of group) {
        target.x += s.x / group.length;
        target.z += s.z / group.length;
      }
      dir = V((barCenterX(seat.bar) - seat.x) * 1.44, 4.29, 3.6);
      dist = THREE.MathUtils.clamp(Math.max(5.65, 1.98 / (t * aspect)), 5.65, 17);
    } else {
      const compact = aspect < 1.1;
      target = V(barCenterX(view.bar), compact && !this.moveMode ? 1.28 : 0.79, -1.75);
      dir = compact && !this.moveMode ? V(0, 0.61, 0.7924) : V(0, 0.748, 0.664);
      dist = THREE.MathUtils.clamp(Math.max(3.1 / (t * aspect), 9.9), 9.9, 26);
    }
    const { phi, theta } = new THREE.Spherical().setFromVector3(dir);
    const limits = cameraLimits(this.moveMode && view.seatId ? { bar: view.bar } : view, dist, phi, theta);
    return { pos: target.clone().addScaledVector(dir.normalize(), dist), target, limits };
  }

  /** 손님이 돌려 놓은 시점을 지금 보던 자리로 되돌린다 */
  resetView() {
    this.setView(this.view);
  }

  /** 'overview' | 'foyer' | { bar } */
  setView(view, instant = false) {
    this.view = view;
    if (this.script) return; // 연출이 끝나면 이 시점으로 넘어간다
    const v = this.#viewPose(view);
    Object.assign(this.controls, v.limits);
    if (instant || this.reduceMotion.matches) {
      this.camera.position.copy(v.pos);
      this.controls.target.copy(v.target);
      this.goal = null;
    } else {
      this.goal = v;
    }
  }

  /** 내 자리로. 걸어가는 동안은 카메라가 나를 따라가고, 앉으면 그 바를 비춘다 */
  focusSeat(seatId, instant = false) {
    this.reveal = this.view === 'foyer' && !instant && !this.reduceMotion.matches;
    this.follow = !instant;
    this.followSeat = seatId;
    if (instant) this.setView({ bar: SEAT_BY_ID.get(seatId).bar, seatId }, true);
  }

  #followMe() {
    const me = this.avatars.get(this.myId);
    if (!me || !me.seatId) return;
    if (me.atSeat && me.atSeat !== this.followSeat) return; // 아직 옛 자리에 앉아 있는 프레임
    if (me.atSeat) {
      this.follow = false;
      this.setView({ bar: SEAT_BY_ID.get(me.atSeat).bar, seatId: me.atSeat });
    } else if (me.group.position.x > NAV.wallX + 0.2) {
      if (this.view !== 'foyer') this.setView('foyer'); // 아직 로비: 문을 지날 때까지 로비를 비춘다
    } else {
      if (this.script) return;
      if (this.reveal) {
        // 문을 지나면 전체를 먼저 보여 주고, 휴대폰에서는 배정된 바까지 바로 당긴다.
        if (this.view === 'foyer') {
          this.setView(this.size.w - this.inset >= 850 ? 'overview' : { bar: SEAT_BY_ID.get(me.seatId).bar });
        }
        return;
      }
      this.view = { bar: SEAT_BY_ID.get(me.seatId).bar };
      const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
      const aspect = (this.size.w - this.inset) / this.size.h;
      const target = V(me.group.position.x, 1.0, me.group.position.z - 1.2);
      const dist = THREE.MathUtils.clamp(Math.max(3.4 / (t * aspect), 3.9 / t), 9, 22);
      this.goal = { pos: target.clone().addScaledVector(V(0.04, 0.66, 0.75).normalize(), dist), target };
    }
  }

  /** 넓은 화면에서 왼쪽 패널이 있는 동안에는 장면을 오른쪽으로 민다 */
  setPanel(on) {
    if (this.panel === on) return;
    this.panel = on;
    this.resize(true);
  }

  resize(force = false) {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    const changed = force || Math.abs(this.camera.aspect - w / h) > 0.01;
    this.camera.aspect = w / h;
    const split = matchMedia('(max-height: 540px) and (orientation: landscape)').matches && document.body.dataset.phase === 'seated';
    this.inset = w >= 860 && this.panel && !split ? 430 : 0;
    if (this.inset) this.camera.setViewOffset(w, h, -this.inset / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.size = { w, h };
    if (changed && !this.script && this.view) this.setView(this.view, this.time < 0.5);
  }

  // 작은 화면의 전체 보기에서는 구역을 먼저 확대하고, 선택 버튼을 실제 의자에 연결한다.
  #updatePins() {
    const { w, h } = this.size;
    const v = new THREE.Vector3();
    const tip = new THREE.Vector3();
    for (const s of SEATS) {
      const pin = this.pins.get(s.id);
      const marker = this.roof.seatMarkers.get(s.id);
      const active = marker.visible && !this.script && this.stage === 'roof' && (this.view === 'overview' ? w - this.inset >= 850 : this.view.bar === s.bar);
      if (!active) {
        pin.hidden = true;
        continue;
      }
      v.set(s.x - 0.41 * s.face[0], 1.36, s.z).project(this.camera);
      const x = (w * (1 + v.x)) / 2,
        y = (h * (1 - v.y)) / 2;
      pin.hidden = v.z > 1 || x < this.inset + 16 || x > w - 16 || y < 65 || y > h - 62;
      if (pin.hidden) continue;
      tip.set(s.x, 0.82, s.z).project(this.camera);
      const dx = ((tip.x - v.x) * w) / 2,
        dy = ((v.y - tip.y) * h) / 2;
      pin.style.transform = `translate(${x - 22}px,${y - 22}px)`;
      pin.style.setProperty('--angle', Math.atan2(dy, dx) + 'rad');
      pin.style.setProperty('--distance', Math.hypot(dx, dy) + 'px');
    }
  }

  #bindPicking() {
    const el = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    let down = null;
    el.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, t: e.timeStamp }));
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || e.timeStamp - down.t > 600) return;
      if (this.script || this.stage !== 'roof') return;
      const r = el.getBoundingClientRect();
      if (this.moveMode) {
        // 자리 옮기기 중에는 누른 곳에서 가장 가까운 빛나는 빈자리를 고른다 (작은 화면에서도 누르기 쉽게)
        const v = new THREE.Vector3();
        let best = null;
        let bestD = 26;
        for (const [seatId, marker] of this.roof.seatMarkers) {
          if (!marker.visible || (this.view.bar !== undefined && SEAT_BY_ID.get(seatId).bar !== this.view.bar)) continue;
          v.set(marker.position.x, 0.5, marker.position.z).project(this.camera);
          const d = Math.hypot(r.left + (v.x * 0.5 + 0.5) * r.width - e.clientX, r.top + (-v.y * 0.5 + 0.5) * r.height - e.clientY);
          if (d < bestD) {
            bestD = d;
            best = seatId;
          }
        }
        if (best) return this.onPickSeat?.(best);
      }
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.intersectObjects(this.roof.hits, false)[0];
      if (!hit) return this.onPickUser?.(null);
      const seatId = hit.object.userData.seatId;
      const userId = this.seatUser.get(seatId);
      if (userId) this.onPickUser?.(userId);
      else this.onPickSeat?.(seatId);
    });
  }

  // ===== 매 프레임 =====
  #updateCamera(dt, elapsed, t) {
    if (!this.script) {
      if (this.goal) {
        const k = 1 - Math.exp(-Math.min(elapsed, 0.5) * 3.2);
        this.camera.position.lerp(this.goal.pos, k);
        this.controls.target.lerp(this.goal.target, k);
        if (this.camera.position.distanceTo(this.goal.pos) < 0.02 && this.controls.target.distanceTo(this.goal.target) < 0.02) this.goal = null;
      }
      // 시점 전환과 걷기 연출 도중에는 도착 시점의 거리 제한으로 카메라가 튀지 않게 한다.
      if (this.goal || this.follow) this.camera.lookAt(this.controls.target);
      else this.controls.update();
      this.camera.updateMatrixWorld();
      return;
    }
    const s = this.shot;
    if (s) {
      s.t += dt;
      const k = ease(clamp01(s.t / s.dur));
      this.camPos.lerpVectors(s.from.pos, s.to.pos, k);
      this.look.lerpVectors(s.from.look, s.to.look, k);
      this.camFov = s.from.fov + (s.to.fov - s.from.fov) * k;
      if (s.t >= s.dur) {
        this.shot = null;
        s.done();
      }
    }
    const base = this.attach ? this.attach.position : null;
    const cam = this.camera;
    cam.position.copy(this.camPos);
    if (base) cam.position.add(base);
    // 손에 든 카메라처럼 아주 살짝 흔들림 (엘리베이터가 움직일 때는 조금 더)
    const shake = this.reduceMotion.matches ? 0 : this.riding ? 0.006 : 0.012;
    cam.position.x += Math.sin(t * (this.riding ? 23 : 0.6)) * shake;
    cam.position.y += Math.sin(t * (this.riding ? 31 : 0.45) + 1) * shake * 0.6;
    const lookAt = base ? this.look.clone().add(base) : this.look;
    cam.lookAt(lookAt);
    if (Math.abs(cam.fov - this.camFov) > 0.01) {
      cam.fov = this.camFov;
      cam.updateProjectionMatrix();
    }
  }

  #updateDoors(dt) {
    if (this.stage === 'street') return;
    let nearBar = false;
    let nearCab = false;
    const check = (p) => {
      const pos = p.group.position;
      if (Math.hypot(pos.x - NAV.wallX, pos.z - NAV.doorZ) < 1.7) nearBar = true;
      if (Math.hypot(pos.x - NAV.elevator.x, pos.z - NAV.elevator.z) < 1.25) nearCab = true;
    };
    for (const av of this.avatars.values()) if (!av.atSeat) check(av);
    for (const g of this.ghosts) check(g);
    const toward = (cur, want, speed) => cur + THREE.MathUtils.clamp(want - cur, -speed * dt, speed * dt);
    this.roof.setDoor(toward(this.roof.doorOpen, nearBar ? 1 : 0, 2.2));
    if (this.stage === 'roof') this.cab.setOpen(toward(this.cab.open, nearCab || this.cabHold ? 1 : 0, 1.5));
  }

  #updateAvatars(dt, t) {
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.update(dt);
      if (this.#stepAlong(g, dt, WALK_SPEED)) continue;
      this.roof.group.remove(g.group);
      this.ghosts.splice(i, 1);
    }

    const v = new THREE.Vector3();
    const { w, h } = this.size;
    const far = this.camera.position.distanceTo(this.controls.target) > 19;
    this.labelLayer.classList.toggle('far', far);
    const crowded = this.view === 'overview' && this.seatUser.size > SEATS_PER_BAR;
    this.labelLayer.classList.toggle('compact', crowded || (far && w < 600));
    const lobbyCam = this.script || this.view === 'foyer';
    const neighbors = Object.values(neighborSeats(this.view.seatId));
    for (const av of this.avatars.values()) {
      if (av.atSeat) {
        // 자리에 앉아서: 숨쉬기, 말할 때 끄덕임
        av.settle = Math.min(1, av.settle + dt * 4);
        av.group.position.y = SIT_Y + (1 - ease(av.settle)) * 0.1;
        av.talk = Math.max(0, av.talk - dt);
        const lively = av.talk > 0 || av.speaking ? 1 : 0;
        av.body.position.y = (Math.sin(t * 1.6 + av.seed) * 0.004 + lively * Math.abs(Math.sin(t * 9)) * 0.012) / CHAR_SCALE;
        const partner = av.cheers && this.avatars.get(av.partner);
        const peer = partner || (av.id === this.myId ? this.avatars.get(this.focusUser) : av.id === this.focusUser ? this.avatars.get(this.myId) : null);
        let turn = Math.sin(t * 0.5 + av.seed) * 0.22;
        if (peer?.atSeat && Object.values(neighborSeats(av.atSeat)).includes(peer.atSeat)) {
          const angle = Math.atan2(peer.group.position.x - av.group.position.x, peer.group.position.z - av.group.position.z) - av.heading;
          turn = THREE.MathUtils.clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -0.62, 0.62);
        }
        av.headTurn = THREE.MathUtils.damp(av.headTurn, turn, 6, dt);
        av.headNod = lively * Math.sin(t * 9) * 0.08;
      } else {
        av.headTurn = Math.sin(t * 0.4 + av.seed) * (av.path.length ? 0.05 : 0.3);
        av.headNod = 0;
        const wasWalking = av.path.length > 0;
        const walking = this.#stepAlong(av, dt, WALK_SPEED);
        if (wasWalking && !walking) {
          if (av.seatId) this.#sit(av);
          else av.heading = FACE_DOOR;
        }
      }
      av.selfRing.material.opacity = 0.65 + Math.sin(t * 3) * 0.3;

      // 음료 등장 / 건배
      if (av.drinkPop !== undefined && av.drinkPop < 1) {
        av.drinkPop = Math.min(1, av.drinkPop + dt * 3);
        av.drinkGroup.scale.setScalar(ease(av.drinkPop));
      }
      if (av.cheers > 0 && av.atSeat) {
        av.cheers = Math.max(0, av.cheers - dt);
        const k = this.reduceMotion.matches ? 0 : Math.sin((1 - av.cheers / 1.3) * Math.PI);
        const s = SEAT_BY_ID.get(av.atSeat);
        const peer = this.avatars.get(av.partner);
        const other = peer?.partner === av.id && peer.atSeat && peer.coaster.visible && SEAT_BY_ID.get(peer.atSeat);
        let dx = -s.face[0] * 0.22,
          dz = -s.face[1] * 0.22;
        if (other) {
          dx = other.drinkX - s.drinkX;
          dz = other.drinkZ - s.drinkZ;
          const scale = Math.max(0, 0.5 - 0.085 / Math.hypot(dx, dz));
          dx *= scale;
          dz *= scale;
        }
        av.drinkGroup.position.set(s.drinkX + dx * k, DRINK_Y + k * 0.45, s.drinkZ + dz * k);
        av.armRaise = k;
        if (!av.cheers) av.partner = null;
      } else av.armRaise = 0;
      av.update(dt);

      // 이름표 위치 (로비를 보는 동안에는 벽 너머 바 손님의 이름표를 숨긴다)
      v.set(av.group.position.x, TAG_Y, av.group.position.z).project(this.camera);
      const behindWall = lobbyCam && av.group.position.x < NAV.wallX;
      const showName = !this.view.seatId || av.id === this.myId || (av.atSeat && neighbors.includes(av.atSeat)) || !av.bubbleEl.hidden;
      const visible = showName && !this.moveMode && !behindWall && (lobbyCam || av.seatId) && v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.2;
      av.tag.style.display = visible ? '' : 'none';
      if (visible) {
        av.tag.style.transform = `translate(${((v.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * h).toFixed(1)}px)`;
        av.tag.style.zIndex = String(Math.round((1 - v.z) * 100000));
      }
    }

    if (this.follow) this.#followMe();
  }

  #frame() {
    const nowMs = performance.now();
    const elapsed = (nowMs - this.lastFrame) / 1000;
    this.lastFrame = nowMs;
    this.#adaptQuality(elapsed);
    // 느린 GPU에서 한 프레임이 100ms를 넘어도 주문 기한과 보행 속도가 어긋나지 않도록 나눠 계산한다.
    const duration = Math.min(elapsed, 1.5);
    const steps = Math.max(1, Math.ceil(duration / 0.1));
    for (let i = 0; i < steps; i++) this.#advance(duration / steps);
    if (this.stage === 'roof') this.roof.garden.update(this.reduceMotion.matches ? 0 : this.time, this.quality, this.camera);
    if (this.moveMode) this.#updatePins();
    this.renderer.render(this.scene, this.camera);
  }

  #advance(real) {
    const dt = real * this.fast;
    const t = (this.time += real);

    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.t += dt;
      tw.fn(clamp01(tw.t / tw.dur));
      if (tw.t >= tw.dur) {
        this.tweens.splice(i, 1);
        tw.done();
      }
    }
    this.#updateCamera(dt, real, t);

    // 골목을 보는 동안에도 루프탑은 계속 돌아간다 (올라갔을 때 밀린 일이 한꺼번에 일어나지 않게)
    for (const st of this.staff) this.#updateStaff(st, real);
    if (this.preview && this.preview.group.parent) {
      const p = this.preview;
      p.update(real);
      const wasWalking = p.path.length > 0;
      if (!this.#stepAlong(p, real, WALK_SPEED * 0.8) && wasWalking && p.faceAfter !== null) p.heading = p.faceAfter;
      p.headTurn = Math.sin(t * 0.4) * 0.15;
    }
    this.#updateDoors(real);
    this.#updateAvatars(real, t);
    if (this.stage !== 'street') {
      // 직원 말풍선 위치
      const sv = new THREE.Vector3();
      for (const st of this.staff) {
        if (st.bubbleEl.hidden) continue;
        sv.set(st.group.position.x, TAG_Y, st.group.position.z).project(this.camera);
        st.tag.style.transform = `translate(${((sv.x * 0.5 + 0.5) * this.size.w).toFixed(1)}px, ${((-sv.y * 0.5 + 0.5) * this.size.h).toFixed(1)}px)`;
        st.tag.style.zIndex = '200000';
      }
      if (this.host) {
        this.host.update(real);
        this.host.headTurn = Math.sin(t * 0.5) * 0.35;
      }
      const pulse = 0.55 + Math.sin(t * 4) * 0.35;
      for (const m of this.roof.seatMarkers.values()) {
        if (!m.visible) continue;
        m.material.opacity = pulse;
        m.scale.setScalar(1.15 + Math.sin(t * 4) * 0.1);
      }
    }
  }
}
