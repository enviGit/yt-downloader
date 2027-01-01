const UNITS = ['B', 'KB', 'MB', 'GB'];

export const formatSpeed = (bytesPerSecond) => {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '';
  const exponent = Math.min(
    Math.max(Math.floor(Math.log(bytesPerSecond) / Math.log(1024)), 0),
    UNITS.length - 1,
  );
  const value = bytesPerSecond / 1024 ** exponent;
  return `${value.toFixed(exponent > 1 ? 1 : 0)} ${UNITS[exponent]}/s`;
};

export const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.round(seconds);
  const parts = [Math.floor(total / 60) % 60, total % 60];
  const hours = Math.floor(total / 3600);
  if (hours) parts.unshift(hours);
  return parts.map((part, i) => (i || !hours ? String(part).padStart(2, '0') : part)).join(':');
};

export const fileName = (path) => path.split(/[\\/]/).pop();

export const interpolate = (template, params = {}) =>
  template.replace(/\{(\w+)\}/g, (placeholder, key) => params[key] ?? placeholder);
