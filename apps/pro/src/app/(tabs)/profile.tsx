import { Icon } from '@/components/icon';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WideLogo } from '@/components/emblem';
import { Avatar, Badge, ListGroup, ListRow, PressableScale, Text } from '@/components/ui';
import { appConfig, whatsappUrl } from '@/data/app-config';
import { association } from '@/data/catalog';
import { deleteMyAccount, openPrivacy, openTerms } from '@/lib/account';
import { confirm, notify } from '@/lib/confirm';
import { getMpAccount, type MpAccount } from '@/pro/payments';
import { WEEKDAY_ABBR } from '@/pro/time';
import { usePro } from '@/store/pro-store';
import { colors, radius, spacing } from '@/theme';
import { centered, READING_MAX } from '@/lib/responsive';

export default function Profile() {
  const insets = useSafeAreaInsets();
  const { profile, rating, reviews, services, week, timeOff, signOut, remote } = usePro();
  const [mp, setMp] = useState<MpAccount | null>(null);
  useFocusEffect(useCallback(() => { if (remote) void getMpAccount().then(setMp); }, [remote]));
  if (!profile) return null;
  const days = week.filter((d) => d.enabled).map((d) => WEEKDAY_ABBR[d.weekday]).join(', ');
  const missingBio = !profile.bio.trim();

  return (
    <View style={{ flex: 1, backgroundColor: colors.black }}>
      <StatusBar style="light" />
      <ScrollView showsVerticalScrollIndicator={false} style={{ backgroundColor: colors.background }} contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}>
        <View style={{ backgroundColor: colors.black, paddingTop: insets.top + spacing.xl, paddingHorizontal: spacing.xl, paddingBottom: spacing.huge + spacing.xl }}>
          <View style={[centered(READING_MAX + 160), { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
            <WideLogo />
            <Badge label="PRO" tone="brand" />
          </View>
        </View>

        <View style={[centered(READING_MAX + 160), { marginTop: -spacing.huge, paddingHorizontal: spacing.xl, gap: spacing.xxl }]}>
          <PressableScale onPress={() => router.push('/edit-profile')} scaleTo={0.98} style={{ backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Avatar name={profile.name} color={profile.avatarColor} uri={profile.avatarUrl} size={60} />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text variant="title3" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{profile.name}</Text>
                {profile.tesourinhaAlumni && <Icon name="ribbon" size={16} color={colors.brand} />}
                {profile.prive && <Icon name="diamond-outline" size={16} color={colors.gold} />}
              </View>
              <Text variant="footnote" color={colors.textSecondary}>{profile.role} · {profile.neighborhood}</Text>
            </View>
            <Icon name="chevron-forward" size={18} color={colors.textTertiary} />
          </PressableScale>

          <View style={{ flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.xl, paddingVertical: spacing.lg }}>
            {[
              [rating ? rating.toFixed(1) : '—', 'Avaliação'],
              [String(reviews.length), 'Avaliações'],
              [String(services.length), 'Serviços'],
            ].map(([n, label], i) => (
              <View key={label} style={{ flex: 1, alignItems: 'center', borderLeftWidth: i ? 1 : 0, borderLeftColor: colors.separator }}>
                <Text variant="title2" color={colors.brand}>{n}</Text>
                <Text variant="caption" color={colors.textSecondary}>{label}</Text>
              </View>
            ))}
          </View>

          {missingBio && (
            <PressableScale onPress={() => router.push('/edit-profile')} scaleTo={0.98} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center', padding: spacing.lg, borderRadius: radius.xl, backgroundColor: colors.brandSoft, borderWidth: 1, borderColor: colors.brandSoftBorder }}>
              <Icon name="create-outline" size={22} color={colors.brand} />
              <Text variant="subhead" style={{ flex: 1 }}>Escreva uma apresentação: perfis com bio recebem mais agendamentos.</Text>
              <Icon name="chevron-forward" size={18} color={colors.brand} />
            </PressableScale>
          )}

          <ListGroup title="Meu negócio">
            <ListRow icon="eye-outline" title="Ver meu perfil público" subtitle="Como os clientes te veem no app" onPress={() => router.push('/preview')} />
            <ListRow icon="time-outline" title="Horários e folgas" subtitle={days || 'Nenhum dia de atendimento'} value={timeOff.length ? `${timeOff.length} bloqueio${timeOff.length > 1 ? 's' : ''}` : undefined} onPress={() => router.push('/hours')} />
            <ListRow icon="cut-outline" title="Serviços e preços" value={String(services.length)} onPress={() => router.push('/(tabs)/services')} />
            <ListRow icon="home-outline" title="Atendimento a domicílio" subtitle="Raio, taxa de deslocamento e trajeto" onPress={() => router.push('/home-service')} />
            {(profile.prive || appConfig.priveArea !== 'desligada') && (
              <ListRow icon="diamond-outline" title="Tesourinha Privé" subtitle={profile.prive ? 'Preços, horários reservados e seu selo' : 'Meu caminho para o Privé'} onPress={() => router.push('/prive')} />
            )}
            <ListRow icon="star-outline" title="Avaliações" value={String(reviews.length)} onPress={() => router.push('/reviews')} />
            <ListRow
              icon="wallet-outline"
              title="Receber pelo app"
              subtitle={mp ? `Mercado Pago conectado${mp.nickname ? ` · ${mp.nickname}` : ''}` : 'Conecte seu Mercado Pago e receba com Pix ou cartão'}
              value={mp ? undefined : 'Conectar'}
              onPress={() => router.push('/payments')}
            />
          </ListGroup>

          <ListGroup title="Conta">
            <ListRow icon="bag-handle-outline" title="Loja com preço Pro" subtitle="Produtos para o salão com desconto" onPress={() => router.push('/shop')} />
            <ListRow icon="document-text-outline" title="Meus pedidos" onPress={() => router.push('/orders')} />
            <ListRow icon="sparkles" title="Tesourinhas" subtitle="Pontos, nível e cupons de desconto" onPress={() => router.push('/points')} />
            <ListRow icon="person-outline" title="Meus dados" onPress={() => router.push('/edit-profile')} />
            <ListRow icon="notifications-outline" title="Notificações" subtitle="Novo agendamento, cancelamento e lembretes" onPress={() => router.push('/notifications')} />
            <ListRow icon="shield-checkmark-outline" title="Política de privacidade" onPress={openPrivacy} />
            <ListRow icon="document-text-outline" title="Termos de uso" onPress={openTerms} />
            <ListRow icon="help-circle-outline" title="Ajuda" subtitle={appConfig.supportWhatsapp ? 'Falar com a equipe no WhatsApp' : appConfig.supportEmail} onPress={() => {
              if (appConfig.supportWhatsapp) void Linking.openURL(whatsappUrl(appConfig.supportWhatsapp));
              else if (appConfig.supportEmail) void Linking.openURL(`mailto:${appConfig.supportEmail}`);
              else notify('Ajuda', `Os contatos da ${association.name} aparecem aqui em breve.`);
            }} />
          </ListGroup>

          <PressableScale scaleTo={0.98} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center', padding: spacing.lg, borderRadius: radius.xl, backgroundColor: colors.brandSoft, borderWidth: 1, borderColor: colors.brandSoftBorder }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="school-outline" size={26} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="headline" weight="800">{association.name.toUpperCase()}</Text>
              <Text variant="footnote" color={colors.textSecondary}>Cursos gratuitos de aperfeiçoamento estão no app Tesourinha Beauty.</Text>
            </View>
          </PressableScale>

          <ListGroup>
            <ListRow icon="log-out-outline" title="Sair" destructive onPress={() => confirm('Sair da conta?', 'Você precisará entrar novamente para ver sua agenda.', 'Sair', () => { signOut(); router.replace('/welcome'); })} />
            <ListRow
              icon="trash-outline"
              title="Excluir minha conta"
              destructive
              onPress={() =>
                confirm('Excluir sua conta?', 'Seu login e seus dados pessoais serão apagados e seu perfil sai do app. Isso não pode ser desfeito.', 'Excluir conta', () => {
                  void (async () => {
                    const err = await deleteMyAccount();
                    if (err) return notify('Não foi possível excluir', err);
                    signOut();
                    router.replace('/welcome');
                  })();
                })
              }
            />
          </ListGroup>

          <Text variant="caption" color={colors.textTertiary} align="center">Tesourinha Pro · versão 1.0 (MVP)</Text>
        </View>
      </ScrollView>
    </View>
  );
}
