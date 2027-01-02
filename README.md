# VexApp

Vex 音乐的 Windows 桌面版。把 `web/index.html` 这个单文件网页音乐播放器装进 Electron 里，然后补齐真正桌面应用该有的东西：**苹果动态岛风格的 Vex Island 桌面灵动岛**、纸片播放栏、迷你播放器、系统托盘、媒体键、任务栏缩略图按钮、自动更新，以及一套收紧过的安全边界。

网页本体来自 [Vex-Music](https://github.com/JakeHe1314/Vex-Music) 的 2027 新年特别版，纸片主题、玻璃万花筒开场、沉浸歌词、曲库抽屉、收藏和本地存储都原样保留。VexApp 只通过网页自己的 `window.__VEX__` 和 `VexStore` 接口读取状态、发送播放命令，不重写网页播放器。

当前版本：**v0.1.8**（[Release](https://github.com/JakeHe1314/VexApp/releases/tag/v0.1.8)）。

在线下载页（GitHub Pages）：<https://jakehe1314.github.io/VexApp/>，页面源文件在 `docs/index.html`，由 `.github/workflows/pages.yml` 自动部署。

新年版网页演示版（单文件 HTML，无灵动岛，打开即玩）：<https://jakehe1314.github.io/VexApp/xn/>，源文件在 `docs/xn/index.html`。

<p align="center">
  <img src="docs/hero.png" alt="VexApp：纸片播放器界面与纯展示的苹果动态岛风格 Vex Island" width="900">
</p>

## 下载安装

- [VexApp v0.1.8 安装版](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.8/VexApp-Setup-0.1.8.exe)：推荐，支持桌面快捷方式、开始菜单和自动更新
- [VexApp v0.1.8 便携版](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.8/VexApp-0.1.8-portable.exe)：免安装，双击就能用，不参与自动更新
- [SHA256SUMS.txt](https://github.com/JakeHe1314/VexApp/releases/download/v0.1.8/SHA256SUMS.txt)：两个 exe 的 SHA256 校验值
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

目前没有购买商业代码签名，第一次打开时 Windows SmartScreen 可能会拦一下：点「更多信息 → 仍要运行」即可。安装版以后自动更新到新版本时，同样可能因为未签名被系统提示一次。这不是应用崩溃，也不是下载损坏；介意的话可以先用 `SHA256SUMS.txt` 对一下哈希。

### SHA256 校验

Release 页面附带 `SHA256SUMS.txt`。下载后在 PowerShell 里核对：

```powershell
Get-FileHash .\VexApp-Setup-0.1.8.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

两边的 64 位十六进制值一致就说明文件下载完整、没有被替换。便携版把文件名换成 `VexApp-0.1.8-portable.exe` 即可。

### 从旧版本升级

- **v0.1.7 及更早的安装版**：打开应用，启动 8 秒后会自动检查更新（也可以在托盘菜单点「检查更新」），发现 v0.1.8 后会在后台下载，完成后托盘里点「重启安装更新 v0.1.8」。如果自动更新网络太慢或失败，直接下载 v0.1.8 安装包覆盖安装即可；升级到 v0.1.8 后，后续更新会自动重试并带备用源。
- **v0.1.7 及更早的便携版**：便携版不会自动更新，直接下载 `VexApp-0.1.8-portable.exe` 覆盖旧文件即可。
- **更早版本（v0.1.2 / v0.1.3 / v0.1.4）**：同样建议直接下载 v0.1.8 安装版覆盖安装；0.1.2 的旧琥珀色控制条已经被纯展示动态岛替代。
- 升级只替换程序本身，`prefs.json` 和网页的 `localStorage`（曲库、收藏、主题）都会保留；旧的 `islandVisible` 偏好会自动迁移成灵动岛开关，旧版默认的「玻璃胶囊」主题会一次性迁移成新的「苹果动态岛」风格，之后在桌面设置里手动选择玻璃 / 纸片 / 动态岛都会一直记住。

## v0.1.8 更新了什么

一句话：**修复安装版「自动更新失败」后不会自己恢复的问题：失败会自动重试，主源连续失败后自动切换静态 `latest.yml` 备用源。**

- **自动重试**：检查更新或下载失败后，先等 4 秒、4 秒、20 秒自动重试，之后每 15 分钟自动再试一次；不再一失败就停在 `error` 状态干等 6 小时。
- **备用源兜底**：主源（GitHub Releases 的 atom / latest 接口）连续两次失败后，自动切到 `https://github.com/JakeHe1314/VexApp/releases/latest/download` 的静态 `latest.yml` 下载地址，少两次请求，继续下载安装包。
- **提示更清楚**：右下角失败提示改为「更新失败：正在自动重试，也可到托盘菜单点击『重试检查更新』或『手动下载新版』」。
- **不改其它逻辑**：托盘菜单的「检查更新 / 重试检查更新 / 重启安装更新 / 手动下载新版」、灵动岛、搜歌、播放器和界面都没有改动。
- **验证**：`npm test` 62 项全过（新增 4 项自动更新回归：自动重试 + 切换备用源、长间隔重试与 dispose 清理、Promise 拒绝兜底、备用源切换失败兜底）；`npm run check:security` 通过；本机 0.1.6 → 0.1.7 的下载与安装链路实测可用。

## v0.1.7 更新了什么

一句话：**修复桌面端「搜索加歌」一直卡在「搜索中…」、搜不到歌也加不进去的问题，APP 搜歌和歌词请求改用已内置的云端接口。**

- **搜歌修复**：原来搜歌只请求 `api.vkeys.cn`，该接口在浏览器 / Electron 里已经连接失败，导致搜索一直停在「搜索中…」。现在改为优先调用 APP 内置的云端接口 `vexmusic-api.netlify.app` 的 `/cloudsearch`，异常时再降级到备用接口；都不通时提示「搜索失败：搜歌服务暂时连不上，请稍后再试」。
- **加歌与歌词**：加歌后的歌词改为优先走主进程歌词桥接 / 云端 `/lyric`，失败再降级到备用接口；搜歌结果、加歌卡片、歌词和 `localStorage` 保存逻辑不变。
- **其它歌词兜底**：普通播放歌词、纸片猜歌歌词和双语歌词也一并改为云端接口优先 + 备用接口降级，避免 `api.vkeys.cn` 挂掉时相关功能一起失效。
- **只改数据来源**：网页界面、主题、灵动岛、托盘、更新和播放器逻辑都没动。
- **验证**：`npm test` 58 项全过（新增 `test/web-search-api.test.cjs` 2 项回归测试）、`npm run check:security` 通过；本地浏览器与真实 Electron 窗口（Xvfb + CDP）端到端均通过——搜「愿与愁」返回结果、点 `+` 加入「我的喜欢」、歌词 34 行加载并写入本地存储；桌面歌词桥接失败时云端 `/lyric` 降级也能拿到歌词。

## v0.1.6 更新了什么

一句话：**重做底部工具栏「灵动岛开关」「灵动岛设置」两个按钮的图标与视觉，开关和打开设置的逻辑没动。**

- **左边「灵动岛开关」**：换成「横向胶囊 + 岛内指示点」细线图标；打开状态用暖橙高亮，关闭状态透明度降到 56%；tooltip 跟随状态显示「灵动岛 开 / 关」，`aria-label` 与 `aria-pressed` 同步。
- **右边「灵动岛设置」**：旧太阳图标换成「胶囊 + 双滑杆」组合细线图标，tooltip 改为「灵动岛设置」；设置面板打开时按钮仍有 `.on` 高亮。
- **统一视觉**：两按钮都是 34×32 px（点击区域 ≥ 32×32）、11 px 圆角轻胶囊底、间距 12.8 px；细线图标 18 px / 1.7 px 描边；hover 上浮、active 按压缩放、键盘 `:focus-visible` 有 2 px 主题色 outline + 4 px 光圈。
- **主题适配**：纸片主题是暖棕细线 + 半透明轻纸片胶囊；玻璃主题是冷白细线 + 烟熏轻玻璃胶囊，打开态都统一暖橙高亮。
- **逻辑保持原样**：开关仍走 `toggleIsland / onIslandState`，设置按钮仍走原有桌面设置面板的打开 / 关闭逻辑；只改了 SVG 图标、tooltip / aria 文案和 CSS。
- **验证**：`npm test` 56 项全过（新增 `test/island-tools.test.cjs` 3 项回归测试）、`npm run check:security` 通过、`npm run smoke` 通过；Electron（Xvfb）CDP 实测纸片主题按钮尺寸 / 开关态 / tooltip / 键盘 focus 环 / 设置面板 `.on` 全部正常，玻璃主题计算样式核对为冷白细线 + 烟熏玻璃底。

## v0.1.5 更新了什么

一句话：**修好流光 / 沉浸模式明明有歌词却显示「纯音乐 / 暂无歌词」的问题。**

### 1. 原因

- 网页原先只从 `api.vkeys.cn` 在线抓歌词，接口返回 503 或超时时没有回退，也没有本地兜底；内置曲目只有 8 首自带歌词，《罗生门》这种有完整歌词的歌在流光舞台就变成「纯音乐 / 暂无歌词」。
- 流光舞台只在切歌那一帧读取一次 `LYR`，异步歌词晚到也不会重建；网络失败和真纯音乐还被混成同一句提示。

### 2. 修复

- **内置歌词补齐**：当前 29 首内置曲目里有时间轴歌词的 26 首全部内嵌（原有 8 首 + 新增 22 首，合并历史曲目共 30 首）；《罗生门》带 86 行时间轴歌词，断网也能同步显示。
- **主进程歌词桥接**：新增 `desktop:get-lyric` IPC 和 preload 白名单 `fetchLyric(id)`（只接受纯数字歌曲 ID）；主进程优先请求网易云官方公开歌词接口，失败再回退备用接口，绕开渲染层 CORS；搜索加入的自定义歌曲也走这条桥。
- **歌词三态提示**：流光、滚动沉浸、小窗统一区分「歌词加载中…」「歌词加载失败 · 点此重试」「纯音乐 · 请欣赏」；网络失败不再误报成纯音乐，失败时点一下即可重试。
- **流光自动刷新**：异步歌词到达 / 失败 / 重试成功后自动重建当前行、上一行和下一行，不再停在空态。
- **没动其它东西**：播放器、纸片 / 玻璃主题、纯展示灵动岛、迷你播放器、自动更新和安全配置保持原样。

### 3. 实测

- 流光舞台《罗生门》0:34 显示「一直疯一直没停留」，并预告下一句「那些美好的」。
- 滚动沉浸显示「我没转身 / 一直走一直梦 / 一直疯一直没停留 / 那些美好的 / 越靠近越沉溺」。
- 无时间轴歌词的《诀别书》显示「纯音乐 · 请欣赏」；模拟接口失败显示「歌词加载失败 · 点此重试」，点击重试后恢复。
- `npm test` 53 项全过、`npm run check:security` 通过、`npm run smoke` 通过。

## v0.1.4 更新了什么

一句话：**灵动岛改成纯展示（删掉所有没真正实现的控制键），并修好沉浸歌词“退出 / 切歌后只剩空背景”的老毛病。**

### 1. 灵动岛纯展示

- 删掉展开态里的上一首 / 播放暂停 / 下一首 / 收藏爱心 / 可拖动进度条 / 右上角“打开主窗口”“收起”两个图标，岛内不再有任何按钮或输入框。
- 保留：收起态 292×42 纯黑细胶囊（真实专辑封面 + 歌名 + 四柱波形）、悬停弹簧展开 472×112（封面、歌名、歌手 + 当前歌词、只读进度条和时间）、移出约 380ms 自动收起、切歌 / 暂停 / 音量 / 收藏 / 预览时的临时提示、纸片 / 玻璃 / 动态岛主题、透明度、入场动画、封面切换动画。
- 想移动位置仍然按住封面拖动；空白透明区域继续鼠标穿透，不抢键盘焦点。播放控制请用主窗口、迷你播放器、系统媒体键、任务栏缩略图或托盘。
- 安全同步收窄：`island/preload.cjs` 去掉了 `command` 和 `showMain`，主进程 `island:command` 只接受 `requestState` / `requestSettings`；冒烟测试新增断言：灵动岛 DOM 里 `button / input / role=button` 数量必须为 0。

### 2. 沉浸模式修复（重点）

- 修掉根因：沉浸模式下切歌或自动下一首时，网页播放器会先执行 `open() → close()`，而旧版 `close()` 会把 `focus.on` 和 `body.focus-mode` 摘掉，但 `imm` / `imm-active` 还留着，于是整个页面只剩一层背景 + 左下角迷你控制台，歌词卡片和歌单全部消失。
- 现在 `close()` 会判断当前是否仍在沉浸 / 流光里：是切歌就保留 `focus.on + focus-mode`；是用户主动退出（点底部退出、按 Esc、或调用 `__VEXIMMMODE__.off()`）才把 `imm`、`imm-active`、`on`、`focus-mode` 一起收干净，回到首页卡片墙。
- 沉浸时暂停首页的 `#momocanvas` 花瓣绘制，退回首页自动恢复，少一层整屏 Canvas 同时跑。
- 主进程给主窗口加了 `render-process-gone` 自动恢复：渲染进程异常退出后 700ms 自动重载（60 秒内最多 3 次，防止死循环），不再只剩空窗口。
- 顺带修了进入沉浸后 `goImm` 的二次兜底，确保 `focus.on` / `focus-mode` 不会被异步清掉。

### 3. 其它

- 版本号 0.1.4；桌面设置面板移除“鼠标移出自动收起”开关（没有收起按钮后始终移出自动收起），新增“纯展示胶囊”说明；文案里不再提胶囊上的按钮。
- 自动更新、安全配置、纸片 / 玻璃主题、迷你播放器、托盘、媒体键、进度同步都没动。
- 验证：`npm test` 48 项全过、`npm run check:security` 通过、`npm run smoke` 冒烟全过；CDP 实测沉浸内切歌后卡片 / 歌词仍在，退出后回首页。

## 界面预览

### Vex Island 四种状态

<p align="center">
  <img src="docs/island-overview.png" alt="Vex Island 四种状态：收起态、临时提示、苹果动态岛展开、纸片展开" width="860">
</p>

默认的苹果动态岛收起态只占顶部一条纯黑细胶囊，显示当前歌曲封面、歌名和四柱音频波形；鼠标移上去弹簧展开成只读进度条、歌手和当前歌词，没有任何控制按钮，按住封面可以拖动位置；移出约 380ms 后自动收起。想换回玻璃或纸片风格，在桌面设置里切一下主题即可。

### 流光 / 沉浸歌词修复（v0.1.5）

<p align="center">
  <img src="docs/flow-lyrics.png" alt="VexApp 流光舞台：《罗生门》播到 0:34 显示「一直疯一直没停留」，下一句是「那些美好的」" width="820">
</p>

<p align="center">
  <img src="docs/imm-lyrics.png" alt="VexApp 滚动沉浸：《罗生门》多行歌词同步显示" width="820">
</p>

<p align="center">
  <img src="docs/flow-empty.png" alt="VexApp 流光空态：真正没有时间轴歌词的《诀别书》显示「纯音乐 · 请欣赏」" width="400">
  <img src="docs/flow-error.png" alt="VexApp 流光错误态：两路歌词接口都失败时显示「歌词加载失败 · 点此重试」" width="400">
</p>

《罗生门》这类原本没内置歌词、又碰上第三方歌词接口 503 的歌，现在会走主进程优先请求网易云公开歌词接口、失败再回退旧接口；加载中显示「歌词加载中…」，真纯音乐显示「纯音乐 · 请欣赏」，两路网络都挂才显示「歌词加载失败 · 点此重试」，点一下大字就能重拉。

### 底部工具栏：灵动岛开关 / 灵动岛设置（v0.1.6）

<p align="center">
  <img src="docs/island-tools-bar.png" alt="VexApp 底部工具栏：纸片主题下的灵动岛开关与灵动岛设置按钮" width="820">
</p>

<p align="center">
  <img src="docs/island-tools-paper.png" alt="纸片主题按钮特写：左侧灵动岛开关打开状态为暖橙高亮，右侧灵动岛设置为胶囊加双滑杆图标" width="260">
  <img src="docs/island-tools-paper-off.png" alt="灵动岛开关关闭状态透明度降低" width="260">
  <img src="docs/island-tools-paper-focus.png" alt="键盘 Tab 聚焦时显示 2px 主题色 outline 光圈" width="260">
</p>

左：灵动岛开关（打开暖橙高亮 / 关闭降低透明度，tooltip「灵动岛 开 / 关」）；右：灵动岛设置（胶囊 + 双滑杆细线图标，tooltip「灵动岛设置」）。纸片主题是暖棕细线 + 轻纸片胶囊，玻璃主题切换为冷白细线 + 烟熏玻璃胶囊；两按钮 34×32 px、11 px 圆角、统一间距，hover / active / 键盘 focus 反馈齐全。

### 桌面设置面板

<p align="center">
  <img src="docs/desktop-settings.png" alt="VexApp 桌面设置面板：桌面灵动岛分组" width="820">
</p>

### 主界面与迷你播放器

<p align="center">
  <img src="docs/main.png" alt="VexApp 主界面：纸片卡片墙与纸片播放栏" width="820">
</p>

<p align="center">
  <img src="docs/mini-player.png" alt="VexApp 迷你播放器" width="720">
</p>

> 上面的截图都在真实 Electron 窗口里截取（无头环境用 xvfb）：灵动岛、设置、主界面、迷你播放器来自 `npm run smoke` 并合成深色底图；流光 / 沉浸歌词四张是 v0.1.5 用 CDP 实测《罗生门》和《诀别书》时截的原图；底部工具栏三张特写是 v0.1.6 用 CDP 在纸片主题下实拍的原图（玻璃主题因无头渲染器切主题后截图偶发超时，只做了计算样式核对，没有手画或伪造玻璃主题效果图）。

## 现在能做什么

- **Vex Island 桌面灵动岛（苹果动态岛风格，纯展示）**：独立无边框透明置顶窗，默认出现在选中显示器的顶部居中；默认纯黑胶囊 + 弹簧形变 + 四柱音频波形 + 入场动画，收起时显示当前歌曲封面和歌名，悬停展开只读进度条、歌手和当前歌词，移出自动收起；切歌、播放暂停、音量变化、收藏成功时短暂展开提示。岛内没有控制按钮，不再假装能点歌。
- **灵动岛不抢焦点、空白处穿透**：窗口 `focusable: false`，平时 `showInactive()`，不会抢主窗口、视频或游戏的键盘焦点；透明余量区域鼠标直接穿透，只有胶囊可见区域接收鼠标（按住封面可拖动位置）。
- **桌面设置面板**：主窗口工具栏齿轮按钮打开「桌面设置」，里面是「桌面灵动岛」分组（主题可选苹果动态岛 / 玻璃 / 纸片 / 跟随 Vex），所有设置立即生效并自动保存到 `prefs.json`，重启或自动更新后不丢；预览按钮会重新播放入场动画。
- **和网页原按钮打通**：网页里的「桌面歌词」按钮已经换成 Vex 灵动岛开关，点击直接开关灵动岛，按钮高亮跟着 `onIslandState` 走；普通浏览器打开网页时仍然走原来的画中画 fallback。
- **关闭即隐藏到托盘**：点关闭不会退出，音乐继续放；托盘菜单可以显示 / 隐藏主界面、播放暂停、上一首、下一首、开关迷你播放器、开关桌面灵动岛、检查更新、开机自启和退出。
- **自动更新（仅安装版）**：安装版后台走 `electron-updater` 检查、下载、重启安装；便携版完全不加载 electron-updater，只在托盘提示手动下载；开发模式直接关闭。更新状态机统一为 `idle / checking / available / downloading / downloaded / error`，渲染层只显示只读提示，检查、重试、重启安装、手动下载都在托盘菜单里操作。
- **系统媒体键**：键盘上的播放 / 暂停、上一首、下一首、停止键全局可用，窗口藏在后台也能控制。
- **Windows 任务栏缩略图按钮**：把鼠标悬停在任务栏图标上，可以直接上一首 / 播放暂停 / 下一首。
- **迷你播放器**：无边框、无任务栏图标、始终置顶的小窗；显示封面、歌名、歌手、进度条，支持点击进度条和方向键跳转，拖拽移动。封面同样优先显示真实唱片封面，失败才用 V 兜底。
- **记住窗口位置**：主窗口、迷你播放器、Vex Island 各自记住位置和尺寸；换显示器或拔掉副屏后会自动夹回可见区域，不会把窗口丢到屏幕外。
- **开机自启**：托盘菜单一键开关，启动时带 `--hidden` 直接进托盘，不弹主窗口；便携版会指向用户双击的那个 exe，而不是临时解压目录。
- **安装包 + 便携版**：`electron-builder` 同时产出 NSIS 安装包和免安装便携版；发布前自动校验 `latest.yml`、`.blockmap`、两个 exe 和 `SHA256SUMS.txt`。
- **原网页功能原样保留**：玻璃万花筒开场、纸片卡片墙、沉浸歌词、曲库、收藏、本地存储等都还在网页里；VexApp 只做读取状态、发送白名单命令和补上桌面外壳。
- **安全边界**：所有窗口强制 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`；禁止内嵌 webview 和任意跳转，外链只放行 `https:` / `mailto:` 并交给系统浏览器；权限只放行主窗口全屏；各窗口用独立的最小 preload 桥；灵动岛使用严格的 `default-src 'none'` CSP。

## 怎么用

| 操作 | 位置 |
| --- | --- |
| 关闭主窗口 | 自动隐藏到托盘，音乐继续播放 |
| 显示 / 隐藏主窗口 | 点击托盘图标；或托盘菜单第一项 |
| 播放 / 暂停 | 媒体键、托盘菜单、任务栏缩略图按钮、迷你播放器、主窗口 |
| 上一首 / 下一首 | `MediaPreviousTrack` / `MediaNextTrack`、托盘、缩略图、迷你播放器、主窗口 |
| 收藏当前歌曲 | 主窗口播放栏或歌曲卡片上的爱心按钮（灵动岛只显示收藏提示，不提供收藏键） |
| 打开迷你播放器 | 托盘菜单 → 迷你播放器 |
| 拖动迷你播放器 | 按住卡片空白处拖动（按钮和进度条除外） |
| 开关 Vex 灵动岛 | 托盘菜单 → 桌面灵动岛（Vex Island）；网页工具栏按钮；桌面设置里的启用开关 |
| 展开 / 收起灵动岛 | 鼠标移到顶部胶囊上自动展开；移出约 380ms 自动收起（没有手动收起键） |
| 拖动灵动岛 | 按住封面拖动，位置会自动保存（会记住相对屏幕的偏移） |
| 打开桌面设置 | 主窗口工具栏齿轮按钮，或网页原「桌面歌词」按钮旁边的设置按钮 |
| 预览 / 重置灵动岛 | 桌面设置 → 预览灵动岛 / 重置位置 |
| 检查更新（安装版） | 托盘菜单 → 检查更新；下载完成后 → 重启安装更新 vX |
| 更新失败处理（安装版） | 托盘菜单 → 重试检查更新 / 手动下载新版 |
| 便携版更新 | 托盘菜单 → 便携版请手动下载新版（打开 Releases 页面） |
| 退出 VexApp | 托盘菜单 → 退出 VexApp |

> 媒体键走 `globalShortcut`，如果系统里别的软件（比如某些录屏 / 音乐工具）先占用了同一个键，启动日志里会提示注册失败，其余功能不受影响。

### Vex Island 的小细节

- **主题**：默认「苹果动态岛」是纯黑胶囊 + 四柱波形 + 只读白色进度条 + 弹簧形变与入场动画；玻璃胶囊是暖橙高光暗玻璃；纸片风格是暖纸色 + 顶部小胶带 + 点状纸纹；「跟随 Vex 主题」会跟着网页的 `data-vex-theme` 在纸片 / 玻璃之间切换。旧版默认的玻璃主题升级后会一次性迁移成动态岛，之后可以随时手动切回去。
- **透明度**：只影响胶囊背景，不会把文字和进度条一起变透明，调低后歌词和进度条仍然可读。
- **全屏隐藏**：默认开启。主窗口进入全屏或网页全屏时灵动岛自动隐藏，退出全屏恢复。独占全屏游戏（DirectX 全屏）没有引入 Native 依赖做检测，遇到遮挡可以在桌面设置里关掉「启用桌面灵动岛」或关闭「全屏时隐藏」按自己习惯取舍。
- **多屏和缩放**：按 Electron `screen` 的 DIP 坐标定位到选中屏幕顶部居中，兼容 Windows 125% / 150% 缩放；显示器增减、分辨率变化会自动重新计算，选中的屏幕不在了会回退到主屏。
- **位置记忆**：保存的是「窗口中心相对显示器工作区中心的偏移」，不是写死的绝对像素；换分辨率后会夹回屏幕内。
- **性能**：窗口尺寸固定为 560×196 画布，展开 / 收起只动 DOM 的 `width / height / opacity / transform`，不做 setBounds 动画，不会抖窗；透明窗不再用 `backdrop-filter`，避免软件渲染 / 远程桌面拖慢或崩溃；隐藏或收起时不会跑不必要的进度 ticker；沉浸模式下暂停首页整屏花瓣 Canvas；主进程每 500ms 才发一次状态。
- **沉浸模式稳定性**：切换歌曲 / 自动下一首时保持沉浸层不消失；主动退出或按 Esc 会清理 `imm / imm-active / on / focus-mode` 回到首页卡片墙；主窗口渲染进程异常退出时主进程会自动重载（60 秒内最多 3 次）。

## 快速开始

需要 Node.js 18+（推荐 20）。

```bash
npm install
npm start              # 启动 VexApp
npm test               # 运行 48 项单元测试
npm run smoke          # 启动 Electron 做一轮冒烟自检（Linux 无头环境会自动套 xvfb-run）
npm run check:security # 扫描仓库里的密钥、本地绝对路径和调试文件
```

想重新生成截图，可以指定输出目录跑冒烟（Linux / macOS 写法）：

```bash
VEXAPP_SMOKE_SHOT_DIR=docs npm run smoke
# 产物：island.png / island-expanded.png / island-notice.png / island-paper.png
#       desktop-settings.png / mini-player.png / main.png
```

冒烟脚本会使用临时 `--user-data-dir`，不会弄脏你平时用的偏好设置。

打包（在 Windows 上最稳，或者交给 GitHub Actions 的 Windows runner）：

```bash
npm run dist             # 产出 Windows NSIS 安装包 + 便携版到 dist/
npm run verify:release   # 校验 latest.yml / blockmap / 双 exe 并生成 SHA256SUMS.txt
npm run dist:dir         # 只打未压缩目录，用来本地排查打包问题
```

构建产物（当前版本号 `0.1.8`）：

- `dist/VexApp-Setup-0.1.8.exe`：NSIS 安装版，支持桌面快捷方式、开始菜单和自动更新
- `dist/VexApp-0.1.8-portable.exe`：免安装便携版
- `dist/latest.yml`：自动更新元数据（version、安装包路径、sha512、size）
- `dist/VexApp-Setup-0.1.8.exe.blockmap`：安装版差分更新块索引
- `dist/SHA256SUMS.txt`：两个 exe 的 SHA256 校验值

## 工程结构

```text
VexApp/
├─ main.cjs                  # 主进程：窗口、托盘、媒体键、任务栏按钮、迷你播放器、Vex Island、歌词桥接、更新与安全策略
├─ lib/lyrics.cjs            # 主进程歌词兜底抓取：网易云官方接口优先，失败回退 vkeys，内存缓存
├─ preload.cjs               # 主窗口白名单桥：环境信息、灵动岛开关 / 设置、只读更新状态
├─ lib/
│  ├─ media-bridge.cjs       # 读取网页播放状态、音量、收藏、主题和歌词行；生成白名单控制脚本
│  ├─ island-config.cjs      # Vex Island 纯逻辑：设置清洗、多屏布局、相对位置、主题解析、提示判定
│  ├─ desktop-settings.cjs   # 主窗口「桌面设置 / 桌面灵动岛」面板注入脚本
│  ├─ window-state.cjs       # 窗口位置持久化 + 多屏安全夹取
│  ├─ runtime.cjs            # 运行形态识别：installed / portable / dev
│  ├─ updater.cjs            # electron-updater 封装 + 更新状态机（仅安装版启用）
│  ├─ security.cjs           # 安全 webPreferences、外链协议白名单、CSP 常量
│  └─ update-notice.cjs      # 渲染层只读更新提示文案与注入脚本
├─ mini/                     # 迷你播放器页面 / 样式 / 交互 / preload
├─ island/                   # Vex Island 页面 / 样式 / 交互 / preload
├─ web/
│  └─ index.html             # Vex 音乐 2027 新年特别版网页本体（两处灵动岛桥接 + CSP meta）
├─ build/                    # 应用图标、托盘图标、任务栏缩略图按钮图标
├─ scripts/
│  ├─ smoke-test.mjs         # 冒烟自检：启动 → 读网页状态 → 开关灵动岛 / 悬停穿透 → 校验更新状态与截图
│  ├─ verify-release.mjs     # 校验 latest.yml / blockmap / exe，并生成 SHA256SUMS.txt
│  └─ security-scan.mjs      # 仓库密钥、本地路径、调试文件扫描
├─ test/                     # node:test 单元测试
├─ docs/                     # README 图片与 release-notes
└─ .github/workflows/build.yml
```

### 和网页端怎么通信

网页端在 `window.__VEX__` 上暴露了 `toggle()`、`step(dir)`、`cur()`、`audio()`、`playing()`、`seek()` 和歌词表 `LYR`，在 `window.VexStore` 上暴露状态快照、收藏和音量。VexApp 基本不改网页主体，只做四件事：

1. **读状态和歌词**：每 500ms 通过 `webContents.executeJavaScript` 执行只读探针（歌名、歌手、封面、播放状态、进度、音量、收藏、Vex 主题），并在页面内用二分查找从 `LYR[当前歌曲]` 里定位当前歌词行，顺手过滤掉「作词 / 作曲 / 编曲 / 制作人」等制作信息。探针只读，不改页面。
2. **发命令**：媒体键、托盘、迷你播放器、Vex Island 统一走白名单命令 `toggle / prev / next / stop / seekRatio / toggleFavorite`，由主进程在主世界执行；`seekRatio` 会先归一化为 0–1 的数字，避免拼接任意字符串；收藏走网页自己的 `.fvheart` 按钮并通知 `VexStore.notify('fav')`。
3. **主进程广播状态**：主进程每轮轮询只发一次状态，同时推给迷你播放器和 Vex Island；同时对比上一轮状态识别切歌 / 收藏 / 音量 / 播放暂停，给灵动岛发临时提示事件。主窗口不可用时，命令会挂起并临时拉起主窗口再执行。
4. **网页按钮桥接**：`web/index.html` 里原来的「桌面歌词」按钮在 Electron 里调用 `window.vexDesktop.toggleIsland()` 开关 Vex Island，并监听 `onIslandState` 同步按钮高亮。网页里原本的浏览器画中画实现仍然保留，普通浏览器打开时还是原来的行为。
5. **歌词桥接**：`web/index.html` 的内置歌词表 `LYR` 直接内嵌 26 首内置曲目的时间轴；未内嵌 / 自定义歌曲通过 preload 白名单 `window.vexDesktop.fetchLyric(id)` → 主进程 `desktop:get-lyric` 获取，主进程请求网易云官方公开接口（失败回退 vkeys）并做内存缓存，渲染层拿到后写回 `LYR` 并广播 `vexlyrsync` / `vexlyricstate`。

这样网页更新时，只要 `window.__VEX__` 这几个接口（包括 `LYR`）和工具栏按钮区域还在，桌面壳就不用跟着大改；替换网页本体后重新确认这几处桥接、`VexStore` 和 CSP 即可。

### Vex Island 架构一览

```text
网页主世界 (web/index.html)
   │  __VEX__ / VexStore / canvas 歌词
   ▼
主进程 main.cjs  ── 500ms 只读探针 / 白名单命令执行 / prefs.json 持久化
   │  shared playbackState + islandSettings
   ├──▶ 主窗口 preload.cjs ── desktop:get/update-island-settings、preview、reset、toggle
   ├──▶ 迷你播放器 mini/preload.cjs
   └──▶ Vex Island island/preload.cjs ── onState / onSettings / onEvent / requestState / requestSettings / setInteractive
```

- **窗口**：`frame:false`、`transparent:true`、`alwaysOnTop:true`（`screen-saver` 层级）、`skipTaskbar:true`、`resizable:false`、`hasShadow:false`、`focusable:false`、`showInactive()`。
- **不抖窗**：窗口固定 `560×196` DIP，胶囊实际尺寸收起 `292×42`、展开 `472×112`（纯展示，只留头部和只读进度条）、临时提示 `396×64`，全部在渲染层用 CSS 弹簧过渡完成；鼠标穿透按胶囊当前状态和展开态的并集矩形判断，只有命中胶囊才会关闭穿透。
- **IPC 白名单**：灵动岛 → 主进程只有 `island:command`（仅 `requestState / requestSettings`）和 `island:set-interactive`；主进程校验 `event.sender` 必须是灵动岛窗口。v0.1.4 起灵动岛不再发送任何播放控制命令或打开主窗口请求。
- **设置持久化**：`prefs.json` 里的 `island` 字段保存启用、自动收起、提示时长、主题、透明度、屏幕 ID、全屏隐藏和相对位置；旧版 `islandVisible / lyricsVisible` 会自动迁移。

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
| `error` | 检查 / 下载 / 安装失败（会自动重试） | 更新失败：正在自动重试，也可到托盘菜单点击「重试检查更新」或「手动下载新版」 | 重试检查更新 / 手动下载新版 |

便携版的托盘入口是「便携版请手动下载新版」，直接打开 GitHub Releases 最新页面；开发模式显示「开发模式 · 自动更新已关闭」。公开仓库不需要配置 token，安装版的自动更新只读取公开 Release 的 `latest.yml`。

### 发布工作流

仓库带了一个工作流 [`.github/workflows/build.yml`](.github/workflows/build.yml)：

- push 到 `main` / 提 PR：Ubuntu 上跑单元测试和 `npm run check:security`；Windows 上构建 NSIS + 便携版。
- 构建后运行 `scripts/verify-release.mjs`：校验 `latest.yml` 的 version / path / sha512 / size 与 `VexApp-Setup-0.1.8.exe` 一致，确认 `VexApp-Setup-0.1.8.exe.blockmap` 和 `VexApp-0.1.8-portable.exe` 存在，生成 `SHA256SUMS.txt`。
- push 到 `main`：工作流创建或更新对应 tag（例如 `v0.1.8`）的 GitHub Release，上传两个 exe、`latest.yml`、安装版 `.blockmap` 和 `SHA256SUMS.txt`，并用 `gh release view --json assets` 再核对一遍资产是否齐全；Release Notes 优先读取 `docs/release-notes/v<version>.md`。
- 也可以手动触发 `workflow_dispatch`；PR 只跑测试和构建，不会发布 Release。

自动更新配置写在 `package.json` 的 `build.publish` 里（`JakeHe1314/VexApp`）。安装版启动 8 秒后检查一次更新，之后每 6 小时检查一次；检查 / 下载失败进入 `error` 状态后会自动重试（4 秒、4 秒、20 秒，之后每 15 分钟一次），主源连续两次失败会自动切换到静态 `latest.yml` 备用源；托盘和右下角提示里也保留重试 / 手动下载入口，不弹阻塞对话框。

> 自动更新只对 NSIS 安装版生效。便携版没有安装器，v0.1.1 起已彻底禁用 electron-updater，不会尝试自替换；要自动更新请用安装版。

## 安全加固

- **BrowserWindow**：三个窗口（主窗口、迷你播放器、Vex Island）全部通过 `createSecureWebPreferences()` 创建，强制 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`、`allowRunningInsecureContent: false`、`webviewTag: false`、`nodeIntegrationInWorker: false`、`nodeIntegrationInSubFrames: false`、`safeDialogs: true`。
- **preload 白名单**：
  - 主窗口 `preload.cjs`：环境信息、`toggleIsland / onIslandState`、`getIslandSettings / updateIslandSettings / previewIsland / resetIslandPosition / onIslandSettingsChanged`、只读 `getUpdateStatus / onUpdateStatus`
  - 迷你播放器：`onState / requestState / command / close`
  - Vex Island：`onState / onSettings / onEvent / requestState / requestSettings / setInteractive`（纯展示，不暴露任何控制命令）
  - 任何一个 preload 都不把 `ipcRenderer`、`require` 或文件系统暴露给页面；主进程逐个校验 IPC 发送者。
- **外链与跳转**：全局拦截 `will-navigate`、`will-redirect` 和 `setWindowOpenHandler`；站内只允许当前页面和 hash 变化，外链只允许 `https:` / `mailto:` 并交给 `shell.openExternal`，`http:`、`file:`、`javascript:`、`data:` 等一律拒绝。
- **权限**：只允许主窗口申请 `fullscreen`，其他权限和辅助窗口的申请全部拒绝。
- **CSP**：
  - 主窗口单文件网页包含 46 段内联脚本、28 段内联样式和 114 处 `style` 属性，直接禁掉内联脚本会把整个网页拆坏，所以采用「保留 `script-src/style-src 'unsafe-inline'`、去掉 `unsafe-eval`、禁止外部脚本 / iframe / object / base 改写 / 表单提交」的基础 CSP。
  - 迷你播放器使用 `default-src 'none'; script-src 'self'; style-src 'self'` 的严格 CSP。
  - Vex Island 使用更严格的 `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https: http:; connect-src 'none'`，不允许任何内联脚本或 eval。
- **仓库卫生**：`npm run check:security` 检查密钥、私钥、GitHub / Slack / OpenAI 风格的 token、本地绝对路径和调试文件；`.gitignore` 也挡住了 `.env`、证书私钥、日志和 IDE 目录。
- **公开仓库**：源码、构建脚本和 workflow 里都不包含任何 token；Release 发布使用 GitHub Actions 自带的 `GITHUB_TOKEN`。

## 开发自检

`npm run smoke` 会在真实 Electron 里做一轮快速检查并输出一行 JSON：

- 页面能否加载，`window.vexDesktop` 是否暴露灵动岛设置 / 开关 / 预览 / 重置 API 和只读更新状态 API（且没有旧 `toggleLyrics`）；
- 桌面设置按钮和面板是否成功注入主窗口；
- 网页 `window.__VEX__` 状态探针能否返回 `ready: true`（含歌词字段 `lyric`、音量和主题）；
- 主窗口 CSP 下页面 JS 仍正常运行，更新提示节点已注入；
- 读取更新快照：开发模式下 `runtime.mode: "dev"`、`supported: false`、`state: "idle"`；
- 迷你播放器、Vex Island 两个辅助窗口能否创建并保持存活，`window.vexIsland` 白名单 API 是否就绪，且不再暴露 `command / showMain`；
- 用合成 `mousemove` 走一遍真实命中逻辑：移到胶囊内 → 渲染层模式变 `expanded`、主进程 `islandInteractive` 变 `true`；移到透明区域外 → 380ms 后回落 `collapsed`、`islandInteractive` 变 `false`；
- 检查苹果动态岛默认主题、收起态 `292×42`、四柱波形、只读进度条、胶囊内 `button / input / role=button` 数量为 0、弹簧过渡属性以及入场动画计数（`style.ok: true`）；
- 托盘是否初始化成功；
- 媒体键成功注册了几个（Windows 正常应为 4）。

当前环境（Linux + xvfb）里单元测试 **62 项全过**，`npm run check:security` 通过；冒烟自检结果：`ok: true`、`island: true`、`islandApi: true`、`islandSettings: true`、`interaction.ok: true`、`style.ok: true`、`settingsUi: true`、`updateOk: true`、`notice: true`、`mini: true`、`tray: true`、`shortcuts: 4`。

`docs/` 里的截图就是这次冒烟实际截出来的：收起态显示纯黑胶囊、真实封面和音频波形，展开态显示歌词和进度条，临时提示显示「已收藏 · 晴天」，纸片主题显示胶带和纸纹，设置面板也能正常打开。

## 已知问题 / 下一步

- 目前只打 Windows x64 安装包和便携版；macOS / Linux 可以用源码跑 Electron，还没配置打包和签名。
- 没有做商业代码签名，Windows SmartScreen 第一次会拦一下，点「更多信息 → 仍要运行」即可。
- 安装版自动更新依赖 GitHub Releases 可访问；如果网络被代理或限流阻断，v0.1.8 起会自动重试并切换静态备用源，仍未成功时可以在托盘点「手动下载新版」或直接下载安装包覆盖安装。
- 全屏隐藏依赖主窗口的 `enter-full-screen` / `enter-html-full-screen` 事件；独占全屏游戏没有引入原生依赖探测，遇到遮挡可以在桌面设置里关掉灵动岛，或者接受它只在主窗口全屏时隐藏。
- 个别远程桌面或异常 DPI 缩放环境如果透明窗口显示发灰 / 错位，可以在桌面设置里关闭灵动岛，或者从托盘关掉，不影响主播放器。
- 旧版默认的玻璃主题升级后会自动迁移成苹果动态岛；如果想继续用玻璃或纸片，在桌面设置 → 桌面灵动岛 → 主题里手动选一次就会一直保留。
- 灵动岛临时提示的「收藏」状态依赖网页 `.fvheart` 按钮和 `VexStore`；如果以后网页大改收藏组件，需要同步更新探针和 `toggleFavorite` 脚本。
- 灵动岛现在是纯展示：如果之前在旧版本里习惯点岛上的播放键，请改用托盘菜单、系统媒体键、任务栏缩略图或迷你播放器。
- 流光 / 沉浸「有歌词却显示纯音乐」已在 v0.1.5 修复（内置 26 首带时间轴歌词 + 主进程歌词桥接 + 加载 / 失败重试 / 纯音乐三态）；若个别歌曲仍无歌词，请先确认不是确实没有时间轴歌词的纯音乐，必要时在网页「自定义歌词」里贴 LRC。
- 沉浸模式空白问题已在 v0.1.4 修复（切歌保留 focus 层 + 退出彻底清理 + 渲染进程崩溃自动重载）；若真机仍遇到，请附带 `%APPDATA%\VexApp\logs` 或启动日志反馈。
- 后续想做的：全屏自动隐藏增强、迷你播放器音量与喜欢按钮、全局快捷键自定义、本地音乐文件夹扫描。

## 版本记录

- [v0.1.8](docs/release-notes/v0.1.8.md)：修复自动更新失败后不会自己恢复；失败自动重试（4s / 4s / 20s，之后每 15 分钟），主源连续两次失败切换静态 latest.yml 备用源
- [v0.1.7](docs/release-notes/v0.1.7.md)：修复桌面端「搜索加歌」卡在搜索中 / 加不进去的问题；搜歌与歌词改用内置云端接口优先 + 备用接口降级
- [v0.1.6](docs/release-notes/v0.1.6.md)：重做底部工具栏「灵动岛开关」「灵动岛设置」按钮图标与视觉（细线描边 + 轻胶囊底、开关态高亮 / 降透明、tooltip 与键盘 focus），开关和设置逻辑不变
- [v0.1.5](docs/release-notes/v0.1.5.md)：修复流光 / 沉浸有歌词却显示「纯音乐 / 暂无歌词」；内置 26 首带时间轴歌词；新增主进程歌词桥接与加载 / 重试 / 纯音乐三态
- [v0.1.4](docs/release-notes/v0.1.4.md)：灵动岛改为纯展示（删除所有岛内控制键与 IPC 命令）；修复沉浸模式切歌 / 退出空白；沉浸时暂停首页 Canvas、主窗口崩溃自动重载
- [v0.1.3](docs/release-notes/v0.1.3.md)：Vex Island 苹果动态岛风格（纯黑胶囊、弹簧形变、音频波形、入场动画），主题持久化迁移与冒烟校验
- [v0.1.2](docs/release-notes/v0.1.2.md)：Vex Island 桌面灵动岛替换旧灵动岛与桌面歌词；封面显示修复；桌面设置面板；安全与自动更新回归
- [v0.1.1](docs/release-notes/v0.1.1.md)：自动更新收口（仅安装版启用）+ Electron 安全加固

## 隐私与安全

- 仓库里不包含任何账号、Cookie、API Key、Token 或本地绝对路径。
- 网页数据（曲库、收藏、主题、登录状态）仍然只存在浏览器 / Electron 的本地 `localStorage` 里，VexApp 不额外上传。
- 主窗口只加载包内的 `web/index.html`；`https` / `mailto` 外链交给系统默认浏览器，其他协议直接拦截。
- 主进程校验 IPC 发送者是不是对应窗口，命令只放行 `toggle / prev / next / stop / seekRatio / toggleFavorite` 和各自的窗口控制指令；封面只接受 `https:` / `data:image/` 地址，并限制长度。
- 依赖只用官方 `electron`、`electron-builder`、`electron-updater` 和 Node 内置模块。

## License

代码仅用于学习与个人使用，未声明开源许可证；Vex 音乐网页本体与相关素材版权归原作者所有。如果你要二次分发或商用，请先确认素材和音乐来源的授权。
