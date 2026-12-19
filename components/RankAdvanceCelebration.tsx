import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { getFocusColors } from '../constants/design';
import { useThemeCustom } from '../hooks/theme-context';
import authService from '../services/AuthService';
import { pointsRewardStore, type RankReward } from '../services/PointsReward';
import { playRankAdvanceSound } from '../services/PointsSound';
import { describeRankAdvance } from '../utils/rankAdvance';
import CompanionAvatar from './CompanionAvatar';

const STEP = 58;

export default function RankAdvanceCelebration({ reward }: { reward: RankReward }) {
  const { theme } = useThemeCustom();
  const dark = theme === 'dark';
  const colors = getFocusColors(dark);
  const message = describeRankAdvance(reward);
  const sameUser = authService.getUser()?.id === reward.userId;
  const [ready, setReady] = useState(false);
  const [travel] = useState(() => new Animated.Value(1));
  const [opacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!sameUser) {
      pointsRewardStore.finish(reward.id);
      return;
    }
    let active = true;
    let animation: Animated.CompositeAnimation | undefined;
    let hold: ReturnType<typeof setTimeout> | undefined;
    const finish = () => { if (active) pointsRewardStore.finish(reward.id); };
    AccessibilityInfo.isReduceMotionEnabled().catch(() => true).then(reduced => {
      if (!active) return;
      if (!reduced) travel.setValue(0);
      setReady(true);
      AccessibilityInfo.announceForAccessibility(`${message}. Do ${reward.from}º para o ${reward.to}º lugar.`);
      playRankAdvanceSound();
      if (reduced) {
        hold = setTimeout(finish, 3000);
        return;
      }
      animation = Animated.sequence([
        Animated.delay(160),
        Animated.timing(travel, { toValue: 1, duration: 680, easing: Easing.bezier(0.25, 0.65, 0.3, 1), useNativeDriver: true }),
        Animated.delay(2000),
        Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }),
      ]);
      animation.start(({ finished }) => { if (finished) finish(); });
    });
    return () => { active = false; clearTimeout(hold); animation?.stop(); };
  }, [message, opacity, reward, sameUser, travel]);

  if (!ready || !sameUser) return null;
  const accent = dark ? '#A3E8CF' : '#14664F';
  const lane = dark ? '#213C35' : '#E4F4EB';

  return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.overlay}>
    <Animated.View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line, opacity }]}>
      <Text style={[styles.eyebrow, { color: accent }]}>RANKING DO TAMAGOSHI</Text>
      <Text style={[styles.title, { color: colors.text }]}>{message}</Text>
      <View style={styles.ladder}>
        <View style={[styles.destination, { backgroundColor: lane }]} />
        <View style={[styles.track, { backgroundColor: colors.line }]} />
        <View style={[styles.origin, { borderColor: colors.line, backgroundColor: colors.surface }]} />
        <View style={styles.arrow}><Ionicons name="chevron-up" color={accent} size={18} /></View>
        <Animated.View style={[styles.avatar, { backgroundColor: lane, transform: [
          { translateY: travel.interpolate({ inputRange: [0, 1], outputRange: [STEP, 0] }) },
          { translateX: travel.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 12, 0] }) },
        ] }]}>
          <CompanionAvatar seed={reward.seed} catalogVersion={reward.catalogVersion} mood="joyful" size={36} />
        </Animated.View>
        <View style={styles.ranks}>
          <View style={styles.rankRow}><Text style={[styles.newRank, { color: accent }]}>{reward.to}º lugar</Text></View>
          <View style={styles.rankRow}><Text style={[styles.oldRank, { color: colors.muted }]}>Antes: {reward.from}º</Text></View>
        </View>
      </View>
    </Animated.View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, zIndex: 10001, elevation: 21 },
  card: { width: '100%', maxWidth: 344, borderWidth: 1, borderRadius: 22, padding: 20, elevation: 8, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 0.9 },
  title: { fontSize: 24, fontWeight: '800', marginTop: 6, marginBottom: 16 },
  ladder: { minHeight: STEP * 2 },
  destination: { position: 'absolute', top: 0, left: 0, right: 0, height: STEP, borderRadius: 12 },
  track: { position: 'absolute', top: STEP / 2, height: STEP, left: 29, width: 2 },
  origin: { position: 'absolute', left: 24, top: STEP * 1.5 - 6, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  arrow: { position: 'absolute', left: 21, top: STEP - 7 },
  avatar: { position: 'absolute', top: 7, left: 8, alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 22, zIndex: 1 },
  ranks: { marginLeft: 68, paddingRight: 10 },
  rankRow: { minHeight: STEP, justifyContent: 'center' },
  newRank: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  oldRank: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
