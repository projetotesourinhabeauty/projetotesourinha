import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * Recebimento pelo app (migração 0020): o profissional conecta a própria conta do Mercado Pago.
 * Os pagamentos dos agendamentos caem direto nela, e o Mercado Pago separa a comissão da
 * Tesourinha sozinho. Os tokens ficam no cofre do servidor; o app só vê nome e data da conexão.
 */
export interface MpAccount {
  nickname: string | null;
  live: boolean;
  connectedAt: string;
}

export async function getMpAccount(): Promise<MpAccount | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('mp_accounts').select('nickname, live, connected_at').limit(1).maybeSingle();
  if (error || !data) return null;
  return { nickname: data.nickname, live: data.live, connectedAt: data.connected_at };
}

/** Abre a tela de autorização do Mercado Pago. Ao terminar, a pessoa volta para /payments. */
export async function connectMp(): Promise<void> {
  if (!supabase) throw new Error('Disponível só na versão conectada ao servidor.');
  const { data, error } = await supabase.functions.invoke('mp-conectar', { body: {} });
  if (error) {
    let msg = error.message;
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body?.error) msg = body.error;
    } catch {
      /* mantém a mensagem padrão */
    }
    throw new Error(msg);
  }
  const url = (data as { url?: string })?.url;
  if (!url) throw new Error('Não foi possível abrir o Mercado Pago.');
  if (Platform.OS === 'web') {
    globalThis.location?.assign(url);
    return;
  }
  await WebBrowser.openBrowserAsync(url);
}

export async function disconnectMp(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('mp_disconnect_me');
  if (error) throw new Error(error.message);
}
