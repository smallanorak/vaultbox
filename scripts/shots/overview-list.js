(async () => {
  // 复用 seed-demo 的数据，但停在「全部条目」列表，不选中任何条目
  const s = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isSetup = !s('#gateConfirmWrap').hidden;
  s('#gatePwd').value = 'demo123456';
  if (isSetup) s('#gatePwd2').value = 'demo123456';
  s('#gateSubmit').click();
  await sleep(1500);
  const data = [
    {
      name: '公司 VPN', category: '办公', url: 'https://vpn.company.com', favorite: true,
      note: '办公网专用。第 3 个账号只在出差备用，密码统一由 IT 发放。',
      accounts: [
        { account: 'shu.anfeng', password: 'Shu@vpn2026' },
        { account: 'shu.anfeng.admin', password: 'Admin#8842' },
        { account: 'backup-dongguan', password: '' }
      ]
    },
    { name: '知乎', category: '社交', url: 'https://www.zhihu.com/signin', note: '小号只用于提问。', accounts: [{ account: 'zhangsan@qq.com', password: 'Zh!Hu9x2mQ7' }] },
    { name: 'GitHub', category: '开发', url: 'https://github.com/login', favorite: true, note: '已开启两步验证。', accounts: [{ account: 'shuanfeng', password: 'gh_Tok3n_2026' }] },
    { name: '公司邮箱', category: '办公', url: 'https://mail.company.com', accounts: [{ account: 'shu.anfeng@company.com', password: 'Mail@2026' }] }
  ];
  for (const d of data) { await window.api.save(d); await sleep(120); }
  await sleep(300);
  return JSON.stringify({ entries: document.querySelectorAll('#entryList .entry').length });
})();
