// Funções usadas por exportar.mjs e importar.mjs.
import pg from 'pg'

// Tabelas de login copiadas junto com os dados. Sessões não vão: cada pessoa entra de novo no projeto novo.
export const TABELAS_AUTH = ['auth.users', 'auth.identities', 'auth.mfa_factors']

export function exigir(nome) {
  const valor = process.env[nome]?.trim()
  if (!valor) {
    console.error(`Falta a variável ${nome}. Veja supabase/MIGRACAO-SAO-PAULO.md.`)
    process.exit(1)
  }
  return valor
}

// Conexão pelo Session pooler do Supabase. A conexão é criptografada; como o psql no modo padrão,
// não confere o certificado do servidor (o Supabase usa uma autoridade própria).
export async function conectar(dbUrl) {
  const host = new URL(dbUrl).hostname
  const local = host === 'localhost' || host === '127.0.0.1'
  const db = new pg.Client({ connectionString: dbUrl, ssl: local ? false : { rejectUnauthorized: false } })
  await db.connect()
  return db
}

// "public.bookings" -> "public"."bookings"
export function nomeSql(tabela) {
  return tabela
    .split('.')
    .map((parte) => `"${parte.replaceAll('"', '""')}"`)
    .join('.')
}

// Caminho de um arquivo do Storage dentro da pasta de backup, sem permitir sair dela.
export function partesDoCaminho(nome) {
  const partes = nome.split('/')
  if (partes.some((p) => p === '' || p === '.' || p === '..')) throw new Error(`Nome de arquivo inválido: ${nome}`)
  return partes
}
