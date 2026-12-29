'use strict';

const {
  app, BrowserWindow, ipcMain, clipboard, Tray, Menu, nativeImage,
  shell, globalShortcut, dialog, powerMonitor
} = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { Vault } = require('./core/vault');

const APP_NAME = '密匣';
const DATA_DIR = (() => {
  const arg = process.argv.find((a) => a.startsWith('--data-dir='));
  if (arg) return arg.slice('--data-dir='.length);
  if (process.env.VAULTBOX_DATA_DIR) return process.env.VAULTBOX_DATA_DIR;
  return path.join(app.getPath('appData'), 'VaultBox');
})();
const VAULT_FILE = path.join(DATA_DIR, 'vault.dat');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

let win = null;
let tray = null;
let clipboardTimer = null;
let idleTimer = null;
let lastCaptured = null;   // 最近一次从浏览器抓取的 { url, browser, title }

// 调试用：--dpi=1.25 强制缩放，验证不同显示比例下的点击命中
const dpiArg = process.argv.find((a) => a.startsWith('--dpi='));
if (dpiArg) app.commandLine.appendSwitch('force-device-scale-factor', dpiArg.slice('--dpi='.length));

const vault = new Vault(VAULT_FILE);

/* ------------------------------ 设置 ------------------------------ */
const DEFAULT_SETTINGS = {
  clipboardClearSeconds: 30,   // 0 = 不自动清除
  autoLockMinutes: 10,         // 0 = 不自动锁定
  closeToTray: true,
  launchAtLogin: false,
  alwaysOnTop: false,          // true = 窗口总在最前；默认关闭，像普通窗口一样
  plainPasswords: false        // true = 密码明文显示；false（默认）= 密文显示，按需逐条查看
};

function readSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  if (Object.prototype.hasOwnProperty.call(patch, 'launchAtLogin')) {
    applyAutoLaunch(next.launchAtLogin);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'autoLockMinutes')) {
    startIdleWatcher();
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'alwaysOnTop') && win) {
    win.setAlwaysOnTop(next.alwaysOnTop !== false, 'screen-saver');
  }
  return next;
}

function applyAutoLaunch(enable) {
  try {
    app.setLoginItemSettings({ openAtLogin: !!enable, path: process.execPath, args: ['--hidden'] });
  } catch { /* 打包前后环境差异忽略 */ }
}

/* ------------------------------ 剪贴板 ------------------------------ */
function copyToClipboard(text, secret) {
  clipboard.writeText(text || '');
  if (clipboardTimer) { clearTimeout(clipboardTimer); clipboardTimer = null; }
  if (!secret) return true;
  const seconds = Number(readSettings().clipboardClearSeconds) || 0;
  if (seconds > 0) {
    clipboardTimer = setTimeout(() => {
      try {
        if (clipboard.readText() === (text || '')) clipboard.clear();
      } catch { /* ignore */ }
      clipboardTimer = null;
    }, seconds * 1000);
  }
  return true;
}

/* ------------------------------ 浏览器地址抓取 ------------------------------ */
function captureBrowserUrl() {
  return new Promise((resolve) => {
    const script = app.isPackaged
      ? path.join(process.resourcesPath, 'resources', 'capture-browser.ps1')
      : path.join(__dirname, 'resources', 'capture-browser.ps1');
    const fallback = path.join(__dirname, 'resources', 'capture-browser.ps1');
    const target = fs.existsSync(script) ? script : fallback;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', target],
      { timeout: 8000, windowsHide: true },
      (err, stdout) => {
        if (err && !stdout) return resolve({ ok: false, reason: 'capture-failed' });
        const lines = String(stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            const parsed = JSON.parse(lines[i]);
            return resolve(parsed);
          } catch { /* 继续向上找 */ }
        }
        resolve({ ok: false, reason: 'parse-failed' });
      }
    );
  });
}

/* ------------------------------ 自动锁定 ------------------------------ */
function lockVault(reason = 'manual') {
  if (!vault.isUnlocked) return false;
  vault.lock();
  if (win && !win.isDestroyed()) {
    try { win.webContents.send('vault:locked', { reason }); } catch { /* 忽略窗口已关闭 */ }
  }
  return true;
}

function startIdleWatcher() {
  if (idleTimer) clearInterval(idleTimer);
  idleTimer = setInterval(() => {
    const minutes = Number(readSettings().autoLockMinutes) || 0;
    if (!minutes || !vault.isUnlocked) return;
    let idle = 0;
    try { idle = powerMonitor.getSystemIdleTime(); } catch { idle = 0; }
    if (idle >= minutes * 60) lockVault('idle');
  }, 20000);
}

