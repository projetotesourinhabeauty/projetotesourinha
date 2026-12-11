// Restaura num projeto Supabase NOVO um backup feito com exportar.mjs.
// Antes, o projeto novo precisa ter a estrutura: rode supabase/setup-completo.sql no SQL Editor.
//
// Uso (PowerShell, dentro de supabase/scripts/migracao):
//   $env:DESTINO_DB_URL = "postgresql://postgres.NOVOREF:SENHA@aws-0-sa-east-1.pooler.supabase.com:5432/postgres"
//   $env:DESTINO_URL = "https://NOVOREF.supabase.co"
//   $env:DESTINO_SERVICE_KEY = "sb_secret_..."   # Project Settings > API Keys; fica só no seu computador
//   node importar.mjs backup/2026-12-11-1030
//   node importar.mjs backup/2026-12-11-1030 --so-arquivos   # reenvia só os arquivos
//
// O que faz, numa única transação (se algo falhar, nada fica pela metade):
// - esvazia as tabelas do schema public (as migrações já inserem categorias, regras de pontos etc.);
// - copia contas de login e dados com os gatilhos desligados, como no guia oficial do Supabase,
//   para não gerar pontos, avisos ou perfis em dobro;
// - troca a URL do projeto antigo pela do novo nos dados (fotos de cursos e produtos);
// - acerta a numeração automática (número dos pedidos).
// Depois envia os arquivos para o Storage do projeto novo.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

import { TABELAS_AUTH, conectar, exigir, nomeSql, partesDoCaminho } from './comum.mjs'

const pasta = process.argv[2] && resolve(process.argv[2])
if (!pasta || !existsSync(join(pasta, 'origem.json'))) {
  console.error('Informe a pasta do backup, por exemplo: node importar.mjs backup/2026-12-11-1030')
  process.exit(1)
}
const dbUrl = exigir('DESTINO_DB_URL')
const url = exigir('DESTINO_URL').replace(/\/+$/, '')
const chave = exigir('DESTINO_SERVICE_KEY')
const origem = JSON.parse(readFileSync(join(pasta, 'origem.json'), 'utf8'))
if (origem.url === url) {
  console.error('A origem e o destino são o mesmo projeto. Confira DESTINO_URL.')
  process.exit(1)
}

const salvas = readdirSync(join(pasta, 'dados'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -'.json'.length))
const publicas = salvas.filter((t) => t.startsWith('public.'))
const ordem = [...TABELAS_AUTH.filter((t) => salvas.includes(t)), ...publicas]

const soArquivos = process.argv.includes('--so-arquivos')
const resumo = {}
if (!soArquivos) await importarDados()

async function importarDados() {
  const db = await conectar(dbUrl)
  try {
    const usuarios = (await db.query('select count(*)::int as n from auth.users')).rows[0].n
    if (usuarios > 0) throw new Error(`O projeto de destino já tem ${usuarios} conta(s). Use um projeto novo, sem cadastros.`)

    const faltam = []
    for (const t of publicas) {
      if (!(await db.query('select to_regclass($1) is not null as ok', [t])).rows[0].ok) faltam.push(t)
    }
    if (faltam.length) throw new Error(`O destino não tem as tabelas ${faltam.join(', ')}. Rode supabase/setup-completo.sql antes.`)

    await db.query('begin')
    await db.query('set local session_replication_role = replica')
    await db.query(`truncate ${publicas.map(nomeSql).join(', ')} cascade`)

    for (const tabela of ordem) {
      let texto = readFileSync(join(pasta, 'dados', `${tabela}.json`), 'utf8')
      if (tabela.startsWith('public.')) texto = texto.replaceAll(origem.url, url)
      const linhas = JSON.parse(texto)
      resumo[tabela] = linhas.length
      if (!linhas.length) continue

      // Só as colunas que existem nos dois lados; colunas calculadas pelo banco ficam de fora.
      const colunas = (
        await db.query(
          `select attname, attgenerated <> '' as calculada from pg_attribute
           where attrelid = $1::regclass and attnum > 0 and not attisdropped
           order by attnum`,
          [tabela],
        )
      ).rows
      const presentes = colunas.filter((c) => !c.calculada && Object.hasOwn(linhas[0], c.attname)).map((c) => c.attname)
      const ignoradas = Object.keys(linhas[0]).filter((k) => !colunas.some((c) => c.attname === k))
      if (ignoradas.length) console.warn(`Aviso: ${tabela} não tem mais as colunas ${ignoradas.join(', ')} (ignoradas).`)

      const lista = presentes.map((c) => `"${c.replaceAll('"', '""')}"`).join(', ')
      await db.query(
        `insert into ${nomeSql(tabela)} (${lista}) overriding system value
         select ${lista} from json_populate_recordset(null::${nomeSql(tabela)}, $1::json)`,
        [texto],
      )
    }

    // Numeração automática continua depois do maior valor copiado.
    const sequencias = (
      await db.query(`
        select format('%I.%I', n.nspname, c.relname) as tabela, a.attname as coluna,
               pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname) as seq
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped`)
    ).rows.filter((r) => r.seq)
    for (const s of sequencias) {
      await db.query(`select setval($1, coalesce((select max("${s.coluna}") from ${s.tabela}), 0) + 1, false)`, [s.seq])
    }

    await db.query('commit')
  } catch (erro) {
    await db.query('rollback').catch(() => {})
    await db.end()
    console.error(`\nNada foi gravado no banco. ${erro.message}`)
    process.exit(1)
  }
  await db.end()
}

// Arquivos do Storage (os buckets já existem: as migrações criam "fotos" e "materiais").
const arquivos = JSON.parse(readFileSync(join(pasta, 'arquivos.json'), 'utf8'))
const sb = createClient(url, chave, { auth: { persistSession: false } })
let enviados = 0
for (const a of arquivos) {
  const corpo = readFileSync(join(pasta, 'arquivos', a.bucket, ...partesDoCaminho(a.nome)))
  const { error } = await sb.storage.from(a.bucket).upload(a.nome, corpo, { upsert: true, contentType: a.tipo ?? undefined })
  if (error) {
    console.error(`Falha ao enviar ${a.bucket}/${a.nome}: ${error.message}`)
    continue
  }
  enviados++
}
resumo['arquivos do Storage'] = `${enviados} de ${arquivos.length}`

console.table(resumo)
console.log(enviados === arquivos.length ? '\nImportação concluída.' : '\nAlguns arquivos falharam. Confira o erro e reenvie com --so-arquivos.')
