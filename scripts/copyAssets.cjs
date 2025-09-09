const fs = require('fs');
const path = require('path');

const root = __dirname.replace(/\\scripts$/, '');
const srcAssets = path.join(root, 'assets');
const distDir = path.join(root, 'dist');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

copyRecursive(srcAssets, path.join(distDir, 'assets'));
copyRecursive(path.join(root, 'src', 'browser'), path.join(distDir, 'browser'));
console.log('Assets copied.');
