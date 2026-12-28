import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Card, ListGroup, ListRow, SectionHeader, Text } from '@/components/ui';
import { findService } from '@/data/catalog';
import { formatPrice, monthLabel } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { getStatement, totals, type StatementLine } from '@/pro/statement';
import { usePro } from '@/store/pro-store';
import { colors, radius, spacing } from '@/theme';

const pad = (v: number) => String(v).padStart(2, '0');
const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

const RELEASE: Record<NonNullable<StatementLine['releaseStatus']>, string> = {
  liberado: 'liberado',
  a_liberar: 'a liberar',
  aguardando: 'aguardando o Mercado Pago',
  devolvido: 'devolvido ao cliente',
};

/** Extrato do mês: bruto, comissão, taxa do Pix ou cartão, líquido e data do repasse. */
export default function Statement() {
  const { appointments, remote } = usePro();
  const [offset, setOffset] = useState(0);
  const [lines, setLines] = useState<StatementLine[] | null>(null);
  const [error, setError] = useState('');

  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const label = offset === 0 ? 'Este mês' : monthLabel(from);
  const key = from.getTime();

  const load = useCallback(async () => {
    setLines(null);
    setError('');
    try {
      const start = new Date(key);
      setLines(await getStatement(start, new Date(start.getFullYear(), start.getMonth() + 1, 1)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setLines([]);
    }
  }, [key]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const t = totals(lines ?? []);
  const name = (id: string) => appointments.find((a) => a.id === id)?.clientName ?? 'Cliente';
  const move = (d: number) => {
    haptic.selection();
    setOffset((o) => o + d);
  };

  return (
    <Screen>
      <ScreenHeader title="Extrato" subtitle="Atendimentos, comissão, taxas e repasses" />
      <Sheet contentStyle={{ gap: spacing.xxl }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable onPress={() => move(-1)} hitSlop={12} accessibilityLabel="Mês anterior">
            <Icon name="chevron-back" size={22} color={colors.brand} />
          </Pressable>
          <Text variant="headline">{label}</Text>
          <Pressable onPress={() => offset < 0 && move(1)} disabled={offset >= 0} hitSlop={12} accessibilityLabel="Próximo mês">
            <Icon name="chevron-forward" size={22} color={offset < 0 ? colors.brand : colors.textTertiary} />
          </Pressable>
        </View>

        {!remote ? (
          <Text variant="subhead" color={colors.textSecondary}>O extrato fica disponível na versão conectada ao servidor.</Text>
        ) : lines === null ? (
          <ActivityIndicator color={colors.brand} style={{ padding: spacing.xl }} />
        ) : (
          <>
            {!!error && <Text variant="footnote" color={colors.danger}>{error}</Text>}
            <Card style={{ gap: spacing.xs }}>
              <Text variant="footnote" color={colors.textSecondary}>Líquido na sua conta do Mercado Pago</Text>
              <Text variant="largeTitle">{formatPrice(t.net)}</Text>
              {t.toRelease > 0 && (
                <Text variant="footnote" color={colors.textSecondary}>{formatPrice(t.toRelease)} ainda a liberar pelo Mercado Pago</Text>
              )}
              <Text variant="footnote" color={colors.textSecondary}>+ {formatPrice(t.paidLocal)} recebidos no local</Text>
            </Card>

            <ListGroup
              title={`Resumo · ${t.count} atendimento${t.count === 1 ? '' : 's'}`}
              footer={t.estimated ? 'Valores com ≈ são estimados: o Mercado Pago ainda não informou a taxa ou houve devolução parcial.' : undefined}>
              <ListRow icon="cut-outline" title="Bruto dos atendimentos" value={formatPrice(t.gross)} />
              <ListRow icon="wallet-outline" title="Pago pelo app" value={formatPrice(t.paidApp)} />
              <ListRow icon="cash-outline" title="Pago no local" value={formatPrice(t.paidLocal)} />
              {t.refunded > 0 && <ListRow icon="arrow-undo-outline" title="Devolvido a clientes" value={`− ${formatPrice(t.refunded)}`} />}
              <ListRow icon="pricetag-outline" title="Comissão Tesourinha descontada" subtitle="Separada pelo Mercado Pago no pagamento" value={`− ${formatPrice(t.commission)}`} />
              <ListRow icon="document-text-outline" title="Taxa do Pix ou cartão" subtitle="Cobrada pelo Mercado Pago" value={`− ${formatPrice(t.fee)}`} />
              {t.commissionLocal > 0 && (
                <ListRow
                  icon="information-circle-outline"
                  title="Comissão de atendimentos pagos no local"
                  subtitle="Registrada na reserva, não descontada pelo app"
                  value={formatPrice(t.commissionLocal)}
                />
              )}
            </ListGroup>

            <View>
              <SectionHeader title="Atendimentos" />
              {lines.length === 0 ? (
                <Text variant="subhead" color={colors.textSecondary}>Nenhum atendimento concluído ou pago pelo app neste mês.</Text>
              ) : (
                <ListGroup>
                  {lines.map((l) => {
                    const svc = findService(l.serviceId);
                    const what = l.status === 'concluido' ? '' : l.status === 'nao_compareceu' ? ' · falta' : ' · cancelado';
                    const parts =
                      l.paidApp > 0
                        ? [
                            `pelo app ${formatPrice(l.paidApp)}`,
                            l.paidLocal > 0 ? `no local ${formatPrice(l.paidLocal)}` : '',
                            l.refunded > 0 ? `devolvido ${formatPrice(l.refunded)}` : '',
                            `comissão ${l.estimated ? '≈ ' : ''}${formatPrice(l.commission)}`,
                            `taxa ${formatPrice(l.fee)}`,
                            `líquido ${l.estimated ? '≈ ' : ''}${formatPrice(l.net)}`,
                            l.releaseStatus ? `repasse ${l.releaseAt && l.releaseStatus !== 'devolvido' ? `${dayMonth(l.releaseAt)} · ` : ''}${RELEASE[l.releaseStatus]}` : '',
                          ]
                        : ['pago no local'];
                    return (
                      <ListRow
                        key={l.bookingId}
                        title={`${dayMonth(l.startsAt)} · ${name(l.bookingId)}`}
                        subtitle={`${svc?.name ?? 'Serviço'}${what}\n${parts.filter(Boolean).join(' · ')}`}
                        value={formatPrice(l.gross)}
                      />
                    );
                  })}
                </ListGroup>
              )}
            </View>

            <View style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface }}>
              <Icon name="information-circle-outline" size={20} color={colors.textSecondary} />
              <Text variant="footnote" color={colors.textSecondary} style={{ flex: 1 }}>
                O dinheiro pago pelo app cai na sua conta do Mercado Pago, já sem a comissão e a taxa. A data do repasse é quando o Mercado Pago libera o valor para saque.
              </Text>
            </View>
          </>
        )}
      </Sheet>
    </Screen>
  );
}
