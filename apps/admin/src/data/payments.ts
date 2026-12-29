import { supabase } from './supabase'

/**
 * Pagamentos no painel (migrações 0020 e 0021): credenciais do Mercado Pago da plataforma, regra
 * de "pagar no local", limites do sinal, prazo de cancelamento grátis, contas conectadas pelos
 * parceiros e devoluções.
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
  /** Assinatura secreta dos avisos do Mercado Pago (0025). */
  webhookSecretSetAt: string | null
  depositMin: number
  depositMax: number
  freeCancelHours: number
  paymentWindowMinutes: number
}

export interface BookingRules {
  depositMin: number
  depositMax: number
  freeCancelHours: number
  paymentWindowMinutes: number
}

export type RefundStatus = 'pendente' | 'feito' | 'falhou'

export interface Refund {
  bookingId: string
  professionalId: string
  startsAt: string
  status: 'cancelado' | 'nao_compareceu' | string
  cancelledBy: string | null
  cancelledAt: string | null
  paid: number
  retained: number
  amount: number
  refundStatus: RefundStatus
  error: string | null
  attempts: number
  refundedAt: string | null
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

const functionUrl = (name: string) => {
  const base = (import.meta.env.VITE_SUPABASE_URL ?? import.meta.env.EXPO_PUBLIC_SUPABASE_URL ?? '') as string
  return base ? `${base.trim().replace(/\/+$/, '')}/functions/v1/${name}` : '(disponível com o painel conectado ao Supabase)'
}

/** Endereços que o admin cadastra no aplicativo da Tesourinha no Mercado Pago. */
export const redirectUrl = () => functionUrl('mp-conectar')
export const webhookUrl = () => functionUrl('mp-webhook')

export interface WebhookStatus {
  acceptedAt: string | null
  rejectedAt: string | null
}

/** Último aviso do Mercado Pago aceito e último recusado pela assinatura. */
export async function getWebhookStatus(): Promise<WebhookStatus> {
  if (!supabase) return { acceptedAt: null, rejectedAt: null }
  const { data, error } = await sb().rpc('admin_webhook_status')
  fail(error)
  const r = ((data ?? []) as Row[])[0]
  return { acceptedAt: r?.accepted_at ?? null, rejectedAt: r?.rejected_at ?? null }
}

/** Texto vazio remove a assinatura. */
export async function saveWebhookSecret(secret: string): Promise<void> {
  const v = secret.trim()
  if (v && !/^[A-Za-z0-9_-]{32,128}$/.test(v)) throw new Error('Assinatura secreta inválida: confira se copiou o valor inteiro.')
  if (!supabase) {
    memory.settings.webhookSecretSetAt = v ? new Date().toISOString() : null
    return
  }
  fail((await sb().rpc('admin_save_webhook_secret', { p_secret: v })).error)
}

/* Modo demonstração: guarda só a dica, como o banco faria. */
const memory: { settings: PaymentSettings; audit: PaymentAudit[] } = {
  settings: {
    allowPayLocal: true,
    clientId: '',
    tokenHint: null,
    tokenLive: null,
    tokenSetAt: null,
    clientSecretSetAt: null,
    webhookSecretSetAt: null,
    depositMin: 20,
    depositMax: 50,
    freeCancelHours: 24,
    paymentWindowMinutes: 30,
  },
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
    webhookSecretSetAt: r.mp_webhook_secret_set_at ?? null,
    depositMin: Number(r.deposit_min_percent ?? 20),
    depositMax: Number(r.deposit_max_percent ?? 50),
    freeCancelHours: Number(r.free_cancel_hours ?? 24),
    paymentWindowMinutes: Number(r.payment_window_minutes ?? 30),
  }
}

/** Sinal mínimo e máximo, prazo de cancelamento grátis e tempo para pagar (0021). */
export async function saveRules(input: BookingRules): Promise<void> {
  const { depositMin, depositMax, freeCancelHours, paymentWindowMinutes } = input
  if (![depositMin, depositMax, freeCancelHours, paymentWindowMinutes].every(Number.isFinite)) throw new Error('Preencha todos os campos com números.')
  if (depositMin < 0 || depositMax > 100 || depositMin > depositMax) throw new Error('O sinal mínimo precisa ficar entre 0% e o máximo, e o máximo até 100%.')
  if (freeCancelHours < 0 || freeCancelHours > 168) throw new Error('O prazo de cancelamento grátis vai de 0 a 168 horas (7 dias).')
  if (paymentWindowMinutes < 10 || paymentWindowMinutes > 1440) throw new Error('O tempo para pagar vai de 10 minutos a 24 horas.')
  if (!supabase) {
    const s = memory.settings
    const before = toRow({ ...s })
    Object.assign(s, input)
    memory.audit.unshift({ id: String(Date.now()), actorName: 'Você (demonstração)', at: new Date().toISOString(), before, after: toRow(s) })
    return
  }
  const { error } = await sb().rpc('admin_save_booking_rules', {
    p_deposit_min: depositMin,
    p_deposit_max: depositMax,
    p_free_cancel_hours: Math.round(freeCancelHours),
    p_payment_window_minutes: Math.round(paymentWindowMinutes),
  })
  fail(error)
}

/** Devoluções de horários pagos pelo app que foram cancelados ou tiveram falta. */
export async function listRefunds(): Promise<Refund[]> {
  if (!supabase) return []
  const { data, error } = await sb()
    .from('bookings')
    .select('id, professional_id, starts_at, status, cancelled_by, cancelled_at, paid_amount, retained_amount, refund_amount, refund_status, refund_error, refund_attempts, refunded_at')
    .not('refund_status', 'is', null)
    .order('cancelled_at', { ascending: false })
    .limit(100)
  fail(error)
  return (data ?? []).map((b: Row) => ({
    bookingId: b.id,
    professionalId: b.professional_id,
    startsAt: b.starts_at,
    status: b.status,
    cancelledBy: b.cancelled_by,
    cancelledAt: b.cancelled_at,
    paid: Number(b.paid_amount ?? 0),
    retained: Number(b.retained_amount ?? 0),
    amount: Number(b.refund_amount ?? 0),
    refundStatus: b.refund_status,
    error: b.refund_error,
    attempts: Number(b.refund_attempts ?? 0),
    refundedAt: b.refunded_at,
  }))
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
  mp_webhook_secret_set_at: s.webhookSecretSetAt,
  deposit_min_percent: s.depositMin,
  deposit_max_percent: s.depositMax,
  free_cancel_hours: s.freeCancelHours,
  payment_window_minutes: s.paymentWindowMinutes,
})

export const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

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
