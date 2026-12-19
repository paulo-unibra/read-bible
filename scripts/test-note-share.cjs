const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file) {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('exports', 'module', output)(module.exports, module);
  return module.exports;
}
const { SHARE_MESSAGE, PLAY_STORE_URL, APP_STORE_URL, cleanVerseText, noteReference } = load('utils/noteShare.ts');

test('a mensagem anuncia o app e leva as duas lojas', () => {
  assert.match(SHARE_MESSAGE, /^Baixe o app Bíblia em Foco e /);
  assert.ok(SHARE_MESSAGE.includes(PLAY_STORE_URL));
  assert.ok(SHARE_MESSAGE.includes(APP_STORE_URL));
  assert.equal(PLAY_STORE_URL, 'https://play.google.com/store/apps/details?id=com.readbible.app');
  assert.equal(APP_STORE_URL, 'https://apps.apple.com/app/id6758371735');
});

test('o texto do versículo perde os marcadores do leitor', () => {
  assert.equal(cleanVerseText('1 - No princípio ✚ criou Deus ℕ os céus , e a terra .'), '1 - No princípio criou Deus os céus, e a terra.');
  assert.equal(cleanVerseText(null), '');
});

test('a referência existe só em notas de versículo', () => {
  assert.equal(noteReference({ bookName: 'Gênesis', chapterNumber: 1, verseNumbers: [1, 2] }), 'Gênesis 1:1, 2');
  assert.equal(noteReference({ bookName: 'Salmos', chapterNumber: 23, verseNumbers: [] }), 'Salmos 23');
  assert.equal(noteReference({ bookName: null, chapterNumber: null, verseNumbers: [] }), null);
});
