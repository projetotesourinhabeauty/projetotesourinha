import { demoAudit, demoRules } from './demo/commission'
import { demoState, isoAt } from './demo/mode'
import { supabase } from './supabase'

/**
 * Comissões no painel: regras fixas, campanhas com prazo, histórico de auditoria e simulador.
 * A regra que vale numa reserva é decidida no banco (migrações 0019 e 0024); `resolve` abaixo repete a
 * mesma ordem só para o modo demonstração e para mostrar "qual vale agora" na tela.
 */
export type Kind = 'regra' | 'campanha' | 'beneficio'
export type Scope = 'global' | 'vertical' | 'cidade' | 'categoria' | 'parceiro' | 'formados' | 'novos'
export type Vertical = 'beleza' | 'pet' | 'prive'

export const VERTICALS: { value: Vertical; label: string }[] = [
  { value: 'beleza', label: 'Beleza' },
  { value: 'pet', label: 'Pet Show' },
  { value: 'prive', label: 'Privé' },
]

export const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']

export interface CommissionRule {
  id: string
  name: string
  kind: Kind
  scope: Scope
  vertical: Vertical | null
  categoryId: string | null
  professionalId: string | null
  city: string | null
  state: string | null
  /** Boas-vindas: dias desde a aprovação do parceiro. */
  welcomeDays: number | null
  percent: number
  maxAmount: number | null
  startsAt: string | null
  endsAt: string | null
  active: boolean
  notes: string
  updatedAt: string
}

export type RuleInput = Omit<CommissionRule, 'id' | 'updatedAt'> & { id?: string }

export interface AuditEntry {
  id: string
  action: 'criou' | 'alterou' | 'apagou'
  actorName: string
  at: string
  before: Row | null
  after: Row | null
}

export interface Preview {
  ruleId: string | null
  ruleName: string
  percent: number
  maxAmount: number | null
}

type Row = Record<string, any>
const sb = () => supabase!
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message)
}

const fromRow = (r: Row): CommissionRule => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  scope: r.scope,
  vertical: r.vertical ?? null,
  categoryId: r.category_id ?? null,
  professionalId: r.professional_id ?? null,
  city: r.city ?? null,
  state: r.state ?? null,
  welcomeDays: r.welcome_days ?? null,
  percent: Number(r.percent),
  maxAmount: r.max_amount == null ? null : Number(r.max_amount),
  startsAt: r.starts_at ?? null,
  endsAt: r.ends_at ?? null,
  active: !!r.active,
  notes: r.notes ?? '',
  updatedAt: r.updated_at ?? '',
})

const toRow = (r: RuleInput): Row => ({
  name: r.name.trim(),
  kind: r.kind,
  scope: r.scope,
  vertical: r.scope === 'vertical' ? r.vertical : null,
  category_id: r.scope === 'categoria' ? r.categoryId : null,
  professional_id: r.scope === 'parceiro' ? r.professionalId : null,
  city: r.scope === 'cidade' ? (r.city?.trim() ?? null) : null,
  state: r.scope === 'cidade' ? r.state : null,
  welcome_days: r.scope === 'novos' ? r.welcomeDays : null,
  percent: r.percent,
  max_amount: r.maxAmount,
  starts_at: r.startsAt,
  ends_at: r.endsAt,
  active: r.active,
  notes: r.notes.trim() || null,
})

/* ------------------------------------------------------------------ */
/* Modo demonstração (sem Supabase)                                    */
/* ------------------------------------------------------------------ */

const memory = {
  rules: demoRules(),
  audit: demoAudit((r) => ({ ...toRow(r), id: r.id })),
  /** Montado no primeiro uso: avisos do aumento e da campanha que já estão nas regras. */
  notices: null as Notice[] | null,
  days: 30,
  travel: false,
}

