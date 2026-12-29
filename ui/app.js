'use strict';

(() => {

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const api = window.api;

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */
async function call(promise) {
  const r = await promise;
  if (!r || r.ok === false) {
    const code = (r && r.error) || 'ERROR';
    throw new Error(code);
  }
  return r.data;
}

const ERR_TEXT = {
  PASSWORD_INVALID: '主密码不正确，请重试',
  PASSWORD_TOO_SHORT: '主密码至少需要 6 个字符',
  VAULT_EXISTS: '保险库已存在',
  VAULT_LOCKED: '保险库已锁定，请重新解锁',
  VAULT_NOT_FOUND: '未找到保险库文件',
  VAULT_CORRUPT: '保险库文件已损坏或格式不正确',
  VAULT_UNSUPPORTED: '保险库版本暂不支持，请升级密匣',
  BACKUP_INVALID: '备份文件无效或已损坏',
  BACKUP_UNSUPPORTED: '备份文件版本或加密参数不受支持',
  EXPORT_SAME_FILE: '不能导出并覆盖当前保险库文件',
  IMPORT_SAME_FILE: '不能导入当前保险库文件本身',
  INVALID_URL: '网址格式不正确'
};

function errText(e) {
  return ERR_TEXT[e.message] || '操作失败：' + (e.message || '未知错误');
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function domainOf(url) {
  if (!url) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return String(url).replace(/^https?:\/\//i, '').split('/')[0];
  }
}

function normalizeUrl(u) {
  const t = String(u || '').trim();
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  // 拒绝本地文件、浏览器内部页和脚本协议；允许 localhost:8080 / IP:端口 等内网写法
  if (/^(file|ftp|chrome|edge|about|javascript|data|vbscript|view-source):/i.test(t)) return '';
  return 'https://' + t.replace(/^\/+/, '');
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  if (min < 60 * 24) return `${Math.floor(min / 60)} 小时前`;
  if (min < 60 * 24 * 30) return `${Math.floor(min / 1440)} 天前`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const AVATAR_GRADIENTS = [
  ['#6a9bff', '#3f6ce0'], ['#4fd1a5', '#2f9e7c'], ['#ffb86b', '#e08a3c'],
  ['#c084fc', '#8655d8'], ['#ff8fa3', '#d95c76'], ['#67e8f9', '#2b9fb8'],
  ['#f7d774', '#cf9f31'], ['#9aa7ff', '#5f6fd8']
];
function avatarStyle(text) {
  let h = 0;
  for (const ch of String(text || '#')) h = (h * 31 + ch.codePointAt(0)) % 9973;
  const [a, b] = AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
  return `background:linear-gradient(145deg,${a},${b})`;
}

function toast(msg, type = 'ok', ttl = 2200) {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.innerHTML = `<span class="dot"></span><span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .2s, transform .2s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 220);
  }, ttl);
}

/* ------------------------------------------------------------------ */
/* 状态                                                                */
/* ------------------------------------------------------------------ */
const S = {
  entries: [],
  filter: { type: 'all', value: '' },
  query: '',
  selectedId: null,
  revealed: false,
  editingId: null,
  ctxTargetId: null,
  settings: null,
  meta: { version: '1.0.0', dataDir: '' },
  gateMode: 'lock'
};

/* ------------------------------------------------------------------ */
/* 入口（设置 / 解锁）                                                  */
/* ------------------------------------------------------------------ */
async function boot() {
  try {
    const st = await call(api.status());
    S.meta = { version: st.version, dataDir: st.dataDir };
    $('#verText').textContent = 'v' + st.version;
    $('#dataDirText').textContent = st.dataDir;
    if (!st.exists) {
      S.gateMode = 'setup';
      $('#gateTitle').textContent = '创建你的保险库';
      $('#gateDesc').innerHTML = '设置一个主密码，用它加密保存在本机的全部账号。<br/>主密码不会上传，遗忘后无法找回。';
      $('#gateConfirmWrap').hidden = false;
      $('#gateSubmit').textContent = '创建保险库';
      $('#gatePwd').placeholder = '主密码（至少 6 位）';
      $('#gate').classList.remove('hidden');
      document.body.classList.add('locked');
      setTimeout(() => $('#gatePwd').focus(), 60);
    } else if (st.unlocked) {
      S.settings = await call(api.getSettings());
      await enterMain();
    } else {
      showGate();
    }
  } catch (e) {
    toast(errText(e), 'err', 4000);
  }
}

function showGate() {
  S.gateMode = 'lock';
  document.body.classList.add('locked');
  $('#gateTitle').textContent = '解锁密匣';
  $('#gateDesc').innerHTML = '输入主密码以解密本机账号数据。<br/>Ctrl+Alt+S 可随时从浏览器抓取当前网址保存。';
  $('#gateConfirmWrap').hidden = true;
  $('#gateSubmit').textContent = '解锁';
  $('#gatePwd').placeholder = '主密码';
  $('#gatePwd').value = '';
  $('#gatePwd2').value = '';
  $('#gateError').textContent = '';
  $('#gate').classList.remove('hidden');
  setTimeout(() => $('#gatePwd').focus(), 60);
}

async function submitGate() {
  const pwd = $('#gatePwd').value;
  const pwd2 = $('#gatePwd2').value;
  const err = $('#gateError');
  err.textContent = '';
  if (!pwd) { err.textContent = '请输入主密码'; shake($('.gate-card')); return; }

  try {
    if (S.gateMode === 'setup') {
      if (pwd.length < 6) { err.textContent = '主密码至少需要 6 个字符'; shake($('.gate-card')); return; }
      if (pwd !== pwd2) { err.textContent = '两次输入的主密码不一致'; shake($('.gate-card')); return; }
      await call(api.setup(pwd));
      S.settings = await call(api.getSettings());
      await enterMain();
      toast('保险库已创建，数据以 AES-256 加密保存在本机');
    } else {
      await call(api.unlock(pwd));
      S.settings = await call(api.getSettings());
      await enterMain();
    }
  } catch (e) {
    err.textContent = errText(e);
    shake($('.gate-card'));
    $('#gatePwd').select();
  }
}

function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

async function enterMain() {
  $('#gate').classList.add('hidden');
  document.body.classList.remove('locked');
  $('#gatePwd').value = '';
  $('#gatePwd2').value = '';
  S.revealed = {};
  await refresh();
  if (S.entries.length) selectEntry(S.entries[0].id);
}

/* ------------------------------------------------------------------ */
/* 数据                                                                */
/* ------------------------------------------------------------------ */
async function refresh() {
  S.entries = await call(api.list());
  renderAll();
}

function filteredEntries() {
  let list = S.entries.slice();
  if (S.filter.type === 'favorite') list = list.filter((e) => e.favorite);
  if (S.filter.type === 'recent') {
    list = list.filter((e) => e.lastUsedAt).sort((a, b) => new Date(b.lastUsedAt) - new Date(a.lastUsedAt));
  }
  if (S.filter.type === 'category') list = list.filter((e) => e.category === S.filter.value);
  if (S.query) {
    const q = S.query.toLowerCase();
    list = list.filter((e) => {
      const accts = (e.accounts || []).map((a) => a.account).join(' ');
      return [e.name, accts, e.url, e.note, e.category].join(' ').toLowerCase().includes(q);
    });
  }
  return list;
}

/* ------------------------------------------------------------------ */
/* 渲染                                                                */
/* ------------------------------------------------------------------ */
function renderAll() {
  renderCounts();
  renderCategories();
  renderList();
  renderDetail();
}

function renderCounts() {
  $('#countAll').textContent = S.entries.length;
  $('#countFav').textContent = S.entries.filter((e) => e.favorite).length;
  $$('.nav-item[data-filter]').forEach((b) => {
    const f = b.dataset.filter;
    b.classList.toggle('active', S.filter.type === f);
  });
}

function renderCategories() {
  const map = new Map();
  S.entries.forEach((e) => {
    const c = e.category || '未分类';
    map.set(c, (map.get(c) || 0) + 1);
  });
  const cats = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  const box = $('#catList');
  if (!cats.length) {
    box.innerHTML = `<div style="padding:10px 12px;font-size:11.8px;color:var(--text-3)">暂无分类</div>`;
  } else {
    box.innerHTML = cats.map(([name, n]) => `
      <button class="cat-item ${S.filter.type === 'category' && S.filter.value === name ? 'active' : ''}" data-cat="${esc(name)}">
        <i class="dot"></i><span class="nm">${esc(name)}</span><span class="ct">${n}</span>
      </button>`).join('');
  }
  const opts = Array.from(map.keys()).map((c) => `<option value="${esc(c)}"></option>`).join('');
  $('#catOptions').innerHTML = opts + `<option value="工作"></option><option value="邮箱"></option><option value="开发"></option><option value="社交"></option><option value="购物"></option>`;
}

function renderList() {
  const list = filteredEntries();
  const titles = { all: '全部条目', favorite: '收藏', recent: '最近使用', category: S.filter.value || '分类' };
  $('#listTitle').textContent = titles[S.filter.type] || '全部条目';
  $('#listSub').textContent = `${list.length} 个条目`;

  const box = $('#entryList');
  if (!list.length) {
    box.innerHTML = `<div class="list-empty">${S.query ? '没有匹配的条目<br/>换个关键词试试' : '还没有条目<br/>点击右上角「新建」或 Ctrl+Alt+S'}</div>`;
    return;
  }
  box.innerHTML = list.map((e) => {
    const accounts = e.accounts || [];
    const firstAccount = accounts[0] ? accounts[0].account : '';
    const subParts = [];
    if (accounts.length > 1) subParts.push(`${accounts.length} 个账号`);
    if (firstAccount) subParts.push(firstAccount);
    const d = domainOf(e.url);
    if (d) subParts.push(d);
    const sub = subParts.join(' · ');
    return `
      <div class="entry ${e.id === S.selectedId ? 'active' : ''}" data-id="${e.id}">
        <div class="avatar" style="${avatarStyle(e.name)}">${esc((e.name || '?').slice(0, 1))}</div>
        <div class="entry-main">
          <div class="entry-name">${esc(e.name)}${e.favorite ? '<span class="star">★</span>' : ''}${accounts.length > 1 ? `<span class="badge">${accounts.length}</span>` : ''}</div>
          <div class="entry-sub">${esc(sub || '无账号信息')}</div>
        </div>
        <div class="entry-acts">
          <button class="icon-btn" data-copy="account" title="复制账号">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 6.5A2.5 2.5 0 0 0 12.5 4H6a2.5 2.5 0 0 0-2.5 2.5V13"/></svg>
          </button>
          <button class="icon-btn" data-copy="password" title="复制密码">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="8" cy="12" r="3.4"/><path d="M11.4 12H21M17.5 12v3M14.5 12v2.2"/></svg>
          </button>
        </div>
      </div>`;
  }).join('');
}

const plainOn = () => !(S.settings && S.settings.plainPasswords === false);

function renderDetail() {
  const entry = S.entries.find((e) => e.id === S.selectedId);
  if (!entry) {
    $('#detail').hidden = true;
    $('#emptyState').hidden = false;
    return;
  }
  $('#emptyState').hidden = true;
  $('#detail').hidden = false;

  const accounts = entry.accounts || [];
  const urlHtml = entry.url
    ? `<a class="url" data-act="openUrl">${esc(entry.url)}</a>`
    : `<span class="url" style="color:var(--text-3)">未填写网址</span>`;

  const plain = plainOn();
  const acctHtml = accounts.length ? accounts.map((a, i) => {
    const shown = plain || !!(S.revealed && S.revealed[i]);
    const dotCount = Math.max(8, Math.min(16, (a.password || '').length));
    const pwdText = shown ? esc(a.password || '') : '•'.repeat(dotCount);
    return `
      <div class="acct-item">
        <div class="acct-line">
          <span class="acct-no">${i + 1}</span>
          <span class="field-value">${esc(a.account) || '<span class="ph">未填写账号</span>'}</span>
          <div class="field-acts">
            <button class="mini-btn" data-act="copyAccount" data-i="${i}">复制账号</button>
          </div>
        </div>
        <div class="acct-line">
          <span class="acct-no"></span>
          <span class="field-value ${shown ? '' : 'masked'}">${a.password ? pwdText : '<span class="ph">未填写密码</span>'}</span>
          <div class="field-acts">
            ${a.password && !plain ? `<button class="mini-btn ghost" data-act="reveal" data-i="${i}">${shown ? '隐藏' : '显示'}</button>` : ''}
            ${a.password ? `<button class="mini-btn" data-act="copyPassword" data-i="${i}">复制密码</button>` : ''}
          </div>
        </div>
      </div>`;
  }).join('') : `<div class="acct-empty">还没有账号密码，点右上角「编辑」添加</div>`;

  $('#detail').innerHTML = `
    <div class="detail-head">
      <div class="avatar" style="${avatarStyle(entry.name)}">${esc((entry.name || '?').slice(0, 1))}</div>
      <div class="detail-title">
        <h1>${esc(entry.name)}</h1>
        ${urlHtml}
      </div>
      <div class="detail-actions">
        <button class="mini-btn" data-act="edit">编辑</button>
        <button class="mini-btn ghost" data-act="fav" title="收藏">${entry.favorite ? '★ 已收藏' : '☆ 收藏'}</button>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title">账号密码</span>
        <span class="pw-mode" title="全局开关：明文显示 / 密文显示全部密码">
          <button data-act="pwMode" data-v="plain" class="${plain ? 'on' : ''}">明文</button>
          <button data-act="pwMode" data-v="mask" class="${plain ? '' : 'on'}">密文</button>
        </span>
      </div>
      ${acctHtml}
      <div class="field-row">
        <span class="field-label">分类</span>
        <span class="field-value" style="font-family:inherit">${esc(entry.category || '未分类')}</span>
      </div>
    </div>

    ${entry.note ? `
    <div class="card note-card">
      <div class="note-label">备注说明</div>
      <div class="note-text">${esc(entry.note)}</div>
    </div>` : ''}

    <div class="meta">
      <span>创建 <b>${fmtTime(entry.createdAt)}</b></span>
      <span>更新 <b>${fmtTime(entry.updatedAt)}</b></span>
      ${entry.lastUsedAt ? `<span>最近使用 <b>${fmtTime(entry.lastUsedAt)}</b></span>` : ''}
      <button class="danger-link" data-act="delete">删除此条</button>
    </div>
  `;
}

function selectEntry(id) {
  S.selectedId = id;
  S.revealed = {};
  renderList();
  renderDetail();
}

/* ------------------------------------------------------------------ */
/* 复制                                                                */
/* ------------------------------------------------------------------ */
async function copyValue(entry, field, accIndex = 0) {
  if (!entry) return;
  const acc = (entry.accounts || [])[accIndex] || {};
  const value = field === 'account' ? acc.account : acc.password;
  if (!value) { toast('该账号没有' + (field === 'account' ? '账号' : '密码'), 'err'); return; }
  await call(api.copy(value, field === 'password'));
  await call(api.touch(entry.id)).catch(() => {});
  const secs = Number(S.settings && S.settings.clipboardClearSeconds) || 0;
  const tail = field === 'password' && secs > 0 ? `，${secs} 秒后自动清除剪贴板` : '';
  const which = (entry.accounts || []).length > 1 ? `（账号 ${accIndex + 1}）` : '';
  toast((field === 'account' ? '账号' : '密码') + which + '已复制到剪贴板' + tail);
  const idx = S.entries.findIndex((e) => e.id === entry.id);
  if (idx >= 0) S.entries[idx].lastUsedAt = new Date().toISOString();
}

/* ------------------------------------------------------------------ */
/* 条目弹窗                                                            */
/* ------------------------------------------------------------------ */
function openEntryModal(entry, prefill) {
  S.editingId = entry ? entry.id : null;
  $('#entryModalTitle').textContent = entry ? '编辑条目' : '新建条目';
  $('#fName').value = entry ? entry.name : (prefill && prefill.name) || '';
  $('#fCategory').value = entry ? entry.category : (prefill && prefill.category) || '';
  $('#fUrl').value = entry ? entry.url : (prefill && prefill.url) || '';
  $('#fNote').value = entry ? entry.note : (prefill && prefill.note) || '';
  $('#fFavorite').checked = entry ? !!entry.favorite : false;

  const accounts = entry
    ? (entry.accounts || [])
    : [{ account: (prefill && prefill.account) || '', password: (prefill && prefill.password) || '' }];
  renderAccountEditor(accounts.length ? accounts : [{ account: '', password: '' }]);

  raiseWin();
  $('#entryModal').hidden = false;
  setTimeout(() => $(entry ? '#fName' : (prefill && prefill.url ? '#acctEditList .a-account' : '#fName')).focus(), 60);
}

/* 账号编辑行 */
function acctRowHtml(a, i) {
  return `
    <div class="acct-edit" data-i="${i}">
      <span class="acct-no">${i + 1}</span>
      <div class="in-wrap">
        <input class="a-account" placeholder="账号 / 邮箱 / 手机号" autocomplete="off" spellcheck="false" value="${esc(a.account)}" />
        <button class="paste-mini" type="button" title="粘贴剪贴板内容">粘贴</button>
      </div>
      <div class="in-wrap">
        <input class="a-password" type="${plainOn() ? 'text' : 'password'}" placeholder="密码（原样记录）" autocomplete="off" spellcheck="false" value="${esc(a.password)}" />
        <button class="eye-mini" type="button" title="显示/隐藏">${plainOn() ? '隐藏' : '显示'}</button>
      </div>
      <button class="mini-btn gen" type="button" title="生成随机密码">生成</button>
      <button class="icon-btn del" type="button" title="移除该账号">×</button>
    </div>`;
}

function renderAccountEditor(accounts) {
  $('#acctEditList').innerHTML = accounts.map((a, i) => acctRowHtml(a, i)).join('');
}

function renumberAccounts() {
  Array.from(document.querySelectorAll('#acctEditList .acct-edit')).forEach((row, i) => {
    row.dataset.i = i;
    const no = row.querySelector('.acct-no');
    if (no) no.textContent = i + 1;
  });
}

function collectAccounts() {
  return Array.from(document.querySelectorAll('#acctEditList .acct-edit'))
    .map((row) => ({
      account: row.querySelector('.a-account').value.trim(),
      password: row.querySelector('.a-password').value
    }))
    .filter((a) => a.account || a.password);
}

function closeModal(id) {
  const modal = $('#' + id);
  modal.hidden = true;
  modal.querySelectorAll('input, textarea').forEach((el) => {
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = false;
    else el.value = '';
  });
}

// 弹窗前把窗口抬到最前（主窗口默认置顶），避免被其他置顶窗口盖住而“点了没反应”
function raiseWin() {
  try { if (api.raise) api.raise(); } catch { /* 忽略 */ }
}

function guessNameFromUrl(url) {
  const d = domainOf(url);
  if (!d) return '';
  const parts = d.split('.');
  const core = parts.length > 1 ? parts[parts.length - 2] : parts[0];
  return core.charAt(0).toUpperCase() + core.slice(1);
}

function genPassword(len = 18) {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digit = '23456789';
  const sym = '!@#$%^&*-_=+?';
  const all = lower + upper + digit + sym;
  const randInt = (n) => {
    const limit = Math.floor(0xFFFFFFFF / n) * n;
    const buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return buf[0] % n;
  };
  const pick = (s) => s[randInt(s.length)];
  let out = pick(lower) + pick(upper) + pick(digit) + pick(sym);
  while (out.length < len) out += pick(all);
  const chars = out.split('');
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

async function saveEntry() {
  const accounts = collectAccounts();
  const rawUrl = $('#fUrl').value.trim();
  const url = normalizeUrl(rawUrl);
  if (rawUrl && !url) {
    toast('仅支持 http/https 网址', 'err');
    $('#fUrl').focus();
    return;
  }
  const payload = {
    name: $('#fName').value.trim(),
    category: $('#fCategory').value.trim(),
    url,
    accounts,
    note: $('#fNote').value.trim(),
    favorite: $('#fFavorite').checked
  };
  const hasAny = payload.name || payload.url || accounts.length || payload.note || payload.category;
  if (!hasAny) { toast('至少填写一项内容再保存', 'err'); $('#fName').focus(); return; }
  if (!payload.name) payload.name = payload.url ? guessNameFromUrl(payload.url) : (accounts[0] && accounts[0].account) || '未命名';
  if (S.editingId) payload.id = S.editingId;

  try {
    const saved = await call(api.save(payload));
    closeModal('entryModal');
    await refresh();
    selectEntry(saved.id);
    toast(S.editingId ? '条目已更新' : '条目已保存（本机加密存储）');
  } catch (e) {
    toast(errText(e), 'err');
  }
}

/* ------------------------------------------------------------------ */
/* 从浏览器获取                                                        */
/* ------------------------------------------------------------------ */
function captureErrorText(reason) {
  switch (reason) {
    case 'not-browser': return '当前前台窗口不是浏览器，请先切换到浏览器页面';
    case 'address-bar-unreadable': return '无法读取地址栏，请点击浏览器地址栏后再试';
    case 'unsupported-url': return '当前页面不是普通网页（仅支持 http/https），请切换后重试';
    case 'capture-failed': return '读取失败，请重试';
    default: return '未能获取地址，可在弹窗中手动填写网址';
  }
}

async function captureIntoModal() {
  const btn = $('#btnGrabUrl');
  btn.textContent = '读取中…';
  try {
    const res = await call(api.captureBrowser());
    if (res && res.ok) {
      const url = normalizeUrl(res.url);
      if (!url) {
        toast(captureErrorText('unsupported-url'), 'err');
        return;
      }
      $('#fUrl').value = url;
      if (!$('#fName').value) $('#fName').value = guessNameFromUrl(url);
      toast(`已读取 ${res.browser} 当前网址`);
    } else {
      toast(captureErrorText(res && res.reason), 'err');
    }
  } catch (e) {
    toast(errText(e), 'err');
  } finally {
    btn.textContent = '读取浏览器';
  }
}

async function captureFromTitlebar() {
  const btn = $('#btnCapture');
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = '<span>读取中…</span>';
  try {
    const res = await call(api.captureBrowser());
    const clip = await call(api.readClipboard());
    const account = clip && clip.length < 120 && !clip.includes('\n') ? clip : '';
    const url = res && res.ok ? normalizeUrl(res.url) : '';
    if (url) {
      openEntryModal(null, {
        url,
        name: guessNameFromUrl(url),
        account
      });
      toast(`已读取 ${res.browser} 当前网址，请补充账号密码`);
    } else {
      openEntryModal(null, { account });
      toast(captureErrorText(res && res.ok ? 'unsupported-url' : (res && res.reason)), 'err', 3200);
    }
  } catch (e) {
    toast(errText(e), 'err');
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

/* ------------------------------------------------------------------ */
/* 设置                                                                */
/* ------------------------------------------------------------------ */
async function openSettings() {
  S.settings = await call(api.getSettings());
  $('#sClip').value = S.settings.clipboardClearSeconds;
  $('#sLock').value = S.settings.autoLockMinutes;
  $('#sPlain').checked = plainOn();
  $('#sTop').checked = S.settings.alwaysOnTop !== false;
  $('#sTray').checked = !!S.settings.closeToTray;
  $('#sLogin').checked = !!S.settings.launchAtLogin;
  raiseWin();
  $('#settingsModal').hidden = false;
}

async function patchSettings(patch) {
  try {
    S.settings = await call(api.setSettings(patch));
    toast('设置已保存');
  } catch (e) {
    toast(errText(e), 'err');
  }
}

/* ------------------------------------------------------------------ */
/* 右键菜单                                                            */
/* ------------------------------------------------------------------ */
function openCtx(x, y, id) {
  S.ctxTargetId = id;
  const menu = $('#ctxMenu');
  menu.hidden = false;
  const w = 168, h = menu.offsetHeight || 200;
  menu.style.left = Math.min(x, window.innerWidth - w - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - h - 8) + 'px';
}

function closeCtx() { $('#ctxMenu').hidden = true; }

/* ------------------------------------------------------------------ */
/* 事件绑定                                                            */
/* ------------------------------------------------------------------ */
function bind() {
  // 全局点击兜底：按钮类控件在 pointerdown 时就合成一次 click。
  // 这样即使原生 click 被窗口激活、输入法上屏、无边框窗口等问题吃掉，动作依然会执行；
  // 同一次手势里紧随其后的原生 click 会被丢弃，不会重复触发。
  let synthEl = null;
  let synthAt = 0;
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest('button, label.switch, .switch, [data-close]');
    if (!el) return;
    e.preventDefault();
    synthEl = el;
    synthAt = Date.now();
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, view: window });
    ev.__vbSynth = true;
    el.dispatchEvent(ev);
    setTimeout(() => { if (Date.now() - synthAt >= 350) { synthEl = null; } }, 400);
  }, true);
  document.addEventListener('click', (e) => {
    if (e.__vbSynth) return;                        // 自己合成的，放行
    if (synthEl && (synthEl === e.target || synthEl.contains(e.target))) {
      synthEl = null;                               // 同一手势的原生 click，丢掉
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);

  // 窗口按钮
  $$('.win-controls button').forEach((b) => {
    b.onclick = async () => {
      const act = b.dataset.win;
      if (act === 'minimize') await call(api.minimize());
      if (act === 'maximize') {
        const maxed = await call(api.maximize());
        b.title = maxed ? '还原' : '最大化';
      }
      if (act === 'close') await call(api.close());
    };
  });

  // 标题栏双击最大化 / 还原
  $('.titlebar').addEventListener('dblclick', async (e) => {
    if (e.target.closest('button, input')) return;
    const maxed = await call(api.maximize());
    const btn = $('.win-controls button[data-win="maximize"]');
    if (btn) btn.title = maxed ? '还原' : '最大化';
  });

  // 搜索
  $('#search').addEventListener('input', (e) => {
    S.query = e.target.value.trim();
    document.querySelector('.search-wrap').classList.toggle('has-text', !!e.target.value);
    renderList();
  });
  $('#searchClear').onclick = () => {
    $('#search').value = '';
    S.query = '';
    document.querySelector('.search-wrap').classList.remove('has-text');
    renderList();
    $('#search').focus();
  };

  // 侧栏
  $$('.nav-item[data-filter]').forEach((b) => {
    b.onclick = () => {
      S.filter = { type: b.dataset.filter, value: '' };
      renderAll();
    };
  });
  $('#catList').addEventListener('click', (e) => {
    const item = e.target.closest('.cat-item');
    if (!item) return;
    S.filter = { type: 'category', value: item.dataset.cat };
    renderAll();
  });

  $('#btnLock').onclick = doLock;
  $('#btnSettings').onclick = openSettings;
  $('#btnNew').onclick = () => openEntryModal(null, null);
  $('#btnCapture').onclick = captureFromTitlebar;

  // 列表交互
  $('#entryList').addEventListener('click', async (e) => {
    const row = e.target.closest('.entry');
    if (!row) return;
    const entry = S.entries.find((x) => x.id === row.dataset.id);
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      e.stopPropagation();
      await copyValue(entry, copyBtn.dataset.copy);
      return;
    }
    selectEntry(row.dataset.id);
  });
  $('#entryList').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.entry');
    if (!row) return;
    e.preventDefault();
    S.selectedId = row.dataset.id;
    renderList(); renderDetail();
    openCtx(e.clientX, e.clientY, row.dataset.id);
  });
  $('#entryList').addEventListener('dblclick', async (e) => {
    const row = e.target.closest('.entry');
    if (!row) return;
    const entry = S.entries.find((x) => x.id === row.dataset.id);
    await copyValue(entry, 'account');
  });

  // 详情操作
  $('#detail').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const entry = S.entries.find((x) => x.id === S.selectedId);
    if (!entry) return;
    if (!btn) return;
    const act = btn.dataset.act;
    const ai = Number(btn.dataset.i || 0);
    if (act === 'copyAccount') await copyValue(entry, 'account', ai);
    if (act === 'copyPassword') await copyValue(entry, 'password', ai);
    if (act === 'reveal') {
      S.revealed = S.revealed || {};
      S.revealed[ai] = !S.revealed[ai];
      renderDetail();
    }
    if (act === 'pwMode') {
      const want = btn.dataset.v === 'plain';
      if (want === plainOn()) return;
      S.revealed = {};
      S.settings = await call(api.setSettings({ plainPasswords: want }));
      $('#sPlain').checked = plainOn();
      renderDetail();
      toast(want ? '已切换为明文显示全部密码' : '已切换为密文显示，点单个密码的「显示」查看');
    }
    if (act === 'edit') openEntryModal(entry, null);
    if (act === 'fav') {
      await call(api.save({ ...entry, favorite: !entry.favorite }));
      await refresh();
    }
    if (act === 'openUrl') {
      try { await call(api.openExternal(entry.url)); } catch { toast('网址格式不正确', 'err'); }
    }
    if (act === 'delete') await deleteEntry(entry);
  });

  // 右键菜单
  $('#ctxMenu').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-ctx]');
    if (!btn) return;
    const entry = S.entries.find((x) => x.id === S.ctxTargetId);
    closeCtx();
    if (!entry) return;
    const act = btn.dataset.ctx;
    if (act === 'copyAccount') await copyValue(entry, 'account');
    if (act === 'copyPassword') await copyValue(entry, 'password');
    if (act === 'edit') openEntryModal(entry, null);
    if (act === 'favorite') { await call(api.save({ ...entry, favorite: !entry.favorite })); await refresh(); }
    if (act === 'delete') await deleteEntry(entry);
  });
  document.addEventListener('click', (e) => {
    if (!$('#ctxMenu').hidden && !e.target.closest('#ctxMenu')) closeCtx();
  });
  window.addEventListener('blur', closeCtx);

  // 条目弹窗
  // 取消/保存不再单独拦截：上面统一的 pointerdown 兜底会合成 click，
  // 这里只要把 click 逻辑绑好即可（保存走 triggerSave，带互斥与「保存中…」）。
  $('#btnSaveEntry').onclick = triggerSave;
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !$('#entryModal').hidden) {
      e.preventDefault();
      triggerSave();
    }
  });

  let saving = false;
  async function triggerSave() {
    if (saving) return;
    saving = true;
    const btn = $('#btnSaveEntry');
    const old = btn.textContent;
    btn.textContent = '保存中…';
    btn.disabled = true;
    try {
      await saveEntry();
    } finally {
      btn.textContent = old;
      btn.disabled = false;
      saving = false;
    }
  }

  // 账号行：粘贴 / 生成 / 显示 / 删除 / 新增
  $('#acctEditList').addEventListener('click', async (e) => {
    const row = e.target.closest('.acct-edit');
    if (!row) return;
    if (e.target.closest('.paste-mini')) {
      const text = (await call(api.readClipboard())).trim();
      if (!text) { toast('剪贴板为空', 'err'); return; }
      row.querySelector('.a-account').value = text.split(/\r?\n/)[0].trim();
      toast('已粘贴账号');
    } else if (e.target.closest('.gen')) {
      const pwd = row.querySelector('.a-password');
      pwd.value = genPassword();
      pwd.type = 'text';
      toast('已生成随机密码');
    } else if (e.target.closest('.eye-mini')) {
      const pwd = row.querySelector('.a-password');
      pwd.type = pwd.type === 'password' ? 'text' : 'password';
      e.target.closest('.eye-mini').textContent = pwd.type === 'password' ? '显示' : '隐藏';
    } else if (e.target.closest('.del')) {
      const rows = document.querySelectorAll('#acctEditList .acct-edit');
      if (rows.length <= 1) {
        row.querySelector('.a-account').value = '';
        row.querySelector('.a-password').value = '';
      } else {
        row.remove();
        renumberAccounts();
      }
    }
  });

  // 追加一行：直接插 DOM，保留已有输入的原始内容（含空行），不会“点了没反应”
  $('#btnAddAccount').onclick = () => {
    const list = $('#acctEditList');
    const i = list.querySelectorAll('.acct-edit').length;
    list.insertAdjacentHTML('beforeend', acctRowHtml({ account: '', password: '' }, i));
    const rows = list.querySelectorAll('.acct-edit');
    const last = rows[rows.length - 1];
    if (last) last.querySelector('.a-account').focus();
  };

  $('#btnGrabUrl').onclick = captureIntoModal;
  $('#fUrl').addEventListener('blur', () => {
    if (!$('#fName').value && $('#fUrl').value) $('#fName').value = guessNameFromUrl($('#fUrl').value);
  });

  $$('[data-close]').forEach((b) => { b.onclick = () => closeModal(b.dataset.close); });
  $$('.modal-mask').forEach((m) => {
    m.addEventListener('mousedown', (e) => { if (e.target === m) m.hidden = true; });
  });

  // 设置
  $('#sClip').onchange = (e) => patchSettings({ clipboardClearSeconds: Math.max(0, Number(e.target.value) || 0) });
  $('#sLock').onchange = (e) => patchSettings({ autoLockMinutes: Math.max(0, Number(e.target.value) || 0) });
  $('#sPlain').onchange = async (e) => {
    S.revealed = {};
    await patchSettings({ plainPasswords: e.target.checked });
    renderDetail();
  };
  $('#sTop').onchange = (e) => patchSettings({ alwaysOnTop: e.target.checked });
  $('#sTray').onchange = (e) => patchSettings({ closeToTray: e.target.checked });
  $('#sLogin').onchange = (e) => patchSettings({ launchAtLogin: e.target.checked });
  $('#btnExport').onclick = async () => {
    try {
      const r = await call(api.exportBackup());
      toast(r.canceled ? '已取消' : '加密备份已导出', r.canceled ? 'ok' : 'ok');
    } catch (e) { toast(errText(e), 'err'); }
  };
  $('#btnImport').onclick = async () => {
    try {
      const r = await call(api.importBackup());
      if (r.canceled) { toast('已取消'); return; }
      const backupName = r.backupPath ? String(r.backupPath).split(/[\\/]/).pop() : '';
      const tip = '备份已导入，请使用备份对应的主密码解锁' +
        (backupName ? `；原库已备份为 ${backupName}` : '');
      toast(tip, 'ok', 5000);
      setTimeout(() => location.reload(), 1100);
    } catch (e) { toast(errText(e), 'err', 4500); }
  };
  $('#btnOpenDir').onclick = () => call(api.openDataDir());
  $('#btnChangePwd').onclick = () => {
    $('#pOld').value = ''; $('#pNew').value = ''; $('#pNew2').value = ''; $('#pwdError').textContent = '';
    raiseWin();
    $('#pwdModal').hidden = false;
    setTimeout(() => $('#pOld').focus(), 60);
  };
  $('#btnSavePwd').onclick = async () => {
    const payload = { oldPassword: $('#pOld').value, newPassword: $('#pNew').value };
    if (payload.newPassword.length < 6) { $('#pwdError').textContent = '新主密码至少 6 位'; return; }
    if (payload.newPassword !== $('#pNew2').value) { $('#pwdError').textContent = '两次输入不一致'; return; }
    try {
      await call(api.changePassword(payload));
      closeModal('pwdModal');
      toast('主密码已更新，保险库已用新密钥重新加密');
    } catch (e) {
      $('#pwdError').textContent = errText(e);
    }
  };

  // 入口
  $('#gateSubmit').onclick = submitGate;
  $('#gatePwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitGate(); });
  $('#gatePwd2').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitGate(); });
  $('#gateEye').onclick = () => {
    const inputs = [$('#gatePwd'), $('#gatePwd2')];
    const show = inputs[0].type === 'password';
    inputs.forEach((i) => { i.type = show ? 'text' : 'password'; });
    $('#gateEye').textContent = show ? '隐藏' : '显示';
  };

  // 快捷键
  document.addEventListener('keydown', (e) => {
    const inGate = !$('#gate').classList.contains('hidden');
    if (e.key === 'Escape') {
      const open = $$('.modal-mask').filter((m) => !m.hidden);
      if (open.length) { open[open.length - 1].hidden = true; return; }
      closeCtx();
      return;
    }
    if (e.ctrlKey && !e.altKey) {
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (inGate) { toast('请先解锁密匣，再进行搜索', 'err'); $('#gatePwd').focus(); }
        else $('#search').focus();
      }
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (inGate) { toast('请先解锁密匣，再新建条目', 'err'); $('#gatePwd').focus(); }
        else openEntryModal(null, null);
      }
      if (e.key.toLowerCase() === 'l') { e.preventDefault(); if (!inGate) doLock(); }
    }
  });

  // 主进程事件
  api.onLocked(() => {
    S.entries = [];
    S.selectedId = null;
    S.revealed = {};
    $$('.modal-mask').forEach((m) => {
      m.hidden = true;
      m.querySelectorAll('input, textarea').forEach((el) => {
        if (el.type === 'checkbox' || el.type === 'radio') el.checked = false;
        else el.value = '';
      });
    });
    $$('#search').forEach((el) => { el.value = ''; });
    S.query = '';
    showGate();
  });

  api.onPrefill(async (payload) => {
    if (!$('#gate').classList.contains('hidden')) {
      toast('已抓取到网页地址，请先解锁密匣再保存', 'err', 3000);
      $('#gatePwd').focus();
      return;
    }
    const url = payload && payload.ok ? normalizeUrl(payload.url) : '';
    if (url) {
      openEntryModal(null, {
        url,
        name: guessNameFromUrl(url),
        account: payload.clipboard && payload.clipboard.length < 120
          ? payload.clipboard.split(/\r?\n/)[0] : ''
      });
      toast(`已捕获 ${payload.browser} 的当前页面，填写账号密码即可保存`);
    } else {
      openEntryModal(null, {});
      toast(captureErrorText(payload && payload.ok ? 'unsupported-url' : (payload && payload.reason)), 'err');
    }
  });
}

async function deleteEntry(entry) {
  if (!entry) return;
  if (!window.confirm(`确定删除「${entry.name}」吗？删除后不可恢复。`)) return;
  try {
    await call(api.remove(entry.id));
    if (S.selectedId === entry.id) S.selectedId = null;
    await refresh();
    toast('条目已删除');
  } catch (e) {
    toast(errText(e), 'err');
  }
}

async function doLock() {
  try {
    await call(api.lock());
    S.entries = [];
    S.selectedId = null;
    showGate();
    toast('已锁定');
  } catch (e) {
    toast(errText(e), 'err');
  }
}

/* ------------------------------------------------------------------ */
document.addEventListener('DOMContentLoaded', () => {
  bind();
  boot();
});

})();

