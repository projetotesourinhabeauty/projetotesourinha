import type { PartnerAccount, PaymentAudit, PaymentSettings, Refund } from '../payments'
import type { PartnerLine, PartnerTotals } from '../statements'
import type { AdminBooking } from '../store'
import { demoState, hoursAgo, isoAt, round2 } from './mode'

/*
 * Pagamentos, devoluções e repasses calculados a partir da agenda de exemplo, com as mesmas contas da
 * função partner_statement do banco (0022). Mudar o status de um horário muda os números daqui.
 */

const num = (id: string) => Number(id.replace(/\D/g, '')) || 0
const startsAt = (b: AdminBooking) => `${b.date}T${b.time}:00-03:00`
const bookings = () => demoState.db?.bookings ?? []

/** Como o horário foi pago: 3 de cada 4 pelo app, um terço deles só com sinal de 30%. */
function payment(b: AdminBooking) {
  const h = num(b.id)
  const app = b.commissionPercent != null && h % 4 !== 0
  const plan = h % 3 === 0 ? 'sinal' : 'total'
  const deposit = round2(b.price * 0.3)
  const paid = !app ? 0 : plan === 'sinal' ? deposit : b.price
  // Cancelou em cima da hora (ou faltou): o sinal fica com o profissional. Antes das 24 h, devolve tudo.
  const left = Date.parse(startsAt(b)) - Date.now()
  const late = left > 0 ? left < 24 * 3600_000 : h % 2 === 1
  const retained = b.status === 'cancelado' && late ? Math.min(deposit, paid) : 0
  const noShow = b.status === 'cancelado' && late && h % 5 === 0 && left < 0
  return { app, plan, paid, retained, late, noShow, refund: b.status === 'cancelado' ? round2(paid - retained) : 0, pix: h % 5 < 3 }
}

export function demoRefunds(): Refund[] {
  return bookings()
    .map((b) => ({ b, p: payment(b) }))
    .filter(({ p }) => p.refund > 0)
    .map(({ b, p }) => {
      const at = new Date(Math.min(Date.parse(startsAt(b)) - (p.late ? 5 : 50) * 3600_000, Date.now() - 600_000)).toISOString()
      return { b, p, at }
    })
    .sort((x, y) => y.at.localeCompare(x.at))
    .map(({ b, p, at }, i) => {
      // A mais recente ainda em andamento e uma com falha, para mostrar cada situação.
      const refundStatus = i === 0 ? ('pendente' as const) : i === 2 ? ('falhou' as const) : ('feito' as const)
      return {
        bookingId: b.id, professionalId: b.professionalId, startsAt: startsAt(b), status: p.noShow ? 'nao_compareceu' : 'cancelado',
        cancelledBy: p.noShow ? null : num(b.id) % 7 === 0 ? 'profissional' : 'cliente', cancelledAt: at, paid: p.paid, retained: p.retained, amount: p.refund,
        refundStatus, error: refundStatus === 'falhou' ? 'Saldo insuficiente na conta do profissional' : null, attempts: refundStatus === 'falhou' ? 2 : 1,
        refundedAt: refundStatus === 'feito' ? at : null,
      }
    })
}

