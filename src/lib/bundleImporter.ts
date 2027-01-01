import {
  slugifyAppId,
  validatePwaManifest,
  type NosPkgEnvelope,
} from './pwaManifestValidator.ts';

export interface ImportedBundleFile {
  path: string;
  data: Uint8Array;
  mime: string;
  size: number;
}

export interface ImportedBundleSummary {
  id: string;
  name: string;
  shortName: string;
  description: string;
  version: string;
  accent: string;
  entryPoint: string;
  frameworkHint: string;
  files: ImportedBundleFile[];
  totalBytes: number;
  manifestJson?: string;
  manifestScore: number;
  hasServiceWorker: boolean;
  integrityHash: string;
  warnings: string[];
}

const MIME_MAP: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  cjs: 'application/javascript; charset=utf-8',
  ts: 'text/plain; charset=utf-8',
  tsx: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  map: 'application/json; charset=utf-8',
};

export function guessMimeType(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  return MIME_MAP[ext] || 'application/octet-stream';
}

export function sanitizeBundleRelPath(raw: string): string | null {
  if (!raw || raw.includes('\0') || raw.includes('\\')) return null;
  const cleaned = raw.trim().replace(/^\/+/, '').replace(/^\.\//, '');
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null;
  }
  return segments.join('/');
}

/**
 * Strips a single common top-level wrapper folder (e.g. `dist/index.html` or `my-app-main/index.html`)
 * so imported ZIP archives and directory picks normalize cleanly around the app root.
 */
