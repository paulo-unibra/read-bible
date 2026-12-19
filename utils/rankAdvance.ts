import type { MonthlyScore } from './tamagoshi';

export interface RankAdvance {
  from: number;
  to: number;
}

export function getRankAdvance(previous: MonthlyScore | undefined, current: MonthlyScore): RankAdvance | null {
  const from = previous?.position;
  const to = current.position;
  if (!previous || previous.month !== current.month || current.points <= previous.points ||
      from == null || to == null || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) ||
      to < 1 || from <= to) return null;
  return { from, to };
}

export function describeRankAdvance({ from, to }: RankAdvance) {
  const count = from - to;
  return `Você avançou ${count} ${count === 1 ? 'posição' : 'posições'}`;
}
