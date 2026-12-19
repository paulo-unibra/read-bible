import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getFocusColors } from '../constants/design';
import { useTheme } from '../hooks/theme-context';
import auth from '../services/AuthService';
import { community, type CommunityNotification } from '../services/CommunityService';

export default function CommunityNotificationsScreen() {
  const { isDark } = useTheme();
  const colors = getFocusColors(isDark);
  const { revision } = useSyncExternalStore(community.subscribe, community.snapshot, community.snapshot);
  const [items, setItems] = useState<CommunityNotification[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    void (async () => {
      await auth.init();
      if (!active) return;
      if (!auth.isAuthenticated()) { router.replace('/auth?mode=login'); return; }
      try {
        const data = await community.notifications();
        if (active) { setItems(data.items); setError(false); }
      } catch { if (active) setError(true); }
    })();
    return () => { active = false; };
  // Revision changes when the socket invalidates the activity list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, attempt]));

  return <SafeAreaView style={[styles.screen, { backgroundColor: colors.screen }]}>
    <View style={[styles.header, { borderColor: colors.line }]}>
      <TouchableOpacity style={styles.back} accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()}>
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </TouchableOpacity>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Notificações</Text>
    </View>
    {error ? <TouchableOpacity style={styles.status} onPress={() => setAttempt(value => value + 1)} accessibilityRole="button">
      <Text style={{ color: colors.blueDark }}>Não foi possível carregar. Tentar novamente</Text>
    </TouchableOpacity> : items === null ? <ActivityIndicator style={styles.status} color={colors.blueDark} /> : (
      <FlatList data={items} keyExtractor={item => String(item.id)} contentContainerStyle={styles.list}
        refreshing={false} onRefresh={() => setAttempt(value => value + 1)}
        ListEmptyComponent={<Text style={[styles.status, { color: colors.muted }]}>As curtidas nas suas anotações aparecerão aqui.</Text>}
        renderItem={({ item }) => <TouchableOpacity accessibilityRole="button" accessibilityHint={item.unread ? 'Não lida · abre a anotação' : 'Abre a anotação'}
          style={[styles.item, { borderColor: colors.line, backgroundColor: item.unread ? colors.surface : colors.screen }]}
          onPress={() => {
            if (item.unread) void community.markRead(item).catch(() => {});
            router.push(`/community?noteId=${item.noteId}` as Href);
          }}>
          <Ionicons name={item.unread ? 'heart' : 'heart-outline'} size={21} color={colors.blueDark} />
          <View style={styles.copy}>
            <Text style={{ color: colors.text, lineHeight: 21 }}><Text style={styles.bold}>{item.actor || 'Um leitor'}</Text>{item.count === 1 ? ' curtiu sua anotação.' : ` e mais ${item.count - 1} ${item.count === 2 ? 'pessoa curtiram' : 'pessoas curtiram'} sua anotação.`}</Text>
            <Text style={{ color: colors.muted }}>{item.reference} · {new Date(item.createdAt).toLocaleDateString('pt-BR')}</Text>
          </View>
          {item.unread && <View style={[styles.dot, { backgroundColor: colors.blueDark }]} />}
        </TouchableOpacity>} />
    )}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { paddingHorizontal: 12, minHeight: 60, borderBottomWidth: 1, flexDirection: 'row', gap: 8, alignItems: 'center' },
  back: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }, title: { fontSize: 21, fontWeight: '700' },
  list: { padding: 20, gap: 8 }, item: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 14, borderWidth: 1, borderRadius: 12 },
  copy: { flex: 1, gap: 4 }, bold: { fontWeight: '700' }, dot: { width: 8, height: 8, borderRadius: 4 },
  status: { padding: 20, textAlign: 'center', alignSelf: 'center' },
});
