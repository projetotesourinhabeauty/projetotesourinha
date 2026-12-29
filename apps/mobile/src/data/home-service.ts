import { appConfig } from './app-config';
import { isPet, services } from './catalog';
import { petFrom } from './pets';
import type { Booking, BookingPlace, Professional, Service } from './types';
import { formatDuration, formatPrice } from '@/lib/format';
import { friendlyError, supabase } from '@/lib/supabase';

/** Atendimento a domicílio no app do cliente (migração 0026). Raio, taxa e preço são decididos no banco. */

export interface Address {
  id: string;
  label: string;
  cep: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  reference?: string;
}

export interface HomeQuote {
  available: boolean;
  distanceKm: number;
  fee: number;
  travelMin: number;
}

/** Onde este profissional faz o serviço agora. Vazio: só a domicílio, com o domicílio desligado. */
export function servicePlaces(pro: Professional, serviceId: string): BookingPlace[] {
  const place = pro.offers?.[serviceId]?.place ?? 'local';
  const out: BookingPlace[] = [];
  if (place !== 'domicilio') out.push('local');
  if (place !== 'local' && pro.homeService) out.push('domicilio');
  if (place !== 'domicilio' && pro.homeService && pro.offers?.[serviceId]?.pickup) out.push('leva_traz');
  return out;
}

/** Serviços deste profissional que dá para reservar agora (com prive, só os da área Privé). */
export const bookableServices = (pro: Professional, prive = false) =>
  services.filter(
    (s) =>
      pro.serviceIds.includes(s.id) &&
      servicePlaces(pro, s.id).length > 0 &&
      (isPet(s) ? !prive && appConfig.petArea === 'ligada' : !prive || pro.offers?.[s.id]?.privePrice != null),
  );

/** Onde é o atendimento, para os cartões. */
export const placeText = (b: Booking, pro: Professional) =>
  b.place === 'domicilio' ? `Na sua casa, ${b.homeArea}` : b.place === 'leva_traz' ? `Leva e traz, ${b.homeArea}` : pro.neighborhood;

export const priceFor = (pro: Professional, s: Service, prive = false) =>
  (prive ? pro.offers?.[s.id]?.privePrice : undefined) ?? pro.offers?.[s.id]?.price ?? s.priceFrom;
export const durationFor = (pro: Professional, s: Service) => pro.offers?.[s.id]?.durationMin ?? s.durationMin;

/** "1h · R$ 90,00": o preço do profissional; na demonstração, o do catálogo. */
export const offerText = (pro: Professional, s: Service, prive = false) =>
  isPet(s) ? `A partir de ${formatPrice(petFrom(pro, s))} · por porte e pelagem` : `${formatDuration(durationFor(pro, s))} · ${pro.offers ? '' : 'a partir de '}${formatPrice(priceFor(pro, s, prive))}`;

export const addressLine = (a: Omit<Address, 'id' | 'label'>) =>
  [`${a.street}, ${a.number}`, a.complement, a.neighborhood, `${a.city}/${a.state}`].filter(Boolean).join(' · ');

export async function listAddresses(): Promise<Address[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('client_addresses')
    .select('id, label, cep, street, number, complement, neighborhood, city, state, reference')
    .order('created_at', { ascending: false });
  if (error) throw new Error(friendlyError(error));
  return (data ?? []).map((r) => ({ ...r, complement: r.complement ?? undefined, reference: r.reference ?? undefined }));
}

export async function saveAddress(a: Omit<Address, 'id' | 'city' | 'state'>): Promise<void> {
  if (!supabase) throw new Error('Disponível só na versão conectada ao servidor.');
  const { error } = await supabase.rpc('save_my_address', {
    p_label: a.label,
    p_cep: a.cep,
    p_street: a.street,
    p_number: a.number,
    p_complement: a.complement ?? null,
    p_neighborhood: a.neighborhood,
    p_reference: a.reference ?? null,
  });
  if (error) throw new Error(friendlyError(error));
}

export async function deleteAddress(id: string): Promise<void> {
  const { error } = await supabase!.from('client_addresses').delete().eq('id', id);
  if (error) throw new Error(friendlyError(error));
}

export async function getHomeQuote(professionalId: string, addressId: string): Promise<HomeQuote> {
  const { data, error } = await supabase!.rpc('home_service_quote', { p_professional: professionalId, p_address: addressId });
  if (error) throw new Error(friendlyError(error));
  const r = data?.[0];
  if (!r) throw new Error('Este profissional não está atendendo a domicílio agora.');
  return { available: r.available, distanceKm: r.distance_km, fee: Number(r.fee), travelMin: r.travel_min };
}
