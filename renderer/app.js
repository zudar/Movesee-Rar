'use strict';
/* MoveSee Rar —— 渲染层逻辑（仿 WinRAR 的操作流程） */
const api = window.dbz;
const $ = (s) => document.querySelector(s);

const S = {
  file: null,
  entries: [],
  children: new Map(),
  cwd: '',
  sel: new Set(),
  anchor: null,
  sort: { key: 'name', dir: 1 },
  password: '',
  engineOk: false,
  rarOk: false,
  filter: '',
  busy: false,
  recent: [],
};

/* ---------------- 工具函数 ---------------- */
const num = (n) => (n || 0).toLocaleString('en-US');
function fmtSize(n) {
  if (!n) return '0';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (i === 0 ? v : v.toFixed(v < 10 ? 2 : 1)) + ' ' + u[i];
}
function fmtTime(s) {
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[1]}/${+m[2]}/${+m[3]} ${m[4]}:${m[5]}` : s;
}
const baseName = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
const dirName = (p) => p.replace(/[\\/][^\\/]*$/, '');
const extOf = (p) => { const b = baseName(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : ''; };
const TYPE = (n) => (n.isDir ? '文件夹' : (extOf(n.path) ? extOf(n.path).toUpperCase() + ' 文件' : '文件'));

/* 能被本程序读取的压缩格式扩展名（拖放判断"是打开还是添加"用） */
const ARCHIVE_EXT = ['7z', 'zip', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'tbz', 'xz', 'txz', 'z', 'cab', 'iso', '001', 'lzh', 'arj', 'wim', 'jar'];
async function isArchiveFile(p) {
  if (!p) return false;
  if (await api.isDir(p)) return false;
  return ARCHIVE_EXT.includes(extOf(p));
}

function toast(msg, ms = 2000) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._tid);
  t._tid = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------------- 模态框 ---------------- */
function modal(opts) {
  const ov = $('#overlay');
  ov.innerHTML = '';
  const dlg = document.createElement('div');
  dlg.className = 'dlg';
  dlg.style.width = (opts.width || 460) + 'px';
  dlg.innerHTML = `
    <div class="dlg-head"><span>${opts.title || ''}</span>
      <button class="x" title="关闭">✕</button>
    </div>
    <div class="dlg-body">${opts.body || ''}</div>
    ${opts.noFoot ? '' : '<div class="dlg-foot"></div>'}`;
  ov.appendChild(dlg);
  ov.classList.add('show');

  const close = () => { ov.classList.remove('show'); ov.innerHTML = ''; document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey);
  dlg.querySelector('.x').addEventListener('click', close);

  const foot = dlg.querySelector('.dlg-foot');
  if (foot) {
    (opts.buttons || [{ label: '确定', primary: true }, { label: '取消' }]).forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'btn' + (b.primary ? ' primary' : '');
      btn.textContent = b.label;
      btn.addEventListener('click', () => b.onClick ? b.onClick(close, dlg) : close());
      foot.appendChild(btn);
    });
  }
  if (opts.onMount) opts.onMount(dlg, close);
  return { dlg, close };
}

function confirmDlg(title, text, okLabel = '确定') {
  return new Promise((res) => {
    let answered = false;
    modal({
      title, width: 420,
      body: `<div style="padding:6px 2px 10px;line-height:1.6">${text}</div>`,
      buttons: [
        { label: okLabel, primary: true, onClick: (c) => { answered = true; c(); res(true); } },
        { label: '取消', onClick: (c) => { answered = true; c(); res(false); } },
      ],
      onClose: () => { if (!answered) res(false); },
    });
  });
}

/* ---------------- 索引与渲染 ---------------- */
function buildIndex(entries) {
  const nodes = new Map();
  entries.forEach((e) => nodes.set(e.path, e));
  for (const e of entries) {
    const parts = e.path.split('/');
    const lim = e.isDir ? parts.length : parts.length - 1;
    let acc = '';
    for (let i = 0; i < lim; i++) {
      acc = acc ? acc + '/' + parts[i] : parts[i];
      if (!nodes.has(acc)) nodes.set(acc, { path: acc, isDir: true, size: 0, packed: 0, modified: '', crc: '', attr: 'D', encrypted: false, synthetic: true });
    }
  }
  const children = new Map([['', []]]);
  for (const n of nodes.values()) {
    const parent = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : '';
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(n);
  }
  return children;
}

function currentRows() {
  let list;
  if (S.filter) {
    const q = S.filter.toLowerCase();
    list = S.entries.filter((e) => e.path.toLowerCase().includes(q));
  } else {
    list = S.children.get(S.cwd) || [];
  }
  const { key, dir } = S.sort;
  list = list.slice().sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let r = 0;
    if (key === 'size' || key === 'packed') r = (a[key] || 0) - (b[key] || 0);
    else if (key === 'modified') r = String(a.modified).localeCompare(String(b.modified));
    else if (key === 'type') r = TYPE(a).localeCompare(TYPE(b), 'zh');
    else if (key === 'crc') r = String(a.crc).localeCompare(String(b.crc));
    else r = baseName(a.path).localeCompare(baseName(b.path), 'zh', { numeric: true });
    if (r === 0) r = a.path.localeCompare(b.path);
    return r * dir;
  });
  return list;
}

function render() {
  const rowsEl = $('#rows');
  const list = currentRows();
  const frag = document.createDocumentFragment();
  const showPath = !!S.filter;

  for (const n of list) {
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.path = n.path;
    const label = showPath ? n.path : baseName(n.path);
    const lock = n.encrypted ? `<svg class="enc"><use href="#i-lock"/></svg>` : '';
    row.innerHTML = `
      <div class="c-name"><svg class="ico"${n.isDir ? '' : ` style="color:${iconColor(n.path)}"`}><use href="#${n.isDir ? 'i-folder' : 'i-file'}"/></svg><span class="nm" title="${label.replace(/"/g, '&quot;')}">${escapeHtml(label)}</span>${lock}</div>
      <div class="c-size">${n.isDir ? '' : num(n.size)}</div>
      <div class="c-packed">${n.isDir || !n.packed ? '' : num(n.packed)}</div>
      <div class="c-type">${TYPE(n)}</div>
      <div class="c-time">${fmtTime(n.modified)}</div>
      <div class="c-crc">${n.isDir ? '' : (n.crc || '')}</div>`;
    if (S.sel.has(n.path)) row.classList.add('sel');
    frag.appendChild(row);
  }
  rowsEl.innerHTML = '';
  rowsEl.appendChild(frag);
  rowsEl.scrollTop = 0;
  applySortMarks();
  updateEmpty();
  updateStatus();
  updateAddr();
  updateToolbar();
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* 按扩展名给文件图标上色，模仿 WinRAR 按类型区分图标 */
const CAT = [
  [['zip', '7z', 'rar', 'gz', 'tgz', 'xz', 'bz2', 'cab', 'iso', '001'], '#f0cb8a'],
  [['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'ico', 'psd', 'tif', 'tiff'], '#cfb0e6'],
  [['txt', 'md', 'log', 'nfo', 'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'pdf', 'csv'], '#a8cdf0'],
  [['mp3', 'wav', 'flac', 'aac', 'mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'rmvb'], '#9fd8c2'],
  [['js', 'ts', 'py', 'java', 'c', 'h', 'cpp', 'cs', 'go', 'rs', 'php', 'html', 'htm', 'css', 'json', 'xml', 'yml', 'yaml', 'sql', 'sh', 'bat', 'vue'], '#b6d4a3'],
  [['exe', 'dll', 'msi', 'sys', 'com', 'ocx'], '#efb0b0'],
];
function iconColor(p) {
  const e = extOf(p);
  for (const [list, c] of CAT) if (list.includes(e)) return c;
  return '#ffffff';
}

function applySortMarks() {
  document.querySelectorAll('.hdr .cell').forEach((c) => {
    c.classList.toggle('sorted', c.dataset.k === S.sort.key);
    c.classList.toggle('asc', c.dataset.k === S.sort.key && S.sort.dir === 1);
  });
}

function updateEmpty() {
  const empty = $('#empty');
  empty.classList.toggle('show', !S.file);
}

function updateAddr() {
  const a = $('#addr');
  if (!S.file) { a.value = ''; $('#btn-up').disabled = true; $('#btn-root').disabled = true; return; }
  a.value = S.file + (S.cwd ? '\\' + S.cwd.replace(/\//g, '\\') : '');
  $('#btn-up').disabled = !S.cwd;
  $('#btn-root').disabled = !S.cwd;
}

function updateToolbar() {
  const has = !!S.file;
  const one = selectedNodes().filter((n) => !n.isDir).length === 1;
  ['tb-add', 'tb-extract', 'tb-test', 'tb-info'].forEach((id) => { $('#' + id).disabled = !has && id !== 'tb-add'; });
  $('#tb-view').disabled = !has || !one;
  $('#tb-del').disabled = !has || S.sel.size === 0;
}

function selectedNodes() {
  return currentRows().filter((n) => S.sel.has(n.path));
}

function updateStatus() {
  const left = $('#sb-left');
  if (!S.file) { left.textContent = '就绪'; return; }
  if (S.filter) { left.textContent = `查找“${S.filter}”：找到 ${currentRows().length} 个对象`; return; }
  const sel = selectedNodes();
  const filesAll = S.entries.filter((e) => !e.isDir);
  const totalSize = filesAll.reduce((s, e) => s + e.size, 0);
  const packedSum = filesAll.reduce((s, e) => s + e.packed, 0);
  const totalPacked = packedSum > 0 ? Math.max(packedSum, S.fileSize || 0) : (S.fileSize || 0);
  const ratio = totalSize ? Math.round((1 - totalPacked / totalSize) * 100) : 0;
  if (sel.length) {
    const ss = sel.reduce((s, e) => s + (e.size || 0), 0);
    const sp = sel.reduce((s, e) => s + (e.packed || 0), 0);
    left.textContent = `已选择 ${sel.length} 个对象，${num(ss)} 字节${sp ? `，压缩后 ${num(sp)} 字节` : ''}`;
  } else {
    left.textContent = `共 ${filesAll.length} 个文件，${num(totalSize)} 字节，压缩后 ${num(totalPacked)} 字节（压缩率 ${ratio}%）`;
  }
}

function updateSBRight(txt) { $('#sb-right').textContent = txt || ''; }

/* ---------------- 选择 ---------------- */
function setSel(paths, focus) {
  S.sel = new Set(paths);
  document.querySelectorAll('#rows .row').forEach((r) => {
    const on = S.sel.has(r.dataset.path);
    r.classList.toggle('sel', on);
    r.classList.toggle('focus', on && r.dataset.path === focus);
  });
  updateStatus();
  updateToolbar();
}

function rowEls() { return Array.from(document.querySelectorAll('#rows .row')); }

/* ---------------- 打开/刷新 ---------------- */
async function loadList(pwd) {
  const r = await api.list(S.file, pwd);
  S.entries = r.items.filter((e) => !e.isAnti);
  S.children = buildIndex(S.entries);
  S.fileSize = r.fileSize;
  S.mtime = r.mtime;
  S.sel.clear();
}

async function openArchive(file, pwd) {
  if (!file) return;
  let password = pwd || '';
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      S.file = file;
      await loadList(password);
      S.password = password;
      S.cwd = '';
      S.filter = '';
      pushRecent(file);
      document.title = `${baseName(file)} - ${I18N.appName()}`;
      render();
      updateSBRight(`${S.entries.length} 个对象`);
      return true;
    } catch (e) {
      const msg = String(e.message || e);
      if (/password|密码|Encrypt|encrypted/i.test(msg) && attempt < 3) {
        const p = await askPassword(baseName(file), attempt > 0);
        if (p === null) { S.file = null; render(); return false; }
        password = p;
        continue;
      }
      S.file = null;
      render();
      await confirmDlg('打开压缩文件出错', `无法打开“${baseName(file)}”。<br><br><span class="hint mono">${escapeHtml(msg).slice(0, 400)}</span>`, '知道了');
      return false;
    }
  }
  return false;
}

function askPassword(name, retry) {
  return new Promise((res) => {
    let done = false;
    const m = modal({
      title: '输入密码',
      width: 430,
      body: `
        <div style="display:flex;gap:10px;margin:4px 0 10px">
          <svg style="width:32px;height:32px;flex:0 0 32px"><use href="#i-lock"/></svg>
          <div>${retry ? '密码不正确，请重新输入。' : ''}<br>“${escapeHtml(name)}”需要密码才能打开。</div>
        </div>
        <div class="field"><label>密码：</label><div class="grow"><input type="password" id="pw-in"></div></div>`,
      buttons: [
        { label: '确定', primary: true, onClick: (c, d) => { done = true; const v = d.querySelector('#pw-in').value; c(); res(v); } },
        { label: '取消', onClick: (c) => { c(); res(null); } },
      ],
      onMount: (d) => setTimeout(() => d.querySelector('#pw-in').focus(), 30),
      onClose: () => { if (!done) res(null); },
    });
    m.dlg.querySelector('#pw-in').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { done = true; const v = e.target.value; m.close(); res(v); }
    });
  });
}

function pushRecent(file) {
  S.recent = [file, ...S.recent.filter((x) => x !== file)].slice(0, 12);
  try { localStorage.setItem('dbz.recent', JSON.stringify(S.recent)); } catch (_) {}
  renderRecent();
}
function renderRecent() {
  const box = $('#recent-list');
  box.innerHTML = S.recent.map((p) => `<div class="ditem" title="${p.replace(/"/g, '&quot;')}">${escapeHtml(p)}</div>`).join('')
    || '<div class="ditem" style="color:#98a0a8">（没有最近打开的压缩文件）</div>';
  box.querySelectorAll('.ditem').forEach((d) => d.addEventListener('click', () => {
    box.classList.remove('show');
    const p = d.getAttribute('title');
    if (p) openArchive(p);
  }));
}

