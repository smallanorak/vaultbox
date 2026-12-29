'use strict';
/**
 * 密匣 VaultBox —— 本地加密保险库
 * 数据采用 scrypt 派生密钥 + AES-256-GCM 加密，落盘为单一密文文件。
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KDF = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const FORMAT_VERSION = 1;

function b64(buf) { return Buffer.from(buf).toString('base64'); }
function unb64(str) { return Buffer.from(str, 'base64'); }

function decodeB64(value, expectedLength, code) {
  if (typeof value !== 'string' || !value || value.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error(code);
  }
  const buf = Buffer.from(value, 'base64');
  if (!buf.length || (expectedLength && buf.length !== expectedLength)) throw new Error(code);
  return buf;
}

/** 校验密文信封结构；只接受当前版本和受支持的 scrypt 参数。 */
function validateEnvelope(raw, code = 'VAULT_CORRUPT') {
  const unsupported = code === 'BACKUP_INVALID' ? 'BACKUP_UNSUPPORTED' : 'VAULT_UNSUPPORTED';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(code);
  if (typeof raw.v !== 'number') throw new Error(code);
  if (raw.v !== FORMAT_VERSION) throw new Error(unsupported);
  if (typeof raw.alg !== 'string') throw new Error(code);
  if (raw.alg !== 'aes-256-gcm') throw new Error(unsupported);
  const kdf = raw.kdf;
  if (!kdf || typeof kdf !== 'object' || typeof kdf.name !== 'string') throw new Error(code);
  if (kdf.name !== 'scrypt') throw new Error(unsupported);
  if (kdf.N !== KDF.N || kdf.r !== KDF.r || kdf.p !== KDF.p) throw new Error(unsupported);
  return {
    salt: decodeB64(kdf.salt, 16, code),
    iv: decodeB64(raw.iv, 12, code),
    tag: decodeB64(raw.tag, 16, code),
    data: decodeB64(raw.data, 0, code)
  };
}

/** 统一账号结构：一条记录可含多个账号密码（同一网站多账号） */
function normalizeAccounts(entry) {
  let list = Array.isArray(entry.accounts) ? entry.accounts : null;
  if (!list || !list.length) {
    const legacyAccount = entry.account || '';
    const legacyPassword = entry.password || '';
    list = (legacyAccount || legacyPassword) ? [{ account: legacyAccount, password: legacyPassword }] : [];
  }
  entry.accounts = list.map((a) => ({
    id: a && a.id ? a.id : crypto.randomUUID(),
    account: (a && a.account) || '',
    password: (a && a.password) || ''
  }));
  delete entry.account;
  delete entry.password;
  return entry;
}

function cloneEntry(entry) {
  return { ...entry, accounts: (entry.accounts || []).map((a) => ({ ...a })) };
}

class Vault {
  constructor(filePath) {
    this.file = filePath;
    this.key = null;      // Buffer(32)
    this.salt = null;     // Buffer(16)
    this.data = null;     // { entries: [], createdAt }
    this.unlockedAt = null;
  }

  exists() {
    return fs.existsSync(this.file);
  }

  /** 是否已解锁 */
  get isUnlocked() {
    return !!this.key && !!this.data;
  }

  deriveKey(password, salt) {
    return crypto.scryptSync(Buffer.from(password, 'utf8'), salt, 32, KDF);
  }

