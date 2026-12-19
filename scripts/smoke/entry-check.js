(async () => {
  const s = (sel) => document.querySelector(sel);
  const res = await window.api.list();
  const list = res.data || [];
  return JSON.stringify({
    modalHidden: s('#entryModal').hidden,
    count: list.length,
    last: list[0] ? { name: list[0].name, accounts: list[0].accounts.length, acct: list[0].accounts[0] } : null
  });
})();
