import { BadgePercent, Briefcase, CalendarDays, CreditCard, Gem, GraduationCap, Landmark, LayoutDashboard, LogOut, Menu, Medal, ShoppingBag, Scissors, Settings, Sparkles, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'

import { countPrivePending } from '../data/prive'
import { today, useStore } from '../data/store'
import { LEVELS, type AdminModule, type ModuleId } from '../data/team'
import logo from '../shared/logo-horizontal.webp'
import DemoBanner from './DemoBanner'
import { Brand } from './ui'

export default function Layout() {
  const { db, session, access, can, logout, error, remote } = useStore()
  const [open, setOpen] = useState(false)
  const todayCount = db.bookings.filter((b) => b.date === today() && b.status === 'confirmado').length
  const newApps = db.applications.filter((a) => a.status === 'nova').length

  const [privePending, setPrivePending] = useState(0)
  const { pathname } = useLocation()
  // A cada troca de tela: pedidos novos ao concierge e candidaturas esperando resposta.
  const seesPrive = can('prive')
  useEffect(() => {
    if (seesPrive) void countPrivePending().then(setPrivePending)
  }, [pathname, seesPrive])

  const all = [
    { to: '/', label: 'Visão geral', icon: LayoutDashboard, end: true },
    { to: '/agendamentos', label: 'Agendamentos', icon: CalendarDays, count: todayCount },
    { to: '/comissoes', label: 'Comissões', icon: BadgePercent },
    { to: '/pagamentos', label: 'Pagamentos', icon: CreditCard },
    { to: '/repasses', label: 'Repasses', icon: Landmark },
    { section: 'Catálogo' },
    { to: '/profissionais', label: 'Profissionais', icon: Scissors },
    { to: '/servicos', label: 'Serviços', icon: Sparkles },
    { to: '/prive', label: 'Privé', icon: Gem, count: privePending },
    { section: 'Associação' },
    { to: '/loja', label: 'Loja', icon: ShoppingBag },
    { to: '/cursos', label: 'Cursos', icon: GraduationCap },
    { to: '/vagas', label: 'Vagas', icon: Briefcase, count: newApps },
    { section: 'Pessoas' },
    { to: '/usuarios', label: 'Usuários', icon: Users },
    { to: '/pontos', label: 'Pontos e níveis', icon: Medal },
    { section: 'Sistema' },
    { to: '/ajustes', label: 'Ajustes', icon: Settings },
  ] as const
  // Só as telas liberadas para quem entrou; seção sem nenhuma tela some junto.
  const open_ = all.filter((l) => 'section' in l || l.to === '/' || can(l.to.slice(1) as ModuleId | AdminModule))
  const links = open_.filter((l, i) => !('section' in l) || (open_[i + 1] && !('section' in open_[i + 1]!)))

  return (
    <div className="app">
      <div className="mobile-bar">
        <img src={logo} alt="Tesourinha Beauty" width={134} height={40} />
        <button className="btn icon dark" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>
          <Menu size={18} />
        </button>
      </div>
      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <Brand />
        <nav className="nav">
          {links.map((l, i) =>
            'section' in l ? (
              <div className="nav-label" key={i}>
                {l.section}
              </div>
            ) : (
              <NavLink key={l.to} to={l.to} end={'end' in l} onClick={() => setOpen(false)}>
                <l.icon size={18} />
                {l.label}
                {'count' in l && l.count > 0 && <span className="count">{l.count}</span>}
              </NavLink>
            ),
          )}
        </nav>
        <div className="sidebar-foot">
          <div className="avatar" style={{ width: 32, height: 32, fontSize: 12 }}>
            {(session ?? 'A')[0]!.toUpperCase()}
          </div>
          <div className="who">
            <div>{LEVELS[access?.level ?? 'admin'].label}</div>
            <div>{session}</div>
          </div>
          <button className="btn icon ghost" style={{ color: 'rgba(255,255,255,0.6)' }} onClick={logout} aria-label="Sair" title="Sair">
            <LogOut size={16} />
          </button>
        </div>
      </aside>
      <main className="main">
        {!remote && <DemoBanner />}
        {error && (
          <div className="badge b-red plain" style={{ display: 'block', padding: '10px 14px', borderRadius: 12, marginBottom: 16 }}>
            Não foi possível salvar no banco: {error}
          </div>
        )}
        <Outlet />
      </main>
    </div>
  )
}
