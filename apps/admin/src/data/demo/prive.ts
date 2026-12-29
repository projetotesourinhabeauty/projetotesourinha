import type { PriveData, RequestStatus } from '../prive'
import { dayKey, addDays, DEMO_ME, hoursAgo, isoAt } from './mode'

/* Privé de exemplo: concierge, candidaturas, selos, membros e convites, com as mesmas ações do banco. */

let nextMessage = 100
const data: PriveData = {
  applications: [
    { id: 'pa1', professionalId: 'p-jessica', message: 'Atendo noivas e eventos há 5 anos e quero oferecer nail art exclusiva para o Privé.', portfolio: 'https://example.com/portfolio-jessica', status: 'pendente', note: null, createdAt: hoursAgo(20) },
    { id: 'pa2', professionalId: 'p-ana', message: 'Quero atender clientes Privé com horário reservado às sextas.', portfolio: null, status: 'pendente', note: null, createdAt: hoursAgo(70) },
    { id: 'pa3', professionalId: 'p-renata', message: 'Maquiagem de noivas e editoriais, com teste incluído.', portfolio: 'https://example.com/portfolio-renata', status: 'aprovada', note: null, createdAt: isoAt(-50) },
    { id: 'pa4', professionalId: 'p-lucas', message: 'Tenho interesse em participar.', portfolio: null, status: 'recusada', note: 'Envie um portfólio com trabalhos recentes e tente de novo.', createdAt: isoAt(-32) },
  ],
  pros: [
    { professionalId: 'p-renata', since: isoAt(-48), exempt: false, belowSince: null },
    { professionalId: 'p-mariana', since: isoAt(-55), exempt: true, belowSince: null },
    { professionalId: 'p-fernanda', since: isoAt(-55), exempt: false, belowSince: isoAt(-8) },
  ],
  members: [
    { userId: 'u4', source: 'equipe', invitedBy: DEMO_ME, active: true, since: isoAt(-54) },
    { userId: 'u10', source: 'gasto', invitedBy: null, active: true, since: isoAt(-30) },
    { userId: 'u13', source: 'convite', invitedBy: 'u4', active: true, since: isoAt(-22) },
    { userId: 'u19', source: 'pontos', invitedBy: null, active: true, since: isoAt(-12) },
    { userId: 'u25', source: 'equipe', invitedBy: DEMO_ME, active: false, since: isoAt(-50) },
  ],
  invites: [
    { code: 'EXEMPLO1', createdBy: DEMO_ME, fromTeam: true, note: 'Parceira de eventos', expiresAt: isoAt(48), usedBy: null },
    { code: 'EXEMPLO2', createdBy: 'u4', fromTeam: false, note: null, expiresAt: isoAt(30), usedBy: 'u13' },
    { code: 'EXEMPLO3', createdBy: DEMO_ME, fromTeam: true, note: 'Convite da inauguração', expiresAt: isoAt(-5), usedBy: null },
  ],
  requests: [
    { id: 'cr1', userId: 'u4', kind: 'noiva', wantedOn: dayKey(addDays(40)), area: 'Moema', bookingId: null, status: 'novo', updatedAt: hoursAgo(2), messages: [{ id: 1, fromTeam: false, body: 'Oi! Caso em breve e preciso de cabelo e maquiagem para mim e quatro madrinhas, no hotel. Vocês conseguem montar a equipe?', at: hoursAgo(2) }] },
    { id: 'cr2', userId: 'u13', kind: 'garantia', wantedOn: null, area: null, bookingId: null, status: 'novo', updatedAt: hoursAgo(9), messages: [{ id: 2, fromTeam: false, body: 'A cor ficou diferente do combinado. Queria usar a garantia para refazer.', at: hoursAgo(9) }] },
    { id: 'cr3', userId: 'u10', kind: 'evento', wantedOn: dayKey(addDays(12)), area: 'Vila Andrade', bookingId: null, status: 'em_andamento', updatedAt: hoursAgo(26), messages: [
      { id: 3, fromTeam: false, body: 'Tenho um evento da empresa à noite. Dá para vir alguém aqui às 17h?', at: hoursAgo(50) },
      { id: 4, fromTeam: true, body: 'Dá sim! A Renata tem esse horário livre. Posso reservar maquiagem e escova?', at: hoursAgo(48) },
      { id: 5, fromTeam: false, body: 'Pode, por favor.', at: hoursAgo(26) },
    ] },
    { id: 'cr4', userId: 'u19', kind: 'viagem', wantedOn: dayKey(addDays(-6)), area: 'Santo Amaro', bookingId: null, status: 'concluido', updatedAt: isoAt(-7), messages: [
      { id: 6, fromTeam: false, body: 'Viajo cedo no sábado, preciso de manicure na sexta depois das 19h.', at: isoAt(-9) },
      { id: 7, fromTeam: true, body: 'Reservado com a Jéssica, sexta às 19h30. Boa viagem!', at: isoAt(-7) },
    ] },
  ],
}

export const demoPriveData = (): PriveData => structuredClone(data)
export const demoPrivePending = () => data.applications.filter((a) => a.status === 'pendente').length + data.requests.filter((r) => r.status === 'novo').length

const seal = (id: string, on: boolean, exempt: boolean) => {
  data.pros = data.pros.filter((p) => p.professionalId !== id)
  if (on) data.pros.unshift({ professionalId: id, since: new Date().toISOString(), exempt, belowSince: null })
}

/** Faz na memória o que cada função do banco faria. */
export function demoPriveAction(name: string, a: Record<string, any>): any {
  const now = new Date().toISOString()
  switch (name) {
    case 'admin_decide_prive': {
      const app = data.applications.find((x) => x.id === a.p_application)!
      app.status = a.p_approve ? 'aprovada' : 'recusada'
      app.note = a.p_approve ? null : a.p_note?.trim() || null
      if (a.p_approve) seal(app.professionalId, true, false)
      return
    }
    case 'admin_set_prive_pro':
      return seal(a.p_professional, a.p_on, true)
    case 'admin_set_prive_member': {
      const m = data.members.find((x) => x.userId === a.p_user)
      if (m) m.active = a.p_on
      else data.members.unshift({ userId: a.p_user, source: 'equipe', invitedBy: DEMO_ME, active: true, since: now })
      return
    }
    case 'admin_create_prive_invite': {
      const code = `EX${crypto.randomUUID().slice(0, 6).toUpperCase()}`
      data.invites.unshift({ code, createdBy: DEMO_ME, fromTeam: true, note: a.p_note?.trim() || null, expiresAt: isoAt(60), usedBy: null })
      return code
    }
    case 'concierge_say': {
      const r = data.requests.find((x) => x.id === a.p_request)!
      r.messages.push({ id: nextMessage++, fromTeam: true, body: a.p_body, at: now })
      r.updatedAt = now
      if (r.status === 'novo') r.status = 'em_andamento'
      return
    }
    case 'admin_concierge_status': {
      const r = data.requests.find((x) => x.id === a.p_request)!
      r.status = a.p_status as RequestStatus
      r.updatedAt = now
      return
    }
    default:
      throw new Error('Ação não disponível nos dados de exemplo.')
  }
}