/* ---------------- 进度对话框 ---------------- */
let activeJob = null;
let jobCancelled = false;
api.onProgress((d) => {
  if (!activeJob || d.jobId !== activeJob.id) return;
  setProgress(d.percent, d.line);
});

function jobDialog(title, withCancel = true) {
  jobCancelled = false;
  activeJob = { id: 'j' + Math.random().toString(36).slice(2, 9) };
  const jobId = activeJob.id;
  const m = modal({
    title, width: 480,
    body: `
      <div class="jobline" id="jb-line">准备中…</div>
      <div class="pbar-wrap"><div class="pbar"><div class="fill" id="jb-fill"></div><div class="pct" id="jb-pct">0%</div></div></div>
      <div class="hint" id="jb-sub">正在调用压缩引擎…</div>`,
    buttons: withCancel ? [{ label: '取消', onClick: async (c) => { jobCancelled = true; await api.cancel(jobId); c(); } }] : [],
    onClose: () => { activeJob = null; },
  });
  return m;
}
function setProgress(p, line) {
  const f = document.getElementById('jb-fill'); if (!f) return;
  const pctEl = document.getElementById('jb-pct');
  const subEl = document.getElementById('jb-sub');
  if (p === null || p === undefined || p < 0) {
    f.classList.add('indet');
    f.style.width = '100%';
    pctEl.textContent = '…';
    if (subEl) subEl.textContent = '正在处理（该格式不提供总进度）…';
  } else {
    f.classList.remove('indet');
    const v = Math.max(0, Math.min(100, p));
    f.style.width = v + '%';
    pctEl.textContent = v + '%';
    if (subEl) subEl.textContent = `已完成 ${v}%`;
  }
  if (line) {
    const ln = document.getElementById('jb-line');
    if (ln) ln.textContent = line.replace(/^\s*\d{1,3}%\s*/, '') || line;
  }
}

