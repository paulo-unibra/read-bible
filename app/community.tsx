import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import CommunityBell from '../components/CommunityBell';
import FormattedNote from '../components/FormattedNote';
import ShareNoteModal from '../components/ShareNoteModal';
import { getFocusColors } from '../constants/design';
import { useTheme } from '../hooks/theme-context';
import Alert from '../services/AppFeedback';
import auth, { API_URL } from '../services/AuthService';
import { community, type CommunityBook, type CommunityNote, type NoteKind, type ReportReason } from '../services/CommunityService';
import NotesService from '../services/NotesService';

const REPORT_OPTIONS: { reason: ReportReason; label: string }[] = [
  { reason: 'harassment', label: 'Assédio ou ataque pessoal' },
  { reason: 'hate', label: 'Discurso de ódio' },
  { reason: 'threat', label: 'Ameaça ou incentivo à violência' },
  { reason: 'sexual', label: 'Conteúdo sexual explícito' },
  { reason: 'spam', label: 'Spam ou golpe' },
  { reason: 'privacy', label: 'Exposição de dados pessoais' },
];

type View_ = 'popular' | 'recent' | 'mine';
const VIEWS: { value: View_; label: string }[] = [
  { value: 'popular', label: 'Mais curtidas' },
  { value: 'recent', label: 'Recentes' },
  { value: 'mine', label: 'Minhas notas' },
];
const KINDS: { value: NoteKind; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'verse', label: 'Com versículo' },
  { value: 'free', label: 'Sem versículo' },
];

