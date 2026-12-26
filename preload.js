'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('dbz', {
  // 拖放进来的 File 对象要转成本地路径（Electron 32+ 已移除 File.path）
  pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return ''; } },
  engineCheck: () => ipcRenderer.invoke('engine:check'),
  appInfo: () => ipcRenderer.invoke('app:info'),

  pickArchive: () => ipcRenderer.invoke('dialog:openArchive'),
  pickFiles: () => ipcRenderer.invoke('dialog:openFiles'),
  pickDir: (def) => ipcRenderer.invoke('dialog:openDir', def),
  saveArchive: (def) => ipcRenderer.invoke('dialog:saveArchive', def),

  list: (file, password) => ipcRenderer.invoke('archive:list', { file, password }),
  add: (p) => ipcRenderer.invoke('archive:add', p),
  extract: (p) => ipcRenderer.invoke('archive:extract', p),
  test: (p) => ipcRenderer.invoke('archive:test', p),
  remove: (p) => ipcRenderer.invoke('archive:remove', p),
  cancel: (jobId) => ipcRenderer.invoke('job:cancel', jobId),
  view: (p) => ipcRenderer.invoke('archive:view', p),
  openFile: (p) => ipcRenderer.invoke('archive:openFile', p),
  saveAs: (p) => ipcRenderer.invoke('archive:saveAs', p),

  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  reveal: (p) => ipcRenderer.invoke('shell:reveal', p),
  isDir: (p) => ipcRenderer.invoke('fs:isDir', p),
  exists: (p) => ipcRenderer.invoke('fs:exists', p),

  onProgress: (cb) => ipcRenderer.on('progress', (_e, d) => cb(d)),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, a) => cb(a)),

  // 语言
  lang: () => { try { return ipcRenderer.sendSync('lang:get'); } catch (_) { return 'zh-CN'; } },
  langSetting: () => { try { return ipcRenderer.sendSync('lang:setting'); } catch (_) { return 'auto'; } },
  setLang: (code) => ipcRenderer.invoke('lang:set', code),
  onLang: (cb) => ipcRenderer.on('lang', (_e, l) => cb(l)),

  // 资源管理器右键菜单 / 第二次启动传进来的东西
  onShellAdd: (cb) => ipcRenderer.on('shell:add', (_e, files) => cb(files)),
  onShellOpen: (cb) => ipcRenderer.on('shell:open', (_e, file) => cb(file)),
});