/* ---------------- 添加 ---------------- */
async function addFlow(preFiles, fromShell) {
  if (!S.engineOk) return toast('未检测到 7-Zip 引擎');
  let files = (preFiles || []).slice();
  if (!files.length) {
    files = await api.pickFiles();
    if (!files.length) return;
  }

  const curExt = S.file ? extOf(S.file) : '';
  // 从资源管理器右键"添加到压缩文件"进来时，默认用所在文件夹的名字命名
  const shellName = fromShell && files.length ? baseName(dirName(files[0])) + '.7z' : '';
  const defArchive = S.file || (files.length ? dirName(files[0]) + '\\' + (shellName || I18N.t('新建压缩文件') + '.7z') : '');
  const defFmt = ['7z', 'zip', 'tar', 'rar'].includes(curExt) ? curExt : '7z';
  const destDir = S.file ? S.cwd : '';
  const destLabel = destDir ? '\\' + destDir.replace(/\//g, '\\') + '\\' : '（压缩包根目录）';

  modal({
    title: '压缩文件名和参数',
    width: 570,
    body: `
      <div class="field"><label>压缩文件名</label><div class="grow">
        <input type="text" id="a-name" value="${escapeHtml(defArchive)}" placeholder="选择保存位置与文件名">
        <button class="btn" id="a-browse" style="min-width:64px">浏览…</button></div></div>
      <div class="field"><label>要添加的文件</label><div class="grow">
        <div class="hint" style="padding-top:5px;display:flex;align-items:center;gap:6px;flex:1">
          <span class="a-count" title="${escapeHtml(files.slice(0, 8).join('\n'))}">${files.length} 个对象：${escapeHtml(files.slice(0, 2).map(baseName).join('、'))}${files.length > 2 ? ' 等' : ''}</span>
          <button class="btn" id="a-pick" style="min-width:64px">重新选择…</button>
          <button class="btn" id="a-dir" style="min-width:84px">添加文件夹…</button>
        </div></div></div>
      <div class="field"><label>添加位置</label><div class="grow">
        <div class="hint" style="padding-top:5px" title="${escapeHtml(S.file ? S.file + destLabel : '新压缩包根目录')}">
          压缩包内 ${escapeHtml(destLabel)}${S.file ? '' : '（新建后放在根目录）'}</div></div></div>

      <div class="group"><div class="gt">压缩参数</div>
        <div class="field"><label>压缩格式</label><div class="grow">
          <select id="a-fmt">
            <option value="7z">7z（压缩率高，推荐）</option>
            <option value="zip">zip（兼容性最好）</option>
            <option value="rar">rar（WinRAR 格式）</option>
            <option value="tar">tar（打包，不压缩）</option>
          </select></div></div>
        <div class="field"><label>压缩方式</label><div class="grow">
          <select id="a-level">
            <option value="0">存储（不压缩）</option>
            <option value="1">最快</option>
            <option value="3">较快</option>
            <option value="5" selected>标准</option>
            <option value="7">较好</option>
            <option value="9">最好</option>
          </select></div></div>
        <div class="field"><label>分卷大小</label><div class="grow">
          <select id="a-vol">
            <option value="">不分卷</option>
            <option value="1m">1 MB</option>
            <option value="10m">10 MB</option>
            <option value="100m">100 MB</option>
            <option value="650m">650 MB（CD）</option>
            <option value="4480m">4480 MB（DVD）</option>
          </select></div></div>
        <div class="field"><label>更新方式</label><div class="grow">
          <select id="a-upd">
            <option value="replace">添加并替换文件</option>
            <option value="update">添加并更新文件</option>
            <option value="sync">同步压缩文件内容</option>
          </select></div></div>
        <label class="chk" style="margin-top:4px"><input type="checkbox" id="a-del">压缩后删除源文件</label>
      </div>

      <div class="group"><div class="gt">加密</div>
        <div class="field"><label>密码</label><div class="grow">
          <input type="password" id="a-pwd" placeholder="留空则不加密">
          <button class="btn" id="a-pwd2" style="min-width:84px">显示密码</button></div></div>
        <div class="hint" id="a-enchint">7z 使用 AES-256 加密；Zip 默认 ZipCrypto，勾选下方选项后使用 AES-256；RAR 由 WinRAR 加密（-p）。</div>
        <label class="chk" style="margin-top:6px"><input type="checkbox" id="a-aes" checked>使用 AES-256 加密（zip）</label>
      </div>`,
    buttons: [
      { label: '确定', primary: true, onClick: async (c, d) => {
          const name = d.querySelector('#a-name').value.trim();
          if (!name) return toast('请填写压缩文件名');
          const fmt = d.querySelector('#a-fmt').value;
          if (fmt === 'rar' && !S.rarOk) return toast('创建 RAR 需要先安装 WinRAR');
          const opts = {
            format: fmt,
            level: Number(d.querySelector('#a-level').value),
            volumeSize: d.querySelector('#a-vol').value || '',
            update: d.querySelector('#a-upd').value,
            deleteSource: d.querySelector('#a-del').checked,
            password: d.querySelector('#a-pwd').value,
            destDir,
          };
          if (fmt === 'zip' && !d.querySelector('#a-aes').checked) opts.noAes = true;
          c();
          await doAdd(name, files, opts);
        } },
      { label: '取消' },
    ],
    onMount: (d) => {
      const syncCount = () => {
        const el = d.querySelector('.a-count');
        if (!el) return;
        el.title = files.slice(0, 8).join('\n');
        el.textContent = `${files.length} 个对象：${files.slice(0, 2).map(baseName).join('、')}${files.length > 2 ? ' 等' : ''}`;
        // 翻译器靠 MutationObserver 补译文，这里只写中文源文即可
      };
      const fmtSel = d.querySelector('#a-fmt');
      if (!S.rarOk) {
        const opt = fmtSel.querySelector('option[value="rar"]');
        if (opt) { opt.disabled = true; opt.textContent = 'rar（需安装 WinRAR）'; }
      }
      fmtSel.value = ['7z', 'zip', 'tar'].includes(defFmt) || (defFmt === 'rar' && S.rarOk) ? defFmt : '7z';
      d.querySelector('#a-browse').addEventListener('click', async () => {
        const f = await api.saveArchive(d.querySelector('#a-name').value);
        if (f) d.querySelector('#a-name').value = f;
      });
      d.querySelector('#a-pick').addEventListener('click', async () => {
        const more = await api.pickFiles();
        if (more.length) { files = more; syncCount(); }
      });
      // 文件夹也能直接加进来（多选文件 + 文件夹 → 一个压缩包）
      d.querySelector('#a-dir').addEventListener('click', async () => {
        const dir = await api.pickDir(files.length ? dirName(files[0]) : '');
        if (dir) { if (!files.includes(dir)) files.push(dir); syncCount(); }
      });
      d.querySelector('#a-pwd2').addEventListener('click', (e) => {
        const inp = d.querySelector('#a-pwd');
        inp.type = inp.type === 'password' ? 'text' : 'password';
        e.target.textContent = inp.type === 'password' ? '显示密码' : '隐藏密码';
      });
    },
  });
}

async function doAdd(archivePath, files, opts) {
  const fmt = opts.format;
  let dest = archivePath;
  if (!/\.[a-z0-9]+$/i.test(dest)) dest += '.' + fmt;
  const jd = jobDialog('正在创建压缩文件');
  const jobId = activeJob.id;
  const target = S.file;          // 添加前打开的是哪个包
  const keepCwd = S.cwd;          // 添加前停在哪个内部目录
  updateSBRight('正在压缩…');
  try {
    await api.add({ jobId, archive: dest, files, opts });
    jd.close();
    S.file = dest;
    S.password = opts.password || '';
    // 追加进当前打开的包时留在原目录；新建包 / 换成别的包才回根目录
    S.cwd = dest === target ? keepCwd : (opts.destDir || '');
    S.filter = '';
    await loadList(S.password);
    pushRecent(dest);
    document.title = `${baseName(dest)} - ${I18N.appName()}`;
    render();
    const sz = S.fileSize || 0;
    const where = S.cwd ? ` \\${S.cwd.replace(/\//g, '\\')}\\` : '';
    updateSBRight(`压缩完成 · ${fmtSize(sz)}`);
    toast(S.cwd ? `已添加到${where}` : '压缩完成');
  } catch (e) {
    jd.close();
    if (jobCancelled) { updateSBRight('已取消'); toast('已取消压缩'); return; }
    updateSBRight('压缩失败');
    await confirmDlg('压缩出错', `<span class="mono">${escapeHtml(String(e.message || e)).slice(0, 500)}</span>`, '知道了');
  }
}

/* ---------------- 解压 ---------------- */
async function extractFlow() {
  if (!S.file) return;
  const sel = selectedNodes();
  const items = sel.filter((n) => !n.isDir).length ? sel.map((n) => n.path) : null;
  const scopeText = items ? `已选择 ${items.length} 个对象` : '压缩文件中的全部内容';
  const defDir = dirName(S.file) + '\\' + baseName(S.file).replace(/\.[^.]+$/, '');

  modal({
    title: '解压路径和选项',
    width: 570,
    body: `
      <div class="hint" style="margin-bottom:8px">将解压：${scopeText}</div>
      <div class="field"><label>目标路径</label><div class="grow">
        <input type="text" id="e-path" value="${escapeHtml(defDir)}">
        <button class="btn" id="e-browse" style="min-width:64px">浏览…</button></div></div>
      <label class="chk" style="margin:2px 0 10px"><input type="checkbox" id="e-sub">解压到以压缩文件名命名的子文件夹</label>

      <div class="group"><div class="gt">更新方式</div>
        <div class="radio-row">
          <label class="rad"><input type="radio" name="e-upd" value="replace" checked>解压并替换文件</label>
          <label class="rad"><input type="radio" name="e-upd" value="update">解压并更新文件</label>
        </div>
      </div>

      <div class="group"><div class="gt">覆盖方式</div>
        <div class="radio-row">
          <label class="rad"><input type="radio" name="e-ow" value="overwrite" checked>覆盖已有文件</label>
          <label class="rad"><input type="radio" name="e-ow" value="skip">跳过已有文件</label>
          <label class="rad"><input type="radio" name="e-ow" value="rename">自动重命名</label>
        </div>
      </div>

      <div class="field"><label>密码</label><div class="grow">
        <input type="password" id="e-pwd" value="${escapeHtml(S.password || '')}" placeholder="加密压缩文件需要密码"></div></div>
      <label class="chk"><input type="checkbox" id="e-open" checked>解压完成后打开目标文件夹</label>`,
    buttons: [
      { label: '确定', primary: true, onClick: async (c, d) => {
          let out = d.querySelector('#e-path').value.trim();
          if (!out) return toast('请填写目标路径');
          if (d.querySelector('#e-sub').checked) out = out.replace(/[\\/]+$/, '') + '\\' + baseName(S.file).replace(/\.[^.]+$/, '');
          const opts = {
            overwrite: d.querySelector('input[name=e-ow]:checked').value,
            password: d.querySelector('#e-pwd').value,
          };
          const openAfter = d.querySelector('#e-open').checked;
          c();
          await doExtract(out, opts, items, openAfter);
        } },
      { label: '取消' },
    ],
    onMount: (d) => {
      d.querySelector('#e-browse').addEventListener('click', async () => {
        const p = await api.pickDir(d.querySelector('#e-path').value);
        if (p) d.querySelector('#e-path').value = p;
      });
    },
  });
}

async function doExtract(outDir, opts, items, openAfter) {
  const jd = jobDialog('正在解压');
  const jobId = activeJob.id;
  updateSBRight('正在解压…');
  try {
    await api.extract({ jobId, archive: S.file, outDir, opts, items });
    jd.close();
    updateSBRight('解压完成');
    toast('解压完成：' + outDir);
    if (openAfter) api.openPath(outDir);
  } catch (e) {
    jd.close();
    if (jobCancelled) { updateSBRight('已取消'); return; }
    updateSBRight('解压失败');
    await confirmDlg('解压出错', `<span class="mono">${escapeHtml(String(e.message || e)).slice(0, 500)}</span>`, '知道了');
  }
}

/* ---------------- 测试 ---------------- */
async function testFlow() {
  if (!S.file) return;
  const jd = jobDialog('正在测试压缩文件');
  const jobId = activeJob.id;
  updateSBRight('正在测试…');
  try {
    await api.test({ jobId, archive: S.file, password: S.password });
    jd.close();
    updateSBRight('测试完成：未发现错误');
    await confirmDlg('测试完成', `“${escapeHtml(baseName(S.file))}” 测试通过，没有发现校验错误。`, '好');
  } catch (e) {
    jd.close();
    if (jobCancelled) { updateSBRight('已取消'); return; }
    updateSBRight('测试失败');
    await confirmDlg('测试出错', `<span class="mono">${escapeHtml(String(e.message || e)).slice(0, 500)}</span>`, '知道了');
  }
}

/* 加密包在查看/直接用默认程序打开前，先要一次密码（解压对话框自带密码框，不需要走这里） */
async function ensurePasswordForView() {
  if (!S.entries.some((e) => e.encrypted) || S.password) return true;
  const p = await askPassword(baseName(S.file), false);
  if (p === null) return false;
  S.password = p;
  return true;
}

/* 用系统关联程序打开（WinRAR 的“查看/双击”行为）：先解到临时预览目录再交给系统 */
async function openItemFlow(item) {
  const node = item ? S.entries.find((e) => e.path === item) : selectedNodes().filter((n) => !n.isDir)[0];
  if (!node) return toast('请选择一个文件');
  if (!(await ensurePasswordForView())) return;
  try {
    updateSBRight('正在准备打开…');
    const err = await api.openFile({ file: S.file, item: node.path, password: S.password });
    updateSBRight('就绪');
    if (err) toast('打开失败：' + err + '（可能没有关联程序）');
  } catch (e) {
    updateSBRight('就绪');
    await confirmDlg('无法打开', `<span class="mono">${escapeHtml(String(e.message || e)).slice(0, 400)}</span>`, '知道了');
  }
}

/* 内置文本预览（右键 → 文本预览，或命令行没有关联程序时的兜底） */
async function viewFlow(item) {
  const node = item ? S.entries.find((e) => e.path === item) : selectedNodes().filter((n) => !n.isDir)[0];
  if (!node) return toast('请选择一个文件');
  if (!(await ensurePasswordForView())) return;
  try {
    const r = await api.view({ file: S.file, item: node.path, password: S.password });
    if (r.kind === 'other') {
      const ok = await confirmDlg('查看文件', `“${escapeHtml(baseName(node.path))}” 不是文本文件，要用系统中关联的程序打开吗？`);
      if (ok) { const err = await api.openFile({ file: S.file, item: node.path, password: S.password }); if (err) toast('打开失败：' + err); }
      return;
    }
    modal({
      title: `查看 - ${baseName(node.path)}`,
      width: 760,
      body: `<pre class="viewer">${escapeHtml(r.text) || '<span class="hint">（文件为空）</span>'}</pre>${r.truncated ? '<div class="hint" style="margin-top:6px">文件较大，仅显示前 1 MB。</div>' : ''}`,
      buttons: [
        { label: '用默认程序打开', onClick: async () => { const err = await api.openFile({ file: S.file, item: node.path, password: S.password }); if (err) toast('打开失败：' + err); } },
        { label: '关闭', primary: true },
      ],
    });
  } catch (e) {
    await confirmDlg('无法查看', `<span class="mono">${escapeHtml(String(e.message || e)).slice(0, 400)}</span>`, '知道了');
  }
}

/* ---------------- 删除 ---------------- */
async function deleteFlow() {
  if (!S.sel.size) return;
  const sel = selectedNodes();
  const names = sel.slice(0, 5).map((n) => escapeHtml(baseName(n.path))).join('<br>');
  const ok = await confirmDlg('删除', `确实要从压缩文件中删除这 ${sel.length} 个对象吗？<br><br><span class="hint">${names}${sel.length > 5 ? '<br>…' : ''}</span>`, '删除');
  if (!ok) return;
  const jd = jobDialog('正在删除');
  const jobId = activeJob.id;
  try {
    await api.remove({ jobId, archive: S.file, items: sel.map((n) => n.path) });
    jd.close();
    await loadList(S.password);
    render();
    toast('已删除');
  } catch (e) {
    jd.close();
    if (jobCancelled) { updateSBRight('已取消'); return; }
    await confirmDlg('删除出错', `<span class="mono">${escapeHtml(String(e.message || e)).slice(0, 400)}</span>`, '知道了');
  }
}

/* ---------------- 信息 ---------------- */
function infoFlow() {
  if (!S.file) return;
  const files = S.entries.filter((e) => !e.isDir);
  const dirs = S.entries.filter((e) => e.isDir);
  const raw = files.reduce((s, e) => s + e.size, 0);
  const packed = S.fileSize || files.reduce((s, e) => s + e.packed, 0);
  const ratio = raw ? ((1 - packed / raw) * 100).toFixed(1) : '0.0';
  const enc = files.some((e) => e.encrypted);
  const layer = files.length ? [...new Set(files.map((e) => e.method).filter(Boolean))].join('、') : '';
  modal({
    title: '压缩文件信息',
    width: 560,
    body: `<table class="info">
      <tr><td class="k">名称</td><td class="v">${escapeHtml(baseName(S.file))}</td></tr>
      <tr><td class="k">路径</td><td class="v">${escapeHtml(S.file)}</td></tr>
      <tr><td class="k">格式</td><td class="v">${(extOf(S.file) || '').toUpperCase()} 压缩文件，${enc ? '已加密' : '未加密'}</td></tr>
      <tr><td class="k">压缩文件大小</td><td class="v">${num(S.fileSize || 0)} 字节（${fmtSize(S.fileSize || 0)}）</td></tr>
      <tr><td class="k">原始大小</td><td class="v">${num(raw)} 字节（${fmtSize(raw)}）</td></tr>
      <tr><td class="k">压缩率</td><td class="v">${ratio}%</td></tr>
      <tr><td class="k">文件 / 文件夹</td><td class="v">${files.length} 个文件，${dirs.length} 个文件夹</td></tr>
      <tr><td class="k">压缩方法</td><td class="v">${escapeHtml(layer || '—')}</td></tr>
      <tr><td class="k">修改时间</td><td class="v">${S.mtime ? new Date(S.mtime).toLocaleString('zh-CN') : '—'}</td></tr>
    </table>`,
    buttons: [{ label: '在资源管理器中显示', onClick: () => api.reveal(S.file) }, { label: '关闭', primary: true }],
  });
}

/* ---------------- 查找 ---------------- */
function findFlow() {
  modal({
    title: '在压缩文件中查找',
    width: 440,
    body: `<div class="field"><label>文件名包含</label><div class="grow"><input type="text" id="f-q" value="${escapeHtml(S.filter)}" placeholder="例如 .txt 或 report"></div></div>
      <div class="hint">在压缩文件的所有文件夹中按名称匹配，结果会以完整路径显示。</div>`,
    buttons: [
      { label: '查找', primary: true, onClick: (c, d) => {
          S.filter = d.querySelector('#f-q').value.trim();
          S.cwd = '';
          S.sel.clear();
          c();
          render();
          updateToolbar();
        } },
      { label: '清除', onClick: (c) => { S.filter = ''; c(); render(); } },
      { label: '取消' },
    ],
    onMount: (d) => setTimeout(() => d.querySelector('#f-q').focus(), 30),
  });
}

/* ---------------- 右键菜单 ---------------- */
const CTX = [
  { label: '解压到指定文件夹…', act: 'extract' },
  { label: '打开（系统关联程序）', act: 'open' },
  { label: '文本预览（内置）', act: 'preview' },
  { sep: true },
  { label: '测试压缩文件', act: 'test' },
  { label: '删除文件', act: 'delete' },
  { sep: true },
  { label: '复制完整路径', act: 'copypath' },
  { label: '另存为…', act: 'saveas' },
  { label: '压缩文件信息…', act: 'info' },
];

function showCtx(x, y) {
  const m = $('#ctxmenu');
  const hasSel = S.sel.size > 0;
  m.innerHTML = CTX.map((it, i) => it.sep
    ? '<div class="sep"></div>'
    : `<div class="mi" data-i="${i}">${it.label}</div>`).join('');
  m.classList.add('show');
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(x, innerWidth - w - 6) + 'px';
  m.style.top = Math.min(y, innerHeight - h - 6) + 'px';
  m.querySelectorAll('.mi').forEach((el) => {
    const it = CTX[Number(el.dataset.i)];
    if (['view', 'open', 'preview', 'saveas'].includes(it.act) && selectedNodes().filter((n) => !n.isDir).length !== 1) el.classList.add('dis');
    if (it.act === 'delete' && !hasSel) el.classList.add('dis');
    if (it.act === 'copypath' && !hasSel) el.classList.add('dis');
    el.addEventListener('click', () => { m.classList.remove('show'); ctxAction(it.act); });
  });
}

async function ctxAction(act) {
  const one = selectedNodes().filter((n) => !n.isDir)[0];
  switch (act) {
    case 'extract': return extractFlow();
    case 'open': return openItemFlow(one && one.path);
    case 'preview': return viewFlow(one && one.path);
    case 'saveas': {
      if (!one) return;
      if (!(await ensurePasswordForView())) return;
      const p = await api.saveAs({ file: S.file, item: one.path, password: S.password });
      if (p) toast('已另存为：' + p);
      return;
    }
    case 'test': return testFlow();
    case 'delete': return deleteFlow();
    case 'copypath': {
      const txt = selectedNodes().map((n) => S.file + '\\' + n.path.replace(/\//g, '\\')).join('\r\n');
      await navigator.clipboard.writeText(txt); toast('路径已复制'); return;
    }
    case 'info': return infoFlow();
  }
}

/* ---------------- 事件绑定 ---------------- */
function bind() {
  $('#tb-add').addEventListener('click', () => addFlow());
  $('#tb-extract').addEventListener('click', extractFlow);
  $('#tb-test').addEventListener('click', testFlow);
  $('#tb-view').addEventListener('click', () => openItemFlow());
  $('#tb-del').addEventListener('click', deleteFlow);
  $('#tb-find').addEventListener('click', findFlow);
  $('#tb-info').addEventListener('click', infoFlow);

  $('#btn-up').addEventListener('click', () => {
    if (!S.cwd) return;
    S.cwd = S.cwd.includes('/') ? S.cwd.slice(0, S.cwd.lastIndexOf('/')) : '';
    S.sel.clear();
    S.filter = '';
    render();
  });
  $('#btn-root').addEventListener('click', () => { S.cwd = ''; S.sel.clear(); S.filter = ''; render(); });

  $('#addr-drop').addEventListener('click', (e) => { e.stopPropagation(); renderRecent(); $('#recent-list').classList.toggle('show'); });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.addrwrap') && !e.target.closest('#recent-list')) $('#recent-list').classList.remove('show');
    if (!e.target.closest('#ctxmenu')) $('#ctxmenu').classList.remove('show');
  });

  $('#addr').addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const v = e.target.value.trim();
    if (await api.exists(v)) openArchive(v);
  });

  document.querySelectorAll('.hdr .cell').forEach((c) => c.addEventListener('click', () => {
    const k = c.dataset.k;
    if (S.sort.key === k) S.sort.dir *= -1; else { S.sort.key = k; S.sort.dir = 1; }
    render();
  }));

  const rows = $('#rows');
  rows.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const row = e.target.closest('.row');
    if (!row) { setSel([]); return; }
    const p = row.dataset.path;
    if (e.ctrlKey) {
      const s = new Set(S.sel);
      if (s.has(p)) s.delete(p); else s.add(p);
      S.anchor = p;
      setSel([...s], p);
    } else if (e.shiftKey && S.anchor) {
      const els = rowEls().map((r) => r.dataset.path);
      const a = els.indexOf(S.anchor), b = els.indexOf(p);
      if (a >= 0 && b >= 0) setSel(els.slice(Math.min(a, b), Math.max(a, b) + 1), p);
    } else {
      S.anchor = p;
      setSel([p], p);
    }
  });

  rows.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.row');
    if (!row) return;
    const p = row.dataset.path;
    const node = currentRows().find((n) => n.path === p);
    if (!node) return;
    if (node.isDir) { S.cwd = node.path; S.sel.clear(); S.filter = ''; render(); }
    else { openItemFlow(p); }
  });

  rows.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const row = e.target.closest('.row');
    if (row && !S.sel.has(row.dataset.path)) { S.anchor = row.dataset.path; setSel([row.dataset.path], row.dataset.path); }
    showCtx(e.clientX, e.clientY);
  });

  document.addEventListener('keydown', (e) => {
    if ($('#overlay').classList.contains('show')) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const rowsEls = rowEls();
    const cur = rowsEls.findIndex((r) => r.classList.contains('focus'));
    if (e.key === 'Delete' && S.file && S.sel.size) { e.preventDefault(); deleteFlow(); }
    else if (e.key === 'F5') { e.preventDefault(); if (S.file) refresh(); }
    else if (e.key === 'F3') { e.preventDefault(); findFlow(); }
    else if (e.key === 'Backspace' && S.file) { e.preventDefault(); if (S.cwd) $('#btn-up').click(); }
    else if (e.key === 'a' && e.ctrlKey) { e.preventDefault(); setSel(rowEls().map((r) => r.dataset.path)); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rowsEls.length) {
      e.preventDefault();
      let i = cur < 0 ? 0 : cur + (e.key === 'ArrowDown' ? 1 : -1);
      i = Math.max(0, Math.min(rowsEls.length - 1, i));
      const p = rowsEls[i].dataset.path;
      S.anchor = p;
      setSel([p], p);
      rowsEls[i].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && cur >= 0) {
      const p = rowsEls[cur].dataset.path;
      const node = currentRows().find((n) => n.path === p);
      if (node) { if (node.isDir) { S.cwd = node.path; S.sel.clear(); render(); } else openItemFlow(p); }
    }
  });

  $('#empty-open').addEventListener('click', openFlow);
  $('#empty-new').addEventListener('click', () => addFlow());

  /* 拖放 */
  const lw = $('#listwrap');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepth++;
    const where = S.file ? (S.cwd ? '\\' + S.cwd.replace(/\//g, '\\') + '\\' : '压缩包根目录') : '新建压缩包';
    const mask = $('#dragmask');
    mask.querySelector('div').textContent = S.file
      ? `松开鼠标，把这些文件添加到 ${where}`
      : '松开鼠标：拖入的是压缩包就直接打开，其它文件则新建压缩包';
    mask.classList.add('show');
  });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#dragmask').classList.remove('show'); });
  window.addEventListener('drop', async (e) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    dragDepth = 0;
    $('#dragmask').classList.remove('show');
    const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
    if (!paths.length) return toast('没能读取拖入文件的路径，请改用“重新选择…”按钮');
    await handleDropPaths(paths);
  });

  api.onMenu((a) => {
    const map = {
      open: openFlow, new: () => addFlow(), close: closeArchive, info: infoFlow,
      add: () => addFlow(), extract: extractFlow, test: testFlow, view: () => openItemFlow(), preview: () => viewFlow(),
      delete: deleteFlow, find: findFlow, engine: engineInfo, about: about, help: help,
      report: report, settings: settings, noop: () => {},
    };
    (map[a] || (() => {}))();
  });
}

