// 사이트의 공통 뼈대. 기능은 여기에 직접 쓰지 않고 features/ 폴더에 만든다.
const FEATURES = ['theme', 'admin', 'filter', 'chat'];

const $ = (id) => document.getElementById(id);
const Multi = window.Multi; // 실시간 접속 (multi.js)
Multi.onOnline = (count) => { $('online').textContent = `${count}명 접속 중`; };
Multi.onStatus = (connected) => { if (!connected) $('online').textContent = '다시 연결 중'; };

let games = [];
let shown = []; // 지금 화면에 보이는 게임
let links = []; // 포트폴리오 { title, url }

function card(tag, no, title, detail) {
  const el = document.createElement(tag);
  el.className = 'card';
  const num = document.createElement('span');
  num.className = 'no';
  num.textContent = String(no).padStart(2, '0');
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = title;
  if (detail) {
    const small = document.createElement('small');
    small.textContent = detail;
    name.append(small);
  }
  el.append(num, name);
  const li = document.createElement('li');
  li.append(el);
  return { li, el };
}

function showGames(list) {
  shown = list;
  $('games').replaceChildren(...list.map((g, i) => {
    const detail = [g.author, g.genre, g.play === 'multi' ? '멀티' : '싱글', g.dimension, `${g.plays}회`].join(' · ');
    const { li, el } = card('button', i + 1, g.title, detail);
    el.type = 'button';
    el.addEventListener('click', () => openGame(g));
    return li;
  }));
  $('games-empty').hidden = list.length > 0;
}

function openGame(game) {
  $('player-title').textContent = game.title;
  $('player-frame').src = game.url;
  $('player').showModal();
  $('player-frame').focus();
  const path = game.id.split('/').map(encodeURIComponent).join('/');
  fetch(`/api/play/${path}`, { method: 'POST' }).catch(() => {}); // 횟수를 못 세도 게임은 된다
}
$('player-close').addEventListener('click', () => $('player').close());
$('player').addEventListener('close', () => {
  $('player-frame').src = 'about:blank';
  // 분류로 고른 목록은 그대로 두고 횟수만 새로 읽는다
  getJson('/api/games').then((list) => {
    const now = new Map(list.map((g) => [g.id, g.plays]));
    for (const g of games) g.plays = now.get(g.id) ?? g.plays;
    showGames(shown);
  }).catch(console.error);
});

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

async function loadGames() {
  games = await getJson('/api/games');
  showGames(games);
}

// 포트폴리오에서 고른 것만 보여 주기. detail이 있으면 제목 아래에 적는다
function showLinks(list) {
  $('portfolio').replaceChildren(...list.map((p, i) => {
    const { li, el } = card('a', i + 1, p.title, p.detail);
    el.href = p.url;
    el.target = '_blank';
    el.rel = 'noopener';
    return li;
  }));
  $('portfolio').closest('section').hidden = !list.length;
}

async function loadPortfolio() {
  links = await getJson('/portfolio.json');
  showLinks(links);
}

await Promise.all([
  loadGames().catch((e) => { console.error(e); $('games-empty').hidden = false; $('games-empty').textContent = '불러오지 못했습니다'; }),
  loadPortfolio().catch(console.error),
]);

// 기능 하나가 고장 나도 나머지는 그대로 동작하게 따로따로 불러온다
for (const name of FEATURES) {
  try {
    const { mount } = await import(`/features/${name}/feature.js`);
    await mount({
      slot: $(`slot-${name}`),   // 이 기능이 써도 되는 자리
      getGames: () => [...games], // 전체 게임 목록
      showGames,                  // 고른 게임만 화면에 보여 주기
      getLinks: () => [...links], // 포트폴리오 전체
      showLinks,                  // 고른 포트폴리오만 보여 주기
      reloadGames: loadGames,     // 게임이 추가된 뒤 목록 다시 읽기
      Multi,                      // 실시간 접속과 방 (public/multi.js)
    });
  } catch (e) {
    console.error(`기능을 불러오지 못함: ${name}`, e);
  }
}
