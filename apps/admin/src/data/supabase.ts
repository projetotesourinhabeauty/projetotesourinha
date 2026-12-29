import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { demoRequested } from './demo/mode'

/**
 * Cliente do Supabase do painel. Usa as mesmas variáveis do app (EXPO_PUBLIC_*), liberadas no vite.config.ts.
 * Sem elas, ou quando o administrador liga os dados de exemplo, o painel roda só no navegador (data/demo).
 */
const url = (import.meta.env.VITE_SUPABASE_URL ?? import.meta.env.EXPO_PUBLIC_SUPABASE_URL) as string | undefined
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) as string | undefined

/** Há um banco configurado, mesmo que a aba esteja nos dados de exemplo. */
export const hasBackend = !!(url && key)
export const supabase: SupabaseClient | null = url && key && !demoRequested ? createClient(url.trim(), key.trim()) : null
export const isRemote = supabase !== null