async function openFlow() {
  const p = await api.pickArchive();
  if (p) openArchive(p);
}

/* 拖放决策：没打开压缩包时，拖入压缩包=打开它；否则=添加到当前打开的内部目录 */
async function handleDropPaths(paths) {
  if (!paths.length) return;
  if (!S.file) {
    const flags = await Promise.all(paths.map(isArchiveFile));
    if (flags.every(Boolean)) {
      await openArchive(paths[0]);
      if (paths.length > 1) toast(`已打开 ${baseName(paths[0])}（拖入了 ${paths.length} 个压缩包，只打开第一个）`);
      return;
    }
  }
  addFlow(paths);
}

function closeArchive() {
  S.file = null; S.entries = []; S.children = new Map(); S.cwd = ''; S.sel.clear(); S.filter = '';
  document.title = I18N.appName();
  updateSBRight('');
  render();
}

async function refresh() {
  try {
    await loadList(S.password);
    render();
    toast('已刷新');
  } catch (e) { toast('刷新失败：' + (e.message || e)); }
}

function engineInfo() {
  api.appInfo().then((i) => modal({
    title: '引擎信息',
    width: 480,
    body: `<table class="info">
      <tr><td class="k">压缩引擎</td><td class="v">7-Zip（7z.exe）+ WinRAR 控制台版（Rar.exe）</td></tr>
      <tr><td class="k">7z.exe</td><td class="v mono">${escapeHtml(i.sevenzip)}</td></tr>
      <tr><td class="k">Rar.exe</td><td class="v mono">${escapeHtml(i.rar)}</td></tr>
      <tr><td class="k">支持写入</td><td class="v">${S.rarOk ? '7z、zip、tar、rar' : '7z、zip、tar（未装 WinRAR，rar 只读）'}</td></tr>
      <tr><td class="k">Electron</td><td class="v">${i.electron}</td></tr>
      <tr><td class="k">Chromium</td><td class="v">${i.chrome}</td></tr>
      <tr><td class="k">Node</td><td class="v">${i.node}</td></tr>
      <tr><td class="k">临时目录</td><td class="v mono">${escapeHtml(i.temp)}</td></tr>
    </table>`,
    buttons: [{ label: '关闭', primary: true }],
  }));
}

