// Edge Function "mp-webhook": recebe os avisos do Mercado Pago e confirma o pagamento.
// Não confia no conteúdo do aviso: consulta o pagamento direto na API do Mercado Pago e confere
// referência e valor antes de atualizar o banco.
//
//  * Agendamento (?booking=<id>): consulta com o token do profissional e chama
//    mp_booking_payment_update (migrações 0020 e 0021: confere o valor cobrado, sinal ou total).
//  * Pedido da loja: consulta com o token da plataforma e chama mp_payment_update (migração 0016).
import { mpGet, platform, proToken, service } from '../_shared/mp.ts';

const UUID = /^[0-9a-f-]{36}$/i;
const text = (body: string, status = 200) => new Response(body, { status });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  let body: Record<string, any> = {};
  try {
    body = await req.json();
  } catch {
    /* aviso só com parâmetros na URL */
  }
  const topic = body.type ?? body.topic ?? url.searchParams.get('type') ?? url.searchParams.get('topic');
  const id = String(body.data?.id ?? url.searchParams.get('data.id') ?? url.searchParams.get('id') ?? '');
  if (topic !== 'payment' || !/^\d+$/.test(id)) return text('ignored');

  const booking = url.searchParams.get('booking') ?? '';
  if (UUID.test(booking)) return bookingPayment(booking, id);
  return orderPayment(id);
});

async function bookingPayment(bookingId: string, paymentId: string) {
  const { data: b } = await service.from('bookings').select('id, professional_id').eq('id', bookingId).maybeSingle();
  if (!b) return text('no booking');
  const token = await proToken(b.professional_id);
  if (!token) return text('professional not connected', 503); // o Mercado Pago tenta de novo

  const p = await mpGet(`/v1/payments/${paymentId}`, token);
  if (!p.ok) return p.status === 404 ? text('unknown payment') : text('payment lookup failed', 502); // 502: o Mercado Pago tenta de novo
  if (String(p.body?.external_reference ?? '') !== `booking:${bookingId}`) return text('reference mismatch');

  const { data, error } = await service.rpc('mp_booking_payment_update', {
    p_booking: bookingId,
    p_status: p.body.status,
    p_payment_id: String(p.body.id),
    p_amount: Number(p.body.transaction_amount ?? 0),
  });
  if (error) {
    console.error('mp_booking_payment_update', error.message);
    return text('error', 500);
  }
  if (data !== 'aprovado' && data !== 'sem mudança') console.log('agendamento', bookingId, data);
  return text('ok');
}

async function orderPayment(paymentId: string) {
  const { accessToken } = await platform();
  if (!accessToken) return text('not configured', 503);

  const p = await mpGet(`/v1/payments/${paymentId}`, accessToken);
  if (!p.ok) return p.status === 404 ? text('unknown payment') : text('payment lookup failed', 502); // 502: o Mercado Pago tenta de novo
  const order = String(p.body?.external_reference ?? '');
  if (!UUID.test(order)) return text('no order');

  if (p.body.status === 'approved') {
    const { data: o } = await service.from('orders').select('total').eq('id', order).maybeSingle();
    if (!o) return text('no order');
    if (Number(p.body.transaction_amount ?? 0) + 0.01 < Number(o.total)) {
      console.error('pedido', order, 'valor pago menor que o total');
      return text('amount mismatch');
    }
  }

  const { error } = await service.rpc('mp_payment_update', { p_order: order, p_status: p.body.status, p_payment_id: String(p.body.id) });
  if (error) {
    console.error('mp_payment_update', error.message);
    return text('error', 500);
  }
  return text('ok');
}