export function demoLines(month: string, professionalId?: string): (PartnerLine & { professionalId: string })[] {
  const failed = new Set(demoRefunds().filter((r) => r.refundStatus === 'falhou').map((r) => r.bookingId))
  return bookings()
    .filter((b) => b.date.startsWith(month) && (!professionalId || b.professionalId === professionalId) && b.commissionPercent != null)
    .map((b) => ({ b, p: payment(b) }))
    .filter(({ b, p }) => b.status === 'concluido' || (b.status === 'cancelado' && p.app))
    .map(({ b, p }) => {
      const done = b.status === 'concluido'
      const refunded = failed.has(b.id) ? 0 : p.refund
      const kept = round2(p.paid - refunded)
      const full = b.commissionAmount ?? 0
      const commission = kept <= 0 ? 0 : round2((Math.min(full, p.paid) * kept) / p.paid)
      const fee = kept > 0 ? round2(p.paid * (p.pix ? 0.0099 : 0.0498)) : 0
      // Pix cai na hora; cartão, 14 dias depois.
      const release = new Date(Date.parse(startsAt(b)) + (p.pix ? 1 : 14 * 24) * 3600_000).toISOString()
      return {
        professionalId: b.professionalId, bookingId: b.id, startsAt: startsAt(b), status: p.noShow ? 'nao_compareceu' : b.status, serviceId: b.serviceId, userId: b.userId,
        paymentMethod: p.app ? 'mercadopago' : 'local', paymentPlan: p.app ? p.plan : null,
        gross: done ? b.price : kept, paidApp: p.paid, paidLocal: done ? round2(b.price - p.paid) : 0, refunded, commission,
        commissionLocal: p.paid === 0 ? full : 0, fee, net: kept > 0 ? round2(kept - commission - fee) : 0,
        releaseAt: p.app ? release : null,
        releaseStatus: !p.app ? null : kept <= 0 ? 'devolvido' : Date.parse(release) <= Date.now() ? 'liberado' : 'a_liberar',
        estimated: refunded > 0 && kept > 0,
      }
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}

export function demoTotals(month: string): PartnerTotals[] {
  const by = new Map<string, PartnerTotals>()
  for (const l of demoLines(month)) {
    const t = by.get(l.professionalId) ?? { professionalId: l.professionalId, count: 0, gross: 0, paidApp: 0, paidLocal: 0, refunded: 0, commission: 0, commissionLocal: 0, fee: 0, net: 0, toRelease: 0, estimated: false }
    t.count++
    for (const k of ['gross', 'paidApp', 'paidLocal', 'refunded', 'commission', 'commissionLocal', 'fee', 'net'] as const) t[k] = round2(t[k] + l[k])
    if (l.releaseStatus === 'a_liberar') t.toRelease = round2(t.toRelease + l.net)
    t.estimated ||= l.estimated
    by.set(l.professionalId, t)
  }
  return [...by.values()].sort((a, b) => b.gross - a.gross)
}

export const demoAccounts = (): PartnerAccount[] =>
  ['p-ana', 'p-carlos', 'p-mariana', 'p-fernanda', 'p-jessica', 'p-bia', 'p-taina'].map((professionalId, i) => ({
    professionalId, nickname: `EXEMPLO_${professionalId.slice(2).toUpperCase()}`, live: professionalId !== 'p-taina', connectedAt: isoAt(-58 + i * 6, 14), expiresAt: isoAt(120 + i),
  })).reverse()

export const demoPaymentSettings = (): PaymentSettings => ({
  allowPayLocal: true, clientId: '0000000000000000', tokenHint: 'TEST-…0000', tokenLive: false, tokenSetAt: isoAt(-60, 11), clientSecretSetAt: isoAt(-60, 11),
  webhookSecretSetAt: isoAt(-59, 15), depositMin: 20, depositMax: 50, freeCancelHours: 24, paymentWindowMinutes: 30,
})
export const demoWebhook = () => ({ acceptedAt: hoursAgo(1), rejectedAt: null })

export function demoPaymentAudit(): PaymentAudit[] {
  const base = { allow_pay_local: true, mp_client_id: null, deposit_min_percent: 20, deposit_max_percent: 50, free_cancel_hours: 24, payment_window_minutes: 30 }
  return [
    { id: '3', actorName: 'Helena Prado', at: isoAt(-21, 16), before: { ...base, free_cancel_hours: 12 }, after: base },
    { id: '2', actorName: 'Otávio Reis', at: isoAt(-35, 10), before: { ...base, deposit_max_percent: 40 }, after: base },
    { id: '1', actorName: 'Helena Prado', at: isoAt(-60, 11), before: base, after: { ...base, mp_client_id: '0000000000000000', mp_token_hint: 'TEST-…0000', mp_token_set_at: isoAt(-60, 11), mp_client_secret_set_at: isoAt(-60, 11) } },
  ]
}