/** O que a função do banco calcula: a taxa de cada serviço de cada parceiro antes e depois da mudança. */
function demoImpact(before: CommissionRule[], after: CommissionRule[], changed: (CommissionRule | undefined)[]): Impact[] {
  const db = demoState.db
  const now = Date.now()
  const moments = [now, ...changed.map((r) => (r?.startsAt ? Date.parse(r.startsAt) : 0)).filter((t) => t > now)].sort((a, b) => a - b)
  return (db?.professionals ?? []).filter((p) => p.active).flatMap((p) => {
    for (const t of moments) {
      const at = new Date(t)
      const diffs = p.serviceIds.flatMap((id) => {
        const svc = db!.services.find((s) => s.id === id)
        if (!svc) return []
        const ctx: ResolveContext = {
          professionalId: p.id, categoryId: svc.categoryId, vertical: svc.categoryId === 'pet' ? 'pet' : 'beleza', price: svc.priceFrom,
          city: p.city, state: p.state, alumni: p.tesourinhaAlumni, approvedAt: p.approvedAt,
        }
        const [a, b] = [resolve(before, ctx, at), resolve(after, ctx, at)]
        const [oldPercent, newPercent, oldCap, newCap] = [a?.percent ?? 0, b?.percent ?? 0, a?.maxAmount ?? null, b?.maxAmount ?? null]
        const delta = Math.min((svc.priceFrom * newPercent) / 100, newCap ?? Infinity) - Math.min((svc.priceFrom * oldPercent) / 100, oldCap ?? Infinity)
        return oldPercent === newPercent && oldCap === newCap ? [] : [{ oldPercent, newPercent, oldCap, newCap, delta }]
      })
      if (!diffs.length) continue
      const { delta, ...top } = diffs.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a))
      const kind = delta > 0 ? ('aumento' as const) : ('reducao' as const)
      return [{
        professionalId: p.id, professionalName: p.name, kind, effectiveAt: at.toISOString(), ...top, services: diffs.length, totalServices: p.serviceIds.length,
        shortNotice: kind === 'aumento' && t < now + memory.days * 864e5, noticeDays: memory.days,
      }]
    }
    return []
  })
}

const toNotices = (list: Impact[], rule: CommissionRule | undefined, createdAt: string, prefix: string): Notice[] =>
  list.map(({ professionalName: _, ...x }) => ({ ...x, id: `${prefix}-${x.professionalId}`, ruleName: rule?.name ?? 'Regra', endsAt: rule?.endsAt ?? null, createdAt, remindedAt: null, supersededAt: null }))

const demoNotices = () =>
  (memory.notices ??= [['demo-padrao-novo', -5], ['demo-spa', -9]].flatMap(([id, days]) => {
    const rules = demoRules()
    const rule = rules.find((r) => r.id === id)!
    const list = demoImpact(rules.filter((r) => r.id !== id), rules, [rule]).map((x) => ({ ...x, effectiveAt: rule.startsAt!, shortNotice: false }))
    return toNotices(list, rule, isoAt(Number(days), 9, 20), String(id))
  }))

/** Troca as regras na memória e gera os avisos, como o banco faz ao salvar. */
function demoSwap(after: CommissionRule[], before: CommissionRule | undefined, now: CommissionRule | undefined) {
  const list = demoImpact(memory.rules, after, [before, now])
  memory.notices = [...toNotices(list, now ?? before, new Date().toISOString(), String(Date.now())), ...demoNotices()]
  memory.rules = after
}

const logDemo = (action: AuditEntry['action'], before: CommissionRule | null, after: CommissionRule | null) => {
  const snake = (r: CommissionRule | null) => (r ? { ...toRow(r), id: r.id } : null)
  memory.audit.unshift({ id: String(Date.now()), action, actorName: 'Você (demonstração)', at: new Date().toISOString(), before: snake(before), after: snake(after) })
}

/* ------------------------------------------------------------------ */
/* Leitura e gravação                                                  */
/* ------------------------------------------------------------------ */

export async function listRules(): Promise<CommissionRule[]> {
  if (!supabase) return memory.rules.map((r) => ({ ...r }))
  const { data, error } = await sb().from('commission_rules').select('*').order('created_at')
  fail(error)
  return (data ?? []).map(fromRow)
}

