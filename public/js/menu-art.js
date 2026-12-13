// 메뉴판 일러스트: 손으로 그린 잉크 선화에 테라코타 워시를 얹은 칵테일 그림 (칵테일 id → SVG)
// 선은 index.html 의 #ink 필터로 살짝 흔들려 손그림처럼 보인다.

const INK = '#33231a';
const WASH = '#c9705a';
const SVG = (body) =>
  `<svg viewBox="0 0 100 100" aria-hidden="true"><g filter="url(#ink)" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
const wash = (d, o = 0.38, c = WASH) => `<path d="${d}" fill="${c}" opacity="${o}" stroke="none"/>`;
const hatch = (lines) => `<path d="${lines}" stroke-width="1.1" opacity="0.5"/>`;
const bubbles = (pts) => pts.map(([x, y, r = 1.4]) => `<circle cx="${x}" cy="${y}" r="${r}" stroke-width="1.2"/>`).join('');
/** 과일 휠: 테두리 원 + 속살 선 */
const wheel = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.72}" stroke-width="1.1"/>${[0, 60, 120].map((a) => `<path d="M${cx - r * 0.7 * Math.cos((a * Math.PI) / 180)} ${cy - r * 0.7 * Math.sin((a * Math.PI) / 180)} L${cx + r * 0.7 * Math.cos((a * Math.PI) / 180)} ${cy + r * 0.7 * Math.sin((a * Math.PI) / 180)}" stroke-width="1.1"/>`).join('')}`;
/** 키 큰 하이볼 잔: 액체 워시 + 잔 + 테두리 */
const tall = (liquidTop, o) => `${wash(`M34 ${liquidTop} L36.5 86 Q50 91 63.5 86 L66 ${liquidTop} Q50 ${liquidTop + 5} 34 ${liquidTop} Z`, o)}<path d="M32 20 L36 86 Q50 92 64 86 L68 20"/><path d="M32 20 Q50 14 68 20 Q50 26 32 20"/>`;
/** 각진 얼음 */
const cube = (x, y, s, rot) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="1.5" transform="rotate(${rot} ${x + s / 2} ${y + s / 2})" stroke-width="1.5"/>`;
/** 온더락 잔 */
const rocks = (o) => `${wash('M30 44 L33 84 Q50 89 67 84 L70 44 Q50 49 30 44 Z', o)}<path d="M27 32 L31 84 Q50 90 69 84 L73 32"/><path d="M27 32 Q50 26 73 32 Q50 38 27 32"/>${hatch('M34 52 l1 8 M35 64 l1 8 M37 76 l0.6 4')}`;

export const MENU_ART = {
  gintonic: SVG(`${tall(38, 0.3)}${cube(40, 44, 12, -14)}${cube(50, 62, 13, 9)}${bubbles([[44, 78], [58, 50], [55, 80, 1.1], [47, 58, 1]])}
    ${wash('M62 12 Q73 5 78 18 Q68 22 62 12 Z', 0.3)}<path d="M62 12 Q73 5 78 18 Q68 22 62 12 Z"/><path d="M64 13 L76 17 M68 10 L71 19" stroke-width="1.1"/>${hatch('M37 60 l0.5 7 M38 70 l0.5 7')}`),
  highball: SVG(`${wash('M9 88 L9 50 Q9 44 14 42 L14 30 L20 30 L20 42 Q25 44 25 50 L25 88 Z', 0.22)}<path d="M9 88 L9 50 Q9 44 14 42 L14 30 L20 30 L20 42 Q25 44 25 50 L25 88 Z"/><rect x="11" y="58" width="12" height="14" stroke-width="1.1"/>
    ${tall(40, 0.28)}${cube(41, 46, 12, 12)}${cube(50, 60, 11, -8)}${bubbles([[45, 76], [57, 52], [54, 82, 1.1], [60, 70, 1]])}
    ${wash('M63 20 m-9 0 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0', 0.3)}${wheel(63, 20, 9)}`),
  mojito: SVG(`${tall(34, 0.22)}<path d="M66 6 L58 62" stroke-width="3"/><path d="M66 6 L58 62" stroke="#f3ead6" stroke-width="1"/>
    ${wash('M38 44 l6 -3 l5 4 l-4 5 l-6 -1 Z M50 58 l7 -2 l3 6 l-6 3 l-4 -3 Z M39 70 l6 -2 l4 5 l-6 3 l-4 -3 Z', 0.15)}<path d="M38 44 l6 -3 l5 4 l-4 5 l-6 -1 Z M50 58 l7 -2 l3 6 l-6 3 l-4 -3 Z M39 70 l6 -2 l4 5 l-6 3 l-4 -3 Z" stroke-width="1.2"/>
    ${wheel(47, 60, 7)}<path d="M42 24 L42 6" stroke-width="1.5"/>${wash('M42 18 Q30 18 31 8 Q41 8 42 18 Z M42 18 Q54 18 53 8 Q43 8 42 18 Z M42 10 Q34 8 36 2 Q42 4 42 10 Z M42 10 Q50 8 48 2 Q42 4 42 10 Z', 0.22)}<path d="M42 18 Q30 18 31 8 Q41 8 42 18 Z M42 18 Q54 18 53 8 Q43 8 42 18 Z M42 10 Q34 8 36 2 Q42 4 42 10 Z M42 10 Q50 8 48 2 Q42 4 42 10 Z" stroke-width="1.4"/><path d="M36 13 L32 9 M48 13 L52 9" stroke-width="1"/>`),
  margarita: SVG(`${wash('M20 30 Q50 22 80 30 Q76 50 50 54 Q24 50 20 30 Z', 0.3)}<path d="M20 30 Q50 20 80 30 Q50 40 20 30"/><path d="M20 30 Q24 50 50 54 Q76 50 80 30"/><path d="M50 54 L50 80"/><path d="M34 84 Q50 78 66 84"/>
    ${[18, 26, 34, 42, 50, 58, 66, 74, 82].map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 23 : 27 + Math.abs(x - 50) / 8}" r="0.9" fill="${INK}" stroke="none" opacity="0.8"/>`).join('')}
    ${wash('M76 26 m-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0', 0.3)}${wheel(76, 26, 8)}${hatch('M27 38 l6 6 M30 34 l8 8')}
    <path d="M10 86 Q12 78 20 78 Q28 78 30 86 Z" stroke-width="1.5"/>${[13, 17, 21, 25].map((x) => `<circle cx="${x}" cy="80" r="0.8" fill="${INK}" stroke="none"/>`).join('')}`),
  negroni: SVG(`${rocks(0.55)}${cube(38, 46, 18, -6)}<path d="M40 52 l14 -2" stroke-width="1" opacity="0.6"/>
    ${wash('M52 36 a11 11 0 0 1 22 0 Z', 0.4)}<path d="M52 36 a11 11 0 0 1 22 0 Z"/><path d="M63 36 L63 26 M63 36 L56 30 M63 36 L70 30" stroke-width="1.1"/>
    ${hatch('M60 62 l-1 10 M64 64 l-1 10 M56 70 l-0.5 8')}`),
  oldfashioned: SVG(`${rocks(0.42)}${cube(37, 48, 19, 5)}<path d="M40 56 l15 1" stroke-width="1" opacity="0.6"/>
    ${wash('M64 16 q12 7 0 16 q-12 7 0 16 q6 4 4 8', 0.0)}<path d="M64 16 q12 7 0 16 q-12 7 0 16 q6 4 4 8" stroke-width="3.2" stroke="${WASH}" opacity="0.55"/><path d="M64 16 q12 7 0 16 q-12 7 0 16 q6 4 4 8"/>
    ${wash('M44 68 m-4 0 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0', 0.7)}<circle cx="44" cy="68" r="4"/><path d="M45 64 Q48 56 53 54" stroke-width="1.3"/>
    <path d="M84 88 L84 62 Q84 58 87 57 L87 50 L91 50 L91 57 Q94 58 94 62 L94 88 Z" stroke-width="1.6"/><rect x="85.5" y="68" width="7" height="9" stroke-width="1"/>`),
  martini: SVG(`${wash('M26 26 L50 54 L74 26 Q50 32 26 26 Z', 0.16)}<path d="M20 22 L50 58 L80 22"/><path d="M20 22 Q50 14 80 22 Q50 30 20 22"/><path d="M50 58 L50 84"/><path d="M32 86 Q50 80 68 86"/>
    <path d="M28 14 L62 44" stroke-width="1.6"/>${wash('M41 26 m-5 0 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 M52 36 m-5 0 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0', 0.35)}<circle cx="41" cy="26" r="5"/><circle cx="52" cy="36" r="5"/><circle cx="42" cy="26" r="1.4" fill="${INK}" stroke="none"/><circle cx="53" cy="36" r="1.4" fill="${INK}" stroke="none"/>
    ${hatch('M30 28 l6 7 M34 25 l8 9')}`),
  espresso: SVG(`<path d="M14 90 Q50 84 86 90 Q50 96 14 90" stroke-width="1.5"/>
    ${wash('M24 34 Q26 58 50 60 Q74 58 76 34 Z', 0.58, '#7a3f2c')}${wash('M24 34 Q50 40 76 34 Q74 42 50 44 Q26 42 24 34 Z', 0.55, '#f1d9b8')}<path d="M22 28 Q24 58 50 60 Q76 58 78 28"/><path d="M22 28 Q50 20 78 28 Q50 36 22 28"/><path d="M50 60 L50 84"/><path d="M32 86 Q50 80 68 86"/>
    ${[[44, 30, -20], [52, 29, 15], [48, 36, 5]].map(([x, y, r]) => `<g transform="rotate(${r} ${x} ${y})"><ellipse cx="${x}" cy="${y}" rx="3.6" ry="2.4" fill="${INK}" stroke="none"/><path d="M${x - 3} ${y} Q${x} ${y - 1.5} ${x + 3} ${y}" stroke="#f1d9b8" stroke-width="0.9"/></g>`).join('')}
    ${hatch('M29 42 l6 8 M32 38 l8 10')}`),
  shirley: SVG(`${tall(36, 0.34)}${cube(40, 46, 12, -10)}${cube(50, 64, 12, 12)}${bubbles([[44, 80], [58, 56], [56, 84, 1.1], [46, 60, 1]])}<path d="M64 8 L57 62" stroke-width="3"/><path d="M64 8 L57 62" stroke="#f3ead6" stroke-width="1"/>
    ${wash('M44 18 m-5 0 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0', 0.75)}<circle cx="44" cy="18" r="5"/><path d="M45 13 Q48 4 56 4" stroke-width="1.4"/>`),
};
