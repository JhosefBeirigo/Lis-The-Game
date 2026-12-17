#!/usr/bin/env node
/**
 * Copies ONLY the clean runtime web files into www/ for Capacitor Android & GitHub Pages.
 * Excludes source JPEG, tools, tests, git metadata, and node_modules.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'www');

const RUNTIME_FILES = [
  'index.html',
  'style.css',
  'manifest.json',
  'sw.js',
];

const RUNTIME_DIRS = [
  'src',
  'assets',
  'Musicas',
];

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry.startsWith('.')) continue;
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.copyFileSync(src, dst);
  }
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

for (const file of RUNTIME_FILES) {
  const src = path.join(ROOT, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required runtime file: ${file}`);
  }
  fs.copyFileSync(src, path.join(OUT_DIR, file));
}

for (const dir of RUNTIME_DIRS) {
  const src = path.join(ROOT, dir);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required runtime directory: ${dir}`);
  }
  copyRecursive(src, path.join(OUT_DIR, dir));
}

// Add .nojekyll so GitHub Pages serves all files cleanly without Jekyll processing
fs.writeFileSync(path.join(OUT_DIR, '.nojekyll'), '');

console.log(`Prepared clean web bundle in ${OUT_DIR}`);