/** Confere no navegador as mesmas regras que o banco impõe, com mensagens em português. */
export function validate(r: RuleInput): string | null {
  if (r.name.trim().length < 2) return 'Dê um nome à regra (ex.: "Semana do cabelo").'
  if (!(r.percent >= 0 && r.percent <= 100)) return 'A taxa precisa estar entre 0% e 100%.'
  if (r.maxAmount != null && !(r.maxAmount >= 0)) return 'O teto precisa ser um valor em reais, zero ou maior.'
  if (r.scope === 'vertical' && !r.vertical) return 'Escolha a vertical.'
  if (r.scope === 'categoria' && !r.categoryId) return 'Escolha a categoria.'
  if (r.scope === 'parceiro' && !r.professionalId) return 'Escolha o profissional.'
  if (r.scope === 'cidade' && ((r.city ?? '').trim().length < 2 || !r.state)) return 'Informe a cidade e o estado.'
  if (r.scope === 'novos' && !(Number.isInteger(r.welcomeDays) && r.welcomeDays! >= 1 && r.welcomeDays! <= 365)) return 'O prazo de boas-vindas vai de 1 a 365 dias.'
  if (r.kind === 'campanha' && (!r.startsAt || !r.endsAt)) return 'Campanha precisa de início e fim.'
  if (r.startsAt && r.endsAt && new Date(r.endsAt) <= new Date(r.startsAt)) return 'O fim precisa ser depois do início.'
  return null
}

export async function saveRule(r: RuleInput): Promise<void> {
  const problem = validate(r)
  if (problem) throw new Error(problem)
  if (!supabase) {
    const now = new Date().toISOString()
    if (r.id) {
      const before = memory.rules.find((x) => x.id === r.id)
      const after = { ...(r as CommissionRule), updatedAt: now }
      demoSwap(memory.rules.map((x) => (x.id === r.id ? after : x)), before, after)
      logDemo('alterou', before ?? null, after)
    } else {
      const created = { ...r, id: `demo-${Date.now()}`, updatedAt: now } as CommissionRule
      demoSwap([...memory.rules, created], undefined, created)
      logDemo('criou', null, created)
    }
    return
  }
  const row = toRow(r)
  fail(r.id ? (await sb().from('commission_rules').update(row).eq('id', r.id)).error : (await sb().from('commission_rules').insert(row)).error)
}

export async function deleteRule(id: string): Promise<void> {
  if (!supabase) {
    const before = memory.rules.find((x) => x.id === id)
    demoSwap(memory.rules.filter((x) => x.id !== id), before, undefined)
    logDemo('apagou', before ?? null, null)
    return
  }
  fail((await sb().from('commission_rules').delete().eq('id', id)).error)
}

export async function listAudit(): Promise<AuditEntry[]> {
  if (!supabase) return [...memory.audit]
  const { data, error } = await sb()
    .from('audit_log')
    .select('id, action, actor_name, at, before, after')
    .eq('table_name', 'commission_rules')
    .order('at', { ascending: false })
    .limit(300)
  fail(error)
  return (data ?? []).map((a: Row) => ({ id: String(a.id), action: a.action, actorName: a.actor_name ?? 'Sistema', at: a.at, before: a.before, after: a.after }))
}

/** Qual regra valeria para este profissional e serviço na data escolhida (decidido pelo banco). */
export async function preview(
  professionalId: string,
  serviceId: string,
  at: Date,
  ctx: Omit<ResolveContext, 'professionalId'>,
): Promise<Preview> {
  if (!supabase) {
    const r = resolve(memory.rules, { professionalId, ...ctx }, at)
    return r ? { ruleId: r.id, ruleName: r.name, percent: r.percent, maxAmount: r.maxAmount } : { ruleId: null, ruleName: 'Sem regra cadastrada', percent: 0, maxAmount: null }
  }
  const { data, error } = await sb().rpc('commission_preview', { p_professional: professionalId, p_service: serviceId, p_at: at.toISOString() })
  fail(error)
  const r = (data as Row[] | null)?.[0]
  return r
    ? { ruleId: r.rule_id, ruleName: r.rule_name, percent: Number(r.percent), maxAmount: r.max_amount == null ? null : Number(r.max_amount) }
    : { ruleId: null, ruleName: 'Sem regra cadastrada', percent: 0, maxAmount: null }
}

/* ------------------------------------------------------------------ */
/* Comissão sobre o deslocamento do domicílio (migração 0026)          */
/* ------------------------------------------------------------------ */

export async function getCommissionOnTravel(): Promise<boolean> {
  if (!supabase) return memory.travel
  const { data, error } = await sb().rpc('commission_on_travel')
  fail(error)
  return !!data
}

export async function saveCommissionOnTravel(on: boolean): Promise<void> {
  if (!supabase) {
    memory.travel = on
    return
  }
  fail((await sb().rpc('admin_save_commission_on_travel', { p_on: on })).error)
}

