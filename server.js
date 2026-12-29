// 코딩수학 게임 사이트 서버: node server.js
// - public/   사이트 화면
// - features/ 기능별 폴더 (feature.js = 화면, server.js = 서버. server.js는 없어도 됨)
// - games/제작자/게임이름/  게임 (game.json이 있으면 자동으로 목록에 나타남)
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// 내 컴퓨터에서는 .env.local의 DATABASE_URL을 쓴다. Render에서는 대시보드에 넣은 값을 쓴다.
try { process.loadEnvFile?.(path.join(ROOT, '.env.local')); } catch { /* 파일이 없으면 넘어간다 */ }
const { db, plays, savePlays, closeDb } = await import('./db.js');
const { realtime, startRealtime } = await import('./realtime.js');
const { uploadedGames, uploadedFile } = await import('./uploads.js');

const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function folders(dir) {
  const list = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return list.filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort();
}

// ---------- 게임 목록 ----------
function describe(owner, name, info) {
  return {
    id: `${owner}/${name}`,
    url: `/games/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/`,
    title: String(info.title || name),
    author: String(info.author || owner),
    genre: String(info.genre || '기타'),
    play: info.play === 'multi' ? 'multi' : 'single',
    dimension: info.dimension === '3D' ? '3D' : '2D',
    description: String(info.description || ''),
    plays: plays.get(`${owner}/${name}`),
  };
}

// games/ 폴더의 게임과 사이트에서 올린 게임
async function listGames() {
  const games = [];
  const uploaded = await uploadedGames().catch((e) => { console.error('올린 게임을 읽지 못함:', e.message); return []; });
  const replaced = new Set(uploaded.map((g) => `${g.folder}/${g.name}`.toLowerCase()));
  const base = path.join(ROOT, 'games');
  for (const owner of await folders(base)) {
    for (const name of await folders(path.join(base, owner))) {
      if (replaced.has(`${owner}/${name}`.normalize('NFC').toLowerCase())) continue;
      const file = path.join(base, owner, name, 'game.json');
      try {
        const info = JSON.parse(await fs.readFile(file, 'utf8'));
        games.push(describe(owner, name, info));
      } catch (e) {
        // game.json이 잘못된 게임 하나 때문에 사이트 전체가 멈추지 않게 건너뛴다
        console.error(`건너뜀: games/${owner}/${name} (${e.message})`);
      }
    }
  }
  for (const g of uploaded) games.push(describe(g.folder, g.name, g.info));
  const order = (g) => g.id.normalize('NFC');
  return games.sort((a, b) => order(a).localeCompare(order(b), 'ko'));
}

async function hasFolderGame(owner, name) {
  const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();
  const base = path.join(ROOT, 'games');
  const dir = (await folders(base)).find((d) => same(d, owner));
  return Boolean(dir) && (await folders(path.join(base, dir))).some((d) => same(d, name));
}

// ---------- 파일 보내기 ----------
async function sendFile(res, folder, rel, headers = {}) {
  const base = path.join(ROOT, folder);
  let file = path.join(base, rel);
  const hidden = rel.split(/[\\/]/).some((part) => part.startsWith('.'));
  if (hidden || (file !== base && !file.startsWith(base + path.sep))) return notFound(res);
  try {
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const data = await fs.readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ...headers,
    });
    res.end(data);
  } catch {
    notFound(res);
  }
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('없는 페이지입니다.');
}

// 게임 코드를 사이트와 분리해서 실행한다. 게임이 다른 사람의 로그인 정보를 건드리지 못하게 막는
// 보안 설정이므로 지우지 않는다. (allow-same-origin을 추가하면 안 됨)
const GAME_HEADERS = {
  'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-pointer-lock allow-modals',
  'Access-Control-Allow-Origin': '*',
};

function sendUpload(req, res, file, { data, tag, same }) {
  if (same || (data && req.headers['if-none-match'] === tag)) {
    res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-cache', ...GAME_HEADERS });
    return res.end();
  }
  if (!data) return notFound(res);
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    ETag: tag,
    ...GAME_HEADERS,
  });
  res.end(data);
}

