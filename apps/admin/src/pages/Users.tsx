import { Download, ShieldCheck, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'

import { AccessDrawer } from '../components/AccessDrawer'
import { Avatar, Badge, PageHeader, SearchInput, Segmented, type Tone } from '../components/ui'
import { fmtDate, useStore, type AdminUser } from '../data/store'
import { LEVELS, levelOf, MODULES } from '../data/team'

const ROLE_TONE: Record<AdminUser['role'], Tone> = { cliente: 'blue', aluno: 'orange', profissional: 'green', admin: 'gray' }

export default function UsersPage() {
  const { db, uid, can } = useStore()
  const isAdmin = can('equipe')
  const showBookings = can('agendamentos') || can('repasses')
  // undefined: fechada; null: acesso novo
  const [access, setAccess] = useState<AdminUser | null | undefined>()
  const [q, setQ] = useState('')
  const [role, setRole] = useState<AdminUser['role'] | 'todos' | 'equipe'>('todos')

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase()
    return db.users
      .filter((u) => role === 'todos' || (role === 'equipe' ? levelOf(u) : u.role === role))
      .filter((u) => !query || `${u.name} ${u.email} ${u.city}`.toLowerCase().includes(query))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [db, q, role])

  const exportCsv = () => {
    const header = 'nome,email,telefone,cidade,perfil,cadastro'
    const lines = rows.map((u) => [u.name, u.email, u.phone, u.city, u.role, u.createdAt].map((v) => `"${v}"`).join(','))
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'usuarios-tesourinha.csv'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <>
      <PageHeader title="Usuários" subtitle={`${db.users.length} pessoas cadastradas no app`}>
        <button className="btn" onClick={exportCsv}><Download size={15} /> Exportar CSV</button>
        {isAdmin && <button className="btn primary" onClick={() => setAccess(null)}><UserPlus size={16} /> Novo acesso ao painel</button>}
      </PageHeader>
      <div className="card">
        <div className="toolbar">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar nome, e-mail ou bairro" />
          <Segmented<AdminUser['role'] | 'todos' | 'equipe'>
            value={role}
            onChange={setRole}
            options={[
              { value: 'todos', label: 'Todos' },
              { value: 'cliente', label: 'Clientes' },
              { value: 'aluno', label: 'Alunos' },
              { value: 'profissional', label: 'Profissionais' },
              ...(isAdmin ? [{ value: 'equipe' as const, label: 'Equipe do painel' }] : []),
            ]}
          />
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Contato</th>
                <th>Bairro</th>
                <th>Perfil</th>
                {showBookings && <th>Agendamentos</th>}
                <th>Cadastro</th>
                {isAdmin && <th className="right">Painel</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="cell-main">
                      <Avatar name={u.name} color="#3A3A3C" />
                      <span className="t">{u.name}</span>
                    </div>
                  </td>
                  <td>
                    <div>{u.email}</div>
                    <div className="muted" style={{ fontSize: 12.5 }}>{u.phone}</div>
                  </td>
                  <td className="muted">{u.city}</td>
                  <td>
                    <Badge tone={ROLE_TONE[u.role]}>{u.role === 'admin' ? 'administrador' : u.role}</Badge>
                    {u.team && (
                      <div style={{ marginTop: 4 }}>
                        <Badge tone="gray" plain>{LEVELS[u.team.level].label}</Badge>
                        {u.team.level === 'operador' && <div className="muted" style={{ fontSize: 12.5 }}>{MODULES.filter((m) => u.team!.modules[m.id]).map((m) => m.label).join(', ')}</div>}
                      </div>
                    )}
                  </td>
                  {showBookings && <td>{db.bookings.filter((b) => b.userId === u.id).length}</td>}
                  <td className="muted">{fmtDate(u.createdAt)}</td>
                  {isAdmin && (
                    <td className="right">
                      {u.id === uid ? (
                        <span className="muted">Você</span>
                      ) : (
                        !u.id.startsWith('encaixe:') && <button className="btn sm" onClick={() => setAccess(u)}><ShieldCheck size={13} /> {levelOf(u) ? 'Mudar acesso' : 'Dar acesso'}</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <div className="empty">Nenhum usuário encontrado.</div>}
        </div>
      </div>
      {access !== undefined && <AccessDrawer key={access?.id ?? 'novo'} user={access} onClose={() => setAccess(undefined)} />}
    </>
  )
}
