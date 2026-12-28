// Edge Function "mp-pagar": cria o link de pagamento do Mercado Pago (Checkout Pro), onde a pessoa
// escolhe Pix ou cartão. A confirmação chega pela função "mp-webhook".
//
//  * { order_id }   pedido da loja: pago na conta da plataforma (Access Token do painel).
//  * { booking_id } agendamento: pago na conta do profissional, com a comissão gravada na reserva
//                   como "marketplace_fee". O Mercado Pago divide o valor sozinho.
//
// Credenciais: tela Pagamentos do painel (Vault). Opcional: segredo SITE_URL.
import { SITE, SUPABASE_URL, asCaller, cors, platform, proToken, reply, service } from '../_shared/mp.ts';

const UUID = /^[0-9a-f-]{36}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Método não permitido' }, 405);

  const user = asCaller(req);
  const { data: me } = await user.auth.getUser();
  if (!me.user) return reply({ error: 'Entre na sua conta' }, 401);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    /* corpo inválido */
  }
  const base = body?.app === 'pro' ? '/profissional' : '/app';
  if (typeof body.booking_id === 'string') return payBooking(user, me.user, body.booking_id);
  return payOrder(user, me.user, String(body.order_id ?? ''), base);
});

type Caller = ReturnType<typeof asCaller>;
type Me = { id: string; email?: string };

async function payOrder(user: Caller, me: Me, orderId: string, base: string) {
  if (!UUID.test(orderId)) return reply({ error: 'Pedido inválido' }, 400);
  const { accessToken } = await platform();
  if (!accessToken) return reply({ error: 'O pagamento online ainda não foi configurado. Escolha pagar na retirada.' }, 503);

  // Com o login de quem chamou: só enxerga os próprios pedidos (RLS).
  const { data: o } = await user
    .from('orders')
    .select('id, number, total, status, payment_method, payment_status, payment_url, user_id')
    .eq('id', orderId)
    .maybeSingle();
  if (!o || o.user_id !== me.id) return reply({ error: 'Pedido não encontrado' }, 404);
  if (o.payment_method !== 'mercadopago') return reply({ error: 'Este pedido é pago na retirada' }, 400);
  if (o.payment_status === 'aprovado') return reply({ error: 'Este pedido já está pago' }, 400);
  if (o.status !== 'novo' || o.payment_status !== 'pendente') return reply({ error: 'Este pedido não pode mais ser pago pelo app' }, 400);
  if (o.payment_url) return reply({ url: o.payment_url });

  const total = Number(o.total);
  if (!(total > 0)) return reply({ error: 'Pedido sem valor a pagar' }, 400);

  const url = await preference(accessToken, o.id, {
    items: [{ id: o.id, title: `Pedido #${o.number} · Loja Tesourinha`, quantity: 1, unit_price: total, currency_id: 'BRL' }],
    payer: { email: me.email },
    external_reference: o.id,
    notification_url: `${SUPABASE_URL}/functions/v1/mp-webhook`,
    back_urls: { success: `${SITE}${base}/orders`, pending: `${SITE}${base}/orders`, failure: `${SITE}${base}/orders` },
    auto_return: 'approved',
    statement_descriptor: 'TESOURINHA',
    payment_methods: { installments: 6 },
  });
  if (!url) return reply({ error: 'Não foi possível abrir o pagamento agora. Tente de novo em instantes.' }, 502);
  await service.from('orders').update({ payment_url: url }).eq('id', o.id);
  return reply({ url });
}

async function payBooking(user: Caller, me: Me, bookingId: string) {
  if (!UUID.test(bookingId)) return reply({ error: 'Agendamento inválido' }, 400);
  const { data: b } = await user
    .from('bookings')
    .select('id, user_id, professional_id, service_id, starts_at, status, source, price, commission_amount, payment_method, payment_status, payment_url')
    .eq('id', bookingId)
    .maybeSingle();
  if (!b || b.user_id !== me.id) return reply({ error: 'Agendamento não encontrado' }, 404);
  if (b.payment_method !== 'mercadopago') return reply({ error: 'Este horário é pago no local' }, 400);
  if (b.payment_status === 'aprovado') return reply({ error: 'Este horário já está pago' }, 400);
  if (b.status !== 'confirmado' || b.payment_status !== 'pendente') return reply({ error: 'Este horário não pode mais ser pago pelo app' }, 400);
  if (Date.parse(b.starts_at) <= Date.now()) return reply({ error: 'O horário já passou' }, 400);
  if (b.payment_url) return reply({ url: b.payment_url });

  const price = Number(b.price);
  if (!(price > 0)) return reply({ error: 'Horário sem valor a pagar' }, 400);
  const token = await proToken(b.professional_id);
  if (!token) return reply({ error: 'Este profissional ainda não recebe pelo app. Combine o pagamento no local.' }, 503);

  const { data: svc } = await service.from('services').select('name').eq('id', b.service_id).maybeSingle();
  const fee = Math.min(Math.max(Number(b.commission_amount ?? 0), 0), price);
  const back = `${SITE}/app/bookings`;
  const url = await preference(token, `booking-${b.id}`, {
    items: [{ id: b.id, title: `${svc?.name ?? 'Serviço'} · Tesourinha Beauty`, quantity: 1, unit_price: price, currency_id: 'BRL' }],
    payer: { email: me.email },
    external_reference: `booking:${b.id}`,
    // Comissão da reserva (0019): o Mercado Pago repassa este valor à plataforma.
    ...(fee > 0 ? { marketplace_fee: Math.round(fee * 100) / 100 } : {}),
    notification_url: `${SUPABASE_URL}/functions/v1/mp-webhook?booking=${b.id}`,
    back_urls: { success: back, pending: back, failure: back },
    auto_return: 'approved',
    statement_descriptor: 'TESOURINHA',
    expires: true,
    expiration_date_to: new Date(b.starts_at).toISOString(),
    payment_methods: { installments: 3 },
  });
  if (!url) return reply({ error: 'Não foi possível abrir o pagamento agora. Tente de novo em instantes.' }, 502);
  await service.from('bookings').update({ payment_url: url }).eq('id', b.id);
  return reply({ url });
}

async function preference(token: string, idempotency: string, body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': idempotency },
    body: JSON.stringify(body),
  });
  const pref = await res.json().catch(() => null);
  if (!res.ok || !pref?.init_point) {
    console.error('mercado pago', res.status, JSON.stringify(pref));
    return null;
  }
  return pref.init_point;
}
