const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const data = new Map();
const storage = { getItem: async key => data.get(key) ?? null, setItem: async (key, value) => data.set(key, value) };
function load(file, requires = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('exports', 'require', code)(exports, name => requires[name] ?? ({ __esModule: true, default: storage }));
  return exports;
}
test('sound effects are on by default and persist an explicit opt-out', async () => {
  const prefs = load('services/SoundEffectsSettings.ts').soundEffectsSettings;
  assert.equal(prefs.isEnabled(), true);
  assert.equal(await prefs.load(), true);
  let notified = 0;
  prefs.subscribe(() => notified++);
  await prefs.setEnabled(false);
  assert.equal(prefs.isEnabled(), false);
  assert.equal(notified, 1);
  assert.equal(await load('services/SoundEffectsSettings.ts').soundEffectsSettings.load(), false);
  await prefs.setEnabled(true);
  assert.equal(await load('services/SoundEffectsSettings.ts').soundEffectsSettings.load(), true);
});
test('a failed read keeps sound effects on', async () => {
  const broken = { getItem: async () => { throw new Error('storage'); }, setItem: async () => {} };
  const prefs = load('services/SoundEffectsSettings.ts', { '@react-native-async-storage/async-storage': { __esModule: true, default: broken } }).soundEffectsSettings;
  assert.equal(await prefs.load(), true);
});
test('sounds are not played while disabled', async () => {
  const created = [];
  const settings = load('services/SoundEffectsSettings.ts').soundEffectsSettings;
  const sound = load('services/PointsSound.ts', {
    'expo-audio': { createAudioPlayer: () => { const player = { addListener() {}, remove() {}, play() { created.push(1); } }; return player; } },
    'react-native': { AppState: { currentState: 'active' } },
    './SoundEffectsSettings': { soundEffectsSettings: settings },
  });
  await settings.setEnabled(false);
  assert.equal(sound.playPointsSound(), false);
  assert.equal(sound.playReadingMarkedSound(), false);
  assert.equal(created.length, 0);
  await settings.setEnabled(true);
  assert.equal(sound.playPointsSound(), true);
  assert.equal(created.length, 1);
});
