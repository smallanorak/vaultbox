# scripts

构建与测试脚本，只保留当前版本仍在用的部分。

## 构建

| 脚本 | 用途 |
| --- | --- |
| `pack.js` | 打包免安装版：复制 Electron 运行时、`electron.exe` → `密匣.exe`、内嵌 app 到 `resources/app`、resedit 写图标与版本信息、压缩 zip。产物在 `dist/` |
| `make-icon.ps1` | `assets/icon.png` → 多尺寸 `assets/icon.ico` |
| `selftest.js` | 保险库核心自测：建库、错密码拒绝、解锁、改密、删除 |

```powershell
node scripts\pack.js          # 打包
node scripts\selftest.js      # 核心逻辑自测
```

## 截图（shots）

配合主进程开发钩子生成界面截图，产物写入 `screenshots/`。

```powershell
# 1) 造演示数据（新建空测试库）
node_modules\electron\dist\electron.exe . --data-dir=scripts\_demo --shot=scripts\_x.png --js=scripts\shots\seed-demo.js
# 2) 截详情页：明文 / 密文
node_modules\electron\dist\electron.exe . --data-dir=scripts\_demo --shot=screenshots\07-明文显示.png --js=scripts\shots\detail-plain.js
node_modules\electron\dist\electron.exe . --data-dir=scripts\_demo --shot=screenshots\08-密文显示.png --js=scripts\shots\detail-masked.js
# 3) 截新建弹窗
node_modules\electron\dist\electron.exe . --data-dir=scripts\_demo2 --shot=screenshots\04-新建条目.png --js=scripts\shots\form-new.js
```

## 命中测试（verify-click-hit）

**这是排查「点了没反应」的关键工具。** 它不改界面、不注入假事件，而是直接对窗口发 `WM_NCHITTEST`，看系统把某个坐标判定成什么：

- `HTCLIENT` = 点击会进到页面，正常
- `HTCAPTION` = 被当成标题栏拖动区，**点击会被系统吃掉，页面收不到 click**

凡是铺在标题栏以外的元素，只要带了 `-webkit-app-region: drag`，就会把整片区域变成拖拽区（`pointer-events: none` 不能解除）。历史上弹窗所有按钮失灵就是这个原因。

```powershell
# 用打包好的 exe 跑（会建临时库、打开新建弹窗、逐点检查并真实点击保存）
powershell -ExecutionPolicy Bypass -File scripts\verify-click-hit.ps1
# 期望：每个控件都是「HTCLIENT 可点」，最后一行「打包版真实点击『保存』成功落库」
```

## 冒烟（smoke）

同样走开发钩子，验证关键点击链路。`entry-fill.js` 填表并返回「保存」按钮坐标，配合 `--click` 触发真实鼠标事件，再由 `entry-check.js` 读回结果。

```powershell
node_modules\electron\dist\electron.exe . --data-dir=scripts\_smoke --shot=scripts\_x.png `
  --js=scripts\smoke\entry-fill.js --click=835,613 --js-after=scripts\smoke\entry-check.js
# 期望：DEV_JS_AFTER {"modalHidden":true,"count":1,...}

node_modules\electron\dist\electron.exe . --data-dir=scripts\_smoke --shot=scripts\_x.png --js=scripts\smoke\toggle-mode.js
# 期望：明文 / 密文切换后按钮态与密码文本符合预期
```

注意：
- 测试一律用 `--data-dir` 指向临时目录，不要指向 `%APPDATA%\VaultBox`（那是真实数据）。
- 连续启动前先 `Get-Process 密匣,electron | Stop-Process -Force`，否则单实例锁会互相抢占。
- 后台启动建议 `Start-Process ... -RedirectStandardOutput`，前台 `| Select-Object` 有时不产出日志。
- 测试完删掉 `scripts\_demo*`、`scripts\_smoke*`、`scripts\_x.png` 等临时产物。
