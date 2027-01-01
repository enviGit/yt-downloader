import { translations } from './i18n.js';
import { detectLanguage, LANGUAGES, pick, QUALITIES, THEMES } from './js/catalog.js';
import { fileName, formatDuration, formatSpeed, interpolate } from './js/format.js';
import { Select } from './js/select.js';
import { classifyLink, LinkKind } from './js/url.js';
import { isNewer } from './js/version.js';

const { Channel, convertFileSrc, invoke } = window.__TAURI__.core;
const { getVersion } = window.__TAURI__.app;
const { open: openDialog } = window.__TAURI__.dialog;
const { openUrl, revealItemInDir } = window.__TAURI__.opener;

const RELEASES_URL = 'https://github.com/enviGit/yt-downloader/releases/latest';
const RELEASES_API = 'https://api.github.com/repos/enviGit/yt-downloader/releases/latest';

const ERROR_KEYS = {
  invalidUrl: 'invalidUrl',
  folderMissing: 'folderMissingError',
  cancelled: 'cancelled',
};

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(
  [
    'main-title', 'download-form', 'url-input', 'url-hint', 'submit-btn', 'cancel-btn', 'options', 'scope',
    'folder-btn', 'folder-path', 'folder-reset', 'activity', 'item-title', 'item-position', 'progress',
    'progress-stage', 'progress-speed', 'progress-eta', 'progress-percent', 'status', 'status-message',
    'status-details', 'status-log', 'playlist', 'playlist-items', 'preview', 'preview-name', 'reveal-btn',
    'video-player', 'audio-player', 'app-version', 'update-status', 'update-btn',
  ].map((id) => [id.replace(/-(\w)/g, (_, letter) => letter.toUpperCase()), $(id)]),
);

const state = {
  language: pick(LANGUAGES, localStorage.getItem('appLang') ?? detectLanguage(navigator.languages)),
  theme: pick(THEMES, localStorage.getItem('appTheme')),
  format: localStorage.getItem('appFormat') === 'audio' ? 'audio' : 'video',
  quality: { video: 'best', audio: 'best' },
  directory: localStorage.getItem('appDownloadPath') || null,
  running: false,
  cancelling: false,
  status: null,
  update: null,
  item: null,
  stage: 'connecting',
  progress: null,
  row: null,
  previewPath: null,
};

const t = (key, params) =>
  interpolate(translations[state.language][key] ?? translations.en[key] ?? key, params);

const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
};

const element = (tag, className, text = '') => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};

const checkedValue = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

const errorKey = (code) =>
  ERROR_KEYS[code] ?? `err${code.charAt(0).toUpperCase()}${code.slice(1)}`;

const toError = (error) =>
  typeof error?.code === 'string' ? error : { code: 'unknown', detail: String(error) };

const languageSelect = new Select($('language-select'), {
  render: ({ value, label }) => [element('span', `flag-icon flag-${value}`), label],
  onChange: (language) => {
    state.language = language;
    localStorage.setItem('appLang', language);
    renderText();
  },
});

const themeSelect = new Select($('theme-select'), {
  render: ({ label, colors: [background, primary] }) => {
    const swatch = element('span', 'swatch');
    swatch.style.background = `linear-gradient(135deg, ${background} 50%, ${primary} 50%)`;
    return [swatch, label];
  },
  onChange: (theme) => {
    state.theme = theme;
    localStorage.setItem('appTheme', theme);
    document.documentElement.className = theme;
  },
});

const qualitySelect = new Select($('quality-select'), {
  render: ({ label, labelKey, hint }) => [
    labelKey ? t(labelKey) : label,
    ...(hint ? [element('span', 'option-hint', hint)] : []),
  ],
  onChange: (quality) => {
    state.quality[state.format] = quality;
  },
});

function renderText() {
  document.documentElement.lang = state.language;
  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of document.querySelectorAll('[data-i18n-title]')) {
    node.title = t(node.dataset.i18nTitle);
  }
  ui.urlInput.placeholder = t('placeholder');
  ui.urlInput.setAttribute('aria-label', t('placeholder'));
  languageSelect.update(LANGUAGES, state.language);
  themeSelect.update(THEMES, state.theme, t);
  renderFormat();
  renderFolder();
  renderStatus();
  renderActivity();
  renderUpdate();
}

function renderFormat() {
  ui.mainTitle.textContent = t(state.format === 'audio' ? 'titleAudio' : 'titleVideo');
  qualitySelect.update(QUALITIES[state.format], state.quality[state.format]);
}

function renderFolder() {
  ui.folderPath.textContent = state.directory ?? t('defaultFolder');
  ui.folderBtn.title = state.directory ?? t('chooseFolder');
  ui.folderReset.hidden = !state.directory;
}

