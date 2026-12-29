import type { BookingPet, BookingPlace, PetCoat, PetRate, PetSize, PetSpecies, PetStage, Professional, Service } from './types';
import { friendlyError, supabase } from '@/lib/supabase';

/**
 * Pet Show (migração 0027), usado pelo app do cliente e pelo Pro.
 * Preço, duração, vacinas e etapas são conferidos no banco; aqui só mostramos a mesma conta.
 */

export const SPECIES: { id: PetSpecies; label: string }[] = [
  { id: 'cao', label: 'Cão' },
  { id: 'gato', label: 'Gato' },
];
export const SIZES: { id: PetSize; label: string; hint: string }[] = [
  { id: 'P', label: 'Pequeno', hint: 'até 10 kg' },
  { id: 'M', label: 'Médio', hint: '10 a 20 kg' },
  { id: 'G', label: 'Grande', hint: '20 a 40 kg' },
  { id: 'GG', label: 'Gigante', hint: 'mais de 40 kg' },
];
export const COATS: { id: PetCoat; label: string }[] = [
  { id: 'curta', label: 'Curta' },
  { id: 'media', label: 'Média' },
  { id: 'longa', label: 'Longa' },
];
export const TEMPERAMENTS: { id: BookingPet['temperament']; label: string }[] = [
  { id: 'docil', label: 'Dócil' },
  { id: 'ansioso', label: 'Ansioso' },
  { id: 'reativo', label: 'Reativo (pode morder)' },
];
export const VACCINES = [
  { id: 'raiva', label: 'Raiva' },
  { id: 'multipla', label: 'Múltipla (V8, V10, V4)' },
  { id: 'gripe', label: 'Gripe canina' },
  { id: 'giardia', label: 'Giárdia' },
  { id: 'outra', label: 'Outra' },
] as const;
export type VaccineKind = (typeof VACCINES)[number]['id'];

const labelOf = <T extends string>(list: readonly { id: T; label: string }[], id: T) => list.find((x) => x.id === id)?.label ?? id;
export const vaccineLabel = (v: { kind: VaccineKind; name?: string }) => (v.kind === 'outra' && v.name ? v.name : labelOf(VACCINES, v.kind));
/** "Pequeno · pelagem longa" */
export const petBuild = (size: PetSize, coat: PetCoat) => `${labelOf(SIZES, size)} · pelagem ${labelOf(COATS, coat).toLowerCase()}`;
export const petSummary = (p: { species: PetSpecies; breed?: string; size: PetSize; coat: PetCoat }) =>
  `${p.breed || labelOf(SPECIES, p.species)} · ${petBuild(p.size, p.coat)}`;
export const petNames = (pets: { name: string }[]) =>
  pets.length > 1 ? `${pets.slice(0, -1).map((p) => p.name).join(', ')} e ${pets[pets.length - 1]!.name}` : pets[0]?.name ?? '';

export function petAge(birthDate?: string): string | null {
  if (!birthDate) return null;
  const months = Math.floor((Date.now() - Date.parse(birthDate)) / (30.44 * 86400_000));
  if (months < 0) return null;
  if (months < 24) return `${months} ${months === 1 ? 'mês' : 'meses'}`;
  return `${Math.floor(months / 12)} anos`;
}

/* ------------------------------ Fichas ------------------------------ */

export interface PetVaccine {
  id: string;
  kind: VaccineKind;
  name?: string;
  expiresOn: string; // YYYY-MM-DD
  photoPath?: string;
}

export interface Pet {
  id: string;
  name: string;
  species: PetSpecies;
  breed?: string;
  size: PetSize;
  coat: PetCoat;
  birthDate?: string;
  weightKg?: number;
  temperament: BookingPet['temperament'];
  allergies?: string;
  notes?: string;
  vetName?: string;
  vetPhone?: string;
  photoUrl?: string;
  /** Lembrete de banho a cada N dias; vazio: sem lembrete. */
  bathEveryDays?: number;
  vaccines: PetVaccine[];
}

