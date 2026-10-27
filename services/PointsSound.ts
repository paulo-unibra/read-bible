import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';

const source = require('../assets/sounds/points-earned.wav');
let current: AudioPlayer | null = null;

// Short sound effect. It follows the device silent switch and is independent of the
// opt-in voice guides in AudioGuideSettings.
export function playPointsSound(): boolean {
  if (AppState.currentState !== 'active') return false;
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
