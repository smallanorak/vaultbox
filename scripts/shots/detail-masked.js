(async () => {
  const s = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  s('#gatePwd').value = 'demo123456';
  s('#gateSubmit').click();
  await sleep(1600);
  const first = Array.from(document.querySelectorAll('#entryList .entry')).find((r) => r.textContent.includes('公司 VPN'));
  if (first) first.click();
  await sleep(400);
  const maskBtn = s('.pw-mode button[data-v="mask"]');
  if (maskBtn) maskBtn.click();
  await sleep(600);
  return JSON.stringify({ modeOn: Array.from(document.querySelectorAll('.pw-mode button.on')).map((b) => b.textContent) });
})();
