'use strict';
const { app, BrowserWindow, ipcMain, Menu, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const arch = require('./archive');
const PACK = require('./renderer/locales');

let win = null;
const jobs = new Map(); // jobId -> child process

/* ---------------- 界面语言 ---------------- */
let settings = { lang: 'auto' };
let lang = 'zh-CN';       // 实际生效：zh-CN / en-US
const tr = (s) => (/^zh/i.test(lang) ? s : (PACK.en[s] || s));
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch (_) {}
  resolveLang();
}
function resolveLang() {
  const want = settings.lang || 'auto';
  lang = want === 'auto'
    ? (String(app.getLocale() || '').toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US')
    : want;
  return lang;
}
function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (_) {}
}

/* ---------------- 命令行（WinRAR 风格） ----------------
 * MoveSee Rar a  <压缩包> <文件...> [-p密码] [-mx=5]   添加/创建
 * MoveSee Rar x  <压缩包> [目标目录] [-p密码] [-o+]     解压（保留路径）
 * MoveSee Rar e  <压缩包> [目标目录] [-p密码]           解压（不保留路径）
 * MoveSee Rar l  <压缩包> [-p密码]                     列表
 * MoveSee Rar t  <压缩包> [-p密码]                     测试
 * MoveSee Rar d  <压缩包> <内部路径...>                删除
 */
const CLI_CMDS = new Set(['a', 'add', 'x', 'extract', 'e', 'l', 'list', 'v', 't', 'test', 'd', 'delete', 'h', 'help', '-h', '-?', '/?', '--help']);

function readCli() {
  const raw = process.argv.slice(1).filter((a) => a && a !== '.');
  if (!raw.length) return null;
  const first = String(raw[0]).toLowerCase();
  if (!CLI_CMDS.has(first)) return null;
  return { cmd: first, rest: raw.slice(1) };
}

/* 输出走 process.stdout（Electron 在 Windows 下只有这条管道可靠），退出前显式 flush */
function writeFd(fd, s) {
  try { (fd === 2 ? process.stderr : process.stdout).write(s); } catch (_) {}
}
const eol = (s = '') => writeFd(1, s + '\n');
const eer = (s = '') => writeFd(2, s + '\n');
function flushOut() {
  return new Promise((res) => {
    let left = 2;
    const hit = () => { if (--left <= 0) res(); };
    try { process.stdout.write('', hit); } catch (_) { hit(); }
    try { process.stderr.write('', hit); } catch (_) { hit(); }
  });
}

/* 中日韩字符占两列，用于对齐列表 */
function dispW(s) {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    const wide = (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3)
      || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6);
    w += wide ? 2 : 1;
  }
  return w;
}
const padR = (s, n) => s + ' '.repeat(Math.max(0, n - dispW(s)));
const padL = (s, n) => ' '.repeat(Math.max(0, n - dispW(s))) + s;
/* 按显示宽度截断，超出用 … 结尾 */
function clipW(s, w) {
  if (dispW(s) <= w) return s;
  let out = '', cur = 0;
  for (const ch of s) {
    const cw = dispW(ch);
    if (cur + cw > w - 1) break;
    out += ch; cur += cw;
  }
  return out + '…';
}
const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/* 只有在真正的控制台里才画进度条，重定向到文件时保持干净输出 */
function cliProgress(p, line) {
  if (!process.stdout.isTTY) return;
  const text = p >= 0 ? `${String(p).padStart(3)}%  ${line || ''}` : (line || '');
  writeFd(1, '\r' + text.slice(0, 74) + ' '.repeat(Math.max(0, 74 - text.length)));
}
function cliProgressDone() {
  if (!process.stdout.isTTY) return;
  writeFd(1, '\r' + ' '.repeat(76) + '\r');
}

