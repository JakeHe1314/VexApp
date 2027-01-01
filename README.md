# VexApp

Vex 音乐的桌面端。不是把网页塞进浏览器窗口那么简单：托盘、系统媒体键、迷你播放器、任务栏控制、窗口位置记忆、安装包和自动更新都在这套 Electron 壳里。

网页本体来自 [Vex-Music](https://github.com/JakeHe1314/Vex-Music) 的 2027 新年特别版，单文件 `web/index.html` 直接打包进应用；VexApp 负责让它用起来像一个真正的桌面音乐播放器。

<p align="center">
  <img src="docs/mini-player.png" alt="VexApp 迷你播放器" width="420">
</p>

## 下载安装

- [VexApp v0.1.0 安装版](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.0/VexApp-Setup-0.1.0.exe)：推荐，支持桌面快捷方式、开始菜单和自动更新
- [VexApp v0.1.0 便携版](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.0/VexApp-0.1.0-portable.exe)：免安装，双击就能用，不参与自动更新
- [全部 Releases](https://github.com/JakeHe1314/VexApp/releases)

适用于 Windows 10 / 11 x64。目前没有购买商业代码签名，第一次打开时 SmartScreen 可能会拦一下，点“更多信息 → 仍要运行”即可。

## 现在能做什么

- **关闭即隐藏到托盘**：点关闭不会退出，音乐继续放；托盘菜单里可以显示 / 隐藏主界面、播放暂停、上一首、下一首、开关迷你播放器、开机自启和退出。
- **系统媒体键**：键盘上的播放 / 暂停、上一首、下一首、停止键全局可用，窗口藏在后台也能控制。
- **Windows 任务栏缩略图按钮**：把鼠标悬停在任务栏图标上，可以直接上一首 / 播放暂停 / 下一首。
- **迷你播放器**：无边框、无任务栏图标、始终置顶的小窗；显示封面、歌名、歌手、进度条，支持点击进度条和方向键跳转，拖拽移动。点封面或“主界面”回到主窗口。
- **记住窗口位置**：主窗口和迷你播放器分别记住位置、尺寸和最大化状态；换显示器或拔掉副屏后会自动夹回可见区域，不会把窗口丢到屏幕外。
- **开机自启**：托盘菜单一键开关，启动时带 `--hidden` 直接进托盘，不弹主窗口；便携版会指向用户双击的那个 exe，而不是临时解压目录。
- **安装包 + 便携版**：`electron-builder` 同时产出 NSIS 安装包和免安装便携版。
- **自动更新**：打包后的 Windows 安装版通过 GitHub Releases 检查更新（`electron-updater`），下载完成后托盘里出现“重启安装更新”；便携版不参与自动更新。
- **原网页功能原样保留**：玻璃万花筒开场、纸片卡片墙、沉浸歌词、曲库、收藏、本地存储等都还在网页里；VexApp 只通过网页自己的 `window.__VEX__` 接口读取播放状态、发送播放命令。
- **安全边界**：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`；禁止内嵌 webview、禁止任意跳转，外链只交给系统浏览器；权限只放行全屏。迷你播放器只拿两条 IPC 通道，命令走白名单。

## 快速开始

需要 Node.js 18+（推荐 20）。

```bash
npm install
npm start        # 启动 VexApp
npm test         # 运行单元测试
npm run smoke    # 启动 Electron 做一次冒烟自检（Linux 无头环境会自动套 xvfb-run）
```

打包（在 Windows 上最稳）：

```bash
npm run dist     # 产出 Windows NSIS 安装包 + 便携版到 dist/
npm run dist:dir # 只打未压缩目录，用来本地排查打包问题
```

构建产物：

- `dist/VexApp-Setup-0.1.0.exe`：NSIS 安装版，支持桌面快捷方式、开始菜单和自动更新
- `dist/VexApp-0.1.0-portable.exe`：免安装便携版
- `dist/latest.yml` 与 `*.blockmap`：自动更新元数据，发布时需要一起上传

## 怎么用

| 操作 | 位置 |
| --- | --- |
| 关闭主窗口 | 自动隐藏到托盘，音乐继续播放 |
| 显示 / 隐藏主窗口 | 点击托盘图标；或托盘菜单第一项 |
| 播放 / 暂停 | 媒体键、托盘菜单、任务栏缩略图按钮、迷你播放器 |
| 上一首 / 下一首 | `MediaPreviousTrack` / `MediaNextTrack`、托盘、缩略图、迷你播放器 |
| 打开迷你播放器 | 托盘菜单 → 迷你播放器 |
| 拖动迷你播放器 | 按住卡片空白处拖动（按钮和进度条除外） |
| 退出 VexApp | 托盘菜单 → 退出 VexApp |

> 媒体键走 `globalShortcut`，如果系统里别的软件（比如某些录屏 / 音乐工具）先占用了同一个键，启动日志里会提示注册失败，其余功能不受影响。

## 工程结构

```text
VexApp/
├─ main.cjs                  # 主进程：窗口、托盘、媒体键、任务栏按钮、迷你播放器、自启、更新
├─ preload.cjs               # 主窗口只读环境桥（window.vexDesktop）
├─ lib/
│  ├─ media-bridge.cjs       # 读取网页播放状态、生成白名单控制脚本
│  ├─ window-state.cjs       # 窗口位置持久化 + 多屏安全夹取
│  └─ updater.cjs            # electron-updater 封装
├─ mini/
│  ├─ index.html             # 迷你播放器页面
│  ├─ mini.css               # 深色暖橙玻璃卡片样式
│  ├─ mini.js                # 迷你播放器渲染与交互
│  └─ preload.cjs            # 迷你播放器 IPC 桥（只暴露状态订阅和白名单命令）
├─ web/
│  └─ index.html             # Vex 音乐 2027 新年特别版网页本体
├─ build/                    # 应用图标、托盘图标、任务栏缩略图按钮图标
├─ scripts/smoke-test.mjs    # 冒烟自检：启动 → 读取网页状态 → 打开迷你播放器
├─ test/                     # node:test 单元测试
├─ docs/mini-player.png      # 迷你播放器预览图
└─ .github/workflows/build.yml
```

### 和网页端怎么通信

网页端在 `window.__VEX__` 上暴露了 `toggle()`、`step(dir)`、`cur()`、`audio()`、`playing()`、`seek()`。VexApp 不修改网页源码，只做两件事：

1. **读状态**：每秒通过 `webContents.executeJavaScript` 读取只读探针（歌名、歌手、封面、播放状态、进度），清洗后更新托盘提示、任务栏按钮和迷你播放器。
2. **发命令**：媒体键、托盘、迷你播放器统一走白名单命令 `toggle / prev / next / stop / seekRatio`，由主进程在主世界执行；`seekRatio` 会先归一化为 0–1 的数字，避免拼接任意字符串。

这样网页更新时，只要 `window.__VEX__` 这几个接口不变，桌面壳不用跟着改。更新网页本体只需要替换 `web/index.html` 后重新打包。

## 自动更新与发布

仓库带了一个工作流 [`.github/workflows/build.yml`](.github/workflows/build.yml)：

- push 到 `main` / 提 PR：Ubuntu 上跑单元测试，Windows 上构建 NSIS + 便携版并上传 Artifact。
- push 到 `main`：构建完成后，工作流会读取 `package.json` 里的版本号，创建或更新对应 tag（例如 `v0.1.0`）的 GitHub Release，把安装包、便携版、`latest.yml` 和 blockmap 一起挂上去；以后改了版本号再 push，就会自动发新版本。
- 也可以手动触发 `workflow_dispatch`；PR 只跑测试和构建，不会发布 Release。

自动更新配置写在 `package.json` 的 `build.publish` 里（`JakeHe1314/VexApp`）。安装版启动 8 秒后检查一次更新，之后每 6 小时检查一次；断网、代理或 GitHub 限流只写日志，不弹错误框。

> 注意：自动更新只对 NSIS 安装版生效。便携版没有安装器，electron-updater 不会在它上面工作；要自动更新请用安装版。

## 开发自检

`npm run smoke` 会在真实 Electron 里做一轮快速检查并输出一行 JSON：

- 页面能否加载，`window.vexDesktop` 是否暴露；
- 网页 `window.__VEX__` 状态探针能否返回 `ready: true`；
- 迷你播放器窗口能否创建并保持存活；
- 托盘是否初始化成功；
- 媒体键成功注册了几个（Windows 正常应为 4）。

当前环境里单元测试 17 项全过，冒烟自检结果：`ok: true`、`mini: true`、`tray: true`、`shortcuts: 4`。

## 已知限制 / 下一步

- 目前只打 Windows x64 安装包和便携版；macOS / Linux 可以用源码跑 Electron，还没配置打包和签名。
- 没有做商业代码签名，Windows SmartScreen 第一次会拦一下，点“更多信息 → 仍要运行”即可。
- 自动更新代码和状态流转有单元测试覆盖，但还需要在真实 Windows 机器上用两个版本号跑一次端到端升级验证。
- 迷你播放器目前显示封面 / 歌名 / 歌手 / 进度，还没加桌面歌词与音量控制。
- 后续想做的：桌面歌词条、迷你播放器音量与喜欢按钮、全局快捷键自定义、本地音乐文件夹扫描。

## 隐私与安全

- 仓库里不包含任何账号、Cookie、API Key、Token 或本地绝对路径。
- 网页数据（曲库、收藏、主题、登录状态）仍然只存在浏览器 / Electron 的本地 `localStorage` 里，VexApp 不额外上传。
- 主窗口只加载包内的 `web/index.html`；`http/https` 外链交给系统默认浏览器。
- 迷你播放器渲染进程不开放 Node，preload 只暴露 `onState / requestState / command / close`；主进程校验 IPC 发送者和命令白名单。
- 依赖只用官方 `electron`、`electron-builder`、`electron-updater` 和 Node 内置模块。