function about() {
  modal({
    title: '关于 MoveSee Rar',
    width: 480,
    body: `<div style="display:flex;gap:14px;align-items:flex-start;padding:4px 0 10px">
      <img src="app.png" style="width:56px;height:56px;flex:0 0 56px">
      <div style="line-height:1.8"><b style="font-size:14px">MoveSee Rar 1.0</b>
        <div>仿 WinRAR 操作方式的压缩 / 解压工具。</div>
        <div>支持 7z、zip、tar 创建，7z、zip、rar、tar、gz、xz、bz2、iso 等格式读取。</div>
        <div>压缩与解压由随程序附带的 7-Zip 与 RAR 引擎完成。</div>
      </div></div>`,
    buttons: [{ label: '确定', primary: true }],
  });
}

function help() {
  const row = (label, text) => `<div style="margin-top:8px"><b>${label}</b>
      <div class="hint" style="margin:2px 0 0">${text}</div></div>`;
  modal({
    title: '使用说明',
    width: 640,
    body: `<div style="line-height:1.7;padding:2px 0 8px">
      ${row('打开', '工具栏「添加」右侧的文件列表区域双击即可浏览压缩包内部目录；地址栏显示当前路径，Backspace 返回上一级。')}
      ${row('压缩', '点「添加」选择文件 → 设置文件名、格式（7z/zip/tar/rar）、压缩方式、分卷与密码 → 确定。包内已有目录时，文件会加进当前所在目录。')}
      ${row('解压', '选中要解压的对象后点「解压到」（不选则解压全部），可设置目标路径、覆盖方式与密码。')}
      ${row('打开 / 查看', '双击文件（或点「查看」、按 Enter）会用系统关联程序打开它——程序先把它解到临时预览目录再交给系统，像 WinRAR 一样；要只看文本内容，右键选「文本预览（内置）」。')}
      ${row('删除 / 测试', '「删除」从压缩包移除选中对象；「测试」校验压缩包完整性。')}
      ${row('拖放', '没打开压缩包时，拖入压缩文件（7z/zip/rar/tar…）会直接打开它，拖入普通文件则新建压缩包。')}
      ${row('', '已打开压缩包时，拖入的文件会加进当前所在的那层目录，加完仍停在该目录。')}
      ${row('命令行', '<code>MoveSee Rar a 备份.7z D:\\资料</code>　<code>x 备份.7z D:\\还原</code>　<code>l / t / d</code>　详见程序目录 README 或运行 MoveSee Rar h。')}
      ${row('快捷操作', '双击文件夹进入，双击文件用关联程序打开；右键菜单可解压、打开、另存为、复制完整路径。')}
    </div>`,
    buttons: [{ label: '关闭', primary: true }],
  });
}

