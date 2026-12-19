'use strict';
/**
 * 打包为免安装 Windows 程序（文件夹 + exe）
 * 产物：dist/密匣-<version>-win-x64/密匣.exe
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const OUT_DIR = path.join(ROOT, 'dist', `密匣-${pkg.version}-win-x64`);
const ELECTRON_DIST = path.join(ROOT, 'node_modules', 'electron', 'dist');

function rmrf(p) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

function copyDir(src, dest, filter) {
  fs.mkdirSync(dest, { recursive: true });
  for (const item of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, item.name);
    const d = path.join(dest, item.name);
    if (filter && !filter(s, item)) continue;
    if (item.isDirectory()) copyDir(s, d, filter);
    else fs.copyFileSync(s, d);
  }
}

console.log('▶ 清理输出目录 …');
rmrf(OUT_DIR);
fs.mkdirSync(OUT_DIR, { recursive: true });

console.log('▶ 复制 Electron 运行时 …');
copyDir(ELECTRON_DIST, OUT_DIR, (p) => !p.endsWith('default_app.asar'));

// 语言包只留中文与英文，其余 50 多个 locales 占 38MB，分发时没必要带
const localesDir = path.join(OUT_DIR, 'locales');
if (fs.existsSync(localesDir)) {
  const keep = new Set(['zh-CN.pak', 'en-US.pak']);
  for (const f of fs.readdirSync(localesDir)) {
    if (!keep.has(f)) fs.rmSync(path.join(localesDir, f), { force: true });
  }
}

// 重命名主程序
const srcExe = path.join(OUT_DIR, 'electron.exe');
const exeName = '密匣.exe';
const outExe = path.join(OUT_DIR, exeName);
fs.renameSync(srcExe, outExe);

console.log('▶ 复制应用代码 …');
const APP_DIR = path.join(OUT_DIR, 'resources', 'app');
fs.mkdirSync(APP_DIR, { recursive: true });
for (const f of ['main.js', 'preload.js', 'package.json']) {
  fs.copyFileSync(path.join(ROOT, f), path.join(APP_DIR, f));
}
for (const d of ['core', 'ui', 'resources']) {
  copyDir(path.join(ROOT, d), path.join(APP_DIR, d));
}
// assets 只需要运行期用到的 icon.ico（窗口图标）与 icon.png（托盘）；icon_raw.png 是制图源，不打包
copyDir(path.join(ROOT, 'assets'), path.join(APP_DIR, 'assets'), (p) => path.basename(p) !== 'icon_raw.png');

console.log('▶ 写入 exe 图标与版本信息 …');
try {
  const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');
  const exeData = fs.readFileSync(outExe);
  const exe = NtExecutable.from(exeData, { ignoreCert: true });
  const res = NtExecutableResource.from(exe);

  // 版本信息
  const viList = Resource.VersionInfo.fromEntries(res.entries);
  if (viList.length) {
    const vi = viList[0];
    const [a, b, c] = pkg.version.split('.').map(Number);
    vi.setFileVersion(a, b, c, 0);
    vi.setProductVersion(a, b, c, 0);
    vi.setStringValues({ lang: 1033, codepage: 1200 }, {
      ProductName: '密匣',
      FileDescription: '密匣 · 本地密码保险库',
      CompanyName: 'VaultBox',
      LegalCopyright: 'MIT License',
      OriginalFilename: exeName,
      InternalName: 'VaultBox',
      ProductVersion: pkg.version,
      FileVersion: pkg.version
    });
    vi.outputToResourceEntries(res.entries);
  }

  // 图标
  const icoPath = path.join(ROOT, 'assets', 'icon.ico');
  if (fs.existsSync(icoPath)) {
    const iconFile = Data.IconFile.from(fs.readFileSync(icoPath));
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries, 1, 1033, iconFile.icons.map((i) => i.data)
    );
  }

  res.outputResource(exe);
  fs.writeFileSync(outExe, Buffer.from(exe.generate()));
  console.log('  ✓ 图标与版本信息已写入');
} catch (e) {
  console.warn('  ⚠ 写入资源失败（不影响运行）：' + e.message);
}

// 附上说明文件
const readmeSrc = path.join(ROOT, 'README.md');
if (fs.existsSync(readmeSrc)) fs.copyFileSync(readmeSrc, path.join(OUT_DIR, '使用说明.md'));

const size = fs.readdirSync(OUT_DIR).length;
console.log(`\n✅ 打包完成：${outExe}`);
console.log(`   目录：${OUT_DIR}（${size} 个顶层项）`);

// 生成压缩包便于分发（SmallestSize + 保留顶层文件夹，解压即得一个目录）
const zipPath = path.join(ROOT, 'dist', `密匣-${pkg.version}-win-x64.zip`);
try {
  rmrf(zipPath);
  execFileSync('pwsh', ['-NoProfile', '-Command',
    `Add-Type -AssemblyName System.IO.Compression.FileSystem; ` +
    `[IO.Compression.ZipFile]::CreateFromDirectory('${OUT_DIR}', '${zipPath}', ` +
    `[IO.Compression.CompressionLevel]::SmallestSize, $true)`]);
  console.log(`✅ 压缩包：${zipPath}`);
} catch (e) {
  console.warn('压缩包生成失败：' + e.message);
}
