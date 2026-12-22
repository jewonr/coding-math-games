# 관리자

관리자 로그인과 게임 폴더 업로드/업데이트

## 할 일
- 관리자만 로그인해서 게임 폴더를 올리고 업데이트한다.
- 자기 이름의 폴더(`games/자기이름/`)만 바꿀 수 있다.
- 올린 뒤 `reloadGames()`를 부르면 목록에 나타난다.

## 꼭 지킬 것
- **아이디와 비밀번호를 코드나 이 폴더에 적지 않는다.** 서버 설정(환경 변수)이나 데이터베이스에 암호화(해시)해서 넣는다.
- 로그인 확인은 화면이 아니라 서버(`server.js`)에서 한다.
- 보안이 중요해서 선생님과 함께 만든다.

## 파일
- `feature.js`: 화면. `mount({ slot, getGames, showGames, reloadGames, Multi })`에서 `slot` 안만 채운다.
- `server.js`: 필요함: `/api/admin/...`. `handle(req, res, url, { db, realtime, sendJson })`
- Render의 파일은 다시 배포하면 사라진다. 올린 게임은 폴더가 아니라 데이터베이스에 저장해야 한다.
