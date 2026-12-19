import AuthService, { API_URL } from "./AuthService";
import type { NoteFont } from '../utils/noteFormatting';

export interface VerseNote {
  id: number;
  userId: number;
  bookId: number;
  bookName: string;
  chapterNumber: number;
  verseNumbers: number[];
  verseText: string;
  note: string;
  font?: NoteFont;
  isPrivate: boolean;
  communityHidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

// Qualquer nota do usuário; em notas livres (sem versículo) o livro, o capítulo e o texto são nulos.
export interface NoteRecord {
  id: number;
  bookId: number | null;
  bookName: string | null;
  chapterNumber: number | null;
  verseNumbers: number[];
  verseText: string | null;
  note: string;
  font?: NoteFont;
  isPrivate: boolean;
  communityHidden?: boolean;
}

// O servidor pode devolver a lista de versículos como texto JSON, lista ou valor isolado.
function toVerseNumbers(value: unknown): number[] {
  let verses = value;
  for (let depth = 0; depth < 2 && typeof verses === "string"; depth++) {
    try { verses = JSON.parse(verses); } catch { return []; }
  }
  if (Array.isArray(verses)) return verses.map(Number).filter(Number.isFinite);
  return typeof verses === "number" ? [verses] : [];
}

class NotesService {
  private async authorized(path: string, method: string, body?: object): Promise<any> {
    const token = AuthService.getToken();
    if (!token) throw new Error("Usuário não autenticado");
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result?.message || "Não foi possível concluir a operação");
    return result.data;
  }

  async getNote(noteId: string | number): Promise<NoteRecord> {
    const note = await this.authorized(`/notes/${noteId}`, "GET");
    return { ...note, verseNumbers: toVerseNumbers(note.verseNumbers) };
  }

  // Nota sem versículo, criada direto na Comunidade. Pública por padrão.
  async saveFreeNote(note: string, isPrivate: boolean, font?: NoteFont): Promise<NoteRecord> {
    const saved = await this.authorized("/notes", "POST", { note, isPrivate, font });
    return { ...saved, verseNumbers: [] };
  }

  async setVisibility(noteId: number | string, isPrivate: boolean): Promise<void> {
    await this.authorized(`/notes/${noteId}`, "PUT", { isPrivate });
  }

