import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Vector3 } from 'three';
import { cameraLimits } from '../public/js/camera-limits.js';
import { gardenTheme, ZONES } from '../public/js/garden-settings.js';
import { GEO, SEATS, BAR_COUNT } from '../shared/layout.js';

test('정원은 한국 시간의 새벽·노을·밤과 월별 장식을 사용한다', () => {
  const at = (date) => gardenTheme({}, Date.parse(date + '+09:00'));
  assert.equal(at('2026-03-01T03:59').sky, 'night');
  assert.equal(at('2026-03-01T04:00').sky, 'dawn');
  assert.equal(at('2026-03-01T08:59').season, 'spring');
  assert.equal(at('2026-06-30T16:00').sky, 'dusk');
  assert.equal(at('2026-06-30T19:59').season, 'summer');
  assert.equal(at('2026-10-31T20:00').sky, 'night');
  assert.equal(at('2026-10-31T23:59').season, 'halloween');
  assert.equal(at('2026-11-01T00:00').season, 'plain');
  assert.equal(at('2026-12-01T00:00').season, 'winter');
});

test('날씨는 같은 날짜에 일정하고 수동 선택은 자동 설정을 덮어쓴다', () => {
  const forecast = (month) =>
    Array.from({ length: 4 }, (_, day) => {
      const now = Date.UTC(2026, month - 1, day + 1, 1);
      const result = gardenTheme({}, now);
      assert.equal(gardenTheme({ weather: 'auto' }, now + 3600000).weather, result.weather);
      assert.deepEqual(gardenTheme({ sky: 'broken', season: null }, now), result);
      return result.weather;
    });
  assert.ok(forecast(6).includes('rain'));
  assert.ok(forecast(1).includes('snow'));
  const custom = { sky: 'night', weather: 'clear', season: 'summer' };
  assert.deepEqual(gardenTheme(custom, Date.UTC(2026, 11, 24, 8)), custom);
});

test('실제 웹 모델을 압축 해제하면 24개 좌면과 상판 높이가 서버 배치에 맞는다', async () => {
  assert.equal(ZONES.length, BAR_COUNT);
  const data = await readFile(new URL('../public/models/garden.glb', import.meta.url));
  const { scene } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  scene.updateMatrixWorld();
  const positions = [];
  const colors = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const attr = o.geometry.attributes.position;
    const color = o.geometry.attributes.color;
    for (let i = 0; i < attr.count; i++) {
      positions.push(new Vector3().fromBufferAttribute(attr, i).applyMatrix4(o.matrixWorld));
      colors.push(color && color.getZ(i) - color.getX(i));
    }
  });
  const indices = positions.map((_, i) => i);
  for (const seat of SEATS) {
    const edge = indices.filter(
      (i) => {
        const v = positions[i];
        return Math.abs(v.y - GEO.seatHeight) < 0.001 && Math.abs(Math.hypot(v.x - seat.x, v.z - seat.z) - 0.222) < 0.002;
      },
    );
    assert.ok(edge.length >= 16, seat.id);
    assert.ok(edge.every((i) => seat.gender === 'm' ? colors[i] > 0.25 : colors[i] < -0.25), seat.id);
  }
  assert.ok(positions.some((v) => Math.abs(v.y - GEO.counterHeight - 0.07) < 0.001));
});

test('화면 비율별 기본 구도를 유지하고 전체·로비·바·좌석 확대와 회전을 제한한다', () => {
  for (const [view, distance, polar, azimuth] of [
    ['overview', 14.6, 1.2, 0],
    ['overview', 84, 1.2, 0],
    ['foyer', 9, 0.93, -0.12],
    [{ bar: 2 }, 26, 0.91, 0],
    [{ bar: 1, seatId: '1-0' }, 5.65, 0.81, 0.64],
    [{ bar: 1, seatId: '1-7' }, 17, 0.81, -0.64],
  ]) {
    const c = cameraLimits(view, distance, polar, azimuth);
    assert.ok(c.minDistance < distance && distance < c.maxDistance);
    assert.ok(c.minDistance >= distance * (view.seatId ? 0.85 : 0.7));
    assert.ok(c.maxDistance <= Math.min(85, distance * 1.35));
    assert.ok(c.minAzimuthAngle < azimuth && azimuth < c.maxAzimuthAngle);
    assert.ok(c.maxAzimuthAngle - c.minAzimuthAngle < 1);
    assert.ok(c.minPolarAngle < polar && polar < c.maxPolarAngle && c.maxPolarAngle <= 1.25);
  }
});
