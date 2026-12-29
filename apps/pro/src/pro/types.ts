import type { BookingPet, CategoryId, PetStage, PetTable, Review, ServicePlace } from '@/data/types';

/** Tipos exclusivos do app do profissional (Tesourinha Pro). */

export type AppointmentStatus = 'confirmado' | 'concluido' | 'cancelado' | 'nao_compareceu';

export interface Appointment {
  id: string;
  clientName: string;
  clientPhone: string;
  serviceId: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  durationMin: number;
  price: number;
  status: AppointmentStatus;
  /** "app" = cliente agendou pelo Tesourinha Beauty; "encaixe" = lançado pelo próprio profissional */
  source: 'app' | 'encaixe';
  notes?: string;
  firstVisit?: boolean;
  createdAt: string;
  /** Comissão Tesourinha gravada na reserva; vazia em encaixes e reservas anteriores às regras. */
  commissionPercent?: number | null;
  commissionAmount?: number | null;
  /** Pago no local ou pelo app (Mercado Pago, direto na conta do profissional). */
  paymentMethod?: 'local' | 'mercadopago';
  paymentStatus?: 'pendente' | 'aprovado' | 'recusado' | 'estornado';
  /** Pelo app: só o sinal ou o total (migração 0021). */
  paymentPlan?: 'sinal' | 'total';
  paidAmount?: number;
  /** Fica com o profissional em cancelamento tardio do cliente ou falta. */
  depositAmount?: number;
  freeCancelUntil?: string;
  retainedAmount?: number;
  refundAmount?: number;
  refundStatus?: 'pendente' | 'feito' | 'falhou';
  /** No endereço do cliente (domicílio ou leva e traz): o deslocamento já está dentro de price. */
  atHome?: boolean;
  /** Leva e traz: busca o pet, atende no seu local e devolve. */
  pickup?: boolean;
  /** Reservado pela área Privé. */
  prive?: boolean;
  /** Pet Show */
  petStage?: PetStage;
  pets?: BookingPet[];
  travelFee?: number;
  /** A comissão desta reserva inclui o deslocamento. */
  commissionOnTravel?: boolean;
  travelMin?: number;
  distanceKm?: number;
  /** Bairro e cidade, visíveis desde a reserva. */
  homeArea?: string;
  /** Endereço completo: só com a reserva garantida e até 2 dias depois do atendimento. */
  address?: { street: string; number: string; complement?: string; neighborhood: string; city: string; state: string; cep: string; reference?: string };
}

/** Serviço do catálogo que o profissional oferece, com preço e duração próprios. */
export interface OfferedService {
  serviceId: string;
  price: number;
  durationMin: number;
  place?: ServicePlace;
  /** Pet Show: preço e tempo por porte e pelagem. */
  petTable?: PetTable;
  pickup?: boolean;
  /** Preço na área Privé; null: fora do Privé. */
  privePrice?: number | null;
}

/** Expediente de um dia da semana (0 = domingo). */
export interface WorkDay {
  weekday: number;
  enabled: boolean;
  start: string; // HH:mm
  end: string; // HH:mm
}

/** Dia bloqueado (folga, curso, compromisso). */
export interface TimeOff {
  id: string;
  date: string; // YYYY-MM-DD
  reason: string;
}

export interface ProProfile {
  name: string;
  email: string;
  phone: string;
  role: string;
  bio: string;
  neighborhood: string;
  /** Cidade e UF podem mudar a comissão: depois da aprovação, só a equipe altera. */
  city: string;
  state: string;
  yearsExperience: number;
  tesourinhaAlumni: boolean;
  categoryIds: CategoryId[];
  avatarColor: string;
  /** URL pública da foto de perfil (Supabase Storage). */
  avatarUrl?: string;
  /** Selo Tesourinha Privé (dado pela curadoria). */
  prive?: boolean;
  /** Pet Show: só atende com raiva e múltipla em dia. */
  petVaccinesRequired?: boolean;
}

/** Cadastro novo passa por análise da Associação (feita no painel admin). */
export type ApprovalStatus = 'em_analise' | 'aprovado';

export interface ProState {
  profile: ProProfile | null;
  approval: ApprovalStatus;
  rating: number;
  reviews: Review[];
  services: OfferedService[];
  week: WorkDay[];
  slotMinutes: number;
  timeOff: TimeOff[];
  appointments: Appointment[];
}
