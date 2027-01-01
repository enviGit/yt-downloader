const parse = (version) => {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version ?? '');
  return match && match.slice(1).map(Number);
};

export const isNewer = (candidate, current) => {
  const next = parse(candidate);
  const installed = parse(current);
  if (!next || !installed) return false;
  const index = next.findIndex((part, i) => part !== installed[i]);
  return index !== -1 && next[index] > installed[index];
};
