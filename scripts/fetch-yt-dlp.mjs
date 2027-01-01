import { createHash } from 'node:crypto';
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUTPUT = fileURLToPath(new URL('../src-tauri/binaries/', import.meta.url));
const SIDECARS = {
  'darwin-arm64': ['yt-dlp_macos', 'yt-dlp-aarch64-apple-darwin'],
  'darwin-x64': ['yt-dlp_macos', 'yt-dlp-x86_64-apple-darwin'],
  'win32-x64': ['yt-dlp.exe', 'yt-dlp-x86_64-pc-windows-msvc.exe'],
  'linux-x64': ['yt-dlp_linux', 'yt-dlp-x86_64-unknown-linux-gnu'],
  'linux-arm64': ['yt-dlp_linux_aarch64', 'yt-dlp-aarch64-unknown-linux-gnu'],
};

const version = process.argv[2];
const base = version
  ? `https://github.com/yt-dlp/yt-dlp/releases/download/${version}`
  : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';

const download = async (name) => {
  const response = await fetch(`${base}/${name}`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};

const platform = `${process.platform}-${process.arch}`;
const sidecar = SIDECARS[platform];
if (!sidecar) throw new Error(`Unsupported platform: ${platform}`);

const [asset, target] = sidecar;
const [binary, checksums] = await Promise.all([download(asset), download('SHA2-256SUMS')]);

const expected = checksums
  .toString('utf8')
  .split('\n')
  .map((line) => line.trim().split(/\s+/))
  .find(([, name]) => name === asset)?.[0];
const actual = createHash('sha256').update(binary).digest('hex');
if (actual !== expected) throw new Error(`Checksum mismatch for ${asset}: ${actual} != ${expected}`);

await mkdir(OUTPUT, { recursive: true });
const path = join(OUTPUT, target);
await writeFile(`${path}.tmp`, binary);
await chmod(`${path}.tmp`, 0o755);
await rename(`${path}.tmp`, path);
console.log(`${target} ${version ?? 'latest'} sha256:${actual}`);