function AuthorPhoto({ picture, colors }: {
  picture?: string | null;
  colors: ReturnType<typeof getFocusColors>;
}) {
  const [attempt, setAttempt] = useState(0);
  const base = API_URL.replace(/\/+$/, '');
  const path = picture?.match(/^(?:\/?api\/)?\/?(uploads\/profile-pictures\/[\w-]+\.(?:jpe?g|png|webp))$/i)?.[1];
  const sources = path ? [...new Set([`${base}/${path}`, `${base.replace(/\/api$/, '')}/${path}`])]
    : picture && /^https:\/\//i.test(picture) ? [picture] : [];
  const uri = sources[attempt];
  return <View style={[styles.authorPhoto, { backgroundColor: colors.blueSoft }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
    {uri ? <Image key={uri} source={{ uri }} style={styles.authorImage} onError={() => setAttempt(attempt + 1)} />
      : <Ionicons name="person-outline" size={18} color={colors.blueDark} />}
  </View>;
}

export default function CommunityScreen() {
  const { noteId } = useLocalSearchParams<{ noteId?: string }>();
  const { isDark } = useTheme();
  const colors = getFocusColors(isDark);
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<View_>('popular');
  const [kind, setKind] = useState<NoteKind>('all');
  const [book, setBook] = useState<{ id: number; name: string } | null>(null);
  // Painel de filtros (folha inferior): "filters" é a principal e "books" a lista de livros.
  const [panel, setPanel] = useState<'filters' | 'books' | null>(null);
  const [draftKind, setDraftKind] = useState<NoteKind>('all');
  const [draftBook, setDraftBook] = useState<{ id: number; name: string } | null>(null);
  const [books, setBooks] = useState<CommunityBook[] | null>(null);
  const [booksError, setBooksError] = useState(false);
  const [notes, setNotes] = useState<CommunityNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<number | null>(null);
  const [visibilityPending, setVisibilityPending] = useState<number | null>(null);
  const [expandedVerses, setExpandedVerses] = useState<Set<number>>(() => new Set());
  const [shareNote, setShareNote] = useState<CommunityNote | null>(null);
  const [reportNote, setReportNote] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason | null>(null);
  const [reported, setReported] = useState<Set<number>>(() => new Set());
  const [sendingReport, setSendingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const page = useRef(1);
  const version = useRef(0);
  const paging = useRef(false);
  const liking = useRef(false);
  const scope = view === 'mine' ? 'mine' : 'community';
  const query = { sort: view === 'recent' ? 'recent' : 'popular', scope, kind, bookId: book?.id ?? null } as const;
  const filtered = kind !== 'all' || book !== null;

  useFocusEffect(useCallback(() => {
    // Logo após criar uma nota livre, mostra "Minhas notas" para ela aparecer na hora.
    // Se já estiver nessa visão sem filtros, nada muda de estado e a lista recarrega abaixo.
    if (!noteId && community.takeShowMineNext() && (view !== 'mine' || kind !== 'all' || book !== null)) {
      setView('mine');
      setKind('all');
      setBook(null);
      return;
    }
    const ticket = ++version.current;
    page.current = 1;
    paging.current = false;
    setLoading(true);
    setError(false);
    setMore(false);
    setLoadingMore(false);
    setMoreError(false);
    void (async () => {
      await auth.init();
      if (ticket !== version.current) return;
      if (!auth.isAuthenticated()) { router.replace('/auth?mode=login'); return; }
      try {
        const result = await community.notes({ ...query, page: 1, noteId });
        if (ticket === version.current) { setNotes(result.notes); setMore(result.hasMore); }
      } catch { if (ticket === version.current) setError(true); }
      finally { if (ticket === version.current) setLoading(false); }
    })();
    return () => { version.current++; };
  // `query` é derivada de view/kind/book; attempt recarrega a mesma consulta.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, kind, book, noteId, attempt]));

  // Chamada sozinha pela lista ao chegar perto do fim. Depois de uma falha ela para de tentar
  // por conta própria (senão repetiria o erro a cada rolagem) e só continua pelo "Tentar novamente".
  const loadMore = async (retry = false) => {
    if (loading || !more || paging.current || (moreError && !retry)) return;
    const ticket = version.current;
    paging.current = true;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const result = await community.notes({ ...query, page: page.current + 1 });
      if (ticket !== version.current) return;
      page.current++;
      setMore(result.hasMore);
      setNotes(current => [...current, ...result.notes.filter(note => !current.some(row => row.id === note.id))]);
    } catch { if (ticket === version.current) setMoreError(true); }
    finally {
      if (ticket === version.current) { paging.current = false; setLoadingMore(false); }
    }
  };

  const chooseView = (next: View_) => {
    if (next === view) return;
    // Os livros disponíveis mudam entre Comunidade e Minhas notas, então o filtro de livro recomeça.
    setView(next);
    // O tipo "Com versículo" escolhido de propósito continua; só um livro (que o implicava) é limpo.
    if (book) setKind('all');
    setBook(null);
  };
  const openFilters = () => {
    setDraftKind(kind);
    setDraftBook(book);
    setPanel('filters');
  };
  const applyFilters = (nextKind: NoteKind, nextBook: { id: number; name: string } | null) => {
    setKind(nextKind);
    setBook(nextBook);
    setPanel(null);
  };
  // "Sem versículo" e "Todas" não combinam com um livro; um livro específico implica "Com versículo".
  const chooseDraftKind = (next: NoteKind) => {
    setDraftKind(next);
    if (next !== 'verse') setDraftBook(null);
  };
  const chooseDraftBook = (next: { id: number; name: string } | null) => {
    setDraftBook(next);
    if (next) setDraftKind('verse');
    setPanel('filters');
  };
  const openBookList = async () => {
    setPanel('books');
    setBooks(null);
    setBooksError(false);
    try { setBooks(await community.books(scope)); }
    catch { setBooksError(true); }
  };

  const like = async (note: CommunityNote) => {
    if (liking.current) return;
    liking.current = true;
    setPending(note.id);
    try {
      const result = await community.like(note.id, !note.liked);
      setNotes(current => current.map(row => row.id === note.id ? { ...row, ...result } : row));
    } catch (failure) { Alert.alert('Comunidade', failure instanceof Error ? failure.message : 'Não foi possível registrar a curtida.'); }
    finally { liking.current = false; setPending(null); }
  };

  const setVisibility = async (note: CommunityNote, makePublic: boolean) => {
    if (visibilityPending !== null) return;
    setVisibilityPending(note.id);
    try {
      await NotesService.setVisibility(note.id, !makePublic);
      setNotes(current => current.map(row => row.id === note.id ? { ...row, isPrivate: !makePublic } : row));
    } catch (failure) {
      Alert.alert('Minhas notas', failure instanceof Error ? failure.message : 'Não foi possível alterar a visibilidade.');
    } finally { setVisibilityPending(null); }
  };

  const toggleVerse = (id: number) => setExpandedVerses(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const sendReport = async () => {
    if (reportNote === null || !reportReason || sendingReport) return;
    setSendingReport(true);
    setReportError(null);
    try {
      const result = await community.report(reportNote, reportReason);
      setReported(current => new Set([...current, reportNote]));
      setReportNote(null);
      Alert.alert('Denúncia registrada', result.alreadyReported ? 'Você já denunciou esta anotação.' : 'Obrigado por avisar. Sua denúncia foi registrada.');
    } catch (failure) {
      setReportError(failure instanceof Error ? failure.message : 'Não foi possível enviar. Tente novamente.');
    } finally { setSendingReport(false); }
  };

  const emptyText = noteId ? 'Esta anotação não está mais disponível.'
    : filtered ? 'Nenhuma nota encontrada com esses filtros.'
    : view === 'mine' ? 'Você ainda não tem notas. Toque em + para escrever a primeira.'
    : 'Ainda não há anotações públicas.';

  return <SafeAreaView style={[styles.screen, { backgroundColor: colors.screen }]}>
    <View style={[styles.header, { borderColor: colors.line }]}>
      <TouchableOpacity style={styles.back} accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()}>
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </TouchableOpacity>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{noteId ? 'Anotação pública' : 'Comunidade'}</Text>
      {!noteId && <TouchableOpacity style={styles.back} accessibilityRole="button"
        accessibilityLabel={filtered ? 'Filtros, há filtros ativos' : 'Filtros'} onPress={openFilters}>
        <Ionicons name="filter-outline" size={24} color={colors.text} />
        {filtered && <View style={[styles.filterDot, { backgroundColor: colors.blueDark, borderColor: colors.screen }]} />}
      </TouchableOpacity>}
      <CommunityBell color={colors.text} />
    </View>
    {!noteId && <>
      <View style={[styles.segment, { backgroundColor: colors.blueSoft }]} accessibilityRole="tablist">
        {VIEWS.map(option => {
          const selected = view === option.value;
          return <TouchableOpacity key={option.value} accessibilityRole="tab" accessibilityState={{ selected }}
            onPress={() => chooseView(option.value)}
            style={[styles.segmentItem, selected && { backgroundColor: colors.surface }]}>
            <Text numberOfLines={1} style={{ color: selected ? colors.blueDark : colors.muted, fontWeight: selected ? '700' : '500', fontSize: 14 }}>{option.label}</Text>
          </TouchableOpacity>;
        })}
      </View>
      {filtered && <View style={styles.activeFilters}>
        <Text numberOfLines={1} style={[styles.activeText, { color: colors.muted }]}>
          Filtro: {book ? book.name : kind === 'verse' ? 'com versículo' : 'sem versículo'}
        </Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Limpar filtros" style={styles.clearFilters}
          onPress={() => applyFilters('all', null)}>
          <Text style={{ color: colors.blueDark, fontWeight: '600' }}>Limpar</Text>
        </TouchableOpacity>
      </View>}
    </>}
    {loading ? <ActivityIndicator style={styles.status} color={colors.blueDark} /> : error ? (
      <TouchableOpacity style={styles.status} onPress={() => setAttempt(value => value + 1)} accessibilityRole="button">
        <Text style={{ color: colors.blueDark }}>Não foi possível carregar. Tentar novamente</Text>
      </TouchableOpacity>
    ) : <FlatList data={notes} extraData={[expandedVerses, reported, visibilityPending]} keyExtractor={note => String(note.id)} contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 100 }]}
      refreshing={false} onRefresh={() => setAttempt(value => value + 1)}
      ListEmptyComponent={<Text style={[styles.status, { color: colors.muted }]}>{emptyText}</Text>}
      onEndReached={() => { void loadMore(); }}
      onEndReachedThreshold={0.6}
      ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.status} color={colors.blueDark} accessibilityLabel="Carregando mais notas" />
        : moreError ? <TouchableOpacity style={styles.status} onPress={() => { void loadMore(true); }} accessibilityRole="button">
          <Text style={{ color: colors.blueDark }}>Não foi possível carregar mais. Tentar novamente</Text>
        </TouchableOpacity> : undefined}
      renderItem={({ item }) => {
        const mine = view === 'mine';
        const hasVerse = item.bookName != null;
        const interactive = !item.isPrivate && !item.hidden;
        return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          {mine ? <View style={styles.authorRow}>
            <Ionicons name={item.isPrivate ? 'lock-closed' : 'globe-outline'} size={18} color={colors.blueDark} />
            <View style={styles.authorDetails}>
              <Text style={[styles.authorName, { color: colors.text }]}>{item.isPrivate ? 'Privada' : 'Pública'}</Text>
              <Text style={[styles.authorDate, { color: colors.muted }]}>{new Date(item.createdAt).toLocaleDateString('pt-BR')}</Text>
            </View>
            <TouchableOpacity style={styles.reportButton} accessibilityRole="button" accessibilityLabel="Editar nota"
              onPress={() => router.push(`/note-editor?noteId=${item.id}` as Href)}>
              <Ionicons name="create-outline" size={22} color={colors.muted} />
            </TouchableOpacity>
          </View> : <View style={styles.authorRow}>
            <AuthorPhoto key={item.authorProfilePicture ?? ''} picture={item.authorProfilePicture} colors={colors} />
            <View style={styles.authorDetails}>
              <Text style={[styles.authorName, { color: colors.text }]}>
                {item.author || 'Leitor'}
                {item.own && <Text style={styles.ownLabel}> (você)</Text>}
              </Text>
              <Text style={[styles.authorDate, { color: colors.muted }]}>{new Date(item.createdAt).toLocaleDateString('pt-BR')}</Text>
            </View>
            {!item.own && <TouchableOpacity style={styles.reportButton} accessibilityRole="button"
              accessibilityLabel={reported.has(item.id) ? 'Anotação já denunciada' : 'Denunciar anotação'}
              disabled={reported.has(item.id)} accessibilityState={{ disabled: reported.has(item.id) }}
              onPress={() => { setReportReason(null); setReportError(null); setReportNote(item.id); }}>
              <Ionicons name={reported.has(item.id) ? 'flag' : 'flag-outline'} size={20} color={colors.muted} />
            </TouchableOpacity>}
          </View>}
          {mine && item.hidden && <Text style={{ color: colors.danger }}>Oculta da Comunidade pela moderação.</Text>}
          {hasVerse && <TouchableOpacity style={styles.verseButton} onPress={() => toggleVerse(item.id)} accessibilityRole="button"
            accessibilityState={{ expanded: expandedVerses.has(item.id) }} accessibilityHint="Mostra ou recolhe o texto do versículo">
            <Text style={[styles.reference, { color: colors.blueDark }]}>
              {item.bookName} {item.chapterNumber}{Array.isArray(item.verseNumbers) && item.verseNumbers.length ? `:${item.verseNumbers.join(', ')}` : ''}
            </Text>
            <Ionicons name={expandedVerses.has(item.id) ? 'chevron-up' : 'chevron-down'} size={18} color={colors.blueDark} />
          </TouchableOpacity>}
          {hasVerse && expandedVerses.has(item.id) && <Text selectable style={[styles.verseQuote, { color: colors.text, backgroundColor: colors.blueSoft }]}>
            {item.verseText?.trim() || 'Texto do versículo indisponível.'}
          </Text>}
          <FormattedNote selectable style={[styles.note, { color: colors.text }]} content={item.text} font={item.font} />
          {mine && <View style={styles.visibilityRow}>
            <Text style={[styles.visibilityLabel, { color: colors.text }]}>
              {item.isPrivate ? 'Privada: só você vê' : 'Pública: visível na Comunidade'}
            </Text>
            <Switch value={!item.isPrivate} disabled={visibilityPending !== null}
              onValueChange={makePublic => setVisibility(item, makePublic)}
              trackColor={{ false: colors.line, true: colors.blueDark }}
              accessibilityLabel="Nota pública" accessibilityHint="Ative para mostrar na Comunidade; desative para manter só para você" />
          </View>}
          {!item.hidden && <View style={styles.interactions}>
            {interactive && <>
              <TouchableOpacity style={styles.like} onPress={() => like(item)} disabled={pending === item.id}
                accessibilityRole="button" accessibilityState={{ selected: item.liked, disabled: pending === item.id }}
                accessibilityLabel={`${item.liked ? 'Retirar curtida' : 'Curtir'} · ${item.likes} curtidas`}>
                <Ionicons name={item.liked ? 'heart' : 'heart-outline'} size={22} color={item.liked ? (isDark ? '#FDA4AF' : '#BE123C') : colors.muted} />
                <Text style={{ color: colors.text, fontWeight: '600' }}>{item.likes}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.like} accessibilityRole="button" accessibilityLabel={`Comentários: ${item.comments ?? 0}`}
                onPress={() => router.push(`/community-comments?noteId=${item.id}` as Href)}>
                <Ionicons name="chatbubble-outline" size={21} color={colors.muted} />
                <Text style={{ color: colors.text, fontWeight: '600' }}>{item.comments ?? 0}</Text>
              </TouchableOpacity>
            </>}
            <TouchableOpacity style={styles.like} accessibilityRole="button" accessibilityLabel="Compartilhar nota"
              onPress={() => setShareNote(item)}>
              <Ionicons name="share-social-outline" size={21} color={colors.muted} />
              <Text style={{ color: colors.text, fontWeight: '600' }}>Compartilhar</Text>
            </TouchableOpacity>
          </View>}
        </View>;
      }} />}
    {!noteId && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Nova nota" style={[styles.fab, { backgroundColor: colors.blueDark, bottom: insets.bottom + 20 }]}
      onPress={() => router.push('/note-editor?free=1' as Href)}>
      <Ionicons name="add" size={28} color={isDark ? colors.screen : '#fff'} />
    </TouchableOpacity>}
    <ShareNoteModal note={shareNote} onClose={() => setShareNote(null)} />
    <Modal visible={panel !== null} transparent animationType="slide" onRequestClose={() => setPanel(panel === 'books' ? 'filters' : null)}>
      <View style={styles.sheetOverlay}>
        <TouchableOpacity style={styles.sheetBackdrop} accessibilityLabel="Fechar filtros" accessibilityRole="button" onPress={() => setPanel(null)} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16 }]}>
          {panel === 'books' ? <>
            <View style={styles.sheetHeader}>
              <TouchableOpacity style={styles.back} accessibilityRole="button" accessibilityLabel="Voltar aos filtros" onPress={() => setPanel('filters')}>
                <Ionicons name="arrow-back" size={22} color={colors.text} />
              </TouchableOpacity>
              <Text accessibilityRole="header" style={[styles.sheetTitle, { color: colors.text }]}>Livro</Text>
            </View>
            {booksError ? <TouchableOpacity style={styles.reasonOption} accessibilityRole="button" onPress={openBookList}>
              <Text style={{ color: colors.blueDark }}>Não foi possível carregar. Tentar novamente</Text>
            </TouchableOpacity> : books === null ? <ActivityIndicator style={styles.status} color={colors.blueDark} /> : (
              <ScrollView style={styles.sheetList}>
                <TouchableOpacity style={styles.reasonOption} accessibilityRole="radio" accessibilityState={{ checked: !draftBook }} onPress={() => chooseDraftBook(null)}>
                  <Ionicons name={!draftBook ? 'radio-button-on' : 'radio-button-off'} size={22} color={colors.blueDark} />
                  <Text style={[styles.reasonLabel, { color: colors.text }]}>Todos os livros</Text>
                </TouchableOpacity>
                {books.length === 0 && <Text style={{ color: colors.muted, paddingVertical: 8 }}>Nenhuma nota com versículo ainda.</Text>}
                {books.map(option => <TouchableOpacity key={option.bookId} style={styles.reasonOption} accessibilityRole="radio"
                  accessibilityState={{ checked: draftBook?.id === option.bookId }} onPress={() => chooseDraftBook({ id: option.bookId, name: option.name })}>
                  <Ionicons name={draftBook?.id === option.bookId ? 'radio-button-on' : 'radio-button-off'} size={22} color={colors.blueDark} />
                  <Text style={[styles.reasonLabel, { color: colors.text }]}>{option.name} ({option.count})</Text>
                </TouchableOpacity>)}
              </ScrollView>
            )}
          </> : <>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={[styles.sheetTitle, styles.sheetTitleMain, { color: colors.text }]}>Filtros</Text>
            </View>
            <Text style={[styles.sheetSection, { color: colors.muted }]}>Tipo de nota</Text>
            {KINDS.map(option => <TouchableOpacity key={option.value} style={styles.reasonOption} accessibilityRole="radio"
              accessibilityState={{ checked: draftKind === option.value }} onPress={() => chooseDraftKind(option.value)}>
              <Ionicons name={draftKind === option.value ? 'radio-button-on' : 'radio-button-off'} size={22} color={colors.blueDark} />
              <Text style={[styles.reasonLabel, { color: colors.text }]}>{option.value === 'all' ? 'Todas as notas' : option.label}</Text>
            </TouchableOpacity>)}
            {draftKind !== 'free' && <>
              <Text style={[styles.sheetSection, { color: colors.muted }]}>Livro</Text>
              <TouchableOpacity style={styles.reasonOption} accessibilityRole="button"
                accessibilityLabel={`Livro: ${draftBook ? draftBook.name : 'todos os livros'}`} onPress={openBookList}>
                <Ionicons name="book-outline" size={22} color={colors.blueDark} />
                <Text style={[styles.reasonLabel, { color: colors.text }]}>{draftBook ? draftBook.name : 'Todos os livros'}</Text>
                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </TouchableOpacity>
            </>}
            <View style={styles.sheetActions}>
              <TouchableOpacity style={styles.reportAction} accessibilityRole="button" onPress={() => applyFilters('all', null)}>
                <Text style={{ color: colors.muted, fontWeight: '600' }}>Limpar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.applyButton, { backgroundColor: colors.blueDark }]} accessibilityRole="button"
                onPress={() => applyFilters(draftKind, draftBook)}>
                <Text style={{ color: isDark ? colors.screen : '#fff', fontWeight: '700' }}>Aplicar</Text>
              </TouchableOpacity>
            </View>
          </>}
        </View>
      </View>
    </Modal>
    <Modal visible={reportNote !== null} transparent animationType="fade" onRequestClose={() => { if (!sendingReport) setReportNote(null); }}>
      <View style={styles.reportOverlay}>
        <View accessibilityViewIsModal style={[styles.reportDialog, { backgroundColor: colors.surface }]}>
          <Text style={[styles.title, styles.reportTitle, { color: colors.text }]} accessibilityRole="header">Denunciar anotação</Text>
          <Text style={{ color: colors.muted }}>Selecione o motivo da denúncia.</Text>
          <ScrollView style={styles.reportOptions} keyboardShouldPersistTaps="handled">
            {REPORT_OPTIONS.map(option => <TouchableOpacity key={option.reason} style={styles.reasonOption}
              accessibilityRole="radio" accessibilityState={{ checked: reportReason === option.reason }}
              disabled={sendingReport} onPress={() => setReportReason(option.reason)}>
              <Ionicons name={reportReason === option.reason ? 'radio-button-on' : 'radio-button-off'} size={22} color={colors.blueDark} />
              <Text style={[styles.reasonLabel, { color: colors.text }]}>{option.label}</Text>
            </TouchableOpacity>)}
          </ScrollView>
          {reportError && <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{reportError}</Text>}
          <View style={styles.reportActions}>
            <TouchableOpacity style={styles.reportAction} accessibilityRole="button" disabled={sendingReport} onPress={() => setReportNote(null)}>
              <Text style={{ color: colors.muted }}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.reportAction} accessibilityRole="button" disabled={!reportReason || sendingReport} onPress={sendReport}>
              <Text style={{ color: reportReason ? colors.blueDark : colors.muted, fontWeight: '700' }}>{sendingReport ? 'Enviando…' : 'Enviar denúncia'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { paddingHorizontal: 12, minHeight: 60, borderBottomWidth: 1, flexDirection: 'row', gap: 8, alignItems: 'center' },
  back: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }, title: { fontSize: 21, fontWeight: '700', flex: 1 },
  segment: { flexDirection: 'row', marginHorizontal: 20, marginTop: 12, padding: 4, borderRadius: 14, gap: 4 },
  segmentItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 11 },
  activeFilters: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginTop: 4, minHeight: 44, gap: 8 },
  activeText: { flex: 1, fontSize: 14 },
  clearFilters: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  filterDot: { position: 'absolute', top: 9, right: 9, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  visibilityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 },
  visibilityLabel: { flex: 1, fontSize: 14 },
  fab: { position: 'absolute', right: 20, width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  sheetOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' },
  sheetBackdrop: { flex: 1 },
  sheet: { maxHeight: '85%', paddingHorizontal: 20, paddingTop: 8, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 52 },
  sheetTitle: { fontSize: 18, fontWeight: '700', flex: 1 }, sheetTitleMain: { paddingLeft: 4 },
  sheetSection: { fontSize: 13, fontWeight: '600', marginTop: 8, marginBottom: 2 },
  sheetList: { flexGrow: 0 },
  sheetActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, marginTop: 12 },
  applyButton: { minHeight: 44, paddingHorizontal: 24, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 20, gap: 12 }, card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 6 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  authorPhoto: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  authorImage: { width: '100%', height: '100%' },
  authorDetails: { flex: 1, gap: 2 }, authorName: { fontSize: 15, fontWeight: '700' }, ownLabel: { fontWeight: '400' }, authorDate: { fontSize: 12 },
  verseButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 44, gap: 8 },
  reference: { flexShrink: 1, fontSize: 15, fontWeight: '700' },
  verseQuote: { padding: 12, borderRadius: 8, fontSize: 15, lineHeight: 23 },
  note: { fontSize: 16, lineHeight: 25, marginVertical: 8 },
  like: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 44, minWidth: 48, gap: 8 },
  interactions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  status: { padding: 20, textAlign: 'center', alignSelf: 'center' },
  reportButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  reportOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#0008' },
  reportDialog: { width: '100%', maxWidth: 440, maxHeight: '90%', padding: 20, gap: 12, borderRadius: 16 },
  reportTitle: { flex: 0 }, reportOptions: { flexGrow: 0, flexShrink: 1 },
  reasonOption: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  reasonLabel: { flex: 1, fontSize: 15 },
  reportActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 12 },
  reportAction: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center' },
});
