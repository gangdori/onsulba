export const ZONES = ['노을', '달빛', '새벽'];
export const OPTIONS = {
  sky: { auto: '한국 시간', dusk: '노을', night: '달밤', dawn: '새벽' },
  weather: { auto: '오늘의 날씨 연출', clear: '맑음', rain: '비', snow: '눈' },
  season: { auto: '달력에 맞춤', plain: '기본', spring: '벚꽃', summer: '여름밤', halloween: '할로윈', winter: '크리스마스' },
};

const storageKey = 'onsulba.garden';
export function readSettings() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    /* 저장소를 쓸 수 없으면 자동 설정 */
  }
  return Object.fromEntries(
    Object.entries(OPTIONS).map(([key, choices]) => [key, Object.hasOwn(choices, data?.[key]) ? data[key] : 'auto']),
  );
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    /* 현재 탭에서만 유지 */
  }
}

// 항상 저녁인 17층. 같은 날짜와 시간에는 모든 손님에게 같은 배경을 보여 준다.
export function gardenTheme(settings, now = Date.now()) {
  const kst = new Date(now + 9 * 3600000);
  const hour = kst.getUTCHours();
  const month = kst.getUTCMonth() + 1;
  const sky = hour >= 4 && hour < 9 ? 'dawn' : hour >= 16 && hour < 20 ? 'dusk' : 'night';
  let season = 'plain';
  if ([3, 4].includes(month)) season = 'spring';
  if (month >= 6 && month <= 8) season = 'summer';
  if (month === 10) season = 'halloween';
  if (month === 12) season = 'winter';
  const wet = Math.floor(kst.getTime() / 86400000) % 4 === 0;
  const weather = !wet ? 'clear' : [12, 1, 2].includes(month) ? 'snow' : 'rain';
  const theme = { sky, season, weather };
  for (const key of Object.keys(theme)) {
    if (settings[key] && settings[key] !== 'auto' && Object.hasOwn(OPTIONS[key], settings[key])) theme[key] = settings[key];
  }
  return theme;
}
