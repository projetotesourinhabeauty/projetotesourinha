import { Icon } from '@/components/icon';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { appConfig } from '@/data/app-config';
import { moneyNote } from '@/data/booking-payment';
import { findProfessional, findService } from '@/data/catalog';
import { courseCover } from '@/data/imagery';
import { placeText } from '@/data/home-service';
import { answerPetSize, petBuild, petNames, STAGE_LABEL } from '@/data/pets';
import type { Booking, BookingPet, Course, Job, Professional } from '@/data/types';
import { notify } from '@/lib/confirm';
import { dayParts, formatDuration, formatPrice, timeAgo } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useApp } from '@/store/app-store';
import { colors, radius, shadow, spacing } from '@/theme';
import { Avatar, Badge, Button, IconTile, PressableScale, Rating, Text } from './ui';

/** serviceId e prive levam a escolha feita na lista (Pet Show, Privé) para a reserva. */
export function ProfessionalRow({ pro, compact, note, serviceId, prive }: { pro: Professional; compact?: boolean; note?: string; serviceId?: string; prive?: boolean }) {
  const { isFavorite, toggleFavorite } = useApp();
  const fav = isFavorite(pro.id);
  return (
    <PressableScale
      onPress={() => router.push({ pathname: '/professional/[id]', params: { id: pro.id } })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, padding: spacing.md, borderRadius: radius.xl, ...shadow.card }}>
      <Avatar name={pro.name} color={pro.avatarColor} uri={pro.imageUrl} size={compact ? 52 : 60} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>{pro.name}</Text>
          {pro.tesourinhaAlumni && <Icon name="ribbon" size={14} color={colors.brand} />}
          {pro.prive && appConfig.priveArea === 'ligada' && <Icon name="diamond-outline" size={14} color={colors.gold} />}
        </View>
        <Text variant="footnote" color={colors.textSecondary}>{note ?? pro.role}</Text>
        <Rating value={pro.rating} count={pro.reviewsCount} distanceKm={pro.distanceKm} />
      </View>
      <View style={{ alignItems: 'flex-end', gap: 8 }}>
        <PressableScale
          hapticStyle="selection"
          onPress={() => toggleFavorite(pro.id)}
          style={{ padding: 2 }}
          accessibilityLabel={fav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}>
          <Icon name={fav ? 'heart' : 'heart-outline'} size={20} color={fav ? colors.brand : colors.textTertiary} />
        </PressableScale>
        <Button title="Agendar" size="sm" full={false} onPress={() => router.push({ pathname: '/book/[id]', params: { id: pro.id, ...(serviceId ? { serviceId } : {}), ...(prive ? { prive: '1' } : {}) } })} />
      </View>
    </PressableScale>
  );
}

