export const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'it', label: 'Italiano' },
  { value: 'pt', label: 'Português' },
  { value: 'pl', label: 'Polski' },
  { value: 'zh', label: '中文' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
];

export const THEMES = [
  { value: 'theme-orchid-plum', label: 'Orchid & Plum', group: 'darkThemes', colors: ['#2e0f35', '#e46cff'] },
  { value: 'theme-neon-violet', label: 'Neon & Violet', group: 'darkThemes', colors: ['#2d1b69', '#c8ff3d'] },
  { value: 'theme-mint-graphite', label: 'Mint & Graphite', group: 'darkThemes', colors: ['#25272c', '#b8f7e4'] },
  { value: 'theme-lime-olive', label: 'Lime & Olive', group: 'darkThemes', colors: ['#2f3a1d', '#cfff74'] },
  { value: 'theme-indigo-lilac', label: 'Indigo & Lilac', group: 'lightThemes', colors: ['#e8deff', '#5b3df5'] },
  { value: 'theme-orange-vanilla', label: 'Orange & Vanilla', group: 'lightThemes', colors: ['#fff4d6', '#fc6c26'] },
];

export const QUALITIES = {
  video: [
    { value: 'best', labelKey: 'qBest' },
    { value: '1080p', label: '1080p' },
    { value: '720p', label: '720p' },
    { value: '480p', label: '480p' },
  ],
  audio: [
    { value: 'best', labelKey: 'qBest', hint: '~245 kbps' },
    { value: 'high', labelKey: 'qHigh', hint: '~190 kbps' },
    { value: 'medium', labelKey: 'qMedium', hint: '~130 kbps' },
    { value: 'low', labelKey: 'qLow', hint: '~65 kbps' },
  ],
};

export const pick = (options, value) =>
  options.some((option) => option.value === value) ? value : options[0].value;

export const detectLanguage = (preferred) =>
  preferred
    .map((tag) => tag.slice(0, 2).toLowerCase())
    .find((code) => LANGUAGES.some(({ value }) => value === code)) ?? 'en';
