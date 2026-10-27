import type { MonthlyScore } from './tamagoshi';

export type PointsReason = 'reading' | 'quiz' | 'bonus';
export interface ScoreGain { points: number; reasons: PointsReason[] }

// Points per source, mirroring the API (api/app/services/tamagoshi_points_service.ts).
const READING = 6;
const QUIZ = 2;

/**
 * Points gained between two server-confirmed monthly scores, or null when nothing
 * must be celebrated: first known score (nothing to compare), month change,
 * and unchanged or lower scores (the server may remove invalid awards).
 */
export function getScoreGain(previous: MonthlyScore | null | undefined, next: MonthlyScore): ScoreGain | null {
  if (!previous || previous.month !== next.month || next.points <= previous.points) return null;
  const points = next.points - previous.points;
  const known = (before: string[], after: string[]) => after.filter(day => !before.includes(day)).length;
  const reading = known(previous.readingDays, next.readingDays);
  const quiz = known(previous.quizDays, next.quizDays);
  const reasons: PointsReason[] = [];
  if (reading) reasons.push('reading');
  if (quiz) reasons.push('quiz');
  // Plan creation and confirmed invites are not tracked by day.
  if (points - reading * READING - quiz * QUIZ > 0 || !reasons.length) reasons.push('bonus');
  return { points, reasons };
}

const LABELS: Record<PointsReason, string> = { reading: 'Leitura do dia', quiz: 'Questionário', bonus: 'Bônus' };
export const describeReasons = (reasons: PointsReason[]) => reasons.map(reason => LABELS[reason]).join(' · ');
export const describePoints = (points: number) => `${points} ${points === 1 ? 'ponto' : 'pontos'}`;
