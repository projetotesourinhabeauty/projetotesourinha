import type { User } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import type { BookingStatus, Course, Job, Professional, Service } from '@shared/types'

import { addDays, dayKey, DEMO_ME, demoState, exitDemo } from './demo/mode'
import { seedDemo } from './demo/seed'
import { adminSignIn, loadAll, patchItem, saveItem, uploadImage } from './remote'
import { hasBackend, isRemote, supabase } from './supabase'
import { canOpen, createMember, loadAccess, saveAccess, type Access, type AdminModule, type Level, type ModuleId, type Modules } from './team'

/* ------------------------------------------------------------------ */
/* Tipos do painel                                                     */
/* ------------------------------------------------------------------ */

export type AdminProfessional = Professional & {
  active: boolean
  city?: string
  state?: string
  /** Declarou no cadastro que fez curso; o selo só entra quando a equipe confirma. */
  alumniClaimed?: boolean
  approvedAt?: string
}
export type AdminService = Service & { active: boolean }
export type AdminCourse = Course & { published: boolean }
export type AdminJob = Job & { open: boolean }

export interface AdminUser {
  id: string
  name: string
  email: string
  phone: string
  city: string
  createdAt: string
  role: 'cliente' | 'aluno' | 'profissional' | 'admin'
  /** Acesso ao painel de quem não é administrador. */
  team?: { level: 'subadmin' | 'operador'; modules: Modules }
}

export interface AdminBooking {
  id: string
  userId: string
  professionalId: string
  serviceId: string
  date: string
  time: string
  status: BookingStatus
  price: number
  /** Comissão gravada na reserva (null: encaixe ou reserva anterior às regras de comissão). */
  commissionPercent?: number | null
  commissionAmount?: number | null
  commissionRule?: string | null
  /** Bairro e cidade do atendimento a domicílio; vazio quando é no local. */
  homeArea?: string | null
  /** Parte do preço que é deslocamento. */
  travelFee?: number | null
  /** Leva e traz do pet (senão, homeArea é domicílio). */
  pickup?: boolean
  /** Reservado pela área Privé. */
  prive?: boolean
  /** Pets do atendimento, com o porte. */
  pets?: string | null
}

export type ApplicationStatus = 'nova' | 'em análise' | 'aprovada' | 'recusada'

export interface Enrollment {
  id: string
  userId: string
  courseId: string
  createdAt: string
  status: 'inscrito' | 'lista de espera' | 'concluído'
}

export interface Application {
  id: string
  userId: string
  jobId: string
  createdAt: string
  status: ApplicationStatus
}

