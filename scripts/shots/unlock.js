(async () => {
  // 已有演示库：只解锁，停在「全部条目」列表
  const s = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  s('#gatePwd').value = 'demo123456';
  s('#gateSubmit').click();
  await sleep(1600);
  return JSON.stringify({ entries: document.querySelectorAll('#entryList .entry').length });
})();
