# 채팅

전체 채팅, 방 채팅, 이모티콘

## 할 일
- 전체 채팅과 방 채팅을 나눈다.
- 이모티콘을 골라 보낼 수 있다.
- 다른 사람이 쓴 글은 `innerHTML`이 아니라 `textContent`로 보여 준다. (나쁜 코드 실행 방지)
- 글자 수와 보내는 속도를 제한한다.

## 파일
- `feature.js`: 화면. `mount({ slot, getGames, showGames, reloadGames, Multi })`에서 `slot` 안만 채운다.
- `server.js`: 필요함: `/api/chat/...`

## 쓸 수 있는 도구
- 실시간으로 주고받기: `Multi.join('채팅/전체', { name })`, `Multi.join('채팅/방이름', { name })` (설명은 `public/multi.js`)
- 지난 대화 저장: `server.js`의 `handle(req, res, url, { db, realtime, sendJson })`에서 `db.query`. 저장한 뒤 `realtime.broadcast(방, 내용)`으로 알린다.
