import { supabase } from '@/lib/supabase';

/**
 * Comissão do profissional (migração 0023): a taxa de hoje de cada serviço e os avisos de mudança.
 * Tudo é decidido no banco; o app só mostra.
 */
export interface ServiceCommission {
  serviceId: string;
  price: number;
  ruleName: string;
  ruleKind: 'regra' | 'campanha' | 'beneficio' | null;
  percent: number;
  maxAmount: number | null;
  endsAt: string | null;
}

export interface CommissionNotice {
  id: string;
  kind: 'aumento' | 'reducao';
  oldPercent: number;
  newPercent: number;
  oldCap: number | null;
  newCap: number | null;
  services: number;
  totalServices: number;
  effectiveAt: string;
  endsAt: string | null;
  createdAt: string;
}

const num = (v: unknown) => (v == null ? null : Number(v));

export async function getMyCommission(): Promise<ServiceCommission[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('my_commission');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    serviceId: String(r.service_id),
    price: Number(r.price ?? 0),
    ruleName: String(r.rule_name ?? 'Sem regra cadastrada'),
    ruleKind: r.rule_kind === 'campanha' || r.rule_kind === 'regra' || r.rule_kind === 'beneficio' ? r.rule_kind : null,
    percent: Number(r.percent ?? 0),
    maxAmount: num(r.max_amount),
    endsAt: (r.ends_at as string | null) ?? null,
  }));
}

/** Avisos em vigor (os substituídos por uma mudança posterior ficam de fora). */
export async function getCommissionNotices(): Promise<CommissionNotice[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('commission_notices')
    .select('id, kind, old_percent, new_percent, old_cap, new_cap, services, total_services, effective_at, ends_at, created_at')
    .is('superseded_at', null)
    .order('effective_at', { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    kind: r.kind === 'aumento' ? 'aumento' : 'reducao',
    oldPercent: Number(r.old_percent),
    newPercent: Number(r.new_percent),
    oldCap: num(r.old_cap),
    newCap: num(r.new_cap),
    services: Number(r.services ?? 1),
    totalServices: Number(r.total_services ?? 1),
    effectiveAt: String(r.effective_at),
    endsAt: (r.ends_at as string | null) ?? null,
    createdAt: String(r.created_at),
  }));
}

export async function getNoticeDays(): Promise<number> {
  if (!supabase) return 30;
  const { data, error } = await supabase.rpc('commission_notice_days');
  if (error) return 30;
  return Number(data ?? 30);
}

export const formatPercent = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** Comissão em reais sobre um preço, respeitando o teto. */
export const commissionOn = (price: number, percent: number, cap: number | null) => {
  const v = Math.round(price * percent) / 100;
  return cap == null ? v : Math.min(v, cap);
};
