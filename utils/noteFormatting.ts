export type NoteFont = 'default' | 'serif' | 'mono';
export type NoteMarker = '**' | '*' | '__';
export type NoteSelection = { start: number; end: number };

export function formatNoteSelection(text: string, selection: NoteSelection, marker: NoteMarker) {
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const size = marker.length;
  const italicIsWrapped = (text[start - 2] !== '*' && text[end + 1] !== '*') ||
    (text.slice(start - 3, start) === '***' && text.slice(end, end + 3) === '***');
  if (start < end && text.slice(start - size, start) === marker && text.slice(end, end + size) === marker &&
      (marker !== '*' || italicIsWrapped)) {
    return { text: text.slice(0, start - size) + text.slice(start, end) + text.slice(end + size), selection: { start: start - size, end: end - size } };
  }
  return { text: text.slice(0, start) + marker + text.slice(start, end) + marker + text.slice(end), selection: { start: start + size, end: end + size } };
}

type NoteSpan = { text: string; markers?: string[] };
const MARKERS = ['***', '**', '*', '__', '~~'];

export function parseNoteText(text: string): NoteSpan[] {
  return parseInline(text.replace(/^([ \t]*)- /gm, '$1• '), []);
}

function parseInline(text: string, active: string[]): NoteSpan[] {
  const pieces: NoteSpan[] = [];
  const pattern = /(?<!\*)\*\*\*([^*]+)\*\*\*(?!\*)|(?<!\*)\*\*([^*]+)\*\*(?!\*)|(?<!\*)\*([^*]+)\*(?!\*)|__([\s\S]+?)__|~~([\s\S]+?)~~/g;
  if (active.length === 4) return [{ text, markers: active }];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index!;
    if (index > cursor) pieces.push({ text: text.slice(cursor, index), markers: active });
    const variant = MARKERS.findIndex((_, i) => match[i + 1] !== undefined);
    const inner = parseInline(match[variant + 1], [...active, MARKERS[variant]]);
    for (const part of inner) pieces.push(part);
    cursor = index + match[0].length;
  }
  if (cursor < text.length) pieces.push({ text: text.slice(cursor), markers: active });
  return pieces;
}
