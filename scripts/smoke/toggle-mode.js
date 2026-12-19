/* 冒烟：解库/建库 → 保证有一条含密码的记录 → 明文·密文切换校验（真机与打包版通用） */
(async () => {
  const s = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, timeout = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (fn()) return true; await sleep(120); }
    return false;
  };

  const unlock = async () => {
    await waitFor(() => !s('#gate').classList.contains('hidden'));
    const setup = !s('#gateConfirmWrap').hidden;
    s('#gatePwd').value = 'demo123456';
    s('#gatePwd2').value = 'demo123456';
    s('#gateSubmit').click();
    return setup;
  };

  await sleep(800);
  const setup = await unlock();
  await waitFor(() => s('#gate').classList.contains('hidden'));
  if (!s('#gate').classList.contains('hidden')) {
    return JSON.stringify({ err: 'gate', setup, msg: s('#gateError').textContent.trim() });
  }

  const res = await window.api.list();
  let created = false;
  if (!(res.data || []).length) {
    await window.api.save({
      name: '冒烟测试', url: 'https://smoke.test',
      accounts: [{ account: 'alice', password: 'Pass1234' }]
    });
    created = true;
    await sleep(300);
    s('#btnLock').click();
    await sleep(400);
    await unlock();
    await waitFor(() => s('#gate').classList.contains('hidden'));
  }

  const row = document.querySelector('#entryList .entry');
  if (row) row.click();
  await sleep(400);

  const read = () => {
    const items = Array.from(document.querySelectorAll('#detail .acct-item'));
    const pw = items[0] ? items[0].querySelectorAll('.field-value')[1] : null;
    return {
      mode: Array.from(document.querySelectorAll('.pw-mode button.on')).map((b) => b.textContent),
      text: pw ? pw.textContent.trim() : null,
      revealBtn: !!document.querySelector('#detail [data-act="reveal"]')
    };
  };
  const out = { setup, created, 初始: read() };
  document.querySelector('.pw-mode button[data-v="mask"]').click();
  await sleep(600);
  out.密文 = read();
  const rv = document.querySelector('#detail [data-act="reveal"]');
  if (rv) { rv.click(); await sleep(300); out.单条显示 = read(); }
  const st = await window.api.getSettings();
  out.已保存plainPasswords = st.plainPasswords;
  return JSON.stringify(out);
})();
