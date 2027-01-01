const assert = require('node:assert/strict');
const test = require('node:test');
const { GAME, SITE, destination } = require('./navigation');
const config = require('./package.json');
const crown = require('../package.json');
test('the offline logo, window and both installer icons ship with the app', () => {
  const read = require('node:fs').readFileSync;
  const { files, mac, win } = config.build;
  for (const name of ['icon.png', 'overclass.svg']) assert.ok(files.includes(name));
  assert.match(read('offline.html', 'utf8'), /src="overclass.svg" alt="Overclass"/);
  assert.equal(read('overclass.svg', 'utf8').match(/id="ability-/g).length, 3);
  for (const [file, size] of [[mac.icon, 1024], ['icon.png', 512]]) {
    const png = read(file);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const ico = read(win.icon);
  assert.equal(ico.readUInt16LE(2), 1);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i] || 256);
  for (const size of [16, 32, 48, 256]) assert.ok(sizes.includes(size));
});
test('the app and its Windows shortcuts are named Overclass', () => {
  assert.equal(config.productName, 'Overclass');
  assert.equal(config.build.nsis.shortcutName, config.productName);
});
test('the arena has its own installer, profile and app identity', () => {
  assert.notEqual(config.name, crown.name);
  assert.notEqual(config.productName, crown.productName);
  assert.notEqual(config.build.appId, crown.build.appId);
  assert.equal(config.build.publish, null);
  assert.equal(config.build.mac.artifactName, 'Overclass-Arena-mac.dmg');
  assert.equal(config.build.nsis.artifactName, 'Overclass-Arena-Setup.exe');
  const main = require('node:fs').readFileSync('main.js', 'utf8');
  assert.match(main, /app.setPath\('userData', path.join\(app.getPath\('appData'\), 'Overclass Arena'\)\)/);
  const installer = require('node:fs').readFileSync('build/installer.nsh', 'utf8');
  assert.match(installer, /^!define \/redef APP_PRODUCT_FILENAME "Overclass Arena"$/m);
  assert.doesNotMatch(main, /require\(['"].*updater/);
});
test('only Overclass and its account page run inside the app', () => {
  assert.equal(GAME, 'https://overclasshq.com/portal-arena');
  for (const url of [GAME, SITE+'/login?next=%2Fportal-arena']) assert.equal(destination(url), 'game');
  for (const url of [SITE+'/crown-of-seams', SITE+'/download', 'https://github.com/']) assert.equal(destination(url), 'browser');
  for (const url of ['http://overclasshq.com/', 'data:text/html,hi', 'file:///test']) assert.equal(destination(url), 'deny');
});
