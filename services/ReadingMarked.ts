import { pointsRewardStore } from './PointsReward';
import { playReadingMarkedSound } from './PointsSound';
import tamagoshiService from './TamagoshiService';

// Call `begin` before marking a reading as read and `finish` after it was saved.
// A reading that earns points gets the points effect (from TamagoshiService.sync);
// one that earns none gets a soft tap, so every mark has audible feedback.
export const readingMarkedFeedback = {
  begin: () => pointsRewardStore.count(),
  async finish(userId: number | null | undefined, baseline: number) {
    if (userId != null) await tamagoshiService.sync(userId).catch(() => {});
    if (pointsRewardStore.count() === baseline) playReadingMarkedSound();
  },
};
