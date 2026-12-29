// 관리자 로그인, 로그아웃, 게임 올리기, 학생 계정 관리(선생님만). 확인은 모두 server.js가 한다.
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
    show();
    dialog.showModal();
    if (user?.role === 'teacher') list(await call('accounts'));
  } });
  const title = h('h2', { id: 'admin-title' });
  const login = form('로그인', 'login', (r) => { user = r.user; dialog.close(); show(); },
    field('아이디', 'id', { autocomplete: 'username' }),
    field('비밀번호', 'password', { type: 'password', maxLength: 100, autocomplete: 'current-password' }));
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
  const add = form('저장', 'accounts', (r) => list(r),
    field('아이디', 'id'), field('이름', 'name', { maxLength: 12 }), field('폴더', 'folder', { maxLength: 20 }),
    field('비밀번호 (8자 이상)', 'password', { type: 'password', minLength: 8, maxLength: 100, autocomplete: 'new-password' }));
  const manage = h('div', { className: 'admin-manage' }, h('h3', {}, '학생 계정'), accounts, add);
  function list(r) {
    if (r.accounts) upload.setFolders([user.folder, ...r.accounts.map((a) => a.folder), ...getGames().map((g) => g.id.split('/')[0].normalize('NFC'))]);
    if (r.error) return accounts.replaceChildren(h('li', {}, r.error));
    accounts.replaceChildren(...r.accounts.map((a) => h('li', {},
      h('span', {}, a.name, h('small', {}, `${a.id} · ${a.folder}`)),
      h('button', { type: 'button', className: 'admin-plain', onclick: () => {
        for (const k of ['id', 'name', 'folder']) add.elements[k].value = a[k];
        add.elements.password.focus();
      } }, '수정'),
      h('button', { type: 'button', className: 'admin-plain', onclick: async () => {
        if (confirm(`${a.name} 계정을 지울까요?`)) list(await call('remove', { id: a.id }));
      } }, '삭제'))));
  }

  const dialog = h('dialog', { className: 'admin-dialog', 'aria-labelledby': 'admin-title' },
    h('div', { className: 'admin-head' }, title, h('button', { type: 'button', className: 'admin-plain', onclick: () => dialog.close() }, '닫기')),
    login, upload.el, manage, logout);

  function show() {
    opener.textContent = user ? user.name : '로그인';
    title.textContent = user ? user.name : '로그인';
    login.hidden = Boolean(user);
    upload.el.hidden = !user;
    if (user?.role === 'admin') upload.setFolders([user.folder]);
    logout.hidden = !user;
    manage.hidden = user?.role !== 'teacher';
  }

  user = (await call('me')).user || null;
  await new Promise((done) => slot.append(h('link', { rel: 'stylesheet', href: '/features/admin/feature.css', onload: done, onerror: done })));
  show();
  slot.append(opener, dialog);
}
