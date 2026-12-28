// Edge Function "mp-testar": o painel confere se as credenciais do Mercado Pago salvas funcionam.
// Só admin. Nunca devolve o token: só o nome da conta e se é de produção ou de teste.
import { asCaller, cors, mpGet, platform, reply } from '../_shared/mp.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Método não permitido' }, 405);

  const user = asCaller(req);
  const { data: me } = await user.auth.getUser();
  if (!me.user) return reply({ error: 'Entre na sua conta' }, 401);
  const { data: admin } = await user.rpc('is_admin');
  if (admin !== true) return reply({ error: 'Somente administradores' }, 403);

  const p = await platform();
  const result: Record<string, unknown> = {
    token: false,
    partners: !!(p.clientId && p.clientSecret),
  };
  if (!p.accessToken) return reply({ ...result, error: 'Nenhum Access Token salvo.' });

  const r = await mpGet('/users/me', p.accessToken);
  if (!r.ok) {
    return reply({ ...result, error: r.status === 401 ? 'O Mercado Pago recusou o Access Token. Confira se copiou o valor inteiro e se ele não foi renovado.' : `O Mercado Pago respondeu com erro ${r.status}.` });
  }
  return reply({
    ...result,
    token: true,
    account: String(r.body?.nickname ?? r.body?.email ?? r.body?.id ?? ''),
    live: !p.accessToken.startsWith('TEST-'),
    sameApp: p.clientId ? p.accessToken.includes(`-${p.clientId}-`) || null : null,
  });
});
