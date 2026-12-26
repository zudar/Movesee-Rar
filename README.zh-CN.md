# MoveSee Rar

[English](README.md) · **简体中文**

仿 WinRAR 的 Windows 压缩 / 解压工具：同样的工具栏、地址栏、六列文件列表、右键菜单、"压缩文件名和参数"与"解压路径和选项"对话框，以及压缩 / 解压进度条。

界面用 Electron（HTML/CSS/JS）实现，压缩算法全部交给**内置的命令行引擎**——7-Zip 与 WinRAR 控制台版，随程序放在 `engine/` 里。目标机器不需要 Node.js、不需要装 7-Zip 或 WinRAR、不需要联网。

![主界面](screenshots/10-main-zh.png)

> 本项目**仅限个人使用**，见 [LICENSE](LICENSE)。不可用于商业再分发——内置的 `Rar.exe` 属于 WinRAR（共享软件）。

---

## 功能

| 分类 | 支持内容 |
| --- | --- |
| 创建压缩包 | **7z、zip、tar、rar**；压缩方式 存储/最快/较快/标准/较好/最好；分卷（1 MB~4480 MB）；密码加密（7z AES-256、zip 可选 AES-256、rar 走 WinRAR 加密）；压缩后删除源文件 |
| 打开 / 浏览 | 7z、zip、rar、tar、gz、tgz、xz、bz2、cab、iso 等；双击文件夹进入；**双击文件用系统关联程序打开**；地址栏显示"压缩包\内部路径" |
| 打开包内文件 | 双击 / Enter /「查看」→ 先解到缓存目录（`%TEMP%\MoveSee Rar-preview\<指纹>`）再交给关联程序，第二次打开秒开；另有内置文本预览与「另存为…」 |
| 解压 | 全部或仅选中项；目标路径、子文件夹、覆盖/跳过/自动重命名、密码；完成后可直接打开目录 |
| 其他命令 | 测试完整性、查看、从压缩包删除（含 rar）、全包查找、压缩文件信息、生成报告、复制完整路径 |
| 交互 | 拖放：**没打开压缩包时拖入压缩包就直接打开它**；已打开压缩包时拖入文件会加到**当前所在的那层目录**，加完仍停在该目录。右键菜单、方向键 / Ctrl+A / Shift 多选、Delete 删除、F5 刷新、F3 查找、Backspace 返回上级 |
| 多语言 | 简体中文 / English，菜单「选项 → 语言」或设置里即时切换，可选「跟随系统」，选择持久保存 |
| 资源管理器集成 | **仅安装版**：多选文件/文件夹 →「添加到 MoveSee Rar」；压缩包右键 →「解压到当前文件夹」「解压到同名文件夹」（7z、zip、rar、tar、gz、tgz、bz2、xz、cab、iso） |

追加文件默认是"添加并替换"：新增文件、覆盖改动过的同名文件，**包内其它条目原样保留**。另有"添加并更新"和"同步压缩文件内容"。

## 截图

| 压缩参数 | 解压选项 |
| --- | --- |
| ![压缩参数](screenshots/11-add-dialog.png) | ![解压选项](screenshots/12-extract-dialog.png) |

| 英文界面 | 设置（语言） |
| --- | --- |
| ![英文界面](screenshots/13-main-en.png) | ![设置](screenshots/14-settings-en.png) |

## 下载

