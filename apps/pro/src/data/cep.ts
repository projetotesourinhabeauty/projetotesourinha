import { friendlyError, supabase } from '@/lib/supabase';

export interface CepInfo {
  cep: string;
  /** Vazia em cidades com um CEP só. */
  street: string;
  neighborhood: string;
  city: string;
  state: string;
}

export const cepDigits = (v: string) => v.replace(/\D/g, '').slice(0, 8);
export const formatCep = (v: string) => cepDigits(v).replace(/^(\d{5})(\d)/, '$1-$2');

/** Busca o CEP pelo servidor, que também guarda a posição usada no raio e na taxa. */
export async function lookupCep(cep: string): Promise<CepInfo> {
  if (!supabase) throw new Error('Disponível só na versão conectada ao servidor.');
  const { data, error } = await supabase.functions.invoke('cep', { body: { cep: cepDigits(cep) } });
  if (error) {
    // Erro com resposta: a mensagem em português vem no corpo.
    const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(body?.error ?? friendlyError(error));
  }
  return data as CepInfo;
}
