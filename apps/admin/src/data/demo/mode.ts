import type { DB } from '../store'

/**
 * Modo de dados de exemplo do painel. Vale só na aba em que foi ligado: o cliente do Supabase nem é
 * criado (veja supabase.ts), então nada do que se faz aqui lê ou grava no banco.
 */
const FLAG = 'tesourinha-admin:exemplo'

export const demoRequested = (() => {
  try {
    return sessionStorage.getItem(FLAG) === '1'
  } catch {
    return false
  }
})()

export function enterDemo() {
  sessionStorage.setItem(FLAG, '1')
  window.location.reload()
}

export function exitDemo() {
  sessionStorage.removeItem(FLAG)
  window.location.reload()
}

/** Dados que o painel mostra agora, para Repasses, Devoluções e Pontos baterem com a agenda. */
export const demoState: { db: DB | null } = { db: null }

/** Id de quem está olhando a demonstração. */
export const DEMO_ME = 'u-voce'

export const addDays = (n: number) => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return d
}
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** Daqui a n dias (negativo: atrás), na hora cheia escolhida. */
export const isoAt = (n: number, hour = 10, min = 0) => {
  const d = addDays(n)
  d.setHours(hour, min)
  return d.toISOString()
}
/** Há n horas. */
export const hoursAgo = (n: number) => new Date(Date.now() - n * 3600_000).toISOString()
export const round2 = (v: number) => Math.round(v * 100) / 100
