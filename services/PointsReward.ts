import type { ScoreGain } from '../utils/pointsReward';
import type { RankAdvance } from '../utils/rankAdvance';

export interface PointsReward extends ScoreGain { id: number; kind: 'points' }
export interface RankReward extends RankAdvance {
  id: number;
  kind: 'rank';
  seed: number;
  catalogVersion: 1 | 2;
  userId: number;
}
type Reward = PointsReward | RankReward;
type Listener = () => void;

const listeners = new Set<Listener>();
const queue: Reward[] = [];
let visible: Reward | null = null;
let nextId = 1;
let pushed = 0;
const emit = () => listeners.forEach(listener => listener());
function enqueue(reward: Reward) {
  if (visible) { queue.push(reward); return; }
  visible = reward;
  emit();
}

// Rewards are shown one at a time, in the order the points were earned.
export const pointsRewardStore = {
  subscribe(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  current: () => visible,
  // Rewards accepted so far; lets callers tell whether an action earned points.
  count: () => pushed,
  push(gain: ScoreGain) {
    if (!Number.isFinite(gain.points) || gain.points <= 0) return;
    pushed++;
    enqueue({ ...gain, id: nextId++, kind: 'points' });
  },
  pushRank(advance: Omit<RankReward, 'id' | 'kind'>) {
    enqueue({ ...advance, id: nextId++, kind: 'rank' });
  },
  finish(id: number) {
    if (visible?.id !== id) return;
    visible = queue.shift() ?? null;
    emit();
  },
  reset() { queue.length = 0; if (visible) { visible = null; emit(); } },
};