function printHelp() {
  eol('MoveSee Rar 1.0 —— 仿 WinRAR 的压缩 / 解压工具（内置 7-Zip 与 RAR 引擎）');
  eol('');
  eol('用法：');
  eol('  MoveSee Rar                          打开图形界面');
  eol('  MoveSee Rar <压缩包>                 用图形界面打开该压缩包');
  eol('  MoveSee Rar a  <压缩包> <文件...>    添加文件 / 新建压缩包（格式随扩展名：7z/zip/tar/rar）');
  eol('  MoveSee Rar x  <压缩包> [目标目录]   解压，保留子目录结构（默认解到当前目录）');
  eol('  MoveSee Rar e  <压缩包> [目标目录]   解压，不保留子目录结构（全部平铺）');
  eol('  MoveSee Rar l  <压缩包>              列出内容');
  eol('  MoveSee Rar t  <压缩包>              测试完整性');
  eol('  MoveSee Rar d  <压缩包> <内部路径...> 删除包内文件或目录');
  eol('  MoveSee Rar h                        显示本帮助');
  eol('');
  eol('参数：');
  eol('  -p<密码>    加密 / 解密用的密码，直接跟在 -p 后面，如 -pabc123');
  eol('  -mx=0..9    压缩级别，0 存储 / 5 标准 / 9 最好（默认 5）');
  eol('  -o+ / -o-   解压时覆盖已存在文件 / 跳过已存在文件（默认覆盖）');
  eol('');
  eol('示例：');
  eol('  MoveSee Rar a 备份.7z D:\\项目资料 -mx=9');
  eol('  MoveSee Rar a 秘密.zip 报告.docx -p123456');
  eol('  MoveSee Rar x 备份.7z D:\\还原 -o-');
  eol('  MoveSee Rar l 备份.7z');
  eol('  MoveSee Rar d 备份.7z 项目资料\\日志_1.log');
  eol('');
  eol('退出码：0 成功，1 执行失败，2 参数错误');
}

