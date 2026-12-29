import type { IconName } from './icons';

export type { IconName };

export type CategoryId = 'cabelo' | 'barba' | 'estetica' | 'unhas' | 'depilacao' | 'spa' | 'maquiagem';

export interface Category {
  id: CategoryId;
  name: string;
  icon: IconName;
}

export interface Service {
  id: string;
  /** Identificador curto e estável (ex.: 's-barba'); links antigos usam o slug. */
  slug?: string;
  categoryId: CategoryId;
  name: string;
  description: string;
  durationMin: number;
  priceFrom: number;
  icon: IconName;
}

export interface Review {
  id: string;
  author: string;
  rating: number;
  comment: string;
  date: string; // ISO
}

/** Onde o serviço acontece, escolhido pelo profissional. */
export type ServicePlace = 'local' | 'domicilio' | 'ambos';

/** Preço, duração e local próprios do profissional para um serviço do catálogo. */
export interface ServiceOffer {
  price?: number;
  durationMin?: number;
  place: ServicePlace;
}

export interface Professional {
  id: string;
  slug?: string;
  name: string;
  role: string;
  categoryIds: CategoryId[];
  serviceIds: string[];
  rating: number;
  reviewsCount: number;
  distanceKm: number;
  neighborhood: string;
  bio: string;
  yearsExperience: number;
  tesourinhaAlumni: boolean;
  avatarColor: string;
  imageUrl?: string;
  workingHours: string[]; // ex.: ["09:00", "10:00", ...]
  /** Horários por dia da semana (0 = domingo). Quando ausente, vale workingHours todos os dias. */
  hoursByWeekday?: Record<number, string[]>;
  reviews: Review[];
  /** Condições próprias por id de serviço (só com servidor). */
  offers?: Record<string, ServiceOffer>;
  /** Atende a domicílio no momento. */
  homeService?: boolean;
}

export type CourseLevel = 'Iniciante' | 'Intermediário' | 'Avançado';

export interface Course {
  id: string;
  slug?: string;
  title: string;
  subtitle: string;
  categoryId: CategoryId | 'gestao';
  level: CourseLevel;
  durationHours: number;
  modality: 'Presencial' | 'Online' | 'Híbrido';
  startDate: string; // ISO
  seats: number;
  seatsTaken: number;
  icon: IconName;
  description: string;
  modules: string[];
  certificate: boolean;
  /** Foto de capa (Supabase Storage). */
  coverUrl?: string;
}

export type JobType = 'Tempo integral' | 'Meio período' | 'Freelance' | 'Comissionado';

export interface Job {
  id: string;
  slug?: string;
  title: string;
  company: string;
  location: string;
  type: JobType;
  salary?: string;
  postedAt: string; // ISO
  icon: IconName;
  description: string;
  requirements: string[];
  benefits: string[];
}

export type BookingStatus = 'confirmado' | 'concluido' | 'cancelado';

export interface Booking {
  id: string;
  professionalId: string;
  serviceId: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  status: BookingStatus;
  createdAt: string;
  notes?: string;
  /** Preço gravado pelo servidor na reserva. */
  price?: number;
  /** Como o cliente paga: no local ou pelo app (Mercado Pago). */
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  /** Pelo app: só o sinal ou o valor total (decidido na reserva, migração 0021). */
  paymentPlan?: PaymentPlan;
  /** Valor cobrado pelo app na reserva (sinal ou total). */
  chargeAmount?: number;
  /** Quanto fica com o profissional em cancelamento tardio ou falta. */
  depositAmount?: number;
  paidAmount?: number;
  /** Até quando o cliente cancela sem perder nada (ISO). */
  freeCancelUntil?: string;
  /** Cancelado porque o cliente não compareceu. */
  noShow?: boolean;
  cancelledBy?: 'cliente' | 'profissional' | 'admin' | 'sistema';
  retainedAmount?: number;
  refundAmount?: number;
  refundStatus?: RefundStatus;
  durationMin?: number;
  /** Onde é o atendimento; no domicílio, travelFee já está dentro de price. */
  place?: BookingPlace;
  addressId?: string;
  travelFee?: number;
  homeArea?: string;
}

export type BookingPlace = 'local' | 'domicilio';

export type PaymentMethod = 'local' | 'mercadopago';
export type PaymentStatus = 'pendente' | 'aprovado' | 'recusado' | 'estornado';
export type PaymentPlan = 'sinal' | 'total';
export type RefundStatus = 'pendente' | 'feito' | 'falhou';

export interface UserProfile {
  name: string;
  email: string;
  phone: string;
  city: string;
}

export interface Resume {
  fullName: string;
  phone: string;
  email: string;
  city: string;
  role: string;
  experience: string;
  about: string;
}
