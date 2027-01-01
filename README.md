# VexApp

Vex 音乐的 Windows 桌面端。不是把网页塞进浏览器窗口那么简单：托盘、系统媒体键、迷你播放器、**音乐灵动岛**、**真正悬浮在桌面上的原生歌词窗**、任务栏控制、窗口位置记忆、安装包和自动更新都在这套 Electron 壳里。

网页本体来自 [Vex-Music](https://github.com/JakeHe1314/Vex-Music) 的 2027 新年特别版，单文件 `web/index.html` 直接打包进应用；VexApp 负责让它用起来像一个真正的桌面音乐播放器。

当前版本：[v0.1.1](https://github.com/JakeHe1314/VexApp/releases/tag/v0.1.1)（自动更新收口 + Electron 安全加固 + 灵动岛 / 原生桌面歌词）。

<p align="center">
  <img src="docs/widgets-preview.png" alt="VexApp 音乐灵动岛与原生桌面歌词" width="760">
</p>

## 下载安装

- [VexApp v0.1.1 安装版](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.1/VexApp-Setup-0.1.1.exe)：推荐，支持桌面快捷方式、开始菜单和自动更新
- [VexApp v0.1.1 便携版](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.1/VexApp-0.1.1-portable.exe)：免安装，双击就能用，不参与自动更新
- [SHA256SUMS.txt](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.1/SHA256SUMS.txt)：安装版和便携版的 SHA256 校验值
- [全部 Releases](https://github.com/JakeHe1314/VexApp/releases)

适用于 Windows 10 / 11 x64。

### 安装版和便携版怎么选

| 对比 | 安装版（NSIS） | 便携版（portable） |
| --- | --- | --- |
| 适合谁 | 长期使用、想自动升级 | 免安装、放 U 盘或临时体验 |
| 自动更新 | **启用**，后台检查 / 下载，完成后提示重启安装 | **禁用**，托盘提示「便携版请手动下载新版」 |
| 桌面快捷方式 / 开始菜单 | 安装时可以选择创建 | 没有，双击 exe 直接运行 |
| 开机自启 | 指向安装后的 `VexApp.exe` | 指向用户双击的那个便携 exe |
| 卸载 | 控制面板卸载 | 直接删掉 exe |
| 体积 | 安装包约 80 MB | 单文件 exe，约 80 MB |

### SmartScreen 提示

目前没有购买商业代码签名，第一次打开时 Windows SmartScreen 可能会拦一下：点“更多信息 → 仍要运行”即可。安装版以后自动更新到新版本时，同样可能因为未签名被系统提示一次。

### SHA256 校验

Release 页面附带 `SHA256SUMS.txt`。下载后可以在 PowerShell 里核对：

```powershell
Get-FileHash .\VexApp-Setup-0.1.1.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

两边的 64 位十六进制值一致就说明文件下载完整、没有被替换。

### 从 v0.1.0 升级

- **v0.1.0 安装版**：直接打开应用，等 8 秒自动检查更新（或托盘菜单点「检查更新」），发现 v0.1.1 后会自动下载，完成后托盘里点「重启安装更新 v0.1.1」。
- **v0.1.0 便携版**：不会自动更新，直接下载上面的 `VexApp-0.1.1-portable.exe` 覆盖旧文件即可。

> v0.1.0 的源码里还没有完善便携版识别，v0.1.1 起才严格区分安装版 / 便携版 / 开发模式；如果 v0.1.0 便携版被旧逻辑误触发更新，请直接换用 v0.1.1 便携版。

## 现在能做什么

- **关闭即隐藏到托盘**：点关闭不会退出，音乐继续放；托盘菜单里可以显示 / 隐藏主界面、播放暂停、上一首、下一首、开关迷你播放器、开关音乐灵动岛、开关桌面歌词、锁定歌词（鼠标穿透）、检查更新、开机自启和退出。
- **音乐灵动岛**：屏幕顶部悬浮的暖橙玻璃胶囊。平时收起只显示封面、跳动均衡器、歌名歌手和时间；鼠标移上去会平滑展开，露出上一首 / 播放暂停 / 下一首、可点击跳转的进度条、桌面歌词按钮和回主界面按钮。按住空白处可以拖动换位置，移开鼠标自动收回；不占任务栏，始终置顶。
- **原生桌面歌词**：一个真正独立的透明置顶歌词窗，不再依赖浏览器自带的画中画。显示上一行 / 当前行 / 下一行，当前行会跟着播放进度逐字点亮。悬停显示控制条：上一首、播放暂停、下一首、字号 `A− / A+`、锁定、关闭；顶部空白处可拖动，双击歌词也能播放 / 暂停。锁定后歌词窗鼠标穿透（不会挡住桌面操作），去托盘菜单“锁定桌面歌词（鼠标穿透）”取消即可。位置、字号和上次是否开着都会记住。
- **和网页原按钮打通**：网页里原来那个“桌面歌词”按钮现在直接开关原生歌词窗，按钮高亮状态会跟着同步；灵动岛里也放了一个桌面歌词开关。
- **自动更新（仅安装版）**：安装版后台走 `electron-updater` 检查、下载、重启安装；便携版完全不加载 electron-updater，只在托盘提示手动下载；开发模式直接关闭。更新状态机统一为 `idle / checking / available / downloading / downloaded / error`，渲染层只显示只读提示，检查、重试、重启安装、手动下载都在托盘菜单里操作。
- **系统媒体键**：键盘上的播放 / 暂停、上一首、下一首、停止键全局可用，窗口藏在后台也能控制。
- **Windows 任务栏缩略图按钮**：把鼠标悬停在任务栏图标上，可以直接上一首 / 播放暂停 / 下一首。
- **迷你播放器**：无边框、无任务栏图标、始终置顶的小窗；显示封面、歌名、歌手、进度条，支持点击进度条和方向键跳转，拖拽移动。点封面或“主界面”回到主窗口。
- **记住窗口位置**：主窗口、迷你播放器、音乐灵动岛和桌面歌词各自记住位置和尺寸；换显示器或拔掉副屏后会自动夹回可见区域，不会把窗口丢到屏幕外。
- **开机自启**：托盘菜单一键开关，启动时带 `--hidden` 直接进托盘，不弹主窗口；便携版会指向用户双击的那个 exe，而不是临时解压目录。
- **安装包 + 便携版**：`electron-builder` 同时产出 NSIS 安装包和免安装便携版；发布前自动校验 `latest.yml`、`.blockmap`、两个 exe 和 `SHA256SUMS.txt`。
- **原网页功能原样保留**：玻璃万花筒开场、纸片卡片墙、沉浸歌词、曲库、收藏、本地存储等都还在网页里；VexApp 只通过网页自己的 `window.__VEX__` 接口读取播放状态和歌词行、发送播放命令。
- **安全边界**：所有窗口强制 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`；禁止内嵌 webview 和任意跳转，外链只放行 `https:` / `mailto:` 并交给系统浏览器；权限只放行主窗口全屏；各窗口用独立的最小 preload 桥；主窗口加入基础 CSP（禁 eval、外部脚本、iframe、object/embed，内联脚本为了单文件页面保留）。

## 界面预览

<p align="center">
  <img src="docs/island.png" alt="音乐灵动岛收起态" width="376">
  <img src="docs/island-expanded.png" alt="音乐灵动岛展开态" width="476">
</p>

<p align="center">
  <img src="docs/lyrics.png" alt="原生桌面歌词" width="720">
</p>

<p align="center">
  <img src="docs/mini-player.png" alt="迷你播放器" width="404">
</p>

## 快速开始

需要 Node.js 18+（推荐 20）。

```bash
npm install
npm start              # 启动 VexApp
npm test               # 运行单元测试
npm run smoke          # 启动 Electron 做一次冒烟自检（Linux 无头环境会自动套 xvfb-run）
npm run check:security # 扫描仓库里的密钥、本地绝对路径和调试文件
```

想重新生成 README 里的自检截图，可以带上截图目录跑冒烟（Linux / macOS 写法）：

```bash
VEXAPP_SMOKE_SHOT_DIR=docs npm run smoke
# 产物：mini-player.png / island.png / island-expanded.png / lyrics.png / main.png
```

打包（在 Windows 上最稳）：

```bash
npm run dist             # 产出 Windows NSIS 安装包 + 便携版到 dist/
npm run verify:release   # 校验 latest.yml / blockmap / 双 exe 并生成 SHA256SUMS.txt
npm run dist:dir         # 只打未压缩目录，用来本地排查打包问题
```

构建产物（当前版本号 `0.1.1`）：

- `dist/VexApp-Setup-0.1.1.exe`：NSIS 安装版，支持桌面快捷方式、开始菜单和自动更新
- `dist/VexApp-0.1.1-portable.exe`：免安装便携版
- `dist/latest.yml`：自动更新元数据（version、安装包路径、sha512、size）
- `dist/VexApp-Setup-0.1.1.exe.blockmap`：安装版差分更新块索引
- `dist/SHA256SUMS.txt`：两个 exe 的 SHA256 校验值

## 怎么用

| 操作 | 位置 |
| --- | --- |
| 关闭主窗口 | 自动隐藏到托盘，音乐继续播放 |
| 显示 / 隐藏主窗口 | 点击托盘图标；或托盘菜单第一项 |
| 播放 / 暂停 | 媒体键、托盘菜单、任务栏缩略图按钮、迷你播放器、灵动岛、桌面歌词（双击歌词也行） |
| 上一首 / 下一首 | `MediaPreviousTrack` / `MediaNextTrack`、托盘、缩略图、迷你播放器、灵动岛、桌面歌词 |
| 打开迷你播放器 | 托盘菜单 → 迷你播放器 |
| 拖动迷你播放器 | 按住卡片空白处拖动（按钮和进度条除外） |
| 开关音乐灵动岛 | 托盘菜单 → 音乐灵动岛 |
| 展开灵动岛 | 鼠标移到顶部胶囊上；移开鼠标自动收起 |
| 拖动灵动岛 | 按住胶囊空白处拖动 |
| 开关桌面歌词 | 托盘菜单 → 桌面歌词；网页或灵动岛里的歌词按钮也可以 |
| 拖动桌面歌词 | 按住歌词窗顶部空白处拖动 |
| 调歌词字号 | 悬停歌词窗 → 控制条里的 `A− / A+` |
| 锁定桌面歌词 | 悬停歌词窗 → 锁按钮；或在托盘菜单勾选“锁定桌面歌词（鼠标穿透）” |
| 检查更新（安装版） | 托盘菜单 → 检查更新；下载完成后 → 重启安装更新 vX |
| 更新失败处理（安装版） | 托盘菜单 → 重试检查更新 / 手动下载新版 |
| 便携版更新 | 托盘菜单 → 便携版请手动下载新版（打开 Releases 页面） |
| 退出 VexApp | 托盘菜单 → 退出 VexApp |

> 媒体键走 `globalShortcut`，如果系统里别的软件（比如某些录屏 / 音乐工具）先占用了同一个键，启动日志里会提示注册失败，其余功能不受影响。

## 工程结构

```text
VexApp/
├─ main.cjs                  # 主进程：窗口、托盘、媒体键、任务栏按钮、迷你播放器、灵动岛、桌面歌词、更新与安全策略
├─ preload.cjs               # 主窗口白名单桥：环境信息、桌面歌词开关、只读更新状态
├─ lib/
│  ├─ media-bridge.cjs       # 读取网页播放状态和歌词行、生成白名单控制脚本
│  ├─ window-state.cjs       # 窗口位置持久化 + 多屏安全夹取
│  ├─ runtime.cjs            # 运行形态识别：installed / portable / dev
│  ├─ updater.cjs            # electron-updater 封装 + 更新状态机（仅安装版启用）
│  ├─ security.cjs           # 安全 webPreferences、外链协议白名单、CSP 常量
│  └─ update-notice.cjs      # 渲染层只读更新提示文案与注入脚本
├─ mini/                     # 迷你播放器页面 / 样式 / 交互 / preload
├─ island/                   # 音乐灵动岛页面 / 样式 / 交互 / preload
├─ lyrics/                   # 原生桌面歌词页面 / 样式 / 交互 / preload
├─ web/
│  └─ index.html             # Vex 音乐 2027 新年特别版网页本体（两处桌面歌词桥接 + CSP meta）
├─ build/                    # 应用图标、托盘图标、任务栏缩略图按钮图标
├─ scripts/
│  ├─ smoke-test.mjs         # 冒烟自检：启动 → 读取网页状态 → 打开三个辅助窗口 → 校验更新状态
│  ├─ verify-release.mjs     # 校验 latest.yml / blockmap / exe，并生成 SHA256SUMS.txt
│  └─ security-scan.mjs      # 仓库密钥、本地路径、调试文件扫描
├─ test/                     # node:test 单元测试
├─ docs/                     # README 预览图与 release-notes/v0.1.1.md
└─ .github/workflows/build.yml
```

### 和网页端怎么通信

网页端在 `window.__VEX__` 上暴露了 `toggle()`、`step(dir)`、`cur()`、`audio()`、`playing()`、`seek()` 和歌词表 `LYR`。VexApp 基本不改网页主体，只做三件事：

1. **读状态和歌词**：每 500ms 通过 `webContents.executeJavaScript` 执行只读探针（歌名、歌手、封面、播放状态、进度），并在页面内用二分查找从 `LYR[当前歌曲]` 里定位当前歌词行，顺手过滤掉“作词 / 作曲 / 编曲 / 制作人”等制作信息。探针只读，不改页面。
2. **发命令**：媒体键、托盘、迷你播放器、灵动岛、桌面歌词统一走白名单命令 `toggle / prev / next / stop / seekRatio`，由主进程在主世界执行；`seekRatio` 会先归一化为 0–1 的数字，避免拼接任意字符串。
3. **桌面歌词按钮桥接**：`web/index.html` 里只加了两处很小的代码——原来的“桌面歌词”按钮在 Electron 里调用 `window.vexDesktop.toggleLyrics()` 打开原生歌词窗，并监听原生歌词窗开关来同步按钮高亮。网页里原本的浏览器画中画实现仍然保留，普通浏览器打开时还是原来的行为。

主窗口右下角的更新提示由主进程在页面加载后注入一个独立的小提示节点，只读取 `window.vexDesktop.getUpdateStatus()` / `onUpdateStatus()`；它不修改播放逻辑、主题或纸片播放栏，也不提供更新操作按钮。

这样网页更新时，只要 `window.__VEX__` 这几个接口（包括 `LYR`）和桌面歌词按钮的挂载点还在，桌面壳就不用跟着大改；替换网页本体后重新确认这两处桥接和 CSP 即可。

## 自动更新与发布

### 运行形态

主进程通过 `lib/runtime.cjs` 判断当前形态：

| 形态 | 判断方式 | 自动更新 |
| --- | --- | --- |
| `installed` | 已打包 + Windows + 没有 `PORTABLE_EXECUTABLE_FILE` / `PORTABLE_EXECUTABLE_DIR` | 启用 |
| `portable` | 已打包 + Windows + 存在便携版环境变量 | 禁用，提示「便携版请手动下载新版」 |
| `dev` | 未打包，或 Linux / macOS 源码运行 | 禁用 |

`window.vexDesktop.getUpdateStatus()` 返回 `{ runtime: { mode, autoUpdate, manualDownloadUrl }, update: {...} }`，只读；`onUpdateStatus(callback)` 订阅变化。渲染层不暴露任何检查更新、下载或安装更新的方法。

### 状态机

| 状态 | 含义 | 渲染层提示（安装版） | 托盘操作 |
| --- | --- | --- | --- |
| `idle` | 初始 / 已是最新版本 | 不显示 | 检查更新 / 已是最新版本（再检查一次） |
| `checking` | 正在检查 | 不显示 | 正在检查更新… |
| `available` | 发现新版本，准备下载 | 发现新版本 vX，正在准备下载… | 发现新版本，准备下载… |
| `downloading` | 下载中（带百分比） | 正在下载更新 vX 42%… | 正在下载更新… |
| `downloaded` | 下载完成 | 请到托盘菜单点击「重启安装更新」 | 重启安装更新 vX |
| `error` | 检查 / 下载 / 安装失败 | 更新失败：请到托盘菜单点击「重试检查更新」或「手动下载新版」 | 重试检查更新 / 手动下载新版 |

便携版的托盘入口是「便携版请手动下载新版」，直接打开 GitHub Releases 最新页面；开发模式显示「开发模式 · 自动更新已关闭」。公开仓库不需要配置 token，安装版的自动更新只读取公开 Release 的 `latest.yml`。

### 发布工作流

仓库带了一个工作流 [`.github/workflows/build.yml`](.github/workflows/build.yml)：

- push 到 `main` / 提 PR：Ubuntu 上跑单元测试和 `npm run check:security`；Windows 上构建 NSIS + 便携版。
- 构建后运行 `scripts/verify-release.mjs`：校验 `latest.yml` 的 version / path / sha512 / size 与 `VexApp-Setup-0.1.1.exe` 一致，确认 `VexApp-Setup-0.1.1.exe.blockmap` 和 `VexApp-0.1.1-portable.exe` 存在，生成 `SHA256SUMS.txt`。
- push 到 `main`：工作流创建或更新对应 tag（例如 `v0.1.1`）的 GitHub Release，上传两个 exe、`latest.yml`、安装版 `.blockmap` 和 `SHA256SUMS.txt`，并用 `gh release view --json assets` 再核对一遍资产是否齐全；Release Notes 优先读取 `docs/release-notes/v<version>.md`。
- 也可以手动触发 `workflow_dispatch`；PR 只跑测试和构建，不会发布 Release。

自动更新配置写在 `package.json` 的 `build.publish` 里（`JakeHe1314/VexApp`）。安装版启动 8 秒后检查一次更新，之后每 6 小时检查一次；断网、代理或 GitHub 限流进入 `error` 状态，只在托盘和右下角提示里给重试 / 手动下载入口，不弹阻塞对话框。

> 注意：自动更新只对 NSIS 安装版生效。便携版没有安装器，v0.1.1 起已彻底禁用 electron-updater，不会尝试自替换；要自动更新请用安装版。

## 安全加固

- **BrowserWindow**：四个窗口（主窗口、迷你播放器、音乐灵动岛、桌面歌词）全部通过 `createSecureWebPreferences()` 创建，强制 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`、`allowRunningInsecureContent: false`、`webviewTag: false`、`nodeIntegrationInWorker: false`、`nodeIntegrationInSubFrames: false`、`safeDialogs: true`。
- **preload 白名单**：
  - 主窗口 `preload.cjs`：环境信息、`toggleLyrics / onLyricsState`、只读 `getUpdateStatus / onUpdateStatus`
  - 迷你播放器：`onState / requestState / command / close`
  - 灵动岛：`onState / requestState / command / setExpanded`
  - 桌面歌词：`onState / requestState / command / setLocked / close`
  - 任何一个 preload 都不把 `ipcRenderer`、`require` 或文件系统暴露给页面；主进程逐个校验 IPC 发送者。
- **外链与跳转**：全局拦截 `will-navigate`、`will-redirect` 和 `setWindowOpenHandler`；站内只允许当前页面和 hash 变化，外链只允许 `https:` / `mailto:` 并交给 `shell.openExternal`，`http:`、`file:`、`javascript:`、`data:` 等一律拒绝。
- **权限**：只允许主窗口申请 `fullscreen`，其他权限和辅助窗口的申请全部拒绝。
- **CSP**：主窗口单文件网页包含 46 段内联脚本、28 段内联样式和 114 处 `style` 属性，直接禁掉内联脚本会把整个网页拆坏，所以采用“保留 `script-src/style-src 'unsafe-inline'`、去掉 `unsafe-eval`、禁止外部脚本 / iframe / object / base 改写 / 表单提交”的基础 CSP；迷你播放器、灵动岛、桌面歌词使用 `default-src 'none'; script-src 'self'; style-src 'self'` 的严格 CSP。
- **仓库卫生**：`npm run check:security` 检查密钥、私钥、GitHub / Slack / OpenAI 风格的 token、本地绝对路径和调试文件；`.gitignore` 也挡住了 `.env`、证书私钥、日志和 IDE 目录。
- **公开仓库**：源码、构建脚本和 workflow 里都不包含任何 token；Release 发布使用 GitHub Actions 自带的 `GITHUB_TOKEN`。

## 开发自检

`npm run smoke` 会在真实 Electron 里做一轮快速检查并输出一行 JSON：

- 页面能否加载，`window.vexDesktop` 是否暴露且带原生桌面歌词开关和只读更新状态 API；
- 网页 `window.__VEX__` 状态探针能否返回 `ready: true`（含歌词字段 `lyric`）；
- 主窗口 CSP 下页面 JS 仍正常运行，更新提示节点已注入；
- 读取更新快照：开发模式下 `runtime.mode: "dev"`、`supported: false`、`state: "idle"`；
- 迷你播放器、音乐灵动岛、原生桌面歌词三个窗口能否创建并保持存活；
- 托盘是否初始化成功；
- 媒体键成功注册了几个（Windows 正常应为 4）。

当前环境（Linux + xvfb）里单元测试 39 项全过，`npm run check:security` 通过；冒烟自检结果：`ok: true`、`mini: true`、`island: true`、`lyrics: true`、`updateOk: true`、`notice: true`、`tray: true`、`shortcuts: 4`。`dist:dir` 验证过 `island/`、`lyrics/` 都已打进 `app.asar`，真实鼠标移入灵动岛时窗口宽度会从 376 平滑展开到 476。

## 已知限制 / 下一步

- 目前只打 Windows x64 安装包和便携版；macOS / Linux 可以用源码跑 Electron，还没配置打包和签名。
- 没有做商业代码签名，Windows SmartScreen 第一次会拦一下，点“更多信息 → 仍要运行”即可。
- 安装版自动更新依赖 GitHub Releases 可访问；如果网络被代理或限流阻断，托盘会停在 `error` 状态，可以重试或手动下载安装包覆盖安装。
- v0.1.0 便携版没有运行形态识别，升级请直接下载 v0.1.1 便携版，不要依赖它的自动更新。
- Windows 真机上的 `0.1.0 → 0.1.1` 升级链路、多显示器缩放和歌词窗鼠标穿透锁定还需要在真实 Windows 桌面再点一遍确认。
- 桌面歌词目前按行时间均分做逐字点亮，还没做逐字 LRC 时间轴和双语歌词。
- 后续想做的：迷你播放器音量与喜欢按钮、灵动岛固定展开模式、全局快捷键自定义、本地音乐文件夹扫描。

## 隐私与安全

- 仓库里不包含任何账号、Cookie、API Key、Token 或本地绝对路径。
- 网页数据（曲库、收藏、主题、登录状态）仍然只存在浏览器 / Electron 的本地 `localStorage` 里，VexApp 不额外上传。
- 主窗口只加载包内的 `web/index.html`；`https` / `mailto` 外链交给系统默认浏览器，其他协议直接拦截。
- 主进程校验 IPC 发送者是不是对应窗口，命令只放行 `toggle / prev / next / stop / seekRatio` 和各自的窗口控制指令；封面只接受 `https:` / `data:` 地址。
- 依赖只用官方 `electron`、`electron-builder`、`electron-updater` 和 Node 内置模块。
