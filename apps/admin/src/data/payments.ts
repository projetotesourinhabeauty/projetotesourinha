import { supabase } from './supabase'

/**
 * Pagamentos no painel (migração 0020): credenciais do Mercado Pago da plataforma, regra de
 * "pagar no local" e contas conectadas pelos parceiros.
 *
 * O token e o Client Secret vão direto para o cofre do banco (Vault) pela função
 * admin_save_payment_settings. O painel nunca recebe esses valores de volta: só uma dica
 * (começo e fim do token) e a data da última troca.
 */
export interface PaymentSettings {
  allowPayLocal: boolean
  clientId: string
  tokenHint: string | null
  tokenLive: boolean | null
  tokenSetAt: string | null
  clientSecretSetAt: string | null
}

export interface PartnerAccount {
  professionalId: string
  nickname: string | null
  live: boolean
  connectedAt: string
  expiresAt: string | null
}

export interface TestResult {
  token: boolean
  partners: boolean
  account?: string
  live?: boolean
  sameApp?: boolean | null
  error?: string
}

export interface PaymentAudit {
  id: string
  actorName: string
  at: string
  before: Row | null
  after: Row | null
}

export interface SaveInput {
  allowPayLocal?: boolean
  clientId?: string
  /** Texto vazio remove; ausente mantém. */
  accessToken?: string
  clientSecret?: string
}

type Row = Record<string, any>
const sb = () => supabase!
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message)
}

/** Endereço que o admin cadastra no aplicativo da Tesourinha no Mercado Pago. */
export const redirectUrl = () => {
  const base = (import.meta.env.VITE_SUPABASE_URL ?? import.meta.env.EXPO_PUBLIC_SUPABASE_URL ?? '') as string
  return base ? `${base.trim().replace(/\/+$/, '')}/functions/v1/mp-conectar` : '(disponível com o painel conectado ao Supabase)'
}

/* Modo demonstração: guarda só a dica, como o banco faria. */
const memory: { settings: PaymentSettings; audit: PaymentAudit[] } = {
  settings: { allowPayLocal: true, clientId: '', tokenHint: null, tokenLive: null, tokenSetAt: null, clientSecretSetAt: null },
  audit: [],
}

export const TOKEN_RE = /^(APP_USR|TEST)-[A-Za-z0-9-]{20,250}$/
export const hintOf = (t: string) => `${t.split('-')[0]}-…${t.slice(-4)}`

export async function getSettings(): Promise<PaymentSettings> {
  if (!supabase) return { ...memory.settings }
  const { data, error } = await sb().from('payment_settings').select('*').eq('id', 1).maybeSingle()
  fail(error)
  const r = (data ?? {}) as Row
  return {
    allowPayLocal: r.allow_pay_local ?? true,
    clientId: r.mp_client_id ?? '',
    tokenHint: r.mp_token_hint ?? null,
    tokenLive: r.mp_token_live ?? null,
    tokenSetAt: r.mp_token_set_at ?? null,
    clientSecretSetAt: r.mp_client_secret_set_at ?? null,
  }
}

export async function saveSettings(input: SaveInput): Promise<void> {
  if (!supabase) {
    const s = memory.settings
    const before = { ...s }
    if (input.accessToken !== undefined) {
      const t = input.accessToken.trim()
      if (t && !TOKEN_RE.test(t)) throw new Error('Access Token inválido: ele começa com APP_USR- (produção) ou TEST- (teste).')
      s.tokenHint = t ? hintOf(t) : null
      s.tokenLive = t ? t.startsWith('APP_USR-') : null
      s.tokenSetAt = t ? new Date().toISOString() : null
    }
    if (input.clientSecret !== undefined) s.clientSecretSetAt = input.clientSecret.trim() ? new Date().toISOString() : null
    if (input.clientId !== undefined) s.clientId = input.clientId.trim()
    if (input.allowPayLocal !== undefined) s.allowPayLocal = input.allowPayLocal
    memory.audit.unshift({ id: String(Date.now()), actorName: 'Você (demonstração)', at: new Date().toISOString(), before: toRow(before), after: toRow(s) })
    return
  }
  const { error } = await sb().rpc('admin_save_payment_settings', {
    p_allow_pay_local: input.allowPayLocal ?? null,
    p_client_id: input.clientId ?? null,
    p_access_token: input.accessToken ?? null,
    p_client_secret: input.clientSecret ?? null,
  })
  fail(error)
}

const toRow = (s: PaymentSettings): Row => ({
  allow_pay_local: s.allowPayLocal,
  mp_client_id: s.clientId || null,
  mp_token_hint: s.tokenHint,
  mp_token_live: s.tokenLive,
  mp_token_set_at: s.tokenSetAt,
  mp_client_secret_set_at: s.clientSecretSetAt,
})

/** Pergunta ao Mercado Pago (pela Edge Function mp-testar) se o token salvo funciona. */
export async function testConnection(): Promise<TestResult> {
  if (!supabase) {
    const s = memory.settings
    return s.tokenHint
      ? { token: true, partners: !!(s.clientId && s.clientSecretSetAt), account: 'CONTA_DEMONSTRACAO', live: !!s.tokenLive }
      : { token: false, partners: false, error: 'Nenhum Access Token salvo.' }
  }
  const { data, error } = await sb().functions.invoke('mp-testar', { body: {} })
  if (error) {
    let msg = error.message
    try {
      const body = await (error as { context?: Response }).context?.json()
      if (body?.error) msg = body.error
    } catch {
      /* mantém a mensagem padrão */
    }
    throw new Error(msg)
  }
  return data as TestResult
}

export async function listAccounts(): Promise<PartnerAccount[]> {
  if (!supabase) return []
  const { data, error } = await sb().from('mp_accounts').select('professional_id, nickname, live, connected_at, expires_at').order('connected_at', { ascending: false })
  fail(error)
  return (data ?? []).map((a: Row) => ({ professionalId: a.professional_id, nickname: a.nickname, live: a.live, connectedAt: a.connected_at, expiresAt: a.expires_at }))
}

export async function listAudit(): Promise<PaymentAudit[]> {
  if (!supabase) return memory.audit
  const { data, error } = await sb()
    .from('audit_log')
    .select('id, actor_name, at, before, after')
    .eq('table_name', 'payment_settings')
    .order('at', { ascending: false })
    .limit(100)
  fail(error)
  return (data ?? []).map((a: Row) => ({ id: String(a.id), actorName: a.actor_name ?? 'Sistema', at: a.at, before: a.before, after: a.after }))
}

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