/* ------------------------------------------------------------------ */
/* Aviso antecipado aos parceiros (migração 0023)                      */
/* ------------------------------------------------------------------ */

/** Um parceiro cuja taxa muda com a alteração (calculado pelo banco, antes ou depois de salvar). */
export interface Impact {
  professionalId: string
  professionalName: string
  kind: 'aumento' | 'reducao'
  effectiveAt: string
  oldPercent: number
  newPercent: number
  oldCap: number | null
  newCap: number | null
  services: number
  totalServices: number
  shortNotice: boolean
  noticeDays: number
}

export interface Notice {
  id: string
  ruleName: string
  professionalId: string
  kind: 'aumento' | 'reducao'
  oldPercent: number
  newPercent: number
  oldCap: number | null
  newCap: number | null
  services: number
  totalServices: number
  effectiveAt: string
  endsAt: string | null
  noticeDays: number
  shortNotice: boolean
  createdAt: string
  remindedAt: string | null
  supersededAt: string | null
}

const num = (v: unknown) => (v == null ? null : Number(v))

/** Quem seria avisado se a regra fosse salva assim (ou excluída). Nada é gravado. */
export async function impactOf(r: RuleInput, remove = false): Promise<Impact[]> {
  if (!supabase) {
    const old = memory.rules.find((x) => x.id === r.id)
    const next = { ...r, id: r.id ?? 'nova', updatedAt: '' } as CommissionRule
    return demoImpact(memory.rules, [...memory.rules.filter((x) => x.id !== r.id), ...(remove ? [] : [next])], [old, next])
  }
  const rule = { ...toRow(r), ...(r.id ? { id: r.id } : {}) }
  const { data, error } = await sb().rpc('admin_commission_impact', { p_rule: rule, p_delete: remove })
  fail(error)
  return ((data ?? []) as Row[]).map((x) => ({
    professionalId: x.professional_id,
    professionalName: x.professional_name,
    kind: x.kind,
    effectiveAt: x.effective_at,
    oldPercent: Number(x.old_percent),
    newPercent: Number(x.new_percent),
    oldCap: num(x.old_cap),
    newCap: num(x.new_cap),
    services: Number(x.services),
    totalServices: Number(x.total_services),
    shortNotice: !!x.short_notice,
    noticeDays: Number(x.notice_days),
  }))
}

export async function listNotices(): Promise<Notice[]> {
  if (!supabase) return [...demoNotices()]
  const { data, error } = await sb().from('commission_notices').select('*').order('created_at', { ascending: false }).limit(500)
  fail(error)
  return ((data ?? []) as Row[]).map((x) => ({
    id: x.id,
    ruleName: x.rule_name,
    professionalId: x.professional_id,
    kind: x.kind,
    oldPercent: Number(x.old_percent),
    newPercent: Number(x.new_percent),
    oldCap: num(x.old_cap),
    newCap: num(x.new_cap),
    services: Number(x.services),
    totalServices: Number(x.total_services),
    effectiveAt: x.effective_at,
    endsAt: x.ends_at ?? null,
    noticeDays: Number(x.notice_days),
    shortNotice: !!x.short_notice,
    createdAt: x.created_at,
    remindedAt: x.reminded_at ?? null,
    supersededAt: x.superseded_at ?? null,
  }))
}

export async function getNoticeDays(): Promise<number> {
  if (!supabase) return memory.days
  const { data, error } = await sb().rpc('commission_notice_days')
  fail(error)
  return Number(data ?? 30)
}

export async function saveNoticeDays(days: number): Promise<void> {
  if (!Number.isInteger(days) || days < 0 || days > 180) throw new Error('O prazo do aviso vai de 0 a 180 dias.')
  if (!supabase) {
    memory.days = days
    return
  }
  fail((await sb().rpc('admin_save_commission_notice', { p_days: days })).error)
}

/** "5% → 8%", ou "teto R$ 2,00 → sem teto" quando só o teto muda. */
export function changeLabel(x: { oldPercent: number; newPercent: number; oldCap: number | null; newCap: number | null }) {
  if (x.oldPercent === x.newPercent) return `teto ${x.oldCap == null ? 'sem teto' : brl(x.oldCap)} → ${x.newCap == null ? 'sem teto' : brl(x.newCap)}`
  return `${pct(x.oldPercent)} → ${pct(x.newPercent)}${x.newCap != null ? ` (teto ${brl(x.newCap)})` : ''}`
}

