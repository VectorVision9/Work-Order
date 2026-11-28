const fs = require('fs');
const path = require('path');

const srcDir = __dirname;
const destDir = path.join(__dirname, 'www');

// List of files and folders needed for the web app inside Capacitor www
const itemsToCopy = [
  'index.html',
  'style.css',
  'app.js',
  'config.js',
  'brand.js',
  'branding',
  'chart.umd.js',
  'hindi-converter.js',
  'hindi-converter.html',
  'surveys.js',
  'landing.js',
  'sw.js',
  'notif-banner.png',
  'favicon.ico',
  'favicon-16.png',
  'favicon-32.png',
  'favicon-180.png',
  'favicon-192.png',
  'favicon-512.png',
  'vendor',
  '.nojekyll'
];

if (!fs.existsSync(destDir)) {
  fs.mkdirSync(destDir, { recursive: true });
}

function copyRecursive(src, dest) {
  const stats = fs.statSync(src);
  if (stats.isDirectory()) {
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    const entries = fs.readdirSync(src);
    for (const entry of entries) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

for (const item of itemsToCopy) {
  const srcPath = path.join(srcDir, item);
  const destPath = path.join(destDir, item);
  if (fs.existsSync(srcPath)) {
    copyRecursive(srcPath, destPath);
    console.log(`Copied ${item} -> www/${item}`);
  } else {
    console.warn(`Warning: ${item} not found, skipped.`);
  }
}

console.log('Successfully prepared www folder.');
