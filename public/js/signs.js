// 1층과 17층에서 같은 간판 재질을 공유한다. 한글 웹 폰트가 늦게 오면 다시 그린다.
import { THREE, canvasTexture, glow, mesh } from './kit.js';

const name = '스타베리 온술바';
const font = '800 96px "Pretendard Variable", sans-serif';
let plate;

function draw(c, w, h) {
  const bg = c.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#45263a');
  bg.addColorStop(1, '#14122b');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#f0b879';
  for (const inset of [5, 18]) {
    c.lineWidth = inset === 5 ? 9 : 2;
    c.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  }
  c.save();
  c.translate(w / 2, h / 2);
  // 별, 잔, 작은 열매를 한 줄의 황동 장식으로 연결한다.
  c.lineWidth = 4;
  for (const side of [-1, 1]) {
    c.fillStyle = '#ffdf93';
    c.beginPath();
    c.moveTo(side * 48, -74);
    c.lineTo(side * 347, -74);
    c.stroke();
    c.save();
    c.translate(side * 386, -74);
    c.rotate(Math.PI / 4);
    c.fillRect(-10, -10, 20, 20);
    c.restore();
  }
  c.beginPath();
  c.moveTo(-32, -98);
  c.lineTo(32, -98);
  c.lineTo(0, -67);
  c.closePath();
  c.fillStyle = '#ff6899';
  c.fill();
  c.moveTo(0, -67);
  c.lineTo(0, -48);
  c.moveTo(-18, -48);
  c.lineTo(18, -48);
  c.stroke();
  c.beginPath();
  c.arc(10, -104, 8, 0, Math.PI * 2);
  c.fill();
  c.textAlign = 'center';
  c.font = font;
  c.fillStyle = '#fff0c8';
  c.shadowBlur = 16;
  c.shadowColor = '#ff975b';
  c.fillText(name, 0, 57, w - 96);
  c.shadowBlur = 0;
  c.font = 'bold 29px sans-serif';
  c.fillStyle = '#ffd28c';
  c.fillText('1 7 F    ·    R O O F T O P    B A R', 0, 112);
  c.restore();
}

export function barSign(x, y, z, width) {
  if (!plate) {
    const map = canvasTexture(960, 320, draw);
    plate = glow('#ffffff', { map });
    document.fonts?.load(font, name).then(() => {
      draw(map.image.getContext('2d'), map.image.width, map.image.height);
      map.needsUpdate = true;
    }).catch(() => {}); // 로딩에 실패하면 처음 그린 시스템 글꼴을 유지한다.
  }
  return mesh(new THREE.PlaneGeometry(width, width / 3), plate, x, y, z, false);
}