[Releases](https://github.com/zudar/Movesee-Rar/releases) 页面提供源码包。可执行文件**不入库**，请按[从源码构建](#从源码构建)一节用脚本本地打包（三个可执行产物都大于 GitHub 网页上传的 64 MiB 上限，因此没有附成 Release 资产）。

| 形态 | 脚本产出的文件 | 大小 | 特点 |
| --- | --- | --- | --- |
| 安装版 | `MoveSee-Rar-Setup-1.0.0.exe` | 约 82 MB | 装到当前用户目录（不需要管理员），建桌面/开始菜单快捷方式，有卸载程序，注册资源管理器右键菜单 |
| 便携版 | `MoveSee-Rar-Portable-1.0.0.exe` | 约 75 MB | 单文件 exe，不写注册表；首次启动自解压到 `%TEMP%\MoveSee-Rar`，约 3~8 秒 |
| 绿色版 | `MoveSee-Rar-Portable-Green-1.0.0.zip` | 约 111 MB | 解压到任意目录，双击 `MoveSee Rar.exe` 立即启动，删目录即卸载 |
| 源码 | `MoveSee-Rar-Source.zip` | 约 2.4 MB | 不含 `node_modules` / `dist` 的源码 |

三种可运行形态都自带 Electron 运行时 + `7z.exe`、`7z.dll`、`Rar.exe`。

## 命令行

图形界面和命令行是同一个 exe（`MoveSee Rar.exe`）：

```bat
MoveSee Rar                                打开图形界面
MoveSee Rar D:\备份.7z                      用图形界面打开这个压缩包
MoveSee Rar h                              查看帮助（也可 -h / -? / --help）

MoveSee Rar a  备份.7z  D:\项目资料  -mx=9    新建 / 追加（格式随扩展名）
MoveSee Rar a  秘密.zip 报告.docx  -p123456   加密压缩
MoveSee Rar x  备份.7z  D:\还原  -o-         解压并保留目录结构；-o- 跳过已存在文件
MoveSee Rar e  备份.7z  D:\平铺              解压但把所有文件平铺到一个目录
MoveSee Rar l  备份.7z                       列表
MoveSee Rar t  备份.7z                       测试完整性
MoveSee Rar d  备份.7z  项目资料\日志_1.log   删除包内文件或目录
```

参数：`-p<密码>`（紧跟，不留空格）、`-mx=0..9`（0 存储 … 9 最好）、`-o+` / `-o-`。
退出码：`0` 成功、`1` 执行失败、`2` 参数错误——可直接用在 bat 脚本里。

另有三条给资源管理器右键用的入口（脚本里也能用）：

```bat
MoveSee Rar --shell-add "D:\a.txt" "D:\b"            弹出新建压缩包对话框（多个路径合并成一个包）
MoveSee Rar --shell-extract-here "D:\备份.7z"        解压到压缩包所在目录，完成后自动退出
MoveSee Rar --shell-extract-to   "D:\备份.7z"        解压到 D:\备份\，完成后自动退出
```

> 命令行请用**安装版**或**绿色版**。单文件便携版是 NSIS 自解压外壳，子进程拿不到父进程 stdout，命令行输出会丢（图形界面正常）。

说明：

- 路径有空格要加引号；包内路径用 `/` 或 `\` 都行。
- 程序是 Windows GUI 子系统，PowerShell 的 `>` 重定向拿到的是空文件，要重定向请用 `| Out-File` 或 `cmd /c "... > 日志.txt"`。

## 右键集成（仅安装版）

安装时由 `build/installer.nsh` 写入 `HKCU\Software\Classes`（不需要管理员权限），卸载时自动清理：

| 菜单位置 | 多选 | 行为 |
| --- | --- | --- |
| 文件 / 文件夹 →「添加到 MoveSee Rar」 | 支持（`MultiSelectModel=Player`） | 多选的项目合并成一个"压缩文件名和参数"对话框，默认包名取第一个项目，目标目录为该项目所在目录 |
| 压缩包 →「解压到当前文件夹」 | 单个 | 解到压缩包所在目录 |
| 压缩包 →「解压到同名文件夹」 | 单个 | 解到 `<所在目录>\<包名>\` |

多个 `--shell-add`（资源管理器会逐项调用）会自动合并：程序只允许一个实例，第一个实例用 700ms 防抖把路径收集齐，再一次性弹出一个对话框。

## 多语言

菜单「选项 → 语言」（简体中文 / English / 跟随系统）或设置对话框里的「界面语言」下拉。选择存到 `%APPDATA%\MoveSee Rar\settings.json`：

```json
{ "lang": "auto" }
```

`auto` 跟随系统语言。菜单栏、窗口标题、对话框标题、提示、状态栏、帮助与关于文本都会立刻跟着变，不用重启。实现上以中文原文作为字典 key（`renderer/locales.js`），`renderer/i18n.js` 用 TreeWalker 替换文本节点并记住原文，配合 MutationObserver 兜住后插入的列表行与对话框，所以切回中文是无损的。

## 引擎与授权

| 格式 | 引擎 | 说明 |
| --- | --- | --- |
| 7z / zip / tar（读写） | `engine/7z.exe` + `engine/7z.dll` | 已内置，7-Zip 25.01，LGPL（`engine/7-Zip-License.txt`） |
| rar 及其它格式（读） | `engine/7z.exe` | 内置引擎即可读 RAR/RAR5、ISO、CAB 等 |
| rar（写） | `engine/Rar.exe` | 已内置，WinRAR 6.24 控制台版（`engine/WinRAR-License.txt`） |

查找顺序：环境变量（`SEVENZIP` / `RAREXE`）→ 程序目录 `engine\` → 系统安装路径（`C:\Program Files\7-Zip`、`C:\Program Files\WinRAR`）。

7-Zip 为 LGPL，可随程序分发。`Rar.exe` 属于 WinRAR（**共享软件**）——这也是本项目只做个人使用的原因。若需商业再分发，请取得 WinRAR 授权（`rarreg.key`）或让用户自行安装 WinRAR（检测不到 `Rar.exe` 时会自动禁用 rar 写入）。

## 从源码构建

需要 Node.js 18+ 与 npm：

```bat
npm install
npm start                 :: 开发模式运行
```

打包：

```bat
powershell -ExecutionPolicy Bypass -File tools\make-icon.ps1        :: 生成 build\app.ico
powershell -ExecutionPolicy Bypass -File tools\build-installer.ps1  :: dist\MoveSee-Rar-Setup-<版本>.exe
npx electron-builder --prepackaged dist\win-unpacked --win portable --x64
```

`build-installer.ps1` 做三步：`electron-builder --dir` → 用 `rcedit` 给 `dist\win-unpacked\MoveSee Rar.exe` 写图标与版本信息 → `electron-builder --prepackaged … --win nsis`。

国内网络可先设镜像：

```bat
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
set CSC_IDENTITY_AUTO_DISCOVERY=false
```

## 目录结构

```
main.js                 主进程：窗口、原生菜单、IPC、命令行、右键入口、语言设置
preload.js              contextBridge 暴露给界面的受限 API
archive.js              引擎封装：7z / Rar 调用、进度解析、目标目录
engine/                 内置 7z.exe、7z.dll、Rar.exe 及许可文件
renderer/               index.html、style.css、app.js、locales.js、i18n.js、app.png
build/                  app.ico、installer.nsh（资源管理器右键集成）
tools/                  make-icon.ps1、build-installer.ps1、rcedit-x64.exe
test/smoke.js           引擎冒烟测试（node test/smoke.js）
screenshots/            README 用的界面截图
```

## 实现要点

- **列表**：一次 `7z l -slt -ba` 取回全部条目，前端按路径建索引，文件夹切换是纯前端渲染。
- **中文文件名**：7z 调用带 `-sccUTF-8`，Rar 调用带 `-scuc`，避免 GBK 乱码。
- **添加到当前目录**：7-Zip 没有"加前缀"开关，所以在临时目录里建 `staging/<当前目录>/<文件名>` 的结构（文件优先用硬链接），把临时根当作 `cwd` 传给引擎，结束后删除 staging。7z / zip / tar / rar 表现一致。
- **拖放**：Electron 32 起 `File.path` 被移除，改用 preload 里的 `webUtils.getPathForFile`（`window.dbz.pathOf`）。
- **用关联程序打开**：包内文件先解到 `%TEMP%\MoveSee Rar-preview\<md5(归档路径+大小+修改时间)>` 再交给系统，下次打开同一归档的同一文件直接复用；解完去掉只读属性，方便编辑器保存。
- **不要给 7-Zip 传 `-u` 组合**（如 `-up0q3r2x1y2z1`）：`-u` 会删掉未被通配符覆盖的旧条目，曾导致"往已有包里加一个文件，整个包被清空"。
- **进度**：7z 用 `-bsp1` 拿真实百分比；Rar 控制台只能逐文件报进度，进度条改为不定长并显示当前文件名。
- **密码**：两个引擎都用 `-p<密码>`。注意 RAR 的 `-p-` 含义是"空密码"而不是"不询问密码"，所以**创建时不带 `-p`**，只在读取/解压时用 `-p-` 防止卡在交互输入。
- **RAR 路径掩码**：`Rar.exe` 只认反斜杠，`a/b.txt` 必须转成 `a\b.txt`，否则报 "No files to extract"。

## 已知限制

- 内置 `Rar.exe` 为未注册的 WinRAR 6.24 控制台版，请遵守上面的授权说明。
- 密码通过命令行参数传给引擎，本机其他进程理论上可见，不要用在需要防本机窥探的场景。
- Rar 控制台版没有总体百分比，rar 的压缩/解压显示不定长进度。
- 超大压缩包（数万条目）一次性渲染，5 万条以内流畅。
- 用关联程序打开的是**临时副本**：在记事本/WPS 里改完不会写回压缩包，要更新请「另存为…」后重新添加。

## 许可

[仅限个人使用](LICENSE)——可自由使用、修改、自行构建；不得商业再分发。内置第三方组件各自遵循其许可（7-Zip LGPL、WinRAR 共享软件）。