  async updateNote(noteId: string, note: string, isPrivate: boolean, font?: NoteFont): Promise<void> {
    const token = AuthService.getToken();
    if (!token) throw new Error("Usuário não autenticado");

    const response = await fetch(`${API_URL}/notes/${noteId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ note, isPrivate, font }),
    });

    if (!response.ok) throw new Error("Não foi possível atualizar a anotação");
  }

  // Salvar ou atualizar uma anotação
  async saveNote(
    bookId: number,
    bookName: string,
    chapterNumber: number,
    verseNumbers: number[],
    verseText: string,
    note: string,
    isPrivate?: boolean,
    font?: NoteFont,
  ): Promise<VerseNote> {
    try {
      const token = await AuthService.getToken();
      if (!token) {
        throw new Error("Usuário não autenticado");
      }

      const response = await fetch(`${API_URL}/notes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookId,
          bookName,
          chapterNumber,
          verseNumbers,
          verseText,
          note,
          isPrivate,
          font,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Erro ao salvar anotação");
      }

      return result.data;
    } catch (error) {
      console.error("Erro ao salvar anotação:", error);
      throw error;
    }
  }

  // Buscar todas as anotações
  async getAllNotes(): Promise<VerseNote[]> {
    try {
      const token = await AuthService.getToken();
      if (!token) {
        return [];
      }

      const response = await fetch(`${API_URL}/notes`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Erro ao buscar anotações");
      }

      // Garantir que verseNumbers seja sempre um array
      const notes = (result.data || [])
        // Notas livres (sem versículo) não aparecem nas telas de versículos.
        .filter((note: any) => note.bookId != null)
        .map((note: any) => {
        let verseNumbers = note.verseNumbers;

        // Se for string, parsear
        if (typeof verseNumbers === "string") {
          try {
            verseNumbers = JSON.parse(verseNumbers);
            // Se o resultado do parse ainda for string (JSON duplo), parsear novamente
            if (typeof verseNumbers === "string") {
              verseNumbers = JSON.parse(verseNumbers);
            }
          } catch (e) {
            console.error("Erro ao parsear verseNumbers:", e, note);
            verseNumbers = [];
          }
        }

        // Se não for array, converter para array
        if (!Array.isArray(verseNumbers)) {
          verseNumbers = [verseNumbers];
        }

        return {
          ...note,
          verseNumbers,
        };
      });

      return notes;
    } catch (error) {
      console.error("Erro ao buscar anotações:", error);
      return [];
    }
  }

  // Buscar anotação específica por referência
  async getNoteByReference(
    bookId: number,
    chapterNumber: number,
    verseNumbers: number[],
  ): Promise<VerseNote | null> {
    try {
      const notes = await this.getNotesByChapter(bookId, chapterNumber);

      // Procurar nota que contenha exatamente esses versículos
      const note = notes.find(
        (n) =>
          n.verseNumbers.length === verseNumbers.length &&
          n.verseNumbers.every((v) => verseNumbers.includes(v)),
      );

      return note || null;
    } catch (error) {
      console.error("Erro ao buscar anotação:", error);
      return null;
    }
  }

  // Buscar anotações de um capítulo específico
  async getNotesByChapter(
    bookId: number,
    chapterNumber: number,
    requireSuccess = false,
  ): Promise<VerseNote[]> {
    try {
      const token = await AuthService.getToken();
      if (!token) {
        return [];
      }

      const response = await fetch(
        `${API_URL}/notes/chapter/${bookId}/${chapterNumber}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Erro ao buscar anotações do capítulo",
        );
      }

      // Garantir que verseNumbers seja sempre um array
      const notes = (result.data || []).map((note: any) => {
        let verseNumbers = note.verseNumbers;

        // Se for string, parsear
        if (typeof verseNumbers === "string") {
          try {
            verseNumbers = JSON.parse(verseNumbers);
            // Se o resultado do parse ainda for string (JSON duplo), parsear novamente
            if (typeof verseNumbers === "string") {
              verseNumbers = JSON.parse(verseNumbers);
            }
          } catch (e) {
            console.error("Erro ao parsear verseNumbers:", e, note);
            verseNumbers = [];
          }
        }

        // Se não for array, converter para array
        if (!Array.isArray(verseNumbers)) {
          verseNumbers = [verseNumbers];
        }

        return {
          ...note,
          verseNumbers,
        };
      });

      return notes;
    } catch (error) {
      console.error("Erro ao buscar anotações do capítulo:", error);
      if (requireSuccess) throw error;
      return [];
    }
  }

  // Buscar anotações de um livro
  async getNotesByBook(bookId: number): Promise<VerseNote[]> {
    try {
      const allNotes = await this.getAllNotes();
      return allNotes.filter((n) => n.bookId === bookId);
    } catch (error) {
      console.error("Erro ao buscar anotações do livro:", error);
      return [];
    }
  }

  // Deletar uma anotação
  async deleteNote(noteId: number | string): Promise<void> {
    try {
      const token = await AuthService.getToken();
      if (!token) {
        throw new Error("Usuário não autenticado");
      }

      const response = await fetch(`${API_URL}/notes/${noteId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Erro ao deletar anotação");
      }
    } catch (error) {
      console.error("Erro ao deletar anotação:", error);
      throw error;
    }
  }

  // Verificar se existe anotação para versículos específicos
  async hasNote(
    bookId: number,
    chapterNumber: number,
    verseNumbers: number[],
  ): Promise<boolean> {
    const note = await this.getNoteByReference(
      bookId,
      chapterNumber,
      verseNumbers,
    );
    return note !== null;
  }
}

export default new NotesService();
