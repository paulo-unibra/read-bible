import type { MonthlyScore } from './tamagoshi';

export type PointsReason = 'reading' | 'quiz' | 'note_like' | 'note_comment' | 'note_share' | 'bonus';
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
  const likes = Math.max(0, (next.noteLikePoints ?? 0) - (previous.noteLikePoints ?? 0));
  const comments = Math.max(0, (next.noteCommentPoints ?? 0) - (previous.noteCommentPoints ?? 0));
  const shares = Math.max(0, (next.noteSharePoints ?? 0) - (previous.noteSharePoints ?? 0));
  const reasons: PointsReason[] = [];
  if (reading) reasons.push('reading');
  if (quiz) reasons.push('quiz');
  if (likes) reasons.push('note_like');
  if (comments) reasons.push('note_comment');
  if (shares) reasons.push('note_share');
  // Plan creation and confirmed invites are not tracked by day.
  if (points - reading * READING - quiz * QUIZ - likes - comments - shares > 0 || !reasons.length) reasons.push('bonus');
  return { points, reasons };
}

const LABELS: Record<PointsReason, string> = { reading: 'Leitura do dia', quiz: 'Questionário', note_like: 'Curtidas nas anotações', note_comment: 'Comentários nas anotações', note_share: 'Compartilhamento', bonus: 'Bônus' };
export const describeReasons = (reasons: PointsReason[]) => reasons.map(reason => LABELS[reason]).join(' · ');
export const formatPoints = (points: number) => points.toLocaleString('pt-BR');
export const describePoints = (points: number) => `${formatPoints(points)} ${points === 1 ? 'ponto' : 'pontos'}`;
