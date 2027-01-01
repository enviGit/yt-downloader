import { expect, test } from '@playwright/test';

import { translations } from '../../src/i18n.js';
import { THEMES } from '../../src/js/catalog.js';
import { openApp } from './harness.js';

const VIDEO = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const MIXED = `${VIDEO}&list=PLabc`;
const en = translations.en;

test('downloads a video from paste to preview', async ({ page }) => {
  const app = await openApp(page);
  await expect(page.locator('#url-input')).toBeFocused();
  await expect(page.locator('#submit-btn')).toBeDisabled();

  await app.start(`  ${VIDEO}  `);
  expect(await app.request()).toEqual({
    url: VIDEO,
    format: 'video',
    quality: 'best',
    playlist: false,
    directory: null,
  });

  await app.emit(
    { kind: 'item', title: 'Big Buck Bunny', index: null, total: null },
    { kind: 'progress', percent: 42.7, speed: 5 * 1024 ** 2, eta: 75 },
  );
  await expect(page.locator('#item-title')).toHaveText('Big Buck Bunny');
  await expect(page.locator('#progress-percent')).toHaveText('42%');
  await expect(page.locator('#progress-speed')).toHaveText('5.0 MB/s');
  await expect(page.locator('#progress-eta')).toHaveText('01:15 left');

  await app.emit({ kind: 'processing', stage: 'merging' });
  await expect(page.locator('#progress-stage')).toHaveText(en.mergingVideo);
  await expect(page.locator('#progress')).not.toHaveAttribute('aria-valuenow');

  await app.emit({ kind: 'itemDone', path: '/v/clip.mp4' });
  await app.resolve({ files: ['/v/clip.mp4'], failed: 0 });
  await expect(page.locator('#status-message')).toHaveText(en.downloadComplete);
  await expect(page.locator('#preview-name')).toHaveText('clip.mp4');
  await expect(page.locator('#video-player')).toBeVisible();
  await expect(page.locator('#activity')).toBeHidden();
  await expect(page.locator('#playlist')).toBeHidden();

  await page.locator('#reveal-btn').click();
  expect(await app.calls()).toContain('reveal:/v/clip.mp4');
  expect(app.errors).toEqual([]);
});

test('cannot start a second download while one is running', async ({ page }) => {
  const app = await openApp(page);
  await app.start(VIDEO);
  await page.locator('#url-input').press('Enter');
  await expect(page.locator('#submit-btn')).toBeHidden();
  await expect(page.locator('#folder-btn')).toBeDisabled();
  expect((await app.calls()).filter((call) => call === 'start_download')).toHaveLength(1);
});

test('cancelling returns to an idle, restartable form', async ({ page }) => {
  const app = await openApp(page);
  await app.start(VIDEO);
  await page.locator('#cancel-btn').click();
  await expect(page.locator('#status-message')).toHaveText(en.cancelled);
  await expect(page.locator('#submit-btn')).toBeEnabled();
  await expect(page.locator('#cancel-btn')).toBeHidden();
  await expect(page.locator('#folder-btn')).toBeEnabled();
});

test('asks about the playlist only for ambiguous links', async ({ page }) => {
  const app = await openApp(page);
  await page.locator('#url-input').fill(VIDEO);
  await expect(page.locator('#scope')).toBeHidden();

  await page.locator('#url-input').fill(MIXED);
  await expect(page.locator('#scope')).toBeVisible();
  await page.locator('input[name="scope"][value="playlist"]').check();
  await app.start(MIXED);
  expect((await app.request()).playlist).toBe(true);
});

test('a video opened from a playlist downloads alone by default', async ({ page }) => {
  const app = await openApp(page);
  await app.start(MIXED);
  expect((await app.request()).playlist).toBe(false);
});

