import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import BrandLoading from './components/BrandLoading'
import Layout from './components/Layout'
import { EditProvider, ToastProvider } from './components/ui'
import { StoreProvider, useStore } from './data/store'
import type { AdminModule, ModuleId } from './data/team'
import Bookings from './pages/Bookings'
import Commission from './pages/Commission'
import Courses from './pages/Courses'
import Dashboard from './pages/Dashboard'
import Jobs from './pages/Jobs'
import Login from './pages/Login'
import NewPassword from './pages/NewPassword'
import Payments from './pages/Payments'
import Statements from './pages/Statements'
import Points from './pages/Points'
import Professionals from './pages/Professionals'
import Prive from './pages/Prive'
import Services from './pages/Services'
import Settings from './pages/Settings'
import StorePage from './pages/Store'
import UsersPage from './pages/Users'

// BASE_URL vem como "/admin/"; sem a barra final, "/admin" também casa com o basename
// (com a barra, abrir /admin deixava a tela em branco).
const BASENAME = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/'

/** Tempo mínimo da tela de carregamento ao entrar: uma passada completa do brilho. */
const MIN_MS = 1600
/** Se a rede travar, a tela sai sozinha. */
const MAX_MS = 25000

function Routed() {
  const { session, loading } = useStore()
  const [entering, setEntering] = useState(false)
  const startedAt = useRef(0)

  const onEntering = (on: boolean) => {
    startedAt.current = Date.now()
    setEntering(on)
  }

  // Sai quando os dados chegaram e o brilho completou.
  const ready = !!session && !loading
  useEffect(() => {
    if (!entering) return
    const left = (ready ? MIN_MS : MAX_MS) - (Date.now() - startedAt.current)
    const t = setTimeout(() => setEntering(false), Math.max(0, left))
    return () => clearTimeout(t)
  }, [entering, ready])

  return (
    <>
      <Screens onEntering={onEntering} />
      {(entering || loading) && <BrandLoading />}
    </>
  )
}

/** Tela com controle de acesso: sem permissão volta ao início; só com "ver", os botões de mudança somem. */
function Area({ module, children }: { module: ModuleId | AdminModule; children: ReactNode }) {
  const { can } = useStore()
  if (!can(module)) return <Navigate to="/" replace />
  return <EditProvider value={can(module, true)}>{children}</EditProvider>
}

function Screens({ onEntering }: { onEntering: (on: boolean) => void }) {
  const { session, loading, mustChangePassword } = useStore()
  if (loading) return null
  if (!session) return <Login onEntering={onEntering} />
  if (mustChangePassword) return <NewPassword />
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="agendamentos" element={<Area module="agendamentos"><Bookings /></Area>} />
        <Route path="comissoes" element={<Area module="comissoes"><Commission /></Area>} />
        <Route path="pagamentos" element={<Area module="pagamentos"><Payments /></Area>} />
        <Route path="repasses" element={<Area module="repasses"><Statements /></Area>} />
        <Route path="profissionais" element={<Area module="profissionais"><Professionals /></Area>} />
        <Route path="servicos" element={<Area module="servicos"><Services /></Area>} />
        <Route path="cursos" element={<Area module="cursos"><Courses /></Area>} />
        <Route path="vagas" element={<Area module="vagas"><Jobs /></Area>} />
        <Route path="usuarios" element={<Area module="usuarios"><UsersPage /></Area>} />
        <Route path="pontos" element={<Area module="pontos"><Points /></Area>} />
        <Route path="prive" element={<Area module="prive"><Prive /></Area>} />
        <Route path="ajustes" element={<Area module="ajustes"><Settings /></Area>} />
        <Route path="loja" element={<Area module="loja"><StorePage /></Area>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <ToastProvider>
        <BrowserRouter basename={BASENAME}>
          <Routed />
        </BrowserRouter>
      </ToastProvider>
    </StoreProvider>
  )
}
