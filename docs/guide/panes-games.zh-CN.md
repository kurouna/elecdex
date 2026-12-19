[English](panes-games.md) | [日本語](panes-games.ja.md) | 简体中文

# 游戏窗格：STEAM — elecdex

elecdex 是一款科幻风格的终端模拟器兼系统监视器，用 Electron、Svelte 和 TypeScript 重写了 eDEX-UI。本页介绍它面向游戏的窗格 **STEAM**（*unreleased*）：以磁贴列出这台计算机上已安装的 Steam 游戏，单击即可启动。它只读取这台计算机上 Steam 自己的文件，不向其中写入任何内容，也不发出任何网络请求。本页说明窗格读取什么、何时读取、显示什么、如何启动游戏以及它的设置。elecdex 可在 Windows、macOS 和 Linux 上运行；它在 Windows 上开发和使用，macOS 和 Linux 只经过自动测试的构建和运行，尚未充分验证——STEAM 窗格在 Linux 上的路径（Flatpak、snap、Debian 的 `steam`）尚未在真实的 Steam 上试过。

本页内容：

- [STEAM](#steam)
- [查找位置](#查找位置)
- [列出哪些游戏](#列出哪些游戏)
- [启动游戏](#启动游戏)
- [诊断](#诊断)
- [设置](#设置)
- [设计文档](#设计文档)

## STEAM

| | |
| --- | --- |
| 位置 | 选择器：*steam*；**Ctrl+Shift+J** 搜索它，布局中没有时以弹出方式打开。不在任何预设中 |
| 读取 | 仅限这台计算机：Steam 的 `libraryfolders.vdf`、各库的 `appmanifest_<appid>.acf`，以及 Steam 的 `appcache/librarycache` 中的游戏图片（在 Linux 上还有 Steam 放入桌面 `hicolor` 图标中的 `steam_icon_<appid>.png`） |
| 更新 | 仅在窗格可见时：进入视野时读取一次，之后每当某个库的 `steamapps` 文件夹中的清单或 `libraryfolders.vdf` 变化时（合并 2 秒）。位于后台标签页或窗口最小化时不做任何事 |
| 平台 | Windows、macOS、Linux（原生、Flatpak 和 snap 版 Steam） |
| 隐私 | 不发出网络请求。不写入 Steam 的文件，也不在磁盘上保留任何内容：列表和图片只在窗格可见期间保存在内存中 |

<p align="center">
  <img src="../screenshots/pane-steam.jpg" alt="单独的 STEAM 窗格：旁边带有 RECENT 和 A–Z 的筛选框，下方是虚构游戏的网格，每个图标以主题强调色绘制，其中一个标有 UPDATE，底部显示 1 library · 0 hidden 和信息标记">
  <br><sub>STEAM · 虚构的游戏和图标</sub>
</p>

- 游戏以磁贴显示，按最近游玩（**RECENT**）或名称（**A–Z**）排序；顺序随窗格保存。从未玩过的游戏排在玩过的之后，按名称排序。
- 输入即筛选；Enter 启动第一个匹配项。Escape 清空筛选，并关闭用快捷键弹出的窗格。
- 等待更新的游戏标有 **UPDATE**。指针停在磁贴上或用键盘移到磁贴时，会打开一张卡片，显示其大小、最后游玩时间、所在库（主文件夹显示为 `~`）、所属的 Steam（Flatpak 或 snap）及其 appid。
- 图片与启动器图标一样采用主题强调色，悬停时显示原色（Business 主题中始终为原色）。只有当磁贴滚动到视野中或距离视野半个窗格以内时才请求图片；没有图片的游戏显示首字母，并在 Steam 下一次做出更改时重新查找。
- 窗格打开期间安装的游戏会在 Steam 完成安装时出现；首次下载中的游戏在此之前计入 *hidden*。
- 底部显示读取了多少个库、排除了多少项；其中的 ⓘ 打开[诊断](#诊断)。

## 查找位置

| 系统 | 依次尝试的位置 |
| --- | --- |
| Windows | 若已设置则先试 `steam.root`；注册表的 `HKCU\Software\Valve\Steam\SteamPath`，然后是 `HKLM\SOFTWARE\WOW6432Node\Valve\Steam\InstallPath`（用 `reg.exe` 读取）；`%ProgramFiles(x86)%\Steam` |
| macOS | 若已设置则先试 `steam.root`；`~/Library/Application Support/Steam` |
| Linux | 若已设置则先试 `steam.root`；`~/.steam/steam`、`~/.steam/root`、`~/.steam/debian-installation`、`$XDG_DATA_HOME/Steam` 和 `~/.local/share/Steam`（相同时只算一个）；Flatpak 的 `~/.var/app/com.valvesoftware.Steam/.local/share/Steam` 和 `…/data/Steam`；snap 的 `~/snap/steam/common/.local/share/Steam` |

- 每个位置都会尝试，两次到达的同一文件夹（`~/.steam/steam` 是指向数据文件夹的链接）只读取一次。含有 `steamapps/libraryfolders.vdf` 或 `config/libraryfolders.vdf` 的文件夹被视为一个 Steam。
- 库是 `libraryfolders.vdf` 列出的那些，当前格式和旧格式都能读取；不存在的库（已拔出的驱动器）会被跳过，并在诊断中注明。
- 两个 Steam（原生和 Flatpak）中的同一游戏只显示一个磁贴：取最后游玩的那份，相同时取先找到的那份。
- 在 macOS 上，另一个驱动器上的库可能会让系统询问是否允许 elecdex 读取；若拒绝则跳过，诊断会说明在哪里允许（隐私与安全性 → 文件和文件夹）。

## 列出哪些游戏

| 排除 | 原因 |
| --- | --- |
| 首次下载中的安装 | 其清单既没有“已安装”标志，也还没有任何 depot。正在更新的游戏保留，并标有 UPDATE |
| 工具 | Proton、Steam Linux Runtime、Steamworks Common Redistributables 等 Steam 安装的工具，按 appid、名称或其文件夹中的 `toolmanifest.vdf` 识别 |
| 原声音乐 | Steam 将原声音乐安装在 `steamapps/music/` 而不是 `common/` 下，并作为应用列出：没有可启动的内容，因此不显示。在 `common/` 下也有文件夹的会显示。没有 `toolmanifest.vdf` 的工具 SteamVR 会显示 |
| 损坏的清单 | 无法解析、没有名称，或其中的 appid 与文件名不符 |
| 过大的清单 | 超过 1 MB：不读取 |
| 重复 | 第二个 Steam 中的同一游戏 |

最多读取 64 个库和 5,000 个清单；只有当清单的时间或大小变化时才会重新读取。

## 启动游戏

| 系统 | 方式 |
| --- | --- |
| Windows、macOS | 将 `steam://rungameid/<appid>` 交给系统，由系统转给 Steam；仅当有应用注册了 `steam://` 时才这样做，否则窗格会说明没有 |
| Linux，原生 Steam | `steam steam://rungameid/<appid>`，在 `PATH` 中查找（仅绝对路径项），找不到时用 `/usr/games/steam` 或 `/usr/bin/steam` |
| Linux，Flatpak | `flatpak run com.valvesoftware.Steam steam://rungameid/<appid>` |
| Linux，snap | `snap run steam steam://rungameid/<appid>` |

- 页面只用 appid 指代游戏；主进程在自己的列表中查找并自行组装地址，因此页面无法发送任何路径、命令或其他 `steam://` 地址。
- 启动时磁贴闪烁 0.6 秒。Steam 接收后，状态行显示 `sent to Steam: <游戏>`（Steam 本身和游戏可能仍在启动中）。启动途中可以按另一个游戏；同一个游戏按两次只启动一次。状态行只显示最后按下的游戏的成功，任何失败都会显示。1.5 秒内失败（找不到命令、以错误退出）会以红色在状态行显示 4 秒，不会被下一次按下的提示覆盖。弹出的窗格在最后按下的游戏闪烁结束时关闭；但若该次按下之后得知了失败则不关闭。关闭时仍留在状态行的失败会以通知（toast）告知。窗格关闭后、或在标签页后面或最小化期间得知的失败，也以通知告知。
- 之后由 Steam 决定：它可能要求先更新游戏，或启动自身。

## 诊断

找不到 Steam 时，诊断代替窗格显示，并带有 **LOOK AGAIN**，立即重新查找 Steam（找不到期间不监视任何文件夹，因此期间安装的 Steam 由它找到）；窗格的快捷键把键盘焦点放到这个按钮上。否则底部的 ⓘ 会在列表上方打开它（再按 ⓘ 或 Escape 关闭）。**COPY** 将文本放到剪贴板，便于粘贴到 issue 中：

- elecdex 的版本、系统以及 elecdex 的安装方式（Linux 上为 .deb 或 AppImage）；
- 启动游戏所用的程序及其找到的位置，以及注册了 `steam://` 的应用（Linux 上可能要等待 `xdg-mime`，仅在列表上方打开时和 COPY 时查询）；
- 每个尝试过的位置及结果（`ok`、`absent`、`no libraryfolders.vdf`、`unreadable`、`duplicate of …`），每个库的游戏数量或未读取的原因，以及正在监视的文件夹；
- `libraryfolders.vdf` 的格式（未读取的说明原因：过大、损坏、无法读取）、读取和排除的清单数量及原因，以及 `librarycache` 中图片的布局。

主文件夹显示为 `~`，用户名显示为 `<user>`；不包含任何游戏名称和账户 id。其他路径（`/mnt/games/…`）按原样显示，窗格中也注明了这一点。

## 设置

| 键 | 默认值 | |
| --- | --- | --- |
| `steam.root` | `""` | 最先尝试的 Steam 文件夹。在 *设置 → steam* 中用 **CHOOSE…** 通过系统自己的文件夹对话框选择，仅当该文件夹中有 Steam 时才会写入；**CLEAR** 将其清空。页面无法以其他方式设置它；`settings.json` 可以手动编辑 |
| `steam.look` | `"icon"` | 磁贴的图片：`icon`（与启动器相同的小方形图标）、`cover`（竖长的库封面）、`logo`（游戏的标志，没有时用图标；标志本身就是标题，其下不显示名称）。按语言存放的图片（`logo_japanese.png`）优先使用游戏自身语言的，封面按两个名称（`library_600x900`、`library_capsule`）查找。所有 STEAM 窗格共用 |

## 设计文档

- [docs/steam.md](../steam.md)（日文）：完整设计、每项选择的理由以及评审记录。
- [docs/steam-mock](../steam-mock/index.html)：窗格所依据的模型。
