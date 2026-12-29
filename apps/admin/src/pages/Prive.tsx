import { Plus, Send } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { Avatar, Badge, CanEdit, Drawer, Field, PageHeader, Segmented, useCanEdit, useToast, type Tone } from '../components/ui'
import { when } from '../data/payments'
import {
  createInvite, decideApplication, loadPrive, replyRequest, setPriveMember, setPrivePro, setRequestStatus,
  type ConciergeRequest, type PriveApplication, type PriveData, type RequestStatus,
} from '../data/prive'
import { fmtDate, useStore } from '../data/store'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
type Tab = 'pedidos' | 'candidaturas' | 'profissionais' | 'membros' | 'convites'
const KIND: Record<ConciergeRequest['kind'], string> = { noiva: 'Noiva', evento: 'Evento', viagem: 'Viagem', outro: 'Outro pedido', garantia: 'Garantia Privé' }
const REQ: Record<RequestStatus, { label: string; tone: Tone }> = {
  novo: { label: 'Novo', tone: 'orange' },
  em_andamento: { label: 'Em andamento', tone: 'blue' },
  concluido: { label: 'Concluído', tone: 'green' },
  cancelado: { label: 'Cancelado', tone: 'gray' },
}
const APP: Record<PriveApplication['status'], { label: string; tone: Tone }> = {
  pendente: { label: 'Esperando você', tone: 'orange' },
  aprovada: { label: 'Aprovada', tone: 'green' },
  recusada: { label: 'Recusada', tone: 'gray' },
}
const SOURCE = { equipe: 'Convite da equipe', convite: 'Convite de membro', pontos: 'Nível de pontos', gasto: 'Gasto em 12 meses' }

