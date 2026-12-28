import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Button, Card, IconTile, ListGroup, ListRow, Text } from '@/components/ui';
import { confirm, notify } from '@/lib/confirm';
import { connectMp, disconnectMp, getMpAccount, type MpAccount } from '@/pro/payments';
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

  const load = useCallback(async () => {
    setAccount(await getMpAccount());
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

        <ListGroup title="Como funciona" footer="A Tesourinha nunca vê a sua senha do Mercado Pago. Você pode desconectar quando quiser.">
          <ListRow icon="checkmark-circle" title="O dinheiro cai na sua conta" subtitle="O cliente paga na reserva e o valor vai direto para o seu Mercado Pago." />
          <ListRow icon="pricetag-outline" title="A comissão sai sozinha" subtitle="O Mercado Pago separa a comissão da Tesourinha no pagamento. Você vê o valor em cada atendimento." />
          <ListRow icon="shield-checkmark-outline" title="Menos faltas" subtitle="Quem já pagou tende a não faltar, e o horário fica garantido." />
        </ListGroup>

        {account && <Button title="Desconectar Mercado Pago" variant="ghost" icon="close-circle-outline" onPress={disconnect} />}
      </Sheet>
    </Screen>
  );
}

function Banner({ tone, text }: { tone: 'ok' | 'erro'; text: string }) {
  return (
    <View style={{ padding: spacing.lg, borderRadius: radius.lg, backgroundColor: tone === 'ok' ? colors.successSoft : colors.dangerSoft }}>
      <Text variant="subhead" color={tone === 'ok' ? colors.success : colors.danger}>{text}</Text>
    </View>
  );
}
