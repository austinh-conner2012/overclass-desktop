// Build against a specific production game output. No Steam credentials,
// developer App IDs or debug hooks go into the depot.
const fs = require('node:fs');
const path = require('node:path');
const { build, Platform, Arch } = require('electron-builder');
const args = process.argv.slice(2), preview = args.includes('--preview');
const appId = preview ? null : Number(process.env.STEAM_APP_ID);
if (!preview && (!Number.isSafeInteger(appId) || appId <= 0 || appId > 4294967295 || appId === 480))
  throw Error('Supply Crown of Seams STEAM_APP_ID or use --preview to test offline.');
const root = path.resolve(process.env.CROWN_GAME || '../xgames/public/crown-of-seams');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'version.json')));
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (!/^game\.[a-f0-9]{10}\.js$/.test(manifest.script) || !html.includes(manifest.script)) throw Error('Build the production game first');
const { createHash } = require('node:crypto');
const digest = createHash('sha256').update(fs.readFileSync(path.join(root, manifest.script))).digest('hex');
if (!manifest.script.includes(digest.slice(0,10))) throw Error('Game hash mismatch');
const stamp = path.resolve('build/edition.json');
fs.writeFileSync(stamp, JSON.stringify({appId, preview, version:manifest.version}));
const platform = args.includes('--win') ? Platform.WINDOWS : args.includes('--linux') ? Platform.LINUX : Platform.current();
const binaries = platform === Platform.WINDOWS ? 'win64' : platform === Platform.LINUX ? 'linux64' : 'osx';
const output = 'dist/' + (preview ? 'preview' : 'steam');
build({ targets:platform.createTarget('dir', platform === Platform.MAC ? Arch[process.arch] : Arch.x64), publish:'never', config:{
  extends:null, appId:'com.xgameshq.crown.' + (preview ? 'preview' : 'steam'),
  productName:'Crown of Seams', directories:{ output },
  files:['main.js','migrate.js','preload.js','updater.js','steam.js','offline.html','icon.png'],
  extraResources:[
    ...preview ? [] : [{from:'node_modules/steamworks.js', to:'steamworks.js', filter:['index.js','package.json','LICENSE','dist/' + binaries + '/**/*']}],
    {from:root,to:'game'}, {from:stamp,to:'edition.json'}],
  npmRebuild:false, asarUnpack:['node_modules/steamworks.js/dist/**'],
  afterSign:'build/adhoc-sign.js', linux:{executableName:'crown-of-seams'}, win:{icon:'build/icon.png'}, mac:{icon:'build/icon-mac.png'},
}}).catch(e=>{ console.error(e.message); process.exitCode=1; });
