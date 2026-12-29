// 로그인, 로그아웃, 계정 만들기(선생님이 허락해야 올릴 수 있음), 게임 올리기, 학생 계정 관리(선생님만). 확인은 모두 server.js가 한다.
import { uploadForm } from './upload.js';

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.filter((c) => c != null));
  return el;
}

async function call(path, data) {
  try {
    const res = await fetch(`/api/admin/${path}`, data && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { error: '연결하지 못했습니다' };
  }
}

export async function mount({ slot, getGames, reloadGames }) {
  let user = null;
  let joining = false; // 계정 만들기 화면인지
  const field = (text, name, props = {}) => h('label', {}, text, h('input', { name, required: true, maxLength: 40, autocomplete: 'off', ...props }));
  const values = (form) => Object.fromEntries(new FormData(form));

  // 보내는 동안 두 번 누르지 못하게 하고, 틀린 이유를 보여 준다
  function form(button, path, done, ...fields) {
    const error = h('p', { role: 'alert' });
    const submit = h('button', { type: 'submit' }, button);
    const el = h('form', { onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      const result = await call(path, values(el));
      submit.disabled = false;
      if (result.error) error.textContent = result.error;
      else { el.reset(); done(result); }
    } }, ...fields, error, submit);
    return el;
  }

  const opener = h('button', { type: 'button', className: 'admin-open', onclick: async () => {
    joining = false;
    edit(null);
    show();
    dialog.showModal();
    if (user?.role === 'pending') { user = (await call('me')).user ?? null; show(); } // 그 사이 허락됐는지
    if (user?.role === 'teacher') list(await call('accounts'));
  } });
  const title = h('h2', { id: 'admin-title' });
  const login = form('로그인', 'login', (r) => { user = r.user; dialog.close(); show(); },
    field('아이디', 'id', { autocomplete: 'username' }),
    field('비밀번호', 'password', { type: 'password', maxLength: 100, autocomplete: 'current-password' }));
  const join = form('계정 만들기', 'signup', (r) => { user = r.user; show(); },
    field('아이디', 'id', { minLength: 2, maxLength: 20, autocomplete: 'username' }),
    field('이름', 'name', { maxLength: 12 }),
    field('비밀번호 (8자 이상)', 'password', { type: 'password', minLength: 8, maxLength: 100, autocomplete: 'new-password' }),
    field('비밀번호 한 번 더', 'again', { type: 'password', maxLength: 100, autocomplete: 'new-password' }));
  const { password: first, again } = join.elements;
  const compare = () => again.setCustomValidity(again.value === first.value ? '' : '비밀번호가 다릅니다');
  first.addEventListener('input', compare);
  again.addEventListener('input', compare);
  const swap = h('button', { type: 'button', className: 'admin-plain', onclick: () => { joining = !joining; show(); } });
  const waiting = h('p', {}, '선생님의 허락을 기다리는 중');

  const logout = h('button', { type: 'button', className: 'admin-plain', onclick: async () => {
    const r = await call('logout', {});
    if (r.error) return;
    user = null;
    upload.reset();
    dialog.close();
    show();
  } }, '로그아웃');

  const upload = uploadForm({
    h, field, call,
    done: async () => {
      await reloadGames().catch(console.error);
      document.dispatchEvent(new Event('codingmath:games-updated')); // 분류가 고른 조건을 다시 적용한다
    },
    expired: () => { user = null; upload.reset(); show(); },
  });

  const accounts = h('ul', { className: 'admin-list' });
  const add = form('저장', 'accounts', (r) => { edit(null); list(r); },
    field('아이디', 'id'), field('이름', 'name', { maxLength: 12 }), field('폴더', 'folder', { maxLength: 20 }),
    field('비밀번호 (8자 이상)', 'password', { type: 'password', minLength: 8, maxLength: 100, autocomplete: 'new-password' }));
  // 직접 만들거나 수정할 때만 칸을 펼친다. 허락할 때는 필요 없다
  const adding = h('button', { type: 'button', className: 'admin-plain', onclick: () => edit(add.hidden ? {} : null) });
  function edit(a) {
    add.reset();
    add.hidden = !a;
    adding.textContent = a ? '취소' : '직접 만들기';
    if (!a) return;
    for (const k of ['id', 'name', 'folder']) add.elements[k].value = a[k] ?? '';
    add.elements[a.id ? 'password' : 'id'].focus();
  }
  edit(null);
  const manage = h('div', { className: 'admin-manage' }, h('h3', {}, '학생 계정'), accounts, adding, add);
  // 허락하면 이름과 같은 폴더를 쓴다. 폴더를 바꾸려면 고쳐서 누른다
  const approve = (a) => h('button', { type: 'button', className: 'admin-plain admin-approve', onclick: async () => {
    const folder = prompt(`${a.name} (${a.id})의 게임 폴더`, a.name);
    if (folder === null) return;
    const r = await call('approve', { id: a.id, folder });
    if (r.error) alert(r.error); else list(r);
  } }, '허락');
  function list(r) {
    if (r.accounts) upload.setFolders([user.folder, ...r.accounts.map((a) => a.folder).filter(Boolean), ...getGames().map((g) => g.id.split('/')[0].normalize('NFC'))]);
    if (r.error) return accounts.replaceChildren(h('li', {}, r.error));
    accounts.replaceChildren(...r.accounts.map((a) => h('li', {},
      h('span', {}, a.name, h('small', {}, a.role === 'pending' ? a.id : `${a.id} · ${a.folder}`)),
      a.role === 'pending' ? approve(a) : h('button', { type: 'button', className: 'admin-plain', onclick: () => edit(a) }, '수정'),
      h('button', { type: 'button', className: 'admin-plain', onclick: async () => {
        if (confirm(`${a.name} 계정을 지울까요?`)) list(await call('remove', { id: a.id }));
      } }, '삭제'))));
  }

  const dialog = h('dialog', { className: 'admin-dialog', 'aria-labelledby': 'admin-title' },
    h('div', { className: 'admin-head' }, title, h('button', { type: 'button', className: 'admin-plain', onclick: () => dialog.close() }, '닫기')),
    login, join, swap, waiting, upload.el, manage, logout);

  function show() {
    opener.textContent = user ? user.name : '로그인';
    title.textContent = user ? user.name : joining ? '계정 만들기' : '로그인';
    login.hidden = Boolean(user) || joining;
    join.hidden = Boolean(user) || !joining;
    swap.hidden = Boolean(user);
    swap.textContent = joining ? '로그인' : '계정 만들기';
    waiting.hidden = user?.role !== 'pending';
    upload.el.hidden = !['admin', 'teacher'].includes(user?.role);
    if (user?.role === 'admin') upload.setFolders([user.folder]);
    logout.hidden = !user;
    manage.hidden = user?.role !== 'teacher';
  }

  user = (await call('me')).user || null;
  await new Promise((done) => slot.append(h('link', { rel: 'stylesheet', href: '/features/admin/feature.css', onload: done, onerror: done })));
  show();
  slot.append(opener, dialog);
}