function renderStatus() {
  ui.status.hidden = !state.status;
  if (!state.status) return;
  const { tone, key, params, detail } = state.status;
  ui.status.dataset.tone = tone;
  ui.statusMessage.textContent = t(key, params);
  ui.statusDetails.hidden = !detail;
  ui.statusLog.textContent = detail ?? '';
}

function renderActivity() {
  ui.activity.hidden = !state.running;
  ui.cancelBtn.disabled = state.cancelling;
  ui.cancelBtn.textContent = t(state.cancelling ? 'cancelling' : 'cancel');
  if (!state.running) return;

  const { item, progress, stage } = state;
  const isMeasured = stage === 'downloadingNow' && progress !== null;
  ui.itemTitle.textContent = item?.title || t('downloading');
  ui.itemPosition.textContent = item?.total > 1 ? t('itemOf', { index: item.index, total: item.total }) : '';
  ui.progressStage.textContent = t(stage);
  ui.progressSpeed.textContent = isMeasured ? formatSpeed(progress.speed) : '';
  ui.progressEta.textContent =
    isMeasured && progress.eta ? t('timeLeft', { time: formatDuration(progress.eta) }) : '';
  ui.progressPercent.textContent = isMeasured ? `${Math.floor(progress.percent)}%` : '';
  ui.progress.classList.toggle('indeterminate', !isMeasured);
  if (isMeasured) {
    ui.progress.style.setProperty('--value', progress.percent);
    ui.progress.setAttribute('aria-valuenow', String(Math.floor(progress.percent)));
  } else {
    ui.progress.removeAttribute('aria-valuenow');
  }
}

let frame = 0;
function scheduleActivity() {
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    renderActivity();
  });
}

function renderUpdate() {
  ui.updateStatus.replaceChildren();
  if (!state.update) return;
  const { key, version } = state.update;
  ui.updateStatus.append(t(key));
  if (version) {
    const link = element('button', 'text-btn', version);
    link.type = 'button';
    link.addEventListener('click', () => openUrl(RELEASES_URL));
    ui.updateStatus.append(link);
  }
}

function setStatus(status) {
  state.status = status;
  renderStatus();
}

function setDirectory(directory) {
  state.directory = directory;
  if (directory) localStorage.setItem('appDownloadPath', directory);
  else localStorage.removeItem('appDownloadPath');
  renderFolder();
}

function renderLink() {
  const kind = classifyLink(ui.urlInput.value);
  const isInvalid = kind === LinkKind.INVALID && ui.urlInput.value.trim() !== '';
  ui.submitBtn.disabled = kind === LinkKind.INVALID;
  ui.scope.hidden = kind !== LinkKind.MIXED;
  ui.urlHint.hidden = !isInvalid;
  ui.urlInput.setAttribute('aria-invalid', String(isInvalid));
  ui.urlInput.parentElement.classList.toggle('invalid', isInvalid);
}

function setRowState(row, rowState) {
  row.dataset.state = rowState;
  row.lastElementChild.replaceWith(
    rowState === 'active' ? element('span', 'spinner') : icon(rowState === 'done' ? 'check' : 'cross'),
  );
}

function addRow(position, title, rowState) {
  const row = document.createElement('li');
  row.append(element('span', 'position', position), element('span', 'title', title), element('span', ''));
  setRowState(row, rowState);
  ui.playlistItems.append(row);
  ui.playlistItems.scrollTop = ui.playlistItems.scrollHeight;
  return row;
}

const eventHandlers = {
  item({ title, index, total }) {
    state.item = { title, index, total };
    state.stage = 'downloadingNow';
    state.progress = null;
    state.row = addRow(index ?? '', title, 'active');
    if (total > 1) ui.playlist.hidden = false;
  },
  progress({ percent, speed, eta }) {
    state.stage = 'downloadingNow';
    state.progress = { percent, speed, eta };
  },
  processing({ stage }) {
    state.stage = stage === 'merging' ? 'mergingVideo' : 'extractingAudio';
  },
  itemDone() {
    if (state.row) setRowState(state.row, 'done');
    state.row = null;
  },
  itemFailed({ error }) {
    const row = state.row ?? addRow('', t(errorKey(error.code)), 'failed');
    setRowState(row, 'failed');
    row.title = error.detail;
    state.row = null;
  },
};

function resetPreview() {
  state.previewPath = null;
  ui.preview.hidden = true;
  for (const player of [ui.videoPlayer, ui.audioPlayer]) {
    player.pause();
    player.hidden = true;
    player.removeAttribute('src');
    player.load();
  }
}

