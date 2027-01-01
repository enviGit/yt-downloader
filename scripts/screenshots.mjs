import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

import { openApp } from '../tests/e2e/harness.js';

const OUTPUT = fileURLToPath(new URL('../docs/images/', import.meta.url));
const VIDEO = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const TITLE = 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film';
const MEGABYTE = 1024 ** 2;

const scenes = {
  'download-video': {
    height: 620,
    storage: {},
    run: async (app) => {
      await app.start(VIDEO);
      await app.emit(
        { kind: 'item', title: TITLE, index: null, total: null },
        { kind: 'progress', percent: 64, speed: 11.8 * MEGABYTE, eta: 23 },
      );
    },
  },
  'playlist-audio': {
    height: 740,
    storage: { appTheme: 'theme-mint-graphite', appFormat: 'audio' },
    run: async (app) => {
      await app.start('https://www.youtube.com/playlist?list=PLopenmovies');
      const titles = ['Elephants Dream', 'Big Buck Bunny', 'Sintel', 'Tears of Steel'];
      for (const [position, title] of titles.entries()) {
        await app.emit({ kind: 'item', title, index: position + 1, total: 6 });
        if (position < titles.length - 1) await app.emit({ kind: 'itemDone', path: title });
      }
      await app.emit({ kind: 'progress', percent: 38, speed: 6.4 * MEGABYTE, eta: 9 });
    },
  },
  'audio-preview': {
    height: 740,
    storage: { appTheme: 'theme-indigo-lilac', appFormat: 'audio' },
    run: async (app) => {
      await app.start(VIDEO);
      await app.resolve({ files: ['/Music/Sintel [eRsGyueVLvQ].mp3'], failed: 0 });
    },
  },
};

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

await mkdir(OUTPUT, { recursive: true });
const browser = await chromium.launch();
for (const [name, { height, storage, run }] of Object.entries(scenes)) {
  const page = await browser.newPage({ viewport: { width: 820, height }, deviceScaleFactor: 2 });
  const app = await openApp(page, { storage, version });
  await run(app, page);
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUTPUT, `${name}.png`) });
  await page.close();
}
await browser.close();
