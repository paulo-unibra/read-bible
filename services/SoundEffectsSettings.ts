import AsyncStorage from '@react-native-async-storage/async-storage';
const key = 'sound-effects:enabled';
// Unlike the voice guides, sound effects are on by default; only an explicit "false" turns them off.
let enabled = true;
let revision = 0;
const listeners = new Set<() => void>();
export const soundEffectsSettings = {
  isEnabled: () => enabled,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  async load(): Promise<boolean> {
    const version = revision;
    try { const saved = await AsyncStorage.getItem(key); if (version === revision) enabled = saved !== 'false'; } catch { /* Keeps the default (on). */ }
    return enabled;
  },
  async setEnabled(value: boolean): Promise<void> {
    await AsyncStorage.setItem(key, String(value));
    revision++;
    enabled = value;
    listeners.forEach(listener => listener());
  },
};
