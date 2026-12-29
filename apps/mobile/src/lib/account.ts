import { Linking } from 'react-native';

import { friendlyError, supabase } from '@/lib/supabase';

/**
 * Exclui a conta do usuário logado (função delete_my_account no banco, migração 0010).
 * Devolve a mensagem de erro, ou null quando deu certo. No modo demonstração não há o que apagar no servidor.
 */
export async function deleteMyAccount(): Promise<string | null> {
  if (!supabase) return null;
  // Os arquivos do Storage não somem com a conta: apagamos antes, enquanto ainda há login.
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  for (const bucket of uid ? ['pets', 'fotos'] : []) {
    const files = await supabase.storage.from(bucket).list(uid!, { limit: 1000 });
    // Em "fotos", só as de perfil e de pet: o admin também guarda ali capas de cursos e produtos.
    const mine = (files.data ?? []).filter((f) => bucket === 'pets' || /^(perfil|pet)-/.test(f.name));
    if (mine.length) await supabase.storage.from(bucket).remove(mine.map((f) => `${uid}/${f.name}`));
  }
  const { error } = await supabase.rpc('delete_my_account');
  if (error) return friendlyError(error);
  await supabase.auth.signOut().catch(() => {});
  return null;
}

/** Site público (Política de Privacidade e Termos de Uso). */
export const SITE_URL = 'https://tesourinhabeauty1.vercel.app';
export const openPrivacy = () => Linking.openURL(`${SITE_URL}/privacidade/`).catch(() => {});
export const openTerms = () => Linking.openURL(`${SITE_URL}/termos/`).catch(() => {});
