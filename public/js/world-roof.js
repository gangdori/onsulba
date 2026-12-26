// 루프탑: 달의 정원과 모델 로딩 중 쓰는 기본 카운터 + 엘리베이터에서 내려 줄 서는 비밀 로비
import { THREE, std, glow, canvasTexture, mesh, box, G, M, TOP_Y, mergeStatic } from './kit.js';
import { buildGarden } from './garden.js';
import { makeGlowTexture } from './world-city.js';
import { GEO, SEATS, BAR_COUNT, barCenterX, NAV } from '/shared/layout.js';

const W = GEO.roomHalfWidth;
const add = (g, ...items) => g.add(...items);

function buildShell(g) {
  const frame = std('#3a4150', { roughness: 0.4, metalness: 0.65 });
  const zB = GEO.wallZ;
  const zF = GEO.roomFrontZ;
  add(g, box(M.pane, -W - 0.02, -W, 0, 1.1, zB, zF));
  add(g, box(frame, -W - 0.05, -W + 0.02, 1.05, 1.1, zB, zF));
  // 앞쪽: 허리 높이 유리 난간
  add(g, box(M.pane, -W, W, 0.08, 1.1, zF - 0.02, zF), box(M.brass, -W, W, 1.1, 1.15, zF - 0.05, zF + 0.03), box(frame, -W, W, 0, 0.08, zF - 0.05, zF + 0.03));
  for (let x = -W; x <= W + 0.01; x += 4.6) add(g, box(frame, x - 0.025, x + 0.025, 0, 1.1, zF - 0.04, zF + 0.02));

  add(g, box(M.pane, W, W + 0.02, 0, 1.1, zB, NAV.foyer.z0 - 0.16));
  add(g, box(frame, W - 0.02, W + 0.05, 1.05, 1.1, zB, NAV.foyer.z0 - 0.16));

  // 오른쪽: 로비와 사이의 벽 (문 자리만 뚫려 있다)
  const plaster = std('#1c2a26', { roughness: 0.9 });
  const wains = std('#2b1b14', { roughness: 0.8 });
  const d0 = NAV.doorZ - 0.75;
  const d1 = NAV.doorZ + 0.75;
  for (const [z0, z1] of [
    [NAV.foyer.z0 - 0.16, d0],
    [d1, NAV.foyer.z1],
  ]) {
    add(g, box(plaster, W, W + 0.16, 0, 3.3, z0, z1, true), box(wains, W - 0.03, W + 0.19, 0, 1.1, z0, z1));
  }
  add(g, box(plaster, W, W + 0.16, 2.45, 3.3, d0, d1), box(M.brass, W - 0.02, W + 0.18, 2.4, 2.46, d0 - 0.06, d1 + 0.06));
  add(g, box(wains, W - 0.03, W + 0.19, 0, 2.46, d0 - 0.1, d0), box(wains, W - 0.03, W + 0.19, 0, 2.46, d1, d1 + 0.1));
}

function buildCounters(g) {
  const H = GEO.counterHeight;
  const D = GEO.counterDepth;
  const bodyMat = std('#35211a', { roughness: 0.8 });
  const topMat = std('#76584a', { roughness: 0.42 });
  const glowMat = glow('#ffb066');
  const seg = (x0, x1, z0, z1) => add(g, box(bodyMat, x0, x1, 0, H, z0, z1, true), box(topMat, x0, x1, H, H + 0.07, z0, z1, true));
  // 손님 쪽 면: 상판 아래 간접조명 + 황동 발걸이
  const trim = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.02, 0.025, alongX ? 0.02 : len), glowMat);
    strip.position.set((x0 + x1) / 2, H - 0.03, (z0 + z1) / 2);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 8), M.brass);
    rail.rotation.set(alongX ? 0 : Math.PI / 2, 0, alongX ? Math.PI / 2 : 0);
    rail.position.set((x0 + x1) / 2, 0.24, (z0 + z1) / 2);
    g.add(strip, rail);
  };
  const edges = [-W];
  for (let b = 0; b < BAR_COUNT; b++) {
    const cx = barCenterX(b);
    const h = GEO.barWidth / 2;
    seg(cx - h, cx - h + D, GEO.frontZ, GEO.tipZ); // 왼쪽 팔
    seg(cx + h - D, cx + h, GEO.frontZ, GEO.tipZ); // 오른쪽 팔
    seg(cx - h + D, cx + h - D, GEO.tipZ - D, GEO.tipZ); // 끝
    const o = 0.07;
    trim(cx - h - o, GEO.frontZ + D, cx - h - o, GEO.tipZ + o);
    trim(cx + h + o, GEO.frontZ + D, cx + h + o, GEO.tipZ + o);
    trim(cx - h - o, GEO.tipZ + o, cx + h + o, GEO.tipZ + o);
    edges.push(cx - h, cx + h);
  }
  edges.push(W);
  // 바와 바를 잇는 연결 카운터 → 전체가 한 줄의 지그재그 카운터가 된다
  for (let i = 0; i < edges.length; i += 2) {
    seg(edges[i], edges[i + 1], GEO.frontZ, GEO.frontZ + D);
    trim(edges[i], GEO.frontZ + D + 0.07, edges[i + 1], GEO.frontZ + D + 0.07);
  }
}

