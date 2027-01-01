import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORIGIN = 'http://app.test';
const CONTENT_TYPES = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
};

const silentWav = (seconds) => {
  const rate = 8000;
  const size = rate * seconds;
  const buffer = Buffer.alloc(44 + size, 128);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + size, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(size, 40);
  return buffer;
};

const installBackend = ({ storage, version, missingPaths }) => {
  Object.entries(storage).forEach(([key, value]) => localStorage.setItem(key, value));

  const backend = { calls: [], download: null, missingPaths, folder: null };
  const exists = ({ path }) => !backend.missingPaths.includes(path);
  const commands = {
    file_exists: exists,
    directory_exists: exists,
    cancel_download: () => backend.download.reject({ code: 'cancelled', detail: '' }),
    start_download: ({ request, onEvent }) =>
      new Promise((resolve, reject) => {
        backend.download = { request, resolve, reject, emit: (event) => onEvent.onmessage(event) };
      }),
  };

  window.backend = backend;
  window.__TAURI__ = {
    core: {
      Channel: class {},
      convertFileSrc: (path) => `http://asset.localhost/${encodeURIComponent(path)}`,
      invoke: async (command, args) => {
        backend.calls.push(command);
        return commands[command](args);
      },
    },
    app: { getVersion: async () => version },
    dialog: { open: async () => backend.folder },
    opener: {
      openUrl: async (url) => backend.calls.push(`open:${url}`),
      revealItemInDir: async (path) => backend.calls.push(`reveal:${path}`),
    },
  };
};

export async function openApp(
  page,
  { storage = {}, version = '1.2.3', release = { tag_name: 'v1.2.3' }, missingPaths = [] } = {},
) {
  const config = JSON.parse(await readFile(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'));
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy/.test(message.text())) {
      errors.push(message.text());
    }
  });

  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = join(ROOT, 'src', path === '/' ? 'index.html' : path);
    await route.fulfill({
      body: await readFile(file),
      contentType: CONTENT_TYPES[extname(file)],
      headers: { 'Content-Security-Policy': config.app.security.csp },
    });
  });
  await page.route('http://asset.localhost/**', (route) =>
    route.request().url().includes('unplayable')
      ? route.fulfill({ body: 'not media', contentType: 'video/mp4' })
      : route.fulfill({ body: silentWav(184), contentType: 'audio/wav' }),
  );
  await page.route('https://api.github.com/**', (route) =>
    release ? route.fulfill({ json: release }) : route.fulfill({ status: 403, json: {} }),
  );
  await page.addInitScript(installBackend, { storage, version, missingPaths });
  await page.goto(ORIGIN);

  return {
    errors,
    calls: () => page.evaluate(() => window.backend.calls),
    request: () => page.evaluate(() => window.backend.download?.request),
    emit: (...events) =>
      page.evaluate((list) => list.forEach((event) => window.backend.download.emit(event)), events),
    resolve: (summary) => page.evaluate((value) => window.backend.download.resolve(value), summary),
    reject: (error) => page.evaluate((value) => window.backend.download.reject(value), error),
    start: async (url) => {
      await page.locator('#url-input').fill(url);
      await page.locator('#submit-btn').click();
      await page.waitForFunction(() => window.backend.download);
    },
  };
}
