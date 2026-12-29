import { supabase } from './supabase'

/* Quem entra no painel e o que cada um pode fazer. Quem garante é o banco (migração 0029); aqui só se decide o que mostrar. */

/** Telas que o administrador pode liberar para um operador. */
export const MODULES = [
  { id: 'agendamentos', label: 'Agendamentos', hint: 'Ver a agenda e mudar a situação' },
  { id: 'repasses', label: 'Repasses', hint: 'Extrato dos parceiros', viewOnly: true },
  { id: 'profissionais', label: 'Profissionais', hint: 'Aprovar, editar e ocultar' },
  { id: 'servicos', label: 'Serviços', hint: 'Catálogo e preços de referência' },
  { id: 'prive', label: 'Privé', hint: 'Concierge, selos e membros' },
  { id: 'loja', label: 'Loja', hint: 'Pedidos, produtos e vitrine' },
  { id: 'cursos', label: 'Cursos', hint: 'Turmas, chamada e certificados' },
  { id: 'vagas', label: 'Vagas', hint: 'Vagas e candidaturas' },
  { id: 'usuarios', label: 'Usuários', hint: 'Lista de pessoas e contatos', viewOnly: true },
  { id: 'pontos', label: 'Pontos e níveis', hint: 'Regras e ajustes de pontos' },
] as const satisfies { id: string; label: string; hint: string; viewOnly?: boolean }[]

export type ModuleId = (typeof MODULES)[number]['id']
/** Telas só do administrador. */
export type AdminModule = 'comissoes' | 'pagamentos' | 'ajustes' | 'equipe'
export type Level = 'admin' | 'subadmin' | 'operador'
export type Modules = Partial<Record<ModuleId, 'ver' | 'editar'>>
export interface Access {
  level: Level
  modules: Modules
}

export const LEVELS: Record<Level, { label: string; hint: string }> = {
  admin: { label: 'Administrador', hint: 'Acesso total, inclusive comissões, pagamentos, ajustes e equipe.' },
  subadmin: { label: 'Subadministrador', hint: 'Cuida de toda a operação. Não abre comissões, pagamentos, ajustes nem dá acessos.' },
  operador: { label: 'Operador', hint: 'Só as telas que você escolher, para ver ou editar.' },
}

/** Nível de um usuário da lista (null: fora da equipe). */
export const levelOf = (u: { role: string; team?: { level: Level } }): Level | null => (u.role === 'admin' ? 'admin' : (u.team?.level ?? null))

export function canOpen(a: Access | null, m: ModuleId | AdminModule, edit = false): boolean {
  if (!a) return false
  if (a.level === 'admin') return true
  const mod = MODULES.find((x) => x.id === m)
  if (!mod) return false
  if (a.level === 'subadmin') return true
  const p = a.modules[mod.id]
  return edit ? p === 'editar' : !!p
}

/** Acesso de quem entrou; null para quem não é da equipe. */
export async function loadAccess(uid: string): Promise<Access | null> {
  const { data: prof } = await supabase!.from('profiles').select('role').eq('id', uid).maybeSingle()
  if (prof?.role === 'admin') return { level: 'admin', modules: {} }
  const { data } = await supabase!.from('panel_team').select('level, modules').eq('user_id', uid).maybeSingle()
  return data ? { level: data.level, modules: data.modules ?? {} } : null
}

/** Dá, muda ou retira (nível null) o acesso de quem já tem conta. */
export async function saveAccess(userId: string, level: Level | null, modules: Modules): Promise<void> {
  const { error } = await supabase!.rpc('admin_set_team', { p_user: userId, p_level: level, p_modules: modules })
  if (error) throw new Error(error.message)
}

async function callCreate(body: Record<string, unknown>): Promise<{ id: string; password: string }> {
  const { data, error } = await supabase!.functions.invoke('equipe-criar', { body })
  if (error) {
    let msg = error.message
    try {
      const detail = await (error as { context?: Response }).context?.json()
      if (detail?.error) msg = detail.error
    } catch {
      /* mantém a mensagem padrão */
    }
    throw new Error(msg)
  }
  return data as { id: string; password: string }
}

/** Cria a conta de quem ainda não tem cadastro. Devolve a senha provisória, que não dá para ver de novo. */
export const createMember = (name: string, email: string, level: Level, modules: Modules) => callCreate({ name, email, level, modules })

/** Outra senha provisória, só para quem ainda não criou a própria. */
export const newTempPassword = async (userId: string): Promise<string> => (supabase ? (await callCreate({ reset: userId })).password : 'Demo-5678')