function buildSeats(g, fallback) {
  const seatMarkers = new Map();
  const hits = [];
  const markerMat = new THREE.MeshBasicMaterial({
    color: '#ffc46b',
    transparent: true,
    opacity: 0.9,
    toneMapped: false,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const s of SEATS) {
    const stool = new THREE.Group();
    stool.position.set(s.x, 0, s.z);
    const ring = mesh(G.stoolRing, M.brass, 0, 0.3, 0, false);
    ring.rotation.x = Math.PI / 2;
    stool.add(
      mesh(G.stoolSeat, M.cushion[s.gender], 0, GEO.seatHeight - 0.04, 0),
      mesh(G.stoolPole, M.metal, 0, 0.35, 0),
      mesh(G.stoolBase, M.metal, 0, 0.015, 0),
      ring,
    );
    fallback.add(stool);

    const marker = new THREE.Mesh(G.ring, markerMat.clone());
    marker.material.color.set(s.gender === 'm' ? '#79aefc' : '#ff94b4');
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(s.x, 0.02, s.z);
    marker.visible = false;
    marker.userData.dynamic = true;
    g.add(marker);
    seatMarkers.set(s.id, marker);

    const hit = new THREE.Mesh(G.hit, new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(s.x, 0.475, s.z);
    hit.scale.y = 0.5;
    hit.userData.seatId = s.id;
    hit.userData.dynamic = true;
    g.add(hit);
    hits.push(hit);
  }
  return { seatMarkers, hits };
}

/** 엘리베이터에서 내리면 나오는 로비: 로프를 따라 줄을 서고, 호스트가 문을 열어 준다 */
function buildFoyer(g) {
  const { x0, x1, z0, z1 } = NAV.foyer;
  const xe = x1 + 2.2; // 엘리베이터 뒤쪽 끝
  const carpet = std('#16261f', { roughness: 0.95 });
  const runner = std('#5a1a22', { roughness: 0.95 });
  const plaster = std('#1c2a26', { roughness: 0.9 });
  const wains = std('#2b1b14', { roughness: 0.8 });
  add(g, box(carpet, x0, x1, -0.02, 0.012, z0, z1), box(runner, x0, x1, 0.012, 0.02, NAV.doorZ - 0.65, NAV.doorZ + 0.65));
  // 뒤쪽 벽 (앞쪽은 들여다보이도록 비워 둔다)
  add(g, box(plaster, x0, xe, 0, 3.3, z0 - 0.16, z0, true), box(wains, x0, xe, 0, 1.1, z0, z0 + 0.03));
  // 엘리베이터 쪽 벽: 문 자리만 뚫림
  const e0 = NAV.doorZ - 0.9;
  const e1 = NAV.doorZ + 0.9;
  add(g, box(plaster, x1, x1 + 0.1, 0, 3.3, z0, e0, true), box(plaster, x1, x1 + 0.1, 0, 3.3, e1, z1, true), box(plaster, x1, x1 + 0.1, 2.5, 3.3, e0, e1));
  add(
    g,
    box(M.brass, x1 - 0.03, x1, 0, 2.5, e0 - 0.08, e0),
    box(M.brass, x1 - 0.03, x1, 0, 2.5, e1, e1 + 0.08),
    box(M.brass, x1 - 0.03, x1, 2.5, 2.58, e0 - 0.08, e1 + 0.08),
  );
  add(g, box(plaster, x1, xe, 0, 3.3, z1 - 0.1, z1, true), box(std('#15161b'), x1, xe + 0.05, 3.3, 3.42, z0 - 0.16, z1));

  // 벽등, 액자, 네온 "쉿"
  const sconceLight = new THREE.PointLight(0xffa860, 9, 9, 1.7);
  sconceLight.position.set(15.2, 2.5, z0 + 1.2);
  g.add(sconceLight);
  const halo = new THREE.SpriteMaterial({ map: makeGlowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  for (const x of [13.4, 15.9, 18.3]) {
    const s = new THREE.Sprite(halo);
    s.position.set(x, 2.25, z0 + 0.2);
    s.scale.setScalar(1.1);
    add(
      g,
      box(M.brass, x - 0.05, x + 0.05, 2.0, 2.2, z0, z0 + 0.1),
      mesh(new THREE.SphereGeometry(0.07, 10, 8), glow('#ffd9a8'), x, 2.26, z0 + 0.14, false),
      s,
    );
  }
  for (const [x, w] of [
    [14.65, 0.9],
    [17.1, 0.7],
  ])
    add(
      g,
      box(M.brass, x - w / 2, x + w / 2, 1.45, 2.35, z0, z0 + 0.03),
      box(std('#0f1512'), x - w / 2 + 0.06, x + w / 2 - 0.06, 1.51, 2.29, z0 + 0.03, z0 + 0.04),
    );
  // 입구에서도 세 바의 색과 아치를 알아볼 수 있게 한다.
  const art = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#11142f';
    c.fillRect(0, 0, 256, 256);
    for (const [i, color] of ['#f97779', '#55cdb6', '#aa93f6'].entries()) {
      const x = 50 + i * 78;
      c.beginPath();
      c.arc(x, 100, 32, Math.PI, 2 * Math.PI);
      c.lineTo(x + 32, 222);
      c.lineTo(x - 32, 222);
      c.closePath();
      c.fillStyle = color;
      c.fill();
      c.strokeStyle = '#ffdda0';
      c.lineWidth = 4;
      c.stroke();
    }
    c.beginPath();
    c.arc(128, 46, 21, 0, 2 * Math.PI);
    c.fillStyle = '#fff5c5';
    c.fill();
  });
  const painting = new THREE.MeshBasicMaterial({ map: art, toneMapped: false });
  for (const [x, width] of [
    [14.65, 0.78],
    [17.1, 0.58],
  ]) {
    add(g, mesh(new THREE.PlaneGeometry(width, 0.78), painting, x, 1.9, z0 + 0.045, false));
  }
  const neon = canvasTexture(256, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 170px "Pretendard Variable", sans-serif';
    for (const b of [44, 20, 8]) {
      c.shadowColor = '#ff5d8f';
      c.shadowBlur = b;
      c.fillStyle = '#ff5d8f';
      c.fillText('쉿', w / 2, h / 2 + 8);
    }
    c.shadowBlur = 0;
    c.fillStyle = '#fff1f5';
    c.fillText('쉿', w / 2, h / 2 + 8);
  });
  const shh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({ map: neon, transparent: true, toneMapped: false, depthWrite: false }),
  );
  shh.position.set(x0 + 0.18, 2.95, NAV.doorZ);
  shh.rotation.y = Math.PI / 2;
  g.add(shh);
  document.fonts?.load('800 170px "Pretendard Variable"', '쉿').then(() => (neon.needsUpdate = true));

  // 대기 줄을 가르는 로프
  const rope = std('#7a1f2a', { roughness: 0.8 });
  const posts = [12.5, 14.4, 16.3, 18.2];
  for (const x of posts)
    add(
      g,
      mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.95, 10), M.brass, x, 0.475, 6.38),
      mesh(new THREE.SphereGeometry(0.06, 10, 8), M.brass, x, 0.97, 6.38),
      mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.04, 14), M.brass, x, 0.02, 6.38),
    );
  for (let i = 0; i < posts.length - 1; i++) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(posts[i], 0.85, NAV.rope.z),
      new THREE.Vector3((posts[i] + posts[i + 1]) / 2, 0.65, NAV.rope.z),
      new THREE.Vector3(posts[i + 1], 0.85, NAV.rope.z),
    );
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.025, 6), rope));
  }

  // 바로 들어가는 문 (양쪽으로 열리는 두 짝, 둥근 창)
  const doorMat = std('#10261d', { roughness: 0.55 });
  const leaves = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(W + 0.08, 0, NAV.doorZ + side * 0.75);
    const zA = side < 0 ? 0 : -0.74;
    hinge.add(box(doorMat, -0.035, 0.035, 0, 2.4, zA, zA + 0.74, true), box(M.brass, -0.045, 0.045, 0.02, 0.3, zA + 0.05, zA + 0.69));
    hinge.add(mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 20), M.brass, 0, 1.6, zA + 0.37, false).rotateY(Math.PI / 2));
    hinge.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 16), glow('#ffb46a'), 0, 1.6, zA + 0.37, false).rotateZ(Math.PI / 2));
    hinge.userData.side = side;
    hinge.userData.dynamic = true;
    g.add(hinge);
    return hinge;
  });

  // 호스트 자리: 문 옆 안내 데스크 (캐릭터는 모델이 준비되면 scene 이 세운다)
  const hostSpot = { x: 12.25, z: 4.5, rotY: Math.PI * 0.42 };
  add(
    g,
    box(wains, 12.55, 13.05, 0, 1.05, 3.95, 4.35, true),
    box(M.brass, 12.5, 13.1, 1.05, 1.09, 3.9, 4.4),
    mesh(new THREE.SphereGeometry(0.07, 10, 8), glow('#ffcf8f'), 12.8, 1.2, 4.15, false),
  );

  return { leaves, hostSpot, lights: [sconceLight] };
}

export function buildRoof(scene, lowPower) {
  const g = new THREE.Group();
  buildShell(g);
  const fallback = new THREE.Group();
  buildCounters(fallback);
  const seats = buildSeats(g, fallback);
  mergeStatic(fallback);
  const foyer = buildFoyer(g);
  mergeStatic(g);
  g.add(fallback);
  const garden = buildGarden(g, lowPower, fallback);
  scene.add(g);
  let doorOpen = 0;
  return {
    group: g,
    garden,
    lights: foyer.lights,
    ...seats,
    hostSpot: foyer.hostSpot,
    get doorOpen() {
      return doorOpen;
    },
    /** 바 문: 0 닫힘 → 1 바 안쪽으로 활짝 */
    setDoor(k) {
      doorOpen = k;
      for (const leaf of foyer.leaves) leaf.rotation.y = leaf.userData.side * k * 1.35;
    },
    topY: TOP_Y,
  };
}
