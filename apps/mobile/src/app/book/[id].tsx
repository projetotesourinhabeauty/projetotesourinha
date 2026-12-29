import { Icon } from '@/components/icon';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { MonthCalendar } from '@/components/calendar';
import { BottomBar, Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Avatar, Button, Card, PressableScale, Rating, Text } from '@/components/ui';
import { getPaymentOptions, payBooking, type PaymentOptions } from '@/data/booking-payment';
import { findProfessional, findService, services } from '@/data/catalog';
import { addressLine, durationFor, getHomeQuote, listAddresses, offerText, priceFor, servicePlaces, type Address, type HomeQuote } from '@/data/home-service';
import type { BookingPlace, IconName, PaymentMethod, PaymentPlan } from '@/data/types';
import { formatDayLong, formatDuration, formatPrice } from '@/lib/format';
import { overlapsBusy, weekdayOf } from '@/data/mappers';
import { haptic } from '@/lib/haptics';
import { useApp, type Availability } from '@/store/app-store';
import { colors, radius, shadow, spacing } from '@/theme';

/** Modo demonstração: simula horários já ocupados de forma determinística por dia/profissional. */
function isTaken(proId: string, day: string, time: string) {
  let h = 0;
  for (const ch of `${proId}${day}${time}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 4 === 0;
}

export default function Book() {
  // date (YYYY-MM-DD) e time (HH:mm) chegam preenchidos quando o agendamento começa na landing page.
  const { id, serviceId, reschedule, date, time: timeParam } = useLocalSearchParams<{
    id: string; serviceId?: string; reschedule?: string; date?: string; time?: string;
  }>();
  const pro = findProfessional(id);
  const { createBooking, cancelBooking, bookings, getAvailability, refreshBookings, remote } = useApp();
  const proServices = useMemo(() => services.filter((s) => pro?.serviceIds.includes(s.id) && servicePlaces(pro, s.id).length > 0), [pro]);
  const [svc, setSvc] = useState(proServices.find((s) => s.id === findService(serviceId)?.id)?.id ?? proServices[0]?.id);
  const validDay = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const [day, setDay] = useState<string | null>(validDay);
  const [time, setTime] = useState<string | null>(validDay && timeParam && pro?.workingHours.includes(timeParam) ? timeParam : null);

  const [avail, setAvail] = useState<Availability | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [payOpts, setPayOpts] = useState<PaymentOptions | null>(null);
  const [choice, setChoice] = useState<PayChoice | null>(null);
  const proId = pro?.id;

  // Atendimento a domicílio: onde, em qual endereço e quanto custa o deslocamento.
  const places = pro && svc ? servicePlaces(pro, svc) : [];
  const [wantPlace, setWantPlace] = useState<BookingPlace | null>(bookings.find((b) => b.id === reschedule)?.place ?? null);
  const place: BookingPlace = wantPlace && places.includes(wantPlace) ? wantPlace : places[0] ?? 'local';
  const atHome = place === 'domicilio';
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [quote, setQuote] = useState<HomeQuote | null>(null);
  const [homeError, setHomeError] = useState('');

  // Recarrega ao voltar da tela de endereços; o mais novo vem primeiro e já fica escolhido.
  useFocusEffect(useCallback(() => {
    if (!atHome) return;
    let cancelled = false;
    setHomeError('');
    listAddresses()
      .then((list) => {
        if (cancelled) return;
        setAddresses((old) => {
          const added = old && list.find((a) => !old.some((o) => o.id === a.id));
          setAddressId((cur) => added?.id ?? (list.some((a) => a.id === cur) ? cur : list[0]?.id ?? null));
          return list;
        });
      })
      .catch((e) => !cancelled && setHomeError(e instanceof Error ? e.message : String(e)));
    return () => { cancelled = true; };
  }, [atHome]));

  useEffect(() => {
    setQuote(null);
    if (!atHome || !proId || !addressId) return;
    let cancelled = false;
    setHomeError('');
    getHomeQuote(proId, addressId)
      .then((q) => !cancelled && setQuote(q))
      .catch((e) => !cancelled && setHomeError(e instanceof Error ? e.message : String(e)));
    return () => { cancelled = true; };
  }, [atHome, proId, addressId]);

  // Formas de pagamento deste profissional (pelo app só se ele conectou o Mercado Pago).
  useEffect(() => {
    if (!proId || !remote) return;
    let cancelled = false;
    void getPaymentOptions(proId).then((o) => !cancelled && setPayOpts(o));
    return () => { cancelled = true; };
  }, [proId, remote]);

  // Horários ocupados e folgas vêm do Supabase (no modo demonstração, são simulados).
  useEffect(() => {
    setAvail(null);
    if (!proId || !day || !remote) return;
    let cancelled = false;
    void getAvailability(proId, day).then((a) => !cancelled && setAvail(a));
    return () => { cancelled = true; };
  }, [proId, day, remote, getAvailability]);

  if (!pro) return null;
  const dayHours = day && pro.hoursByWeekday ? pro.hoursByWeekday[weekdayOf(day)] ?? [] : pro.workingHours;
  const loadingSlots = remote && !!day && !avail;
  const service = proServices.find((s) => s.id === svc);
  const myTaken = new Set(bookings.filter((b) => b.professionalId === pro.id && b.date === day && b.status === 'confirmado').map((b) => b.time));
  const duration = service ? durationFor(pro, service) : 0;
  const travelMin = atHome ? quote?.travelMin ?? 0 : 0;
  const homeReady = !atHome || !!quote?.available;
  const total = service ? priceFor(pro, service) + (atHome ? quote?.fee ?? 0 : 0) : 0;
  const slotTaken = (t: string) => (remote ? !!avail && overlapsBusy(t, duration, avail.busy, travelMin) : isTaken(pro.id, day!, t));
  const now = new Date();
  const isPast = (t: string) => {
    if (!day) return false;
    const [hh, mm] = t.split(':').map(Number);
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d, hh, mm) <= now;
  };

  const online = !!payOpts?.online;
  const mode = payOpts?.prepayMode ?? 'nenhum';
  // Opções que este profissional aceita (o banco confere de novo na reserva).
  const allowed: PayChoice[] = !online
    ? ['local']
    : mode === 'sinal'
      ? ['sinal', 'total']
      : mode === 'total'
        ? ['total']
        : payOpts?.payLocal
          ? ['total', 'local']
          : ['total'];
  const picked: PayChoice = choice && allowed.includes(choice) ? choice : allowed[0];
  const method: PaymentMethod = picked === 'local' ? 'local' : 'mercadopago';
  const plan: PaymentPlan = picked === 'sinal' ? 'sinal' : 'total';
  const pct = Math.round(payOpts?.depositPercent ?? 0);
  const hours = payOpts?.freeCancelHours ?? 24;

  const confirmBooking = async () => {
    if (!service || !day || !time || saving || !homeReady) return;
    setSaving(true);
    setError('');
    const res = await createBooking({ professionalId: pro.id, serviceId: service.id, date: day, time, paymentMethod: method, paymentPlan: plan, place, addressId: atHome ? addressId ?? undefined : undefined });
    if (!res.ok) {
      haptic.warning();
      setError(res.error);
      setTime(null);
      setSaving(false);
      if (remote) void getAvailability(pro.id, day).then(setAvail);
      return;
    }
    if (reschedule) cancelBooking(reschedule);
    haptic.success();
    let payError = '';
    if (method === 'mercadopago') {
      // Na web, o checkout abre nesta aba e volta para "Agendamentos"; no celular, abre o navegador.
      try {
        await payBooking(res.data.id);
        await refreshBookings();
      } catch (e) {
        payError = e instanceof Error ? e.message : String(e);
      }
    }
    setSaving(false);
    router.replace({ pathname: '/booking-success', params: { id: res.data.id, ...(payError ? { payError } : {}) } });
  };

  return (
    <Screen>
      <ScreenHeader title={reschedule ? 'Remarcar horário' : 'Agendar horário'} />
      <Sheet contentStyle={{ gap: spacing.xxl, paddingBottom: 200 }}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Avatar name={pro.name} color={pro.avatarColor} uri={pro.imageUrl} size={60} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="headline">{pro.name}</Text>
            <Text variant="footnote" color={colors.textSecondary}>{pro.role}</Text>
            <Rating value={pro.rating} count={pro.reviewsCount} />
          </View>
        </Card>

        <View>
          <Text variant="headline" style={{ marginBottom: spacing.md }}>Serviço</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.xl }} contentContainerStyle={{ paddingHorizontal: spacing.xl, gap: spacing.sm, paddingBottom: 6 }}>
            {proServices.map((s) => {
              const active = s.id === svc;
              return (
                <PressableScale
                  key={s.id}
                  hapticStyle="selection"
                  onPress={() => { setSvc(s.id); setTime(null); }}
                  style={{ width: 150, padding: spacing.md, borderRadius: radius.lg, backgroundColor: active ? colors.black : colors.surface, borderWidth: 1, borderColor: active ? colors.black : colors.border, gap: 4 }}>
                  <Icon name={s.icon} size={20} color={colors.brand} />
                  <Text variant="subhead" weight="600" color={active ? colors.white : colors.text} numberOfLines={1}>{s.name}</Text>
                  <Text variant="caption" color={active ? colors.textOnDarkSecondary : colors.textSecondary}>{offerText(pro, s)}</Text>
                </PressableScale>
              );
            })}
          </ScrollView>
        </View>

        {places.includes('domicilio') && (
          <View style={{ gap: spacing.sm }}>
            <Text variant="headline" style={{ marginBottom: spacing.xs }}>Onde</Text>
            {places.includes('local') && (
              <PayOption icon="location-outline" title="No local do profissional" text={pro.neighborhood} active={!atHome} onPress={() => { setWantPlace('local'); setTime(null); }} />
            )}
            <PayOption icon="home-outline" title="No meu endereço" text={places.includes('local') ? 'O profissional vai até você.' : 'Este serviço é feito só a domicílio.'} active={atHome} onPress={() => { setWantPlace('domicilio'); setTime(null); }} />
            {atHome && (
              <Card style={{ gap: spacing.md }}>
                {addresses === null && !homeError ? (
                  <ActivityIndicator color={colors.brand} />
                ) : (
                  (addresses ?? []).map((a) => (
                    <Pressable key={a.id} accessibilityRole="radio" accessibilityState={{ checked: a.id === addressId }} onPress={() => { haptic.selection(); setAddressId(a.id); setTime(null); }} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                      <Icon name={a.id === addressId ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={a.id === addressId ? colors.brand : colors.textTertiary} />
                      <View style={{ flex: 1 }}>
                        <Text variant="subhead" weight="600">{a.label}</Text>
                        <Text variant="footnote" color={colors.textSecondary}>{addressLine(a)}</Text>
                      </View>
                    </Pressable>
                  ))
                )}
                <Button title="Adicionar endereço" icon="add" size="sm" variant="outline" onPress={() => router.push({ pathname: '/addresses', params: { novo: '1' } })} />
                {quote && (
                  <Text variant="footnote" color={quote.available ? colors.textSecondary : colors.danger}>
                    {quote.available
                      ? `Deslocamento: ${quote.fee > 0 ? formatPrice(quote.fee) : 'grátis'} · cerca de ${quote.distanceKm} km`
                      : 'Este endereço fica fora da área atendida por este profissional.'}
                  </Text>
                )}
                {!!homeError && <Text variant="footnote" color={colors.danger}>{homeError}</Text>}
                <Text variant="caption" color={colors.textSecondary}>O profissional só vê o endereço completo depois que a reserva estiver garantida.</Text>
              </Card>
            )}
          </View>
        )}

        <Card>
          <MonthCalendar value={day} onChange={(d) => { setDay(d); setTime(null); }} />
        </Card>

        {online && (
          <View>
            <Text variant="headline" style={{ marginBottom: spacing.md }}>Pagamento</Text>
            <View style={{ gap: spacing.sm }}>
              {allowed.includes('sinal') && (
                <PayOption
                  icon="wallet-outline"
                  title={`Pagar o sinal agora (${pct}%)`}
                  text="Pix ou cartão, pelo Mercado Pago. O restante você paga no atendimento."
                  active={picked === 'sinal'}
                  onPress={() => setChoice('sinal')}
                />
              )}
              <PayOption
                icon="wallet-outline"
                title={mode === 'sinal' ? 'Pagar tudo agora' : 'Pagar agora pelo app'}
                text={mode === 'total' ? 'Este profissional pede o pagamento na reserva. Pix ou cartão, pelo Mercado Pago.' : 'Pix ou cartão, pelo Mercado Pago. Seu horário fica garantido.'}
                active={picked === 'total'}
                onPress={() => setChoice('total')}
              />
              {allowed.includes('local') && (
                <PayOption icon="cash-outline" title={atHome ? 'Pagar no atendimento' : 'Pagar no local'} text="Direto com o profissional, no dia do atendimento." active={picked === 'local'} onPress={() => setChoice('local')} />
              )}
            </View>
            {method === 'mercadopago' && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted }}>
                <Icon name="information-circle-outline" size={18} color={colors.textSecondary} />
                <Text variant="footnote" color={colors.textSecondary} style={{ flex: 1 }}>
                  {hours > 0 ? `Cancelamento grátis até ${hours} h antes do horário, com devolução total. ` : ''}
                  {`Depois disso, ou se faltar, o sinal (${pct}% do valor) fica com o profissional e o resto é devolvido automaticamente. Se o profissional cancelar, você recebe tudo de volta.`}
                </Text>
              </View>
            )}
          </View>
        )}

        <View>
          <Text variant="headline" style={{ marginBottom: spacing.md }}>Horário</Text>
          {!day ? (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface }}>
              <Icon name="calendar-outline" size={18} color={colors.textSecondary} />
              <Text variant="subhead" color={colors.textSecondary}>Selecione uma data para ver os horários livres.</Text>
            </View>
          ) : loadingSlots ? (
            <ActivityIndicator color={colors.brand} style={{ padding: spacing.xl }} />
          ) : avail?.dayOff || dayHours.length === 0 ? (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface }}>
              <Icon name="moon-outline" size={18} color={colors.textSecondary} />
              <Text variant="subhead" color={colors.textSecondary}>Sem atendimento neste dia. Escolha outra data.</Text>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {dayHours.map((t) => {
                const disabled = slotTaken(t) || myTaken.has(t) || isPast(t);
                const active = time === t;
                return (
                  <Pressable
                    key={t}
                    disabled={disabled}
                    onPress={() => { haptic.selection(); setTime(t); }}
                    style={[
                      { width: '31.5%', height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
                      active ? { backgroundColor: colors.brand, borderColor: colors.brand, ...shadow.brand } : disabled ? { backgroundColor: colors.surfaceMuted, borderColor: colors.surfaceMuted } : { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}>
                    <Text variant="callout" weight="600" color={active ? colors.white : disabled ? colors.textTertiary : colors.text} style={disabled ? { textDecorationLine: 'line-through' } : null}>
                      {t}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </Sheet>

      <BottomBar>
        {day && time && service ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text variant="footnote" color={colors.textSecondary}>{formatDayLong(day)} · {time}</Text>
              <Text variant="headline">{service.name}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text variant="caption" color={colors.textSecondary}>{atHome && quote?.fee ? 'com deslocamento' : pro.offers ? 'total' : 'a partir de'}</Text>
              <Text variant="headline" color={colors.brand}>{formatPrice(total)}</Text>
            </View>
          </View>
        ) : null}
        {!!error && <Text variant="footnote" color={colors.danger} style={{ marginBottom: spacing.sm }}>{error}</Text>}
        <Button title={method === 'mercadopago' ? 'Confirmar e pagar' : 'Confirmar agendamento'} disabled={!day || !time || !service || !homeReady} loading={saving} onPress={confirmBooking} />
      </BottomBar>
    </Screen>
  );
}

type PayChoice = 'sinal' | 'total' | 'local';

function PayOption({ icon, title, text, active, onPress }: { icon: IconName; title: string; text: string; active: boolean; onPress: () => void }) {
  return (
    <PressableScale
      hapticStyle="selection"
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1.5, borderColor: active ? colors.brand : colors.border, backgroundColor: active ? colors.brandSoft : colors.surface }}>
      <Icon name={icon} size={22} color={active ? colors.brand : colors.textSecondary} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="subhead" weight="600">{title}</Text>
        <Text variant="footnote" color={colors.textSecondary}>{text}</Text>
      </View>
      <Icon name={active ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={active ? colors.brand : colors.textTertiary} />
    </PressableScale>
  );
}
