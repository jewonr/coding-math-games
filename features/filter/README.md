# 게임 분류

제작자, 멀티/싱글, 장르, 2D/3D로 게임 골라 보기

## 할 일
- `getGames()`로 전체 게임을 받고, 고른 게임만 `showGames(목록)`으로 보여 준다.
- 게임마다 `author`, `play`(`single`/`multi`), `genre`, `dimension`(`2D`/`3D`) 값이 있다.
- 여러 조건을 함께 고를 수 있고, 한 번에 초기화할 수 있다.

## 파일
- `feature.js`: 화면. `mount({ slot, getGames, showGames, reloadGames, Multi })`에서 `slot` 안만 채운다.
- `server.js`: 필요 없음
