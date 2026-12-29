// Edge Function "cep": POST { cep } com login. Devolve rua, bairro, cidade e UF, e guarda no banco
// a posição do CEP no mapa, usada para o raio e a taxa de deslocamento (migração 0026).
// A posição não vai para o app: quem decide a distância é o banco. Para fora vai só o CEP,
// sem número, nome ou qualquer dado da pessoa.
import { asCaller, cors, reply, service } from '../_shared/mp.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Método não permitido' }, 405);

  const { data: me } = await asCaller(req).auth.getUser();
  if (!me.user) return reply({ error: 'Entre na sua conta' }, 401);

  const body = await req.json().catch(() => null);
  const cep = String(body?.cep ?? '').replace(/\D/g, '');
  if (!/^\d{8}$/.test(cep)) return reply({ error: 'O CEP tem 8 números' }, 400);

  const known = await find(cep);
  if (known) return reply(known);

  let res: Response;
  try {
    res = await fetch(`https://cep.awesomeapi.com.br/json/${cep}`, { signal: AbortSignal.timeout(8000) });
  } catch (e) {
    console.error('cep', e instanceof Error ? e.message : e);
    return reply({ error: 'A busca de CEP está fora do ar. Tente de novo em instantes.' }, 503);
  }
  if (res.status === 404 || res.status === 400) return reply({ error: 'CEP não encontrado. Confira os números.' }, 404);
  const found = await res.json().catch(() => null);
  if (!res.ok || !found) {
    console.error('cep', res.status);
    return reply({ error: 'A busca de CEP está fora do ar. Tente de novo em instantes.' }, 503);
  }
  const lat = parseFloat(found.lat);
  const lng = parseFloat(found.lng);
  if (!found.city || !found.state || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return reply({ error: 'Não localizamos este CEP no mapa. Tente um CEP vizinho.' }, 422);
  }

  const { error } = await service.rpc('cep_save', {
    p_cep: cep,
    p_street: found.address ?? '',
    p_neighborhood: found.district ?? '',
    p_city: found.city,
    p_state: found.state,
    p_lat: lat,
    p_lng: lng,
  });
  if (error) {
    console.error('cep_save', error.message);
    return reply({ error: 'Não foi possível usar este CEP. Tente um CEP vizinho.' }, 500);
  }
  return reply(await find(cep));
});

async function find(cep: string) {
  const { data, error } = await service.rpc('cep_get', { p_cep: cep });
  if (error) console.error('cep_get', error.message);
  const row = data?.[0];
  return row ? { cep: row.cep, street: row.street ?? '', neighborhood: row.neighborhood ?? '', city: row.city, state: row.state } : null;
}
