// 게임 올리기 화면. 폴더 권한과 파일 검사는 server.js가 다시 한다.
const MAX_BYTES = 30 * 1024 * 1024;
const MAX_FILES = 500;

async function encode(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 16384) text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(text);
}

// 고른 파일 → { name, files: [{ file, path }], info }. 쓸 수 없으면 이유를 던진다
export async function readChoice(chosen, isFolder) {
  let files;
  let name;
  if (isFolder) {
    name = chosen[0].webkitRelativePath.split('/')[0];
    files = chosen.map((file) => ({ file, path: file.webkitRelativePath.slice(name.length + 1) }))
      .filter(({ path }) => !path.split('/').some((part) => part.startsWith('.'))); // .DS_Store 같은 숨김 파일은 뺀다
  } else {
    if (!/\.html?$/i.test(chosen[0].name)) throw new Error('HTML 파일을 골라 주세요');
    name = chosen[0].name.replace(/\.html?$/i, '');
    files = [{ file: chosen[0], path: 'index.html' }];
  }
  if (!files.some((f) => f.path === 'index.html')) throw new Error('폴더 안에 index.html이 없습니다');
  if (files.length > MAX_FILES) throw new Error(`파일은 ${MAX_FILES}개까지 올릴 수 있습니다`);
  if (files.reduce((sum, f) => sum + f.file.size, 0) > MAX_BYTES) throw new Error('30MB까지 올릴 수 있습니다');
  let info = {};
  const meta = files.find((f) => f.path === 'game.json')?.file;
  if (meta) {
    try { info = JSON.parse(await meta.text()); } catch { throw new Error('game.json을 읽을 수 없습니다'); }
    if (!info || typeof info !== 'object') info = {};
  }
  return { name: name.normalize('NFC'), files, info };
}

export function uploadForm({ h, field, call, done, expired }) {
  let choice = null;
  let turn = 0;
  const single = h('input', { type: 'file', accept: '.html,.htm,text/html' });
  const folder = h('input', { type: 'file', multiple: true });
  folder.webkitdirectory = true;
  const pick = (text, input) => h('label', { className: 'admin-pick' }, text, input);
  const chosen = h('p', { className: 'admin-chosen' });
  const select = (name, options) => h('select', { name }, ...options.map(([v, t]) => new Option(t, v)));
  const target = h('select', { name: 'folder' });
  const targetField = h('label', {}, '올릴 폴더', target);
  const play = select('play', [['single', '싱글'], ['multi', '멀티']]);
  const dimension = select('dimension', [['2D', '2D'], ['3D', '3D']]);
  const replace = h('input', { type: 'checkbox', name: 'replace' });
  const status = h('p', { role: 'status', className: 'admin-status' });
  const submit = h('button', { type: 'submit' }, '올리기');
  const details = h('div', { className: 'admin-details', hidden: true },
    targetField,
    field('게임 폴더 이름', 'name', { maxLength: 60 }),
    field('제목', 'title', { maxLength: 60 }),
    field('장르', 'genre', { maxLength: 20 }),
    h('div', { className: 'admin-two' }, h('label', {}, '방식', play), h('label', {}, '2D/3D', dimension)),
    field('설명', 'description', { maxLength: 200, required: false }),
    h('label', { className: 'admin-check' }, replace, '이미 있으면 바꾸기'),
    submit);

  function say(text, bad = false) {
    status.textContent = text;
    status.classList.toggle('admin-bad', bad);
  }
  function clear() {
    choice = null;
    el.reset();
    chosen.textContent = '';
    details.hidden = true;
  }

  async function choose(input) {
    const list = [...input.files];
    if (!list.length) return;
    const mine = ++turn;
    clearOther(input);
    say('');
    try {
      const next = await readChoice(list, input === folder);
      if (mine !== turn) return;
      choice = next;
      const f = el.elements;
      const text = (v, or = '') => (v == null ? or : String(v));
      f.name.value = next.name;
      f.title.value = text(next.info.title, next.name);
      f.genre.value = text(next.info.genre);
      f.description.value = text(next.info.description);
      play.value = next.info.play === 'multi' ? 'multi' : 'single';
      dimension.value = next.info.dimension === '3D' ? '3D' : '2D';
      replace.checked = false;
      const size = next.files.reduce((sum, x) => sum + x.file.size, 0) / 1024 / 1024;
      chosen.textContent = `${list[0].webkitRelativePath.split('/')[0] || list[0].name} · 파일 ${next.files.length}개 · ${size.toFixed(1)}MB`;
      details.hidden = false;
    } catch (e) {
      if (mine !== turn) return;
      clear();
      say(e.message, true);
    }
  }
  const clearOther = (input) => { (input === folder ? single : folder).value = ''; };
  single.addEventListener('change', () => choose(single));
  folder.addEventListener('change', () => choose(folder));

  const el = h('form', { className: 'admin-upload', onsubmit: async (e) => {
    e.preventDefault();
    if (!choice || submit.disabled) return;
    const { folder: to, name, title, genre, description } = Object.fromEntries(new FormData(el));
    const files = choice.files;
    const body = { folder: to, name, replace: replace.checked, info: { title, genre, description, play: play.value, dimension: dimension.value }, files: [] };
    for (const x of el.elements) x.disabled = true;
    say('올리는 중');
    let result;
    try {
      // 하나씩 바꿔서 큰 파일 여러 개가 한꺼번에 메모리에 올라가지 않게 한다
      for (const { file, path } of files) body.files.push({ path, data: await encode(file) });
      result = await call('upload', body);
    } catch {
      result = { error: '파일을 읽지 못했습니다. 다시 골라 주세요' };
    }
    for (const x of el.elements) x.disabled = false;
    if (result.error) {
      if (result.login) return expired();
      say(result.error, true);
      if (result.exists) replace.focus();
      return;
    }
    clear();
    say(result.updated ? `${title} 바꿈` : `${title} 올림`);
    await done();
  } }, h('div', { className: 'admin-two' }, pick('HTML 파일', single), pick('게임 폴더', folder)), chosen, details, status);

  return {
    el,
    // 올릴 수 있는 폴더. 하나뿐이면 고르는 칸을 숨긴다
    setFolders(list) {
      const before = target.value;
      target.replaceChildren(...[...new Set(list)].map((f) => new Option(f, f)));
      if (list.includes(before)) target.value = before;
      targetField.hidden = target.options.length < 2;
    },
    reset() { clear(); say(''); target.replaceChildren(); },
  };
}
