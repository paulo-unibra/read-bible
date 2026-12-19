import { Platform, Text, type TextProps, type TextStyle } from 'react-native';
import { parseNoteText, type NoteFont } from '../utils/noteFormatting';

const emphasis: Record<string, TextStyle> = {
  '***': { fontWeight: '700', fontStyle: 'italic' },
  '**': { fontWeight: '700' },
  '*': { fontStyle: 'italic' },
  '__': { textDecorationLine: 'underline' },
  '~~': { textDecorationLine: 'line-through' },
};

export function noteFontFamily(font?: NoteFont) {
  return font === 'serif' ? Platform.select({ ios: 'Georgia', default: 'serif' })
    : font === 'mono' ? Platform.select({ ios: 'Courier New', default: 'monospace' }) : undefined;
}

export default function FormattedNote({ content, font, style, ...props }: Omit<TextProps, 'children'> & { content: string; font?: NoteFont }) {
  const fontFamily = noteFontFamily(font);
  return <Text {...props} style={[style, fontFamily ? { fontFamily } : undefined]}>
    {parseNoteText(content).map((piece, index) => piece.markers?.length
      ? <Text key={index} style={piece.markers.map(marker => emphasis[marker])}>{piece.text}</Text>
      : piece.text)}
  </Text>;
}
