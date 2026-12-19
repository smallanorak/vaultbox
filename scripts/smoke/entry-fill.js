(async () => {
  const s = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isSetup = !s('#gateConfirmWrap').hidden;
  s('#gatePwd').value = 'demo123456';
  if (isSetup) s('#gatePwd2').value = 'demo123456';
  s('#gateSubmit').click();
  await sleep(1600);
  s('#btnNew').click();
  await sleep(400);
  s('#fName').value = '点击测试';
  s('#fUrl').value = 'click.test.com';
  const row = s('#acctEditList .acct-edit');
  row.querySelector('.a-account').value = 'tester';
  row.querySelector('.a-password').value = 'pw1';
  await sleep(200);
  const c = s('#entryModal .modal-foot [data-close="entryModal"]').getBoundingClientRect();
  const b = s('#btnSaveEntry').getBoundingClientRect();
  return JSON.stringify({
    cancel: [Math.round(c.left + c.width / 2), Math.round(c.top + c.height / 2)],
    save: [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]
  });
})();
