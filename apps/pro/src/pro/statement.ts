import { supabase } from '@/lib/supabase';

/**
 * Extrato do parceiro (migração 0022): calculado no banco, com os números informados pelo
 * Mercado Pago (comissão retida, taxa do Pix ou cartão, líquido e data do repasse).
 */
export interface StatementLine {
  bookingId: string;
  startsAt: string;
  status: 'concluido' | 'cancelado' | 'nao_compareceu' | string;
  serviceId: string;
  paymentMethod: 'local' | 'mercadopago';
  paymentPlan: 'sinal' | 'total' | null;
  gross: number;
  paidApp: number;
  paidLocal: number;
  refunded: number;
  commission: number;
  commissionLocal: number;
  fee: number;
  net: number;
  releaseAt: string | null;
  releaseStatus: 'liberado' | 'a_liberar' | 'aguardando' | 'devolvido' | null;
  estimated: boolean;
}

export interface StatementTotals {
  count: number;
  gross: number;
  paidApp: number;
  paidLocal: number;
  refunded: number;
  commission: number;
  commissionLocal: number;
  fee: number;
  net: number;
  toRelease: number;
  estimated: boolean;
}

const n = (v: unknown) => Number(v ?? 0);

export async function getStatement(from: Date, to: Date): Promise<StatementLine[]> {
  if (!supabase) return [];
  const { data: pro, error: e1 } = await supabase.rpc('my_professional_id');
  if (e1) throw new Error(e1.message);
  if (!pro) return [];
  const { data, error } = await supabase.rpc('partner_statement', { p_professional: pro, p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    bookingId: String(r.booking_id),
    startsAt: String(r.starts_at),
    status: String(r.status),
    serviceId: String(r.service_id),
    paymentMethod: r.payment_method === 'mercadopago' ? 'mercadopago' : 'local',
    paymentPlan: r.payment_plan === 'sinal' || r.payment_plan === 'total' ? r.payment_plan : null,
    gross: n(r.bruto),
    paidApp: n(r.pago_app),
    paidLocal: n(r.pago_local),
    refunded: n(r.devolvido),
    commission: n(r.comissao),
    commissionLocal: n(r.comissao_local),
    fee: n(r.taxa),
    net: n(r.liquido_app),
    releaseAt: (r.repasse_em as string | null) ?? null,
    releaseStatus: (r.repasse_status as StatementLine['releaseStatus']) ?? null,
    estimated: !!r.estimado,
  }));
}

export function totals(lines: StatementLine[]): StatementTotals {
  const sum = (k: keyof StatementLine) => Math.round(lines.reduce((s, l) => s + (l[k] as number), 0) * 100) / 100;
  return {
    count: lines.length,
    gross: sum('gross'),
    paidApp: sum('paidApp'),
    paidLocal: sum('paidLocal'),
    refunded: sum('refunded'),
    commission: sum('commission'),
    commissionLocal: sum('commissionLocal'),
    fee: sum('fee'),
    net: sum('net'),
    toRelease: Math.round(lines.filter((l) => l.releaseStatus === 'a_liberar' || l.releaseStatus === 'aguardando').reduce((s, l) => s + l.net, 0) * 100) / 100,
    estimated: lines.some((l) => l.estimated),
  };
}
