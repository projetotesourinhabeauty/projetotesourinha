import { supabase } from '@/lib/supabase';

// URL gravada pelo painel ao enviar a apostila: .../storage/v1/object/public/materiais/<arquivo>
const MATERIAL_PATH = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/materiais\/([^?#]+)/;

/**
 * As apostilas ficam num bucket privado (migração 0017): o banco só libera o arquivo para quem
 * está inscrito no curso. Aqui geramos um link temporário (1 hora) para abrir o PDF.
 * Links externos (vídeo, site) e o modo demonstração seguem com a URL original.
 */
export async function materialUrl(url: string): Promise<string> {
  const match = url.match(MATERIAL_PATH);
  if (!supabase || !match) return url;
  const { data, error } = await supabase.storage.from('materiais').createSignedUrl(decodeURIComponent(match[1]!), 60 * 60);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? 'sem link');
  return data.signedUrl;
}
