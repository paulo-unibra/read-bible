import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, TurboModuleRegistry, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/theme-context';
import Alert from '../services/AppFeedback';
import authService from '../services/AuthService';

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const googlePlatform = Platform.OS === 'android' || Platform.OS === 'ios';
const googleConfigured = !!webClientId && (Platform.OS !== 'ios' || !!iosClientId);
const googleInstalled = googlePlatform && !!TurboModuleRegistry.get('RNGoogleSignin');
const googleEnabled = googleConfigured && googleInstalled;
const invitePattern = /^[A-F0-9]{12}$/;

async function selectGoogleAccount() {
  const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin');
  try {
    GoogleSignin.configure({ webClientId, iosClientId });
    if (Platform.OS === 'android') await GoogleSignin.hasPlayServices();
    await GoogleSignin.signOut().catch(() => {});
    const result = await GoogleSignin.signIn();
    if (!isSuccessResponse(result)) return null;
    if (result.data.idToken) return result.data.idToken;
    Alert.alert('Login com Google', 'O Google não retornou a confirmação da conta. Tente novamente.');
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (['12501', 'SIGN_IN_CANCELLED', 'IN_PROGRESS'].includes(code)) return null;
    const messages: Record<string, string> = {
      '10': 'O login com Google não está configurado para esta versão do app. Use o e-mail por enquanto. (G10)',
      '7': 'Verifique sua conexão e tente novamente. (G7)',
      PLAY_SERVICES_NOT_AVAILABLE: 'Atualize ou ative o Google Play Services e tente novamente.',
    };
    const reference = /^\d{1,6}$/.test(code) ? ` (G${code})` : '';
    Alert.alert('Login com Google', messages[code] ?? `Não foi possível confirmar a conta Google. Tente novamente.${reference}`);
  }
  return null;
}

