import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { BackButton } from '@/components/screen';
import { Avatar, PressableScale, Rating, Text } from '@/components/ui';
import { appConfig, whatsappUrl } from '@/data/app-config';
import { professionals } from '@/data/catalog';
import { bookableServices, priceFor } from '@/data/home-service';
import { heroPhotos } from '@/data/imagery';
import { createInvite, listInvites, loadMyPrive, redeemInvite, type MyPrive, type PriveInvite } from '@/data/prive';
import type { IconName } from '@/data/types';
import { notify } from '@/lib/confirm';
import { formatDayShort, formatPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { centered } from '@/lib/responsive';
import { colors, gradients, radius, spacing } from '@/theme';

const LINE = 'rgba(217,178,95,0.28)';
const PANEL = '#161618';
const dim = colors.textOnDarkSecondary;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const BENEFITS: [IconName, string, string][] = [
  ['diamond-outline', 'Curadoria', 'Só profissionais aprovados pela equipe Tesourinha.'],
  ['time-outline', 'Horários reservados', 'Agendas com faixas só para membros.'],
  ['lock-closed-outline', 'Sigilo', 'Os profissionais assinam um termo de confidencialidade.'],
  ['chatbubbles-outline', 'Concierge', 'Uma pessoa da equipe cuida de noivas, eventos e viagens.'],
  ['shield-checkmark-outline', 'Garantia', 'Não ficou como esperava? Resolvemos com você.'],
];

/** Área Tesourinha Privé: apresentação para quem ainda não é membro e serviços para quem é. */
export default function Prive() {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<MyPrive | null>(null);
  const [error, setError] = useState('');
  const open = appConfig.priveArea === 'ligada';

  const load = useCallback(() => {
    if (!open) return;
    loadMyPrive().then((m) => { setMe(m); setError(''); }, (e) => setError(message(e)));
  }, [open]);
  useFocusEffect(load);

  const pros = professionals.filter((p) => p.prive && bookableServices(p, true).length > 0);

  return (
    <View style={{ flex: 1, backgroundColor: colors.black }}>
      <StatusBar style="light" />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + spacing.huge }}>
        <View style={{ height: 270 + insets.top, justifyContent: 'flex-end' }}>
          <Image source={{ uri: heroPhotos.prive(1000, 700) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
          <LinearGradient colors={['rgba(11,11,12,0.45)', 'rgba(11,11,12,0.6)', colors.black]} style={StyleSheet.absoluteFill} />
          <View style={{ position: 'absolute', top: insets.top + spacing.sm, left: spacing.xl }}><BackButton tone="glass" /></View>
          <View style={[centered(), { paddingHorizontal: spacing.xl, gap: 4 }]}>
            <Text variant="largeTitle" color={colors.gold}>Tesourinha Privé</Text>
            <Text variant="callout" color={colors.white}>{me?.member ? 'Bem-vindo(a). Aqui, tudo é reservado para você.' : 'Beleza com hora marcada, nome certo e discrição.'}</Text>
          </View>
        </View>

        <View style={[centered(), { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, gap: spacing.xxl }]}>
          {!open ? (
            <>
              <Panel><Text variant="headline" color={colors.gold}>{appConfig.priveArea === 'em_breve' ? 'Em breve' : 'Área indisponível'}</Text><Text variant="subhead" color={dim}>Estamos escolhendo os primeiros profissionais a dedo.</Text></Panel>
              <Benefits />
            </>
          ) : error ? (
            <Panel><Text variant="subhead" color={colors.white}>{error}</Text><GoldButton title="Tentar de novo" onPress={load} /></Panel>
          ) : !me ? (
            <ActivityIndicator color={colors.gold} />
          ) : (
            <>
              {me.member && <Concierge me={me} />}
              {(me.member || appConfig.priveOpenBooking) && (
                <View style={{ gap: spacing.md }}>
                  <Text variant="title3" weight="700" color={colors.white}>Profissionais Privé</Text>
                  {pros.map((p) => {
                    const list = bookableServices(p, true);
                    return (
                      <PressableScale key={p.id} onPress={() => router.push({ pathname: '/book/[id]', params: { id: p.id, prive: '1' } })} accessibilityLabel={`Reservar com ${p.name}`} style={styles.pro}>
                        <Avatar name={p.name} color={p.avatarColor} uri={p.imageUrl} size={60} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text variant="headline" color={colors.white}>{p.name}</Text>
                          <Text variant="footnote" color={dim}>{p.role} · {p.neighborhood}</Text>
                          <Text variant="footnote" color={colors.gold}>Desde {formatPrice(Math.min(...list.map((s) => priceFor(p, s, true))))}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 6 }}>
                          <View style={{ backgroundColor: colors.white, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 }}><Rating value={p.rating} /></View>
                          <Text variant="subhead" weight="600" color={colors.gold}>Reservar</Text>
                        </View>
                      </PressableScale>
                    );
                  })}
                  {pros.length === 0 && <Panel><Text variant="subhead" color={dim}>A curadoria está finalizando os primeiros convites. {me.member ? 'Enquanto isso, peça ao concierge.' : ''}</Text></Panel>}
                </View>
              )}
              {me.member ? <Invites left={me.invitesLeft} onCreated={load} /> : <HowToJoin me={me} onJoined={load} />}
              <Benefits />
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Concierge({ me }: { me: MyPrive }) {
  return (
    <Panel>
      <Text variant="title3" weight="700" color={colors.gold}>Seu concierge</Text>
      <Text variant="subhead" color={dim}>Noiva, evento, hotel ou um pedido especial: conte o que precisa e a equipe monta tudo.{me.conciergeHours ? ` Atendimento: ${me.conciergeHours}.` : ''}</Text>
      <GoldButton title="Fazer um pedido" icon="chatbubbles-outline" onPress={() => router.push('/concierge/new')} />
      <GoldButton title="Meus pedidos" outline onPress={() => router.push('/concierge')} />
      {me.conciergeWhatsapp && <GoldButton title="Chamar no WhatsApp" icon="logo-whatsapp" outline onPress={() => void Linking.openURL(whatsappUrl(me.conciergeWhatsapp!, 'Olá! Sou membro Tesourinha Privé.'))} />}
    </Panel>
  );
}

function Invites({ left, onCreated }: { left: number; onCreated: () => void }) {
  const [list, setList] = useState<PriveInvite[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { void listInvites().then(setList, () => {}); }, []);
  useFocusEffect(load);
  const share = (code: string) =>
    Share.share({ message: `Você foi convidado(a) para o Tesourinha Privé. Abra o app Tesourinha, entre em Privé e use o código ${code}.` }).catch(() => notify('Código do convite', code));
  const create = async () => {
    setBusy(true);
    try {
      const code = await createInvite();
      load();
      onCreated();
      await share(code);
    } catch (e) {
      notify('Não foi possível criar o convite', message(e));
    }
    setBusy(false);
  };
  return (
    <Panel>
      <Text variant="title3" weight="700" color={colors.white}>Convide quem você gosta</Text>
      <Text variant="subhead" color={dim}>{left ? `Você ainda pode convidar ${left} ${left === 1 ? 'pessoa' : 'pessoas'}. Cada código vale 60 dias.` : 'Você já usou todos os seus convites.'}</Text>
      {list.map((i) => (
        <Pressable key={i.code} disabled={i.used} onPress={() => void share(i.code)} accessibilityRole="button" style={styles.invite}>
          <Text variant="headline" color={i.used ? dim : colors.gold} style={{ letterSpacing: 2 }}>{i.code}</Text>
          <Text variant="footnote" color={dim}>{i.used ? 'Usado' : `Enviar · até ${formatDayShort(i.expiresAt)}`}</Text>
        </Pressable>
      ))}
      {left > 0 && <GoldButton title="Criar convite" loading={busy} onPress={() => void create()} />}
    </Panel>
  );
}

function HowToJoin({ me, onJoined }: { me: MyPrive; onJoined: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const redeem = async () => {
    setBusy(true);
    setError('');
    try {
      await redeemInvite(code);
      haptic.success();
      onJoined();
    } catch (e) {
      haptic.warning();
      setError(message(e));
    }
    setBusy(false);
  };
  return (
    <Panel>
      <Text variant="title3" weight="700" color={colors.gold}>Como entrar</Text>
      {appConfig.priveMinSpent != null && <Progress label={`${formatPrice(me.spent)} de ${formatPrice(appConfig.priveMinSpent)} em serviços nos últimos 12 meses`} value={me.spent / appConfig.priveMinSpent} />}
      {appConfig.priveTopLevel && <Progress label={`${me.points} de ${me.topLevelAt} pontos para o nível Ouro`} value={me.points / me.topLevelAt} />}
      <Text variant="subhead" color={dim}>Ou use o convite de um membro:</Text>
      <TextInput
        value={code}
        onChangeText={(t) => setCode(t.toUpperCase())}
        placeholder="Código do convite"
        placeholderTextColor="rgba(255,255,255,0.4)"
        accessibilityLabel="Código do convite"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={14}
        style={styles.input}
      />
      {!!error && <Text variant="footnote" color="#FF8A80">{error}</Text>}
      <GoldButton title="Usar convite" loading={busy} disabled={code.trim().length < 6} onPress={() => void redeem()} />
    </Panel>
  );
}

const Benefits = () => (
  <View style={{ gap: spacing.lg }}>
    {BENEFITS.map(([icon, title, text]) => (
      <View key={title} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.goldSoft, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={20} color={colors.gold} /></View>
        <View style={{ flex: 1 }}>
          <Text variant="headline" color={colors.white}>{title}</Text>
          <Text variant="footnote" color={dim}>{text}</Text>
        </View>
      </View>
    ))}
  </View>
);

const Panel = ({ children }: { children: React.ReactNode }) => <View style={styles.panel}>{children}</View>;

const Progress = ({ label, value }: { label: string; value: number }) => (
  <View style={{ gap: 6 }}>
    <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
      <View style={{ width: `${Math.min(100, Math.max(0, value * 100))}%`, height: 6, backgroundColor: colors.gold }} />
    </View>
    <Text variant="footnote" color={dim}>{label}</Text>
  </View>
);

function GoldButton({ title, icon, onPress, outline, loading, disabled }: { title: string; icon?: IconName; onPress: () => void; outline?: boolean; loading?: boolean; disabled?: boolean }) {
  const fg = outline ? colors.gold : colors.black;
  return (
    <PressableScale onPress={onPress} disabled={disabled || loading} accessibilityRole="button" style={{ borderRadius: radius.lg, overflow: 'hidden', borderWidth: outline ? 1 : 0, borderColor: LINE, opacity: disabled ? 0.45 : 1 }}>
      <LinearGradient colors={outline ? ['transparent', 'transparent'] : gradients.gold} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 48, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}>
        {loading ? <ActivityIndicator color={fg} /> : <>{icon && <Icon name={icon} size={18} color={fg} />}<Text variant="headline" color={fg}>{title}</Text></>}
      </LinearGradient>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.xl, backgroundColor: PANEL, borderWidth: 1, borderColor: LINE },
  pro: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.xl, backgroundColor: PANEL, borderWidth: 1, borderColor: LINE },
  invite: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.sm },
  input: { height: 48, borderRadius: radius.lg, borderWidth: 1, borderColor: LINE, paddingHorizontal: spacing.lg, color: colors.white, fontSize: 17, letterSpacing: 2 },
});
