import { ArrowRight } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { Field, useToast } from '../components/ui'
import { useStore } from '../data/store'
import logo from '../shared/logo-horizontal.webp'

/** Primeira entrada de uma conta criada pelo painel: troca a senha provisória pela da própria pessoa. */
export default function NewPassword() {
  const { changePassword, logout, session } = useStore()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) return setError('Use pelo menos 8 caracteres.')
    if (password !== again) return setError('As senhas não são iguais.')
    setBusy(true)
    setError('')
    try {
      await changePassword(password)
      toast('Senha criada')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <div className="login-art">
        <img src={logo} alt="Tesourinha Beauty" width={260} height={77} />
        <h2>
          Boas-vindas à <em>equipe</em>.
        </h2>
        <p style={{ color: 'rgba(255,255,255,0.6)', margin: 0 }}>Associação Tesourinha · Qualificação · Oportunidade · Impacto social</p>
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <div>
            <h1>Crie sua senha</h1>
            <p className="muted" style={{ margin: '6px 0 12px' }}>A senha que você recebeu é provisória. Escolha uma só sua para continuar.</p>
          </div>
          <input type="email" value={session ?? ''} autoComplete="username" readOnly hidden />
          <Field label="Nova senha"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="8 caracteres ou mais" autoFocus /></Field>
          <Field label="Repita a senha"><input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></Field>
          {error && <div className="alert" role="alert">{error}</div>}
          <button className="btn primary" disabled={busy} style={{ height: 46, borderRadius: 14, fontSize: 15 }}>{busy ? 'Salvando…' : 'Salvar e entrar'} <ArrowRight size={16} /></button>
          <button type="button" className="btn ghost" onClick={logout}>Sair</button>
        </form>
      </div>
    </div>
  )
}
