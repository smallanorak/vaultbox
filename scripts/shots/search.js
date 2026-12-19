(async () => {
  // 已有演示库：解锁后在搜索框输入关键词
  const s = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  s('#gatePwd').value = 'demo123456';
  s('#gateSubmit').click();
  await sleep(1600);

  const box = s('#search');
  box.value = 'GitHub';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const hit = document.querySelector('#entryList .entry');
  if (hit) hit.click();
  await sleep(300);
  return JSON.stringify({ shown: document.querySelectorAll('#entryList .entry').length });
})();
