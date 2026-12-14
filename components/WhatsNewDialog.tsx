import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getFocusColors } from '../constants/design';
import { releaseNotes } from '../constants/releaseNotes';
import { useThemeCustom } from '../hooks/theme-context';
import DatabaseService from '../services/DatabaseService';

const version = Constants.expoConfig?.version;
const notes = version ? releaseNotes[version] : undefined;
const seenKey = notes?.length ? `whats-new:seen:${version}` : null;

export default function WhatsNewDialog() {
  const { theme, loading } = useThemeCustom();
  const colors = getFocusColors(theme === 'dark');
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!seenKey || loading) return;

    let active = true;
    AsyncStorage.getItem(seenKey).then(async seen => {
      if (!active || seen !== null) return;
      const bibles = await DatabaseService.getBibles();
      if (active && bibles.some(bible => bible.isDownloaded)) setVisible(true);
    }).catch(() => {
      // Não bloquear a abertura do app se o armazenamento estiver indisponível.
    });
    return () => { active = false; };
  }, [loading]);

  const markSeen = useCallback(() => {
    if (seenKey) void AsyncStorage.setItem(seenKey, '1').catch(() => {});
  }, []);

  const close = () => setVisible(false);

  if (!visible || !notes) return null;

  return (
    <Modal transparent visible animationType="none" onShow={markSeen} onRequestClose={close}>
      <View style={[styles.backdrop, {
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 16,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
      }]}>
        <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: colors.screen }]}>
          <View style={styles.header}>
            <View style={[styles.icon, { backgroundColor: colors.blueSoft }]}>
              <Ionicons name="sparkles-outline" size={23} color={colors.blueDark} />
            </View>
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>O que há de novo</Text>
              <Text style={[styles.description, { color: colors.muted }]}>Versão {version}</Text>
            </View>
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.notes}>
            {notes.map(note => (
              <View key={note.title} style={[styles.note, { backgroundColor: colors.surface }]}>
                <Text accessibilityRole="header" style={[styles.noteTitle, { color: colors.text }]}>{note.title}</Text>
                <Text style={[styles.description, { color: colors.muted }]}>{note.description}</Text>
              </View>
            ))}
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: colors.line }]}>
            <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
              <Text style={styles.buttonText}>Continuar</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  panel: { width: '100%', maxWidth: 480, maxHeight: '100%', flexShrink: 1, borderRadius: 24, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20, paddingBottom: 14 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1 },
  title: { fontSize: 22, fontWeight: '700' },
  description: { fontSize: 14, lineHeight: 20 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  notes: { paddingHorizontal: 20, paddingBottom: 16, gap: 10 },
  note: { padding: 12, borderRadius: 12, gap: 4 },
  noteTitle: { fontSize: 15, fontWeight: '700' },
  footer: { paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth },
  button: { minHeight: 44, padding: 12, backgroundColor: '#076B9D', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
