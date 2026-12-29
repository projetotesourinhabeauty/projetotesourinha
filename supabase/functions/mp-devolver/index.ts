// Edge Function "mp-devolver": devolve ao cliente, no Mercado Pago, o valor que o banco decidiu
// (migração 0021) quando um horário pago pelo app é cancelado ou marcado como falta.
//
// Chamada pelo próprio banco (pg_net) logo depois do cancelamento e, de novo, pela tarefa
// automática "devolucoes-pendentes" enquanto a devolução não for confirmada.
//
// Segurança: exige o segredo do cabeçalho x-tesourinha-secret (migração 0025). Não recebe valor nenhum de fora. Só lê do banco uma devolução já marcada como
// pendente e a executa com o token do profissional. Chamar de novo não devolve duas vezes: a
// chave de idempotência é a mesma e o valor já devolvido no Mercado Pago é conferido antes.
import { MP_API, fromDatabase, mpGet, proToken, service } from '../_shared/mp.ts';

const UUID = /^[0-9a-f-]{36}$/i;
const out = (result: string, status = 200) => Response.json({ result }, { status });

interface Job {
  professional_id: string;
  payment_ref: string;
  refund_amount: number;
  attempts: number;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return out('método não permitido', 405);
  if (!(await fromDatabase(req))) return out('não autorizado', 401);
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    /* corpo inválido */
  }
  const bookingId = String(body.booking_id ?? '');
  if (!UUID.test(bookingId)) return out('agendamento inválido', 400);

  const { data, error } = await service.rpc('mp_refund_job', { p_booking: bookingId });
  if (error) {
    console.error('mp_refund_job', error.message);
    return out('erro ao ler a devolução', 500);
  }
  const job = (Array.isArray(data) ? data[0] : data) as Job | undefined;
  if (!job) return out('nada a fazer');

  const amount = Math.round(Number(job.refund_amount) * 100) / 100;
  const done = async (ok: boolean, refundId: string | null, err: string | null) => {
    const { data: r, error: e } = await service.rpc('mp_refund_done', {
      p_booking: bookingId,
      p_ok: ok,
      p_refund_id: refundId,
      p_error: err,
    });
    if (e) console.error('mp_refund_done', e.message);
    return out(String(r ?? (ok ? 'feito' : 'falhou')));
  };

  const token = await proToken(job.professional_id);
  if (!token) return done(false, null, 'Profissional sem conta do Mercado Pago conectada');

  // Já devolvido antes (ex.: o banco não recebeu a confirmação da tentativa anterior)?
  const pay = await mpGet(`/v1/payments/${job.payment_ref}`, token);
  if (!pay.ok) return done(false, null, `Pagamento não encontrado no Mercado Pago (${pay.status})`);
  const refunded = Number(pay.body?.transaction_amount_refunded ?? 0);
  if (refunded + 0.01 >= amount) {
    const last = Array.isArray(pay.body?.refunds) ? pay.body.refunds.at(-1) : null;
    return done(true, last?.id ? String(last.id) : 'ja-devolvido', null);
  }

  const res = await fetch(`${MP_API}/v1/payments/${job.payment_ref}/refunds`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': `refund-${bookingId}-${amount.toFixed(2)}`,
    },
    body: JSON.stringify({ amount }),
  });
  const refund = await res.json().catch(() => null);
  if (!res.ok || !refund?.id) {
    console.error('mp refund', res.status, JSON.stringify(refund));
    return done(false, null, `Mercado Pago recusou a devolução (${res.status}): ${refund?.message ?? 'sem detalhe'}`);
  }
  return done(true, String(refund.id), null);
});
