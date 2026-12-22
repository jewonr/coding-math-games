// 여러 명이 함께 쓰는 게임과 기능을 위한 도구. 게임에서는 <script src="/multi.js"></script>로 부른다.
//
//   const room = Multi.join('게임이름/방이름', { name: '별명' });
//   room.onMembers = (members, hostId) => { ... };   // 들어오거나 나갈 때 [{ id, name }]
//   room.onMessage = (data, from) => { ... };        // 다른 사람이 보낸 것. from = { id, name }
//   room.onError   = (글) => { ... };                // 방이 가득 찼을 때 등
//   room.send({ x: 1, y: 2 });                       // 나를 뺀 방의 모두에게
//   room.leave();
//   room.myId                                        // 내 번호. 다시 접속하면 바뀐다
//   Multi.onOnline = (count) => { ... };             // 사이트 전체 접속자 수
//   Multi.onStatus = (connected) => { ... };         // 연결됨/끊김
(() => {
  const rooms = new Map();
  let ws = null;
  let myId = null;
  let wait = 1000;

  const raw = (msg) => { if (ws && ws.readyState === 1 && myId) ws.send(JSON.stringify(msg)); };

  function connect() {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'welcome') {
        myId = m.id;
        wait = 1000;
        for (const r of rooms.values()) raw({ type: 'join', room: r.id, name: r.name }); // 다시 접속하면 방에도 다시 들어간다
        Multi.onStatus?.(true);
        return;
      }
      if (m.type === 'online') return Multi.onOnline?.(m.count);
      const room = rooms.get(m.room);
      if (!room) return;
      if (m.type === 'members') { room.members = m.members; room.host = m.host; room.onMembers?.(m.members, m.host); }
      if (m.type === 'message') room.onMessage?.(m.data, { id: m.from, name: m.name });
      if (m.type === 'error') room.onError?.(m.error);
    };
    ws.onclose = () => {
      myId = null;
      Multi.onStatus?.(false);
      setTimeout(connect, wait * (0.7 + Math.random() * 0.6)); // 모두가 한꺼번에 다시 접속하지 않게 조금씩 다르게
      wait = Math.min(wait * 2, 15000);
    };
  }

  window.Multi = {
    onOnline: null,
    onStatus: null,
    join(id, { name = '' } = {}) {
      const room = {
        id, name, members: [], host: null,
        onMembers: null, onMessage: null, onError: null,
        get myId() { return myId; },
        send(data) { raw({ type: 'send', room: id, data }); },
        leave() { rooms.delete(id); raw({ type: 'leave', room: id }); },
      };
      rooms.set(id, room);
      raw({ type: 'join', room: id, name });
      return room;
    },
  };
  connect();
})();
