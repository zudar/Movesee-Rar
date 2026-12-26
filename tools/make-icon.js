/* 把 renderer/app.png 打包成 Windows 图标 build/app.ico（ICO 内嵌 PNG，Vista+ 支持） */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const png = fs.readFileSync(path.join(root, 'renderer', 'app.png'));
const outDir = path.join(root, 'build');
fs.mkdirSync(outDir, { recursive: true });

// ICONDIR(6) + ICONDIRENTRY(16) + PNG
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);   // reserved
header.writeUInt16LE(1, 2);   // type = icon
header.writeUInt16LE(1, 4);   // count

const entry = Buffer.alloc(16);
entry.writeUInt8(0, 0);       // width 256 -> 0
entry.writeUInt8(0, 1);       // height 256 -> 0
entry.writeUInt8(0, 2);       // color count
entry.writeUInt8(0, 3);       // reserved
entry.writeUInt16LE(1, 4);    // planes
entry.writeUInt16LE(32, 6);   // bit count
entry.writeUInt32LE(png.length, 8);
entry.writeUInt32LE(22, 12);  // offset

fs.writeFileSync(path.join(outDir, 'app.ico'), Buffer.concat([header, entry, png]));
console.log('build/app.ico', (png.length + 22) + ' bytes');