// ---------- 기능별 서버 코드 ----------
// features/기능/server.js 는 export async function handle(req, res, url, tools) 를 가진다.
// 자기가 처리한 요청이면 true를 돌려준다. 주소는 /api/기능이름/ 으로 시작한다.
// start(tools)가 있으면 서버가 켜질 때 한 번 부른다.
// tools.db: 데이터베이스(db.js), tools.realtime: 접속자와 방에 알리기(realtime.js), tools.sendJson: 응답 보내기,
// tools.hasFolderGame(폴더, 이름): games/ 폴더에 그 게임이 있는지
const tools = { db, realtime, sendJson, hasFolderGame };
const handlers = new Map();
for (const name of await folders(path.join(ROOT, 'features'))) {
  const file = path.join(ROOT, 'features', name, 'server.js');
  if (!(await fs.stat(file).catch(() => null))) continue;
  try {
    const feature = await import(pathToFileURL(file).href);
    await feature.start?.(tools);
    if (feature.handle) handlers.set(name, feature.handle);
  } catch (e) {
    console.error(`기능 서버를 불러오지 못함: ${name} (${e.message})`);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);

    if (parts[0] === 'api') {
      if (parts[1] === 'games' && req.method === 'GET') return sendJson(res, 200, await listGames());
      // 상태 확인용. 데이터베이스가 연결됐는지도 알려 준다
      if (parts[1] === 'health') return sendJson(res, 200, { ok: true, database: db.ready, online: realtime.online() });
      if (parts[1] === 'play' && req.method === 'POST') {
        const id = parts.slice(2).join('/');
        if (!(await listGames()).some((g) => g.id === id)) return sendJson(res, 404, { error: '없는 게임입니다.' });
        return sendJson(res, 200, { plays: plays.add(id) });
      }
      const handle = handlers.get(parts[1]);
      if (handle && (await handle(req, res, url, tools))) return;
      return sendJson(res, 404, { error: '없는 주소입니다.' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res);

    if (parts[0] === 'games') {
      // 게임 폴더 주소는 /로 끝나야 게임 안의 상대 경로(./그림.png)가 맞는다
      if (parts.length === 3 && !url.pathname.endsWith('/')) {
        res.writeHead(302, { Location: url.pathname + '/' });
        return res.end();
      }
      if (parts.length >= 3) {
        const [, owner, name, ...rest] = parts;
        const file = rest.join('/') || 'index.html';
        // 데이터베이스가 잠깐 안 돼도 games/ 폴더의 게임은 열린다
        const found = await uploadedFile(owner, name, file, req.headers['if-none-match'])
          .catch((e) => { console.error('올린 게임을 읽지 못함:', e.message); return null; });
        if (found) return sendUpload(req, res, file, found);
      }
      return await sendFile(res, 'games', parts.slice(1).join('/'), GAME_HEADERS);
    }
    if (parts[0] === 'features') {
      if (parts.at(-1) === 'server.js') return notFound(res); // 서버 코드는 보내지 않는다
      return await sendFile(res, 'features', parts.slice(1).join('/'));
    }
    return await sendFile(res, 'public', parts.join('/'));
  } catch (e) {
    console.error('오류:', req.method, req.url, e.message);
    if (!res.headersSent) sendJson(res, e instanceof URIError ? 400 : 500, { error: '서버 오류' });
    else res.end();
  }
});

const stopRealtime = startRealtime(server);
savePlays();
setInterval(savePlays, 5000);
server.listen(PORT, () => console.log(`코딩수학 게임 사이트: http://localhost:${PORT} (데이터베이스 ${db.ready ? '사용' : '없음, 메모리에만 기억'})`));

// 서버가 꺼질 때(다시 배포, 잠들기) 남은 내용을 저장하고 끈다
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    setTimeout(() => process.exit(0), 8000).unref();
    stopRealtime();
    server.close();
    await closeDb().catch((e) => console.error(e.message));
    process.exit(0);
  });
}
