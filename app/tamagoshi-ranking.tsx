import { Ionicons } from '@expo/vector-icons';
import { describePoints, formatPoints } from '../utils/pointsReward';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import CompanionAvatar from '../components/CompanionAvatar';
import { getFocusColors } from '../constants/design';
import authService from '../services/AuthService';
import DatabaseService from '../services/DatabaseService';
import tamagoshiService, { MonthlyRanking } from '../services/TamagoshiService';
import { dayKey, isTamagoshiPodium, Tamagoshi, tamagoshiDisplayName } from '../utils/tamagoshi';

export default function TamagoshiRankingScreen() {
  const router = useRouter();
  const [data, setData] = useState<MonthlyRanking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [dark, setDark] = useState(false);
  const [ownPet, setOwnPet] = useState<Tamagoshi | null>(null);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const requestVersion = useRef(0);
  const nextPageRequest = useRef<symbol | null>(null);
  const paginationFailed = useRef(false);
  const colors = getFocusColors(dark);
  const loadedMonth = data?.month;
  useFocusEffect(useCallback(() => {
    const timer = setInterval(() => {
      if (loadedMonth && loadedMonth !== dayKey().slice(0, 7)) setAttempt(value => value + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, [loadedMonth]));
  useFocusEffect(useCallback(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    requestVersion.current++;
    nextPageRequest.current = null;
    paginationFailed.current = false;
    setLoadingMore(false);
    setLoading(true); setError(false); setLoadMoreError(false);
    if (attempt > 0) setData(null);
    (async () => {
      try {
        await authService.init();
        const userId = authService.getUser()?.id;
        if (userId == null) { router.replace('/auth?mode=login'); return; }
        const pet = await tamagoshiService.sync(userId);
        const [result, theme] = await Promise.all([tamagoshiService.ranking(), DatabaseService.getSetting('theme')]);
        if (active) {
          setData(result); setOwnPet(pet); setDark(theme === 'dark');
          unsubscribe = tamagoshiService.subscribe(userId, (updated) => {
            const before = pet?.monthlyScore;
            const after = updated?.monthlyScore;
            if (after && (after.points !== before?.points || after.position !== before?.position)) {
              setAttempt(value => value + 1);
            }
          });
        }
      } catch { if (active) setError(true); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; unsubscribe?.(); requestVersion.current++; nextPageRequest.current = null; };
  }, [attempt, router]));
  const loadNextPage = async (retry = false) => {
    if (!data || loading || !data.hasMore || nextPageRequest.current || (paginationFailed.current && !retry)) return;
    const ticket = Symbol('ranking page');
    const version = requestVersion.current;
    nextPageRequest.current = ticket;
    paginationFailed.current = false;
    setLoadingMore(true);
    setLoadMoreError(false);
    try {
      const next = await tamagoshiService.ranking(data.page + 1);
      if (version !== requestVersion.current || nextPageRequest.current !== ticket) return;
      if (next.month !== data.month) { setAttempt(value => value + 1); return; }
      setData(previous => previous && previous.month === next.month && previous.page + 1 === next.page
        ? { ...next, entries: [...previous.entries, ...next.entries] } : previous);
    } catch {
      if (version === requestVersion.current && nextPageRequest.current === ticket) {
        paginationFailed.current = true;
        setLoadMoreError(true);
      }
    } finally {
      if (nextPageRequest.current === ticket) {
        nextPageRequest.current = null;
        setLoadingMore(false);
      }
    }
  };
  const monthLabel = data ? new Date(`${data.month}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'America/Recife' }) : '';
  const podium = data?.entries.filter(item => isTamagoshiPodium(item.position)) ?? [];
  const remaining = data?.entries.filter(item => !isTamagoshiPodium(item.position)) ?? [];
  const ownUserId = authService.getUser()?.id;
  const ownBackground = dark ? '#142D3E' : '#EAF6FE';
  const ownForeground = dark ? colors.blueDark : '#076B9D';
  const renderEntry = (item: MonthlyRanking['entries'][number], onPodium = false) => <View
    key={item.userId}
    accessible
    accessibilityLabel={`${item.userId === ownUserId ? 'Seu Tamagoshi, ' : ''}${item.position}º lugar, ${item.name}, ${describePoints(item.points)}${onPodium ? ', pódio' : ''}`}
    style={[styles.entry, { borderColor: colors.line }, onPodium && styles.podiumEntry,
      onPodium && { backgroundColor: item.position === 1 ? (dark ? '#302919' : '#FFF8E6') : colors.surface },
      item.userId === ownUserId && { backgroundColor: ownBackground },
      item.userId === ownUserId && !onPodium && styles.ownEntry]}>
    <Text style={[styles.position, { color: item.userId === ownUserId ? ownForeground : onPodium ? colors.blueDark : colors.muted }, onPodium && styles.podiumPosition]}>{item.position}º</Text>
    <CompanionAvatar size={40} seed={item.seed} catalogVersion={item.catalogVersion} mood={onPodium ? 'joyful' : 'happy'} />
    <View style={styles.nameColumn}>
      <Text style={[styles.name, { color: item.userId === ownUserId ? ownForeground : colors.text }, item.userId === ownUserId && styles.ownName]} numberOfLines={2}>{item.name}</Text>
      {item.userId === ownUserId && <Text style={[styles.ownCaption, { color: ownForeground }]}>Seu Tamagoshi</Text>}
    </View>
    <Text style={[styles.points, { color: colors.text }]}>{formatPoints(item.points)}</Text>
  </View>;
  return <SafeAreaView style={[styles.screen, { backgroundColor: colors.screen }]}>
    <View style={[styles.header, { borderBottomColor: colors.line }]}>
      <TouchableOpacity style={styles.back} accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()}><Ionicons name="arrow-back" size={24} color={colors.text} /></TouchableOpacity>
      <Text style={[styles.title, { color: colors.text }]}>Ranking do Tamagoshi</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Atualizar ranking" disabled={loading} style={styles.back} onPress={() => setAttempt(value => value + 1)}><Ionicons name="refresh" size={22} color={colors.blueDark} /></TouchableOpacity>
    </View>
    {loading ? <ActivityIndicator style={{ marginTop: 48 }} color={colors.blue} /> : error || !data ? <View style={styles.notice}>
      <Text style={{ color: colors.text }}>Não foi possível carregar o ranking.</Text>
      <TouchableOpacity accessibilityRole="button" style={styles.retry} onPress={() => setAttempt(value => value + 1)}><Text style={{ color: colors.blueDark }}>Tentar novamente</Text></TouchableOpacity>
    </View> : <>
      <View style={styles.summary}>
        <Text style={[styles.month, { color: colors.text }]}>{monthLabel}</Text>
        <Text style={[styles.subtitle, { color: colors.muted }]}>Zera no dia 1º · horário de Recife</Text>
        {ownPet ? <View accessible accessibilityLabel={`Seu Tamagoshi, ${ownPet.name}, ${data.own.position ? `${data.own.position}º lugar, ` : ''}${describePoints(data.own.points)}`}
          style={[styles.ownCard, { backgroundColor: ownBackground }]}>
          <CompanionAvatar size={48} seed={ownPet.seed} catalogVersion={ownPet.catalogVersion ?? 1} mood="happy" />
          <View style={styles.nameColumn}>
            <Text style={[styles.ownCaption, { color: ownForeground }]}>Seu Tamagoshi</Text>
            <Text style={[styles.ownPetName, { color: colors.text }]} numberOfLines={2}>{tamagoshiDisplayName(ownPet.name)}</Text>
            <Text style={[styles.subtitle, { color: ownForeground }]}>{data.own.position ? `${data.own.position}º lugar · ` : ''}{describePoints(data.own.points)}</Text>
          </View>
        </View> : <Text style={[styles.own, { color: colors.blueDark }]}>{data.own.position ? `Você: ${data.own.position}º lugar · ` : 'Você: '}{describePoints(data.own.points)}</Text>}
      </View>
      <FlatList initialNumToRender={10} maxToRenderPerBatch={10} data={remaining} keyExtractor={item => String(item.userId)} contentContainerStyle={styles.list}
        onEndReached={() => { void loadNextPage(); }}
        onEndReachedThreshold={0.35}
        renderItem={({ item }) => renderEntry(item)}
        ListHeaderComponent={podium.length ? <View>
          <View style={styles.podiumHeading}>
            <Ionicons name="trophy-outline" size={20} color={colors.blueDark} />
            <Text style={[styles.podiumTitle, { color: colors.text }]}>Pódio · 1º ao 5º lugar</Text>
          </View>
          <View style={[styles.podiumGroup, { borderColor: colors.line }]}>{podium.map(item => renderEntry(item, true))}</View>
          {remaining.length > 0 && <Text style={[styles.classificationTitle, { color: colors.muted }]}>Classificação</Text>}
        </View> : undefined}
        ListEmptyComponent={data.entries.length === 0 ? <Text style={[styles.empty, { color: colors.muted }]}>Nenhuma pontuação neste mês. Crie um plano ou conclua uma leitura para começar.</Text> : undefined}
        ListFooterComponent={loadingMore ? <View style={styles.retry}>
          <ActivityIndicator accessibilityLabel="Carregando mais participantes" color={colors.blue} />
        </View> : loadMoreError && data.hasMore ? <TouchableOpacity accessibilityRole="button" style={styles.retry} onPress={() => { void loadNextPage(true); }}>
          <Text style={{ color: colors.blueDark }}>Não foi possível carregar mais. Tentar novamente</Text>
        </TouchableOpacity> : undefined} />
    </>}
  </SafeAreaView>;
}
const styles = StyleSheet.create({ screen: { flex: 1 }, header: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12, borderBottomWidth: 1 }, back: { minHeight: 44, minWidth: 44, justifyContent: 'center' }, title: { flex: 1, fontSize: 19, fontWeight: '700' }, summary: { padding: 24, gap: 6 }, month: { fontSize: 22, fontWeight: '700', textTransform: 'none' }, subtitle: { fontSize: 13 }, own: { marginTop: 10, fontSize: 16, fontWeight: '600' }, list: { paddingHorizontal: 24, paddingBottom: 32 }, entry: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, borderBottomWidth: 1 }, position: { width: 32, fontSize: 14 }, name: { fontSize: 15 }, points: { fontSize: 18, fontWeight: '700' }, notice: { padding: 24 }, retry: { paddingVertical: 18, minHeight: 48 }, empty: { fontSize: 15, lineHeight: 23, paddingVertical: 24 }, podiumHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }, podiumTitle: { fontSize: 15, fontWeight: '600' }, podiumGroup: { borderWidth: 1, borderRadius: 16, overflow: 'hidden', marginBottom: 20 }, podiumEntry: { paddingHorizontal: 12 }, podiumPosition: { fontWeight: '700' }, classificationTitle: { fontSize: 14, fontWeight: '600', marginBottom: 4 }, nameColumn: { flex: 1, minWidth: 0, gap: 3 }, ownName: { fontWeight: '700' }, ownCaption: { fontSize: 12, fontWeight: '600' }, ownCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, marginTop: 10 }, ownPetName: { fontSize: 16, fontWeight: '700' }, ownEntry: { paddingHorizontal: 12, borderRadius: 12, marginVertical: 4 } });