/* ------------------------------ 窗口 ------------------------------ */
function createWindow() {
  win = new BrowserWindow({
    width: 1140,
    height: 740,
    minWidth: 940,
    minHeight: 620,
    frame: false,
    show: false,
    backgroundColor: '#0b0d12',
    title: APP_NAME,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // 置顶：避免其他常驻置顶窗口（提醒、悬浮窗）盖在弹窗上，导致点击落在别人身上
  win.setAlwaysOnTop(readSettings().alwaysOnTop !== false, 'screen-saver');
  win.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) win.show();
    devShot();
  });

  win.on('close', (e) => {
    if (readSettings().closeToTray && !app.__quitting) {
      e.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => { win = null; });

  win.webContents.setWindowOpenHandler(({ url }) => {
    // 仅允许 http/https 外链交给系统浏览器，拒绝 file:/javascript:/smb: 等危险协议
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return { action: 'deny' };
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      shell.openExternal(parsed.toString());
    }
    return { action: 'deny' };
  });
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/* ------------------------------ 托盘 ------------------------------ */
function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  let image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) image = nativeImage.createEmpty();
  tray = new Tray(image.resize({ width: 20, height: 20 }));
  tray.setToolTip('密匣 · 本地密码保险库');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开密匣', click: showWindow },
    {
      label: '保存当前网站账号  (Ctrl+Alt+S)',
      click: () => triggerCaptureAndSave()
    },
    { type: 'separator' },
    {
      label: '锁定保险库',
      click: () => {
        lockVault('manual');
        showWindow();
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => { app.__quitting = true; app.quit(); }
    }
  ]));
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

/** 托盘 / 全局热键：抓当前浏览器地址 → 弹窗并预填 */
async function triggerCaptureAndSave() {
  const captured = await captureBrowserUrl();
  const clip = clipboard.readText() || '';
  showWindow();
  if (captured && captured.ok) {
    lastCaptured = captured;
    win.webContents.send('capture:prefill', { ...captured, clipboard: clip });
  } else {
    win.webContents.send('capture:prefill', { ok: false, reason: captured.reason, clipboard: clip });
  }
}

/* ------------------------------ IPC ------------------------------ */
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  });
}

handle('vault:status', () => ({
  exists: vault.exists(),
  unlocked: vault.isUnlocked,
  version: app.getVersion(),
  dataDir: DATA_DIR
}));

handle('vault:setup', (password) => {
  vault.createMaster(password);
  return { unlocked: true };
});

handle('vault:unlock', (password) => {
  vault.unlock(password);
  return { unlocked: true };
});

handle('vault:lock', () => {
  // 无论谁触发锁定，都通知界面回到解锁页，避免界面显示已解锁而保险库已锁
  lockVault('ipc');
  return true;
});

handle('vault:list', () => vault.list());
handle('vault:save', (entry) => vault.upsert(entry));
handle('vault:delete', (id) => vault.remove(id));
handle('vault:touch', (id) => vault.touch(id));
handle('vault:changePassword', ({ oldPassword, newPassword }) => vault.changeMaster(oldPassword, newPassword));

handle('clip:write', ({ text, secret }) => copyToClipboard(text, secret));
handle('clip:read', () => clipboard.readText() || '');

handle('browser:capture', async () => {
  const captured = await captureBrowserUrl();
  if (captured && captured.ok) lastCaptured = captured;
  return captured;
});

handle('settings:get', () => readSettings());
handle('settings:set', (patch) => writeSettings(patch));