export function stripCommonRootPrefix(paths: string[]): string[] {
  if (paths.length === 0) return [];
  const firstParts = paths.map((p) => p.split('/')[0]);
  const candidate = firstParts[0];
  if (candidate && paths.every((p) => p.includes('/') && p.startsWith(`${candidate}/`))) {
    return paths.map((p) => p.slice(candidate.length + 1));
  }
  return paths;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function computeBundleIntegrityHash(files: ImportedBundleFile[]): Promise<string> {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const summary = sorted.map((f) => `${f.path}:${f.size}`).join('|');
  const data = new TextEncoder().encode(summary);
  if (globalThis.crypto?.subtle) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
  }
  // Lightweight deterministic fallback hash (FNV-1a 64-bit hex) for non-WebCrypto contexts
  let h = 2166136261;
  for (let i = 0; i < data.length; i += 1) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ── Zero-dependency pure-TS ZIP reader & writer (STORE + DEFLATE via Web Streams) ──

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('ZIP decompression is not supported in this browser runtime.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Parses a standard `.zip` archive into sanitized bundle files (supports STORE=0 and DEFLATE=8).
 */
export async function parseZipArchive(zipBytes: Uint8Array): Promise<ImportedBundleFile[]> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  // Locate End of Central Directory signature (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBytes.byteLength - 65557);
  for (let i = zipBytes.byteLength - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: central directory record not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const dec = new TextDecoder('utf-8');
  const rawEntries: Array<{ path: string; data: Uint8Array }> = [];
  let cursor = cdOffset;
  let totalBytes = 0;
  const MAX_ENTRIES = 600;
  const MAX_TOTAL_BYTES = 25 * 1024 * 1024; // 25 MB safety limit

  for (let i = 0; i < totalEntries && i < MAX_ENTRIES; i += 1) {
    if (cursor + 46 > zipBytes.byteLength || view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const rawName = dec.decode(zipBytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith('/') || rawName.startsWith('__MACOSX/') || rawName.includes('/.DS_Store')) continue;
    const safePath = sanitizeBundleRelPath(rawName);
    if (!safePath) continue;

    if (uncompSize > 12 * 1024 * 1024 || totalBytes + uncompSize > MAX_TOTAL_BYTES) {
      throw new Error('Bundle exceeds 25 MB safety limit.');
    }

    if (localHeaderOffset + 30 > zipBytes.byteLength || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = zipBytes.subarray(dataStart, dataStart + compSize);

    let data: Uint8Array;
    if (method === 0) {
      data = compressed.slice();
    } else if (method === 8) {
      data = await inflateRawBytes(compressed);
    } else {
      continue;
    }

    totalBytes += data.byteLength;
    rawEntries.push({ path: safePath, data });
  }

  const strippedPaths = stripCommonRootPrefix(rawEntries.map((e) => e.path));
  return rawEntries.map((e, idx) => ({
    path: strippedPaths[idx],
    data: e.data,
    mime: guessMimeType(strippedPaths[idx]),
    size: e.data.byteLength,
  }));
}

/**
 * Builds an uncompressed (STORE) `.zip` archive in pure TypeScript — ideal for
 * exporting downloadable `create-nos-app` starter kits or `.nospkg.zip` bundles.
 */
export function buildZipArchive(entries: Array<{ path: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safePath = sanitizeBundleRelPath(entry.path);
    if (!safePath) continue;
    const nameBytes = enc.encode(safePath);
    const fileData = entry.data;
    const checksum = crc32(fileData);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, fileData.length, true);
    lv.setUint32(22, fileData.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localParts.push(local, fileData);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, fileData.length, true);
    cv.setUint32(24, fileData.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += local.length + fileData.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, cdParts.length, true);
  ev.setUint16(10, cdParts.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of cdParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Inspects imported bundle files, locates `index.html` and `manifest.webmanifest`,
 * detects framework hints (Vite/React/Next export/SPA/Static), and computes integrity hash.
 */
export async function analyzeImportedBundle(
  files: ImportedBundleFile[],
  fallbackName = 'Imported App'
): Promise<ImportedBundleSummary> {
  const warnings: string[] = [];
  const filtered = files.filter((f) => !f.path.startsWith('node_modules/') && !f.path.startsWith('.git/'));
  const totalBytes = filtered.reduce((s, f) => s + f.size, 0);

  // Prefer built dist/index.html if user dropped an unbuilt repo alongside dist
  const indexCandidates = filtered
    .filter((f) => f.path === 'index.html' || f.path.endsWith('/index.html'))
    .sort((a, b) => a.path.length - b.path.length);

  let workingFiles = filtered;
  let entryPoint = 'index.html';
  if (indexCandidates.length === 0) {
    warnings.push('No index.html found. Make sure to import a built web app (e.g. dist/ folder).');
  } else {
    const distCandidate = indexCandidates.find((c) => c.path === 'dist/index.html' || c.path === 'build/index.html' || c.path === 'out/index.html');
    const chosen = distCandidate || indexCandidates[0];
    if (chosen.path.includes('/')) {
      const prefix = chosen.path.slice(0, chosen.path.lastIndexOf('/') + 1);
      workingFiles = filtered
        .filter((f) => f.path.startsWith(prefix))
        .map((f) => ({ ...f, path: f.path.slice(prefix.length) }));
    }
    entryPoint = 'index.html';
  }

  const manifestFile = workingFiles.find((f) =>
    f.path === 'manifest.webmanifest' || f.path === 'manifest.json'
  );
  const nosAppFile = workingFiles.find((f) => f.path === 'nos.app.json');
  const hasServiceWorker = workingFiles.some((f) => /(^|\/)(sw|service-worker)\.js$/i.test(f.path));

  let manifestJson: string | undefined;
  let manifestScore = 40;
  let name = fallbackName;
  let shortName = fallbackName.slice(0, 12);
  let description = 'Imported web app bundle running natively in nOS.';
  let version = '1.0.0';
  let accent = '#4f86f7';

  if (manifestFile) {
    manifestJson = new TextDecoder('utf-8').decode(manifestFile.data);
    const val = validatePwaManifest(manifestJson);
    manifestScore = val.score;
    name = val.normalized.name;
    shortName = val.normalized.short_name;
    description = val.normalized.description;
    accent = val.normalized.theme_color;
  } else {
    warnings.push('No manifest.webmanifest detected — nOS will generate a default manifest.');
  }

  if (nosAppFile) {
    try {
      const nosMeta = JSON.parse(new TextDecoder('utf-8').decode(nosAppFile.data)) as Record<string, unknown>;
      if (typeof nosMeta.name === 'string' && nosMeta.name.trim()) name = nosMeta.name.trim();
      if (typeof nosMeta.shortName === 'string' && nosMeta.shortName.trim()) shortName = nosMeta.shortName.trim();
      if (typeof nosMeta.description === 'string' && nosMeta.description.trim()) description = nosMeta.description.trim();
      if (typeof nosMeta.version === 'string' && nosMeta.version.trim()) version = nosMeta.version.trim();
      if (typeof nosMeta.accent === 'string' && /^#[0-9a-f]{3,8}$/i.test(nosMeta.accent)) accent = nosMeta.accent;
    } catch {
      warnings.push('nos.app.json could not be parsed.');
    }
  }

  // Detect framework hint from assets
  const hasViteAssets = workingFiles.some((f) => f.path.startsWith('assets/') && /\.(js|css)$/.test(f.path));
  const hasNextAssets = workingFiles.some((f) => f.path.startsWith('_next/'));
  const hasPackageJson = filtered.some((f) => f.path === 'package.json');
  let frameworkHint = 'Static HTML/JS';
  if (hasNextAssets) frameworkHint = 'Next.js Static Export';
  else if (hasViteAssets) frameworkHint = 'Vite / React / TS Bundle';
  else if (hasPackageJson && indexCandidates.every((c) => !c.path.startsWith('dist/'))) {
    frameworkHint = 'Unbuilt Source Repo';
    warnings.push('Detected package.json without dist/. Run `npm run build` first for full Vite/TS support.');
  }

  const integrityHash = await computeBundleIntegrityHash(workingFiles);

  return {
    id: slugifyAppId(name),
    name,
    shortName: shortName.slice(0, 16) || 'App',
    description,
    version,
    accent,
    entryPoint,
    frameworkHint,
    files: workingFiles,
    totalBytes,
    manifestJson,
    manifestScore,
    hasServiceWorker,
    integrityHash,
    warnings,
  };
}

export async function importFolderFileList(fileList: FileList): Promise<ImportedBundleSummary> {
  const entries: Array<{ path: string; data: Uint8Array }> = [];
  let folderName = 'Imported App';
  for (let i = 0; i < fileList.length; i += 1) {
    const file = fileList[i];
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (i === 0 && rel.includes('/')) folderName = rel.split('/')[0] || folderName;
    if (rel.includes('/node_modules/') || rel.includes('/.git/')) continue;
    const safe = sanitizeBundleRelPath(rel);
    if (!safe) continue;
    const data = new Uint8Array(await file.arrayBuffer());
    entries.push({ path: safe, data });
  }
  const stripped = stripCommonRootPrefix(entries.map((e) => e.path));
  const bundleFiles: ImportedBundleFile[] = entries.map((e, idx) => ({
    path: stripped[idx],
    data: e.data,
    mime: guessMimeType(stripped[idx]),
    size: e.data.byteLength,
  }));
  return analyzeImportedBundle(bundleFiles, folderName);
}

export function parseNosPkgFile(rawJson: string): NosPkgEnvelope {
  const parsed = JSON.parse(rawJson) as NosPkgEnvelope;
  if (!parsed || typeof parsed !== 'object' || (parsed.format !== 'nospkg/v1' && parsed.format !== 'nospkg/v2')) {
    throw new Error('Unsupported package format (expected nospkg/v1 or nospkg/v2).');
  }
  if (!parsed.name || !parsed.id) {
    throw new Error('Package manifest is missing required id or name fields.');
  }
  return parsed;
}
