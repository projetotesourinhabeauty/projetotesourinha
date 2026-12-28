// Edge Function "mp-conectar": liga a conta do Mercado Pago do profissional à Tesourinha (OAuth),
// para que os pagamentos dos agendamentos caiam direto na conta dele, com a comissão separada.
//
//  * POST (app Pro, com login): devolve { url } da tela de autorização do Mercado Pago.
//  * GET ?code&state (o Mercado Pago volta para cá): troca o código pelos tokens, grava no cofre
//    e manda a pessoa de volta para o app Pro.
//
// No aplicativo da Tesourinha no Mercado Pago (Suas integrações), a URL de redirecionamento
// precisa ser exatamente: <SUPABASE_URL>/functions/v1/mp-conectar
import { MP_API, SITE, SUPABASE_URL, asCaller, cors, mpGet, platform, reply, saveAccount, service } from '../_shared/mp.ts';

const REDIRECT = `${SUPABASE_URL}/functions/v1/mp-conectar`;
const back = (result: 'ok' | 'erro', reason = '') =>
  Response.redirect(`${SITE}/profissional/payments?mp=${result}${reason ? `&motivo=${encodeURIComponent(reason)}` : ''}`, 302);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method === 'POST') return start(req);
  if (req.method === 'GET') return finish(new URL(req.url));
  return reply({ error: 'Método não permitido' }, 405);
});

async function start(req: Request) {
  const user = asCaller(req);
  const { data: me } = await user.auth.getUser();
  if (!me.user) return reply({ error: 'Entre na sua conta' }, 401);
  const { data: pro } = await user.rpc('my_professional_id');
  if (!pro) return reply({ error: 'Só profissionais conectam o Mercado Pago' }, 403);

  const { clientId, clientSecret } = await platform();
  if (!clientId || !clientSecret) {
    return reply({ error: 'O recebimento pelo app ainda não foi liberado pela Tesourinha. Tente mais tarde.' }, 503);
  }
  const { data: state, error } = await service.rpc('mp_oauth_state_new', { p_professional: pro });
  if (error || !state) return reply({ error: 'Não foi possível iniciar a conexão. Tente de novo.' }, 500);

  const url = new URL('https://auth.mercadopago.com.br/authorization');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('platform_id', 'mp');
  url.searchParams.set('state', String(state));
  url.searchParams.set('redirect_uri', REDIRECT);
  return reply({ url: url.toString() });
}

async function finish(url: URL) {
  const code = url.searchParams.get('code') ?? '';
  const state = url.searchParams.get('state') ?? '';
  if (url.searchParams.get('error')) return back('erro', 'Você não autorizou a conexão.');
  if (!code || !/^[0-9a-f]{64}$/.test(state)) return back('erro', 'Link de conexão inválido.');

  const { data: pro } = await service.rpc('mp_oauth_state_take', { p_state: state });
  if (!pro) return back('erro', 'O link de conexão venceu. Tente de novo pelo app.');

  const { clientId, clientSecret } = await platform();
  if (!clientId || !clientSecret) return back('erro', 'O recebimento pelo app ainda não foi liberado.');

  const res = await fetch(`${MP_API}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: REDIRECT }),
  });
  const t = await res.json().catch(() => null);
  if (!res.ok || !t?.access_token) {
    console.error('mp oauth', res.status, t?.message ?? '');
    return back('erro', 'O Mercado Pago não confirmou a conexão. Tente de novo.');
  }
  const meMp = await mpGet('/users/me', t.access_token);
  const nickname = meMp.ok ? String(meMp.body?.nickname ?? meMp.body?.email ?? '') || null : null;
  try {
    await saveAccount(String(pro), t, nickname);
  } catch (e) {
    console.error('mp_account_save', e instanceof Error ? e.message : e);
    return back('erro', 'Não foi possível salvar a conexão. Tente de novo.');
  }
  return back('ok');
}
