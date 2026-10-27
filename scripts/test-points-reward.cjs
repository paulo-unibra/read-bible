const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, requires = {}) {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('exports', 'require', 'module', output)(module.exports, name => requires[name], module);
  return module.exports;
}
const { getScoreGain, describeReasons, describePoints } = load('utils/pointsReward.ts');
const score = (changes = {}) => ({ month: '2026-10', points: 10, readingDays: [], quizDays: [], readToday: false, quizToday: false, ...changes });

test('no celebration without a previous score, on month change or without gain', () => {
  assert.equal(getScoreGain(null, score()), null);
  assert.equal(getScoreGain(undefined, score()), null);
  assert.equal(getScoreGain(score({ month: '2026-09', points: 1 }), score()), null);
  assert.equal(getScoreGain(score(), score()), null);
  assert.equal(getScoreGain(score({ points: 12 }), score()), null);
});
test('reading gain is explained by the new reading day', () => {
  assert.deepEqual(getScoreGain(score(), score({ points: 16, readingDays: ['2026-10-27'] })), { points: 6, reasons: ['reading'] });
});
test('quiz gain is explained by the new quiz day', () => {
  assert.deepEqual(getScoreGain(score(), score({ points: 12, quizDays: ['2026-10-27'] })), { points: 2, reasons: ['quiz'] });
});
test('reading and quiz together', () => {
  assert.deepEqual(getScoreGain(score(), score({ points: 18, readingDays: ['2026-10-27'], quizDays: ['2026-10-27'] })), { points: 8, reasons: ['reading', 'quiz'] });
});
test('points without a new day are a bonus (plan or invite)', () => {
  assert.deepEqual(getScoreGain(score(), score({ points: 20 })), { points: 10, reasons: ['bonus'] });
  assert.deepEqual(getScoreGain(score(), score({ points: 26, readingDays: ['2026-10-27'] })), { points: 16, reasons: ['reading', 'bonus'] });
});
test('labels', () => {
  assert.equal(describeReasons(['reading', 'quiz']), 'Leitura do dia · Questionário');
  assert.equal(describePoints(1), '1 ponto');
  assert.equal(describePoints(6), '6 pontos');
});
test('store shows rewards one at a time, in order', () => {
  const { pointsRewardStore: store } = load('services/PointsReward.ts');
  let events = 0;
  store.subscribe(() => events++);
  store.push({ points: 0, reasons: ['bonus'] });
  assert.equal(store.current(), null);
  store.push({ points: 6, reasons: ['reading'] });
  store.push({ points: 2, reasons: ['quiz'] });
  const first = store.current();
  assert.equal(first.points, 6);
  assert.equal(events, 1);
  store.finish(999);
  assert.equal(store.current().id, first.id);
  store.finish(first.id);
  assert.equal(store.current().points, 2);
  store.finish(store.current().id);
  assert.equal(store.current(), null);
  assert.equal(events, 3);
});