function report() {
  if (!S.file) return toast('请先打开压缩文件');
  const files = S.entries.filter((e) => !e.isDir);
  const raw = files.reduce((s, e) => s + e.size, 0);
  const packed = files.reduce((s, e) => s + e.packed, 0);
  const sep = I18N.isEn() ? ': ' : '：';
  const lines = [
    I18N.t('压缩文件报告'),
    `${I18N.t('名称')}${sep}${baseName(S.file)}`,
    `${I18N.t('路径')}${sep}${S.file}`,
    `${I18N.t('文件 / 文件夹')}${sep}${files.length}`,
    `${I18N.t('原始大小')}${sep}${num(raw)}`,
    `${I18N.t('压缩后')}${sep}${num(packed)}`,
    `${I18N.t('压缩率')}${sep}${raw ? ((1 - packed / raw) * 100).toFixed(1) : 0}%`,
    ``,
    `${I18N.t('文件清单：')}`,
    ...files.slice(0, 2000).map((e) => `${e.path}\t${e.size}\t${e.packed}\t${e.crc}`),
  ].join('\n');
  modal({
    title: '压缩文件报告',
    width: 760,
    body: `<pre class="viewer">${escapeHtml(lines)}</pre>`,
    buttons: [{ label: '复制到剪贴板', onClick: () => { navigator.clipboard.writeText(lines); toast('已复制'); } }, { label: '关闭', primary: true }],
  });
}

