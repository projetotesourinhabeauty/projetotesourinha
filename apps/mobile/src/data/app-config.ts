import { isRemote } from '@/lib/supabase';

/** O que o admin decide na tela Ajustes e os apps precisam saber (view app_config, migração 0027). */
export type AreaStatus = 'ligada' | 'em_breve' | 'desligada';

export interface AppConfig {
  petArea: AreaStatus;
  priveArea: AreaStatus;
  supportWhatsapp?: string;
  supportEmail?: string;
  petTerm: string;
  petTermVersion: number;
  priveOpenBooking: boolean;
  /** Gasto em 12 meses que dá entrada no Privé; vazio: esse caminho está desligado. */
  priveMinSpent?: number;
  priveTopLevel: boolean;
  priveGuaranteeDays: number;
}

/**
 * Preenchido junto com o catálogo, antes de o app abrir. Com servidor, as áreas começam desligadas:
 * só aparecem quando o banco responde que estão ligadas.
 */
export const appConfig: AppConfig = {
  petArea: isRemote ? 'desligada' : 'ligada',
  priveArea: isRemote ? 'desligada' : 'ligada',
  petTerm: 'As informações da ficha do pet são verdadeiras. Qualquer mudança de preço precisa da minha aprovação no app.',
  petTermVersion: 1,
  priveOpenBooking: false,
  priveMinSpent: 3000,
  priveTopLevel: true,
  priveGuaranteeDays: 7,
};

export function applyConfig(r: Record<string, any> | null) {
  if (!r) return;
  Object.assign(appConfig, {
    petArea: r.pet_area,
    priveArea: r.prive_area,
    supportWhatsapp: r.support_whatsapp ?? undefined,
    supportEmail: r.support_email ?? undefined,
    petTerm: r.pet_term,
    petTermVersion: r.pet_term_version,
    priveOpenBooking: !!r.prive_open_booking,
    priveMinSpent: r.prive_client_min_spent == null ? undefined : Number(r.prive_client_min_spent),
    priveTopLevel: !!r.prive_client_top_level,
    priveGuaranteeDays: r.prive_guarantee_days,
  } satisfies AppConfig);
}

/** Conversa no WhatsApp a partir de DDD + número. */
export const whatsappUrl = (phone: string, text = '') => `https://wa.me/55${phone}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
