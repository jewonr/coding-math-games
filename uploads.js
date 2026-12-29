// 사이트에서 올린 게임을 데이터베이스에 저장하고 읽는다.
// Render의 파일은 다시 배포하거나 잠들면 사라지므로 games/ 폴더에 쓰지 않는다.
// 같은 폴더와 이름의 게임이 games/에도 있으면 올린 것이 먼저다.
import { db } from './db.js';

const TOTAL = 300 * 1024 * 1024; // 올린 게임을 모두 합친 크기. Neon 무료 용량(0.5GB)을 넘지 않게 한다
const CACHE = 48 * 1024 * 1024;  // 자주 읽는 파일을 메모리에 두는 크기
const MB = 1024 * 1024;

let table = null;
function prepare() {
  table ??= db.query(`
    SELECT pg_advisory_xact_lock(7201);
    CREATE TABLE IF NOT EXISTS uploaded_games (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      folder text NOT NULL, name text NOT NULL, info jsonb NOT NULL, bytes bigint NOT NULL,
      live boolean NOT NULL DEFAULT true, account text NOT NULL, at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uploaded_games_live ON uploaded_games (lower(folder), lower(name)) WHERE live;
    CREATE TABLE IF NOT EXISTS uploaded_files (
      game bigint NOT NULL REFERENCES uploaded_games (id) ON DELETE CASCADE, path text NOT NULL, data bytea NOT NULL,
      PRIMARY KEY (game, path)
    );
  `).catch((e) => { table = null; throw e; });
  return table;
}

// 올린 게임 목록 [{ folder, name, info }]
export async function uploadedGames() {
  if (!db.ready) return [];
  await prepare();
  return (await db.query('SELECT folder, name, info FROM uploaded_games WHERE live')).rows;
}

const cache = new Map(); // '번호/경로' → 내용. 오래 안 쓴 것부터 지운다
let cached = 0;
function remember(key, data) {
  if (data.length > CACHE / 4 || cache.has(key)) return;
  cache.set(key, data);
  cached += data.length;
  for (const [k, v] of cache) {
    if (cached <= CACHE) break;
    cache.delete(k);
    cached -= v.length;
  }
}

// 올린 게임이 아니면 null, 파일이 없으면 { data: null }. tag는 내용이 바뀌면 달라진다
export async function uploadedFile(folder, name, path, knownTag) {
  if (!db.ready) return null;
  await prepare();
  const { rows: [game] } = await db.query('SELECT id FROM uploaded_games WHERE live AND folder = $1 AND name = $2',
    [folder.normalize('NFC'), name.normalize('NFC')]);
  if (!game) return null;
  const key = `${game.id}/${path.normalize('NFC')}`;
  const tag = `"u${game.id}"`;
  let data = cache.get(key);
  if (data) { cache.delete(key); cache.set(key, data); return { data, tag }; }
  if (knownTag === tag) return { data: null, tag, same: true };
  const { rows: [file] } = await db.query('SELECT data FROM uploaded_files WHERE game = $1 AND path = $2', [game.id, path.normalize('NFC')]);
  if (!file) return { data: null };
  remember(key, file.data);
  return { data: file.data, tag };
}

// files: Map(경로 → Buffer). 문제가 있으면 { error }, 잘 되면 { updated }
// 바로 전 버전 하나는 live = false로 남겨 둔다
export async function saveUpload({ folder, name, info, files, account, replace, exists }) {
  await prepare();
  const bytes = [...files.values()].reduce((sum, f) => sum + f.length, 0);
  return db.transaction(async (query) => {
    await query('SELECT pg_advisory_xact_lock(7202)');
    const { rows: [old] } = await query('SELECT id, folder, name FROM uploaded_games WHERE live AND lower(folder) = lower($1) AND lower(name) = lower($2)', [folder, name]);
    if (old && (old.folder !== folder || old.name !== name)) return { error: '비슷한 이름의 게임이 있습니다' };
    const updated = Boolean(old || exists);
    if (updated && !replace) return { error: '같은 이름의 게임이 있습니다', exists: true };
    await query('DELETE FROM uploaded_games WHERE NOT live AND folder = $1 AND name = $2', [folder, name]);
    const { rows: [{ total }] } = await query('SELECT coalesce(sum(bytes), 0)::float8 AS total FROM uploaded_games');
    if (total + bytes > TOTAL) return { error: `저장 공간이 부족합니다 (남은 공간 ${Math.max(0, Math.floor((TOTAL - total) / MB))}MB)` };
    if (old) await query('UPDATE uploaded_games SET live = false WHERE id = $1', [old.id]);
    const { rows: [{ id }] } = await query('INSERT INTO uploaded_games (folder, name, info, bytes, account) VALUES ($1, $2, $3, $4, $5) RETURNING id', [folder, name, info, bytes, account]);
    for (const [path, data] of files) await query('INSERT INTO uploaded_files (game, path, data) VALUES ($1, $2, $3)', [id, path, data]);
    return { updated };
  });
}
