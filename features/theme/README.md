# 배경색

사이트 배경색을 바꾸는 기능

## 할 일
- 색을 고르면 바로 바뀐다. `document.documentElement.style.setProperty('--bg', 색)`처럼 `public/style.css`의 색 변수를 바꾼다.
- 고른 색을 기억한다. (`localStorage`)
- 어떤 배경에서도 글자가 잘 보여야 한다.

## 파일
- `feature.js`: 화면. `mount({ slot, getGames, showGames, getLinks, showLinks, reloadGames, Multi })`에서 `slot` 안만 채운다.
- `server.js`: 필요 없음