function showPreview(path, format) {
  const player = format === 'audio' ? ui.audioPlayer : ui.videoPlayer;
  state.previewPath = path;
  ui.previewName.textContent = fileName(path);
  ui.previewName.title = path;
  ui.preview.hidden = false;
  player.hidden = false;
  player.src = `${convertFileSrc(path)}?t=${Date.now()}`;
}

async function verifyPreview() {
  const path = state.previewPath;
  if (!path || (await invoke('file_exists', { path })) || path !== state.previewPath) return;
  resetPreview();
  setStatus({ tone: 'error', key: 'fileMissing' });
}

async function onPlayerError({ currentTarget: player }) {
  if (!player.getAttribute('src')) return;
  await verifyPreview();
  if (!state.previewPath || !player.getAttribute('src')) return;
  player.hidden = true;
  setStatus({ tone: 'info', key: 'previewUnsupported' });
}

function setRunning(running) {
  state.running = running;
  state.cancelling = false;
  ui.options.disabled = running;
  ui.urlInput.readOnly = running;
  ui.submitBtn.hidden = running;
  ui.cancelBtn.hidden = !running;
  renderActivity();
}

function summarize({ files, failed }) {
  if (failed > 0) {
    return { tone: 'info', key: 'playlistPartial', params: { done: files.length, failed } };
  }
  return { tone: 'success', key: files.length > 1 ? 'playlistDone' : 'downloadComplete' };
}

async function startDownload() {
  const kind = classifyLink(ui.urlInput.value);
  if (state.running || kind === LinkKind.INVALID) return;

  const { format } = state;
  Object.assign(state, { item: null, progress: null, row: null, stage: 'connecting' });
  resetPreview();
  setStatus(null);
  ui.playlist.hidden = true;
  ui.playlistItems.replaceChildren();
  setRunning(true);

  const onEvent = new Channel();
  onEvent.onmessage = (event) => {
    eventHandlers[event.kind]?.(event);
    scheduleActivity();
  };

  try {
    const summary = await invoke('start_download', {
      request: {
        url: ui.urlInput.value.trim(),
        format,
        quality: state.quality[format],
        playlist: kind === LinkKind.PLAYLIST || (kind === LinkKind.MIXED && checkedValue('scope') === 'playlist'),
        directory: state.directory,
      },
      onEvent,
    });
    setStatus(summarize(summary));
    showPreview(summary.files.at(-1), format);
  } catch (reason) {
    const error = toError(reason);
    if (error.code === 'folderMissing') setDirectory(null);
    if (state.row) setRowState(state.row, 'failed');
    setStatus({
      tone: error.code === 'cancelled' ? 'info' : 'error',
      key: errorKey(error.code),
      detail: error.detail,
    });
  } finally {
    setRunning(false);
  }
}

async function chooseFolder() {
  const selected = await openDialog({
    directory: true,
    multiple: false,
    defaultPath: state.directory ?? undefined,
    title: t('chooseFolder'),
  });
  if (selected) setDirectory(selected);
}

async function checkForUpdates() {
  ui.updateBtn.disabled = true;
  state.update = { key: 'checkingUpdates' };
  renderUpdate();
  try {
    const response = await fetch(RELEASES_API, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { tag_name: version } = await response.json();
    state.update = isNewer(version, await getVersion())
      ? { key: 'updateAvailable', version }
      : { key: 'upToDate' };
  } catch {
    state.update = { key: 'updateError' };
  }
  ui.updateBtn.disabled = false;
  renderUpdate();
}

ui.downloadForm.addEventListener('submit', (event) => {
  event.preventDefault();
  startDownload();
});
ui.cancelBtn.addEventListener('click', () => {
  state.cancelling = true;
  renderActivity();
  invoke('cancel_download');
});
ui.urlInput.addEventListener('input', renderLink);
ui.folderBtn.addEventListener('click', chooseFolder);
ui.folderReset.addEventListener('click', () => setDirectory(null));
ui.revealBtn.addEventListener('click', () =>
  revealItemInDir(state.previewPath).catch(() => setStatus({ tone: 'error', key: 'fileMissing' })),
);
ui.updateBtn.addEventListener('click', checkForUpdates);
window.addEventListener('focus', verifyPreview);
for (const player of [ui.videoPlayer, ui.audioPlayer]) {
  player.addEventListener('error', onPlayerError);
}
for (const input of document.querySelectorAll('input[name="format"]')) {
  input.checked = input.value === state.format;
  input.addEventListener('change', () => {
    state.format = input.value;
    localStorage.setItem('appFormat', state.format);
    renderFormat();
  });
}

document.documentElement.className = state.theme;
renderText();
renderLink();
getVersion().then((version) => {
  ui.appVersion.textContent = `v${version}`;
});
if (state.directory) {
  invoke('directory_exists', { path: state.directory }).then((exists) => {
    if (!exists) setDirectory(null);
  });
}
