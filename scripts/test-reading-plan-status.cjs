const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
const source = readFileSync(require.resolve('../utils/readingPlanStatus.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const loaded = { exports: {} };
new Function('exports', compiled.outputText)(loaded.exports);
const { isReadingPlanLate, getReadingPlanLateDays } = loaded.exports;
const plan = { startDate: '2026-10-18T00:00:00Z', totalDays: 440, completedDays: 0 };

for (const [name, changes, days, now, expected] of [
  ['sem leituras após cinco dias', {}, [], new Date(2026, 9, 23), true],
  ['no dia da criação', {}, [], new Date(2026, 9, 18, 23, 59), false],
  ['na virada do dia seguinte', {}, [], new Date(2026, 9, 19), true],
  ['leituras anteriores concluídas', { completedDays: 5 }, [], new Date(2026, 9, 23), false],
  ['leitura adiantada', { completedDays: 8 }, [], new Date(2026, 9, 23), false],
  ['dia anterior parcialmente lido', { completedDays: 5 }, [{ dayNumber: 2, isCompleted: false }], new Date(2026, 9, 23), true],
  ['plano futuro', {}, [], new Date(2026, 9, 17), false],
  ['último dia pendente após término', { totalDays: 4, completedDays: 3 }, [], new Date(2026, 9, 23), true],
  ['plano concluído', { isCompleted: true }, [], new Date(2028, 0, 1), false],
]) {
  test(name, () => assert.equal(isReadingPlanLate({ ...plan, ...changes }, days, now), expected));
}

for (const [name, changes, days, now, expected] of [
  ['cinco dias vencidos sem leitura', {}, [], new Date(2026, 9, 23), 5],
  ['dia de criação ainda não venceu', {}, [], new Date(2026, 9, 18, 23, 59), 0],
  ['um dia vencido na virada', {}, [], new Date(2026, 9, 19), 1],
  ['duas leituras quitam dois dos cinco dias vencidos', { completedDays: 2 }, [], new Date(2026, 9, 23), 3],
  ['dias adiantados não apagam lacunas antigas', { completedDays: 5 }, [
    { dayNumber: 4, isCompleted: false }, { dayNumber: 5, isCompleted: false },
    { dayNumber: 6, isCompleted: true }, { dayNumber: 7, isCompleted: true },
  ], new Date(2026, 9, 23), 2],
  ['plano encerrado limita atraso a leituras pendentes', { totalDays: 4, completedDays: 3 }, [], new Date(2028, 0, 1), 1],
  ['plano futuro não tem dias vencidos', {}, [], new Date(2026, 9, 17), 0],
  ['plano concluído não tem atraso', { isCompleted: true }, [], new Date(2028, 0, 1), 0],
]) {
  test(name, () => assert.equal(getReadingPlanLateDays({ ...plan, ...changes }, days, now), expected));
}

const { getReadingStatus, getCurrentPlanDay } = loaded.exports;
const d1 = { dayNumber: 1, isCompleted: false };
const d2 = { dayNumber: 2, isCompleted: false };
for (const [name, changes, reading, now, expected] of [
  ['dia 1 é o dia da criação e começa pendente', {}, d1, new Date(2026, 9, 18, 23, 59), 'pending'],
  ['dia 1 lido: o cartão mostra o dia 2 e o plano está em dia', { completedDays: 1 }, d2, new Date(2026, 9, 18, 23, 59), 'onTime'],
  ['hoje é dia 2 e o dia 1 está pendente: atrasado', {}, d1, new Date(2026, 9, 19), 'late'],
  ['dia 1 lido, hoje é dia 2: o dia 2 está pendente', { completedDays: 1 }, d2, new Date(2026, 9, 19), 'pending'],
  ['dias 1 e 2 lidos adiantados, hoje é dia 1: em dia', { completedDays: 2 }, { dayNumber: 3, isCompleted: false }, new Date(2026, 9, 18), 'onTime'],
  ['atraso tem precedência sobre concluída', {}, { dayNumber: 1, isCompleted: true }, new Date(2026, 9, 23), 'late'],
  ['plano que ainda não começou: em dia', {}, d1, new Date(2026, 9, 17), 'onTime'],
]) {
  test(`status do card: ${name}`, () => assert.equal(getReadingStatus({ ...plan, ...changes }, [], reading, now).kind, expected));
}
test('dia atual do plano', () => {
  assert.equal(getCurrentPlanDay(plan, new Date(2026, 9, 18, 23, 59)), 1);
  assert.equal(getCurrentPlanDay(plan, new Date(2026, 9, 19)), 2);
});
