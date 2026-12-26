import * as T from 'three';
import { seeded, canvasTexture, mergeStatic } from './kit.js';
import { SEATS, GEO, NAV, barCenterX } from '/shared/layout.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { gardenTheme, readSettings } from './garden-settings.js';

const circle = (c, x, y, r, col) => {
  c.fillStyle = col;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
};
function radial(c, x, y, r, col, end = '#0000') {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, col);
  g.addColorStop(1, end);
  circle(c, x, y, r, g);
}
const skies = {
  night: ['#070d26', '#172048', '#573777', '#d4718c', '#ffad89'],
  dawn: ['#111e46', '#294d80', '#766faf', '#f7aebe', '#ffddaa'],
  dusk: ['#180e31', '#382053', '#a54568', '#fc8864', '#ffce79'],
};
function drawSky(c, w, h, { sky, weather }) {
  c.save();
  c.scale(w / 4096, h / 1280);
  w = 4096;
  h = 1280;
  const rnd = seeded(177);
  const palette = skies[sky];
  const bg = c.createLinearGradient(0, 0, 0, h);
  for (const [p, v] of [0, 0.34, 0.53, 0.65, 0.69].map((p, i) => [p, palette[i]])) bg.addColorStop(p, v);
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * w,
      y = (0.015 + rnd() * 0.665) * h,
      r = 0.22 + 1.2 * rnd();
    circle(c, x, y, r, '#ffe8e9bb');
    if (i % 19 === 0) {
      radial(c, x, y, 9, '#ffbb86a0');
      c.fillStyle = '#ffffdc';
      c.fillRect(x - 0.65, y - 5, 1.3, 10);
      c.fillRect(x - 4, y - 0.5, 8, 1);
    }
  }
  const X = w * 0.5,
    Y = h * 0.589;
  radial(c, X, Y, 330, '#ffc38b88');
  radial(c, X, Y, 140, '#ffc57699');
  radial(c, X, Y, 87, '#ffa87b');
  circle(c, X, Y, 67, '#fff6cf');
  c.save();
  c.clip();
  for (let i = 0; i < 90; i++) circle(c, X + rnd() * 150 - 75, Y + rnd() * 150 - 75, 2 + 12 * rnd(), '#fcc78824');
  c.restore();
  for (let j = 0; j < 42; j++) {
    const x = rnd() * w,
      y = h * (0.52 + rnd() * 0.14);
    for (let k = 0; k < 12; k++) {
      c.fillStyle = '#ffd3c713';
      c.beginPath();
      c.ellipse(x + rnd() * 123, y + rnd() * 14, rnd() * 67, 1 + rnd() * 4, 0, 0, 7);
      c.fill();
    }
  }
  for (let l = 0; l < 3; l++) {
    for (let x = 0; x < w;) {
      const dx = Math.abs(x - X),
        a = 12 + rnd() * 38,
        y = h * (0.694 + l * 0.033) - (0.22 + Math.min(dx / 540, 1)) * (20 + rnd() ** 2 * 135);
      c.fillStyle = ['#874e76', '#483865', '#242347'][l];
      c.fillRect(x, y, a, h - y);
      if (rnd() < 0.55) c.fillRect(x + 0.24 * a, y - 7, a * 0.5, 10);
      if (rnd() < 0.17) {
        c.fillRect(x + a / 2, y - 42, 1.5, 48);
        circle(c, x + a / 2, y - 42, 1.6, '#ff916c');
      }
      for (let i = x + 4; i < x + a - 3; i += 6)
        for (let j = y + 6; j < y + 115; j += 7)
          if (rnd() < 0.35) {
            c.fillStyle = rnd() < 0.66 ? '#ffd39bac' : '#98caff77';
            c.fillRect(i, j, 3, 3.5);
          }
      x += a - 1;
    }
  }
  if (weather !== 'clear') {
    c.fillStyle = weather === 'rain' ? '#14204466' : '#8fc5ff22';
    c.fillRect(0, 0, w, h);
  }
  c.restore();
}
function floor(c, w, h) {
  const rnd = seeded(83);
  c.scale(w / (GEO.roomHalfWidth * 2), h / (GEO.roomFrontZ - GEO.wallZ));
  c.translate(GEO.roomHalfWidth, -GEO.wallZ);
  c.fillStyle = '#171629';
  c.fillRect(-12, -7, 24, 24);
  const line = (x, y, r, col, d = 0.012, a = 0, b = 6.284) => {
    c.beginPath();
    c.arc(x, y, r, a, b);
    c.strokeStyle = col;
    c.lineWidth = d;
    c.stroke();
  };
  for (let i = -14; i < 14; i += 0.69) {
    for (let j = -11; j < 18; j += 0.69) {
      c.fillStyle = rnd() > 0.5 ? '#222136' : '#262538';
      c.fillRect(i, j, 0.68, 0.68);
      if (rnd() > 0.4) {
        c.fillStyle = '#a67e5488';
        c.fillRect(i - 0.017, j - 0.017, 0.034, 0.034);
      }
    }
  }
  for (const [i, col] of ['#873749', '#12575b', '#423775'].entries()) {
    c.save();
    c.translate(barCenterX(i), -1.85);
    circle(c, 0, 0, 2.98, '#151728');
    radial(c, 0, 0, 3, col + 'b4');
    for (let j = 0; j < 64; j++) {
      c.rotate(Math.PI / 32);
      c.fillStyle = '#e79b563f';
      c.fillRect(0, 2.53, 0.012, 0.33);
      if (j % 4 === 0) {
        c.save();
        c.translate(0, 2.72);
        c.scale(0.52, 1);
        c.rotate(Math.PI / 4);
        c.fillStyle = '#fdb768';
        c.fillRect(-0.065, -0.065, 0.13, 0.13);
        c.restore();
      }
    }
    for (const r of [2.49, 2.57, 2.875, 2.92]) line(0, 0, r, '#c58a57', 0.014);
    for (const s of [-1, 1]) {
      for (let z = -2.65; z < 1.55; z += 0.19) radial(c, s * 1.32, z, 0.96, '#ff8a3d19');
      for (let z = -2.65; z < 1.55; z += 0.15) radial(c, s * 1.32, z, 0.38, '#06051689');
    }
    for (let x = -1.2; x < 1.31; x += 0.16) {
      radial(c, x, 1.86, 1, '#ff954622');
      radial(c, x, 1.86, 0.45, '#13091a8a');
    }
    radial(c, 0, -4.6, 3, '#f8774844');
    c.restore();
  }

  for (const { x, z } of SEATS) {
    radial(c, x, z, 0.69, '#030311ee');
    radial(c, x, z, 0.34, '#02020aff');
  }
  // 통로를 비워 두고 바닥 상감으로 세 바의 위치를 표시한다. 추가 메시나 광원은 없다.
  for (const z of [1.96, 2.1]) {
    c.fillStyle = '#cb8e544d';
    c.fillRect(-11.5, z, 23, 0.025);
  }
  for (const [i, tint] of ['#f97779', '#55cdb6', '#aa93f6'].entries()) {
    c.save();
    c.translate(barCenterX(i), 2.03);
    radial(c, 0, 0, 1.8, tint + '30');
    circle(c, 0, 0, 0.9, '#17162b');
    line(0, 0, 0.87, '#d0a369', 0.027);
    line(0, 0, 0.76, tint + '99', 0.018);
    for (let j = 0; j < 24; j++) {
      c.rotate(Math.PI / 12);
      c.fillStyle = '#efb76699';
      c.fillRect(-0.016, 0.92, 0.032, j % 3 ? 0.08 : 0.22);
    }
    if (i === 0) {
      circle(c, 0, 0.06, 0.42, tint);
      c.fillStyle = '#17162b';
      c.fillRect(-0.46, 0.06, 0.92, 0.45);
      c.fillStyle = tint;
      for (let j = 0; j < 3; j++) c.fillRect(-0.5 + j * 0.1, 0.12 + j * 0.13, 1 - j * 0.2, 0.05);
    } else if (i === 1) {
      circle(c, -0.04, 0.04, 0.48, tint);
      circle(c, 0.14, -0.13, 0.41, '#17162b');
      circle(c, 0.27, -0.21, 0.065, '#ffdc99');
    } else {
      c.beginPath();
      for (let j = 0; j < 16; j++) {
        const r = j % 2 ? 0.16 : j % 4 ? 0.32 : 0.59;
        c.lineTo(r * Math.cos(j * Math.PI / 8), r * Math.sin(j * Math.PI / 8));
      }
      c.fillStyle = tint;
      c.fill();
    }
    c.restore();
  }
}