async function runCli({ cmd, rest }) {
  if (cmd === 'h' || cmd === 'help' || cmd === '-h' || cmd === '-?' || cmd === '/?' || cmd === '--help') {
    printHelp();
    return 0;
  }
  const flags = rest.filter((a) => a.startsWith('-') && a.length > 1);
  const pos = rest.filter((a) => !(a.startsWith('-') && a.length > 1));
  const pFlag = flags.find((f) => /^-p/i.test(f));
  if (pFlag && pFlag.length <= 2) { eer('密码请直接跟在 -p 后面，例如 -pabc123'); return 2; }
  const password = pFlag ? pFlag.slice(2) : '';
  const owFlag = flags.find((f) => /^-o[+-]/i.test(f));
  const overwrite = owFlag && owFlag.endsWith('-') ? 'skip' : 'overwrite';
  const lvFlag = flags.find((f) => /^-mx?=?/i.test(f));
  const level = lvFlag ? Math.max(0, Math.min(9, parseInt(lvFlag.replace(/^-mx?=?/i, ''), 10) || 0)) : 5;

  const needArchive = () => { eer('缺少压缩包路径，用 “MoveSee Rar h” 查看用法'); return 2; };

  if (cmd === 'a' || cmd === 'add') {
    if (pos.length < 2) { eer('用法：MoveSee Rar a <压缩包> <文件或文件夹...> [-p密码] [-mx=5]'); return 2; }
    const archive = path.resolve(pos[0]);
    const files = pos.slice(1).map((f) => path.resolve(f));
    for (const f of files) if (!fs.existsSync(f)) { eer('找不到：' + f); return 2; }
    const ext = path.extname(archive).slice(1).toLowerCase();
    const format = ['7z', 'zip', 'tar', 'rar'].includes(ext) ? ext : '7z';
    if (format === 'rar' && !arch.hasRar()) { eer('创建 RAR 需要 Rar.exe，请确认程序目录下的 engine\\Rar.exe 存在'); return 2; }
    const exists = fs.existsSync(archive);
    eol(`${exists ? '更新' : '创建'} ${archive}（${format}，级别 ${level}${password ? '，带密码' : ''}）`);
    await arch.add(archive, files, { format, level, password }, cliProgress);
    cliProgressDone();
    eol(`完成：${path.basename(archive)}  共 ${files.length} 个对象`);
    return 0;
  }

  if (cmd === 'x' || cmd === 'extract' || cmd === 'e') {
    if (!pos.length) return needArchive();
    const archive = path.resolve(pos[0]);
    if (!fs.existsSync(archive)) { eer('找不到压缩包：' + archive); return 2; }
    const dest = path.resolve(pos[1] || process.cwd());
    const keepPath = !(cmd === 'e');
    eol(`解压 ${archive}\n   → ${dest}${keepPath ? '' : '（不保留目录结构）'}`);
    await arch.extract(archive, dest, { overwrite, password, keepPath }, cliProgress);
    cliProgressDone();
    eol('完成');
    return 0;
  }

  if (cmd === 'l' || cmd === 'list' || cmd === 'v') {
    if (!pos.length) return needArchive();
    const archive = path.resolve(pos[0]);
    if (!fs.existsSync(archive)) { eer('找不到压缩包：' + archive); return 2; }
    const items = await arch.list(archive, password);
    const files = items.filter((i) => !i.isDir);
    const dirs = items.filter((i) => i.isDir);
    eol('');
    eol('  ' + padR('名称', 38) + padL('大小', 10) + '  ' + padL('压缩后', 9) + '   修改时间');
    eol('  ' + '-'.repeat(78));
    for (const it of items) {
      const name = it.isDir ? it.path + '/' : it.path;
      eol('  ' + padR(clipW(name, 36), 38)
        + padL(it.isDir ? '' : num(it.size), 10) + '  '
        + padL(it.isDir ? '' : num(it.packed), 9) + '   '
        + (it.encrypted ? '加密 ' : '     ') + (it.modified || '').slice(0, 16));
    }
    eol('  ' + '-'.repeat(78));
    eol(`  共 ${files.length} 个文件、${dirs.length} 个文件夹，原始大小 ${num(files.reduce((s, i) => s + i.size, 0))} 字节，压缩后 ${num(files.reduce((s, i) => s + i.packed, 0))} 字节`);
    return 0;
  }

  if (cmd === 't' || cmd === 'test') {
    if (!pos.length) return needArchive();
    const archive = path.resolve(pos[0]);
    if (!fs.existsSync(archive)) { eer('找不到压缩包：' + archive); return 2; }
    eol(`测试 ${archive}`);
    const res = await arch.test(archive, { password }, cliProgress);
    cliProgressDone();
    const bad = /error|错误|Can not|Cannot/i.test(res || '');
    eol(bad ? '测试发现问题' : '测试完成：未发现错误');
    return bad ? 1 : 0;
  }

  if (cmd === 'd' || cmd === 'delete') {
    if (pos.length < 2) { eer('用法：MoveSee Rar d <压缩包> <内部路径...>'); return 2; }
    const archive = path.resolve(pos[0]);
    if (!fs.existsSync(archive)) { eer('找不到压缩包：' + archive); return 2; }
    const items = pos.slice(1).map((i) => i.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''));
    eol(`从 ${path.basename(archive)} 删除 ${items.length} 个对象`);
    await arch.remove(archive, items, cliProgress);
    cliProgressDone();
    eol('完成');
    return 0;
  }

  printHelp();
  return 2;
}

const cli = readCli();

/* ---------------- 资源管理器右键菜单（由安装程序注册） ----------------
 * --shell-add <文件或文件夹...>   多选 → 新建压缩包（多实例合并到同一窗口）
 * --shell-extract-here <压缩包>   解压到压缩包所在文件夹
 * --shell-extract-to   <压缩包>   解压到以压缩包名命名的子文件夹
 */
const SHELL_MODES = { '--shell-add': 'add', '--shell-extract-here': 'here', '--shell-extract-to': 'to' };
function readShell() {
  const raw = process.argv.slice(1);
  const i = raw.findIndex((a) => SHELL_MODES[a]);
  if (i < 0) return null;
  return { mode: SHELL_MODES[raw[i]], files: raw.slice(i + 1).filter((a) => a && !a.startsWith('--')) };
}
const shellReq = cli ? null : readShell();

/* 支持“用MoveSee Rar打开”传入的压缩文件路径（双击关联 / 命令行）
 * 右键菜单模式（--shell-*）下，参数是给菜单命令用的，不当成要打开的文件 */
