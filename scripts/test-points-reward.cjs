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
const { getRankAdvance, describeRankAdvance } = load('utils/rankAdvance.ts');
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

test('sharing a note earns three points with its own label', () => {
  assert.deepEqual(getScoreGain(score(), score({ points: 13, noteSharePoints: 3 })), { points: 3, reasons: ['note_share'] });
  assert.equal(describeReasons(['note_share']), 'Compartilhamento');
});

test('a comment earns one and a half points and shows the localized value', () => {
  assert.deepEqual(getScoreGain(score(), score({ points: 11.5, noteCommentPoints: 1.5 })), { points: 1.5, reasons: ['note_comment'] });
  assert.equal(describePoints(1.5), '1,5 pontos');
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

test('store counts only accepted rewards', () => {
  const { pointsRewardStore: store } = load('services/PointsReward.ts');
  store.push({ points: 0, reasons: ['bonus'] });
  assert.equal(store.count(), 0);
  store.push({ points: 6, reasons: ['reading'] });
  store.push({ points: 2, reasons: ['quiz'] });
  assert.equal(store.count(), 2);
});
test('rank celebration reports a real climb and ignores initial, repeated, and reset positions', () => {
  const previous = score({ position: 12 });
  const current = score({ position: 8, points: 16 });
  const advance = getRankAdvance(previous, current);
  assert.deepEqual(advance, { from: 12, to: 8 });
  assert.equal(describeRankAdvance(advance), 'Você avançou 4 posições');
  assert.equal(describeRankAdvance({ from: 2, to: 1 }), 'Você avançou 1 posição');
  assert.equal(getRankAdvance(undefined, current), null);
  assert.equal(getRankAdvance(score({ position: null }), current), null);
  assert.equal(getRankAdvance(current, current), null);
  assert.equal(getRankAdvance(previous, score({ position: 12, points: 16 })), null);
  assert.equal(getRankAdvance(previous, score({ position: 13, points: 16 })), null);
  assert.equal(getRankAdvance(previous, score({ position: 8 })), null);
  assert.equal(getRankAdvance(previous, { ...current, month: '2026-11' }), null);
});
test('rank celebration follows the points celebration without changing the points counter', () => {
  const { pointsRewardStore: store } = load('services/PointsReward.ts');
  store.push({ points: 6, reasons: ['reading'] });
  store.pushRank({ from: 4, to: 1, userId: 1, seed: 42, catalogVersion: 2 });
  assert.equal(store.current().kind, 'points');
  assert.equal(store.count(), 1);
  store.finish(store.current().id);
  assert.equal(store.current().kind, 'rank');
  assert.equal(store.current().to, 1);
  store.finish(store.current().id);
  assert.equal(store.current(), null);
});
test('marking a reading plays the tap only when it earned no points', async () => {
  const { pointsRewardStore: store } = load('services/PointsReward.ts');
  let taps = 0;
  let syncs = 0;
  let award = 0;
  const sync = async () => { syncs++; if (award) store.push({ points: award, reasons: ['reading'] }); };
  const { readingMarkedFeedback } = load('services/ReadingMarked.ts', {
    './PointsReward': { pointsRewardStore: store },
    './PointsSound': { playReadingMarkedSound: () => { taps++; } },
    './TamagoshiService': { __esModule: true, default: { sync } },
  });
  let baseline = readingMarkedFeedback.begin();
  await readingMarkedFeedback.finish(1, baseline);
  assert.deepEqual([syncs, taps], [1, 1], 'no points: tap');
  award = 6;
  baseline = readingMarkedFeedback.begin();
  await readingMarkedFeedback.finish(1, baseline);
  assert.deepEqual([syncs, taps], [2, 1], 'points: points effect instead of the tap');
  award = 0;
  baseline = readingMarkedFeedback.begin();
  await readingMarkedFeedback.finish(null, baseline);
  assert.deepEqual([syncs, taps], [2, 2], 'signed out: tap without syncing');
  baseline = readingMarkedFeedback.begin();
  store.push({ points: 6, reasons: ['reading'] });
  await readingMarkedFeedback.finish(null, baseline);
  assert.equal(taps, 2, 'points that arrived meanwhile also suppress the tap');
});