/** Tesourinha Privé: concierge, curadoria dos profissionais, membros e convites. */
export default function Prive() {
  const { db, can } = useStore()
  const canEdit = useCanEdit()
  const toast = useToast()
  const [d, setD] = useState<PriveData | null>(null)
  const [tab, setTab] = useState<Tab>('pedidos')
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [app, setApp] = useState<PriveApplication | null>(null)
  const [pick, setPick] = useState('')

  const load = useCallback(async () => {
    try {
      setD(await loadPrive())
      setError('')
    } catch (e) {
      setError(message(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const run = async (action: Promise<unknown>, msg: string) => {
    try {
      await action
      toast(msg)
      await load()
      return true
    } catch (e) {
      setError(message(e))
      return false
    }
  }
  const user = (id: string | null) => db.users.find((u) => u.id === id)
  const pro = (id: string) => db.professionals.find((p) => p.id === id)
  const change = (t: Tab) => {
    setTab(t)
    setPick('')
  }

  const newReqs = d?.requests.filter((r) => r.status === 'novo').length ?? 0
  const pending = d?.applications.filter((a) => a.status === 'pendente').length ?? 0
  const request = d?.requests.find((r) => r.id === openId)
  const inSeal = new Set(d?.pros.map((p) => p.professionalId))
  const inClub = new Set(d?.members.filter((m) => m.active).map((m) => m.userId))
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR')

  return (
    <>
      <PageHeader title="Tesourinha Privé" subtitle="Concierge, curadoria dos profissionais e membros.">
        {can('ajustes') && <Link className="btn" to="/ajustes">Critérios e concierge em Ajustes</Link>}
      </PageHeader>
      {error && <div className="alert" style={{ marginBottom: 14 }}>{error}</div>}
      <div style={{ marginBottom: 14, overflowX: 'auto' }}>
        <Segmented<Tab>
          value={tab}
          onChange={change}
          options={[
            { value: 'pedidos', label: `Concierge${newReqs ? ` (${newReqs})` : ''}` },
            { value: 'candidaturas', label: `Candidaturas${pending ? ` (${pending})` : ''}` },
            { value: 'profissionais', label: 'Profissionais' },
            { value: 'membros', label: 'Membros' },
            { value: 'convites', label: 'Convites' },
          ]}
        />
      </div>

      {!d ? (
        !error && <div className="empty">Carregando…</div>
      ) : (
        <div className="card">
          {canEdit && tab === 'profissionais' && (
            <div className="toolbar">
              <select className="inline" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Profissional">
                <option value="">Convidar um profissional…</option>
                {db.professionals.filter((p) => p.active && !inSeal.has(p.id)).sort(byName).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn primary" disabled={!pick} onClick={() => void run(setPrivePro(pick, true), 'Selo Privé entregue').then((ok) => ok && setPick(''))}><Plus size={16} /> Dar o selo</button>
              <span className="muted" style={{ fontSize: 13 }}>Convidados pela curadoria não precisam atingir os critérios.</span>
            </div>
          )}
          {canEdit && tab === 'membros' && (
            <div className="toolbar">
              <select className="inline" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Cliente">
                <option value="">Incluir um cliente…</option>
                {db.users.filter((u) => !u.id.startsWith('encaixe:') && !inClub.has(u.id)).sort(byName).map((u) => <option key={u.id} value={u.id}>{u.name}{u.email ? ` (${u.email})` : ''}</option>)}
              </select>
              <button className="btn primary" disabled={!pick} onClick={() => void run(setPriveMember(pick, true), 'Membro incluído').then((ok) => ok && setPick(''))}><Plus size={16} /> Incluir</button>
            </div>
          )}
          {canEdit && tab === 'convites' && (
            <div className="toolbar">
              <label className="search"><input value={pick} maxLength={120} onChange={(e) => setPick(e.target.value)} placeholder="Para quem é (opcional)" /></label>
              <button className="btn primary" onClick={() => void run(createInvite(pick), 'Convite criado').then((ok) => ok && setPick(''))}><Plus size={16} /> Criar convite</button>
              <span className="muted" style={{ fontSize: 13 }}>A pessoa digita o código na área Privé do app. Vale por 60 dias, uma vez.</span>
            </div>
          )}
          <div className="table-wrap">
            <table>
              {tab === 'pedidos' && (
                <>
                  <thead><tr><th>Cliente</th><th>Pedido</th><th>Última mensagem</th><th>Situação</th><th className="right"></th></tr></thead>
                  <tbody>
                    {d.requests.map((r) => (
                      <tr key={r.id}>
                        <td><Person name={user(r.userId)?.name ?? 'Cliente'} sub={user(r.userId)?.phone} /></td>
                        <td>{KIND[r.kind]}<div className="muted" style={{ fontSize: 12.5 }}>{[r.wantedOn && fmtDate(r.wantedOn), r.area].filter(Boolean).join(' · ')}</div></td>
                        <td className="muted">{(r.messages.at(-1)?.body ?? '').slice(0, 90)}<div style={{ fontSize: 12 }}>{when(r.updatedAt)}</div></td>
                        <td><Badge tone={REQ[r.status].tone}>{REQ[r.status].label}</Badge></td>
                        <td className="right"><button className="btn sm" onClick={() => setOpenId(r.id)}>Abrir</button></td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {tab === 'candidaturas' && (
                <>
                  <thead><tr><th>Profissional</th><th>Avaliação</th><th>Enviada em</th><th>Situação</th><th className="right"></th></tr></thead>
                  <tbody>
                    {d.applications.map((a) => (
                      <tr key={a.id}>
                        <td><Person name={pro(a.professionalId)?.name ?? 'Profissional'} sub={pro(a.professionalId)?.role} src={pro(a.professionalId)?.imageUrl} /></td>
                        <td>{pro(a.professionalId)?.rating.toFixed(1)} <span className="muted">({pro(a.professionalId)?.reviewsCount})</span></td>
                        <td className="muted">{when(a.createdAt)}</td>
                        <td><Badge tone={APP[a.status].tone}>{APP[a.status].label}</Badge></td>
                        <td className="right"><button className="btn sm" onClick={() => setApp(a)}>{canEdit && a.status === 'pendente' ? 'Analisar' : 'Ver'}</button></td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {tab === 'profissionais' && (
                <>
                  <thead><tr><th>Profissional</th><th>Desde</th><th>Situação</th><th className="right"></th></tr></thead>
                  <tbody>
                    {d.pros.map((p) => {
                      const name = pro(p.professionalId)?.name ?? 'Profissional'
                      return (
                        <tr key={p.professionalId}>
                          <td><Person name={name} sub={pro(p.professionalId)?.role} src={pro(p.professionalId)?.imageUrl} /></td>
                          <td className="muted">{when(p.since)}</td>
                          <td>{p.belowSince ? <Badge tone="red">Abaixo dos critérios desde {when(p.belowSince).slice(0, 10)}</Badge> : <Badge tone="green">{p.exempt ? 'Convidado' : 'Em dia'}</Badge>}</td>
                          <td className="right"><CanEdit><button className="btn sm" onClick={() => window.confirm(`Tirar o selo Privé de ${name}?\n\nO perfil sai da área Privé e a pessoa é avisada. Reservas já feitas continuam valendo.`) && void run(setPrivePro(p.professionalId, false), 'Selo retirado')}>Tirar o selo</button></CanEdit></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </>
              )}
              {tab === 'membros' && (
                <>
                  <thead><tr><th>Cliente</th><th>Entrou por</th><th>Desde</th><th>Situação</th><th className="right"></th></tr></thead>
                  <tbody>
                    {d.members.map((m) => {
                      const name = user(m.userId)?.name ?? 'Cliente'
                      return (
                        <tr key={m.userId}>
                          <td><Person name={name} sub={user(m.userId)?.email} /></td>
                          <td>{SOURCE[m.source]}{m.source === 'convite' && <div className="muted" style={{ fontSize: 12.5 }}>de {user(m.invitedBy)?.name ?? 'membro'}</div>}</td>
                          <td className="muted">{when(m.since)}</td>
                          <td><Badge tone={m.active ? 'green' : 'gray'}>{m.active ? 'Ativo' : 'Retirado'}</Badge></td>
                          <td className="right">
                            {!canEdit ? null : m.active
                              ? <button className="btn sm" onClick={() => window.confirm(`Retirar ${name} do Privé?\n\nA pessoa perde o acesso e só volta se você incluir de novo.`) && void run(setPriveMember(m.userId, false), 'Membro retirado')}>Retirar</button>
                              : <button className="btn sm" onClick={() => void run(setPriveMember(m.userId, true), 'Membro de volta')}>Trazer de volta</button>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </>
              )}
              {tab === 'convites' && (
                <>
                  <thead><tr><th>Código</th><th>Criado por</th><th>Para</th><th>Situação</th></tr></thead>
                  <tbody>
                    {d.invites.map((i) => (
                      <tr key={i.code}>
                        <td><code style={{ fontSize: 15 }}>{i.code}</code></td>
                        <td>{i.fromTeam ? 'Equipe' : user(i.createdBy)?.name ?? 'Membro'}</td>
                        <td className="muted">{i.note}</td>
                        <td>{i.usedBy ? <Badge tone="green">Usado por {user(i.usedBy)?.name ?? 'cliente'}</Badge> : new Date(i.expiresAt) < new Date() ? <Badge tone="gray">Vencido</Badge> : <Badge tone="blue">Vale até {when(i.expiresAt).slice(0, 10)}</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
            {{ pedidos: d.requests, candidaturas: d.applications, profissionais: d.pros, membros: d.members, convites: d.invites }[tab].length === 0 && <div className="empty">Nada por aqui ainda.</div>}
          </div>
        </div>
      )}

      {request && (
        <RequestDrawer
          key={request.id}
          r={request}
          name={user(request.userId)?.name ?? 'Cliente'}
          onClose={() => setOpenId(null)}
          onSend={(text) => run(replyRequest(request.id, text), 'Resposta enviada')}
          onStatus={(st) => void run(setRequestStatus(request.id, st), 'Situação atualizada')}
        />
      )}
      {app && (
        <ApplicationDrawer
          a={app}
          name={pro(app.professionalId)?.name ?? 'Profissional'}
          onClose={() => setApp(null)}
          onDecide={async (ok, note) => {
            if (await run(decideApplication(app.id, ok, note), ok ? 'Candidatura aprovada' : 'Candidatura recusada')) setApp(null)
          }}
        />
      )}
    </>
  )
}

const Person = ({ name, sub, src }: { name: string; sub?: string; src?: string }) => (
  <div className="cell-main"><Avatar name={name} color="#3A3A3C" src={src} /><div><div className="t">{name}</div><div className="s">{sub}</div></div></div>
)

function RequestDrawer({ r, name, onClose, onSend, onStatus }: { r: ConciergeRequest; name: string; onClose: () => void; onSend: (t: string) => Promise<boolean>; onStatus: (s: RequestStatus) => void }) {
  const canEdit = useCanEdit()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    if (await onSend(text.trim())) setText('')
    setBusy(false)
  }
  return (
    <Drawer
      open
      title={`${KIND[r.kind]} · ${name}`}
      onClose={onClose}
      footer={canEdit && <button className="btn primary" disabled={busy || !text.trim()} onClick={() => void send()}><Send size={15} /> {busy ? 'Enviando…' : 'Responder'}</button>}>
      <Field label="Situação">
        <select value={r.status} disabled={!canEdit} onChange={(e) => onStatus(e.target.value as RequestStatus)}>
          {(Object.keys(REQ) as RequestStatus[]).map((s) => <option key={s} value={s}>{REQ[s].label}</option>)}
        </select>
      </Field>
      {(r.wantedOn || r.area) && <p className="muted" style={{ margin: 0 }}>{[r.wantedOn && `Para ${fmtDate(r.wantedOn)}`, r.area].filter(Boolean).join(' · ')}</p>}
      <div style={{ display: 'grid', gap: 8 }}>
        {r.messages.map((m) => (
          <div key={m.id} style={{ justifySelf: m.fromTeam ? 'end' : 'start', maxWidth: '85%', padding: '10px 14px', borderRadius: 14, background: m.fromTeam ? 'var(--brand)' : 'var(--muted)', color: m.fromTeam ? '#fff' : 'inherit', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14, lineHeight: 1.45 }}>
            {m.body}
            <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 4 }}>{when(m.at)}</div>
          </div>
        ))}
      </div>
      <CanEdit><Field label="Sua resposta"><textarea rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="O cliente recebe no app" /></Field></CanEdit>
    </Drawer>
  )
}

function ApplicationDrawer({ a, name, onClose, onDecide }: { a: PriveApplication; name: string; onClose: () => void; onDecide: (ok: boolean, note: string) => Promise<void> }) {
  const pending = useCanEdit() && a.status === 'pendente'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const decide = async (ok: boolean) => {
    setBusy(true)
    await onDecide(ok, note)
    setBusy(false)
  }
  return (
    <Drawer
      open
      title={`Candidatura de ${name}`}
      onClose={onClose}
      footer={pending && (
        <>
          <button className="btn ghost" disabled={busy} onClick={() => void decide(false)}>Recusar</button>
          <button className="btn primary" disabled={busy} onClick={() => void decide(true)}>Aprovar</button>
        </>
      )}>
      <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{a.message}</p>
      {a.portfolio && <Field label="Portfólio"><div style={{ overflowWrap: 'anywhere' }}>{a.portfolio}</div></Field>}
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Atingiu os critérios e aceitou o termo de sigilo em {when(a.createdAt)}.</p>
      {pending
        ? <Field label="Recado para o profissional (opcional, enviado se você recusar)"><textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        : <p style={{ margin: 0 }}>{APP[a.status].label}{a.note ? `: ${a.note}` : ''}</p>}
    </Drawer>
  )
}
