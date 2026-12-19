import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';
import { soundEffectsSettings } from './SoundEffectsSettings';

const pointsSource = require('../assets/sounds/points-earned.wav');
const markedSource = require('../assets/sounds/reading-marked.wav');
const rankSource = require('../assets/sounds/rank-advance.wav');
let current: AudioPlayer | null = null;

// Short sound effects. They follow the device silent switch and is independent of the
// opt-in voice guides in AudioGuideSettings.
function play(source: number): boolean {
  if (!soundEffectsSettings.isEnabled() || AppState.currentState !== 'active') return false;
  try {
    current?.remove();
    const player = createAudioPlayer(source);
    current = player;
    player.addListener('playbackStatusUpdate', status => {
      if ((status.didJustFinish || status.error) && current === player) { current = null; player.remove(); }
    });
    player.play();
    return true;
  } catch {
    try { current?.remove(); } catch { /* The player may already be released. */ }
    current = null;
    return false;
  }
}

export const playPointsSound = () => play(pointsSource);
export const playRankAdvanceSound = () => play(rankSource);
// Soft tap for a reading marked as read that earned no points.
export const playReadingMarkedSound = () => play(markedSource);

soundEffectsSettings.subscribe(() => {
  if (!soundEffectsSettings.isEnabled()) { try { current?.remove(); } catch { /* Already released. */ } current = null; }
});
