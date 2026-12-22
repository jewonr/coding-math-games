// 실시간 접속(WebSocket): 지금 접속한 사람 수와 방.
// 방은 메모리에만 있고, 모두 나가면 사라진다. 게임과 채팅이 함께 쓴다.
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const MAX_PEOPLE = 500;      // 서버 전체
const MAX_ROOM = 30;         // 방 하나
const MAX_ROOMS_EACH = 5;    // 한 사람이 동시에 들어갈 수 있는 방
const MAX_BYTES = 8 * 1024;  // 메시지 하나
const MAX_PER_SECOND = 60;   // 한 사람이 1초에 보내는 메시지
const ROOM = /^[\p{L}\p{N}_\-/]{1,60}$/u;

export const cleanName = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) || '손님';

const people = new Set(); // { ws, id, rooms: Map(방 → 이름), alive, count, memo }
const rooms = new Map();  // 방 → Set(person). 가장 먼저 들어온 사람이 방장
const takeovers = [];     // 서버 기능이 직접 처리하는 방 { prefix, open, onMessage }
const takeover = (room) => takeovers.find((t) => room.startsWith(t.prefix));
const isOpen = (room) => takeover(room)?.open === room; // 인원 제한이 없는 방

function send(p, msg) {
  if (p.ws.readyState !== p.ws.OPEN) return;
  // 너무 느린 접속에 메시지가 끝없이 쌓이지 않게 끊는다(화면이 자동으로 다시 접속한다)
  if (p.ws.bufferedAmount > 1024 * 1024) return p.ws.terminate();
  p.ws.send(JSON.stringify(msg));
}

let onlineTimer = null;
function announceOnline() {
  onlineTimer ??= setTimeout(() => {
    onlineTimer = null;
    for (const p of people) send(p, { type: 'online', count: people.size });
  }, 300);
}

function announceRoom(room) {
  const members = rooms.get(room);
  if (!members) return;
  if (isOpen(room)) return; // 사람이 많아 명단을 모두에게 보내지 않는다
  const list = [...members].map((p) => ({ id: p.id, name: p.rooms.get(room) }));
  for (const p of members) send(p, { type: 'members', room, members: list, host: list[0].id });
}

function leave(p, room) {
  if (!p.rooms.delete(room)) return;
  const members = rooms.get(room);
  members.delete(p);
  if (members.size) announceRoom(room);
  else rooms.delete(room);
}

function join(p, room, name) {
  const members = rooms.get(room) || new Set();
  if (!members.has(p)) {
    if (p.rooms.size >= MAX_ROOMS_EACH) return send(p, { type: 'error', room, error: '방에 너무 많이 들어가 있습니다.' });
    if (members.size >= MAX_ROOM && !isOpen(room)) return send(p, { type: 'error', room, error: '방이 가득 찼습니다.' });
  }
  members.add(p);
  rooms.set(room, members);
  p.rooms.set(room, cleanName(name));
  if (isOpen(room)) return send(p, { type: 'members', room, members: [], host: null });
  announceRoom(room);
}

function onMessage(p, raw) {
  if (++p.count > MAX_PER_SECOND) return; // 너무 빠르면 버린다
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (!msg || typeof msg !== 'object' || typeof msg.room !== 'string' || !ROOM.test(msg.room)) return;
  if (msg.type === 'join') join(p, msg.room, msg.name);
  else if (msg.type === 'leave') leave(p, msg.room);
  else if (msg.type === 'send' && p.rooms.has(msg.room)) {
    const t = takeover(msg.room);
    if (t) {
      const reply = (data) => send(p, { type: 'message', room: msg.room, from: 'server', name: '', data });
      Promise.resolve().then(() => t.onMessage({ memo: p.memo, reply }, msg.room, msg.data)).catch((e) => console.error('방 기능 오류:', msg.room, e.message));
      return;
    }
    const out = { type: 'message', room: msg.room, from: p.id, name: p.rooms.get(msg.room), data: msg.data };
    for (const other of rooms.get(msg.room)) if (other !== p) send(other, out);
  }
}

export const realtime = {
  online: () => people.size,
  // prefix로 시작하는 방의 메시지를 서로 바로 전달하지 않고 서버 기능이 받아서 확인한다.
  // open: 인원 제한 없는 방 하나. onMessage({ memo, reply }, 방, 내용): memo는 접속이 끊길 때까지 남는 기억
  takeOver(prefix, { open = null, onMessage }) { takeovers.push({ prefix, open, onMessage }); },
  // 서버 기능(features/.../server.js)에서 방 전체에 알릴 때
  broadcast(room, data) {
    for (const p of rooms.get(room) || []) send(p, { type: 'message', room, from: 'server', name: '', data });
  },
};

export function startRealtime(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BYTES });

  server.on('upgrade', (req, socket, head) => {
    // 게임은 분리된 화면에서 실행되어 Origin이 'null'이다. 그 밖에는 우리 사이트만 받는다.
    const origin = req.headers.origin;
    let allowed = !origin || origin === 'null';
    try { allowed ||= new URL(origin).host === req.headers.host; } catch { /* 이상한 주소 */ }
    const status = req.url !== '/ws' ? '404 Not Found' : !allowed ? '403 Forbidden' : people.size >= MAX_PEOPLE ? '503 Service Unavailable' : null;
    if (status) return socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    wss.handleUpgrade(req, socket, head, (ws) => {
      const p = { ws, id: crypto.randomBytes(6).toString('hex'), rooms: new Map(), alive: true, count: 0, memo: {} };
      people.add(p);
      send(p, { type: 'welcome', id: p.id });
      announceOnline();
      ws.on('pong', () => { p.alive = true; });
      ws.on('message', (raw) => { p.alive = true; onMessage(p, raw); });
      ws.on('error', () => {});
      ws.on('close', () => {
        people.delete(p);
        for (const room of [...p.rooms.keys()]) leave(p, room);
        announceOnline();
      });
    });
  });

  const perSecond = setInterval(() => { for (const p of people) p.count = 0; }, 1000);
  // 와이파이가 끊긴 사람은 최대 40초 안에 접속자에서 빠진다
  const heartbeat = setInterval(() => {
    for (const p of people) {
      if (!p.alive) { p.ws.terminate(); continue; }
      p.alive = false;
      p.ws.ping();
    }
  }, 20_000);

  return () => {
    clearInterval(perSecond);
    clearInterval(heartbeat);
    for (const p of people) p.ws.close(1001);
  };
}
