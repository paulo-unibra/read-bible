import type { ScoreGain } from '../utils/pointsReward';

export interface PointsReward extends ScoreGain { id: number }
type Listener = () => void;

const listeners = new Set<Listener>();
const queue: PointsReward[] = [];
let visible: PointsReward | null = null;
let nextId = 1;
let pushed = 0;
const emit = () => listeners.forEach(listener => listener());

// Rewards are shown one at a time, in the order the points were earned.
export const pointsRewardStore = {
  subscribe(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  current: () => visible,
  // Rewards accepted so far; lets callers tell whether an action earned points.
  count: () => pushed,
  push(gain: ScoreGain) {
    if (!Number.isFinite(gain.points) || gain.points <= 0) return;
    const reward = { ...gain, id: nextId++ };
    pushed++;
    if (visible) { queue.push(reward); return; }
    visible = reward;
    emit();
  },
  finish(id: number) {
    if (visible?.id !== id) return;
    visible = queue.shift() ?? null;
    emit();
  },
  reset() { queue.length = 0; if (visible) { visible = null; emit(); } },
};
