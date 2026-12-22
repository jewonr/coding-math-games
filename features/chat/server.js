// 채팅 서버: 글을 확인하고, 저장하고, 방에 알린다.
// 화면 → 서버: { t: 'hello', key } 지난 대화 받기, { t: 'say', kind: 'text'|'sticker', body, name, color }
// 서버 → 화면: { t: 'history', me, list }, { t: 'say', m }, { t: 'slow' }
import crypto from 'node:crypto';
import { cleanName } from '../../realtime.js';
import { STICKERS, COLORS, MAX_TEXT, ALL } from './stickers.js';

const KEEP = 50;        // 방에 들어갈 때 보여 주는 지난 대화
const KEEP_DAYS = 30;   // 지나면 지운다
const MAX_ROOMS = 200;  // 메모리에 기억하는 방
const stickerIds = new Set(Object.values(STICKERS).flat().map((s) => s.id));

let db;
let realtime;
let table = null;
const rooms = new Map(); // 방 → Promise<최근 대화>

function prepare() {
  // 배포할 때 서버 두 대가 동시에 만들다 부딪치지 않게 한 대씩 차례로 만든다
  table ??= db.query(`
    SELECT pg_advisory_xact_lock(7201);
    CREATE TABLE IF NOT EXISTS chat_messages (
      id bigserial PRIMARY KEY, room text NOT NULL, uid text NOT NULL, name text NOT NULL,
      color text NOT NULL, kind text NOT NULL, body text NOT NULL, at timestamptz NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_messages_room ON chat_messages (room, at DESC, id DESC);
  `).catch((e) => { table = null; throw e; });
  return table;
}

async function load(room) {
  if (!db.ready) return [];
  await prepare();
  const { rows } = await db.query(
    'SELECT uid, name, color, kind, body, at FROM chat_messages WHERE room = $1 ORDER BY at DESC, id DESC LIMIT $2', [room, KEEP]);
  return rows.reverse().map((r) => ({ ...r, at: r.at.getTime() }));
}

function recent(room) {
  let list = rooms.get(room);
  if (!list) {
    list = load(room).catch((e) => {
      console.error('지난 대화를 읽지 못함:', e.message);
      rooms.delete(room); // 다음 사람이 들어올 때 다시 읽는다
      return [];
    });
  }
  rooms.delete(room);
  rooms.set(room, list); // 최근에 쓴 방이 뒤로 간다
  if (rooms.size > MAX_ROOMS) rooms.delete(rooms.keys().next().value);
  return list;
}

// 한 접속이 seconds초에 max번을 넘으면 true
function tooFast(memo, what, max, seconds) {
  const now = Date.now();
  const times = (memo[what] || []).filter((t) => now - t < seconds * 1000);
  memo[what] = times;
  if (times.length >= max) return true;
  times.push(now);
  return false;
}

async function onMessage({ memo, reply }, room, data) {
  if (data?.t === 'hello') {
    if (typeof data.key !== 'string' || !/^[0-9a-f]{32}$/.test(data.key) || tooFast(memo, 'hello', 12, 10)) return;
    // key는 본인만 안다. 남에게는 바꿔서 만든 번호만 보여 주어 흉내 낼 수 없게 한다
    memo.uid = crypto.createHash('sha256').update(data.key).digest('hex').slice(0, 12);
    const list = await recent(room);
    return reply({ t: 'history', me: memo.uid, list });
  }
  if (data?.t !== 'say' || !memo.uid) return;
  let body = String(data.body ?? '');
  if (data.kind === 'sticker') {
    if (!stickerIds.has(body)) return;
  } else {
    body = body.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT);
    if (!body) return;
  }
  if (tooFast(memo, 'say', 5, 5)) return reply({ t: 'slow' });
  const m = {
    uid: memo.uid,
    name: cleanName(data.name),
    color: COLORS.includes(data.color) ? data.color : COLORS[0],
    kind: data.kind === 'sticker' ? 'sticker' : 'text',
    body,
    at: Date.now(),
  };
  const list = await recent(room);
  list.push(m);
  if (list.length > KEEP) list.shift();
  realtime.broadcast(room, { t: 'say', m });
  if (!db.ready) return;
  await prepare();
  await db.query('INSERT INTO chat_messages (room, uid, name, color, kind, body, at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [room, m.uid, m.name, m.color, m.kind, m.body, new Date(m.at)]);
}

export function start(tools) {
  ({ db, realtime } = tools);
  realtime.takeOver('채팅/', { open: ALL, onMessage });
  if (!db.ready) return;
  const clean = () => prepare()
    .then(() => db.query(`DELETE FROM chat_messages WHERE at < now() - interval '${KEEP_DAYS} days'`))
    .catch((e) => console.error('오래된 대화를 지우지 못함:', e.message));
  clean();
  setInterval(clean, 24 * 60 * 60 * 1000).unref();
}
