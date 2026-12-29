// Edge Function "mp-webhook": recebe os avisos do Mercado Pago e confirma o pagamento.
// Não confia no conteúdo do aviso: consulta o pagamento direto na API do Mercado Pago e confere
// referência e valor antes de atualizar o banco.
// Com a assinatura secreta salva no painel (0025), recusa avisos sem assinatura válida.
//
//  * Agendamento (?booking=<id>): consulta com o token do profissional e chama
//    mp_booking_payment_update (migrações 0020 e 0021: confere o valor cobrado, sinal ou total).
//    Depois grava a comissão retida, a taxa do meio de pagamento, o líquido e a data do repasse
//    para o extrato do parceiro (mp_booking_payment_fees, migração 0022).
//  * Pedido da loja: consulta com o token da plataforma e chama mp_payment_update (migração 0016).
import { validSignature } from '../_shared/assinatura.ts';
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

  const { data: secret, error: secretError } = await service.rpc('mp_webhook_secret');
  if (secretError) {
    console.error('mp_webhook_secret', secretError.message);
    return text('error', 503); // o Mercado Pago tenta de novo
  }
  if (secret) {
    // A assinatura cobre o id da URL: o do corpo precisa ser o mesmo.
    const signed = url.searchParams.get('data.id') === id && (await validSignature(req, String(secret)));
    const { error } = await service.rpc('mp_webhook_seen', { p_ok: signed });
    if (error) console.error('mp_webhook_seen', error.message);
    if (!signed) return text('invalid signature', 401);
  }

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
  if (p.body.status === 'approved' || p.body.status === 'refunded') await saveFees(bookingId, p.body);
  return text('ok');
}

interface FeeDetail {
  type?: string;
  amount?: number;
  fee_payer?: string;
}

/** Extrato (0022): comissão da Tesourinha, taxa paga pelo profissional, líquido e data do repasse. */
async function saveFees(bookingId: string, pay: Record<string, any>) {
  const fees: FeeDetail[] = Array.isArray(pay.fee_details) ? pay.fee_details : [];
  const sum = (list: FeeDetail[]) => list.reduce((s, f) => s + Number(f.amount ?? 0), 0);
  const appFee = sum(fees.filter((f) => f.type === 'application_fee'));
  const fee = sum(fees.filter((f) => f.type !== 'application_fee' && (f.fee_payer ?? 'collector') === 'collector'));
  const net = pay.transaction_details?.net_received_amount;
  const { error } = await service.rpc('mp_booking_payment_fees', {
    p_booking: bookingId,
    p_app_fee: appFee,
    p_fee: fee,
    p_net: net == null ? null : Number(net),
    p_release_date: pay.money_release_date ?? null,
    p_release_status: pay.money_release_status ?? null,
  });
  if (error) console.error('mp_booking_payment_fees', error.message);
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