type Row = Record<string, any>;
const check = (error: { message: string } | null) => {
  if (error) throw new Error(friendlyError(error));
};
const db = () => {
  if (!supabase) throw new Error('Disponível só na versão conectada ao servidor.');
  return supabase;
};

const toVaccine = (r: Row): PetVaccine => ({
  id: r.id, kind: r.kind, name: r.name ?? undefined, expiresOn: r.expires_on, photoPath: r.photo_path ?? undefined,
});

const toPet = (r: Row): Pet => ({
  id: r.id,
  name: r.name,
  species: r.species,
  breed: r.breed ?? undefined,
  size: r.size,
  coat: r.coat,
  birthDate: r.birth_date ?? undefined,
  weightKg: r.weight_kg == null ? undefined : Number(r.weight_kg),
  temperament: r.temperament,
  allergies: r.allergies ?? undefined,
  notes: r.notes ?? undefined,
  vetName: r.vet_name ?? undefined,
  vetPhone: r.vet_phone ?? undefined,
  photoUrl: r.photo_url ?? undefined,
  bathEveryDays: r.bath_every_days ?? undefined,
  vaccines: (r.pet_vaccines ?? []).map(toVaccine).sort((a: PetVaccine, b: PetVaccine) => b.expiresOn.localeCompare(a.expiresOn)),
});

export async function listPets(): Promise<Pet[]> {
  if (!supabase) return [];
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return [];
  // O filtro por dono é para o admin, que enxerga todos os pets.
  const { data, error } = await supabase.from('pets').select('*, pet_vaccines(*)').eq('user_id', s.session.user.id).order('created_at');
  check(error);
  return (data ?? []).map(toPet);
}

export async function getPet(id: string): Promise<Pet | null> {
  const { data, error } = await db().from('pets').select('*, pet_vaccines(*)').eq('id', id).maybeSingle();
  check(error);
  return data ? toPet(data) : null;
}

/** Cria ou atualiza a ficha e devolve o id. */
export async function savePet(p: Omit<Pet, 'id' | 'vaccines'>, id?: string): Promise<string> {
  const row = {
    name: p.name.trim(), species: p.species, breed: p.breed?.trim() || null, size: p.size, coat: p.coat,
    birth_date: p.birthDate || null, weight_kg: p.weightKg ?? null, temperament: p.temperament,
    allergies: p.allergies?.trim() || null, notes: p.notes?.trim() || null,
    vet_name: p.vetName?.trim() || null, vet_phone: p.vetPhone?.trim() || null,
    photo_url: p.photoUrl ?? null, bath_every_days: p.bathEveryDays ?? null,
  };
  if (id) {
    const { error } = await db().from('pets').update(row).eq('id', id);
    check(error);
    return id;
  }
  const { data, error } = await db().from('pets').insert({ ...row, user_id: await myId() }).select('id').single();
  check(error);
  return data!.id;
}

export async function deletePet(id: string): Promise<void> {
  const { error } = await db().from('pets').delete().eq('id', id);
  check(error);
}

export async function addVaccine(petId: string, v: Omit<PetVaccine, 'id'>): Promise<void> {
  const { error } = await db().from('pet_vaccines').insert({
    pet_id: petId, kind: v.kind, name: v.name?.trim() || null, expires_on: v.expiresOn, photo_path: v.photoPath ?? null,
  });
  check(error);
}

export async function deleteVaccine(v: PetVaccine): Promise<void> {
  const { error } = await db().from('pet_vaccines').delete().eq('id', v.id);
  check(error);
  if (v.photoPath) await db().storage.from('pets').remove([v.photoPath]);
}

