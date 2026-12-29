import type {
  Booking, BookingPet, BookingStatus, Course, CourseLevel, IconName, Job, JobType, Professional, Resume, Review, Service, ServiceOffer, UserProfile,
} from './types';

/** Conversões entre as linhas do Supabase (snake_case) e os tipos do app. Funções puras, fáceis de testar. */

const PALETTE = ['#FF8A3D', '#3A3A3C', '#E5560A', '#1C1C1E', '#FF6A13', '#5B5B60', '#C2410C'];

export function colorFor(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

type Row = Record<string, any>;

const num = (v: unknown) => (v == null ? undefined : Number(v));

export const toService = (r: Row): Service => ({
  id: r.id,
  slug: r.slug ?? undefined,
  categoryId: r.category_id,
  name: r.name,
  description: r.description ?? '',
  durationMin: r.duration_min,
  priceFrom: Number(r.price_from),
  icon: (r.icon ?? 'sparkles-outline') as IconName,
});

export const toReview = (r: Row): Review => ({
  id: r.id,
  author: r.author_name ?? 'Cliente',
  rating: Number(r.rating),
  comment: r.comment ?? '',
  date: String(r.created_at).slice(0, 10),
});

/** "09:00:00" -> "09:00" */
const hhmm = (t: string) => t.slice(0, 5);

/** Gera os horários de início (HH:mm) de uma faixa de atendimento. */
export function slotsBetween(start: string, end: string, slotMinutes: number): string[] {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const out: string[] = [];
  for (let m = toMin(start); m + slotMinutes <= toMin(end); m += slotMinutes) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return out;
}

export const toOffer = (r: Row): ServiceOffer => ({
  price: num(r.price),
  durationMin: num(r.duration_min),
  place: r.place ?? 'local',
  petTable: r.pet_table ?? undefined,
  pickup: !!r.pickup || undefined,
  privePrice: num(r.prive_price),
});

export function toProfessional(
  r: Row,
  opts: { serviceIds: string[]; hours: Row[]; reviews: Row[]; offers?: Row[]; priveHours?: Row[] },
): Professional {
  const byDay: Record<number, string[]> = {};
  for (const h of opts.hours) {
    const list = slotsBetween(hhmm(h.start_time), hhmm(h.end_time), h.slot_minutes ?? r.slot_minutes ?? 60);
    byDay[h.weekday] = [...(byDay[h.weekday] ?? []), ...list].sort();
  }
  const all = [...new Set(Object.values(byDay).flat())].sort();
  return {
    id: r.id,
    slug: r.slug ?? undefined,
    name: r.name,
    role: r.role,
    categoryIds: r.category_ids ?? [],
    serviceIds: opts.serviceIds,
    rating: Number(r.rating),
    reviewsCount: r.reviews_count,
    distanceKm: 0,
    neighborhood: r.neighborhood ?? '',
    bio: r.bio ?? '',
    yearsExperience: r.years_experience ?? 0,
    tesourinhaAlumni: !!r.tesourinha_alumni,
    avatarColor: colorFor(r.name),
    imageUrl: r.avatar_url ?? undefined,
    workingHours: all,
    hoursByWeekday: byDay,
    reviews: opts.reviews.map(toReview).sort((a, b) => b.date.localeCompare(a.date)),
    offers: opts.offers && Object.fromEntries(opts.offers.map((o) => [o.service_id, toOffer(o)])),
    homeService: !!r.home_service,
    prive: !!r.prive,
    priveHours: (opts.priveHours ?? []).map((h) => ({ weekday: h.weekday, start: hhmm(h.start_time), end: hhmm(h.end_time) })),
    petVaccinesRequired: !!r.pet_vaccines_required,
  };
}

export const toCourse = (r: Row, taken = 0): Course => ({
  id: r.id,
  slug: r.slug ?? undefined,
  title: r.title,
  subtitle: r.subtitle ?? '',
  categoryId: r.area,
  level: (r.level ?? 'Iniciante') as CourseLevel,
  durationHours: r.duration_hours,
  modality: r.modality,
  startDate: r.start_date ?? '',
  seats: r.seats,
  seatsTaken: taken,
  icon: (r.icon ?? 'school-outline') as IconName,
  description: r.description ?? '',
  modules: r.modules ?? [],
  certificate: !!r.certificate,
  coverUrl: r.cover_url ?? undefined,
});

export const toJob = (r: Row): Job => ({
  id: r.id,
  slug: r.slug ?? undefined,
  title: r.title,
  company: r.company,
  location: r.location ?? '',
  type: r.job_type as JobType,
  salary: r.salary ?? undefined,
  postedAt: String(r.created_at).slice(0, 10),
  icon: (r.icon ?? 'briefcase-outline') as IconName,
  description: r.description ?? '',
  requirements: r.requirements ?? [],
  benefits: r.benefits ?? [],
});

export const toProfile = (r: Row, email: string): UserProfile => ({
  name: r.full_name,
  email,
  phone: r.phone ?? '',
  city: r.city ?? '',
});

export const toResume = (r: Row): Resume => ({
  fullName: r.full_name,
  phone: r.phone,
  email: r.email ?? '',
  city: r.city ?? '',
  role: r.role ?? '',
  experience: r.experience ?? '',
  about: r.about ?? '',
});

export const fromResume = (r: Resume, userId: string) => ({
  user_id: userId,
  full_name: r.fullName,
  phone: r.phone,
  email: r.email,
  city: r.city,
  role: r.role,
  experience: r.experience,
  about: r.about,
  updated_at: new Date().toISOString(),
});

/** Fuso do Brasil (sem horário de verão desde 2019): o horário local do salão é UTC-3. */
const BR_OFFSET = '-03:00';

/** "2026-12-01" + "14:00" -> ISO UTC */
export const toStartsAt = (date: string, time: string) => new Date(`${date}T${time}:00${BR_OFFSET}`).toISOString();

/** ISO UTC -> { date, time } no horário de Brasília */
export function fromStartsAt(iso: string): { date: string; time: string } {
  const d = new Date(new Date(iso).getTime() - 3 * 3600_000);
  const s = d.toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

export const toBooking = (r: Row): Booking => {
  const { date, time } = fromStartsAt(r.starts_at);
  const status: BookingStatus = r.status === 'cancelado' || r.status === 'nao_compareceu' ? 'cancelado' : r.status === 'concluido' ? 'concluido' : 'confirmado';
  return {
    id: r.id,
    professionalId: r.professional_id,
    serviceId: r.service_id,
    date,
    time,
    status,
    createdAt: r.created_at,
    notes: r.notes ?? undefined,
    price: r.price == null ? undefined : Number(r.price),
    paymentMethod: r.payment_method === 'mercadopago' ? 'mercadopago' : 'local',
    paymentStatus: r.payment_status ?? 'pendente',
    paymentPlan: r.payment_plan ?? undefined,
    chargeAmount: num(r.charge_amount),
    depositAmount: num(r.deposit_amount),
    paidAmount: num(r.paid_amount),
    freeCancelUntil: r.free_cancel_until ?? undefined,
    noShow: r.status === 'nao_compareceu' || undefined,
    cancelledBy: r.cancelled_by ?? undefined,
    retainedAmount: num(r.retained_amount),
    refundAmount: num(r.refund_amount),
    refundStatus: r.refund_status ?? undefined,
    durationMin: num(r.duration_min),
    place: r.place === 'domicilio' || r.place === 'leva_traz' ? r.place : 'local',
    addressId: r.address_id ?? undefined,
    travelFee: num(r.travel_fee),
    homeArea: r.home_area ?? undefined,
    petIds: r.pet_ids ?? undefined,
    petStage: r.pet_stage ?? undefined,
    prive: r.prive || undefined,
  };
};

export const toBookingPet = (r: Row): BookingPet => ({
  petId: r.pet_id,
  name: r.name,
  species: r.species,
  breed: r.breed ?? undefined,
  size: r.size,
  coat: r.coat,
  birthDate: r.birth_date ?? undefined,
  weightKg: num(r.weight_kg),
  temperament: r.temperament,
  allergies: r.allergies ?? undefined,
  notes: r.notes ?? undefined,
  vetName: r.vet_name ?? undefined,
  vetPhone: r.vet_phone ?? undefined,
  photoUrl: r.photo_url ?? undefined,
  price: Number(r.price),
  durationMin: r.duration_min,
  proposal: r.proposal ?? undefined,
  proposedSize: r.proposed_size ?? undefined,
  proposedCoat: r.proposed_coat ?? undefined,
  proposedPrice: num(r.proposed_price),
  // O boletim vem aninhado como objeto (chave única) ou lista, conforme a versão do PostgREST.
  hasReport: Array.isArray(r.pet_reports) ? r.pet_reports.length > 0 : !!r.pet_reports,
});

/** O horário cai numa faixa reservada para membros Privé? */
export const isPriveHour = (hours: { weekday: number; start: string; end: string }[] | undefined, day: string, time: string) =>
  !!hours?.some((h) => h.weekday === weekdayOf(day) && time >= h.start && time < h.end);

/** "09:30" -> 570 */
export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Intervalo ocupado, em minutos desde a meia-noite do dia pedido (pode começar antes ou passar dela). */
export type BusyRange = [start: number, end: number];

export function toBusyRange(startsAt: string, durationMin: number, day: string): BusyRange {
  const start = Math.round((new Date(startsAt).getTime() - new Date(toStartsAt(day, '00:00')).getTime()) / 60_000);
  return [start, start + durationMin];
}

/** O atendimento (com o trajeto antes e depois) bate com algum intervalo ocupado? Mesma conta do banco. */
export function overlapsBusy(time: string, durationMin: number, busy: BusyRange[], travelMin = 0) {
  const from = minutesOf(time) - travelMin;
  const to = minutesOf(time) + durationMin + travelMin;
  return busy.some(([s, e]) => from < e && to > s);
}

/** Dia da semana (0 = domingo) de uma data YYYY-MM-DD. */
export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