export default function AuthScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams();
  const [isLogin, setIsLogin] = useState(params.mode !== 'register');
  const [name, setName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const linkedCode = typeof params.invite === 'string' ? params.invite.trim().toUpperCase() : '';
      if (invitePattern.test(linkedCode)) {
        await AsyncStorage.setItem('@pending_invite', linkedCode).catch(() => {});
        if (active) { setInviteCode(linkedCode); setIsLogin(false); }
      } else {
        const code = await AsyncStorage.getItem('@pending_invite').catch(() => null);
        if (active && code && invitePattern.test(code)) setInviteCode(current => current || code);
      }
    })();
    return () => { active = false; };
  }, [params.invite]);

  useEffect(() => {
    if (params.message && typeof params.message === 'string') Alert.alert('Login necessário', params.message);
  }, [params.message]);

  const registering = !isLogin && !linkToken;
  const handleAuth = async (google = false) => {
    if (loading) return;
    if (!google && (!password || (!linkToken && !email.trim()) || (registering && !name.trim()))) {
      return Alert.alert('Atenção', 'Preencha os campos obrigatórios.');
    }
    if (registering && !google) {
      if (name.includes('@') || name.trim().length < 3) return Alert.alert('Atenção', 'Informe seu nome com pelo menos 3 caracteres.');
      if (password.length < 6) return Alert.alert('Atenção', 'A senha deve ter pelo menos 6 caracteres.');
    }
    const invite = !linkToken && (registering || google) ? inviteCode.trim() : '';
    if (invite && !invitePattern.test(invite)) {
      return Alert.alert('Convite inválido', 'Confira o código de 12 caracteres ou deixe o campo em branco.');
    }
    setLoading(true);
    try {
      const token = google ? await selectGoogleAccount() : linkToken;
      if (google && !token) return;
      const response = token
        ? await authService.loginWithGoogle(token, invite, linkToken ? password : undefined)
        : isLogin
          ? await authService.login(email.trim(), password)
          : await authService.register(name.trim(), email.trim(), password, invite);
      if (response.requiresPassword && token && !linkToken) {
        setPassword('');
        setLinkToken(token);
        return;
      }
      if (!response.success || !response.data?.token) {
        return Alert.alert('Não foi possível entrar', response.message || 'Confira seus dados e tente novamente.');
      }
      await AsyncStorage.removeItem('@pending_invite').catch(() => {});
      router.replace('/');
    } catch {
      Alert.alert('Não foi possível entrar', 'Não foi possível concluir o acesso. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const inputStyle = [styles.input, { backgroundColor: colors.card, color: colors.textPrimary }];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <Ionicons name="book" size={64} color={colors.primary} />
            <Text style={[styles.title, { color: colors.textPrimary }]}>Bíblia em Foco</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {linkToken ? 'Já existe uma conta com esse e-mail. Digite sua senha atual para vincular o Google.'
                : isLogin ? 'Entre para continuar' : 'Crie sua conta e comece hoje'}
            </Text>
          </View>
          {registering && (
            <TextInput style={inputStyle} placeholder="Nome completo" placeholderTextColor={colors.textSecondary}
              value={name} onChangeText={setName} autoCapitalize="words" maxLength={100} />
          )}
          {!linkToken && (
            <TextInput style={inputStyle} placeholder="E-mail" placeholderTextColor={colors.textSecondary}
              value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          )}
          <TextInput style={inputStyle} placeholder={registering ? 'Senha (mínimo de 6 caracteres)' : 'Senha'}
            placeholderTextColor={colors.textSecondary} value={password} onChangeText={setPassword}
            secureTextEntry autoComplete={registering ? 'new-password' : 'current-password'} />
          {registering && (
            <TextInput style={inputStyle} placeholder="Código de convite (opcional)" placeholderTextColor={colors.textSecondary}
              value={inviteCode} onChangeText={text => setInviteCode(text.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={12} />
          )}
          <TouchableOpacity style={[styles.button, { backgroundColor: colors.primary }]} disabled={loading} onPress={() => handleAuth()}>
            <Text style={styles.buttonText}>{loading ? 'Aguarde...' : linkToken ? 'Vincular e entrar' : isLogin ? 'Entrar' : 'Criar conta'}</Text>
          </TouchableOpacity>
          {googlePlatform && (__DEV__ || googleEnabled) && !linkToken && <>
            {isLogin && (
              <TextInput style={inputStyle} placeholder="Código de convite para nova conta (opcional)" placeholderTextColor={colors.textSecondary}
                value={inviteCode} onChangeText={text => setInviteCode(text.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={12} />
            )}
            <TouchableOpacity accessibilityRole="button" style={[styles.button, styles.google]} disabled={loading || !googleEnabled} onPress={() => handleAuth(true)}>
              <Ionicons name="logo-google" size={20} color="#202124" />
              <Text style={[styles.buttonText, { color: '#202124' }]}>Continuar com Google</Text>
            </TouchableOpacity>
            {__DEV__ && !googleEnabled && (
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {!googleConfigured && 'Configure o ID OAuth do Google para ativar o login. '}
                {!googleInstalled && 'Instale uma build nativa com Google Sign-In.'}
              </Text>
            )}
          </>}
          {!registering && (
            <TouchableOpacity disabled={loading} onPress={() => router.push('/forgot-password')}>
              <Text style={[styles.link, { color: colors.primary }]}>Esqueceu a senha?</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity disabled={loading} onPress={() => {
            setPassword('');
            if (linkToken) setLinkToken(null);
            else setIsLogin(!isLogin);
          }}>
            <Text style={[styles.link, { color: colors.primary }]}>
              {linkToken ? 'Cancelar' : isLogin ? 'Não tem conta? Cadastre-se' : 'Já tem conta? Entre'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 14 },
  header: { alignItems: 'center', marginBottom: 16, gap: 8 },
  title: { fontSize: 30, fontWeight: 'bold' },
  subtitle: { textAlign: 'center', fontSize: 16 },
  input: { padding: 16, fontSize: 16, borderRadius: 12, elevation: 2 },
  button: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, borderRadius: 12, paddingVertical: 16 },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  google: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#747775' },
  link: { textAlign: 'center', paddingVertical: 6, fontSize: 16 },
});
