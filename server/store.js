// 지갑(코인·산 시간·주문 마감) 저장소.
// DATABASE_URL 이 있으면 Postgres 에 두어 서버가 재시작되거나 여러 대로 늘어도 이어지고,
// 없으면 메모리에만 둔다(이때는 서버가 서명한 사본을 브라우저가 들고 있다가 복원한다).
import pg from 'pg';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS wallets (
  device      text PRIMARY KEY,
  balance     integer NOT NULL DEFAULT 0,
  day         text,
  stay_until  bigint NOT NULL DEFAULT 0,
  grace_until bigint NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS instances (
  id        text PRIMARY KEY,
  region    text,
  guests    integer NOT NULL DEFAULT 0,
  waiting   integer NOT NULL DEFAULT 0,
  last_seen bigint NOT NULL
)`;

/**
 * @param {{ url?: string, pool?: import('pg').Pool, log?: (msg: string, err?: unknown) => void }} opts
 */
export function createStore({ url = process.env.DATABASE_URL, pool = null, log = console.error } = {}) {
  if (!pool && !url) return memoryStore();
  const db = pool || new pg.Pool({ connectionString: url, max: 4, idleTimeoutMillis: 30000, connectionTimeoutMillis: 8000, ssl: url && !/localhost|127\.0\.0\.1/.test(url) ? { rejectUnauthorized: true } : undefined });
  // 서버가 잠들었다 깨어나면(Vercel) 놀던 연결이 끊긴 채 돌아온다. 이 오류를 받아 주지 않으면 프로세스가 죽는다.
  db.on?.('error', (err) => log('wallet store: idle connection', err?.code || err));
  const ready = db.query(SCHEMA).catch((err) => log('wallet store: schema', err));
  const timers = new Map(); // device -> 모아서 쓰기 타이머
  const pendingWrites = new Set();

  async function write(device, w) {
    timers.delete(device);
    const p = db
      .query(
        `INSERT INTO wallets (device, balance, day, stay_until, grace_until, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (device) DO UPDATE SET balance = EXCLUDED.balance, day = EXCLUDED.day,
           stay_until = EXCLUDED.stay_until, grace_until = EXCLUDED.grace_until, updated_at = now()`,
        [device, w.balance, w.day, Math.floor(w.stayUntil || 0), Math.floor(w.graceUntil || 0)],
      )
      .catch((err) => log('wallet store: save', err))
      .finally(() => pendingWrites.delete(p));
    pendingWrites.add(p);
    return p;
  }

  return {
    enabled: true,
    ready,
    /** @returns {Promise<{balance:number, day:string|null, stayUntil:number, graceUntil:number} | null>} */
    async load(device) {
      await ready;
      try {
        const { rows } = await db.query('SELECT balance, day, stay_until, grace_until FROM wallets WHERE device = $1', [device]);
        if (!rows.length) return null;
        const r = rows[0];
        return { balance: Number(r.balance), day: r.day, stayUntil: Number(r.stay_until), graceUntil: Number(r.grace_until) };
      } catch (err) {
        log('wallet store: load', err);
        return null;
      }
    },
    /** 잦은 변경을 잠깐 모았다가 한 번에 쓴다 */
    save(device, w, delayMs = 150) {
      if (timers.has(device)) clearTimeout(timers.get(device));
      timers.set(device, setTimeout(() => write(device, w), delayMs));
    },
    /** 밀린 쓰기를 모두 끝낸다 (테스트·종료용) */
    async flush(snapshotOf) {
      for (const [device, t] of timers) {
        clearTimeout(t);
        timers.delete(device);
        const w = snapshotOf?.(device);
        if (w) await write(device, w);
      }
      await Promise.all([...pendingWrites]);
    },
    /** 이 서버 인스턴스가 살아 있음을 알리고, 지금 살아 있는 인스턴스들의 합계를 돌려준다 */
    async heartbeat({ id, region, guests, waiting, now, staleMs = 15000 }) {
      await ready;
      try {
        await db.query(
          `INSERT INTO instances (id, region, guests, waiting, last_seen) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (id) DO UPDATE SET region = EXCLUDED.region, guests = EXCLUDED.guests, waiting = EXCLUDED.waiting, last_seen = EXCLUDED.last_seen`,
          [id, region, guests, waiting, now],
        );
        const { rows } = await db.query('SELECT id, guests, waiting FROM instances WHERE last_seen > $1', [now - staleMs]);
        return { instances: rows.length, guests: rows.reduce((n, r) => n + Number(r.guests), 0), waiting: rows.reduce((n, r) => n + Number(r.waiting), 0) };
      } catch (err) {
        log('wallet store: heartbeat', err);
        return null;
      }
    },
    async close(snapshotOf) {
      await this.flush(snapshotOf);
      if (!pool) await db.end().catch(() => {});
    },
  };
}

function memoryStore() {
  return {
    enabled: false,
    ready: Promise.resolve(),
    async load() {
      return null;
    },
    save() {},
    async heartbeat() {
      return null;
    },
    async flush() {},
    async close() {},
  };
}