/** Vacinas dos pets de um atendimento (o profissional só vê as dos pets marcados com ele). */
export async function vaccinesOf(petIds: string[]): Promise<Record<string, PetVaccine[]>> {
  const out: Record<string, PetVaccine[]> = {};
  if (!supabase || !petIds.length) return out;
  const { data, error } = await supabase.from('pet_vaccines').select('*').in('pet_id', petIds).order('expires_on', { ascending: false });
  check(error);
  for (const r of data ?? []) (out[r.pet_id] ??= []).push(toVaccine(r));
  return out;
}

/** Raiva e múltipla válidas no dia (mesma regra do banco). */
export const vaccinesOk = (vaccines: PetVaccine[], day: string) =>
  (['raiva', 'multipla'] as const).every((k) => vaccines.some((v) => v.kind === k && v.expiresOn >= day));

/* ------------------------------ Fotos ------------------------------ */

const myId = async () => {
  const { data } = await db().auth.getSession();
  if (!data.session) throw new Error('Entre na sua conta.');
  return data.session.user.id;
};
const extOf = (mime: string) => (mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg');

async function upload(bucket: 'fotos' | 'pets', name: string, uri: string, mime: string) {
  const path = `${await myId()}/${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${extOf(mime)}`;
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await db().storage.from(bucket).upload(path, body, { contentType: mime, upsert: false });
  check(error);
  return path;
}

/** Foto do pet: pública, como a foto de perfil. */
export async function uploadPetPhoto(uri: string, mime = 'image/jpeg') {
  const path = await upload('fotos', 'pet', uri, mime);
  return db().storage.from('fotos').getPublicUrl(path).data.publicUrl;
}
/** Carteira de vacinação e fotos do boletim: bucket privado, abertas por link temporário. */
export const uploadPrivate = (uri: string, mime = 'image/jpeg') => upload('pets', 'foto', uri, mime);

export async function signedUrls(paths: string[]): Promise<string[]> {
  if (!supabase || !paths.length) return [];
  const { data, error } = await supabase.storage.from('pets').createSignedUrls(paths, 60 * 60);
  check(error);
  return (data ?? []).map((d) => d.signedUrl ?? ''); // na mesma ordem dos arquivos
}

/* ------------------------------ Preço ------------------------------ */

/** Preço e tempo deste pet com este profissional; null: porte ou espécie não atendidos. */
export function petQuote(pro: Pick<Professional, 'offers'>, s: Service, p: { species: PetSpecies; size: PetSize; coat: PetCoat }): PetRate | null {
  const offer = pro.offers?.[s.id];
  const t = offer?.petTable;
  if (!t) return { price: offer?.price ?? s.priceFrom, min: offer?.durationMin ?? s.durationMin };
  const base = t.sizes[p.size];
  if (!base || !t.species.includes(p.species)) return null;
  const extra = p.coat === 'curta' ? undefined : t.coats?.[p.coat];
  return { price: base.price + (extra?.price ?? 0), min: base.min + (extra?.min ?? 0) };
}

/** Menor preço da tabela, para "a partir de". */
export function petFrom(pro: Pick<Professional, 'offers'>, s: Service): number {
  const sizes = Object.values(pro.offers?.[s.id]?.petTable?.sizes ?? {});
  return sizes.length ? Math.min(...sizes.map((x) => x.price)) : pro.offers?.[s.id]?.price ?? s.priceFrom;
}

/* ------------------------------ Termo e atendimento ------------------------------ */

export async function termAccepted(version: number): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.from('pet_term_acceptances').select('version').eq('version', version).eq('user_id', await myId()).maybeSingle();
  return !!data;
}
export async function acceptPetTerm(version: number): Promise<void> {
  const { error } = await db().rpc('accept_pet_term', { p_version: version });
  check(error);
}