// 텍스처 한 장에 계절별 장식을 그려 세 아치에 공유한다.
function ornament(c, w, h, season) {
  c.clearRect(0, 0, w, h);
  if (season === 'plain') return;
  c.save();
  c.translate(w / 2, h * 0.96);
  for (let i = -8; i <= 8; i++) {
    if (Math.abs(i) < 3) continue;
    c.save();
    const a = i * 0.157;
    c.translate(Math.sin(a) * 228, -Math.cos(a) * 228);
    if (season === 'spring') {
      for (let p = 0; p < 5; p++) {
        c.rotate(Math.PI * 0.4);
        circle(c, 0, 6, 5, p % 2 ? '#ffa5bd' : '#ffe8ef');
      }
      circle(c, 0, 0, 3, '#ffd475');
    } else if (season === 'summer') {
      radial(c, 0, 0, 18, '#abffeb');
      circle(c, 0, 0, 3, '#defeff');
      c.rotate(a);
      c.fillStyle = '#49c8ad';
      c.beginPath();
      c.ellipse(10, 4, 8, 3, -0.6, 0, 7);
      c.fill();
    } else if (season === 'halloween') {
      if (i % 2 === 0) {
        c.fillStyle = '#8fc082';
        c.fillRect(-1, -10, 3, 6);
        for (const x of [-4, 4, 0]) circle(c, x, 1, 7, '#ff8c31');
        circle(c, -4, 0, 1.8, '#471640');
        circle(c, 4, 0, 1.8, '#471640');
        c.fillStyle = '#471640';
        c.fillRect(-3, 4, 6, 1.5);
      }
    } else {
      c.fillStyle = '#ffdf83';
      c.fillRect(-1, 0, 2, 12);
      circle(c, 0, 15, 7, i % 2 ? '#ef4860' : '#47ba85');
      circle(c, -2, 13, 2, '#fff7d2');
    }
    c.restore();
  }
  c.restore();
}

