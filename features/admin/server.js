// 관리자 로그인 서버. 비밀번호는 해시로만 저장하고, 로그인 확인은 모두 여기서 한다.
// 다른 서버 기능에서는 currentAdmin(req, db)로 누가 로그인했는지 확인한다. → { id, name, folder, role } 또는 null
//   role이 'teacher'면 모든 폴더, 'admin'이면 자기 folder만 바꿀 수 있다. (canEdit)
//   'pending'은 스스로 만든 계정이다. 선생님이 허락해 'admin'이 되기 전에는 로그인만 된다.
import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { saveUpload } from '../../uploads.js';

const scrypt = promisify(crypto.scrypt);
const HOURS = 12;      // 로그인이 유지되는 시간
export const MIN_PASSWORD = 8;
const NAME = /^[\p{L}\p{N}_-]{1,20}$/u;
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');

let table = null;
export function prepare(db) {
  // 배포할 때 서버 두 대가 동시에 만들다 부딪치지 않게 한 대씩 차례로 만든다
  table ??= db.query(`
    SELECT pg_advisory_xact_lock(7201);
    CREATE TABLE IF NOT EXISTS admin_accounts (
      id text PRIMARY KEY, name text NOT NULL, folder text NOT NULL, role text NOT NULL, password text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token text PRIMARY KEY, account text NOT NULL REFERENCES admin_accounts (id) ON DELETE CASCADE, expires timestamptz NOT NULL
    );
  `).catch((e) => { table = null; throw e; });
  return table;
}