export const STAGES: Record<BookingPlace, PetStage[]> = {
  local: ['recebido', 'em_atendimento', 'pronto'],
  domicilio: ['a_caminho', 'em_atendimento', 'pronto'],
  leva_traz: ['a_caminho', 'recebido', 'em_atendimento', 'pronto', 'entregando', 'entregue'],
};
export const STAGE_LABEL: Record<PetStage, string> = {
  a_caminho: 'A caminho',
  recebido: 'Recebido',
  em_atendimento: 'Em atendimento',
  pronto: 'Pronto',
  entregando: 'Voltando para casa',
  entregue: 'Entregue',
};

export async function setPetStage(bookingId: string, stage: PetStage): Promise<void> {
  const { error } = await db().rpc('set_pet_stage', { p_booking: bookingId, p_stage: stage });
  check(error);
}
/** 'aceita': o preço não mudou; 'pendente': o tutor precisa aprovar. */
export async function proposePetSize(bookingId: string, petId: string, size: PetSize, coat: PetCoat): Promise<'aceita' | 'pendente'> {
  const { data, error } = await db().rpc('propose_pet_size', { p_booking: bookingId, p_pet: petId, p_size: size, p_coat: coat });
  check(error);
  return data;
}
export async function answerPetSize(bookingId: string, petId: string, accept: boolean): Promise<void> {
  const { error } = await db().rpc('answer_pet_size', { p_booking: bookingId, p_pet: petId, p_accept: accept });
  check(error);
}

/* ------------------------------ Boletim ------------------------------ */

export interface PetReport {
  bookingId: string;
  petId: string;
  petName: string;
  skin: 'normal' | 'atencao';
  fleas: boolean;
  knots: boolean;
  behavior: 'tranquilo' | 'agitado' | 'dificil';
  notes?: string;
  photos: string[];
  /** Data do atendimento (ISO). */
  startsAt?: string;
  professionalId?: string;
  serviceId?: string;
}
export const BEHAVIORS: { id: PetReport['behavior']; label: string }[] = [
  { id: 'tranquilo', label: 'Tranquilo' },
  { id: 'agitado', label: 'Agitado' },
  { id: 'dificil', label: 'Difícil' },
];

/** Boletins de um atendimento ou o histórico de um pet, do mais novo para o mais antigo. */
export async function loadReports(by: { bookingId: string } | { petId: string }): Promise<PetReport[]> {
  const q = db().from('pet_reports').select('*, booking_pets!inner(name, bookings!inner(starts_at, professional_id, service_id))');
  const { data, error } = await ('bookingId' in by ? q.eq('booking_id', by.bookingId) : q.eq('pet_id', by.petId));
  check(error);
  return (data ?? [])
    .map((r: Row): PetReport => ({
      bookingId: r.booking_id,
      petId: r.pet_id,
      petName: r.booking_pets.name,
      skin: r.skin,
      fleas: r.fleas,
      knots: r.knots,
      behavior: r.behavior,
      notes: r.notes ?? undefined,
      photos: r.photos ?? [],
      startsAt: r.booking_pets.bookings.starts_at,
      professionalId: r.booking_pets.bookings.professional_id,
      serviceId: r.booking_pets.bookings.service_id,
    }))
    .sort((a, b) => (b.startsAt ?? '').localeCompare(a.startsAt ?? ''));
}

export async function savePetReport(r: Omit<PetReport, 'petName' | 'startsAt' | 'professionalId' | 'serviceId'>): Promise<void> {
  const { error } = await db().rpc('save_pet_report', {
    p_booking: r.bookingId, p_pet: r.petId, p_skin: r.skin, p_fleas: r.fleas, p_knots: r.knots,
    p_behavior: r.behavior, p_notes: r.notes ?? null, p_photos: r.photos,
  });
  check(error);
}

/** "25/12/2026" <-> "2026-12-25". Devolve null quando a data não existe. */
export function parseBrDate(text: string): string | null {
  const m = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
export const toBrDate = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
/** Coloca as barras enquanto a pessoa digita. */
export const maskDate = (t: string) => {
  const d = t.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
};