handle('app:openExternal', (url) => {
  if (!/^https?:\/\//i.test(url)) throw new Error('INVALID_URL');
  return shell.openExternal(url);
});

handle('app:openDataDir', () => shell.openPath(DATA_DIR));

handle('app:export', async () => {
  const res = await dialog.showSaveDialog(win, {
    title: '导出加密备份',
    defaultPath: `vaultbox-backup-${new Date().toISOString().slice(0, 10)}.dat`,
    filters: [{ name: '密匣备份', extensions: ['dat'] }]
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  vault.exportTo(res.filePath);
  return { canceled: false, path: res.filePath };
});

handle('app:import', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: '选择密匣备份文件',
    properties: ['openFile'],
    filters: [{ name: '密匣备份', extensions: ['dat'] }]
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };
  const source = res.filePaths[0];
  try {
    vault.validateBackupFile(source);
  } catch (e) {
    throw new Error(e.message || 'BACKUP_INVALID');
  }
  const confirm = await dialog.showMessageBox(win, {
    type: 'warning',
    title: '导入加密备份',
    message: '导入会替换当前保险库',
    detail: '当前保险库会自动备份为 vault.dat.pre-import-*.bak。\n导入后需要使用该备份对应的主密码解锁。',
    buttons: ['导入并替换', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  });
  if (confirm.response !== 0) return { canceled: true };
  const result = vault.importFrom(source);
  return { canceled: false, path: source, backupPath: result.backupPath };
});

handle('win:minimize', () => { win.minimize(); });
// 打开弹窗前把窗口抬到最前，防止被其他置顶窗口遮住导致点击落空
handle('win:raise', () => {
  if (!win) return false;
  try {
    if (readSettings().alwaysOnTop !== false) {
      win.setAlwaysOnTop(false);
      win.setAlwaysOnTop(true, 'screen-saver');
      if (typeof win.moveTop === 'function') win.moveTop();
    }
    if (!win.isVisible()) win.show();
    win.focus();
  } catch { /* 忽略平台差异 */ }
  return true;
});
handle('win:maximize', () => {
  if (win.isMaximized()) win.unmaximize(); else win.maximize();
  return win.isMaximized();
});
handle('win:close', () => {
  if (readSettings().closeToTray) win.hide(); else { app.__quitting = true; app.quit(); }
});

handle('app:captureAndSave', () => { triggerCaptureAndSave(); return true; });

/* ------------------------------ 开发期截图钩子 ------------------------------ */
function devShot() {
  const shotArg = process.argv.find((a) => a.startsWith('--shot='));
  if (!shotArg || !win) return;
  const out = shotArg.slice('--shot='.length);
  const jsArg = process.argv.find((a) => a.startsWith('--js='));

  win.webContents.once('did-finish-load', async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(900);
    if (jsArg) {
      try {
        const code = fs.readFileSync(jsArg.slice('--js='.length), 'utf8');
        const result = await win.webContents.executeJavaScript(code, true);
        if (result !== undefined) console.log('DEV_JS_RESULT', typeof result === 'string' ? result : JSON.stringify(result));
      } catch (e) {
        console.error('DEV_JS_ERROR', e.message);
      }
      await wait(500);
      console.log('DEV_WIN_STATE', JSON.stringify({ minimized: win.isMinimized(), maximized: win.isMaximized(), visible: win.isVisible(), onTop: win.isAlwaysOnTop() }));

      // 可选：用真实输入事件点击指定坐标（CSS px），验证命中检测
      const clickArg = process.argv.find((a) => a.startsWith('--click='));
      if (clickArg) {
        const [cx, cy] = clickArg.slice('--click='.length).split(',').map(Number);
        win.webContents.sendInputEvent({ type: 'mouseMove', x: cx, y: cy });
        await wait(120);
        win.webContents.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'left', clickCount: 1 });
        await wait(70);
        win.webContents.sendInputEvent({ type: 'mouseUp', x: cx, y: cy, button: 'left', clickCount: 1 });
        console.log('DEV_CLICK', JSON.stringify({ x: cx, y: cy }));
        await wait(600);
      }

      const afterArg = process.argv.find((a) => a.startsWith('--js-after='));
      if (afterArg) {
        try {
          const code2 = fs.readFileSync(afterArg.slice('--js-after='.length), 'utf8');
          const r2 = await win.webContents.executeJavaScript(code2, true);
          console.log('DEV_JS_AFTER', typeof r2 === 'string' ? r2 : JSON.stringify(r2));
        } catch (e) {
          console.error('DEV_JS_AFTER_ERROR', e.message);
        }
        await wait(400);
      }
      await wait(1200);
    }
    const img = await win.webContents.capturePage();
    fs.writeFileSync(out, img.toPNG());
    console.log('SHOT_SAVED', out);
    if (process.argv.includes('--keep')) {
      console.log('DEV_KEEP 窗口保持打开');
      return;
    }
    app.__quitting = true;
    setTimeout(() => app.quit(), 150);
  });
}

/* ------------------------------ 生命周期 ------------------------------ */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());

  app.whenReady().then(() => {
    app.setAppUserModelId('com.vaultbox.app');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    createWindow();
    createTray();
    startIdleWatcher();
    try { globalShortcut.register('Control+Alt+S', () => triggerCaptureAndSave()); } catch { /* 热键被占用时忽略 */ }
    // 系统锁屏/休眠/关机时立即锁定，避免设备无人看管期间保持解锁
    try {
      powerMonitor.on('lock-screen', () => lockVault('lock-screen'));
      powerMonitor.on('suspend', () => lockVault('suspend'));
      powerMonitor.on('shutdown', () => lockVault('shutdown'));
    } catch { /* 老系统不支持时忽略 */ }
    applyAutoLaunch(readSettings().launchAtLogin);
  });

  app.on('before-quit', () => { app.__quitting = true; });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (clipboardTimer) clearTimeout(clipboardTimer);
    if (idleTimer) clearInterval(idleTimer);
  });
  app.on('window-all-closed', () => { /* 常驻托盘 */ });
  app.on('activate', () => showWindow());
}

