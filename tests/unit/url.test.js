import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifyLink, LinkKind } from '../../src/js/url.js';

const ID = 'aqz-KE-bpKQ';
const cases = {
  [LinkKind.VIDEO]: [
    `https://www.youtube.com/watch?v=${ID}`,
    `youtube.com/watch?v=${ID}&t=42s`,
    `  https://youtu.be/${ID}?si=token  `,
    `https://m.youtube.com/watch?app=desktop&v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=${ID}&list=`,
    'https://www.youtube.com/clip/UgkxAbc_123-x',
  ],
  [LinkKind.MIXED]: [
    `https://www.youtube.com/watch?v=${ID}&list=PLabc&index=3`,
    `https://youtu.be/${ID}?list=RD${ID}`,
  ],
  [LinkKind.PLAYLIST]: [
    'https://www.youtube.com/playlist?list=PLabc',
    'https://music.youtube.com/playlist?list=OLAK5uy_abc',
    'https://music.youtube.com/browse/MPREb_abc',
    'https://www.youtube.com/@blender',
    'https://www.youtube.com/@blender/videos',
    'https://www.youtube.com/channel/UCabc',
  ],
  [LinkKind.INVALID]: [
    '',
    '   ',
    'not a link',
    'https://www.youtube.com',
    'https://www.youtube.com/',
    'https://www.youtube.com/feed/subscriptions',
    'https://www.youtube.com/results?search_query=x',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=short',
    'https://youtu.be/',
    `https://youtu.be/${ID} https://youtu.be/${ID}`,
    `https://youtube.com.evil.test/watch?v=${ID}`,
    `https://notyoutube.com/watch?v=${ID}`,
    `https://youtube.com@evil.test/watch?v=${ID}`,
    `https://youtube.com:8080/watch?v=${ID}`,
    `ftp://youtube.com/watch?v=${ID}`,
    'javascript:alert(1)',
    '--exec=calc.exe',
    'https://vimeo.com/76979871',
  ],
};

for (const [kind, links] of Object.entries(cases)) {
  for (const link of links) {
    test(`${kind}: ${JSON.stringify(link)}`, () => assert.equal(classifyLink(link), kind));
  }
}
