// 게임 분류: 폴더 게임과 포트폴리오를 함께 검색하고 제작자, 방식, 장르, 2D/3D로 골라 본다.
const UNKNOWN = '미확인';
const labels = { single: '싱글', multi: '멀티' };
const categories = [['author', '제작자'], ['play', '방식'], ['genre', '장르'], ['dimension', '2D/3D']];
const label = (value) => labels[value] || value;

// info: { author, play, genre, dimension } 모르는 값은 '미확인'
function describe(item) {
  return {
    author: String(item.author || UNKNOWN),
    play: labels[item.play] ? item.play : UNKNOWN,
    genre: String(item.genre || UNKNOWN),
    dimension: ['2D', '3D'].includes(item.dimension) ? item.dimension : UNKNOWN,
  };
}

// entries: [{ item, info }]. 고른 조건에 모두 맞고, 검색한 낱말이 모두 들어 있는 것만
export function filterGames(entries, chosen = {}, query = '') {
  const words = String(query).normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(({ item, info }) => {
    const text = [item.title, ...Object.values(info).map(label)].join(' ').toLowerCase();
    return categories.every(([key]) => !chosen[key] || info[key] === chosen[key]) && words.every((w) => text.includes(w));
  });
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export async function mount({ slot, getGames, showGames, getLinks, showLinks }) {
  // 링크 게임의 분류는 따로 적어 둔다. 읽지 못해도 검색은 된다
  const meta = await fetch('/features/filter/portfolio-meta.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const entries = () => [
    ...getGames().map((item) => ({ item, info: describe(item) })),
    ...getLinks().map((item) => ({ item, link: true, info: describe({ ...item, ...meta[item.url] }) })),
  ];

  const search = el('input', { type: 'search', placeholder: '검색', ariaLabel: '게임 검색' });
  const selects = categories.map(([key, name]) => el('select', { name: `filter-${key}`, ariaLabel: name }));
  const reset = el('button', { type: 'button' }, '초기화');
  const count = el('span', { className: 'filter-count', role: 'status' });

  function options(all) {
    categories.forEach(([key, name], i) => {
      const before = selects[i].value;
      const values = [...new Set(all.map(({ info }) => info[key]))]
        .sort((a, b) => (a === UNKNOWN) - (b === UNKNOWN) || label(a).localeCompare(label(b), 'ko'));
      selects[i].replaceChildren(new Option(name, ''), ...values.map((v) => new Option(label(v), v)));
      selects[i].value = values.includes(before) ? before : '';
    });
  }

  function apply() {
    const all = entries();
    options(all);
    const chosen = Object.fromEntries(categories.map(([key], i) => [key, selects[i].value]));
    const found = filterGames(all, chosen, search.value);
    showGames(found.filter((e) => !e.link).map((e) => e.item));
    showLinks(found.filter((e) => e.link).map(({ item, info }) => ({
      ...item,
      detail: [info.author, info.genre, info.play, info.dimension].filter((v) => v !== UNKNOWN).map(label).join(' · '),
    })));
    const active = Boolean(search.value.trim()) || selects.some((s) => s.value);
    reset.hidden = !active;
    count.textContent = active ? `${found.length}개` : '';
    for (const s of selects) s.classList.toggle('filter-on', Boolean(s.value));
  }

  search.addEventListener('input', apply);
  for (const s of selects) s.addEventListener('change', apply);
  reset.addEventListener('click', () => {
    search.value = '';
    for (const s of selects) s.value = '';
    apply();
    search.focus();
  });

  document.addEventListener('codingmath:games-updated', apply); // 게임을 올린 뒤에도 고른 조건을 그대로 쓴다

  const link = el('link', { rel: 'stylesheet', href: '/features/filter/feature.css' });
  await new Promise((done) => { link.onload = done; link.onerror = done; slot.append(link); });
  slot.append(el('div', { className: 'filter-bar' }, search, ...selects, reset, count));
  apply();
}
