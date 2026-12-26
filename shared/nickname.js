// 입장과 변경 모두 NFC로 정리한 뒤 유니코드 코드 포인트 단위로 센다.
export const NICK_LIMIT = 12;

export function cleanNickname(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFC').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
}

export function nicknameError(name) {
  if (!name || !name.replace(/[\s\p{Default_Ignorable_Code_Point}]/gu, '')) return '닉네임을 입력해 주세요.';
  if ([...name].length > NICK_LIMIT) return `닉네임은 ${NICK_LIMIT}자까지 쓸 수 있어요.`;
  return '';
}
