import { demoPriveAction, demoPriveData, demoPrivePending } from './demo/prive'
import { supabase } from './supabase'

/** Tesourinha Privé no painel (migração 0028): candidaturas, membros, convites e concierge. */
export interface PriveApplication {
  id: string
  professionalId: string
  message: string
  portfolio: string | null
  status: 'pendente' | 'aprovada' | 'recusada'
  note: string | null
  createdAt: string
}
export interface PrivePro { professionalId: string; since: string; exempt: boolean; belowSince: string | null }
export interface PriveMember { userId: string; source: 'equipe' | 'convite' | 'pontos' | 'gasto'; invitedBy: string | null; active: boolean; since: string }
export interface PriveInvite { code: string; createdBy: string; fromTeam: boolean; note: string | null; expiresAt: string; usedBy: string | null }
export type RequestStatus = 'novo' | 'em_andamento' | 'concluido' | 'cancelado'
export interface ConciergeRequest {
  id: string
  userId: string
  kind: 'noiva' | 'evento' | 'viagem' | 'outro' | 'garantia'
  wantedOn: string | null
  area: string | null
  bookingId: string | null
  status: RequestStatus
  updatedAt: string
  messages: { id: number; fromTeam: boolean; body: string; at: string }[]
}
export interface PriveData {
  applications: PriveApplication[]
  pros: PrivePro[]
  members: PriveMember[]
  invites: PriveInvite[]
  requests: ConciergeRequest[]
}

type Row = Record<string, any>
const rpc = async (name: string, args: Row) => {
  if (!supabase) return demoPriveAction(name, args)
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(error.message)
  return data
}

export async function loadPrive(): Promise<PriveData> {
  if (!supabase) return demoPriveData()
  const q = await Promise.all([
    supabase.from('prive_applications').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('prive_pros').select('*').order('since', { ascending: false }),
    supabase.from('prive_members').select('*').order('since', { ascending: false }).limit(1000),
    supabase.from('prive_invites').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('concierge_requests').select('*, concierge_messages(id, from_team, body, created_at)').order('updated_at', { ascending: false }).limit(200),
  ])
  const err = q.find((r) => r.error)?.error
  if (err) throw new Error(err.message)
  const [apps, pros, members, invites, reqs] = q.map((r) => (r.data ?? []) as Row[]) as [Row[], Row[], Row[], Row[], Row[]]
  return {
    applications: apps.map((a) => ({ id: a.id, professionalId: a.professional_id, message: a.message, portfolio: a.portfolio, status: a.status, note: a.note, createdAt: a.created_at })),
    pros: pros.map((p) => ({ professionalId: p.professional_id, since: p.since, exempt: p.exempt, belowSince: p.below_since })),
    members: members.map((m) => ({ userId: m.user_id, source: m.source, invitedBy: m.invited_by, active: m.active, since: m.since })),
    invites: invites.map((i) => ({ code: i.code, createdBy: i.created_by, fromTeam: i.from_team, note: i.note, expiresAt: i.expires_at, usedBy: i.used_by })),
    requests: reqs.map((r) => ({
      id: r.id, userId: r.user_id, kind: r.kind, wantedOn: r.wanted_on, area: r.area, bookingId: r.booking_id, status: r.status, updatedAt: r.updated_at,
      messages: (r.concierge_messages as Row[]).map((m) => ({ id: m.id, fromTeam: m.from_team, body: m.body, at: m.created_at })).sort((a, b) => a.id - b.id),
    })),
  }
}

/** Número do menu: pedidos novos e candidaturas esperando. Falhou, não mostra nada. */
export async function countPrivePending(): Promise<number> {
  if (!supabase) return demoPrivePending()
  const [a, b] = await Promise.all([
    supabase.from('prive_applications').select('id', { count: 'exact', head: true }).eq('status', 'pendente'),
    supabase.from('concierge_requests').select('id', { count: 'exact', head: true }).eq('status', 'novo'),
  ])
  return (a.count ?? 0) + (b.count ?? 0)
}

export const decideApplication = (id: string, approve: boolean, note: string) => rpc('admin_decide_prive', { p_application: id, p_approve: approve, p_note: note })
export const setPrivePro = (id: string, on: boolean) => rpc('admin_set_prive_pro', { p_professional: id, p_on: on })
export const setPriveMember = (id: string, on: boolean) => rpc('admin_set_prive_member', { p_user: id, p_on: on })
export const createInvite = (note: string): Promise<string> => rpc('admin_create_prive_invite', { p_note: note })
export const replyRequest = (id: string, body: string) => rpc('concierge_say', { p_request: id, p_body: body })
export const setRequestStatus = (id: string, status: RequestStatus) => rpc('admin_concierge_status', { p_request: id, p_status: status })
