const assert = require('node:assert/strict');
const test = require('node:test');
const { GAME, SITE, destination } = require('./navigation');
const config = require('./package.json');
const crown = require('../package.json');
test('the arena has its own installer, profile and app identity', () => {
  assert.notEqual(config.name, crown.name);
  assert.notEqual(config.productName, crown.productName);
  assert.notEqual(config.build.appId, crown.build.appId);
  assert.equal(config.build.publish, null);
  assert.equal(config.build.mac.artifactName, 'Overclass-Arena-mac.dmg');
  assert.equal(config.build.nsis.artifactName, 'Overclass-Arena-Setup.exe');
  const main = require('node:fs').readFileSync('main.js', 'utf8');
  assert.match(main, /app.setPath\('userData', path.join\(app.getPath\('appData'\), 'Overclass Arena'\)\)/);
  assert.doesNotMatch(main, /require\(['"].*updater/);
});
test('only Overclass and its account page run inside the app', () => {
  assert.equal(GAME, 'https://overclasshq.com/portal-arena');
  for (const url of [GAME, SITE+'/login?next=%2Fportal-arena']) assert.equal(destination(url), 'game');
  for (const url of [SITE+'/crown-of-seams', SITE+'/download', 'https://github.com/']) assert.equal(destination(url), 'browser');
  for (const url of ['http://overclasshq.com/', 'data:text/html,hi', 'file:///test']) assert.equal(destination(url), 'deny');
});
