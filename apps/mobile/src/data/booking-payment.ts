import { formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';

import { openMpCheckout } from './shop';
import type { Booking } from './types';

/**
 * Pagamento dos agendamentos pelo app (migrações 0020 e 0021). O valor vai para a conta do Mercado
 * Pago do profissional, com a comissão da Tesourinha separada pelo próprio Mercado Pago.
 */
export type PrepayMode = 'nenhum' | 'sinal' | 'total';

export interface PaymentOptions {
  /** O profissional conectou o Mercado Pago: dá para pagar agora com Pix ou cartão. */
  online: boolean;
  /** Pode pagar no local (o admin pode exigir o pagamento pelo app, e o profissional pode pedir sinal). */
  payLocal: boolean;
  /** O que o profissional pede na reserva: nada, sinal ou o valor total. */
  prepayMode: PrepayMode;
  /** % do sinal (fica com o profissional em cancelamento tardio ou falta). */
  depositPercent: number;
  /** Cancelamento grátis até estas horas antes do horário. */
  freeCancelHours: number;
}

const LOCAL_ONLY: PaymentOptions = { online: false, payLocal: true, prepayMode: 'nenhum', depositPercent: 0, freeCancelHours: 24 };

export async function getPaymentOptions(professionalId: string): Promise<PaymentOptions> {
  if (!supabase) return LOCAL_ONLY;
  const { data, error } = await supabase.rpc('booking_payment_options', { p_professional: professionalId });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return LOCAL_ONLY;
  const mode = row.prepay_mode === 'sinal' || row.prepay_mode === 'total' ? row.prepay_mode : 'nenhum';
  return {
    online: !!row.online,
    payLocal: row.pay_local !== false,
    prepayMode: mode,
    depositPercent: Number(row.deposit_percent ?? 0),
    freeCancelHours: Number(row.free_cancel_hours ?? 24),
  };
}

/** Abre o checkout do Mercado Pago do agendamento. Com retry, libera nova tentativa após recusa. */
export async function payBooking(bookingId: string, retry = false): Promise<void> {
  if (!supabase) throw new Error('Pagamento online disponível só na versão conectada ao servidor.');
  if (retry) {
    const { error } = await supabase.rpc('retry_my_booking_payment', { p_booking: bookingId });
    if (error) throw new Error(error.message);
  }
  await openMpCheckout({ booking_id: bookingId, app: 'cliente' });
}

const pad = (n: number) => String(n).padStart(2, '0');
/** "12/03 às 14:00", no fuso do aparelho. */
export const formatWhen = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const isPaid = (b: Booking) => b.paymentMethod === 'mercadopago' && b.paymentStatus === 'aprovado';
const freeCancel = (b: Booking, now = Date.now()) => !b.freeCancelUntil || Date.parse(b.freeCancelUntil) >= now;

/** Texto da confirmação de cancelamento: o que acontece com o dinheiro (mesma regra do banco). */
export function cancelMessage(b: Booking): string {
  if (!isPaid(b)) return 'O horário ficará disponível para outras pessoas.';
  const paid = b.paidAmount ?? b.chargeAmount ?? 0;
  if (freeCancel(b)) return `Você está dentro do prazo de cancelamento grátis e recebe ${formatPrice(paid)} de volta pelo Mercado Pago.`;
  const keep = Math.min(b.depositAmount ?? 0, paid);
  const back = Math.round((paid - keep) * 100) / 100;
  return (
    `O cancelamento grátis acabou em ${formatWhen(b.freeCancelUntil!)}. O sinal de ${formatPrice(keep)} fica com o profissional` +
    (back > 0 ? ` e você recebe ${formatPrice(back)} de volta pelo Mercado Pago.` : '.')
  );
}

/** Linha de aviso no cartão do agendamento (prazo, sinal retido, devolução). */
export function moneyNote(b: Booking): string | null {
  if (b.status === 'cancelado') {
    const parts: string[] = [];
    if ((b.retainedAmount ?? 0) > 0) parts.push(`${formatPrice(b.retainedAmount!)} de sinal ficou com o profissional`);
    if ((b.refundAmount ?? 0) > 0) {
      parts.push(
        b.refundStatus === 'feito'
          ? `${formatPrice(b.refundAmount!)} devolvidos pelo Mercado Pago`
          : `devolução de ${formatPrice(b.refundAmount!)} em andamento`,
      );
    }
    if (b.cancelledBy === 'sistema' && b.paymentStatus !== 'aprovado' && b.paymentStatus !== 'estornado') {
      return 'Reserva liberada: o pagamento não foi concluído a tempo.';
    }
    if (!parts.length) return null;
    const text = parts.join(' · ');
    return text.charAt(0).toUpperCase() + text.slice(1) + '.';
  }
  if (b.status !== 'confirmado' || !isPaid(b)) return null;
  // Resta algo a pagar quando foi só o sinal ou quando o preço do pet mudou na chegada, com o aceite do tutor.
  const left = Math.max((b.price ?? 0) - (b.paidAmount ?? 0), 0);
  const rest = b.price != null && (b.paymentPlan === 'sinal' || left > 0.005) ? ` Restante no atendimento: ${formatPrice(left)}.` : '';
  if (!b.freeCancelUntil) return rest.trim() || null;
  if (freeCancel(b)) return `Cancelamento grátis até ${formatWhen(b.freeCancelUntil)}.${rest}`;
  return `Prazo de cancelamento grátis encerrado: se cancelar ou faltar, o sinal de ${formatPrice(Math.min(b.depositAmount ?? 0, b.paidAmount ?? 0))} fica com o profissional.${rest}`;
}