test('shows per-item results for a partially failed playlist', async ({ page }) => {
  const app = await openApp(page);
  await app.start('https://www.youtube.com/playlist?list=PLabc');
  await app.emit(
    { kind: 'item', title: 'One', index: 1, total: 3 },
    { kind: 'itemDone', path: '/a/One.mp4' },
    { kind: 'itemFailed', error: { code: 'unavailable', detail: '[youtube] x: Private video' } },
    { kind: 'item', title: 'Three', index: 3, total: 3 },
  );
  const rows = page.locator('#playlist-items li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute('data-state', 'done');
  await expect(rows.nth(1)).toHaveAttribute('data-state', 'failed');
  await expect(rows.nth(1)).toContainText(en.errUnavailable);
  await expect(rows.nth(2)).toHaveAttribute('data-state', 'active');
  await expect(page.locator('#item-position')).toHaveText('3 of 3');

  await app.emit({ kind: 'itemDone', path: '/a/Three.mp4' });
  await app.resolve({ files: ['/a/One.mp4', '/a/Three.mp4'], failed: 1 });
  await expect(page.locator('#status-message')).toHaveText('Playlist finished. Downloaded: 2, failed: 1.');
});

test('translates errors and keeps the raw log in details', async ({ page }) => {
  const app = await openApp(page, { storage: { appLang: 'pl' } });
  await app.start(VIDEO);
  await app.reject({ code: 'signInRequired', detail: '<img src=x onerror=alert(1)>' });
  await expect(page.locator('#status-message')).toHaveText(translations.pl.errSignInRequired);
  await expect(page.locator('#status-log')).toHaveText('<img src=x onerror=alert(1)>');
  await expect(page.locator('#status img')).toHaveCount(0);

  await page.locator('#language-select .select-trigger').click();
  await page.locator('#language-select [data-value="de"]').click();
  await expect(page.locator('#status-message')).toHaveText(translations.de.errSignInRequired);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('falls back to the default folder when the saved one is gone', async ({ page }) => {
  await openApp(page, { storage: { appDownloadPath: '/gone' }, missingPaths: ['/gone'] });
  await expect(page.locator('#folder-path')).toHaveText(en.defaultFolder);
  expect(await page.evaluate(() => localStorage.getItem('appDownloadPath'))).toBeNull();
});

test('recovers when the folder disappears between start and download', async ({ page }) => {
  const app = await openApp(page, { storage: { appDownloadPath: '/usb' } });
  await expect(page.locator('#folder-path')).toHaveText('/usb');
  await app.start(VIDEO);
  expect((await app.request()).directory).toBe('/usb');
  await app.reject({ code: 'folderMissing', detail: '/usb' });
  await expect(page.locator('#status-message')).toHaveText(en.folderMissingError);
  await expect(page.locator('#folder-path')).toHaveText(en.defaultFolder);
});

test('distinguishes an unsupported preview from a missing file', async ({ page }) => {
  const app = await openApp(page);
  await app.start(VIDEO);
  await app.resolve({ files: ['/v/unplayable.mp4'], failed: 0 });
  await expect(page.locator('#status-message')).toHaveText(en.previewUnsupported);
  await expect(page.locator('#reveal-btn')).toBeVisible();

  await page.evaluate(() => {
    window.backend.missingPaths.push('/v/unplayable.mp4');
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#status-message')).toHaveText(en.fileMissing);
  await expect(page.locator('#preview')).toBeHidden();
});

test('remembers quality per format and sends the matching value', async ({ page }) => {
  const app = await openApp(page);
  await page.locator('#quality-select .select-trigger').click();
  await page.locator('#quality-select [data-value="720p"]').click();
  await page.locator('input[value="audio"]').check();
  await expect(page.locator('#main-title')).toHaveText(en.titleAudio);
  await expect(page.locator('#quality-select .select-trigger')).toContainText('Best');
  await page.locator('input[name="format"][value="video"]').check();
  await app.start(VIDEO);
  expect((await app.request()).quality).toBe('720p');
});

test('selects are fully operable from the keyboard', async ({ page }) => {
  await openApp(page);
  const trigger = page.locator('#theme-select .select-trigger');
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveClass('theme-orange-vanilla');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

for (const { name, options, expected } of [
  { name: 'newer release', options: { release: { tag_name: 'v1.3.0' } }, expected: 'Update available: v1.3.0' },
  { name: 'same release', options: {}, expected: en.upToDate },
  { name: 'older release than installed', options: { version: '1.10.0' }, expected: en.upToDate },
  { name: 'rate limited API', options: { release: null }, expected: en.updateError },
]) {
  test(`update check: ${name}`, async ({ page }) => {
    await openApp(page, options);
    await page.locator('#update-btn').click();
    await expect(page.locator('#update-status')).toHaveText(expected);
  });
}

for (const language of Object.keys(translations)) {
  test(`layout has no overflow in ${language} at the minimum window size`, async ({ page }) => {
    await page.setViewportSize({ width: 560, height: 560 });
    const app = await openApp(page, { storage: { appLang: language } });
    await page.locator('#url-input').fill(MIXED);
    const overflow = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.shell *')]
          .filter((node) => node.checkVisibility() && !node.closest('.visually-hidden, svg'))
          .filter((node) => node.getBoundingClientRect().right > innerWidth + 0.5)
          .map((node) => node.id || node.className || node.tagName),
      );
    expect(await overflow()).toEqual([]);
    await app.start(MIXED);
    await app.emit({ kind: 'item', title: 'x'.repeat(300), index: 1, total: 20 });
    expect(await overflow()).toEqual([]);
  });
}

for (const width of [560, 820]) {
  test(`lists never show a horizontal scrollbar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    const app = await openApp(page);
    const tallestScrollbar = (selector) =>
      page.locator(selector).evaluate(async (node) => {
        const spinner = node.querySelector('.spinner')?.getAnimations()[0];
        spinner?.pause();
        const heights = [0, 100, 200, 300].map((time) => {
          if (spinner) spinner.currentTime = time;
          return node.offsetHeight - node.clientHeight - node.clientTop * 2;
        });
        return Math.max(...heights);
      });

    for (const id of ['language', 'theme', 'quality']) {
      await page.locator(`#${id}-select button`).first().click();
      expect(await tallestScrollbar(`#${id}-select .select-options`)).toBe(0);
      await page.keyboard.press('Escape');
    }

    await app.start('https://www.youtube.com/playlist?list=PLabc');
    for (let index = 1; index <= 12; index += 1) {
      await app.emit({ kind: 'item', title: `${index} ${'long title '.repeat(20)}`, index, total: 12 });
      if (index === 2 || index === 12) expect(await tallestScrollbar('#playlist-items')).toBe(0);
      await app.emit({ kind: 'itemDone', path: `/a/${index}.mp4` });
    }
    const scrolls = await page.locator('#playlist-items').evaluate((node) => node.scrollHeight > node.clientHeight);
    expect(scrolls).toBe(true);
  });
}

const luminance = ([r, g, b]) =>
  [r, g, b]
    .map((channel) => channel / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);

const contrast = (a, b) => {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

for (const { value } of THEMES) {
  test(`${value} keeps text readable`, async ({ page }) => {
    await openApp(page, { storage: { appTheme: value } });
    const colors = await page.evaluate(() => {
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (...layers) => {
        for (const layer of layers) {
          canvas.fillStyle = layer;
          canvas.fillRect(0, 0, 1, 1);
        }
        return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const probe = document.createElement('i');
      document.body.append(probe);
      const resolve = (expression) => {
        probe.style.color = expression;
        return getComputedStyle(probe).color;
      };
      const card = [resolve('var(--bg-color)'), resolve('var(--glass-bg)'), resolve('var(--surface)')];
      return {
        background: rgb(...card),
        muted: rgb(...card, resolve('var(--muted)')),
        success: rgb(resolve('var(--success)')),
        danger: rgb(resolve('var(--danger)')),
        primary: rgb(resolve('var(--primary)')),
        button: rgb(resolve('var(--btn-text)')),
      };
    });
    for (const key of ['muted', 'success', 'danger']) {
      expect(contrast(colors[key], colors.background), key).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colors.button, colors.primary), 'button').toBeGreaterThanOrEqual(4.5);
  });
}