async function hash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${(await scrypt(password.normalize('NFC'), salt, 64)).toString('hex')}`;
}
async function matches(password, saved) {
  const now = Buffer.from(await hash(password, saved.split(':')[0]));
  return now.length === saved.length && crypto.timingSafeEqual(now, Buffer.from(saved));
}
const nobody = await hash(crypto.randomBytes(16).toString('hex')); // 없는 아이디도 똑같이 시간이 걸리게 한다

// 계정을 만들거나 비밀번호를 바꾼다. 문제가 있으면 이유를 돌려준다
export async function saveAccount(db, { id, name, folder, password, role = 'admin' }) {
  const v = (x) => String(x ?? '').normalize('NFC').trim();
  [id, name, folder, password] = [v(id), v(name), v(folder), String(password ?? '')];
  if (!id || id.length > 40) return '아이디를 확인해 주세요';
  if (!name || name.length > 12) return '이름을 확인해 주세요';
  if (!NAME.test(folder)) return '폴더 이름은 글자, 숫자, -, _ 만 쓸 수 있습니다';
  if (password.length < MIN_PASSWORD || password.length > 100) return `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요`;
  await prepare(db);
  // 학생 계정을 저장하면서 선생님 계정을 덮어쓰지 못하게 한다
  const { rowCount } = await db.query(
    `INSERT INTO admin_accounts (id, name, folder, role, password) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, folder = EXCLUDED.folder, password = EXCLUDED.password
     WHERE admin_accounts.role = EXCLUDED.role`,
    [id, name, folder, role, await hash(password)]);
  if (!rowCount) return '쓸 수 없는 아이디입니다';
  await db.query('DELETE FROM admin_sessions WHERE account = $1', [id]); // 비밀번호가 바뀌면 다시 로그인한다
  return null;
}

// 누구나 만들 수 있는 계정. 이미 있는 계정은 절대 바꾸지 않는다
const MAX_PENDING = 60; // 허락을 기다리는 계정 수
async function signUp(db, { id, name, password }) {
  const v = (x) => String(x ?? '').normalize('NFC').trim();
  [id, name, password] = [v(id), v(name), String(password ?? '')];
  if (!NAME.test(id) || [...id].length < 2) return '아이디는 글자와 숫자로 2~20자입니다';
  if (!NAME.test(name) || name.length > 12) return '이름은 글자와 숫자로 12자까지입니다';
  if (password.length < MIN_PASSWORD || password.length > 100) return `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요`;
  await prepare(db);
  const { rows: [now] } = await db.query(
    "SELECT EXISTS (SELECT 1 FROM admin_accounts WHERE lower(id) = lower($1)) AS taken, (SELECT count(*)::int FROM admin_accounts WHERE role = 'pending') AS waiting", [id]);
  if (now.taken) return '이미 있는 아이디입니다';
  if (now.waiting >= MAX_PENDING) return '지금은 계정을 만들 수 없습니다';
  const { rowCount } = await db.query(
    "INSERT INTO admin_accounts (id, name, folder, role, password) VALUES ($1, $2, '', 'pending', $3) ON CONFLICT (id) DO NOTHING", [id, name, await hash(password)]);
  return rowCount ? null : '이미 있는 아이디입니다';
}

const tokenOf = (req) => /(?:^|;\s*)admin=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];

export async function currentAdmin(req, db) {
  const token = tokenOf(req);
  if (!token || !db.ready) return null;
  await prepare(db);
  const { rows } = await db.query(
    `SELECT a.id, a.name, a.folder, a.role FROM admin_sessions s JOIN admin_accounts a ON a.id = s.account
     WHERE s.token = $1 AND s.expires > now()`, [sha(token)]);
  return rows[0] || null;
}
export const canEdit = (admin, folder) => Boolean(admin) && (admin.role === 'teacher' || (admin.role === 'admin' && admin.folder === folder));

// ---------- 비밀번호를 계속 넣어 보는 것 막기 ----------
const fails = new Map(); // 아이디 → { n, until }
let tries = [];
function blocked(id) {
  const now = Date.now();
  tries = tries.filter((t) => now - t < 10_000);
  if (tries.length >= 30) return true;
  tries.push(now);
  const f = fails.get(id);
  return Boolean(f && f.n >= 5 && now < f.until);
}
function failed(id) {
  const now = Date.now();
  for (const [k, f] of fails) if (now > f.until) fails.delete(k);
  if (fails.size > 1000) return;
  fails.set(id, { n: (fails.get(id)?.n || 0) + 1, until: now + 5 * 60_000 });
}

// 계정을 마구 만드는 것 막기: 10분에 30개
let made = [];
function tooManySignUps() {
  const now = Date.now();
  made = made.filter((t) => now - t < 10 * 60_000);
  if (made.length >= 30) return true;
  made.push(now);
  return false;
}

async function startSession(req, res, db, id) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.query('DELETE FROM admin_sessions WHERE expires < now()');
  await db.query(`INSERT INTO admin_sessions (token, account, expires) VALUES ($1, $2, now() + interval '${HOURS} hours')`, [sha(token), id]);
  res.setHeader('Set-Cookie', cookie(req, token));
}

async function readJson(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) return null;
  }
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

// ---------- 게임 올리기 ----------
const MAX_BYTES = 30 * 1024 * 1024;
const MAX_FILES = 500;
const MAX_BODY = Math.ceil(MAX_BYTES * 4 / 3) + 1024 * 1024; // 파일은 base64로 받아서 4/3배가 된다
const EXT = new Set('html htm js mjs css json png jpg jpeg gif webp svg ico avif bmp mp3 wav ogg m4a aac mp4 webm glb gltf obj mtl fbx bin wasm txt csv md woff woff2 ttf otf atlas data xml map'.split(' '));
const refuse = (status, message, more) => Object.assign(new Error(message), { status, more });

function safePart(v) {
  return v.length > 0 && v.length <= 100 && v === v.trim() && !v.startsWith('.') && !v.endsWith('.') && !/[\\/<>:"|?*\x00-\x1f\x7f]/.test(v);
}

// [{ path, data }] → Map(경로 → Buffer)
export function checkFiles(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_FILES) throw refuse(400, `파일은 ${MAX_FILES}개까지 올릴 수 있습니다`);
  const files = new Map();
  const used = new Set();
  let bytes = 0;
  for (const item of list) {
    const name = typeof item?.path === 'string' ? item.path.normalize('NFC') : '';
    const parts = name.split('/');
    if (name.length > 300 || parts.length > 12 || !parts.every(safePart)) throw refuse(400, `쓸 수 없는 파일 이름이 있습니다: ${name.slice(0, 80)}`);
    if (!EXT.has(path.extname(name).slice(1).toLowerCase())) throw refuse(400, `올릴 수 없는 파일입니다: ${name.slice(0, 80)}`);
    if (used.has(name.toLowerCase())) throw refuse(400, `이름이 같은 파일이 있습니다: ${name.slice(0, 80)}`);
    used.add(name.toLowerCase());
    if (typeof item.data !== 'string' || item.data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.data)) throw refuse(400, '파일 내용이 잘못되었습니다');
    const data = Buffer.from(item.data, 'base64');
    bytes += data.length;
    if (bytes > MAX_BYTES) throw refuse(413, '30MB까지 올릴 수 있습니다');
    files.set(name, data);
  }
  if (!files.has('index.html')) throw refuse(400, 'index.html이 없습니다');
  return files;
}

export function checkInfo(info, folder) {
  const v = (x, max) => { const t = typeof x === 'string' ? x.normalize('NFC').trim() : ''; return t.length <= max ? t : ''; };
  const title = v(info?.title, 60);
  const genre = v(info?.genre, 20);
  if (!title) throw refuse(400, '제목을 확인해 주세요');
  if (!genre) throw refuse(400, '장르를 확인해 주세요');
  return {
    title, genre, author: folder, description: v(info.description, 200),
    play: info.play === 'multi' ? 'multi' : 'single', dimension: info.dimension === '3D' ? '3D' : '2D',
  };
}

async function readUpload(req) {
  if (Number(req.headers['content-length']) > MAX_BODY) throw refuse(413, '30MB까지 올릴 수 있습니다');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw refuse(413, '30MB까지 올릴 수 있습니다');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) || {}; } catch { throw refuse(400, '잘못된 요청입니다'); }
}

// 여러 명이 한꺼번에 올려도 메모리가 넘치지 않게 한 명씩 차례로 받는다
let line = Promise.resolve();
function inLine(work) {
  const result = line.then(work);
  line = result.catch(() => {});
  return result;
}

async function upload(req, admin, { db, hasFolderGame }) {
  const body = await readUpload(req);
  const folder = String(body.folder ?? admin.folder).normalize('NFC');
  if (!NAME.test(folder) || !canEdit(admin, folder)) throw refuse(403, '이 폴더에는 올릴 수 없습니다');
  const name = String(body.name ?? '').normalize('NFC').trim();
  if (!safePart(name) || name.length > 60) throw refuse(400, '폴더 이름을 확인해 주세요');
  const files = checkFiles(body.files);
  const info = checkInfo(body.info, folder);
  const result = await saveUpload({ folder, name, info, files, account: admin.id, replace: body.replace === true, exists: await hasFolderGame(folder, name) });
  if (result.error) throw refuse(409, result.error, { exists: result.exists });
  return { ...result, id: `${folder}/${name}` };
}

function cookie(req, token, seconds) {
  const secure = req.headers['x-forwarded-proto']?.startsWith('https') ? '; Secure' : '';
  return `admin=${token}; Path=/api/; HttpOnly; SameSite=Strict${seconds === 0 ? '; Max-Age=0' : ''}${secure}`;
}

export async function handle(req, res, url, tools) {
  const { db, sendJson } = tools;
  const what = `${req.method} ${url.pathname.replace('/api/admin/', '')}`;
  if (what === 'GET me') {
    sendJson(res, 200, { user: await currentAdmin(req, db) });
    return true;
  }
  if (!['POST signup', 'POST approve', 'POST login', 'POST logout', 'GET accounts', 'POST accounts', 'POST remove', 'POST upload'].includes(what)) return false;
  if (!db.ready) { sendJson(res, 503, { error: '데이터베이스가 연결되지 않았습니다' }); return true; }

  let body = null;
  if (req.method === 'POST') {
    // 우리 사이트 화면에서 보낸 요청만 받는다. 게임 안에서 보낸 요청은 Origin이 'null'이라 막힌다
    let same = false;
    try { same = new URL(req.headers.origin).host === req.headers.host; } catch { /* 없거나 null */ }
    if (!same) { sendJson(res, 403, { error: '막힌 요청입니다' }); return true; }
    if (what === 'POST upload') {
      try {
        // 로그인한 사람인지 먼저 확인하고 나서 파일을 받는다
        const admin = await currentAdmin(req, db);
        if (!admin) throw refuse(401, '다시 로그인해 주세요', { login: true });
        sendJson(res, 200, await inLine(() => upload(req, admin, tools)));
      } catch (e) {
        if (!e.status) console.error('게임 올리기 오류:', e.message);
        if (!res.headersSent && !res.destroyed) sendJson(res, e.status || 500, { error: e.status ? e.message : '저장하지 못했습니다', ...e.more });
      }
      return true;
    }
    body = await readJson(req);
    if (!body) { sendJson(res, 400, { error: '잘못된 요청입니다' }); return true; }
  }

  if (what === 'POST signup') {
    if (tooManySignUps()) { sendJson(res, 429, { error: '잠시 뒤에 다시 해 주세요' }); return true; }
    const error = await signUp(db, body);
    if (error) { sendJson(res, 400, { error }); return true; }
    const id = String(body.id).normalize('NFC').trim();
    await startSession(req, res, db, id);
    sendJson(res, 200, { user: { id, name: String(body.name).normalize('NFC').trim(), folder: '', role: 'pending' } });
    return true;
  }
  if (what === 'POST login') {
    const id = String(body.id ?? '').normalize('NFC').trim().slice(0, 40);
    const password = String(body.password ?? '').slice(0, 100);
    if (blocked(id)) { sendJson(res, 429, { error: '잠시 뒤에 다시 해 주세요' }); return true; }
    await prepare(db);
    const { rows: [account] } = await db.query('SELECT id, name, folder, role, password FROM admin_accounts WHERE id = $1', [id]);
    const ok = await matches(password, account?.password || nobody);
    if (!account || !ok) { failed(id); sendJson(res, 401, { error: '아이디 또는 비밀번호가 틀렸습니다' }); return true; }
    fails.delete(id);
    await startSession(req, res, db, id);
    sendJson(res, 200, { user: { id: account.id, name: account.name, folder: account.folder, role: account.role } });
    return true;
  }
  if (what === 'POST logout') {
    const token = tokenOf(req);
    if (token) { await prepare(db); await db.query('DELETE FROM admin_sessions WHERE token = $1', [sha(token)]); }
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    sendJson(res, 200, { user: null });
    return true;
  }

  // 여기부터는 선생님만
  if ((await currentAdmin(req, db))?.role !== 'teacher') { sendJson(res, 403, { error: '선생님만 할 수 있습니다' }); return true; }
  if (what === 'POST accounts') {
    const error = await saveAccount(db, { ...body, role: 'admin' });
    if (error) { sendJson(res, 400, { error }); return true; }
  }
  if (what === 'POST approve') {
    const folder = String(body.folder ?? '').normalize('NFC').trim();
    if (!NAME.test(folder)) { sendJson(res, 400, { error: '폴더 이름은 글자, 숫자, -, _ 만 쓸 수 있습니다' }); return true; }
    await db.query("UPDATE admin_accounts SET role = 'admin', folder = $2 WHERE id = $1 AND role = 'pending'", [String(body.id ?? ''), folder]);
  }
  if (what === 'POST remove') await db.query("DELETE FROM admin_accounts WHERE id = $1 AND role <> 'teacher'", [String(body.id ?? '')]);
  const { rows } = await db.query("SELECT id, name, folder, role FROM admin_accounts WHERE role <> 'teacher' ORDER BY role DESC, name");
  sendJson(res, 200, { accounts: rows });
  return true;
}
