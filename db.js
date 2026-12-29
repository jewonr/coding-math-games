// 데이터베이스(Neon Postgres). 서버가 다시 켜져도 남아야 하는 것을 저장한다.
// 주소는 DATABASE_URL 환경 변수로만 받는다. 코드에 적지 않는다.
// 주소가 없으면(내 컴퓨터에서 간단히 켤 때) 메모리에만 기억하고, 서버를 끄면 사라진다.
let pool = null;
const url = process.env.DATABASE_URL;
if (url) {
  const { default: pg } = await import('pg');
  pool = new pg.Pool({
    // require를 인증서까지 확인하는 verify-full로 분명히 적는다
    connectionString: url.replace(/([?&]sslmode=)(prefer|require|verify-ca)\b/, '$1verify-full'),
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  // Neon은 쉬는 동안 연결을 끊는다. 다음 요청 때 새로 연결된다.
  pool.on('error', (e) => console.error('DB 연결 끊김:', e.message));
}

export const db = {
  ready: Boolean(pool),
  // 예: await db.query('SELECT * FROM chat_messages WHERE room = $1', [room])
  // 값은 반드시 $1, $2로 넘긴다. 글자를 이어 붙여 SQL을 만들지 않는다.
  query(sql, values) {
    if (!pool) throw new Error('DATABASE_URL이 없어 데이터베이스를 쓸 수 없습니다.');
    return pool.query(sql, values);
  },
  // 여러 문장을 모두 성공하거나 모두 취소한다. work(query)가 { error }를 돌려주거나 오류를 던지면 취소한다
  async transaction(work) {
    if (!pool) throw new Error('DATABASE_URL이 없어 데이터베이스를 쓸 수 없습니다.');
    const client = await pool.connect();
    let broken;
    try {
      await client.query('BEGIN');
      const result = await work((sql, values) => client.query(sql, values));
      await client.query(result?.error ? 'ROLLBACK' : 'COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch((err) => { broken = err; });
      throw e;
    } finally {
      client.release(broken);
    }
  },
};

// ---------- 게임별 플레이 횟수 ----------
// 매번 저장하지 않고 모아서 5초마다 더한다. 저장에 실패하면 다음에 다시 더한다.
const counts = new Map();
let pending = new Map();
let loaded = !pool;
let working = null;

export const plays = {
  get: (id) => counts.get(id) || 0,
  add(id) {
    counts.set(id, (counts.get(id) || 0) + 1);
    if (pool) pending.set(id, (pending.get(id) || 0) + 1);
    return counts.get(id);
  },
};

async function sync() {
  if (!loaded) {
    await pool.query('CREATE TABLE IF NOT EXISTS plays (game_id text PRIMARY KEY, n bigint NOT NULL DEFAULT 0)');
    const { rows } = await pool.query('SELECT game_id, n FROM plays');
    for (const r of rows) counts.set(r.game_id, (counts.get(r.game_id) || 0) + Number(r.n));
    loaded = true;
  }
  if (!pending.size) return;
  const batch = pending;
  pending = new Map();
  try {
    await pool.query(
      `INSERT INTO plays (game_id, n) SELECT * FROM unnest($1::text[], $2::bigint[])
       ON CONFLICT (game_id) DO UPDATE SET n = plays.n + EXCLUDED.n`,
      [[...batch.keys()], [...batch.values()]],
    );
  } catch (e) {
    for (const [id, n] of batch) pending.set(id, (pending.get(id) || 0) + n);
    throw e;
  }
}

export function savePlays() {
  if (!pool) return Promise.resolve();
  working ??= sync()
    .catch((e) => console.error('DB 저장 실패(다시 시도함):', e.message))
    .finally(() => { working = null; });
  return working;
}

export async function closeDb() {
  await savePlays(); // 저장 중이던 것
  await savePlays(); // 그 사이 들어온 것
  await pool?.end();
}
