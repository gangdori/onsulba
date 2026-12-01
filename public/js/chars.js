// 손님·직원 캐릭터: Kenney "Mini Characters" (CC0) 12종. 걷기·앉기·대기 애니메이션이 들어 있다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { GEO } from '/shared/layout.js';

export const VARIANTS = ['a', 'b', 'c', 'd', 'e', 'f'];
export const SCALE = 1.8; // 모델은 약 0.7m 짜리 미니 체형 → 1.25m 안팎으로
export const SIT_Y = GEO.seatHeight; // 앉은 자세는 엉덩이가 원점이라 좌석면 높이에 둔다
export const TAG_Y = 1.6; // 이름표 높이
const FADE = 0.22;

const cache = new Map(); // 'male-a' → gltf
let loading = null;
export const charName = (gender, variant) => `${gender === 'f' ? 'female' : 'male'}-${VARIANTS[Math.abs(variant | 0) % VARIANTS.length]}`;

/** 12종을 한 번에 불러온다 (한 번만) */
export function loadCharacters() {
  loading ??= (async () => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const names = [];
    for (const g of ['m', 'f']) for (let v = 0; v < VARIANTS.length; v++) names.push(charName(g, v));
    await Promise.all(
      names.map(async (n) => {
        const gltf = await loader.loadAsync(`/models/characters/${n}.glb`);
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.frustumCulled = false; // 스킨 메시는 경계 상자가 애니메이션을 따라가지 않는다
          if (o.material?.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
        });
        cache.set(n, gltf);
      }),
    );
  })();
  return loading;
}
export const charactersReady = () => cache.size >= 12;

/**
 * 캐릭터 하나. 반환값은 { group, body, head, update(dt) … } 이고
 * setPose / walkCycle / raiseArm 로 움직인다.
 */
export function createPerson({ gender = 'm', variant = 0, staff = false } = {}) {
  const src = cache.get(charName(gender, variant));
  if (!src) throw new Error('characters not loaded');
  const model = cloneSkeleton(src.scene);
  const group = new THREE.Group();
  group.userData.dynamic = true;
  const body = new THREE.Group(); // 숨쉬기·들썩임용
  body.add(model);
  group.add(body);
  group.scale.setScalar(SCALE * (staff ? 1.03 : 1));

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const n of ['idle', 'walk', 'sit', 'emote-yes']) {
    const clip = THREE.AnimationClip.findByName(src.animations, n);
    if (clip) actions[n] = mixer.clipAction(clip);
  }
  actions.walk.timeScale = 1.15;
  actions.idle.play();

  const p = {
    group,
    body,
    model,
    mixer,
    actions,
    current: actions.idle,
    head: model.getObjectByName('head'),
    arms: [model.getObjectByName('arm-left'), model.getObjectByName('arm-right')],
    pose: 'stand',
    lift: 0,
    headTurn: 0, // 애니메이션 위에 얹는 고개 돌림
    headNod: 0,
    armRaise: 0, // 0~1 오른팔 들기(건배)
    /** 매 프레임: 애니메이션을 진행한 뒤 고개·팔 보정을 얹는다 */
    update(dt) {
      mixer.update(dt);
      if (p.head) {
        p.head.rotation.y += p.headTurn;
        p.head.rotation.x += p.headNod;
      }
      if (p.armRaise > 0 && p.arms[1]) p.arms[1].rotation.x -= p.armRaise * 2.2;
    },
  };
  if (staff) {
    // 앞치마: 몸통 뼈에 붙인다
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.2, 0.02), new THREE.MeshStandardMaterial({ color: '#15161b', roughness: 0.9 }));
    apron.position.set(0, -0.05, 0.1);
    p.model.getObjectByName('torso')?.add(apron);
  }
  return p;
}

function play(p, action, fade = FADE) {
  if (!action || p.current === action) return;
  action.enabled = true;
  action.setEffectiveTimeScale(action === p.actions.walk ? 1.15 : 1);
  action.setEffectiveWeight(1);
  action.reset().play();
  p.current.crossFadeTo(action, fade, false);
  p.current = action;
}

/** 'sit' | 'stand' */
export function setPose(p, pose) {
  if (p.pose === pose) return;
  p.pose = pose;
  play(p, pose === 'sit' ? p.actions.sit : p.actions.idle, 0.3);
}

/** amount > 0 이면 걷는 동작, 0 이면 제자리 (선 자세일 때만) */
export function walkCycle(p, phase, amount) {
  if (p.pose === 'sit') return;
  play(p, amount > 0 ? p.actions.walk : p.actions.idle);
}
