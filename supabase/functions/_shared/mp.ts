// Funções comuns do Mercado Pago para as Edge Functions (mp-pagar, mp-webhook, mp-conectar, mp-testar).
//
// As credenciais da plataforma ficam no Vault do Supabase, gravadas pelo admin no painel (tela
// Pagamentos, migração 0020). Se ainda não houver nada lá, valem os segredos das Edge Functions:
// MP_ACCESS_TOKEN, MP_CLIENT_ID e MP_CLIENT_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2';

export const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
export const SITE = (Deno.env.get('SITE_URL') ?? 'https://tesourinhabeauty1.vercel.app').replace(/\/+$/, '');
export const MP_API = 'https://api.mercadopago.com';

export const service = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
export const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

/** Cliente com o login de quem chamou: enxerga só o que as regras de acesso (RLS) permitem. */
export function asCaller(req: Request) {
  return createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
}

/** A chamada veio do nosso banco? Confere o segredo que ele põe no cabeçalho (migração 0025). */
export async function fromDatabase(req: Request): Promise<boolean> {
  const { data, error } = await service.rpc('check_function_secret', { p_secret: req.headers.get('x-tesourinha-secret') ?? '' });
  if (error) console.error('check_function_secret', error.message);
  return data === true;
}

const first = <T>(data: unknown): T | null => (Array.isArray(data) ? (data[0] as T) ?? null : (data as T) ?? null);

export interface Platform {
  accessToken: string | null;
  clientId: string | null;
  clientSecret: string | null;
}

export async function platform(): Promise<Platform> {
  const { data, error } = await service.rpc('mp_platform_credentials');
  if (error) console.error('mp_platform_credentials', error.message);
  const row = first<{ access_token: string | null; client_id: string | null; client_secret: string | null }>(data);
  return {
    accessToken: row?.access_token || Deno.env.get('MP_ACCESS_TOKEN') || null,
    clientId: row?.client_id || Deno.env.get('MP_CLIENT_ID') || null,
    clientSecret: row?.client_secret || Deno.env.get('MP_CLIENT_SECRET') || null,
  };
}

interface ProCreds {
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  mp_user_id: string;
  nickname: string | null;
  live: boolean;
}

/**
 * Token do Mercado Pago do profissional. Renova sozinho quando faltam menos de 7 dias para vencer
 * (o token dura 180 dias). Sem conta conectada, devolve null.
 */
export async function proToken(professionalId: string): Promise<string | null> {
  const { data, error } = await service.rpc('mp_pro_credentials', { p_professional: professionalId });
  if (error) console.error('mp_pro_credentials', error.message);
  const c = first<ProCreds>(data);
  if (!c?.access_token) return null;
  const expires = c.expires_at ? Date.parse(c.expires_at) : Number.POSITIVE_INFINITY;
  if (expires - Date.now() > 7 * 86_400_000 || !c.refresh_token) return c.access_token;

  const p = await platform();
  if (!p.clientId || !p.clientSecret) return c.access_token;
  const res = await fetch(`${MP_API}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: p.clientId, client_secret: p.clientSecret, grant_type: 'refresh_token', refresh_token: c.refresh_token }),
  });
  const t = await res.json().catch(() => null);
  if (!res.ok || !t?.access_token) {
    console.error('mp refresh', res.status, t?.message ?? '');
    return expires > Date.now() ? c.access_token : null;
  }
  await saveAccount(professionalId, t, c.nickname);
  return t.access_token;
}

/** Grava a conta conectada (tokens vão para o cofre). */
export async function saveAccount(
  professionalId: string,
  t: { access_token: string; refresh_token?: string; expires_in?: number; user_id?: number | string; live_mode?: boolean },
  nickname: string | null,
) {
  const { error } = await service.rpc('mp_account_save', {
    p_professional: professionalId,
    p_mp_user_id: String(t.user_id ?? ''),
    p_nickname: nickname,
    p_live: t.live_mode ?? !String(t.access_token).startsWith('TEST-'),
    p_access_token: t.access_token,
    p_refresh_token: t.refresh_token ?? null,
    p_expires_in: Number(t.expires_in ?? 0),
  });
  if (error) throw new Error(error.message);
}

export async function mpGet(path: string, token: string) {
  const res = await fetch(`${MP_API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}
