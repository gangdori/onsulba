// 통화용 ICE 서버 목록. 기본은 공개 STUN 이고,
// Cloudflare TURN 키가 있으면 접속할 때마다 짧게 유효한 TURN 자격을 만들어 준다
// (회사·통신사 망처럼 P2P 가 막힌 곳에서도 통화가 연결되도록).
const DEFAULT_ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

/**
 * @param {{ keyId?: string, keyToken?: string, staticServers?: object[], ttlSec?: number, fetchFn?: typeof fetch, log?: Function }} opts
 */
export function createIceProvider({
  keyId = process.env.CF_TURN_KEY_ID,
  keyToken = process.env.CF_TURN_KEY_TOKEN,
  staticServers = process.env.ICE_SERVERS ? JSON.parse(process.env.ICE_SERVERS) : null,
  ttlSec = 6 * 3600,
  fetchFn = globalThis.fetch,
  log = console.error,
} = {}) {
  const base = staticServers || DEFAULT_ICE;
  if (!keyId || !keyToken) return { kind: staticServers ? 'static' : 'stun', get: async () => base };

  let cached = null; // { servers, expiresAt }
  let inflight = null;
  async function refresh() {
    const res = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${keyToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: ttlSec }),
    });
    if (!res.ok) throw new Error(`turn credentials ${res.status}`);
    const body = await res.json();
    const servers = Array.isArray(body.iceServers) ? body.iceServers : [body.iceServers];
    // 자격이 만료되기 전에 갈아 끼운다 (유효 시간의 2/3 지점)
    cached = { servers: [...base, ...servers], expiresAt: Date.now() + (ttlSec * 1000 * 2) / 3 };
    return cached.servers;
  }
  return {
    kind: 'cloudflare-turn',
    async get() {
      if (cached && cached.expiresAt > Date.now()) return cached.servers;
      try {
        inflight ??= refresh().finally(() => (inflight = null));
        return await inflight;
      } catch (err) {
        log('turn: credentials', err);
        return cached?.servers || base; // TURN 을 못 받아도 통화는 STUN 으로 시도한다
      }
    },
  };
}
