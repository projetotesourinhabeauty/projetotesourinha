import { Icon } from '@/components/icon';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Emblem } from '@/components/emblem';
import { Button, Field, PasswordChecklist, PasswordField, Text } from '@/components/ui';
import { openPrivacy, openTerms } from '@/lib/account';
import { cancelEntering, finishEntering, startEntering } from '@/lib/entering';
import { haptic } from '@/lib/haptics';
import { passwordProblem, passwordRules } from '@/lib/password';
import { useApp } from '@/store/app-store';
import { colors, radius, spacing } from '@/theme';
import { centered, READING_MAX } from '@/lib/responsive';

export default function Auth() {
  const params = useLocalSearchParams<{ mode?: string; ref?: string }>();
  const [mode, setMode] = useState<'login' | 'signup'>(params.mode === 'login' ? 'login' : 'signup');
  const { signIn, signInWithEmail, signUpWithEmail, remote } = useApp();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ref, setRef] = useState(params.ref ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const isSignup = mode === 'signup';

  const submit = () => {
    const problem = isSignup
      ? name.trim().length < 2 || !email.includes('@')
        ? 'Preencha seu nome e um e-mail válido.'
        : passwordProblem(password, confirm)
      : !email.includes('@') || password.length < 6
        ? 'Informe seu e-mail e sua senha.'
        : null;
    if (problem) {
      haptic.warning();
      setError(problem);
      return;
    }
    setError('');
    setLoading(true);
    Keyboard.dismiss();
    startEntering();

    if (remote) {
      void (async () => {
        const res = await (isSignup
          ? signUpWithEmail({ name, email, phone, password, ref })
          : signInWithEmail(email, password)
        ).catch(() => ({ ok: false as const, error: 'Não foi possível entrar. Confira sua internet e tente de novo.' }));
        setLoading(false);
        if (!res.ok) {
          cancelEntering();
          haptic.warning();
          setError(res.error);
          return;
        }
        if (isSignup && res.data && 'needsConfirmation' in res.data && res.data.needsConfirmation) {
          cancelEntering();
          setMode('login');
          setInfo('Conta criada! Enviamos um e-mail de confirmação. Confirme e depois entre.');
          return;
        }
        haptic.success();
        router.dismissAll();
        router.replace('/(tabs)');
        finishEntering();
      })();
      return;
    }

    // Modo demonstração: autenticação local, sem servidor.
    setTimeout(() => {
      signIn({
        name: isSignup ? name.trim() : email.split('@')[0]!.replace(/^\w/, (c) => c.toUpperCase()),
        email: email.trim().toLowerCase(),
        phone,
        city: 'São Paulo, SP',
      });
      haptic.success();
      router.dismissAll();
      router.replace('/(tabs)');
      finishEntering();
    }, 600);
  };

  // MVP: login social simulado. Em produção: Sign in with Apple / Google via Supabase Auth.
  const social = () => {
    signIn({ name: 'Cliente Tesourinha', email: 'cliente@tesourinha.app', phone: '', city: 'São Paulo, SP' });
    haptic.success();
    router.dismissAll();
    router.replace('/(tabs)');
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ ...centered(READING_MAX), padding: spacing.xxl, paddingTop: Platform.OS === 'ios' ? spacing.xl : insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xxl }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Emblem width={76} />
          <Pressable onPress={() => router.back()} hitSlop={12} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={18} color={colors.textSecondary} />
          </Pressable>
        </View>

        <Text variant="largeTitle" style={{ marginTop: spacing.xxl }}>{isSignup ? 'Crie sua conta' : 'Bem-vindo de volta'}</Text>
        <Text variant="body" color={colors.textSecondary} style={{ marginTop: spacing.sm }}>
          {isSignup ? 'Agende serviços, faça cursos gratuitos e encontre oportunidades.' : 'Entre para ver seus agendamentos, cursos e vagas.'}
        </Text>

        {/* Segmented control */}
        <View style={{ flexDirection: 'row', backgroundColor: colors.border, borderRadius: radius.md, padding: 3, marginTop: spacing.xxl }}>
          {(['signup', 'login'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => { haptic.selection(); setMode(m); setError(''); setInfo(''); }}
              style={{ flex: 1, paddingVertical: 8, borderRadius: radius.sm + 1, alignItems: 'center', backgroundColor: mode === m ? colors.surface : 'transparent' }}>
              <Text variant="subhead" weight="600">{m === 'signup' ? 'Criar conta' : 'Entrar'}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ gap: spacing.lg, marginTop: spacing.xxl }}>
          {isSignup && <Field label="Nome completo" icon="person-outline" placeholder="Como podemos te chamar?" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />}
          <Field label="E-mail" icon="mail-outline" placeholder="voce@email.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
          {isSignup && <Field label="Celular" icon="call-outline" placeholder="(11) 90000-0000" value={phone} onChangeText={setPhone} keyboardType="phone-pad" textContentType="telephoneNumber" />}
          <PasswordField label="Senha" placeholder={isSignup ? 'Crie uma senha' : 'Sua senha'} value={password} onChangeText={setPassword} textContentType={isSignup ? 'newPassword' : 'password'} autoComplete={isSignup ? 'new-password' : 'current-password'} />
          {isSignup && (
            <>
              <PasswordField label="Confirmar senha" placeholder="Digite a senha de novo" value={confirm} onChangeText={setConfirm} textContentType="newPassword" autoComplete="new-password" />
              <PasswordChecklist rules={passwordRules(password, confirm)} />
            </>
          )}
          {isSignup && <Field label="Código de convite (opcional)" icon="gift-outline" placeholder="Ex.: A1B2C3" value={ref} onChangeText={setRef} autoCapitalize="characters" autoCorrect={false} />}
        </View>

        {!!info && (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: spacing.lg, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface }}>
            <Icon name="mail-outline" size={18} color={colors.brand} />
            <Text variant="footnote" style={{ flex: 1 }}>{info}</Text>
          </View>
        )}

        {!!error && (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: spacing.lg, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.dangerSoft }}>
            <Icon name="alert-circle" size={18} color={colors.danger} />
            <Text variant="footnote" color={colors.danger} style={{ flex: 1 }}>{error}</Text>
          </View>
        )}

        <Button title={isSignup ? 'Criar conta' : 'Entrar'} onPress={submit} loading={loading} style={{ marginTop: spacing.xxl }} />

        {!isSignup && (
          <Pressable style={{ alignSelf: 'center', marginTop: spacing.lg }}>
            <Text variant="subhead" color={colors.brand} weight="600">Esqueci minha senha</Text>
          </Pressable>
        )}

        {!remote && (<>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginVertical: spacing.xxl }}>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
          <Text variant="footnote" color={colors.textSecondary}>ou continue com</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
        </View>
        <View style={{ gap: spacing.md }}>
          <Button title="Continuar com Apple" variant="dark" icon="logo-apple" onPress={social} />
          <Button title="Continuar com Google" variant="outline" icon="logo-google" onPress={social} />
        </View>
        </>)}

        <Text variant="caption" color={colors.textSecondary} align="center" style={{ marginTop: spacing.xxl }}>
          Ao continuar você concorda com os{' '}
          <Text variant="caption" color={colors.brand} weight="600" onPress={openTerms}>Termos de Uso</Text> e a{' '}
          <Text variant="caption" color={colors.brand} weight="600" onPress={openPrivacy}>Política de Privacidade</Text>.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
