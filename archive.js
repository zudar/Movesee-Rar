'use strict';
/* 压缩引擎封装
 *  - 7z.exe  ：zip / 7z / tar 的读写，以及 rar 的读取
 *  - Rar.exe ：rar 的写入（创建、添加、删除），来自已安装的 WinRAR
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const BUNDLED_DIR = path.join(__dirname, 'engine');
const SEVENZIP_CANDIDATES = [
  path.join(BUNDLED_DIR, '7z.exe'),
  'C:\\Program Files\\7-Zip\\7z.exe',
  'C:\\Program Files (x86)\\7-Zip\\7z.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Programs', '7-Zip', '7z.exe'),
];
const RAR_CANDIDATES = [
  path.join(BUNDLED_DIR, 'Rar.exe'),
  'C:\\Program Files\\WinRAR\\Rar.exe',
  'C:\\Program Files (x86)\\WinRAR\\Rar.exe',
];

function pick(list) {
  for (const p of list) { if (p && fs.existsSync(p)) return p; }
  return null;
}
let cached7z = null, cachedRar = null, rarChecked = false;

function find7z() {
  if (cached7z && fs.existsSync(cached7z)) return cached7z;
  if (process.env.SEVENZIP && fs.existsSync(process.env.SEVENZIP)) return (cached7z = process.env.SEVENZIP);
  return (cached7z = pick(SEVENZIP_CANDIDATES));
}
function findRar() {
  if (rarChecked && cachedRar && fs.existsSync(cachedRar)) return cachedRar;
  rarChecked = true;
  if (process.env.RAREXE && fs.existsSync(process.env.RAREXE)) return (cachedRar = process.env.RAREXE);
  return (cachedRar = pick(RAR_CANDIDATES));
}
const hasEngine = () => !!find7z();
const hasRar = () => !!findRar();
const isRarPath = (p) => /\.(rar|r\d\d)$/i.test(p || '');

/* ---------------- 执行 ---------------- */
function run(args, onProgress, onSpawn, cwd, exe, indeterminate) {
  return new Promise((resolve, reject) => {
    if (!exe) return reject(new Error('未找到压缩引擎'));
    const child = spawn(exe, args, { windowsHide: true, cwd: cwd || undefined });
    if (onSpawn) onSpawn(child);
    let out = '', err = '';
    const feed = (chunk, isErr) => {
      const s = chunk.toString();
      if (isErr) err += s; else out += s;
      if (!onProgress || isErr) return;
      const lines = s.split(/[\r\n]+/);
      let pct = null, name = null;
      for (const ln of lines) {
        const pm = ln.match(/(\d{1,3})%/);
        if (pm) pct = Math.min(100, parseInt(pm[1], 10));
        const nm = ln.match(/^(Adding|Extracting|Testing|Updating|Creating|Replacing)\s{2,}(.+?)\s{2,}/);
        if (nm) name = nm[2].trim();
      }
      if (indeterminate) {
        if (name || pct !== null) onProgress(-1, name || `已完成 ${pct}%`);
      } else if (pct !== null) {
        onProgress(pct, (name ? name + '  ' : '') + pct + '%');
      }
    };
    child.stdout.on('data', (c) => feed(c, false));
    child.stderr.on('data', (c) => feed(c, true));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve({ out, err });
      // RAR：1 表示有警告（如跳过文件），仍算成功
      if (indeterminate && code === 1 && !/error|错误|失败/i.test(err)) return resolve({ out, err });
      reject(Object.assign(new Error(cleanErr(err || out) || `引擎退出码 ${code}`), { code, out, err }));
    });
  });
}

function cleanErr(text) {
  return (text || '').split(/[\r\n]+/)
    .filter((l) => l.trim()
      && !/^\s*\d{1,3}%/.test(l)
      && !/^(Scanning|Creating archive|Updating archive|Extracting archive|Testing archive|Adding|Extracting|Testing)\s/i.test(l.trim())
      && !/^(RAR|WinRAR)\b/i.test(l.trim())
      && !/^(Trial version|Evaluation copy|Copyright)/i.test(l.trim()))
    .join('\n').trim().replace(/[\x00-\x1f]+/g, ' ').slice(0, 600);
}

/* ---------------- 列表（统一用 7-Zip，可读全部格式） ---------------- */
function parseSlt(out) {
  const items = [];
  for (const block of out.split(/\r?\n\r?\n/)) {
    const kv = {};
    for (const line of block.split(/\r?\n/)) {
      const i = line.indexOf(' = ');
      if (i < 0) continue;
      kv[line.slice(0, i).trim()] = line.slice(i + 3);
    }
    if (!kv.Path) continue;
    const isDir = (kv.Folder === '+') || /[\\/]$/.test(kv.Path) || /^D/.test(kv.Attributes || '');
    items.push({
      path: kv.Path.replace(/\\/g, '/').replace(/\/+$/, ''),
      size: Number(kv.Size || 0),
      packed: Number(kv['Packed Size'] || 0),
      modified: kv.Modified || '',
      crc: kv.CRC || '',
      attr: kv.Attributes || '',
      method: kv.Method || '',
      encrypted: kv.Encrypted === '+',
      isDir,
      isAnti: kv.Path.startsWith('[') && /^\[.*\]$/.test(kv.Path),
    });
  }
  return items;
}

