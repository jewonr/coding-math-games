// 전체 채팅, 방 채팅, 이모티콘. 서버 쪽은 server.js, 이모티콘 목록은 stickers.js
import { STICKERS, EMOJI, COLORS, MAX_TEXT, ALL, ROOM } from './stickers.js';

const stickers = new Map(Object.values(STICKERS).flat().map((s) => [s.id, s]));
const store = {
  get(k) { try { return localStorage.getItem(`chat-${k}`); } catch { return null; } },
  set(k, v) { try { v ? localStorage.setItem(`chat-${k}`, v) : localStorage.removeItem(`chat-${k}`); } catch { /* 기억하지 못해도 채팅은 된다 */ } },
};

// 다른 사람이 쓴 글이 코드로 실행되지 않게 언제나 글자로만 넣는다
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.filter((c) => c != null));
  return el;
}

export async function mount({ slot, Multi }) {
  let key = store.get('key');
  if (!/^[0-9a-f]{32}$/.test(key || '')) {
    key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    store.set('key', key);
  }
  let name = store.get('name') || '';
  let color = COLORS.includes(store.get('color')) ? store.get('color') : COLORS[0];
  let editing = !name;
  let open = false;
  let tab = 'all';
  const sent = [];

  // ---------- 대화 ----------
  function channel() {
    return { room: null, me: null, greeted: null, last: null, unread: 0, count: 0, log: h('div', { className: 'chat-log', role: 'log' }) };
  }
  const channels = { all: channel(), room: channel() };

  function connect(which, id) {
    const ch = channels[which];
    ch.room = Multi.join(id, { name });
    ch.room.onMembers = (members) => {
      ch.count = members.length;
      if (which === 'room') count.textContent = `${ch.count}명`;
      if (ch.greeted === ch.room.myId) return;
      ch.greeted = ch.room.myId; // 처음 들어갔거나 다시 접속했을 때만 지난 대화를 받는다
      ch.room.send({ t: 'hello', key });
    };
    ch.room.onMessage = (data, from) => {
      if (from.id !== 'server') return;
      if (data.t === 'history') {
        ch.me = data.me;
        ch.last = null;
        ch.log.replaceChildren();
        for (const m of data.list) add(ch, m);
        ch.log.scrollTop = ch.log.scrollHeight;
      } else if (data.t === 'say') {
        const stay = data.m.uid !== ch.me && ch.log.scrollHeight - ch.log.scrollTop - ch.log.clientHeight > 80;
        add(ch, data.m);
        if (!stay) ch.log.scrollTop = ch.log.scrollHeight;
        if (data.m.uid !== ch.me && !(open && tab === which && !editing)) { ch.unread += 1; badges(); }
      } else if (data.t === 'slow') say('조금 천천히 보내 주세요');
    };
    ch.room.onError = (text) => { leaveRoom(); roomError.textContent = text; };
  }

  function add(ch, m) {
    const at = new Date(m.at);
    const day = at.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
    if (ch.last?.day !== day) ch.log.append(h('p', { className: 'chat-day' }, day));
    const mine = m.uid === ch.me;
    const first = !mine && (ch.last?.uid !== m.uid || ch.last?.name !== m.name || ch.last?.day !== day);
    ch.last = { uid: m.uid, name: m.name, day };
    const s = m.kind === 'sticker' && stickers.get(m.body);
    const bubble = s
      ? h('div', { className: 'chat-sticker', style: `background:${s.bg};color:${s.color}` }, h('span', {}, s.emoji), s.text)
      : h('div', { className: 'chat-bubble' }, m.body);
    const time = h('time', {}, at.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }));
    ch.log.append(h('div', { className: `chat-row${mine ? ' chat-mine' : ''}${first ? ' chat-first' : ''}` },
      mine ? null : first ? avatar(m.name, m.color) : h('span', { className: 'chat-avatar' }),
      h('div', { className: 'chat-body' }, first ? h('strong', {}, m.name) : null, h('div', { className: 'chat-line' }, bubble, time))));
    while (ch.log.childElementCount > 300) ch.log.firstElementChild.remove();
  }

  function avatar(who, bg) {
    return h('span', { className: 'chat-avatar', style: `background:${COLORS.includes(bg) ? bg : COLORS[0]}`, 'aria-hidden': 'true' }, [...who][0] || '');
  }

  function send(kind, body) {
    const ch = channels[tab];
    if (!ch.room?.myId || ch.greeted !== ch.room.myId) { say('다시 연결 중'); return false; }
    const now = Date.now();
    while (sent.length && now - sent[0] > 5500) sent.shift();
    if (sent.length >= 5) { say('조금 천천히 보내 주세요'); return false; }
    sent.push(now);
    ch.room.send({ t: 'say', kind, body, name, color });
    return true;
  }

  // ---------- 화면 ----------
  const badge = h('span', { className: 'chat-badge', hidden: true });
  const opener = h('button', { type: 'button', className: 'chat-open', 'aria-expanded': 'false', onclick: () => toggle(true) }, '채팅', badge);

  const tabs = Object.fromEntries([['all', '전체'], ['room', '방']].map(([id, text]) =>
    [id, h('button', { type: 'button', onclick: () => { tab = id; editing = !name; show(); } }, text, h('i', { hidden: true }))]));
  const me = h('button', { type: 'button', className: 'chat-me', 'aria-label': '별명 바꾸기', onclick: () => { editing = !editing || !name; show(); } });
  const head = h('div', { className: 'chat-head' }, tabs.all, tabs.room, h('span', { className: 'chat-gap' }), me,
    h('button', { type: 'button', className: 'chat-close', 'aria-label': '채팅 닫기', onclick: () => toggle(false) }, '✕'));

  const nameInput = h('input', { type: 'text', maxLength: 12, required: true, autocomplete: 'off', value: name });
  const profile = h('form', { className: 'chat-form', onsubmit: (e) => {
    e.preventDefault();
    const v = nameInput.value.trim();
    if (!v) return;
    name = v;
    color = profile.elements['chat-color'].value;
    store.set('name', name);
    store.set('color', color);
    editing = false;
    show();
  } },
  h('label', {}, '별명', nameInput),
  h('fieldset', {}, h('legend', {}, '색'), ...COLORS.map((c, i) => h('label', { className: 'chat-color', style: `background:${c}` },
    h('input', { type: 'radio', name: 'chat-color', value: c, checked: c === color, 'aria-label': `색 ${i + 1}` })))),
  h('button', { type: 'submit' }, '확인'));

  const roomInput = h('input', { type: 'text', maxLength: 20, required: true, autocomplete: 'off' });
  const roomError = h('p', { role: 'alert' });
  const roomForm = h('form', { className: 'chat-form', onsubmit: (e) => { e.preventDefault(); enterRoom(roomInput.value); } },
    h('label', {}, '방 이름', roomInput), roomError, h('button', { type: 'submit' }, '들어가기'));
  const roomName = h('strong');
  const count = h('span');
  const roomBar = h('div', { className: 'chat-roombar' }, roomName, count, h('button', { type: 'button', onclick: () => leaveRoom() }, '나가기'));

  const drawerGrid = h('div');
  const drawerTabs = h('div', { className: 'chat-drawer-tabs' }, ...[...Object.keys(STICKERS), '이모지'].map((t) =>
    h('button', { type: 'button', onclick: () => pick(t) }, t)));
  const drawer = h('div', { className: 'chat-drawer', hidden: true }, drawerTabs, drawerGrid);
  function pick(t) {
    for (const b of drawerTabs.children) b.setAttribute('aria-pressed', String(b.textContent === t));
    drawerGrid.className = STICKERS[t] ? 'chat-stickers' : 'chat-emoji';
    drawerGrid.replaceChildren(...(STICKERS[t]
      ? STICKERS[t].map((s) => h('button', { type: 'button', style: `background:${s.bg};color:${s.color}`, onclick: () => { if (send('sticker', s.id)) showDrawer(false); } }, h('span', {}, s.emoji), s.text))
      : EMOJI.map((x) => h('button', { type: 'button', onclick: () => { input.setRangeText(x, input.selectionStart, input.selectionEnd, 'end'); grow(); } }, x))));
  }
  function showDrawer(on) { drawer.hidden = !on; drawerButton.setAttribute('aria-expanded', String(on)); }

  const drawerButton = h('button', { type: 'button', className: 'chat-smile', 'aria-label': '이모티콘', 'aria-expanded': 'false', onclick: () => showDrawer(drawer.hidden) }, '☺');
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 110)}px`; };
  const input = h('textarea', { rows: 1, maxLength: MAX_TEXT, 'aria-label': '메시지', oninput: grow, onkeydown: (e) => {
    // 한글을 조합하는 중의 Enter는 보내기가 아니다
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    writer.requestSubmit();
  } });
  const writer = h('form', { className: 'chat-write', onsubmit: (e) => {
    e.preventDefault();
    if (!input.value.trim() || !send('text', input.value)) return;
    input.value = '';
    grow();
  } }, drawerButton, input, h('button', { type: 'submit', className: 'chat-send' }, '전송'));

  const notice = h('p', { className: 'chat-notice', role: 'status' });
  let noticeTimer;
  function say(text) {
    notice.textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.textContent = ''; }, 2500);
  }

  const panel = h('section', { className: 'chat-panel', 'aria-label': '채팅', hidden: true, onkeydown: (e) => { if (e.key === 'Escape') toggle(false); } },
    head, profile, roomForm, roomBar, channels.all.log, channels.room.log, notice, drawer, writer);

  function badges() {
    const total = channels.all.unread + channels.room.unread;
    badge.hidden = !total;
    badge.textContent = total > 99 ? '99+' : total;
    for (const id of ['all', 'room']) tabs[id].lastElementChild.hidden = !channels[id].unread;
  }

  function show() {
    const inRoom = tab === 'all' || channels.room.room;
    for (const id of ['all', 'room']) {
      tabs[id].setAttribute('aria-pressed', String(tab === id));
      channels[id].log.hidden = editing || tab !== id || !inRoom;
    }
    me.hidden = !name;
    me.replaceChildren(avatar(name, color));
    profile.hidden = !editing;
    roomForm.hidden = editing || inRoom;
    roomBar.hidden = editing || tab !== 'room' || !inRoom;
    writer.hidden = editing || !inRoom;
    if (writer.hidden) showDrawer(false);
    if (open && !editing && inRoom) {
      channels[tab].unread = 0;
      channels[tab].log.scrollTop = channels[tab].log.scrollHeight;
    }
    badges();
    if (open) (editing ? nameInput : inRoom ? input : roomInput).focus();
  }

  function toggle(on) {
    open = on;
    panel.hidden = !on;
    opener.hidden = on;
    opener.setAttribute('aria-expanded', String(on));
    show();
    if (!on) opener.focus();
  }

  function enterRoom(value) {
    const id = value.trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 20);
    roomError.textContent = id ? '' : '글자나 숫자로 적어 주세요';
    if (!id) return;
    roomName.textContent = id;
    count.textContent = '';
    connect('room', ROOM + id);
    store.set('room', id);
    show();
  }
  function leaveRoom() {
    const ch = channels.room;
    ch.room?.leave();
    Object.assign(ch, { room: null, greeted: null, last: null, unread: 0 });
    ch.log.replaceChildren();
    store.set('room', '');
    roomInput.value = '';
    show();
  }

  // 모양이 적용된 뒤에 보여 준다
  await new Promise((done) => slot.append(h('link', { rel: 'stylesheet', href: '/features/chat/feature.css', onload: done, onerror: done })));
  pick(Object.keys(STICKERS)[0]);
  slot.append(opener, panel);
  connect('all', ALL);
  if (store.get('room')) enterRoom(store.get('room'));
  show();
}
