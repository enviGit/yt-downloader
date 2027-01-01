const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'www.youtube-nocookie.com',
]);

const VIDEO_ID = /^[\w-]{11}$/;
const VIDEO_PATH = /^\/(?:shorts|live|embed|v)\/([^/]+)\/?$/;
const CLIP_PATH = /^\/clip\/[\w-]+\/?$/;
const COLLECTION_PATH = /^\/(?:@[^/]+|(?:channel|c|user|browse)\/[^/]+)(?:\/[\w-]+)?\/?$/;

export const LinkKind = Object.freeze({
  INVALID: 'invalid',
  VIDEO: 'video',
  MIXED: 'mixed',
  PLAYLIST: 'playlist',
});

const parse = (input) => {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    return new URL(text.includes('://') ? text : `https://${text}`);
  } catch {
    return null;
  }
};

const videoId = ({ hostname, pathname, searchParams }) => {
  if (hostname.endsWith('youtu.be')) return pathname.slice(1).replace(/\/$/, '');
  if (/^\/watch\/?$/.test(pathname)) return searchParams.get('v') ?? '';
  return pathname.match(VIDEO_PATH)?.[1] ?? '';
};

export const classifyLink = (input) => {
  const url = parse(input);
  if (!url || !/^https?:$/.test(url.protocol) || !HOSTS.has(url.hostname) || url.port || url.username) {
    return LinkKind.INVALID;
  }

  const hasList = Boolean(url.searchParams.get('list'));
  if (VIDEO_ID.test(videoId(url))) return hasList ? LinkKind.MIXED : LinkKind.VIDEO;
  if (CLIP_PATH.test(url.pathname)) return LinkKind.VIDEO;
  if (url.hostname.endsWith('youtu.be')) return LinkKind.INVALID;
  if (hasList && /^\/(?:playlist|watch)\/?$/.test(url.pathname)) return LinkKind.PLAYLIST;
  return COLLECTION_PATH.test(url.pathname) ? LinkKind.PLAYLIST : LinkKind.INVALID;
};
