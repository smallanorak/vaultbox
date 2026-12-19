// 打开「新建条目」弹窗，输出窗口几何与各控件坐标（CSS px），供 verify-click-hit.ps1 做命中测试
(async () => {
  try {
    const s = (sel) => document.querySelector(sel);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const waitFor = async (fn, timeout = 9000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) { if (fn()) return true; await sleep(120); }
      return false;
    };
    await waitFor(() => !s('#gate').classList.contains('hidden'));
    if (!s('#gateConfirmWrap').hidden) s('#gatePwd2').value = 'demo123456';
    s('#gatePwd').value = 'demo123456';
    s('#gateSubmit').click();
    await waitFor(() => s('#gate').classList.contains('hidden'));
    s('#btnNew').click();
    await sleep(450);
    s('#fName').value = '命中测试';
    const box = (sel) => { const el = s(sel); if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; };
    return JSON.stringify({
      dpr: window.devicePixelRatio,
      inner: [innerWidth, innerHeight],
      save: box('#btnSaveEntry'),
      hitAtSave: (() => { const b = box('#btnSaveEntry'); const e = document.elementFromPoint(b[0], b[1]); return e ? (e.id || e.tagName) : null; })()
    });
  } catch (e) {
    return 'ERR ' + e.message;
  }
})();