/** Resumo para confirmar antes de salvar. Vazio quando ninguém é afetado. */
export function impactSummary(list: Impact[]): string {
  if (list.length === 0) return ''
  const up = list.filter((x) => x.kind === 'aumento')
  const down = list.length - up.length
  const short = up.filter((x) => x.shortNotice)
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const lines: string[] = []
  if (up.length) lines.push(`${plural(up.length, 'parceiro terá', 'parceiros terão')} aumento de comissão.`)
  if (down) lines.push(`${plural(down, 'parceiro terá', 'parceiros terão')} redução.`)
  if (short.length) {
    const first = short.reduce((a, b) => (a.effectiveAt < b.effectiveAt ? a : b))
    lines.push(
      `Atenção: ${plural(short.length, 'aumento começa', 'aumentos começam')} antes do prazo de ${first.noticeDays} dias (a partir de ${when(first.effectiveAt)}). O aviso sai mesmo assim e fica marcado como "em cima da hora".`,
    )
  }
  lines.push('Todos recebem o aviso no app Pro ao salvar.')
  return lines.join('\n')
}

/* ------------------------------------------------------------------ */
/* Regras de exibição                                                  */
/* ------------------------------------------------------------------ */

export type Status = 'em vigor' | 'agendada' | 'encerrada' | 'desativada'

export function statusOf(r: CommissionRule, now = new Date()): Status {
  if (!r.active) return 'desativada'
  if (r.startsAt && new Date(r.startsAt) > now) return 'agendada'
  if (r.endsAt && new Date(r.endsAt) <= now) return 'encerrada'
  return 'em vigor'
}

const SPECIFICITY: Record<Scope, number> = { parceiro: 5, categoria: 4, cidade: 3, vertical: 2, global: 1, formados: 0, novos: 0 }

export interface ResolveContext {
  professionalId: string
  categoryId: string
  vertical: Vertical
  price?: number
  city?: string
  state?: string
  alumni?: boolean
  approvedAt?: string
}

/** "São Paulo" e "sao  paulo" são a mesma cidade (mesma regra de city_key no banco). */
const cityKey = (city?: string | null, state?: string | null) =>
  city && state ? `${city.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}|${state.toUpperCase()}` : null

/** Mesma ordem da função commission_pick do banco. Benefício só vale quando deixa a comissão menor. */
export function resolve(
  rules: CommissionRule[],
  ctx: ResolveContext,
  at = new Date(),
): CommissionRule | null {
  const valid = rules.filter(
    (r) =>
      statusOf(r, at) === 'em vigor' &&
      (r.scope === 'global' ||
        (r.scope === 'vertical' && r.vertical === ctx.vertical) ||
        (r.scope === 'categoria' && r.categoryId === ctx.categoryId) ||
        (r.scope === 'parceiro' && r.professionalId === ctx.professionalId) ||
        (r.scope === 'cidade' && cityKey(r.city, r.state) !== null && cityKey(r.city, r.state) === cityKey(ctx.city, ctx.state)) ||
        (r.scope === 'formados' && !!ctx.alumni) ||
        (r.scope === 'novos' && !!ctx.approvedAt && at.getTime() < Date.parse(ctx.approvedAt) + (r.welcomeDays ?? 0) * 864e5)),
  )
  valid.sort(
    (a, b) =>
      Number(b.kind === 'campanha') - Number(a.kind === 'campanha') ||
      SPECIFICITY[b.scope] - SPECIFICITY[a.scope] ||
      (a.kind === 'campanha' ? a.percent - b.percent : 0) ||
      (b.startsAt ?? '').localeCompare(a.startsAt ?? '') ||
      0,
  )
  const base = valid.find((r) => r.kind !== 'beneficio')
  if (!base) return null
  const fee = (r: CommissionRule) => Math.min(((ctx.price ?? 100) * r.percent) / 100, r.maxAmount ?? Infinity)
  const benefit = valid.filter((r) => r.kind === 'beneficio' && fee(r) < fee(base)).sort((a, b) => fee(a) - fee(b))[0]
  return benefit ?? base
}

export const pct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
export const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

/** "2026-12-28T10:00" do campo datetime-local <-> ISO com fuso. */
export const toLocalInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null)