async function list(archivePath, password) {
  const args = ['l', '-slt', '-ba', '-sccUTF-8'];
  if (password) args.push('-p' + password);
  args.push('--', archivePath);
  const { out } = await run(args, null, null, null, find7z());
  return parseSlt(out.replace(/\uFEFF/g, ''));
}

/* ---------------- 添加 / 创建 ---------------- */
function levelFlag(level) {
  return `-mx=${level}`;
}
function rarLevel(level) {
  const map = { 0: 0, 1: 1, 3: 2, 5: 3, 7: 4, 9: 5 };
  return `-m${map[level] === undefined ? 3 : map[level]}`;
}

/* 求所有输入路径的最近公共父目录，使压缩包内保留相对结构 */
function commonBase(files) {
  let base = path.dirname(files[0]);
  const contains = (dir, f) => {
    const d = dir.replace(/[\\/]+$/, '').toLowerCase();
    const t = f.toLowerCase();
    return t === d || t.startsWith(d + path.sep);
  };
  for (const f of files) {
    while (!contains(base, f)) {
      const up = path.dirname(base);
      if (up === base) break;
      base = up;
    }
  }
  return base;
}

/* 硬链接（失败则复制）整棵树，用于把输入"搬"到一个临时的目标目录结构里 */
function linkTree(src, dest) {
  const st = fs.lstatSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) linkTree(path.join(src, name), path.join(dest, name));
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try { fs.linkSync(src, dest); }
  catch (_) { fs.copyFileSync(src, dest); }
}

async function add(archivePath, files, opts = {}, onProgress, onSpawn) {
  const fmt = (opts.format || '7z').toLowerCase();
  // 压缩包内的目标目录（例如在 /文档/ 里添加文件时，文件要落到 文档/ 下）
  const destDir = String(opts.destDir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  let base, rels, staging = null;

  if (destDir) {
    staging = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dbz-stage-'));
    for (const f of files) linkTree(f, path.join(staging, destDir, path.basename(f)));
    base = staging;
    rels = [destDir];
  } else {
    base = commonBase(files);
    rels = files.map((f) => path.relative(base, f));
  }

  try {
    // 同步：先把"这次没选中的包内项"删掉，再正常添加（7-Zip 自己的 -u 很容易误删，交给应用层做）
    if ((opts.update || 'replace') === 'sync' && fs.existsSync(archivePath)) {
      const keep = rels.map((r) => r.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''));
      const entries = await list(archivePath, opts.password).catch(() => []);
      const extras = entries
        .map((e) => e.path.replace(/\\/g, '/'))
        .filter((p) => !keep.some((k) => p === k || p.startsWith(k + '/')));
      if (extras.length) await remove(archivePath, extras, onProgress, onSpawn);
    }
    await addByFormat(fmt, archivePath, base, rels, opts, onProgress, onSpawn);
  } finally {
    if (staging) { try { fs.rmSync(staging, { recursive: true, force: true }); } catch (_) {} }
  }

  if (opts.deleteSource) {
    for (const f of files) {
      try { fs.rmSync(f, { recursive: true, force: true }); } catch (_) {}
    }
  }
  return true;
}

async function addByFormat(fmt, archivePath, base, rels, opts, onProgress, onSpawn) {
  if (fmt === 'rar') {
    const exe = findRar();
    if (!exe) throw new Error('创建 RAR 需要已安装的 WinRAR（Rar.exe），请安装 WinRAR 或改用 7z/zip');
    const cmd = opts.update === 'update' ? 'f' : 'a';
    const args = [cmd, '-y', '-scuc', rarLevel(opts.level)];
    // 注意：RAR 的 -p- 表示"空密码"，会真的把文件加密，所以没密码时不能带 -p
    if (opts.password) args.push('-p' + opts.password);
    if (opts.volumeSize) args.push('-v' + opts.volumeSize);
    args.push(archivePath, ...rels);
    await run(args, onProgress, onSpawn, base, exe, true);
  } else {
    const args = ['a', '-t' + fmt, levelFlag(opts.level === undefined ? 5 : opts.level), '-y', '-bsp1', '-sccUTF-8'];
    if (opts.password) {
      args.push('-p' + opts.password);
      if (fmt === 'zip' && !opts.noAes) args.push('-mem=AES256');
    }
    if (opts.volumeSize) args.push(`-v${opts.volumeSize}`);
    if (fmt === '7z' && opts.solid === false) args.push('-ms=off');
    if (opts.threads) args.push('-mmt=' + opts.threads);
    const upd = opts.update || 'replace';
    // replace（默认）：不加 -u，7z a 本身就是"新增 + 覆盖改动过的文件，其它条目原样保留"
    // update：只加包内没有的文件，不覆盖已存在的
    // 注意：不要用 -up0q3r2x1y2z1 之类的组合，7-Zip 的 -u 会把"未被通配符覆盖到的旧条目"直接删掉
    if (upd === 'update') args.push('-up1q1r2x1y1z1');
    args.push('--', archivePath, ...rels);
    await run(args, onProgress, onSpawn, base, find7z());
  }
}

