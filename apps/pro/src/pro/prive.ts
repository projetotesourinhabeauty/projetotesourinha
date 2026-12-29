import { friendlyError, supabase } from '@/lib/supabase';

/** "Meu caminho para o Privé" (migração 0028): critérios, candidatura, comissão e horários reservados. */
export interface PrivePath {
  area: 'ligada' | 'em_breve' | 'desligada';
  prive: boolean;
  /** Abaixo dos critérios: data em que perde o selo se não recuperar. */
  belowUntil?: string;
  rating: number;
  reviews: number;
  done: number;
  cancelPercent: number;
  meets: boolean;
  minRating: number;
  minDone: number;
  maxCancel: number;
  application?: { status: 'pendente' | 'aprovada' | 'recusada'; note?: string };
  nda: string;
  ndaVersion: number;
  rules: { percent: number; cap?: number; startsAt?: string; endsAt?: string }[];
}
export interface ReservedHour {
  id: string;
  weekday: number;
  start: string;
  end: string;
}

const db = () => {
  if (!supabase) throw new Error('Disponível só na versão conectada ao servidor.');
  return supabase;
};
const check = (error: { message: string } | null) => {
  if (error) throw new Error(friendlyError(error));
};

export async function getPrivePath(): Promise<PrivePath> {
  const { data: d, error } = await db().rpc('my_prive_path');
  check(error);
  return {
    area: d.area, prive: d.prive, belowUntil: d.below_until ?? undefined,
    rating: Number(d.rating), reviews: d.reviews, done: d.done, cancelPercent: Number(d.cancel_percent), meets: d.meets,
    minRating: Number(d.min_rating), minDone: d.min_done, maxCancel: Number(d.max_cancel),
    application: d.application ? { status: d.application.status, note: d.application.note ?? undefined } : undefined,
    nda: d.nda, ndaVersion: d.nda_version,
    rules: (d.rules ?? []).map((r: Record<string, any>) => ({ percent: Number(r.percent), cap: r.cap == null ? undefined : Number(r.cap), startsAt: r.starts_at ?? undefined, endsAt: r.ends_at ?? undefined })),
  };
}
export async function applyPrive(message: string, portfolio: string, ndaVersion: number): Promise<void> {
  const { error } = await db().rpc('apply_prive', { p_message: message, p_portfolio: portfolio, p_nda_version: ndaVersion });
  check(error);
}

async function myProId(): Promise<string> {
  const { data, error } = await db().rpc('my_professional_id');
  check(error);
  if (!data) throw new Error('Entre com sua conta de profissional.');
  return data;
}
export async function listReserved(): Promise<ReservedHour[]> {
  const { data, error } = await db().from('prive_hours').select('*').eq('professional_id', await myProId()).order('weekday').order('start_time');
  check(error);
  return (data ?? []).map((r) => ({ id: r.id, weekday: r.weekday, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) }));
}
export async function addReserved(h: Omit<ReservedHour, 'id'>): Promise<void> {
  const { error } = await db().from('prive_hours').insert({ professional_id: await myProId(), weekday: h.weekday, start_time: h.start, end_time: h.end });
  if (error?.code === '23505') throw new Error('Você já reservou uma faixa que começa nesse horário.');
  check(error);
}
export async function removeReserved(id: string): Promise<void> {
  const { error } = await db().from('prive_hours').delete().eq('id', id);
  check(error);
}
