import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getFocusColors } from '../constants/design';
import { useTheme } from '../hooks/theme-context';
import Alert from '../services/AppFeedback';
import auth from '../services/AuthService';
import { community, type CommunityComment } from '../services/CommunityService';

export default function CommunityCommentsScreen() {
  const { noteId } = useLocalSearchParams<{ noteId?: string }>();
  return <Comments key={noteId} noteId={Number(noteId)} />;
}

function Comments({ noteId }: { noteId: number }) {
  const { isDark } = useTheme();
  const colors = getFocusColors(isDark);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [paging, setPaging] = useState(false);
  const requestVersion = useRef(0);
  const submitting = useRef(false);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setPaging(false);
    setError(null);
    try {
      await auth.init();
      if (version !== requestVersion.current) return;
      if (!auth.isAuthenticated()) { router.replace('/auth?mode=login'); return; }
      if (!Number.isSafeInteger(noteId) || noteId <= 0) throw new Error('Anotação indisponível.');
      const result = await community.comments(noteId);
      if (version === requestVersion.current) { setComments(result.comments); setBefore(result.nextBefore); }
    } catch (failure) {
      if (version === requestVersion.current) setError(failure instanceof Error ? failure.message : 'Não foi possível carregar os comentários.');
    } finally { if (version === requestVersion.current) setLoading(false); }
  }, [noteId]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { requestVersion.current++; };
  }, [load]));

  const loadMore = async () => {
    if (before === null || paging) return;
    const version = requestVersion.current;
    setPaging(true);
    try {
      const result = await community.comments(noteId, before);
      if (version !== requestVersion.current) return;
      setComments(current => [...current, ...result.comments.filter(item => !current.some(previous => previous.id === item.id))]);
      setBefore(result.nextBefore);
    } catch { if (version === requestVersion.current) Alert.alert('Comentários', 'Não foi possível carregar mais comentários.'); }
    finally { if (version === requestVersion.current) setPaging(false); }
  };

  const send = async () => {
    const draft = text.trim();
    if (!draft || submitting.current || loading || error) return;
    submitting.current = true;
    setSending(true);
    try {
      const comment = await community.addComment(noteId, draft);
      setComments(current => [comment, ...current.filter(item => item.id !== comment.id)]);
      setText('');
    } catch (failure) { Alert.alert('Comentários', failure instanceof Error ? failure.message : 'Não foi possível publicar o comentário.'); }
    finally { submitting.current = false; setSending(false); }
  };

  const remove = (item: CommunityComment) => Alert.alert('Excluir comentário?', 'Seu comentário será removido da anotação.', [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Excluir', style: 'destructive', onPress: async () => {
      try {
        await community.deleteComment(noteId, item.id);
        setComments(current => current.filter(comment => comment.id !== item.id));
      } catch (failure) { Alert.alert('Comentários', failure instanceof Error ? failure.message : 'Não foi possível excluir o comentário.'); }
    } },
  ]);

  const canSend = !loading && !error && !sending && Boolean(text.trim());
  return <SafeAreaView style={[styles.screen, { backgroundColor: colors.screen }]}>
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { borderColor: colors.line }]}>
        <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Comentários</Text>
      </View>
      {loading ? <ActivityIndicator style={styles.status} color={colors.blueDark} /> : error ? (
        <View style={styles.status}>
          <Text style={{ color: colors.muted }}>{error}</Text>
          <TouchableOpacity style={styles.statusButton} accessibilityRole="button" onPress={load}>
            <Text style={{ color: colors.blueDark }}>Tentar novamente</Text>
          </TouchableOpacity>
        </View>
      ) : <FlatList data={comments} keyExtractor={item => String(item.id)} contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled" onRefresh={load} refreshing={false}
        ListEmptyComponent={<Text style={[styles.status, { color: colors.muted }]}>Ainda não há comentários. Comece a conversa.</Text>}
        ListFooterComponent={before !== null ? <TouchableOpacity style={styles.statusButton} disabled={paging} onPress={loadMore} accessibilityRole="button">
          <Text style={{ color: colors.blueDark }}>{paging ? 'Carregando…' : 'Ver comentários anteriores'}</Text>
        </TouchableOpacity> : undefined}
        renderItem={({ item }) => <View style={[styles.comment, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.byline}>
            <View style={styles.copy}>
              <Text style={[styles.author, { color: colors.text }]}>
                {item.author || 'Leitor'}
                {item.own && <Text style={[styles.ownLabel, { color: colors.muted }]}> (você)</Text>}
              </Text>
              <Text style={{ color: colors.muted }}>{new Date(item.createdAt).toLocaleDateString('pt-BR')}</Text>
            </View>
            {item.own && <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Excluir meu comentário" onPress={() => remove(item)}>
              <Ionicons name="trash-outline" size={20} color={colors.muted} />
            </TouchableOpacity>}
          </View>
          <Text selectable style={[styles.body, { color: colors.text }]}>{item.text}</Text>
        </View>} />}
      {!loading && !error && <View style={[styles.composer, { borderColor: colors.line, backgroundColor: colors.surface }]}>
        <TextInput value={text} onChangeText={setText} editable={!sending} maxLength={1000} multiline
          placeholder="Escreva um comentário…" placeholderTextColor={colors.muted} accessibilityLabel="Seu comentário"
          style={[styles.input, { color: colors.text, borderColor: colors.line }]} />
        <TouchableOpacity style={[styles.iconButton, { opacity: canSend ? 1 : 0.45 }]} accessibilityRole="button"
          accessibilityLabel="Enviar comentário" accessibilityState={{ disabled: !canSend, busy: sending }} disabled={!canSend} onPress={send}>
          {sending ? <ActivityIndicator color={colors.blueDark} /> : <Ionicons name="send" size={22} color={colors.blueDark} />}
        </TouchableOpacity>
      </View>}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderBottomWidth: 1 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 21, fontWeight: '700' },
  list: { padding: 16, gap: 10 },
  status: { padding: 20, alignSelf: 'center', textAlign: 'center' },
  statusButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  comment: { padding: 14, borderWidth: 1, borderRadius: 12, gap: 8 },
  byline: { flexDirection: 'row', alignItems: 'center' },
  copy: { flex: 1, gap: 2 },
  author: { fontSize: 15, fontWeight: '700' },
  ownLabel: { fontWeight: '400' },
  body: { fontSize: 16, lineHeight: 24 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, borderTopWidth: 1, padding: 12 },
  input: { flex: 1, minHeight: 44, maxHeight: 116, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
