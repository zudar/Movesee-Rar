/* 引擎冒烟测试：验证 archive.js 的 7z / zip / tar / rar 读写 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const arch = require('../archive');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbz-test-'));
  const src = path.join(root, 'src');
  fs.mkdirSync(path.join(src, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(src, 'a.txt'), 'hello 压缩 world\n'.repeat(200));
  fs.writeFileSync(path.join(src, 'sub', '中文名.log'), 'B'.repeat(5000));

  console.log('7z  =', arch.find7z());
  console.log('rar =', arch.findRar());

  for (const fmt of ['7z', 'zip', 'tar']) {
    const target = path.join(root, `测试.${fmt}`);
    const item = path.join(src, 'a.txt');
    await arch.add(target, [item], { format: fmt, level: 5, update: 'replace' });
    const items = await arch.list(target);
    console.log(`[${fmt}] add ok ${items.map((i) => `${i.path}:${i.size}/${i.packed}`).join(' ')}`);
    const out = path.join(root, 'x-' + fmt);
    await arch.extract(target, out, { overwrite: 'overwrite' });
    if (!fs.existsSync(path.join(out, 'a.txt'))) throw new Error(fmt + ' 解压失败');
    const outSel = path.join(root, 'sel-' + fmt);
    await arch.extract(target, outSel, { overwrite: 'overwrite', items: ['a.txt'] });
    if (!fs.existsSync(path.join(outSel, 'a.txt'))) throw new Error(fmt + ' 选中项解压失败');

    // 追加不能把原有条目弄丢（曾经用 -up0q3r2x1y2z1 会清空整个包）
    const addA = path.join(root, 'add1.txt');
    const addB = path.join(root, 'add2.txt');
    fs.writeFileSync(addA, 'append-1');
    fs.writeFileSync(addB, 'append-2');
    await arch.add(target, [addA], { format: fmt, level: 5, update: 'replace' });
    let now = (await arch.list(target)).map((i) => i.path.replace(/\\/g, '/'));
    if (!now.includes('a.txt') || !now.includes('add1.txt')) throw new Error(`${fmt} 追加后原条目丢失: ${now.join(',')}`);
    await arch.add(target, [addB], { format: fmt, level: 5, update: 'replace', destDir: '子/深' });
    now = (await arch.list(target)).map((i) => i.path.replace(/\\/g, '/'));
    if (!now.includes('a.txt') || !now.includes('add1.txt') || !now.some((p) => /子\/深\/add2\.txt$/.test(p))) {
      throw new Error(`${fmt} 追加到子目录失败: ${now.join(',')}`);
    }
    console.log(`[${fmt}] 追加/追加到子目录 保留原条目 ok`);
    await arch.add(target, [addA], { format: fmt, level: 5, update: 'sync' });
    now = (await arch.list(target)).map((i) => i.path.replace(/\\/g, '/'));
    if (!now.includes('add1.txt') || now.some((p) => p.startsWith('子/深/'))) throw new Error(`${fmt} 同步模式未清理多余项: ${now.join(',')}`);
    console.log(`[${fmt}] 同步模式清理多余项 ok`);
    await arch.remove(target, ['add1.txt', 'add2.txt', '子']);
    await arch.test(target);
    await arch.remove(target, ['a.txt']);
    console.log(`[${fmt}] extract/test/remove ok ->`, (await arch.list(target)).map((i) => i.path));
  }

  if (arch.hasRar()) {
    const rar = path.join(root, '测试.rar');
    await arch.add(rar, [path.join(src, 'a.txt'), path.join(src, 'sub')], { format: 'rar', level: 5, update: 'replace' });
    const items = await arch.list(rar);
    console.log('[rar] add ok:', items.map((i) => `${i.path}${i.isDir ? '/' : ''}:${i.size}`).join(' | '));
    await arch.add(rar, [path.join(src, 'sub', '中文名.log')], { format: 'rar', level: 5, update: 'replace' });
    console.log('[rar] append ok:', (await arch.list(rar)).map((i) => i.path).join(' | '));
    const out = path.join(root, 'x-rar');
    await arch.extract(rar, out, { overwrite: 'overwrite' });
    console.log('[rar] extract ok:', fs.existsSync(path.join(out, 'sub', '中文名.log')));
    const outSel = path.join(root, 'sel-rar');
    await arch.extract(rar, outSel, { overwrite: 'overwrite', items: ['sub/中文名.log'] });
    console.log('[rar] 选中项解压(嵌套中文路径) ok:', fs.existsSync(path.join(outSel, 'sub', '中文名.log')));
    const one = await arch.extractOne(rar, 'sub/中文名.log', path.join(root, 'one-rar'));
    console.log('[rar] 查看(extractOne) ok:', fs.statSync(one).size === 5000);
    await arch.test(rar);
    console.log('[rar] test ok');
    const enc = path.join(root, '加密.rar');
    await arch.add(enc, [path.join(src, 'a.txt')], { format: 'rar', password: 'pw123', level: 3 });
    console.log('[rar] enc flag:', (await arch.list(enc)).map((i) => i.encrypted).join(','));
    const out2 = path.join(root, 'x-enc');
    await arch.extract(enc, out2, { overwrite: 'overwrite', password: 'pw123' });
    console.log('[rar] enc extract ok:', fs.existsSync(path.join(out2, 'a.txt')));
    await arch.remove(rar, ['sub/中文名.log']);
    console.log('[rar] 删除嵌套项 ok ->', (await arch.list(rar)).map((i) => i.path));
    console.log('[rar] 加密标记(新建包应为空):', (await arch.list(rar)).filter((i) => i.encrypted).length);
  } else {
    console.log('未安装 WinRAR，跳过 rar 测试');
  }
  console.log('ALL PASS', root);
})().catch((e) => { console.error('FAILED', (e && e.message) || e); process.exit(1); });
