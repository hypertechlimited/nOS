#!/usr/bin/env node
/**
 * nOS CLI (`nos init`, `nos validate`, `nos pack`)
 * Zero-dependency helper for converting any built web app / PWA into a `nospkg/v2` package.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  woff2: 'font/woff2',
  wasm: 'application/wasm',
};

function slugify(name) {
  return String(name || 'nos-app')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'nos-app';
}

function collectFiles(rootDir, curDir = rootDir, acc = []) {
  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) collectFiles(rootDir, full, acc);
    else acc.push({ full, rel: path.relative(rootDir, full).replaceAll(path.sep, '/') });
  }
  return acc;
}

function cmdInit(targetDir) {
  const dir = path.resolve(process.cwd(), targetDir || 'my-nos-app');
  const id = slugify(path.basename(dir));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'nos.app.json'),
    JSON.stringify(
      {
        id,
        name: path.basename(dir),
        shortName: path.basename(dir).slice(0, 12),
        version: '1.0.0',
        accent: '#4f86f7',
        windowOverlay: true,
        compatShim: true,
        entryPoint: 'index.html',
        capabilities: ['storage', 'notify'],
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(dir, 'manifest.webmanifest'),
    JSON.stringify(
      {
        id: `/?app=${id}`,
        name: path.basename(dir),
        short_name: path.basename(dir).slice(0, 12),
        start_url: './index.html',
        display: 'standalone',
        theme_color: '#4f86f7',
        background_color: '#121826',
        icons: [],
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <meta name="viewport" content="width=device-width,initial-scale=1" />\n  <title>${path.basename(dir)}</title>\n  <link rel="manifest" href="./manifest.webmanifest" />\n</head>\n<body>\n  <h1>${path.basename(dir)}</h1>\n  <p>Edit this project, build into dist/, then run: nos pack ./dist</p>\n  <script type="module" src="./src/main.ts"></script>\n</body>\n</html>\n`
  );
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    `// Import @nos/sdk or rely on injected window.nOS when hosted in nOS\nconsole.log('Booted nOS app:', window.nOS?.runtime || 'web');\n`
  );
  console.log(`Initialized nOS app template at ${dir}`);
}

function cmdValidate(targetDir) {
  const dir = path.resolve(process.cwd(), targetDir || '.');
  if (!fs.existsSync(dir)) {
    console.error(`Directory not found: ${dir}`);
    process.exit(1);
  }
  const files = collectFiles(dir);
  const hasIndex = files.some((f) => f.rel === 'index.html');
  const mfFile = files.find((f) => f.rel === 'manifest.webmanifest' || f.rel === 'manifest.json');
  const hasNosMeta = files.some((f) => f.rel === 'nos.app.json');
  const issues = [];
  if (!hasIndex) issues.push('Missing index.html entry point.');
  if (!mfFile) issues.push('Missing manifest.webmanifest (recommended for PWA installability).');
  else {
    try {
      const mf = JSON.parse(fs.readFileSync(mfFile.full, 'utf8'));
      if (!mf.name) issues.push('Manifest is missing "name".');
    } catch {
      issues.push('Manifest is not valid JSON.');
    }
  }
  console.log(JSON.stringify({ dir, fileCount: files.length, hasIndex, hasManifest: Boolean(mfFile), hasNosMeta, issues }, null, 2));
  if (!hasIndex) process.exit(1);
}

function cmdPack(targetDir, outFile) {
  const dir = path.resolve(process.cwd(), targetDir || './dist');
  if (!fs.existsSync(dir)) {
    console.error(`Build directory not found: ${dir}`);
    process.exit(1);
  }
  const files = collectFiles(dir);
  if (!files.some((f) => f.rel === 'index.html')) {
    console.error('Missing index.html inside target build directory.');
    process.exit(1);
  }
  const metaPath = path.join(dir, 'nos.app.json');
  const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
  const name = meta.name || path.basename(process.cwd()) || 'nOS App';
  const id = slugify(meta.id || name);
  const packedFiles = files.map((f) => {
    const buf = fs.readFileSync(f.full);
    const ext = path.extname(f.rel).slice(1).toLowerCase();
    return {
      path: f.rel,
      mime: MIME[ext] || 'application/octet-stream',
      size: buf.byteLength,
      contentBase64: buf.toString('base64'),
    };
  });
  const integrityHash = crypto
    .createHash('sha256')
    .update(packedFiles.map((f) => `${f.path}:${f.size}`).sort().join('|'))
    .digest('hex')
    .slice(0, 32);

  const envelope = {
    format: 'nospkg/v2',
    id,
    name,
    shortName: (meta.shortName || name).slice(0, 16),
    description: meta.description || 'Packaged via nos-cli',
    version: meta.version || '1.0.0',
    accent: meta.accent || '#4f86f7',
    mode: 'bundle',
    entryPoint: meta.entryPoint || 'index.html',
    files: packedFiles,
    integrityHash,
    windowOverlay: meta.windowOverlay !== false,
    compatShim: meta.compatShim !== false,
    capabilities: Array.isArray(meta.capabilities) ? meta.capabilities : ['storage', 'notify'],
    manifest: {
      id: `/?app=${id}`,
      name,
      short_name: (meta.shortName || name).slice(0, 12),
      description: meta.description || 'Packaged via nos-cli',
      start_url: './index.html',
      scope: './',
      display: 'standalone',
      display_override: ['window-controls-overlay', 'standalone'],
      theme_color: meta.accent || '#4f86f7',
      background_color: '#121826',
      categories: ['utilities'],
      icons: [],
      shortcuts: [],
      file_handlers: [],
    },
    exportedAt: Date.now(),
  };

  const outPath = path.resolve(process.cwd(), outFile || `${id}.nospkg.json`);
  fs.writeFileSync(outPath, JSON.stringify(envelope, null, 2));
  console.log(`Packed ${packedFiles.length} files into ${outPath} (sha256:${integrityHash.slice(0, 12)})`);
}

const [, , cmd, arg1, arg2, arg3] = process.argv;
if (cmd === 'init') cmdInit(arg1);
else if (cmd === 'validate') cmdValidate(arg1);
else if (cmd === 'pack') {
  const outIdx = [arg2, arg3].indexOf('--out');
  const outPath = outIdx === 0 ? arg3 : process.argv[process.argv.indexOf('--out') + 1];
  cmdPack(arg1, process.argv.includes('--out') ? outPath : undefined);
} else {
  console.log('Usage: nos <init [dir] | validate [dir] | pack [distDir] [--out file.nospkg.json]>');
}
