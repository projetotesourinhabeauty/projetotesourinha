import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { AppointmentPets } from '@/components/appointment-pets';
import { StatusBadge } from '@/components/pro';
import { BottomBar, Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Avatar, Badge, Button, Card, EmptyState, IconTile, ListGroup, ListRow, Text } from '@/components/ui';
import { findService } from '@/data/catalog';
import { confirm } from '@/lib/confirm';
import { formatDayLong, formatDuration, formatPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { callPhone, openMaps, openWhatsApp } from '@/pro/contact';
import { endTime, isPast } from '@/pro/time';
import type { AppointmentStatus } from '@/pro/types';
import { usePro } from '@/store/pro-store';
import { colors, spacing } from '@/theme';

export default function AppointmentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { appointments, setStatus, profile } = usePro();
  const appt = appointments.find((a) => a.id === id);

  if (!appt) {
    return (
      <Screen>
        <ScreenHeader title="Atendimento" />
        <Sheet>
          <EmptyState icon="calendar-outline" title="Atendimento não encontrado" text="Ele pode ter sido removido." />
        </Sheet>
      </Screen>
    );
  }

  const service = findService(appt.serviceId);
  const started = isPast(appt.date, appt.time);
  const open = appt.status === 'confirmado';
  const first = appt.clientName.split(' ')[0];
  const paidOnline = appt.paymentMethod === 'mercadopago' && appt.paymentStatus === 'aprovado';
  const deposit = appt.paymentPlan === 'sinal';
  const paid = appt.paidAmount ?? 0;
  const keep = Math.min(appt.depositAmount ?? 0, paid);
  const payText =
    appt.source !== 'app' || appt.paymentMethod !== 'mercadopago'
      ? appt.atHome ? 'No atendimento' : 'No local'
      : appt.paymentStatus === 'aprovado' && deposit
        ? `Sinal pago · ${formatPrice(paid)}`
        : { pendente: 'Pelo app · aguardando', aprovado: `Pago pelo app · ${formatPrice(paid)}`, recusado: 'Pelo app · recusado', estornado: 'Devolvido ao cliente' }[appt.paymentStatus ?? 'pendente'];
  const paySub = !paidOnline
    ? undefined
    : deposit
      ? `O sinal já está na sua conta do Mercado Pago. ${first} paga ${formatPrice(Math.max(appt.price - paid, 0))} no atendimento.`
      : `O valor já está na sua conta do Mercado Pago, com a comissão descontada.${appt.price - paid > 0.009 ? ` Faltam ${formatPrice(appt.price - paid)}, pagos no atendimento.` : ''}`;
  const refundLabel = { pendente: 'em andamento', feito: 'feita', falhou: 'com problema: a Tesourinha vai acompanhar' }[appt.refundStatus ?? 'pendente'];
  const history = appointments.filter((a) => a.clientName === appt.clientName && a.id !== appt.id && a.status === 'concluido');

  const place = appt.address;
  const street = place && `${place.street}, ${place.number}`;
  const cityLine = place && `${place.neighborhood ? `${place.neighborhood}, ` : ''}${place.city}/${place.state}`;

  const change = (status: AppointmentStatus) => {
    setStatus(appt.id, status);
    if (status === 'concluido') haptic.success();
    else haptic.warning();
  };

  return (
    <Screen>
      <ScreenHeader title="Atendimento" subtitle={`${formatDayLong(appt.date)} · ${appt.time}`} />
      <Sheet contentStyle={{ gap: spacing.xxl, paddingBottom: 200 }}>
        <Card style={{ alignItems: 'center', gap: spacing.sm }}>
          <Avatar name={appt.clientName} size={72} color={colors.brand} />
          <Text variant="title2" align="center">{appt.clientName}</Text>
          <Text variant="subhead" color={colors.textSecondary}>{appt.clientPhone}</Text>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <StatusBadge status={appt.status} overdue={open && started} />
            {appt.firstVisit && <Badge label="1ª VEZ" tone="dark" />}
            {appt.prive && <Badge label="PRIVÉ" tone="gold" icon="diamond-outline" />}
            <Badge label={appt.source === 'app' ? 'PELO APP' : 'ENCAIXE'} tone="neutral" icon={appt.source === 'app' ? 'phone-portrait' : 'create'} />
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignSelf: 'stretch', marginTop: spacing.sm }}>
            <Button
              title="WhatsApp"
              icon="logo-whatsapp"
              size="md"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => openWhatsApp(appt.clientPhone, `Olá, ${first}! Aqui é ${profile?.name.split(' ')[0]}, do Tesourinha Beauty.`)}
            />
            <Button title="Ligar" icon="call" size="md" variant="outline" style={{ flex: 1 }} onPress={() => callPhone(appt.clientPhone)} />
          </View>
        </Card>

        {appt.prive && (
          <Card style={{ backgroundColor: colors.black, gap: 4 }}>
            <Text variant="headline" color={colors.gold}>Atendimento Privé</Text>
            <Text variant="footnote" color={colors.textOnDarkSecondary}>Você assinou o termo de sigilo: nada de fotos, comentários ou menções sem autorização por escrito.</Text>
          </Card>
        )}

        {!!appt.pets?.length && <AppointmentPets appt={appt} />}

        <ListGroup title="Serviço">
          <ListRow left={<IconTile icon={service?.icon ?? 'cut-outline'} size={40} />} title={service?.name ?? 'Serviço'} subtitle={`${appt.time} – ${endTime(appt.time, appt.durationMin)} · ${formatDuration(appt.durationMin)}`} value={formatPrice(appt.price)} />
          {appt.commissionPercent != null && [
              <ListRow
                key="comissao"
                icon="pricetag-outline"
                title={`Comissão Tesourinha (${appt.commissionPercent.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%)`}
                subtitle={(appt.travelFee ?? 0) > 0 ? (appt.commissionOnTravel ? 'Sobre o serviço e o deslocamento' : 'Só sobre o serviço, sem o deslocamento') : 'Taxa gravada no momento da reserva'}
                value={`− ${formatPrice(appt.commissionAmount ?? 0)}`}
              />,
              <ListRow key="liquido" icon="wallet-outline" title="Você recebe" value={formatPrice(appt.price - (appt.commissionAmount ?? 0))} />,
          ]}
          <ListRow
            icon="cash-outline"
            title="Pagamento"
            subtitle={paySub}
            value={payText}
          />
          {(appt.retainedAmount ?? 0) > 0 && (
            <ListRow icon="wallet-outline" title="Sinal que ficou com você" subtitle="Cancelamento fora do prazo ou falta" value={formatPrice(appt.retainedAmount!)} />
          )}
          {(appt.refundAmount ?? 0) > 0 && (
            <ListRow icon="arrow-undo-outline" title="Devolvido ao cliente" subtitle={`Devolução automática pelo Mercado Pago ${refundLabel}`} value={formatPrice(appt.refundAmount!)} />
          )}
          {appt.notes ? <ListRow icon="document-text-outline" title="Observações" subtitle={appt.notes} /> : null}
        </ListGroup>

        {appt.atHome && (
          <ListGroup
            title={appt.pickup ? 'Leva e traz' : 'Atendimento a domicílio'}
            footer={place ? 'Use o endereço só para este atendimento. Ele some do app 2 dias depois.' : open ? 'O endereço completo aparece aqui quando o pagamento da reserva for confirmado.' : undefined}>
            <ListRow
              icon="location-outline"
              title={street ? [street, place?.complement].filter(Boolean).join(' · ') : appt.homeArea ?? 'Endereço do cliente'}
              subtitle={place ? `${cityLine} · CEP ${place.cep.replace(/^(\d{5})/, '$1-')}` : undefined}
              onPress={street ? () => openMaps(`${street}, ${cityLine}, ${place!.cep}`) : undefined}
            />
            {place?.reference ? <ListRow icon="information-circle-outline" title="Referência" subtitle={place.reference} /> : null}
            <ListRow icon="navigate-outline" title={appt.pickup ? 'Taxa do leva e traz' : 'Deslocamento'} subtitle={`Cerca de ${appt.distanceKm ?? '?'} km · ${appt.travelMin ?? 0} min bloqueados antes e depois`} value={formatPrice(appt.travelFee ?? 0)} />
          </ListGroup>
        )}

        <ListGroup title="Histórico com você" footer={history.length ? undefined : 'Primeiro atendimento registrado com esta cliente.'}>
          <ListRow icon="repeat-outline" title="Atendimentos concluídos" value={String(history.length)} />
          {history.length > 0 && <ListRow icon="cash-outline" title="Total já gasto" value={formatPrice(history.reduce((s, a) => s + a.price, 0))} />}
        </ListGroup>

        {open && !started && (
          <Button
            title="Cancelar atendimento"
            variant="ghost"
            icon="close-circle-outline"
            onPress={() =>
              confirm(
                'Cancelar atendimento?',
                paidOnline
                  ? `${first} já pagou ${formatPrice(paid)} pelo app. Ao cancelar, esse valor volta inteiro para ${first} automaticamente pelo seu Mercado Pago. Avise pelo WhatsApp para remarcar.`
                  : `Avise ${first} pelo WhatsApp para remarcar. O horário volta a ficar livre.`,
                'Cancelar atendimento',
                () => {
                  change('cancelado');
                  router.back();
                },
              )
            }
            style={{ marginTop: -spacing.md }}
          />
        )}
        {!open && appt.status !== 'cancelado' && !appt.refundStatus && (
          <Button title="Desfazer e voltar para confirmado" variant="ghost" icon="arrow-undo-outline" onPress={() => change('confirmado')} style={{ marginTop: -spacing.md }} />
        )}
      </Sheet>

      {open && (
        <BottomBar>
          {started ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Não veio"
                variant="outline"
                icon="close"
                style={{ flex: 1 }}
                onPress={() =>
                  paidOnline
                    ? confirm(
                        `${first} não veio?`,
                        `Você fica com o sinal de ${formatPrice(keep)}` +
                          (paid - keep > 0.009 ? ` e ${formatPrice(paid - keep)} voltam para ${first} automaticamente pelo Mercado Pago.` : '.') +
                          ' Depois disso, não dá para desfazer.',
                        'Marcar falta',
                        () => change('nao_compareceu'),
                      )
                    : change('nao_compareceu')
                }
              />
              <Button title="Concluir" icon="checkmark" style={{ flex: 2 }} onPress={() => change('concluido')} />
            </View>
          ) : (
            <Text variant="footnote" color={colors.textSecondary} align="center" style={{ paddingVertical: spacing.sm }}>
              Os botões para concluir aparecem quando chegar o horário.
            </Text>
          )}
        </BottomBar>
      )}
    </Screen>
  );
}
