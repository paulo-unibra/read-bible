import { Platform } from 'react-native';
import { SHARE_MESSAGE } from '../utils/noteShare';

const DIALOG_TITLE = 'Compartilhar nota';

/**
 * Abre o compartilhamento do sistema com a imagem da nota e a mensagem do app.
 *
 * Devolve 'dismissed' só quando dá para ter certeza de que a pessoa cancelou. No Android o
 * sistema não informa se a imagem foi mesmo enviada (muitos apps respondem "cancelado" depois de
 * enviar), então ali qualquer folha aberta com sucesso conta como compartilhamento.
 */
export async function shareNoteImage(fileUri: string): Promise<'shared' | 'dismissed'> {
  try {
    const { default: RNShare } = await import('react-native-share');
    const result = await RNShare.open({
      url: fileUri,
      type: 'image/png',
      message: SHARE_MESSAGE,
      title: DIALOG_TITLE,
      failOnCancel: false,
    });
    return Platform.OS === 'ios' && !result.success ? 'dismissed' : 'shared';
  } catch (error) {
    // Sem o módulo nativo (aplicativo instalado antes dele), segue só com a imagem.
    console.warn('react-native-share indisponível; usando expo-sharing.', error);
    const Sharing = await import('expo-sharing');
    if (!(await Sharing.isAvailableAsync())) throw new Error('O compartilhamento não está disponível neste aparelho.');
    await Sharing.shareAsync(fileUri, { mimeType: 'image/png', dialogTitle: DIALOG_TITLE });
    return 'shared';
  }
}