const startupFile = (cli || shellReq) ? '' : process.argv.slice(1).find((a) => {
  if (!a || a === '.' || a.startsWith('-')) return false;
  try { return fs.existsSync(a) && fs.statSync(a).isFile(); } catch { return false; }
}) || '';

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 720,
    minWidth: 760,
    minHeight: 460,
    backgroundColor: '#f2f3f5',
    icon: path.join(__dirname, 'renderer', 'app.png'),
    title: tr('MoveSee Rar'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { open: startupFile || '' } });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
}

const send = (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); };

function buildMenu() {
  const cmd = (label, action, accel) => ({ label, accelerator: accel, click: () => send('menu', action) });
  const template = [
    {
      label: tr('文件(&F)'),
      submenu: [
        cmd(tr('打开压缩文件…'), 'open', 'Ctrl+O'),
        cmd(tr('新建压缩文件…'), 'new', 'Ctrl+N'),
        { type: 'separator' },
        cmd(tr('关闭压缩文件'), 'close'),
        cmd(tr('压缩文件信息…'), 'info', 'Ctrl+I'),
        { type: 'separator' },
        { label: tr('退出'), role: 'quit', accelerator: 'Alt+F4' },
      ],
    },
    {
      label: tr('命令(&C)'),
      submenu: [
        cmd(tr('添加文件到压缩文件…'), 'add', 'Alt+A'),
        cmd(tr('解压到指定文件夹…'), 'extract', 'Alt+E'),
        cmd(tr('测试压缩文件'), 'test', 'Alt+T'),
        cmd(tr('打开（系统关联程序）'), 'view', 'Alt+V'),
        cmd(tr('文本预览（内置）'), 'preview', 'Alt+P'),
        cmd(tr('删除文件'), 'delete', 'Del'),
        { type: 'separator' },
        cmd(tr('查找…'), 'find', 'Ctrl+F'),
      ],
    },
    {
      label: tr('工具(&T)'),
      submenu: [
        cmd(tr('生成报告…'), 'report'),
        cmd(tr('显示引擎信息'), 'engine'),
      ],
    },
    {
      label: tr('选项(&O)'),
      submenu: [
        cmd(tr('设置…'), 'settings'),
        {
          label: tr('语言'),
          submenu: [
            { label: '简体中文', type: 'radio', checked: lang === 'zh-CN', click: () => setLang('zh-CN') },
            { label: 'English', type: 'radio', checked: lang === 'en-US', click: () => setLang('en-US') },
            { type: 'separator' },
            { label: tr('跟随系统'), type: 'radio', checked: (settings.lang || 'auto') === 'auto', click: () => setLang('auto') },
          ],
        },
        { type: 'separator' },
        cmd(tr('保存当前窗口大小'), 'noop'),
      ],
    },
    {
      label: tr('帮助(&H)'),
      submenu: [
        cmd(tr('使用说明'), 'help', 'F1'),
        { label: tr('关于 MoveSee Rar'), click: () => send('menu', 'about') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function setLang(code) {
  settings.lang = code || 'auto';
  saveSettings();
  resolveLang();
  buildMenu();
  send('lang', lang);
}

/* 右键"添加到压缩文件"可能被资源管理器多次调用（每个选中项一次），这里合并成一个对话框 */
let pendingAdd = [];
let addTimer = null;
function queueShellAdd(files) {
  for (const f of files) if (f && !pendingAdd.includes(f)) pendingAdd.push(f);
  clearTimeout(addTimer);
  addTimer = setTimeout(flushShellAdd, 700);
}
function flushShellAdd() {
  const files = pendingAdd.filter((f) => { try { return fs.existsSync(f); } catch (_) { return false; } });
  pendingAdd = [];
  if (!files.length) return;
  if (!win) { createWindow(); }
  const fire = () => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    send('shell:add', files);
  };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', fire);
  else fire();
}

/* 右键解压：后台直接解，出错弹系统消息框（不弹主界面） */
async function runShellExtract(mode, files) {
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const dir = path.dirname(f);
    const outDir = mode === 'here' ? dir : path.join(dir, path.basename(f).replace(/\.[^.]+$/, ''));
    try {
      await arch.extract(f, outDir, { overwrite: 'overwrite' });
    } catch (e) {
      const msg = String((e && e.message) || e);
      dialog.showErrorBox(
        `${tr('解压出错')} — ${path.basename(f)}`,
        /password|密码|Encrypt|encrypted/i.test(msg)
          ? `${path.basename(f)}\n\n${tr('加密压缩文件需要密码')}。`
          : msg.slice(0, 800)
      );
    }
  }
}

if (cli) {
  app.whenReady().then(async () => {
    let code = 1;
    try { code = await runCli(cli); }
    catch (e) { cliProgressDone(); eer('错误：' + String((e && e.message) || e)); code = 1; }
    await flushOut();
    app.exit(code);
  });
} else if (shellReq && (shellReq.mode === 'here' || shellReq.mode === 'to')) {
  /* 后台解压：不抢单实例锁，已开着的窗口不受影响 */
  app.whenReady().then(async () => { await runShellExtract(shellReq.mode, shellReq.files); app.exit(0); });
} else {
  /* 单实例：再次启动时把参数交给已有窗口（右键多选、双击关联都靠这个合并） */
  const gotLock = app.requestSingleInstanceLock({ shell: shellReq ? shellReq.mode : '', files: shellReq ? shellReq.files : [], startupFile });
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', (_e, argv, _cwd, extra) => {
      const info = extra || {};
      if (info.shell === 'add') { queueShellAdd(info.files || []); return; }
      if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
      const f = info.startupFile || argv.slice(1).find((a) => { try { return a && !a.startsWith('-') && fs.existsSync(a) && fs.statSync(a).isFile(); } catch (_) { return false; } });
      if (f) send('shell:open', f);
    });
    app.whenReady().then(() => {
      loadSettings();
      buildMenu();
      createWindow();
      app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
      if (shellReq && shellReq.mode === 'add') queueShellAdd(shellReq.files);
    });
  }
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

/* ---------------- IPC ---------------- */
ipcMain.on('lang:get', (e) => { e.returnValue = lang; });
ipcMain.on('lang:setting', (e) => { e.returnValue = settings.lang || 'auto'; });
ipcMain.handle('lang:set', (_e, code) => { setLang(code); return lang; });
ipcMain.handle('engine:check', () => ({ ok: arch.hasEngine(), exe: arch.find7z(), rar: arch.hasRar(), rarExe: arch.findRar() }));
ipcMain.handle('app:info', () => ({
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  sevenzip: arch.find7z() || '未检测到',
  rar: arch.findRar() || '未检测到',
  temp: os.tmpdir(),
}));

ipcMain.handle('dialog:openArchive', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: tr('打开压缩文件…'),
    properties: ['openFile'],
    filters: [
      { name: '压缩文件', extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'cab', 'iso', '001'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('dialog:openFiles', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: tr('添加文件到压缩文件…'),
    properties: ['openFile', 'multiSelections'],
    defaultPath: app.getPath('documents'),
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('dialog:openDir', async (_e, def) => {
  const r = await dialog.showOpenDialog(win, {
    title: tr('选择文件夹…'),
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: def || app.getPath('documents'),
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('dialog:saveArchive', async (_e, defName) => {
  const r = await dialog.showSaveDialog(win, {
    title: tr('新建压缩文件…'),
    defaultPath: defName || path.join(app.getPath('documents'), '新建压缩文件.7z'),
    filters: [
      { name: '7z 压缩文件', extensions: ['7z'] },
      { name: 'ZIP 压缩文件', extensions: ['zip'] },
      { name: 'RAR 压缩文件', extensions: ['rar'] },
      { name: 'TAR 归档', extensions: ['tar'] },
    ],
  });
  return r.canceled ? null : r.filePath;
});

ipcMain.handle('archive:list', async (_e, { file, password }) => {
  const items = await arch.list(file, password);
  const st = fs.statSync(file);
  return { items, fileSize: st.size, mtime: st.mtimeMs };
});

ipcMain.handle('archive:add', async (_e, { jobId, archive, files, opts }) => {
  await arch.add(archive, files, opts, (p, line) => send('progress', { jobId, percent: p, line }),
    (child) => jobs.set(jobId, child));
  jobs.delete(jobId);
  return true;
});

ipcMain.handle('archive:extract', async (_e, { jobId, archive, outDir, opts, items }) => {
  await arch.extract(archive, outDir, { ...opts, items }, (p, line) => send('progress', { jobId, percent: p, line }),
    (child) => jobs.set(jobId, child));
  jobs.delete(jobId);
  return true;
});

ipcMain.handle('archive:test', async (_e, { jobId, archive, password }) => {
  const out = await arch.test(archive, { password }, (p, line) => send('progress', { jobId, percent: p, line }),
    (child) => jobs.set(jobId, child));
  jobs.delete(jobId);
  return out;
});

ipcMain.handle('archive:remove', async (_e, { jobId, archive, items }) => {
  await arch.remove(archive, items, (p, line) => send('progress', { jobId, percent: p, line }),
    (child) => jobs.set(jobId, child));
  jobs.delete(jobId);
  return true;
});

ipcMain.handle('job:cancel', (_e, jobId) => {
  const c = jobs.get(jobId);
  if (c) { try { c.kill(); } catch (_) {} jobs.delete(jobId); return true; }
  return false;
});

const TEXT_EXT = ['txt', 'log', 'md', 'json', 'xml', 'ini', 'cfg', 'conf', 'csv', 'js', 'ts', 'py', 'java', 'c', 'h', 'cpp', 'cs', 'html', 'htm', 'css', 'bat', 'sh', 'yml', 'yaml', 'sql', 'vue', 'go', 'rs', 'php', 'srt', 'nfo'];

ipcMain.handle('archive:view', async (_e, { file, item, password }) => {
  const ext = (item.split('.').pop() || '').toLowerCase();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbzip-view-'));
  const out = await arch.extractOne(file, item, tmp, password);
  if (TEXT_EXT.includes(ext)) {
    let buf = fs.readFileSync(out);
    if (buf.length > 1024 * 1024) buf = buf.subarray(0, 1024 * 1024);
    const text = buf.toString('utf8').replace(/\u0000/g, '');
    return { kind: 'text', text, truncated: fs.statSync(out).size > 1024 * 1024 };
  }
  return { kind: 'other', path: out };
});

/* 用系统关联程序打开压缩包里的文件：先解到固定的预览目录（第二次直接复用，也方便程序继续占用文件） */
function previewDir(file) {
  const st = fs.statSync(file);
  const key = crypto.createHash('md5').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 12);
  return path.join(os.tmpdir(), 'MoveSee Rar-预览', key);
}

ipcMain.handle('archive:openFile', async (_e, { file, item, password }) => {
  const dir = previewDir(file);
  const target = path.join(dir, item.split('/').join(path.sep));
  if (!fs.existsSync(target) || fs.statSync(target).size === 0) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbzip-open-'));
    try {
      const out = await arch.extractOne(file, item, tmp, password);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(out, target);
      // 解压出来的可能是只读属性，去掉以免关联程序保存失败
      try { fs.chmodSync(target, 0o666); } catch (_) {}
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
    }
  }
  const err = await shell.openPath(target);
  return err || '';
});

ipcMain.handle('archive:saveAs', async (_e, { file, item, password }) => {
  const base = item.split('/').pop();
  const r = await dialog.showSaveDialog(win, { title: tr('另存为…'), defaultPath: path.join(app.getPath('documents'), base) });
  if (r.canceled) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbzip-save-'));
  const out = await arch.extractOne(file, item, tmp, password);
  fs.copyFileSync(out, r.filePath);
  return r.filePath;
});

ipcMain.handle('shell:openPath', async (_e, p) => { const e = await shell.openPath(p); return e || ''; });
ipcMain.handle('shell:reveal', async (_e, p) => { shell.showItemInFolder(p); });
ipcMain.handle('fs:isDir', (_e, p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
ipcMain.handle('fs:exists', (_e, p) => fs.existsSync(p));
