import { friendlyError, supabase } from '@/lib/supabase';

/** Atendimento a domicílio do profissional logado (migração 0026). */
export interface HomeServiceSettings {
  enabled: boolean;
  cep: string;
  /** Bairro e cidade do ponto de partida; o cliente não vê. */
  area: string;
  radiusKm: number;
  feeMode: 'fixa' | 'km';
  fee: number;
  travelMin: number;
}

export const HOME_DEFAULTS: HomeServiceSettings = { enabled: false, cep: '', area: '', radiusKm: 10, feeMode: 'fixa', fee: 0, travelMin: 30 };

export async function getHomeService(): Promise<HomeServiceSettings> {
  if (!supabase) return HOME_DEFAULTS;
  const { data: id, error: e0 } = await supabase.rpc('my_professional_id');
  if (e0 || !id) throw new Error(e0 ? friendlyError(e0) : 'Entre com sua conta de profissional.');
  const [pro, cfg] = await Promise.all([
    supabase.from('professionals').select('home_service').eq('id', id).maybeSingle(),
    supabase.from('home_service_settings').select('cep, area, radius_km, fee_mode, fee, travel_min').eq('professional_id', id).maybeSingle(),
  ]);
  const error = pro.error ?? cfg.error;
  if (error) throw new Error(friendlyError(error));
  const c = cfg.data;
  if (!c) return HOME_DEFAULTS;
  return {
    enabled: !!pro.data?.home_service,
    cep: c.cep,
    area: c.area,
    radiusKm: c.radius_km,
    feeMode: c.fee_mode,
    fee: Number(c.fee),
    travelMin: c.travel_min,
  };
}

/** A comissão vale também sobre a taxa de deslocamento? Decisão do admin; null quando não deu para consultar. */
export async function getCommissionOnTravel(): Promise<boolean | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('commission_on_travel');
  return error ? null : !!data;
}

export async function saveHomeService(s: HomeServiceSettings): Promise<void> {
  if (!supabase) throw new Error('Disponível só na versão conectada ao servidor.');
  const { error } = await supabase.rpc('save_home_service', {
    p_enabled: s.enabled,
    p_cep: s.cep,
    p_radius_km: s.radiusKm,
    p_fee_mode: s.feeMode,
    p_fee: s.fee,
    p_travel_min: s.travelMin,
  });
  if (error) throw new Error(friendlyError(error));
}
