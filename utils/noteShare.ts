// URLs oficiais do app; as mesmas usadas nos convites do servidor.
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.readbible.app';
export const APP_STORE_URL = 'https://apps.apple.com/app/id6758371735';

// Texto que acompanha a imagem. Leva as duas lojas porque a nota pode ser enviada a qualquer pessoa.
export const SHARE_MESSAGE = [
  'Baixe o app Bíblia em Foco e leia a Bíblia com planos de leitura, questionários e uma comunidade para compartilhar reflexões.',
  `Android: ${PLAY_STORE_URL}`,
  `iPhone: ${APP_STORE_URL}`,
].join('\n');

// O texto do versículo guarda marcadores de referência (✚) e de nota (ℕ) que só fazem sentido no leitor.
export function cleanVerseText(text?: string | null): string {
  return (text ?? '').replace(/[✚ℕ]/g, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

interface ShareableNote {
  bookName: string | null;
  chapterNumber: number | null;
  verseNumbers: number[];
}

// "Gênesis 1:1, 2" para notas de versículo; null para notas livres.
export function noteReference(note: ShareableNote): string | null {
  if (!note.bookName) return null;
  const verses = Array.isArray(note.verseNumbers) && note.verseNumbers.length ? `:${note.verseNumbers.join(', ')}` : '';
  return `${note.bookName} ${note.chapterNumber ?? ''}${verses}`.replace(/\s+/g, ' ').trim();
}
