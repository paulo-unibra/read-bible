import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { getFocusColors } from '../constants/design';
import { useTheme } from '../hooks/theme-context';
import Alert from '../services/AppFeedback';
import auth from '../services/AuthService';
import { community, type CommunityNote } from '../services/CommunityService';
import { shareNoteImage } from '../services/NoteShareService';
import tamagoshiService from '../services/TamagoshiService';
import { cleanVerseText, noteReference } from '../utils/noteShare';
import FormattedNote from './FormattedNote';

// A imagem tem cores fixas: o resultado é o mesmo em tema claro ou escuro.
const INK = '#1B2733';
const ACCENT = '#1565A8';
const QUOTE_BACKGROUND = '#EAF4FC';
const CARD_WIDTH = 340;

type ShareableNote = Pick<CommunityNote, 'bookName' | 'chapterNumber' | 'verseNumbers' | 'verseText' | 'text' | 'font'>;

/** A nota como aparece na Comunidade: referência, versículo (se houver) e o texto formatado. */
function NoteImage({ note }: { note: ShareableNote }) {
  const reference = noteReference(note);
  const verse = cleanVerseText(note.verseText);
  return (
    <View style={card.root}>
      <View style={card.accent} />
      <View style={card.body}>
        {reference && <Text style={card.reference}>{reference}</Text>}
        {reference && verse.length > 0 && <Text style={card.quote}>{verse}</Text>}
        <FormattedNote content={note.text} font={note.font} style={card.note} />
      </View>
      <View style={card.footer}>
        <View style={card.logo}><Ionicons name="book" size={18} color="#FFFFFF" /></View>
        <View style={card.footerText}>
          <Text style={card.brand}>Bíblia em Foco</Text>
          <Text style={card.cta}>Baixe o app na Google Play e na App Store</Text>
        </View>
      </View>
    </View>
  );
}

export default function ShareNoteModal({ note, onClose }: { note: CommunityNote | null; onClose: () => void }) {
  const { isDark } = useTheme();
  const colors = getFocusColors(isDark);
  const insets = useSafeAreaInsets();
  const viewShot = useRef<ViewShotRef>(null);
  const [sharing, setSharing] = useState(false);

  const share = async () => {
    if (!note || sharing) return;
    setSharing(true);
    try {
      const uri = await viewShot.current?.capture?.();
      if (!uri) throw new Error('Não foi possível gerar a imagem da nota.');
      if ((await shareNoteImage(uri)) === 'dismissed') return;

      // A imagem já foi para o sistema: o registro dos pontos não pode desfazer isso.
      try {
        const result = await community.share(note.id);
        const userId = auth.getUser()?.id;
        if (result.awarded && userId != null) void tamagoshiService.sync(userId).catch(() => {});
        if (result.reason === 'daily_limit') {
          Alert.alert('Compartilhado', 'Você já ganhou pontos por 3 notas compartilhadas hoje. Amanhã tem mais.');
        }
      } catch {
        Alert.alert('Compartilhado', 'A nota foi enviada, mas não foi possível registrar os pontos agora.');
      }
      onClose();
    } catch (failure) {
      Alert.alert('Compartilhar', failure instanceof Error ? failure.message : 'Não foi possível compartilhar a nota.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <Modal visible={note !== null} transparent animationType="slide" onRequestClose={() => { if (!sharing) onClose(); }}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} accessibilityRole="button" accessibilityLabel="Fechar" disabled={sharing} onPress={onClose} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Compartilhar nota</Text>
            <TouchableOpacity style={styles.close} accessibilityRole="button" accessibilityLabel="Fechar" disabled={sharing} onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={[styles.preview, { backgroundColor: colors.blueSoft }]} contentContainerStyle={styles.previewContent}>
            {note && (
              <ViewShot ref={viewShot} options={{ format: 'png', quality: 1, result: 'tmpfile' }}>
                <NoteImage note={note} />
              </ViewShot>
            )}
          </ScrollView>
          <Text style={[styles.hint, { color: colors.muted }]}>
            Ao compartilhar, seu Tamagoshi ganha 3 pontos (até 3 notas por dia, uma vez por nota).
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: sharing, disabled: sharing }} disabled={sharing}
            style={[styles.button, { backgroundColor: colors.blueDark, opacity: sharing ? 0.7 : 1 }]} onPress={share}>
            {sharing ? <ActivityIndicator color={isDark ? colors.screen : '#fff'} />
              : <Ionicons name="share-social" size={20} color={isDark ? colors.screen : '#fff'} />}
            <Text style={[styles.buttonText, { color: isDark ? colors.screen : '#fff' }]}>{sharing ? 'Preparando…' : 'Compartilhar'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const card = StyleSheet.create({
  root: { width: CARD_WIDTH, backgroundColor: '#FFFFFF' },
  accent: { height: 6, backgroundColor: ACCENT },
  body: { padding: 24, gap: 12 },
  reference: { color: ACCENT, fontSize: 17, fontWeight: '700' },
  quote: { color: INK, backgroundColor: QUOTE_BACKGROUND, padding: 14, borderRadius: 10, fontSize: 16, lineHeight: 24 },
  note: { color: INK, fontSize: 18, lineHeight: 28 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingVertical: 16, borderTopWidth: 1, borderTopColor: '#DCE6EE' },
  logo: { width: 34, height: 34, borderRadius: 17, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  footerText: { flex: 1, gap: 2 },
  brand: { color: INK, fontSize: 15, fontWeight: '700' },
  cta: { color: '#55616A', fontSize: 12 },
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' },
  backdrop: { flex: 1 },
  sheet: { maxHeight: '90%', paddingHorizontal: 20, paddingTop: 8, borderTopLeftRadius: 20, borderTopRightRadius: 20, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  title: { flex: 1, fontSize: 18, fontWeight: '700' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  preview: { flexGrow: 0, borderRadius: 14 },
  previewContent: { padding: 16, alignItems: 'center' },
  hint: { fontSize: 13, lineHeight: 19 },
  button: { minHeight: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonText: { fontSize: 16, fontWeight: '700' },
});