function weatherLayer(group, lowPower) {
  const rnd = seeded(91);
  const count = lowPower ? 240 : 560;
  const drops = Array.from({ length: count }, () => [rnd() * 26 - 13, rnd() * 10, rnd() * 3, 0.7 + rnd() * 0.6]);
  const positions = new T.BufferAttribute(new Float32Array(count * 6), 3).setUsage(T.DynamicDrawUsage);
  const lines = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      transparent: true,
      opacity: 0.42,
      color: '#c6e0ff',
      depthWrite: false,
      toneMapped: false,
    }),
  );
  lines.geometry.setAttribute('position', positions);
  lines.frustumCulled = false;
  const flakes = new T.Points(
    new T.BufferGeometry(),
    new T.PointsMaterial({ size: 0.065, transparent: true, opacity: 0.86, depthWrite: false, toneMapped: false }),
  );
  flakes.geometry.setAttribute('position', positions);
  flakes.geometry.setDrawRange(0, count);
  flakes.frustumCulled = false;
  const glass = canvasTexture(1024, 256, (c) => {
    for (let i = 0; i < 410; i++) {
      const x = rnd() * 1024,
        y = rnd() * 256,
        r = rnd() * 1.9 + 0.45;
      circle(c, x, y, r, '#aec7e866');
      circle(c, x - r * 0.3, y + r * 0.5, r * 0.46, '#fffc');
      if (i % 6 === 0) {
        c.fillStyle = '#b8d6fe38';
        c.fillRect(x - 0.5, y - 10, 1, 10);
      }
    }
  });
  const windowPane = new T.Mesh(
    new T.PlaneGeometry(23, 5),
    new T.MeshBasicMaterial({ map: glass, transparent: true, depthWrite: false, toneMapped: false }),
  );
  windowPane.position.set(0, 2.5, -7.09);
  group.add(windowPane, lines, flakes);
  let last = -Infinity;
  return ({ weather, season }, time, changed, quality) => {
    if (changed) {
      windowPane.visible = lines.visible = weather === 'rain';
      flakes.visible = weather === 'snow' || (weather === 'clear' && ['spring', 'summer'].includes(season));
      flakes.material.color.set(weather === 'snow' ? '#fff' : season === 'spring' ? '#ffc0d8' : '#ffff9e');
    }
    if (!lines.visible && !flakes.visible) return;
    if (!changed && time - last < (quality === 0 ? 0.08 : 0.033)) return;
    last = time;
    const fireflies = weather === 'clear' && season === 'summer';
    const n = fireflies ? 54 : quality === 0 ? Math.floor(count / 2) : count;
    const rain = lines.visible;
    const speed = rain ? 6.3 : fireflies ? 0.12 : 0.72;
    (rain ? lines : flakes).geometry.setDrawRange(0, rain ? 2 * n : n);
    for (let i = 0; i < n; i++) {
      const [base, phase, depth, rate] = drops[i];
      const y = 8 - ((phase + time * speed * rate) % 10);
      const x = base + (rain ? 0.12 * y : 0.42 * Math.sin(time * rate + phase));
      const z = rain ? -7.35 - depth : -4 - depth;
      positions.setXYZ(rain ? 2 * i : i, x, y, z);
      if (rain) positions.setXYZ(2 * i + 1, x + 0.025, y + 0.21, z);
    }
    positions.needsUpdate = true;
  };
}