export interface DB {
  professionals: AdminProfessional[]
  services: AdminService[]
  courses: AdminCourse[]
  jobs: AdminJob[]
  users: AdminUser[]
  bookings: AdminBooking[]
  enrollments: Enrollment[]
  applications: Application[]
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

const KEY = 'tesourinha-admin:v1'

type Collection = keyof DB
type Item<C extends Collection> = DB[C][number]

interface Store {
  db: DB
  upsert: <C extends Collection>(c: C, item: Item<C>) => void
  patch: <C extends Collection>(c: C, id: string, p: Partial<Item<C>>) => void
  remove: (c: Collection, id: string) => void
  reset: () => void
  session: string | null
  /** Id de quem entrou. */
  uid: string | null
  access: Access | null
  /** Quem entrou pode abrir (ou editar) a tela? */
  can: (m: ModuleId | AdminModule, edit?: boolean) => boolean
  /** Conta criada pelo painel: precisa trocar a senha provisória antes de continuar. */
  mustChangePassword: boolean
  changePassword: (password: string) => Promise<void>
  /** Dá, muda ou retira (null) o acesso de alguém ao painel. */
  setAccess: (userId: string, level: Level | null, modules: Modules) => Promise<void>
  /** Cria a conta de alguém da equipe e devolve a senha provisória. */
  addMember: (name: string, email: string, level: Level, modules: Modules) => Promise<string>
  /** Modo demonstração: entra sem senha. Com Supabase, use signIn. */
  login: (email: string) => void
  /** Login real (Supabase). Devolve a mensagem de erro, ou null quando deu certo. */
  signIn: (email: string, password: string) => Promise<string | null>
  logout: () => void
  /** true quando o painel está ligado ao Supabase. */
  remote: boolean
  /** Carregando dados do banco. */
  loading: boolean
  /** Último erro ao gravar/carregar no banco. */
  error: string | null
  /** Envia uma foto e devolve a URL (no modo demonstração, guarda a imagem no navegador). */
  upload: (file: File, prefix: string) => Promise<string>
}

const Ctx = createContext<Store | null>(null)

const emptyDB = (): DB => ({ professionals: [], services: [], courses: [], jobs: [], users: [], bookings: [], enrollments: [], applications: [] })

function load(): DB {
  if (isRemote) return emptyDB()
  return (demoState.db ??= seedDemo())
}

/** Modo demonstração: aplica o nível no usuário, como o banco faria. */
const withAccess = (u: AdminUser, level: Level | null, modules: Modules): AdminUser => ({
  ...u,
  role: level === 'admin' ? 'admin' : u.role === 'admin' ? 'cliente' : u.role,
  team: level === 'subadmin' || level === 'operador' ? { level, modules: level === 'operador' ? modules : {} } : undefined,
})

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(load)
  const [loading, setLoading] = useState(isRemote)
  const [error, setError] = useState<string | null>(null)
  const [session, setSession] = useState<string | null>(() => {
    if (isRemote) return null
    if (hasBackend) return 'Dados de exemplo'
    try {
      return localStorage.getItem(`${KEY}:session`)
    } catch {
      return null
    }
  })

  const [uid, setUid] = useState<string | null>(isRemote ? null : DEMO_ME)
  const [access, setAccessState] = useState<Access | null>(isRemote ? null : { level: 'admin', modules: {} })
  const [mustChangePassword, setMustChange] = useState(false)
  const can = useCallback((m: ModuleId | AdminModule, edit = false) => canOpen(access, m, edit), [access])