  encrypt(dataObj) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const plain = Buffer.from(JSON.stringify(dataObj), 'utf8');
    const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      v: FORMAT_VERSION,
      alg: 'aes-256-gcm',
      kdf: { name: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, salt: b64(this.salt) },
      iv: b64(iv),
      tag: b64(tag),
      data: b64(enc),
      updatedAt: new Date().toISOString()
    };
  }

  persist() {
    if (!this.key || !this.data) throw new Error('VAULT_LOCKED');
    const payload = JSON.stringify(this.encrypt(this.data), null, 2);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  /** 首次创建 */
  createMaster(password) {
    if (this.exists()) throw new Error('VAULT_EXISTS');
    if (!password || password.length < 6) throw new Error('PASSWORD_TOO_SHORT');
    this.salt = crypto.randomBytes(16);
    this.key = this.deriveKey(password, this.salt);
    this.data = {
      createdAt: new Date().toISOString(),
      entries: []
    };
    this.persist();
    this.unlockedAt = Date.now();
    return true;
  }

  /** 解锁 */
  unlock(password) {
    if (!this.exists()) throw new Error('VAULT_NOT_FOUND');
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      throw new Error('VAULT_CORRUPT');
    }
    const { salt, iv, tag, data } = validateEnvelope(raw, 'VAULT_CORRUPT');
    const key = this.deriveKey(password, salt);
    let plain;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      plain = Buffer.concat([decipher.update(data), decipher.final()]);
    } catch (e) {
      if (Buffer.isBuffer(key)) key.fill(0);
      throw new Error('PASSWORD_INVALID');
    }
    let parsed;
    try {
      parsed = JSON.parse(plain.toString('utf8'));
    } catch {
      if (Buffer.isBuffer(key)) key.fill(0);
      throw new Error('VAULT_CORRUPT');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      if (Buffer.isBuffer(key)) key.fill(0);
      throw new Error('VAULT_CORRUPT');
    }
    if (!Array.isArray(parsed.entries)) parsed.entries = [];
    this.key = key;
    this.salt = salt;
    this.data = parsed;
    this.data.entries.forEach(normalizeAccounts);
    this.unlockedAt = Date.now();
    return true;
  }

  lock() {
    if (Buffer.isBuffer(this.key)) this.key.fill(0);
    this.key = null;
    this.salt = null;
    this.data = null;
    this.unlockedAt = null;
  }

  /** 修改主密码（重新加密） */
  changeMaster(oldPw, newPw) {
    if (!newPw || newPw.length < 6) throw new Error('PASSWORD_TOO_SHORT');
    this.unlock(oldPw);
    const oldKey = this.key;
    const oldSalt = this.salt;
    const newSalt = crypto.randomBytes(16);
    const newKey = this.deriveKey(newPw, newSalt);
    this.key = newKey;
    this.salt = newSalt;
    try {
      this.persist();
    } catch (e) {
      this.key = oldKey;
      this.salt = oldSalt;
      newKey.fill(0);
      throw e;
    }
    if (Buffer.isBuffer(oldKey)) oldKey.fill(0);
    return true;
  }

  // ---------- 条目操作 ----------
  list() {
    if (!this.data) throw new Error('VAULT_LOCKED');
    return this.data.entries.map((e) => cloneEntry(normalizeAccounts(e)));
  }

  get(id) {
    if (!this.data) throw new Error('VAULT_LOCKED');
    const e = this.data.entries.find((x) => x.id === id);
    return e ? cloneEntry(normalizeAccounts(e)) : null;
  }

  upsert(entry) {
    if (!this.data) throw new Error('VAULT_LOCKED');
    const now = new Date().toISOString();
    const entries = this.data.entries;
    const incoming = normalizeAccounts({
      accounts: entry.accounts,
      account: entry.account,
      password: entry.password
    });
    if (entry.id) {
      const idx = entries.findIndex((x) => x.id === entry.id);
      if (idx >= 0) {
        entries[idx] = { ...entries[idx], ...entry, accounts: incoming.accounts, updatedAt: now };
        delete entries[idx].account;
        delete entries[idx].password;
        this.persist();
        return cloneEntry(entries[idx]);
      }
    }
    const record = {
      id: crypto.randomUUID(),
      name: (entry.name || '').trim() || '未命名',
      url: (entry.url || '').trim(),
      accounts: incoming.accounts,
      note: entry.note || '',
      category: (entry.category || '').trim() || '未分类',
      favorite: !!entry.favorite,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null
    };
    entries.unshift(record);
    this.persist();
    return cloneEntry(record);
  }

  remove(id) {
    if (!this.data) throw new Error('VAULT_LOCKED');
    const before = this.data.entries.length;
    this.data.entries = this.data.entries.filter((x) => x.id !== id);
    if (this.data.entries.length !== before) this.persist();
    return true;
  }

  touch(id) {
    if (!this.data) throw new Error('VAULT_LOCKED');
    const e = this.data.entries.find((x) => x.id === id);
    if (e) {
      e.lastUsedAt = new Date().toISOString();
      this.persist();
    }
    return true;
  }

  /** 导出为加密备份（仍是密文，可换机导入） */
  exportTo(targetPath) {
    if (!this.exists()) throw new Error('VAULT_NOT_FOUND');
    if (path.resolve(targetPath) === path.resolve(this.file)) throw new Error('EXPORT_SAME_FILE');
    fs.copyFileSync(this.file, targetPath);
    return targetPath;
  }

  /** 校验备份文件信封结构（不解密），失败抛 BACKUP_INVALID / BACKUP_UNSUPPORTED */
  validateBackupFile(sourcePath) {
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
    } catch {
      throw new Error('BACKUP_INVALID');
    }
    validateEnvelope(raw, 'BACKUP_INVALID');
    return raw;
  }

  /** 从备份导入（覆盖当前库，需随后解锁）；覆盖前自动留一份旧库备份 */
  importFrom(sourcePath) {
    if (this.exists() && path.resolve(sourcePath) === path.resolve(this.file)) {
      throw new Error('IMPORT_SAME_FILE');
    }
    const raw = this.validateBackupFile(sourcePath);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    let backupPath = null;
    if (this.exists()) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      backupPath = this.file + '.pre-import-' + stamp + '.bak';
      fs.copyFileSync(this.file, backupPath);
    }
    const tmp = this.file + '.import.tmp';
    fs.writeFileSync(tmp, JSON.stringify(raw, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.lock();
    return { backupPath };
  }
}

module.exports = { Vault };
