import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Card, ListGroup, ListRow, SectionHeader, Text } from '@/components/ui';
import { findService } from '@/data/catalog';
import { formatPrice } from '@/lib/format';
import {
  commissionOn,
  formatPercent,
  getCommissionNotices,
  getMyCommission,
  getNoticeDays,
  type CommissionNotice,
  type ServiceCommission,
} from '@/pro/commission';
import { usePro } from '@/store/pro-store';
import { colors, radius, spacing } from '@/theme';

const pad = (v: number) => String(v).padStart(2, '0');
const day = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/** "5% → 8%", ou "teto R$ 2,00 → sem teto" quando só o teto muda. */
const change = (n: CommissionNotice) =>
  n.oldPercent === n.newPercent
    ? `teto ${n.oldCap == null ? 'sem teto' : formatPrice(n.oldCap)} → ${n.newCap == null ? 'sem teto' : formatPrice(n.newCap)}`
    : `${formatPercent(n.oldPercent)} → ${formatPercent(n.newPercent)}`;

const scope = (n: CommissionNotice) =>
  n.services >= n.totalServices ? 'Todos os seus serviços' : `${n.services} dos seus ${n.totalServices} serviços`;

const period = (n: CommissionNotice) =>
  n.endsAt && n.kind === 'reducao' ? `De ${day(n.effectiveAt)} a ${day(n.endsAt)}` : `A partir de ${day(n.effectiveAt)}`;

/** Comissão Tesourinha: a taxa de hoje de cada serviço e as mudanças anunciadas. */
export default function Commission() {
  const { remote } = usePro();
  const [rates, setRates] = useState<ServiceCommission[] | null>(null);
  const [notices, setNotices] = useState<CommissionNotice[]>([]);
  const [days, setDays] = useState(30);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    setNow(Date.now());
    try {
      const [r, n, d] = await Promise.all([getMyCommission(), getCommissionNotices(), getNoticeDays()]);
      setRates(r);
      setNotices(n);
      setDays(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setRates([]);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const percents = (rates ?? []).map((r) => r.percent);
  const min = percents.length ? Math.min(...percents) : 0;
  const max = percents.length ? Math.max(...percents) : 0;
  const special = (rates ?? []).find((r) => r.ruleKind === 'campanha' || r.ruleKind === 'beneficio');
  const upcoming = notices.filter((n) => Date.parse(n.effectiveAt) > now).sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt));
  const past = notices.filter((n) => Date.parse(n.effectiveAt) <= now);

  return (
    <Screen>
      <ScreenHeader title="Comissão" subtitle="Taxa Tesourinha sobre os serviços pagos pelo app" />
      <Sheet contentStyle={{ gap: spacing.xxl }}>
        {!remote ? (
          <Text variant="subhead" color={colors.textSecondary}>A comissão aparece na versão conectada ao servidor.</Text>
        ) : rates === null ? (
          <ActivityIndicator color={colors.brand} style={{ padding: spacing.xl }} />
        ) : (
          <>
            {!!error && <Text variant="footnote" color={colors.danger}>{error}</Text>}
            <Card style={{ gap: spacing.xs }}>
              <Text variant="footnote" color={colors.textSecondary}>Sua comissão hoje</Text>
              <Text variant="largeTitle">{min === max ? formatPercent(max) : `${formatPercent(min)} a ${formatPercent(max)}`}</Text>
              {special ? (
                <Text variant="footnote" color={colors.textSecondary}>
                  {special.ruleKind === 'beneficio' ? 'Benefício' : 'Campanha'} "{special.ruleName}"{special.endsAt ? ` até ${day(special.endsAt)}` : ''}
                </Text>
              ) : (
                <Text variant="footnote" color={colors.textSecondary}>Vale para reservas feitas agora. Reservas já feitas mantêm a taxa de quando foram marcadas.</Text>
              )}
            </Card>

            {upcoming.length > 0 && (
              <ListGroup title="Próximas mudanças">
                {upcoming.map((n) => (
                  <ListRow
                    key={n.id}
                    icon={n.kind === 'aumento' ? 'trending-up' : 'pricetag-outline'}
                    title={`${period(n)} · ${change(n)}`}
                    subtitle={`${scope(n)} · avisado em ${day(n.createdAt)}`}
                  />
                ))}
              </ListGroup>
            )}

            <View>
              <SectionHeader title="Por serviço" />
              {rates.length === 0 ? (
                <Text variant="subhead" color={colors.textSecondary}>Nenhum serviço ativo no seu cadastro.</Text>
              ) : (
                <ListGroup footer="Valor da comissão no preço cadastrado de cada serviço, antes da taxa do Pix ou cartão.">
                  {rates.map((r) => {
                    const svc = findService(r.serviceId);
                    const cap = r.maxAmount != null ? ` · teto ${formatPrice(r.maxAmount)}` : '';
                    const until = r.ruleKind !== 'regra' && r.endsAt ? ` até ${day(r.endsAt)}` : '';
                    return (
                      <ListRow
                        key={r.serviceId}
                        title={`${svc?.name ?? 'Serviço'} · ${formatPercent(r.percent)}`}
                        subtitle={`${r.ruleName}${until}${cap}`}
                        value={`${formatPrice(commissionOn(r.price, r.percent, r.maxAmount))} de ${formatPrice(r.price)}`}
                      />
                    );
                  })}
                </ListGroup>
              )}
            </View>

            {past.length > 0 && (
              <ListGroup title="Mudanças anteriores">
                {past.slice(0, 10).map((n) => (
                  <ListRow key={n.id} icon="time-outline" title={`${period(n)} · ${change(n)}`} subtitle={scope(n)} />
                ))}
              </ListGroup>
            )}

            <View style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface }}>
              <Icon name="notifications-outline" size={20} color={colors.textSecondary} />
              <Text variant="footnote" color={colors.textSecondary} style={{ flex: 1 }}>
                Toda mudança na sua comissão é avisada aqui e por notificação. O prazo combinado para avisar um aumento é de {days} dias, com um lembrete 7 dias antes de valer.
              </Text>
            </View>
          </>
        )}
      </Sheet>
    </Screen>
  );
}