  const refresh = useCallback(async () => {
    if (!isRemote) return
    try {
      setDb(await loadAll())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  // Modo remoto: restaura a sessão do Supabase (só a equipe) e carrega os dados.
  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    const apply = async (user: User | null) => {
      if (!user) {
        setSession(null)
        setUid(null)
        setAccessState(null)
        setDb(emptyDB())
        setLoading(false)
        return
      }
      const found = await loadAccess(user.id)
      if (cancelled) return
      setAccessState(found)
      if (!found) {
        setSession(null)
        setLoading(false)
        return
      }
      setMustChange(user.user_metadata?.trocar_senha === true)
      setUid(user.id)
      setSession(user.email ?? '')
      setLoading(true)
      await refresh()
      if (!cancelled) setLoading(false)
    }
    void supabase.auth.getSession().then(({ data }) => apply(data.session?.user ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') setTimeout(() => void apply(null), 0)
      if (event === 'SIGNED_IN') setTimeout(() => void apply(s?.user ?? null), 0)
    })
    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [refresh])

  // Dados de exemplo: Repasses, Devoluções e Pontos são calculados a partir do que está na tela.
  useEffect(() => {
    if (!isRemote) demoState.db = db
  }, [db])

  const fail = useCallback(
    (e: unknown) => {
      setError(e instanceof Error ? e.message : String(e))
      void refresh()
    },
    [refresh],
  )

  const upsert = useCallback(<C extends Collection>(c: C, item: Item<C>) => {
    setDb((d) => {
      const list = d[c] as Item<C>[]
      const exists = list.some((x) => x.id === item.id)
      return { ...d, [c]: exists ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list] }
    })
    if (isRemote) {
      saveItem(c, item)
        .then((id) => {
          if (id !== item.id) setDb((d) => ({ ...d, [c]: (d[c] as Item<C>[]).map((x) => (x.id === item.id ? { ...x, id } : x)) }))
        })
        .catch(fail)
    }
  }, [fail])

  const patch = useCallback(<C extends Collection>(c: C, id: string, p: Partial<Item<C>>) => {
    setDb((d) => ({ ...d, [c]: (d[c] as Item<C>[]).map((x) => (x.id === id ? { ...x, ...p } : x)) }))
    if (isRemote) patchItem(c, id, p as Record<string, unknown>).catch(fail)
  }, [fail])

  const remove = useCallback((c: Collection, id: string) => {
    setDb((d) => ({ ...d, [c]: (d[c] as { id: string }[]).filter((x) => x.id !== id) }))
  }, [])

  const reset = useCallback(() => (isRemote ? void refresh() : setDb(seedDemo())), [refresh])
  const login = useCallback((email: string) => {
    setSession(email)
    try {
      localStorage.setItem(`${KEY}:session`, email)
    } catch {
      /* ignora */
    }
  }, [])
  const signIn = useCallback(async (email: string, password: string) => {
    if (!isRemote) {
      login(email)
      return null
    }
    return adminSignIn(email, password)
  }, [login])
  const logout = useCallback(() => {
    // Sair dos dados de exemplo volta ao painel real, sem encerrar a sessão dele.
    if (!isRemote && hasBackend) return exitDemo()
    if (supabase) void supabase.auth.signOut()
    setSession(null)
    try {
      localStorage.removeItem(`${KEY}:session`)
    } catch {
      /* ignora */
    }
  }, [])

  const changePassword = useCallback(async (password: string) => {
    const { error: e } = await supabase!.auth.updateUser({ password, data: { trocar_senha: false } })
    if (e) throw new Error(e.code === 'same_password' ? 'Escolha uma senha diferente da provisória.' : e.code === 'weak_password' ? 'Senha fraca. Misture letras maiúsculas, minúsculas e números.' : e.message)
    setMustChange(false)
  }, [])
  const setAccess = useCallback(async (userId: string, level: Level | null, modules: Modules) => {
    if (isRemote) {
      await saveAccess(userId, level, modules)
      return refresh()
    }
    setDb((d) => ({ ...d, users: d.users.map((u) => (u.id === userId ? withAccess(u, level, modules) : u)) }))
  }, [refresh])
  const addMember = useCallback(async (name: string, email: string, level: Level, modules: Modules) => {
    if (isRemote) {
      const { password } = await createMember(name, email, level, modules)
      await refresh()
      return password
    }
    const u: AdminUser = { id: `u${Date.now()}`, name, email, phone: '', city: '', createdAt: today(), role: 'cliente' }
    setDb((d) => ({ ...d, users: [withAccess(u, level, modules), ...d.users] }))
    return 'Demo-1234'
  }, [refresh])

  const upload = useCallback(async (file: File, prefix: string) => {
    if (file.size > 5 * 1024 * 1024) throw new Error('A imagem passa de 5 MB. Escolha uma menor.')
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use uma imagem JPG, PNG ou WebP.')
    if (isRemote) return uploadImage(file, prefix)
    return await new Promise<string>((resolve, reject) => {
      const fr = new FileReader()
      fr.onload = () => resolve(String(fr.result))
      fr.onerror = () => reject(new Error('Não foi possível ler a imagem.'))
      fr.readAsDataURL(file)
    })
  }, [])

  const value = useMemo(
    () => ({ db, upsert, patch, remove, reset, session, uid, access, can, mustChangePassword, changePassword, setAccess, addMember, login, signIn, logout, remote: isRemote, loading, error, upload }),
    [db, upsert, patch, remove, reset, session, uid, access, can, mustChangePassword, changePassword, setAccess, addMember, login, signIn, logout, loading, error, upload],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore fora do StoreProvider')
  return s
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
export const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')
}
export { dayKey }
export const today = () => dayKey(new Date())
export const offsetDay = (n: number) => dayKey(addDays(n))
export const initials = (name: string) =>
  name
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
