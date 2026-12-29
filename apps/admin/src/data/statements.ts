import { demoLines, demoTotals } from './demo/finance'
import { supabase } from './supabase'

/**
 * Repasses (migração 0022): extrato dos parceiros calculado no banco, com comissão retida, taxa do
 * Pix ou cartão, líquido e data do repasse informados pelo Mercado Pago.
 */
export interface PartnerTotals {
  professionalId: string
  count: number
  gross: number
  paidApp: number
  paidLocal: number
  refunded: number
  commission: number
  commissionLocal: number
  fee: number
  net: number
  toRelease: number
  estimated: boolean
}

export interface PartnerLine {
  bookingId: string
  startsAt: string
  status: string
  serviceId: string
  userId: string | null
  paymentMethod: string
  paymentPlan: string | null
  gross: number
  paidApp: number
  paidLocal: number
  refunded: number
  commission: number
  commissionLocal: number
  fee: number
  net: number
  releaseAt: string | null
  releaseStatus: string | null
  estimated: boolean
}

type Row = Record<string, any>
const n = (v: unknown) => Number(v ?? 0)

/** Mês "AAAA-MM" → intervalo [início, fim) no horário de Brasília. */
export const monthRange = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  const iso = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}-01T00:00:00-03:00`
  return { from: iso(y, m), to: m === 12 ? iso(y + 1, 1) : iso(y, m + 1) }
}

export async function listPartnerTotals(month: string): Promise<PartnerTotals[]> {
  if (!supabase) return demoTotals(month)
  const { from, to } = monthRange(month)
  const { data, error } = await supabase.rpc('admin_partner_statements', { p_from: from, p_to: to })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Row[])
    .map((r) => ({
      professionalId: r.professional_id,
      count: n(r.atendimentos),
      gross: n(r.bruto),
      paidApp: n(r.pago_app),
      paidLocal: n(r.pago_local),
      refunded: n(r.devolvido),
      commission: n(r.comissao),
      commissionLocal: n(r.comissao_local),
      fee: n(r.taxa),
      net: n(r.liquido_app),
      toRelease: n(r.a_liberar),
      estimated: !!r.estimado,
    }))
    .sort((a, b) => b.gross - a.gross)
}

export async function listPartnerLines(professionalId: string, month: string): Promise<PartnerLine[]> {
  if (!supabase) return demoLines(month, professionalId)
  const { from, to } = monthRange(month)
  const { data, error } = await supabase.rpc('partner_statement', { p_professional: professionalId, p_from: from, p_to: to })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Row[]).map((r) => ({
    bookingId: r.booking_id,
    startsAt: r.starts_at,
    status: r.status,
    serviceId: r.service_id,
    userId: r.user_id,
    paymentMethod: r.payment_method,
    paymentPlan: r.payment_plan,
    gross: n(r.bruto),
    paidApp: n(r.pago_app),
    paidLocal: n(r.pago_local),
    refunded: n(r.devolvido),
    commission: n(r.comissao),
    commissionLocal: n(r.comissao_local),
    fee: n(r.taxa),
    net: n(r.liquido_app),
    releaseAt: r.repasse_em,
    releaseStatus: r.repasse_status,
    estimated: !!r.estimado,
  }))
}

/** Baixa uma planilha CSV (abre no Excel com ; e vírgula decimal). */
export function downloadCsv(name: string, header: string[], rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = typeof v === 'number' ? v.toFixed(2).replace('.', ',') : v
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const text = '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
