import { Copy, KeyRound } from 'lucide-react'
import { useState } from 'react'

import { useStore, type AdminUser } from '../data/store'
import { LEVELS, levelOf, MODULES, newTempPassword, type Level, type ModuleId, type Modules } from '../data/team'
import { Drawer, Field, useToast } from './ui'

/** Dá, muda ou retira o acesso de alguém ao painel. Sem `user`, começa pelo e-mail. */
export function AccessDrawer({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const { db, uid, setAccess, addMember } = useStore()
  const toast = useToast()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const typed = email.trim().toLowerCase()
  // Quem já tem conta no app recebe o acesso nela, com a senha que já usa.
  const target = user ?? (typed ? db.users.find((u) => u.email.toLowerCase() === typed) : undefined)
  const current = user ? levelOf(user) : null
  const [level, setLevel] = useState<Level>(current ?? 'operador')
  const [modules, setModules] = useState<Modules>(user?.team?.modules ?? {})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null)

  const self = !!uid && target?.id === uid
  // Pelo e-mail só entra quem ainda não é da equipe: evita rebaixar alguém sem querer.
  const already = !user && !self && target ? levelOf(target) : null
  const valid =
    !self && !already && (level !== 'operador' || Object.keys(modules).length > 0) && (target || (name.trim().length > 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed)))

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setErr('')
    try {
      await action()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const save = () => {
    const who = target?.name ?? name.trim()
    if (level === 'admin' && current !== 'admin' && !window.confirm(`Dar acesso total a ${who}?\n\nA pessoa poderá mudar comissões e pagamentos, e também criar ou retirar administradores.`)) return
    void run(async () => {
      if (target) {
        await setAccess(target.id, level, level === 'operador' ? modules : {})
        toast('Acesso salvo')
        onClose()
      } else {
        const password = await addMember(name.trim(), typed, level, level === 'operador' ? modules : {})
        setCreated({ email: typed, password })
      }
    })
  }
  const revoke = () => {
    if (!target || !window.confirm(`Retirar o acesso de ${target.name} ao painel?\n\nVale na hora. A conta da pessoa no app continua normal.`)) return
    void run(async () => {
      await setAccess(target.id, null, {})
      toast('Acesso retirado')
      onClose()
    })
  }
  const setModule = (id: ModuleId, v: '' | 'ver' | 'editar') =>
    setModules((old) => {
      const next = { ...old }
      if (v) next[id] = v
      else delete next[id]
      return next
    })

  if (created) {
    const text = `Painel Tesourinha Beauty\n${window.location.origin}${import.meta.env.BASE_URL}\nE-mail: ${created.email}\nSenha provisória: ${created.password}`
    return (
      <Drawer open title="Senha provisória" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Pronto</button>}>
        <p style={{ margin: 0, lineHeight: 1.5 }}>Envie estes dados só para a pessoa. Na primeira entrada, ela cria a própria senha.</p>
        <pre style={{ margin: 0, padding: 14, borderRadius: 12, background: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</pre>
        <div><button className="btn" onClick={() => void navigator.clipboard.writeText(text).then(() => toast('Copiado'), () => setErr('Não foi possível copiar. Selecione o texto acima.'))}><Copy size={15} /> Copiar</button></div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Esta senha não aparece de novo depois que você fechar.</p>
        {err && <div className="alert">{err}</div>}
      </Drawer>
    )
  }

  return (
    <Drawer
      open
      title={user ? `Acesso de ${user.name}` : 'Novo acesso ao painel'}
      onClose={onClose}
      footer={
        <>
          {current && !self && <button className="btn ghost danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={revoke}>Retirar acesso</button>}
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={busy || !valid} onClick={save}>{busy ? 'Salvando…' : target ? 'Salvar' : 'Criar acesso'}</button>
        </>
      }>
      {!user && (
        <>
          <Field label="E-mail"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pessoa@exemplo.com" autoComplete="off" autoFocus /></Field>
          {already || self ? null : target ? (
            <div className="check-row"><span>Já tem conta no app: <strong>{target.name}</strong>. Vai entrar com a senha que já usa.</span></div>
          ) : (
            <Field label="Nome"><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field>
          )}
        </>
      )}
      {already && <div className="alert">{target?.name} já faz parte da equipe ({LEVELS[already].label}). Use “Mudar acesso” na lista.</div>}
      {self && <div className="alert">Você não pode mudar o próprio acesso. Peça a outro administrador.</div>}
      <div role="radiogroup" aria-label="Nível de acesso" style={{ display: 'grid', gap: 8 }}>
        {(Object.keys(LEVELS) as Level[]).map((l) => (
          <label key={l} className={`level ${level === l ? 'on' : ''}`}>
            <input type="radio" name="nivel" checked={level === l} disabled={self} onChange={() => setLevel(l)} />
            <span><strong>{LEVELS[l].label}</strong><br /><span className="muted" style={{ fontSize: 13 }}>{LEVELS[l].hint}</span></span>
          </label>
        ))}
      </div>
      {level === 'operador' && (
        <div style={{ display: 'grid', gap: 8 }}>
          <strong style={{ fontSize: 14 }}>Telas liberadas</strong>
          {MODULES.map((m) => (
            <div key={m.id} className="check-row" style={{ gap: 12 }}>
              <span>{m.label}<br /><span className="muted" style={{ fontSize: 12.5, fontWeight: 400 }}>{m.hint}</span></span>
              <select className="inline" aria-label={`Acesso a ${m.label}`} value={modules[m.id] ?? ''} onChange={(e) => setModule(m.id, e.target.value as '' | 'ver' | 'editar')}>
                <option value="">Sem acesso</option>
                <option value="ver">Só ver</option>
                {!('viewOnly' in m) && <option value="editar">Ver e editar</option>}
              </select>
            </div>
          ))}
        </div>
      )}
      {user && current && !self && (
        <div>
          <button className="btn sm" disabled={busy} onClick={() => void run(async () => setCreated({ email: user.email, password: await newTempPassword(user.id) }))}><KeyRound size={13} /> Gerar outra senha provisória</button>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 12.5 }}>Só para quem ainda não entrou e criou a própria senha.</p>
        </div>
      )}
      {err && <div className="alert" role="alert">{err}</div>}
    </Drawer>
  )
}
