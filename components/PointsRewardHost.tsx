import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { getFocusColors } from '../constants/design';
import { useThemeCustom } from '../hooks/theme-context';
import { pointsRewardStore, type PointsReward } from '../services/PointsReward';
import { playPointsSound } from '../services/PointsSound';
import { describePoints, describeReasons, formatPoints } from '../utils/pointsReward';
import RankAdvanceCelebration from './RankAdvanceCelebration';

const SPARKS = Array.from({ length: 8 }, (_, index) => index * (Math.PI / 4));
const RADIUS = 92;
const HOLD_MS = 1500;

// Global overlay: every Tamagoshi score gain shows "+N pontos" with a sound and animation.
export default function PointsRewardHost() {
  const reward = useSyncExternalStore(pointsRewardStore.subscribe, pointsRewardStore.current, () => null);
  if (!reward) return null;
  return reward.kind === 'rank'
    ? <RankAdvanceCelebration key={reward.id} reward={reward} />
    : <PointsCelebration key={reward.id} reward={reward} />;
}

function PointsCelebration({ reward }: { reward: PointsReward }) {
  const { theme } = useThemeCustom();
  const colors = getFocusColors(theme === 'dark');
  const [pop] = useState(() => new Animated.Value(0));
  const [burst] = useState(() => new Animated.Value(0));
  const [exit] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let disposed = false;
    let animation: Animated.CompositeAnimation | undefined;
    pop.setValue(0); burst.setValue(0); exit.setValue(0);
    AccessibilityInfo.announceForAccessibility(`Você conquistou ${describePoints(reward.points)}`);
    playPointsSound();
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then(reduced => {
      if (disposed) return;
      const done = ({ finished }: { finished: boolean }) => { if (finished && !disposed) pointsRewardStore.finish(reward.id); };
      if (reduced) {
        pop.setValue(1);
        animation = Animated.sequence([Animated.delay(HOLD_MS + 600), Animated.timing(exit, { toValue: 1, duration: 200, useNativeDriver: true })]);
      } else {
        animation = Animated.sequence([
          Animated.parallel([
            Animated.spring(pop, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }),
            Animated.timing(burst, { toValue: 1, duration: 750, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          ]),
          Animated.delay(HOLD_MS),
          Animated.timing(exit, { toValue: 1, duration: 450, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        ]);
      }
      animation.start(done);
    });
    return () => { disposed = true; animation?.stop(); };
  }, [reward, pop, burst, exit]);

  const opacity = Animated.multiply(pop.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }), exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }));
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });
  const lift = exit.interpolate({ inputRange: [0, 1], outputRange: [0, -36] });
  const sparkOpacity = Animated.multiply(burst.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }), exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }));

  return (
    <View pointerEvents="none" style={styles.overlay} accessibilityLiveRegion="polite" importantForAccessibility="no-hide-descendants">
      <Animated.View style={{ alignItems: 'center', justifyContent: 'center', opacity, transform: [{ translateY: lift }, { scale }] }}>
        {SPARKS.map((angle, index) => (
          <Animated.View
            key={angle}
            style={[styles.spark, { opacity: sparkOpacity, transform: [
              { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(angle) * RADIUS] }) },
              { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(angle) * RADIUS] }) },
              { scale: burst.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.3, 1, 0.5] }) },
            ] }]}
          >
            <Ionicons name={index % 2 ? 'sparkles' : 'star'} size={index % 2 ? 18 : 14} color="#F5B301" />
          </Animated.View>
        ))}
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <View style={styles.badge}><Ionicons name="star" size={30} color="#fff" /></View>
          <Text style={[styles.points, { color: colors.text }]}>+{formatPoints(reward.points)}</Text>
          <Text style={[styles.label, { color: colors.muted }]}>{reward.points === 1 ? 'ponto conquistado' : 'pontos conquistados'}</Text>
          <Text style={styles.reason}>{describeReasons(reward.reasons)}</Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', paddingBottom: 80, zIndex: 10001, elevation: 21 },
  card: { alignItems: 'center', paddingHorizontal: 32, paddingVertical: 20, borderRadius: 24, minWidth: 190, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 20, elevation: 12 },
  badge: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#F5B301', alignItems: 'center', justifyContent: 'center', marginTop: -48, marginBottom: 6, borderWidth: 4, borderColor: '#FFE08A' },
  points: { fontSize: 44, lineHeight: 52, fontWeight: '800' },
  label: { fontSize: 14, fontWeight: '600' },
  reason: { marginTop: 6, fontSize: 13, fontWeight: '700', color: '#B7791F' },
  spark: { position: 'absolute' },
});