function settings() {
  modal({
    title: '设置',
    width: 500,
    body: `<div class="group"><div class="gt">通用</div>
        <div class="field"><label>界面语言</label><div class="grow"><select id="st-lang">
          <option value="zh-CN">简体中文</option>
          <option value="en-US">English</option>
          <option value="auto">跟随系统</option>
        </select></div></div>
        <div class="hint">语言设置立即生效，下次启动保持。</div>
      </div>
      <div class="group"><div class="gt">引擎</div>
        <div class="hint">压缩引擎使用随程序附带的 7-Zip（engine\\7z.exe）与 Rar.exe。如需更换，设置环境变量 SEVENZIP / RAREXE 指向对应 exe 后重启程序。</div>
      </div>`,
    buttons: [{ label: '关闭', primary: true }],
    onMount: (d) => {
      const sel = d.querySelector('#st-lang');
      sel.value = api.langSetting() || 'auto';
      sel.addEventListener('change', async () => { await api.setLang(sel.value); });
    },
  });
}

/* ---------------- 启动 ---------------- */
async function boot() {
  try { S.recent = JSON.parse(localStorage.getItem('dbz.recent') || '[]'); } catch (_) { S.recent = []; }

  /* 界面语言：主进程决定（自动跟随系统 / 用户选择），切换时不用重启 */
  if (window.I18N) {
    I18N.setLang(api.lang());
    api.onLang((l) => { I18N.setLang(l); document.title = I18N.appName(); render(); });
  }

  bind();
  renderRecent();
  render();

  /* 资源管理器右键菜单传进来的请求 */
  api.onShellAdd((files) => { if (files && files.length) addFlow(files, true); });
  api.onShellOpen((file) => { if (file) openArchive(file); });

  const e = await api.engineCheck();
  S.engineOk = e.ok;
  S.rarOk = !!e.rar;
  updateSBRight(e.ok ? (S.rarOk ? '7-Zip + RAR 引擎就绪' : '7-Zip 引擎就绪') : '未检测到 7-Zip 引擎');
  if (!e.ok) {
    await confirmDlg('缺少压缩引擎', '没有找到 7-Zip（7z.exe）。<br><br>请先安装 7-Zip 后重新打开本程序，或设置环境变量 <span class="mono">SEVENZIP</span> 指向 7z.exe。', '知道了');
  }
  const arg = new URLSearchParams(location.search).get('open');
  if (arg) openArchive(arg);
}
boot();
