import { supabase } from '@/lib/supabase';

import { openMpCheckout } from './shop';

/**
 * Pagamento dos agendamentos pelo app (migração 0020). O valor vai para a conta do Mercado Pago do
 * profissional, com a comissão da Tesourinha separada pelo próprio Mercado Pago.
 */
export interface PaymentOptions {
  /** O profissional conectou o Mercado Pago: dá para pagar agora com Pix ou cartão. */
  online: boolean;
  /** Pode pagar no local (o admin pode exigir o pagamento pelo app). */
  payLocal: boolean;
}

const LOCAL_ONLY: PaymentOptions = { online: false, payLocal: true };

export async function getPaymentOptions(professionalId: string): Promise<PaymentOptions> {
  if (!supabase) return LOCAL_ONLY;
  const { data, error } = await supabase.rpc('booking_payment_options', { p_professional: professionalId });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return LOCAL_ONLY;
  return { online: !!row.online, payLocal: row.pay_local !== false };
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
