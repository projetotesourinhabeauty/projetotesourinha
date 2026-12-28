// Copia para o seu computador os dados de um projeto Supabase: contas de login, todas as tabelas
// do schema public e os arquivos do Storage. A estrutura do banco não vai junto: ela está nas
// migrações do repositório (supabase/migrations).
//
// Uso (PowerShell, dentro de supabase/scripts/migracao):
//   $env:ORIGEM_DB_URL = "postgresql://postgres.REF:SENHA@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
//   $env:ORIGEM_URL = "https://REF.supabase.co"
//   $env:ORIGEM_SERVICE_KEY = "sb_secret_..."   # opcional: só para baixar arquivos de buckets privados
//   node exportar.mjs
//
// A pasta criada em backup/ tem senhas criptografadas e dados pessoais: guarde em lugar seguro
// e nunca faça commit dela (backup/ está no .gitignore).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

import { TABELAS_AUTH, conectar, exigir, nomeSql, partesDoCaminho } from './comum.mjs'

const dbUrl = exigir('ORIGEM_DB_URL')
const url = exigir('ORIGEM_URL').replace(/\/+$/, '')
const chave = process.env.ORIGEM_SERVICE_KEY?.trim()

const agora = new Date()
const carimbo = agora.toISOString().slice(0, 16).replace('T', '-').replace(':', '')
const pasta = join(dirname(fileURLToPath(import.meta.url)), 'backup', carimbo)
mkdirSync(join(pasta, 'dados'), { recursive: true })

const db = await conectar(dbUrl)
const resumo = {}
try {
  // 1) Dados
  const publicas = (await db.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => `public.${r.tablename}`)
  for (const tabela of [...TABELAS_AUTH, ...publicas]) {
    const existe = (await db.query('select to_regclass($1) is not null as ok', [tabela])).rows[0].ok
    if (!existe) continue
    const { rows } = await db.query(`select coalesce(json_agg(t), '[]'::json) as linhas from ${nomeSql(tabela)} t`)
    writeFileSync(join(pasta, 'dados', `${tabela}.json`), JSON.stringify(rows[0].linhas))
    resumo[tabela] = rows[0].linhas.length
  }

  // 2) Arquivos do Storage
  const arquivos = (
    await db.query(`
      select o.bucket_id as bucket, o.name as nome, o.metadata->>'mimetype' as tipo, b.public as publico
      from storage.objects o join storage.buckets b on b.id = o.bucket_id
      where o.name not like '%.emptyFolderPlaceholder'
      order by 1, 2`)
  ).rows
  const sb = chave ? createClient(url, chave, { auth: { persistSession: false } }) : null
  for (const a of arquivos) {
    const partes = partesDoCaminho(a.nome)
    let corpo
    if (sb) {
      const { data, error } = await sb.storage.from(a.bucket).download(a.nome)
      if (error) throw new Error(`Falha ao baixar ${a.bucket}/${a.nome}: ${error.message}`)
      corpo = Buffer.from(await data.arrayBuffer())
    } else if (a.publico) {
      const res = await fetch(`${url}/storage/v1/object/public/${a.bucket}/${partes.map(encodeURIComponent).join('/')}`)
      if (!res.ok) throw new Error(`Falha ao baixar ${a.bucket}/${a.nome}: HTTP ${res.status}`)
      corpo = Buffer.from(await res.arrayBuffer())
    } else {
      throw new Error(`O bucket "${a.bucket}" é privado: defina ORIGEM_SERVICE_KEY para baixar ${a.nome}.`)
    }
    const destino = join(pasta, 'arquivos', a.bucket, ...partes)
    mkdirSync(dirname(destino), { recursive: true })
    writeFileSync(destino, corpo)
  }
  writeFileSync(join(pasta, 'arquivos.json'), JSON.stringify(arquivos, null, 2))
  resumo['arquivos do Storage'] = arquivos.length

  writeFileSync(join(pasta, 'origem.json'), JSON.stringify({ url, exportadoEm: agora.toISOString() }, null, 2))
} finally {
  await db.end()
}

console.table(resumo)
console.log(`\nBackup salvo em ${pasta}`)
console.log('Guarde uma cópia fora do computador (ex.: Google Drive) e não faça commit dessa pasta.')
