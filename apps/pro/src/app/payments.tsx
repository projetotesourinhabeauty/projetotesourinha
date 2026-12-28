import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Button, Card, IconTile, ListGroup, ListRow, Text } from '@/components/ui';
import { confirm, notify } from '@/lib/confirm';
import { haptic } from '@/lib/haptics';
import {
  connectMp,
  disconnectMp,
  getMpAccount,
  getPrepay,
  savePrepay,
  type MpAccount,
  type PrepayMode,
  type PrepaySettings,
} from '@/pro/payments';
import { usePro } from '@/store/pro-store';
import { colors, radius, spacing } from '@/theme';

const date = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

/** Receber pelo app: conecta a conta do Mercado Pago do profissional. */
export default function Payments() {
  const { remote } = usePro();
  // mp=ok|erro e motivo chegam quando o Mercado Pago devolve a pessoa para cá.
  const { mp, motivo } = useLocalSearchParams<{ mp?: string; motivo?: string }>();
  const [account, setAccount] = useState<MpAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [prepay, setPrepay] = useState<PrepaySettings | null>(null);

  const load = useCallback(async () => {
    const [a, p] = await Promise.all([getMpAccount(), getPrepay()]);
    setAccount(a);
    setPrepay(p);
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const connect = async () => {
    setBusy(true);
    try {
      await connectMp();
      await load();
    } catch (e) {
      notify('Não foi possível conectar', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    confirm(
      'Desconectar o Mercado Pago?',
      'Novos clientes vão pagar no local. Pagamentos já feitos pelo app continuam na sua conta.',
      'Desconectar',
      () => {
        void (async () => {
          try {
            await disconnectMp();
            await load();
          } catch (e) {
            notify('Não foi possível desconectar', e instanceof Error ? e.message : String(e));
          }
        })();
      },
    );

  return (
    <Screen>
      <ScreenHeader title="Receber pelo app" />
      <Sheet contentStyle={{ gap: spacing.xxl }}>
        {mp === 'ok' && account && <Banner tone="ok" text="Pronto! Sua conta do Mercado Pago está conectada." />}
        {mp === 'erro' && !account && <Banner tone="erro" text={motivo || 'A conexão não foi concluída. Tente de novo.'} />}

        <Card style={{ alignItems: 'center', gap: spacing.md }}>
          <IconTile icon="wallet-outline" size={64} tone={account ? 'brand' : 'soft'} />
          {loading ? (
            <ActivityIndicator color={colors.brand} />
          ) : account ? (
            <>
              <Text variant="title3" align="center">Mercado Pago conectado</Text>
              <Text variant="subhead" color={colors.textSecondary} align="center">
                Conta {account.nickname ?? 'conectada'}{account.live ? '' : ' (teste)'} · desde {date(account.connectedAt)}
              </Text>
            </>
          ) : (
            <>
              <Text variant="title3" align="center">Receba pelo app</Text>
              <Text variant="subhead" color={colors.textSecondary} align="center">
                Conecte sua conta do Mercado Pago para seus clientes pagarem o agendamento com Pix ou cartão, já na reserva.
              </Text>
            </>
          )}
          {!loading && !account && (
            <Button title="Conectar Mercado Pago" icon="wallet-outline" loading={busy} disabled={!remote} onPress={() => void connect()} />
          )}
          {!remote && <Text variant="footnote" color={colors.textSecondary} align="center">Disponível só na versão conectada ao servidor.</Text>}
        </Card>

        {account && prepay && <PrepayCard key={`${prepay.mode}-${prepay.percent}`} settings={prepay} onSaved={load} />}

        <ListGroup title="Como funciona" footer="A Tesourinha nunca vê a sua senha do Mercado Pago. Você pode desconectar quando quiser.">
          <ListRow icon="checkmark-circle" title="O dinheiro cai na sua conta" subtitle="O cliente paga na reserva e o valor vai direto para o seu Mercado Pago." />
          <ListRow icon="pricetag-outline" title="A comissão sai sozinha" subtitle="O Mercado Pago separa a comissão da Tesourinha no pagamento. Você vê o valor em cada atendimento." />
          <ListRow icon="shield-checkmark-outline" title="Menos faltas" subtitle="Quem já pagou tende a não faltar, e o horário fica garantido." />
          <ListRow
            icon="arrow-undo-outline"
            title="Cancelamentos e faltas"
            subtitle={`Cliente cancelou até ${prepay?.freeCancelHours ?? 24} h antes, ou você cancelou: o valor volta inteiro para o cliente. Cancelou depois disso ou faltou: o sinal fica com você e o resto volta sozinho.`}
          />
        </ListGroup>

        {account && <Button title="Desconectar Mercado Pago" variant="ghost" icon="close-circle-outline" onPress={disconnect} />}
      </Sheet>
    </Screen>
  );
}

const MODES: { mode: PrepayMode; title: string; text: string }[] = [
  { mode: 'nenhum', title: 'Sem sinal', text: 'O cliente escolhe pagar tudo pelo app ou no local.' },
  { mode: 'sinal', title: 'Sinal na reserva', text: 'O cliente paga uma parte pelo app para garantir o horário e o resto no local (ou tudo, se preferir).' },
  { mode: 'total', title: 'Valor total na reserva', text: 'O cliente paga tudo pelo app ao reservar.' },
];

function PrepayCard({ settings, onSaved }: { settings: PrepaySettings; onSaved: () => Promise<void> }) {
  const clamp = (n: number) => Math.min(settings.max, Math.max(settings.min, n));
  const [mode, setMode] = useState<PrepayMode>(settings.mode);
  const [pct, setPct] = useState(clamp(settings.percent ?? settings.min));
  const [busy, setBusy] = useState(false);
  const changed = mode !== settings.mode || (mode === 'sinal' && pct !== clamp(settings.percent ?? settings.min));
  const keepPct = mode === 'sinal' ? pct : settings.min;

  const save = async () => {
    setBusy(true);
    try {
      await savePrepay(mode, mode === 'sinal' ? pct : null);
      haptic.success();
      await onSaved();
    } catch (e) {
      notify('Não foi possível salvar', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: spacing.md }}>
      <ListGroup
        title="O que você pede na reserva"
        footer={`Em cancelamento fora do prazo ou falta, você fica com ${keepPct}% do valor (nunca menos que a comissão). A Tesourinha define os limites: sinal de ${settings.min}% a ${settings.max}%.`}>
        {MODES.map((m) => (
          <ListRow
            key={m.mode}
            title={m.title}
            subtitle={m.text}
            onPress={() => {
              haptic.selection();
              setMode(m.mode);
            }}
            right={<Icon name={mode === m.mode ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={mode === m.mode ? colors.brand : colors.textTertiary} />}
          />
        ))}
      </ListGroup>
      {mode === 'sinal' && (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <Text variant="headline">Sinal de {pct}%</Text>
            <Text variant="footnote" color={colors.textSecondary}>Ex.: serviço de R$ 100 · sinal de R$ {pct},00</Text>
          </View>
          <Step icon="remove" disabled={pct <= settings.min} onPress={() => setPct(clamp(pct - 5))} />
          <Step icon="add" disabled={pct >= settings.max} onPress={() => setPct(clamp(pct + 5))} />
        </Card>
      )}
      {changed && <Button title="Salvar" icon="checkmark" loading={busy} onPress={() => void save()} />}
    </View>
  );
}

function Step({ icon, disabled, onPress }: { icon: 'add' | 'remove'; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityLabel={icon === 'add' ? 'Aumentar sinal' : 'Diminuir sinal'}
      disabled={disabled}
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: disabled ? colors.surfaceMuted : colors.brandSoft }}>
      <Icon name={icon} size={22} color={disabled ? colors.textTertiary : colors.brand} />
    </Pressable>
  );
}

function Banner({ tone, text }: { tone: 'ok' | 'erro'; text: string }) {
  return (
    <View style={{ padding: spacing.lg, borderRadius: radius.lg, backgroundColor: tone === 'ok' ? colors.successSoft : colors.dangerSoft }}>
      <Text variant="subhead" color={tone === 'ok' ? colors.success : colors.danger}>{text}</Text>
    </View>
  );
}
