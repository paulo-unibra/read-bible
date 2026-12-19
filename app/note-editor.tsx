import Alert from '../services/AppFeedback';
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import AuthService from "../services/AuthService";
import NotesService, { type NoteRecord } from "../services/NotesService";
import { community } from "../services/CommunityService";
import FormattedNote, { noteFontFamily } from '../components/FormattedNote';
import { formatNoteSelection, type NoteFont, type NoteMarker, type NoteSelection } from '../utils/noteFormatting';

const FORMATS = [
  { marker: '**', glyph: 'N', label: 'Negrito', style: { fontWeight: '700' } },
  { marker: '*', glyph: 'I', label: 'Itálico', style: { fontStyle: 'italic' } },
  { marker: '__', glyph: 'S', label: 'Sublinhado', style: { textDecorationLine: 'underline' } },
] as const;
const FONTS = [
  { value: 'default', label: 'Padrão' }, { value: 'serif', label: 'Serifada' }, { value: 'mono', label: 'Mono' },
] as const;

export default function NoteEditorScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const bookId = parseInt(params.bookId as string);
  const bookName = params.bookName as string;
  const chapterNumber = parseInt(params.chapterNumber as string);
  const verseNumber = parseInt(params.verseNumber as string);
  const verseText = params.verseText as string;
  const noteId = params.noteId ? (params.noteId as string) : null;
  // Nota criada na Comunidade, sem versículo.
  const isNewFreeNote = params.free === "1";

  const [noteText, setNoteText] = useState("");
  const [font, setFont] = useState<NoteFont>('default');
  const [preview, setPreview] = useState(false);
  const [showFonts, setShowFonts] = useState(false);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const selection = useRef<NoteSelection>({ start: 0, end: 0 });
  const [nextSelection, setNextSelection] = useState<NoteSelection>();
  const [isNotePrivate, setIsNotePrivate] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [isEditingExistingNote, setIsEditingExistingNote] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [currentNoteId, setCurrentNoteId] = useState<string | null>(noteId);
  // Nota aberta pelo id (ex.: em "Minhas notas"): é ela que diz se tem versículo.
  const [loadedNote, setLoadedNote] = useState<NoteRecord | null>(null);
  const isFree = isNewFreeNote || (loadedNote !== null && loadedNote.bookId === null);

  useEffect(() => {
    let active = true;
    const loadExistingNote = async () => {
      if (isNewFreeNote) {
        setLoading(false);
        return;
      }
      try {
        const existingNote: NoteRecord | undefined = noteId
          ? await NotesService.getNote(noteId)
          : (await NotesService.getNotesByChapter(bookId, chapterNumber, true))
              .find(note => note.verseNumbers.length === 1 && note.verseNumbers[0] === verseNumber);
        if (active && existingNote) {
          setLoadedNote(existingNote);
          setNoteText(existingNote.note);
          setFont(existingNote.font ?? 'default');
          setIsNotePrivate(existingNote.isPrivate);
          setIsEditingExistingNote(true);
          setCurrentNoteId(existingNote.id.toString());
        }
      } catch (error) {
        console.error("Error loading note:", error);
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadExistingNote();
    return () => { active = false; };
  }, [bookId, chapterNumber, noteId, verseNumber, isNewFreeNote]);

  useEffect(() => {
    if (!nextSelection) return;
    const frame = requestAnimationFrame(() => setNextSelection(undefined));
    return () => cancelAnimationFrame(frame);
  }, [nextSelection]);

  const applyFormat = (marker: NoteMarker) => {
    if (preview) return;
    const formatted = formatNoteSelection(noteText, selection.current, marker);
    selection.current = formatted.selection;
    setNoteText(formatted.text);
    setNextSelection(formatted.selection);
    input.current?.focus();
  };

  const saveNote = async () => {
    if (!noteText.trim()) {
      Alert.alert("Atenção", "Digite uma anotação antes de salvar.");
      return;
    }

    if (!AuthService.isAuthenticated()) {
      Alert.alert("Erro", "Você precisa estar logado para salvar anotações.");
      return;
    }

    setSavingNote(true);
    Keyboard.dismiss();

    try {
      if (currentNoteId) {
        // Uma nota aberta a partir de um versículo pode abranger outros também.
        await NotesService.updateNote(currentNoteId, noteText.trim(), isNotePrivate, font);
      } else if (isNewFreeNote) {
        await NotesService.saveFreeNote(noteText.trim(), isNotePrivate, font);
        community.showMineNext();
      } else {
        const cleanVerseText = verseText
          .replace(/[✚ℕ]/g, "")
          .replace(/\s{2,}/g, " ")
          .replace(/\s+([.,;:!?])/g, "$1")
          .trim();

        await NotesService.saveNote(
          bookId,
          bookName,
          chapterNumber,
          [verseNumber],
          `${verseNumber} - ${cleanVerseText}`,
          noteText.trim(),
          isNotePrivate,
          font,
        );
      }

      Alert.alert("Sucesso", "Anotação salva com sucesso!", [
        {
          text: "OK",
          onPress: () => router.back(),
        },
      ]);
    } catch (error) {
      console.error("Error saving note:", error);
      Alert.alert("Erro", "Não foi possível salvar a anotação");
    } finally {
      setSavingNote(false);
    }
  };

  const deleteNote = async () => {
    Alert.alert(
      "Excluir Anotação",
      "Tem certeza que deseja excluir esta anotação?",
      [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              if (currentNoteId) {
                // Se temos o ID da nota, deletar diretamente
                await NotesService.deleteNote(currentNoteId);
                Alert.alert("Sucesso", "Anotação excluída com sucesso!", [
                  {
                    text: "OK",
                    onPress: () => router.back(),
                  },
                ]);
              } else {
                // Fallback: buscar a nota por referência
                const notes = await NotesService.getNotesByChapter(
                  bookId,
                  chapterNumber,
                );
                const note = notes.find((n) =>
                  n.verseNumbers.includes(verseNumber),
                );

                if (note) {
                  await NotesService.deleteNote(note.id.toString());
                  Alert.alert("Sucesso", "Anotação excluída com sucesso!", [
                    {
                      text: "OK",
                      onPress: () => router.back(),
                    },
                  ]);
                }
              }
            } catch (error) {
              console.error("Error deleting note:", error);
              Alert.alert("Erro", "Não foi possível excluir a anotação");
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2196F3" />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return <SafeAreaView style={styles.container}>
      <View style={styles.loadingContainer}>
        <Text>Não foi possível carregar a anotação.</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.backButton} onPress={() => router.back()}>
          <Text>Voltar</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboardView}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={24} color="#222" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{isFree ? (isEditingExistingNote ? "Nota" : "Nova nota") : "Anotação"}</Text>
          <TouchableOpacity
            onPress={saveNote}
            disabled={savingNote || !noteText.trim()}
            style={[
              styles.saveButton,
              (!noteText.trim() || savingNote) && styles.saveButtonDisabled,
            ]}
          >
            {savingNote ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.saveButtonText}>Salvar</Text>
            )}
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.formatBar}>
            {FORMATS.map(format => (
              <TouchableOpacity key={format.marker} style={styles.formatButton} accessibilityRole="button"
                accessibilityLabel={format.label} accessibilityState={{ disabled: preview }} disabled={preview}
                onPress={() => applyFormat(format.marker)}>
                <Text style={[styles.formatLabel, format.style, preview && styles.formatDisabled]}>{format.glyph}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.formatButton} accessibilityRole="button" accessibilityState={{ expanded: showFonts }}
              onPress={() => setShowFonts(value => !value)}><Text style={styles.formatLabel}>Fonte</Text></TouchableOpacity>
            <TouchableOpacity style={styles.formatButton} accessibilityRole="button" accessibilityState={{ selected: preview }}
              onPress={() => { if (!preview) Keyboard.dismiss(); setPreview(value => !value); }}>
              <Text style={[styles.formatLabel, styles.previewLabel]}>{preview ? 'Editar' : 'Prévia'}</Text>
            </TouchableOpacity>
          </View>
          {showFonts && <View style={styles.fontOptions}>
            {FONTS.map(option => (
              <TouchableOpacity key={option.value} accessibilityRole="button" accessibilityState={{ selected: font === option.value }}
                style={[styles.formatButton, font === option.value && styles.selectedFont]}
                onPress={() => { setFont(option.value); setShowFonts(false); }}>
                <Text style={[styles.formatLabel, { fontFamily: noteFontFamily(option.value) }]}>{option.label}</Text>
              </TouchableOpacity>
            ))}
          </View>}
          {preview ? (
            <FormattedNote content={noteText.trim() || 'Sua anotação aparecerá aqui.'} font={font} style={styles.noteInput} />
          ) : <TextInput
            ref={input}
            style={[styles.noteInput, { fontFamily: noteFontFamily(font) }]}
            placeholder={isFree ? "Compartilhe uma reflexão…" : "O que você gostaria de dizer?"}
            placeholderTextColor="#999"
            multiline
            numberOfLines={6}
            value={noteText}
            onChangeText={setNoteText}
            selection={nextSelection}
            onSelectionChange={({ nativeEvent }) => { selection.current = nativeEvent.selection; }}
            textAlignVertical="top"
            autoFocus
          />}

          {/* Toggle Privado/Público */}
          <TouchableOpacity
            style={styles.privacyToggle}
            onPress={() => setIsNotePrivate(!isNotePrivate)}
            accessibilityRole="switch"
            accessibilityState={{ checked: isNotePrivate }}
            accessibilityLabel="Anotação privada"
          >
            <View style={styles.privacyToggleIcon}>
              <Ionicons
                name={isNotePrivate ? "lock-closed" : "globe-outline"}
                size={18}
                color="#222"
              />
            </View>
            <Text style={styles.privacyToggleText}>
              {isNotePrivate ? "Privada · só você" : "Pública · visível na comunidade"}
            </Text>
          </TouchableOpacity>

          {/* Versículo selecionado (notas livres não têm) */}
          {!isFree && <View style={styles.selectedVerseContainer}>
            <Text style={styles.selectedVerseNumber}>{loadedNote?.verseNumbers.join(", ") ?? verseNumber}</Text>
            <Text style={styles.selectedVerseText}>
              {(loadedNote?.verseText ?? verseText ?? "").replace(/[✚ℕ]/g, "").trim()}
            </Text>
            <Text style={styles.selectedVerseReference}>
              {loadedNote?.bookName ?? bookName} {loadedNote?.chapterNumber ?? chapterNumber}:{loadedNote?.verseNumbers.join(", ") ?? verseNumber}
            </Text>
          </View>}

          {/* Botão de excluir (apenas se estiver editando) */}
          {isEditingExistingNote && (
            <TouchableOpacity style={styles.deleteButton} onPress={deleteNote}>
              <Ionicons name="trash-outline" size={20} color="#f44336" />
              <Text style={styles.deleteButtonText}>Excluir Anotação</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  formatBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, paddingBottom: 6 },
  formatButton: { minHeight: 44, minWidth: 44, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  formatLabel: { color: '#232C36', fontSize: 15, fontWeight: '600' },
  formatDisabled: { color: '#737B84' },
  previewLabel: { color: '#1565A8' },
  fontOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 8 },
  selectedFont: { backgroundColor: '#E4F0FB' },
  container: {
    flex: 1,
    backgroundColor: "#fff",
  },
  keyboardView: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#222",
    flex: 1,
    textAlign: "center",
    marginHorizontal: 16,
  },
  saveButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: "#2196F3",
  },
  saveButtonDisabled: {
    opacity: 0.5,
  },
  saveButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#fff",
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  noteInput: {
    borderWidth: 1,
    borderColor: "#e0e0e0",
    borderRadius: 12,
    padding: 16,
    fontSize: 15,
    minHeight: 120,
    marginTop: 16,
    marginBottom: 12,
    backgroundColor: "#f5f5f5",
    color: "#222",
  },
  privacyToggle: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  privacyToggleIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#f0f0f0",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  privacyToggleText: {
    fontSize: 15,
    fontWeight: "500",
    color: "#222",
  },
  selectedVerseContainer: {
    borderRadius: 12,
    padding: 16,
    marginTop: 8,
    marginBottom: 16,
    backgroundColor: "#f5f5f5",
    borderLeftWidth: 4,
    borderLeftColor: "#2196F3",
  },
  selectedVerseNumber: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 4,
    color: "#2196F3",
  },
  selectedVerseText: {
    fontSize: 15,
    lineHeight: 22,
    color: "#666",
    marginBottom: 8,
  },
  selectedVerseReference: {
    fontSize: 12,
    marginTop: 8,
    fontWeight: "500",
    color: "#999",
  },
  deleteButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#f44336",
    marginBottom: 32,
  },
  deleteButtonText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#f44336",
    marginLeft: 8,
  },
});