export function CourseRow({ course, student }: { course: Course; student?: boolean }) {
  const { enrollments } = useApp();
  const enrolled = enrollments.includes(course.id);
  const full = course.seatsTaken >= course.seats;
  return (
    <PressableScale
      onPress={() => router.push({ pathname: student ? '/student/[id]' : '/courses/[id]', params: { id: course.id } })}
      style={{ flexDirection: 'row', gap: spacing.md, backgroundColor: colors.surface, padding: spacing.md, borderRadius: radius.xl, alignItems: 'center', ...shadow.card }}>
      <View style={{ width: 76, height: 76, borderRadius: radius.lg, backgroundColor: colors.black, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <Image source={{ uri: courseCover(course, 240, 240) }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text variant="headline" numberOfLines={1}>{course.title}</Text>
        <Text variant="footnote" color={colors.textSecondary} numberOfLines={1}>{course.subtitle}</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
          {enrolled ? <Badge label="INSCRITO" tone="success" icon="checkmark" /> : full ? <Badge label="LISTA DE ESPERA" tone="neutral" /> : <Badge label="GRATUITO" />}
          <Badge label={`${course.durationHours}H · ${course.modality.toUpperCase()}`} tone="neutral" />
        </View>
      </View>
      <Icon name="chevron-forward" size={18} color={colors.textTertiary} />
    </PressableScale>
  );
}

export function JobRow({ job }: { job: Job }) {
  const { applications } = useApp();
  const applied = applications.includes(job.id);
  return (
    <PressableScale
      onPress={() => router.push({ pathname: '/jobs/[id]', params: { id: job.id } })}
      style={{ flexDirection: 'row', gap: spacing.md, backgroundColor: colors.surface, padding: spacing.md, borderRadius: radius.xl, alignItems: 'center', ...shadow.card }}>
      <IconTile icon={job.icon} size={50} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="headline" numberOfLines={1}>{job.title}</Text>
        <Text variant="footnote" color={colors.textSecondary} numberOfLines={1}>{job.company} · {job.location}</Text>
        <Text variant="caption" color={colors.textTertiary}>{job.type} · {timeAgo(job.postedAt)}</Text>
      </View>
      {applied ? (
        <Badge label="ENVIADO" tone="success" icon="checkmark" />
      ) : (
        <Button title="Ver vaga" size="sm" full={false} onPress={() => router.push({ pathname: '/jobs/[id]', params: { id: job.id } })} />
      )}
    </PressableScale>
  );
}

const PAY_BADGE = {
  pendente: { label: 'PAGAMENTO PENDENTE', tone: 'brand' },
  aprovado: { label: 'PAGO PELO APP', tone: 'success' },
  recusado: { label: 'PAGAMENTO RECUSADO', tone: 'danger' },
  estornado: { label: 'PAGAMENTO DEVOLVIDO', tone: 'neutral' },
} as const;

export function BookingCard({ booking, onCancel, onPay, paying }: { booking: Booking; onCancel?: () => void; onPay?: () => void; paying?: boolean }) {
  const pro = findProfessional(booking.professionalId);
  const service = findService(booking.serviceId);
  if (!pro || !service) return null;
  const { day, month, weekday } = dayParts(booking.date);
  const cancelled = booking.status === 'cancelado';
  const online = booking.paymentMethod === 'mercadopago';
  const paid = online && booking.paymentStatus === 'aprovado';
  const canPay = online && !cancelled && booking.status === 'confirmado' && (booking.paymentStatus === 'pendente' || booking.paymentStatus === 'recusado');
  const pay = online && (!cancelled || paid || booking.paymentStatus === 'estornado')
    ? paid && booking.paymentPlan === 'sinal' ? { label: 'SINAL PAGO', tone: 'success' as const } : PAY_BADGE[booking.paymentStatus ?? 'pendente']
    : null;
  const note = moneyNote(booking);
  const canClaim = !!booking.prive && booking.status === 'concluido' && Date.now() - Date.parse(`${booking.date}T${booking.time}:00-03:00`) < appConfig.priveGuaranteeDays * 86400_000;
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.xl, overflow: 'hidden', ...shadow.card, opacity: cancelled ? 0.6 : 1 }}>
      <View style={{ flexDirection: 'row', padding: spacing.lg, gap: spacing.lg, alignItems: 'center' }}>
        <View style={{ width: 62, alignItems: 'center', paddingVertical: 8, borderRadius: radius.lg, backgroundColor: cancelled ? colors.surfaceMuted : colors.brandSoft }}>
          <Text variant="caption2" color={cancelled ? colors.textSecondary : colors.brand}>{month}</Text>
          <Text variant="title1" color={cancelled ? colors.textSecondary : colors.brandDark} style={{ lineHeight: 32 }}>{day}</Text>
          <Text variant="caption" color={colors.textSecondary}>{booking.time}</Text>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text variant="headline">{service.name}</Text>
          <Text variant="footnote" color={colors.textSecondary}>com {pro.name} · {formatDuration(booking.durationMin ?? service.durationMin)}</Text>
          <Text variant="footnote" color={colors.textSecondary} style={{ textTransform: 'capitalize' }}>{weekday} · {placeText(booking, pro)}</Text>
          {!!booking.pets?.length && <Text variant="footnote" color={colors.textSecondary}>Para {petNames(booking.pets)}</Text>}
          <View style={{ marginTop: 4, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {cancelled ? <Badge label={booking.noShow ? 'FALTA' : 'CANCELADO'} tone="danger" /> : booking.status === 'concluido' ? <Badge label="CONCLUÍDO" tone="neutral" /> : <Badge label="CONFIRMADO" tone="success" icon="checkmark" />}
            {booking.prive && <Badge label="PRIVÉ" tone="gold" />}
            {booking.status === 'confirmado' && booking.petStage && <Badge label={STAGE_LABEL[booking.petStage].toUpperCase()} icon="paw" />}
            {pay && <Badge label={pay.label} tone={pay.tone} />}
          </View>
        </View>
        <Avatar name={pro.name} color={pro.avatarColor} uri={pro.imageUrl} size={40} />
      </View>
      {booking.status === 'confirmado' && booking.pets?.filter((p) => p.proposal === 'pendente').map((p) => <PriceProposal key={p.petId} bookingId={booking.id} pet={p} />)}
      {canPay && onPay && (
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
          <Button
            title={
              booking.paymentStatus === 'recusado'
                ? 'Tentar pagar de novo'
                : booking.paymentPlan === 'sinal' && booking.chargeAmount
                  ? `Pagar sinal · ${formatPrice(booking.chargeAmount)}`
                  : 'Pagar agora · Pix ou cartão'
            }
            icon="wallet-outline"
            size="md"
            loading={paying}
            onPress={onPay}
          />
        </View>
      )}
      {note && (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.separator, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
          <Text variant="footnote" color={colors.textSecondary}>{note}</Text>
        </View>
      )}
      {(booking.pets?.some((p) => p.hasReport) || canClaim) && (
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.sm }}>
          {booking.pets?.some((p) => p.hasReport) && (
            <Button title="Ver boletim do pet" icon="paw-outline" size="md" variant="secondary" onPress={() => router.push({ pathname: '/pet-report/[id]', params: { id: booking.id } })} />
          )}
          {canClaim && (
            <Button title="Acionar Garantia Privé" icon="shield-checkmark-outline" size="md" variant="outline" onPress={() => router.push({ pathname: '/concierge/new', params: { booking: booking.id } })} />
          )}
        </View>
      )}
      {booking.status === 'confirmado' && onCancel && (
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.separator }}>
          {/* Horário pago pelo app não é remarcado aqui: cancelar devolve o valor pela regra de prazo. */}
          {!paid && (
            <>
              <PressableScale
                style={{ flex: 1, paddingVertical: 12, alignItems: 'center' }}
                onPress={() => router.push({ pathname: '/book/[id]', params: { id: pro.id, serviceId: service.id, reschedule: booking.id } })}>
                <Text variant="subhead" weight="600" color={colors.text}>Remarcar</Text>
              </PressableScale>
              <View style={{ width: 1, backgroundColor: colors.separator }} />
            </>
          )}
          <PressableScale
            style={{ flex: 1, paddingVertical: 12, alignItems: 'center' }}
            onPress={() => {
              haptic.warning();
              onCancel();
            }}>
            <Text variant="subhead" weight="600" color={colors.danger}>Cancelar</Text>
          </PressableScale>
        </View>
      )}
    </View>
  );
}

/** O profissional corrigiu o porte na chegada: o preço só muda se o tutor aceitar aqui. */
function PriceProposal({ bookingId, pet }: { bookingId: string; pet: BookingPet }) {
  const { refreshBookings } = useApp();
  const [busy, setBusy] = useState(false);
  const answer = async (accept: boolean) => {
    setBusy(true);
    try {
      await answerPetSize(bookingId, pet.petId, accept);
      await refreshBookings();
    } catch (e) {
      notify('Não foi possível responder', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.brandSoft, gap: spacing.sm }}>
      <Text variant="subhead" weight="600">Novo preço para {pet.name}</Text>
      <Text variant="footnote" color={colors.textSecondary}>
        O profissional conferiu o porte: {petBuild(pet.proposedSize ?? pet.size, pet.proposedCoat ?? pet.coat).toLowerCase()}. O serviço passa de {formatPrice(pet.price)} para {formatPrice(pet.proposedPrice ?? pet.price)}. Nada muda se você não aceitar.
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button title="Aceitar" size="sm" full={false} loading={busy} onPress={() => void answer(true)} />
        <Button title="Recusar" size="sm" full={false} variant="outline" disabled={busy} onPress={() => void answer(false)} />
      </View>
    </View>
  );
}
