# 게임 분류

제작자, 싱글/멀티, 장르, 2D/3D, 검색어로 게임 골라 보기

- 폴더 게임과 포트폴리오(`public/portfolio.json`)를 함께 거른다. 여러 조건을 함께 고를 수 있고 한 번에 초기화한다.
- 폴더 게임의 분류는 각 게임의 `game.json`에서 읽는다.
- 포트폴리오의 분류는 `portfolio-meta.json`에 주소별로 적는다. **처음 값은 제목을 보고 짐작한 것**이라 실제 게임을 보고 고친다. 모르면 `미확인`으로 둔다. 만든 사람은 `"author"`로 더할 수 있다.

## 파일
- `feature.js`, `feature.css`: 화면
- `portfolio-meta.json`: 포트폴리오 분류
- `server.js`: 필요 없음
