'use strict';
// 保险库核心逻辑自测（不依赖 Electron）
const path = require('path');
const fs = require('fs');
const { Vault } = require('../core/vault');

const tmp = path.join(__dirname, '_test_vault.dat');
if (fs.existsSync(tmp)) fs.unlinkSync(tmp);

const v = new Vault(tmp);
console.log('exists(before):', v.exists());
v.createMaster('master-pass-123');
console.log('encrypted file written:', fs.existsSync(tmp), fs.statSync(tmp).size, 'bytes');
console.log('ciphertext contains plaintext?', fs.readFileSync(tmp, 'utf8').includes('master-pass-123'));

const rec = v.upsert({ name: 'GitHub', url: 'https://github.com', account: 'me@qq.com', password: 'P@ssw0rd!', note: '绑定了手机', category: '开发', favorite: true }); // secret-scan: ignore 自测夹具
console.log('saved entry id:', rec.id);
v.upsert({ name: '公司 OA', url: 'http://oa.corp.com', account: 'zhangsan', password: '123456', category: '工作' });
v.lock();
console.log('locked, isUnlocked:', v.isUnlocked);

const v2 = new Vault(tmp);
try { v2.unlock('wrong-password'); console.log('FAIL: 错误密码竟然解锁成功'); }
catch (e) { console.log('wrong password rejected:', e.message); }

v2.unlock('master-pass-123');
const list = v2.list();
console.log('entries after unlock:', list.length, list.map(e => e.name).join(' / '));
// list() 按更新时间倒序返回，不能假设第一条就是最早插入的记录；按名称查找
const github = list.find(e => e.name === 'GitHub');
console.log('note preserved:', !!github && github.note === '绑定了手机');
if (!github || github.note !== '绑定了手机') throw new Error('SELFTEST FAIL: note lost after unlock');

v2.changeMaster('master-pass-123', 'new-pass-456');
v2.lock();
const v3 = new Vault(tmp);
try { v3.unlock('master-pass-123'); console.log('FAIL: 旧密码仍可解锁'); }
catch { console.log('old password invalid after change: true'); }
v3.unlock('new-pass-456');
console.log('new password works, entries:', v3.list().length);
v3.remove(v3.list()[1].id);
console.log('after delete:', v3.list().length);

fs.unlinkSync(tmp);
console.log('SELFTEST DONE');
