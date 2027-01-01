'use strict';
const SITE = 'https://overclasshq.com';
const GAME = SITE + '/portal-arena';
const localPages = new Set(['/portal-arena', '/portal-arena/', '/login']);
function destination(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return 'deny';
    if (url.origin === SITE && localPages.has(url.pathname)) return 'game';
    return 'browser';
  } catch { return 'deny'; }
}
module.exports = { SITE, GAME, destination };
