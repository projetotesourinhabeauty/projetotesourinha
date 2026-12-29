import { useEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import BrandLoading from './components/BrandLoading'
import Layout from './components/Layout'
import { ToastProvider } from './components/ui'
import { StoreProvider, useStore } from './data/store'
import Bookings from './pages/Bookings'
import Commission from './pages/Commission'
import Courses from './pages/Courses'
import Dashboard from './pages/Dashboard'
import Jobs from './pages/Jobs'
import Login from './pages/Login'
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

function Screens({ onEntering }: { onEntering: (on: boolean) => void }) {
  const { session, loading } = useStore()
  if (loading) return null
  if (!session) return <Login onEntering={onEntering} />
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="agendamentos" element={<Bookings />} />
        <Route path="comissoes" element={<Commission />} />
        <Route path="pagamentos" element={<Payments />} />
        <Route path="repasses" element={<Statements />} />
        <Route path="profissionais" element={<Professionals />} />
        <Route path="servicos" element={<Services />} />
        <Route path="cursos" element={<Courses />} />
        <Route path="vagas" element={<Jobs />} />
        <Route path="usuarios" element={<UsersPage />} />
        <Route path="pontos" element={<Points />} />
        <Route path="prive" element={<Prive />} />
        <Route path="ajustes" element={<Settings />} />
        <Route path="loja" element={<StorePage />} />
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