/* ---------------- 解压 ---------------- */
async function extract(archivePath, outDir, opts = {}, onProgress, onSpawn) {
  fs.mkdirSync(outDir, { recursive: true });
  // keepPath=false 时用 e 命令：不还原子目录结构，所有文件平铺到 outDir（命令行 e 模式）
  const cmd = opts.keepPath === false ? 'e' : 'x';
  if (isRarPath(archivePath) && findRar()) {
    const args = [cmd, '-y', '-scuc'];
    const ow = opts.overwrite || 'overwrite';
    args.push(ow === 'skip' ? '-o-' : ow === 'rename' ? '-or' : '-o+');
    args.push(opts.password ? '-p' + opts.password : '-p-');
    args.push(archivePath);
    // RAR 的路径掩码只认反斜杠，正斜杠会被当成"没有匹配的文件"
    if (opts.items && opts.items.length) args.push(...opts.items.map((i) => i.replace(/\//g, '\\')));
    args.push(outDir.replace(/[\\/]+$/, '') + '\\');
    await run(args, onProgress, onSpawn, null, findRar(), true);
    return true;
  }
  const args = [cmd, '-y', '-bsp1', '-sccUTF-8', '-o' + outDir];
  const ow = opts.overwrite || 'overwrite';
  if (ow === 'overwrite') args.push('-aoa');
  else if (ow === 'skip') args.push('-aos');
  else if (ow === 'rename') args.push('-aou');
  if (opts.password) args.push('-p' + opts.password);
  args.push('--', archivePath);
  if (opts.items && opts.items.length) args.push(...opts.items);
  await run(args, onProgress, onSpawn, null, find7z());
  return true;
}

/* ---------------- 测试 ---------------- */
async function test(archivePath, opts = {}, onProgress, onSpawn) {
  if (isRarPath(archivePath) && findRar()) {
    const args = ['t', '-scuc', opts.password ? '-p' + opts.password : '-p-', archivePath];
    const { out } = await run(args, onProgress, onSpawn, null, findRar(), true);
    return out;
  }
  const args = ['t', '-bsp1', '-sccUTF-8'];
  if (opts.password) args.push('-p' + opts.password);
  args.push('--', archivePath);
  const { out } = await run(args, onProgress, onSpawn, null, find7z());
  return out;
}

/* ---------------- 删除 ---------------- */
async function remove(archivePath, items, onProgress, onSpawn) {
  if (isRarPath(archivePath) && findRar()) {
    const args = ['d', '-y', '-scuc', archivePath, ...items.map((i) => i.replace(/\//g, '\\'))];
    await run(args, onProgress, onSpawn, null, findRar(), true);
    return true;
  }
  const args = ['d', '-y', '-bsp1', '-sccUTF-8', '--', archivePath, ...items];
  await run(args, onProgress, onSpawn, null, find7z());
  return true;
}

/* ---------------- 读取单个文件（查看 / 双击打开） ---------------- */
async function extractOne(archivePath, item, outDir, password) {
  fs.mkdirSync(outDir, { recursive: true });
  if (isRarPath(archivePath) && findRar()) {
    const mask = item.replace(/\//g, '\\');
    const args = ['x', '-y', '-scuc', password ? '-p' + password : '-p-', archivePath, mask, outDir.replace(/[\\/]+$/, '') + '\\'];
    await run(args, null, null, null, findRar(), true);
  } else {
    const args = ['x', '-y', '-sccUTF-8', '-o' + outDir];
    if (password) args.push('-p' + password);
    args.push('--', archivePath, item);
    await run(args, null, null, null, find7z());
  }
  const out = path.join(outDir, item.split('/').join(path.sep));
  if (!fs.existsSync(out)) {
    throw new Error('没能从压缩文件里取出该文件：请确认路径正确、压缩文件未损坏，加密包还需要正确的密码');
  }
  return out;
}

module.exports = { find7z, findRar, hasEngine, hasRar, isRarPath, list, add, extract, test, remove, extractOne };
