(async () => {
  // 已有演示库：解锁后切到「收藏」筛选
  const s = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  s('#gatePwd').value = 'demo123456';
  s('#gateSubmit').click();
  await sleep(1600);
  const nav = document.querySelector('.nav-item[data-filter="favorite"]');
  if (nav) nav.click();
  await sleep(400);
  const hit = document.querySelector('#entryList .entry');
  if (hit) hit.click();
  await sleep(300);
  return JSON.stringify({ shown: document.querySelectorAll('#entryList .entry').length });
})();
