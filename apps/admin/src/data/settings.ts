import { demoSettingsAudit } from './demo/content'
import { supabase } from './supabase'

/** Ajustes do app (tabela app_settings, migração 0027). As chaves são as colunas do banco. */
export type Area = 'ligada' | 'em_breve' | 'desligada'
export interface AppSettings {
  pet_area: Area
  prive_area: Area
  support_whatsapp: string | null
  support_email: string | null
  pet_term: string
  pet_term_version: number
  pet_vaccine_reminder_days: number
  concierge_whatsapp: string | null
  concierge_hours: string | null
  prive_open_booking: boolean
  prive_pro_min_rating: number
  prive_pro_min_bookings: number
  prive_pro_max_cancel: number
  prive_grace_days: number
  prive_client_min_spent: number | null
  prive_client_top_level: boolean
  prive_invites_per_member: number
  prive_guarantee_days: number
  prive_nda: string
  prive_nda_version: number
}
export type SettingKey = Exclude<keyof AppSettings, 'pet_term_version' | 'prive_nda_version'>

export interface SettingsAudit {
  id: string
  actorName: string
  at: string
  changes: string[]
}

let memory: AppSettings = {
  pet_area: 'ligada', prive_area: 'ligada', support_whatsapp: null, support_email: null,
  pet_term: 'Texto de demonstração do termo de responsabilidade do pet, com pelo menos cinquenta letras.', pet_term_version: 1,
  pet_vaccine_reminder_days: 15, concierge_whatsapp: null, concierge_hours: null, prive_open_booking: false,
  prive_pro_min_rating: 4.8, prive_pro_min_bookings: 30, prive_pro_max_cancel: 5, prive_grace_days: 30,
  prive_client_min_spent: 3000, prive_client_top_level: true, prive_invites_per_member: 3, prive_guarantee_days: 7,
  prive_nda: 'Texto de demonstração do termo de sigilo do Privé, com pelo menos cinquenta letras.', prive_nda_version: 1,
}

export async function getAppSettings(): Promise<AppSettings> {
  if (!supabase) return { ...memory }
  const { data, error } = await supabase.from('app_settings').select('*').eq('id', 1).single()
  if (error) throw new Error(error.message)
  return {
    ...data,
    prive_pro_min_rating: Number(data.prive_pro_min_rating),
    prive_pro_max_cancel: Number(data.prive_pro_max_cancel),
    prive_client_min_spent: data.prive_client_min_spent == null ? null : Number(data.prive_client_min_spent),
  }
}

const range = (min: number, max: number, int = true) => (v: unknown) =>
  typeof v === 'number' && v >= min && v <= max && (!int || Number.isInteger(v)) ? '' : `use um número${int ? ' inteiro' : ''} de ${min} a ${max}`
const phone = (v: unknown) => (v === null || /^\d{10,11}$/.test(String(v)) ? '' : 'use DDD e número, só dígitos')
const longText = (v: unknown) => (String(v).trim().length >= 50 && String(v).length <= 8000 ? '' : 'use de 50 a 8.000 letras')
/** Mesmos limites do banco, com mensagem em português. */
const RULES: Partial<Record<SettingKey, (v: unknown) => string>> = {
  support_whatsapp: phone,
  concierge_whatsapp: phone,
  support_email: (v) => (v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v)) ? '' : 'e-mail inválido'),
  concierge_hours: (v) => (String(v ?? '').length <= 120 ? '' : 'use até 120 letras'),
  pet_term: longText,
  prive_nda: longText,
  pet_vaccine_reminder_days: range(1, 90),
  prive_pro_min_rating: range(1, 5, false),
  prive_pro_min_bookings: range(0, 1000),
  prive_pro_max_cancel: range(0, 100, false),
  prive_grace_days: range(1, 180),
  prive_client_min_spent: (v) => (v === null || (typeof v === 'number' && v > 0 && v < 1e8) ? '' : 'use um valor maior que zero'),
  prive_invites_per_member: range(0, 50),
  prive_guarantee_days: range(0, 60),
}
export const LABELS: Record<SettingKey, string> = {
  pet_area: 'Pet Show', prive_area: 'Tesourinha Privé', support_whatsapp: 'WhatsApp de atendimento', support_email: 'E-mail de atendimento',
  pet_term: 'Termo do pet', pet_vaccine_reminder_days: 'Lembrete de vacina (dias antes)', concierge_whatsapp: 'WhatsApp do concierge',
  concierge_hours: 'Horário do concierge', prive_open_booking: 'Reserva Privé aberta a todos', prive_pro_min_rating: 'Nota mínima do profissional',
  prive_pro_min_bookings: 'Atendimentos mínimos do profissional', prive_pro_max_cancel: 'Cancelamentos do profissional (até %)',
  prive_grace_days: 'Prazo para recuperar o selo (dias)', prive_client_min_spent: 'Gasto do cliente em 12 meses (R$)',
  prive_client_top_level: 'Nível máximo de pontos dá acesso', prive_invites_per_member: 'Convites por membro',
  prive_guarantee_days: 'Garantia Privé (dias)', prive_nda: 'Termo de sigilo',
}

export async function saveAppSettings(patch: Partial<AppSettings>): Promise<void> {
  for (const [k, v] of Object.entries(patch)) {
    const problem = RULES[k as SettingKey]?.(v)
    if (problem) throw new Error(`${LABELS[k as SettingKey]}: ${problem}.`)
  }
  if (!supabase) {
    const next = { ...memory, ...patch }
    demoAudit.unshift({ id: String(Date.now()), actorName: 'Você (demonstração)', at: new Date().toISOString(), changes: changesOf(memory, next) })
    memory = next
    return
  }
  const { data, error } = await supabase.from('app_settings').update(patch).eq('id', 1).select('id')
  if (error) throw new Error(error.message)
  if (!data.length) throw new Error('Sua conta não pode mudar os ajustes.')
}

const show = (v: unknown): string =>
  v === null || v === undefined || v === '' ? 'vazio' : typeof v === 'boolean' ? (v ? 'sim' : 'não') : String(v).replace('_', ' ')

const changesOf = (before: Record<string, any> | null, after: Record<string, any> | null) =>
  (Object.keys(LABELS) as SettingKey[])
    .filter((k) => before?.[k] !== after?.[k])
    .map((k) => (k === 'pet_term' || k === 'prive_nda' ? `${LABELS[k]}: texto novo` : `${LABELS[k]}: ${show(before?.[k])} → ${show(after?.[k])}`))

const demoAudit = demoSettingsAudit()

export async function listSettingsAudit(): Promise<SettingsAudit[]> {
  if (!supabase) return [...demoAudit]
  const { data, error } = await supabase
    .from('audit_log').select('id, actor_name, at, before, after')
    .eq('table_name', 'app_settings').order('at', { ascending: false }).limit(50)
  if (error) throw new Error(error.message)
  return data.map((a) => ({
    id: String(a.id),
    actorName: a.actor_name ?? 'Sistema',
    at: a.at,
    changes: changesOf(a.before, a.after),
  }))
}
