import { supabase } from './supabase'

/**
 * Comissões no painel: regras fixas, campanhas com prazo, histórico de auditoria e simulador.
 * A regra que vale numa reserva é decidida no banco (migração 0019); `resolve` abaixo repete a
 * mesma ordem só para o modo demonstração e para mostrar "qual vale agora" na tela.
 */
export type Kind = 'regra' | 'campanha'
export type Scope = 'global' | 'vertical' | 'categoria' | 'parceiro'
export type Vertical = 'beleza' | 'pet' | 'prive'

export const VERTICALS: { value: Vertical; label: string }[] = [
  { value: 'beleza', label: 'Beleza' },
  { value: 'pet', label: 'Pet Show' },
  { value: 'prive', label: 'Privé' },
]

export interface CommissionRule {
  id: string
  name: string
  kind: Kind
  scope: Scope
  vertical: Vertical | null
  categoryId: string | null
  professionalId: string | null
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
  rules: [
    {
      id: 'demo-padrao',
      name: 'Padrão da plataforma',
      kind: 'regra',
      scope: 'global',
      vertical: null,
      categoryId: null,
      professionalId: null,
      percent: 0,
      maxAmount: null,
      startsAt: null,
      endsAt: null,
      active: true,
      notes: 'Defina aqui o percentual padrão cobrado sobre os serviços pagos pelo app.',
      updatedAt: new Date().toISOString(),
    },
  ] as CommissionRule[],
  audit: [] as AuditEntry[],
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
      const before = memory.rules.find((x) => x.id === r.id) ?? null
      const after = { ...(r as CommissionRule), updatedAt: now }
      memory.rules = memory.rules.map((x) => (x.id === r.id ? after : x))
      logDemo('alterou', before, after)
    } else {
      const created = { ...r, id: `demo-${Date.now()}`, updatedAt: now } as CommissionRule
      memory.rules.push(created)
      logDemo('criou', null, created)
    }
    return
  }
  const row = toRow(r)
  fail(r.id ? (await sb().from('commission_rules').update(row).eq('id', r.id)).error : (await sb().from('commission_rules').insert(row)).error)
}

export async function deleteRule(id: string): Promise<void> {
  if (!supabase) {
    const before = memory.rules.find((x) => x.id === id) ?? null
    memory.rules = memory.rules.filter((x) => x.id !== id)
    logDemo('apagou', before, null)
    return
  }
  fail((await sb().from('commission_rules').delete().eq('id', id)).error)
}

export async function listAudit(): Promise<AuditEntry[]> {
  if (!supabase) return memory.audit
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
  ctx: { categoryId: string; vertical: Vertical },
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
/* Regras de exibição                                                  */
/* ------------------------------------------------------------------ */

export type Status = 'em vigor' | 'agendada' | 'encerrada' | 'desativada'

export function statusOf(r: CommissionRule, now = new Date()): Status {
  if (!r.active) return 'desativada'
  if (r.startsAt && new Date(r.startsAt) > now) return 'agendada'
  if (r.endsAt && new Date(r.endsAt) <= now) return 'encerrada'
  return 'em vigor'
}

const SPECIFICITY: Record<Scope, number> = { parceiro: 4, categoria: 3, vertical: 2, global: 1 }

/** Mesma ordem da função commission_rule_for do banco. */
export function resolve(
  rules: CommissionRule[],
  ctx: { professionalId: string; categoryId: string; vertical: Vertical },
  at = new Date(),
): CommissionRule | null {
  const valid = rules.filter(
    (r) =>
      statusOf(r, at) === 'em vigor' &&
      (r.scope === 'global' ||
        (r.scope === 'vertical' && r.vertical === ctx.vertical) ||
        (r.scope === 'categoria' && r.categoryId === ctx.categoryId) ||
        (r.scope === 'parceiro' && r.professionalId === ctx.professionalId)),
  )
  valid.sort(
    (a, b) =>
      Number(b.kind === 'campanha') - Number(a.kind === 'campanha') ||
      SPECIFICITY[b.scope] - SPECIFICITY[a.scope] ||
      (a.kind === 'campanha' ? a.percent - b.percent : 0) ||
      (b.startsAt ?? '').localeCompare(a.startsAt ?? '') ||
      0,
  )
  return valid[0] ?? null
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
