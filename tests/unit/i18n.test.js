import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { translations } from '../../src/i18n.js';
import { LANGUAGES, QUALITIES, THEMES } from '../../src/js/catalog.js';

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();

test('every listed language has a translation and a flag', async () => {
  const flags = await read('src/flags.css');
  assert.deepEqual(LANGUAGES.map(({ value }) => value).sort(), Object.keys(translations).sort());
  for (const { value } of LANGUAGES) assert.match(flags, new RegExp(`\\.flag-${value} `));
});

for (const [language, dictionary] of Object.entries(translations)) {
  test(`${language} matches the English keys and placeholders`, () => {
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(translations.en).sort());
    for (const [key, text] of Object.entries(dictionary)) {
      assert.ok(text.trim(), key);
      assert.deepEqual(placeholders(text), placeholders(translations.en[key]), key);
    }
  });
}

test('every key referenced by the markup and catalog exists', async () => {
  const markup = await read('src/index.html');
  const keys = [
    ...[...markup.matchAll(/data-i18n(?:-title)?="(\w+)"/g)].map(([, key]) => key),
    ...THEMES.map(({ group }) => group),
    ...Object.values(QUALITIES).flat().flatMap(({ labelKey }) => labelKey ?? []),
  ];
  for (const key of keys) assert.ok(key in translations.en, key);
});

test('every backend error code has a message', async () => {
  const source = await read('src-tauri/src/downloader/error.rs');
  const [, body] = source.match(/pub enum ErrorCode \{([^}]+)\}/);
  const special = { InvalidUrl: 'invalidUrl', FolderMissing: 'folderMissingError', Cancelled: 'cancelled' };
  for (const code of body.match(/\w+/g)) {
    assert.ok((special[code] ?? `err${code}`) in translations.en, code);
  }
});

test('every theme in the catalog is defined in CSS', async () => {
  const css = await read('src/themes.css');
  for (const { value } of THEMES) assert.ok(css.includes(`.${value} {`), value);
});