// 달과 아치가 겹치는 중앙은 평면으로 두고 양 끝은 난간을 따라 90도 감싼다.
// 측면 좌석에서도 배경의 잘린 끝이나 옥상 실외기가 보이지 않도록 한다.
function skylineGeometry() {
  const half = 9;
  const radius = 4;
  const arc = Math.PI * radius / 2;
  const right = half + arc + (NAV.foyer.z0 - 0.16 + 12 - radius);
  const geometry = new T.PlaneGeometry(32 + right, 48, 116, 1);
  geometry.translate((right - 32) / 2, 0, 0);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    // 상하단 바깥은 가장자리 색으로 채워 원래 야경의 크기와 높이를 유지한다.
    uv.setXY(i, 0.5 + x / 64, 0.5 + position.getY(i) / 20);
    const d = Math.abs(x) - half;
    if (d <= 0) continue;
    const angle = Math.min(d, arc) / radius;
    const z = radius * (1 - Math.cos(angle)) + Math.max(0, d - arc);
    position.setX(i, Math.sign(x) * (half + radius * Math.sin(angle)));
    position.setZ(i, z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function buildGarden(group, lowPower, fallback) {
  const flat = (map) => new T.MeshBasicMaterial({ map, toneMapped: false });
  const width = lowPower ? 2048 : 4096;
  const skyMap = canvasTexture(width, (width * 5) / 16, () => {});
  const sky = new T.Mesh(skylineGeometry(), flat(skyMap));
  sky.position.set(0, 3.42, -12);
  const size = lowPower ? 1024 : 2048;
  const deck = new T.Mesh(
    new T.PlaneGeometry(GEO.roomHalfWidth * 2, GEO.roomFrontZ - GEO.wallZ),
    flat(canvasTexture(size, size, floor)),
  );
  deck.rotation.x = -Math.PI / 2;
  deck.position.z = (GEO.wallZ + GEO.roomFrontZ) / 2;
  const garland = canvasTexture(512, 256, () => {});
  const ornamentMat = new T.MeshBasicMaterial({
    map: garland,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const ornaments = new T.Group();
  const halos = new T.Group();
  const lampMap = canvasTexture(128, 128, (c) => {
    radial(c, 64, 64, 64, '#ff8a3528');
    radial(c, 64, 64, 37, '#ffa22669');
    radial(c, 64, 64, 18, '#ffd976d9');
  });
  const lampMat = new T.MeshBasicMaterial({
    map: lampMap,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    toneMapped: false,
  });
  function halo(x, y, z, r) {
    const light = new T.Mesh(new T.PlaneGeometry(11 * r, 11 * r), lampMat);
    light.position.set(x, y + r * 0.45, z + r);
    light.rotation.x = -0.48;
    halos.add(light);
  }
  for (let i = 0; i < 3; i++) {
    const cx = barCenterX(i);
    const arch = new T.Mesh(new T.PlaneGeometry(5.4, 2.7), ornamentMat);
    arch.position.set(cx, 3.14, -6.59);
    ornaments.add(arch);
    for (const side of [-1, 1]) {
      halo(cx + side * 1.164, 1.353, -0.414, 0.126);
      halo(cx + side * 0.667, 1.345, -6.635, 0.17);
      for (const [x, y] of [
        [1.86, 2.565],
        [1.52, 2.401],
        [0.95, 3.422],
      ])
        halo(cx + side * x, y, -6.77, 0.074);
    }
  }
  mergeStatic(halos);
  mergeStatic(ornaments);
  group.add(sky, deck, halos, ornaments);
  const updateWeather = weatherLayer(group, lowPower);
  const rim = new T.DirectionalLight(0xffa285, 1.65);
  rim.position.set(1, 5, -9);
  group.add(rim);
  halos.visible = ornaments.visible = false;
  const ready = new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync('/models/garden.glb')
    .then(({ scene }) => {
      // mergeStatic은 정점 색상을 제거하므로 병합이 끝난 뒤 삽입한다.
      scene.traverse((o) => {
        if (o.isMesh) {
          o.material.toneMapped = false;
          o.receiveShadow = true;
        }
      });
      group.add(scene);
      group.remove(fallback);
      fallback.traverse((o) => o.geometry?.dispose());
      halos.visible = ornaments.visible = true;
      return true;
    })
    .catch((error) => {
      console.warn('스타베리 온술바 모델 대신 기본 가구를 표시합니다.', error);
      return false;
    });
  let settings = readSettings();
  let theme,
    minute = -1;
  function update(time, quality, camera) {
    // 카메라가 높아지면 수평선도 내려 아치가 달을 가리지 않게 한다.
    const slope = (camera.position.y - 3.25) / Math.max(1, camera.position.z + 6.77);
    sky.position.y = 3.42 - T.MathUtils.clamp((slope - 0.31) * 5.23, 0, 1.25);
    const now = Date.now();
    let changed = false;
    if (minute !== Math.floor(now / 60000)) {
      minute = Math.floor(now / 60000);
      const next = gardenTheme(settings, now);
      if (next.sky !== theme?.sky || next.weather !== theme?.weather) {
        drawSky(skyMap.image.getContext('2d'), skyMap.image.width, skyMap.image.height, next);
        skyMap.needsUpdate = true;
        rim.color.set(next.sky === 'dawn' ? '#94cfff' : next.sky === 'dusk' ? '#ff855e' : '#ffa285');
      }
      if (next.season !== theme?.season) {
        ornament(garland.image.getContext('2d'), 512, 256, next.season);
        ornamentMat.visible = next.season !== 'plain';
        garland.needsUpdate = true;
      }
      changed = !theme || theme.weather !== next.weather || theme.season !== next.season;
      theme = next;
    }
    updateWeather(theme, time, changed, quality);
  }
  return {
    ready,
    update,
    settings,
    setSettings(opts) {
      Object.assign(settings, opts);
      minute = -1;
    },
  };
}
