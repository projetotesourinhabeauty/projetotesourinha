import { CalendarClock, CheckCircle2, Copy, Eye, EyeOff, KeyRound, Link2, ShieldCheck, Store, Users } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { Badge, Field, PageHeader, Switch, useToast } from '../components/ui'
import {
  TOKEN_RE,
  brl,
  getSettings,
  getWebhookStatus,
  listAccounts,
  listAudit,
  listRefunds,
  redirectUrl,
  saveRules,
  saveSettings,
  saveWebhookSecret,
  testConnection,
  webhookUrl,
  when,
  type BookingRules,
  type PartnerAccount,
  type PaymentAudit,
  type PaymentSettings,
  type Refund,
  type SaveInput,
  type TestResult,
  type WebhookStatus,
} from '../data/payments'
import { useStore } from '../data/store'

/** Pagamentos: credenciais do Mercado Pago, regras de pagamento e cancelamento, parceiros e devoluções. */
export default function Payments() {
  const toast = useToast()
  const [s, setS] = useState<PaymentSettings | null>(null)
  const [accounts, setAccounts] = useState<PartnerAccount[]>([])
  const [audit, setAudit] = useState<PaymentAudit[]>([])
  const [refunds, setRefunds] = useState<Refund[]>([])
  const [webhook, setWebhook] = useState<WebhookStatus | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setError('')
      const [a, b, c, d, w] = await Promise.all([getSettings(), listAccounts(), listAudit(), listRefunds(), getWebhookStatus()])
      setS(a)
      setAccounts(b)
      setAudit(c)
      setRefunds(d)
      setWebhook(w)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const save = async (input: SaveInput, msg: string) => {
    await saveSettings(input)
    toast(msg)
    await load()
  }

  const partnersReady = !!(s?.clientId && s?.clientSecretSetAt)

  return (
    <>
      <PageHeader
        title="Pagamentos"
        subtitle="Conta do Mercado Pago da Tesourinha e regras de pagamento dos serviços. O token e a chave secreta ficam guardados criptografados no banco: depois de salvos, ninguém vê o valor de novo, nem pelo painel. Dá para trocar a qualquer momento."
      />

      {error && <div className="alert">{error}</div>}

      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <Kpi label="Conta da Tesourinha" icon={<KeyRound size={18} />} value={s?.tokenHint ? (s.tokenLive ? 'Produção' : 'Teste') : 'Não configurada'}>
          {s?.tokenHint ? `Token ${s.tokenHint} · trocado em ${when(s.tokenSetAt)}` : 'Sem token, a loja só aceita pagar na retirada'}
        </Kpi>
        <Kpi label="Divisão com parceiros" icon={<Link2 size={18} />} value={partnersReady ? 'Liberada' : 'Falta configurar'}>
          {partnersReady ? 'Profissionais já podem conectar o Mercado Pago no app Pro' : 'Preencha Client ID e Client Secret abaixo'}
        </Kpi>
        <Kpi label="Parceiros conectados" icon={<Users size={18} />} value={String(accounts.length)}>
          Recebem pelo app, com a comissão separada automaticamente
        </Kpi>
      </div>

      {s && (
        <div className="grid two" style={{ marginTop: 18, alignItems: 'start' }}>
          <TokenCard settings={s} onSave={save} />
          <PartnersCard settings={s} onSave={save} />
        </div>
      )}

      {s && (
        <SignatureCard
          settings={s}
          status={webhook}
          onSave={async (v) => {
            await saveWebhookSecret(v)
            toast(v ? 'Assinatura salva' : 'Assinatura removida')
            await load()
          }}
        />
      )}

      {s && (
        <div className="card card-pad" style={{ marginTop: 18, display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <Store size={22} style={{ color: 'var(--brand)', flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Cliente pode escolher pagar no local</h3>
            <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              Vale para profissionais que já conectaram o Mercado Pago. Desligado, a reserva com eles só é feita pagando pelo app (Pix ou cartão), e a comissão é sempre cobrada.
              Profissionais sem conta conectada continuam recebendo no local.
            </p>
          </div>
          <Switch
            on={s.allowPayLocal}
            label="Cliente pode escolher pagar no local"
            onChange={(v) => void save({ allowPayLocal: v }, v ? 'Pagar no local liberado' : 'Pagamento pelo app obrigatório').catch((e) => setError(e instanceof Error ? e.message : String(e)))}
          />
        </div>
      )}

      {s && (
        <RulesCard
          settings={s}
          onSave={async (r) => {
            await saveRules(r)
            toast('Regras de sinal e cancelamento salvas')
            await load()
          }}
        />
      )}

      <Accounts accounts={accounts} />
      <Refunds refunds={refunds} />
      <History entries={audit} />
    </>
  )
}

function Kpi({ label, value, icon, children }: { label: string; value: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi-top">
        <span>{label}</span>
        <div className="kpi-icon">{icon}</div>
      </div>
      <div className="kpi-value" style={{ fontSize: 24 }}>{value}</div>
      <div className="muted" style={{ fontSize: 12.5 }}>{children}</div>
    </div>
  )
}

function SecretInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [show, setShow] = useState(false)
  return (
    <div style={{ position: 'relative' }}>
      <input
        type={show ? 'text' : 'password'}
        value={value}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ paddingRight: 44, fontFamily: value ? 'ui-monospace, monospace' : undefined }}
      />
      <button
        type="button"
        className="btn ghost sm"
        aria-label={show ? 'Esconder' : 'Mostrar'}
        onClick={() => setShow((x) => !x)}
        style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', padding: 6 }}>
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  )
}

type Save = (input: SaveInput, msg: string) => Promise<void>

function TokenCard({ settings: s, onSave }: { settings: PaymentSettings; onSave: Save }) {
  const [token, setToken] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'remove'>('')
  const [test, setTest] = useState<TestResult | null>(null)

  const run = async (kind: 'save' | 'test' | 'remove', fn: () => Promise<void>) => {
    setErr('')
    setBusy(kind)
    try {
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  const doTest = () => run('test', async () => setTest(await testConnection()))
  const doSave = () =>
    run('save', async () => {
      const t = token.trim()
      if (!TOKEN_RE.test(t)) throw new Error('Access Token inválido: ele começa com APP_USR- (produção) ou TEST- (teste). Copie o valor inteiro.')
      await onSave({ accessToken: t }, s.tokenHint ? 'Token trocado' : 'Token salvo')
      setToken('')
      setTest(await testConnection().catch(() => null))
    })
  const doRemove = () => {
    if (!window.confirm('Remover o Access Token? A loja passa a aceitar só pagamento na retirada até um novo token ser salvo.')) return
    void run('remove', async () => {
      await onSave({ accessToken: '' }, 'Token removido')
      setTest(null)
    })
  }

  return (
    <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h3 style={{ margin: '0 0 4px', fontSize: 17 }}>Conta da Tesourinha no Mercado Pago</h3>
        <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
          Recebe os pedidos da loja. Também é a conta que recebe as comissões dos serviços.
        </p>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 14 }}>
        {s.tokenHint ? (
          <>
            <Badge tone={s.tokenLive ? 'green' : 'orange'}>{s.tokenLive ? 'Produção' : 'Teste'}</Badge>
            <code style={{ fontSize: 13 }}>{s.tokenHint}</code>
            <span className="muted">· salvo em {when(s.tokenSetAt)}</span>
          </>
        ) : (
          <Badge tone="gray">Nenhum token salvo</Badge>
        )}
      </div>

      <Field label={s.tokenHint ? 'Novo Access Token (substitui o atual)' : 'Access Token'}>
        <SecretInput value={token} onChange={setToken} placeholder="APP_USR-..." />
      </Field>

      {err && <div className="alert">{err}</div>}
      {test && (
        <div style={{ padding: '10px 12px', borderRadius: 10, fontSize: 13.5, background: test.token ? '#eefaf1' : '#fff0f0', color: test.token ? 'var(--green)' : 'var(--red)' }}>
          {test.token ? (
            <>
              <CheckCircle2 size={15} style={{ verticalAlign: -3, marginRight: 6 }} />
              Conectado à conta <strong>{test.account}</strong> ({test.live ? 'produção' : 'teste'}).
              {test.sameApp === false && <div style={{ color: '#b25e00', marginTop: 6 }}>Atenção: este token não parece ser do mesmo aplicativo do Client ID informado ao lado.</div>}
            </>
          ) : (
            test.error
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={!!busy || !token.trim()} onClick={() => void doSave()}>{busy === 'save' ? 'Salvando…' : s.tokenHint ? 'Trocar token' : 'Salvar token'}</button>
        <button className="btn" disabled={!!busy || !s.tokenHint} onClick={() => void doTest()}>{busy === 'test' ? 'Testando…' : 'Testar conexão'}</button>
        {s.tokenHint && <button className="btn ghost" style={{ marginLeft: 'auto', color: '#FF3B30' }} disabled={!!busy} onClick={doRemove}>Remover</button>}
      </div>

      <Help>
        No Mercado Pago, entre em <strong>Seu negócio › Configurações › Gestão e administração › Credenciais</strong> (ou em mercadopago.com.br/developers › Suas integrações › seu aplicativo).
        Copie o <strong>Access Token de produção</strong>, que começa com APP_USR-. Para testar sem dinheiro real, use o de teste (TEST-).
      </Help>
    </div>
  )
}

function PartnersCard({ settings: s, onSave }: { settings: PaymentSettings; onSave: Save }) {
  const toast = useToast()
  const [clientId, setClientId] = useState(s.clientId)
  const [secret, setSecret] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const url = redirectUrl()
  const changed = clientId.trim() !== s.clientId || !!secret.trim()

  const submit = async () => {
    setErr('')
    const id = clientId.trim()
    if (id && !/^\d{4,30}$/.test(id)) return setErr('Client ID inválido: ele tem só números.')
    setBusy(true)
    try {
      await onSave({ clientId: id, ...(secret.trim() ? { clientSecret: secret.trim() } : {}) }, 'Dados de conexão salvos')
      setSecret('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h3 style={{ margin: '0 0 4px', fontSize: 17 }}>Divisão automática com os parceiros</h3>
        <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
          Cada profissional conecta a própria conta do Mercado Pago no app Pro. No pagamento de um serviço, o Mercado Pago entrega a parte dele na conta dele e a comissão na conta da Tesourinha.
        </p>
      </div>

      <div className="fields-2">
        <Field label="Client ID">
          <input value={clientId} inputMode="numeric" placeholder="Só números" onChange={(e) => setClientId(e.target.value)} />
        </Field>
        <Field label={s.clientSecretSetAt ? `Client Secret (salvo em ${when(s.clientSecretSetAt)})` : 'Client Secret'}>
          <SecretInput value={secret} onChange={setSecret} placeholder={s.clientSecretSetAt ? '•••••••• (deixe vazio para manter)' : 'Chave secreta'} />
        </Field>
      </div>

      <Field label="URL de redirecionamento (cadastre no aplicativo do Mercado Pago)">
        <div style={{ display: 'flex', gap: 8 }}>
          <input readOnly value={url} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12.5 }} onFocus={(e) => e.target.select()} />
          <button
            className="btn"
            type="button"
            title="Copiar"
            onClick={() => void navigator.clipboard?.writeText(url).then(() => toast('URL copiada'))}>
            <Copy size={15} />
          </button>
        </div>
      </Field>

      {err && <div className="alert">{err}</div>}
      <div>
        <button className="btn primary" disabled={busy || !changed} onClick={() => void submit()}>{busy ? 'Salvando…' : 'Salvar'}</button>
      </div>

      <Help>
        Os dois ficam na mesma tela das credenciais, no aplicativo da Tesourinha no Mercado Pago. Ali, em <strong>Editar aplicativo</strong>, cole a URL de redirecionamento acima.
        Sem estes dados, os profissionais não conseguem conectar a conta e os serviços continuam pagos no local.
      </Help>
    </div>
  )
}

/** Assinatura secreta: garante que os avisos de pagamento vieram mesmo do Mercado Pago. */
function SignatureCard({ settings: s, status, onSave }: { settings: PaymentSettings; status: WebhookStatus | null; onSave: (secret: string) => Promise<void> }) {
  const toast = useToast()
  const [secret, setSecret] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const url = webhookUrl()
  const on = !!s.webhookSecretSetAt
  const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0)
  // O aviso mais recente desde que a chave foi salva foi recusado?
  const rejecting = on && at(status?.rejectedAt) > at(s.webhookSecretSetAt) && at(status?.rejectedAt) > at(status?.acceptedAt)

  const run = async (value: string) => {
    setErr('')
    setBusy(true)
    try {
      await onSave(value)
      setSecret('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card card-pad" style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <ShieldCheck size={22} style={{ color: 'var(--brand)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Assinatura dos avisos do Mercado Pago</h3>
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Com a assinatura salva, avisos de pagamento que não vieram do Mercado Pago são recusados. Sem ela, cada pagamento continua sendo conferido direto no Mercado Pago.
          </p>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 14 }}>
        <Badge tone={on ? 'green' : 'gray'}>{on ? 'Ligada' : 'Desligada'}</Badge>
        {on && <span className="muted">Salva em {when(s.webhookSecretSetAt)} · último aviso aceito: {when(status?.acceptedAt ?? null)}</span>}
      </div>
      {rejecting && (
        <div className="alert">
          O último aviso, em {when(status?.rejectedAt ?? null)}, foi recusado. Se há pagamentos feitos que não aparecem como pagos, a assinatura pode estar errada: copie de novo ou remova.
        </div>
      )}
      <div className="fields-2">
        <Field label={on ? 'Nova assinatura secreta (substitui a atual)' : 'Assinatura secreta'}>
          <SecretInput value={secret} onChange={setSecret} placeholder={on ? '••••••••' : 'Cole a chave gerada'} />
        </Field>
        <Field label="URL para cadastrar em Webhooks">
          <div style={{ display: 'flex', gap: 8 }}>
            <input readOnly value={url} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12.5 }} onFocus={(e) => e.target.select()} />
            <button className="btn" type="button" title="Copiar" onClick={() => void navigator.clipboard?.writeText(url).then(() => toast('URL copiada'))}>
              <Copy size={15} />
            </button>
          </div>
        </Field>
      </div>
      {err && <div className="alert">{err}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn primary" disabled={busy || !secret.trim()} onClick={() => void run(secret.trim())}>{busy ? 'Salvando…' : 'Salvar assinatura'}</button>
        {on && (
          <button
            className="btn ghost"
            style={{ marginLeft: 'auto', color: '#FF3B30' }}
            disabled={busy}
            onClick={() => {
              if (window.confirm('Remover a assinatura? Os avisos voltam a ser aceitos sem ela.')) void run('')
            }}>
            Remover
          </button>
        )}
      </div>
      <Help>
        No aplicativo da Tesourinha no Mercado Pago, abra <strong>Webhooks › Configurar notificação</strong>, cole a URL acima, marque o evento <strong>Pagamentos</strong> e salve. O Mercado Pago gera a assinatura secreta: copie e cole aqui.
      </Help>
    </div>
  )
}

function RulesCard({ settings: s, onSave }: { settings: PaymentSettings; onSave: (r: BookingRules) => Promise<void> }) {
  const initial: BookingRules = { depositMin: s.depositMin, depositMax: s.depositMax, freeCancelHours: s.freeCancelHours, paymentWindowMinutes: s.paymentWindowMinutes }
  const [f, setF] = useState(initial)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const changed = (Object.keys(initial) as (keyof BookingRules)[]).some((k) => f[k] !== initial[k])
  const num = (k: keyof BookingRules) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value === '' ? Number.NaN : Number(e.target.value) })
  const val = (n: number) => (Number.isFinite(n) ? n : '')

  const submit = async () => {
    setErr('')
    setBusy(true)
    try {
      await onSave(f)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card card-pad" style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <CalendarClock size={22} style={{ color: 'var(--brand)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Sinal, cancelamento e falta</h3>
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Cada profissional que recebe pelo app escolhe no app Pro: sem sinal, sinal de uma porcentagem (dentro dos limites abaixo) ou pagamento total na reserva.
            O sinal nunca fica abaixo da comissão. Cancelou dentro do prazo, ou o profissional cancelou: o cliente recebe tudo de volta. Cancelou depois do prazo ou faltou:
            o profissional fica com o sinal e o resto volta sozinho pelo Mercado Pago. Mudanças valem para reservas novas.
          </p>
        </div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        <Field label="Sinal mínimo (%)">
          <input type="number" min={0} max={100} step={1} value={val(f.depositMin)} onChange={num('depositMin')} />
        </Field>
        <Field label="Sinal máximo (%)">
          <input type="number" min={0} max={100} step={1} value={val(f.depositMax)} onChange={num('depositMax')} />
        </Field>
        <Field label="Cancelamento grátis até (horas antes)">
          <input type="number" min={0} max={168} step={1} value={val(f.freeCancelHours)} onChange={num('freeCancelHours')} />
        </Field>
        <Field label="Tempo para pagar (minutos)">
          <input type="number" min={10} max={1440} step={5} value={val(f.paymentWindowMinutes)} onChange={num('paymentWindowMinutes')} />
        </Field>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
        Tempo para pagar: quem escolhe pagar pelo app e não conclui o pagamento nesse prazo perde a reserva, e o horário volta a ficar livre. Em cancelamento tardio ou falta de quem
        escolheu um profissional sem sinal, vale o sinal mínimo.
      </p>
      {err && <div className="alert">{err}</div>}
      <div>
        <button className="btn primary" disabled={busy || !changed} onClick={() => void submit()}>{busy ? 'Salvando…' : 'Salvar regras'}</button>
      </div>
    </div>
  )
}

function Refunds({ refunds }: { refunds: Refund[] }) {
  const { db } = useStore()
  const name = (id: string) => db.professionals.find((p) => p.id === id)?.name ?? 'Profissional removido'
  const who: Record<string, string> = { cliente: 'Cliente cancelou', profissional: 'Profissional cancelou', admin: 'Admin cancelou', sistema: 'Pagamento fora do prazo' }
  const tone = { feito: 'green', pendente: 'orange', falhou: 'red' } as const
  const label = { feito: 'Devolvido', pendente: 'Em andamento', falhou: 'Falhou' } as const
  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div style={{ padding: '16px 18px 4px' }}>
        <h3 style={{ margin: 0, fontSize: 17 }}>Devoluções</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Horário</th>
              <th>Profissional</th>
              <th>Motivo</th>
              <th>Pago</th>
              <th>Ficou com o profissional</th>
              <th>Devolvido ao cliente</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {refunds.map((r) => (
              <tr key={r.bookingId}>
                <td className="muted" style={{ whiteSpace: 'nowrap' }}>{when(r.startsAt)}</td>
                <td style={{ fontWeight: 600 }}>{name(r.professionalId)}</td>
                <td>{r.status === 'nao_compareceu' ? 'Falta' : who[r.cancelledBy ?? ''] ?? 'Cancelado'}</td>
                <td>{brl(r.paid)}</td>
                <td>{brl(r.retained)}</td>
                <td style={{ fontWeight: 600 }}>{brl(r.amount)}</td>
                <td>
                  <Badge tone={tone[r.refundStatus]}>{label[r.refundStatus]}</Badge>
                  {r.refundStatus === 'feito' && <div className="muted" style={{ fontSize: 12 }}>{when(r.refundedAt)}</div>}
                  {r.refundStatus === 'falhou' && (
                    <div className="muted" style={{ fontSize: 12, maxWidth: 260 }}>
                      {r.error ?? 'Sem detalhe'} · {r.attempts} tentativa(s){r.attempts >= 6 ? '. Devolva pelo painel do Mercado Pago.' : '. Nova tentativa automática em até 15 min.'}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {refunds.length === 0 && <div className="empty">Nenhuma devolução ainda. Elas aparecem aqui quando um horário pago pelo app é cancelado ou tem falta.</div>}
      </div>
    </div>
  )
}

function Help({ children }: { children: ReactNode }) {
  return (
    <div className="muted" style={{ display: 'flex', gap: 8, fontSize: 12.5, lineHeight: 1.5, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      <ShieldCheck size={15} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>{children}</div>
    </div>
  )
}

function Accounts({ accounts }: { accounts: PartnerAccount[] }) {
  const { db } = useStore()
  const name = (id: string) => db.professionals.find((p) => p.id === id)?.name ?? 'Profissional removido'
  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div style={{ padding: '16px 18px 4px' }}>
        <h3 style={{ margin: 0, fontSize: 17 }}>Parceiros que recebem pelo app</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Profissional</th>
              <th>Conta no Mercado Pago</th>
              <th>Tipo</th>
              <th>Conectado em</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.professionalId}>
                <td style={{ fontWeight: 600 }}>{name(a.professionalId)}</td>
                <td className="muted">{a.nickname ?? '—'}</td>
                <td><Badge tone={a.live ? 'green' : 'orange'}>{a.live ? 'Produção' : 'Teste'}</Badge></td>
                <td className="muted">{when(a.connectedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {accounts.length === 0 && <div className="empty">Nenhum profissional conectou o Mercado Pago ainda. Eles fazem isso no app Pro, em Perfil › Receber pelo app.</div>}
      </div>
    </div>
  )
}

function History({ entries }: { entries: PaymentAudit[] }) {
  const describe = (e: PaymentAudit): string => {
    const b = e.before ?? {}
    const a = e.after ?? {}
    const out: string[] = []
    if (b.mp_token_set_at !== a.mp_token_set_at) {
      out.push(!a.mp_token_hint ? `Removeu o Access Token (${b.mp_token_hint ?? '—'})` : b.mp_token_hint ? `Trocou o Access Token: ${b.mp_token_hint} → ${a.mp_token_hint}` : `Salvou o Access Token ${a.mp_token_hint}`)
    }
    if (b.mp_client_secret_set_at !== a.mp_client_secret_set_at) out.push(a.mp_client_secret_set_at ? 'Trocou o Client Secret' : 'Removeu o Client Secret')
    if ((b.mp_webhook_secret_set_at ?? null) !== (a.mp_webhook_secret_set_at ?? null)) out.push(a.mp_webhook_secret_set_at ? 'Salvou a assinatura dos avisos' : 'Removeu a assinatura dos avisos')
    if ((b.mp_client_id ?? null) !== (a.mp_client_id ?? null)) out.push(`Client ID: ${b.mp_client_id ?? 'vazio'} → ${a.mp_client_id ?? 'vazio'}`)
    if (b.allow_pay_local !== a.allow_pay_local) out.push(a.allow_pay_local ? 'Liberou pagar no local' : 'Exigiu pagamento pelo app')
    if (b.deposit_min_percent !== a.deposit_min_percent || b.deposit_max_percent !== a.deposit_max_percent) {
      out.push(`Sinal: ${Number(b.deposit_min_percent ?? 0)}–${Number(b.deposit_max_percent ?? 0)}% → ${Number(a.deposit_min_percent ?? 0)}–${Number(a.deposit_max_percent ?? 0)}%`)
    }
    if (b.free_cancel_hours !== a.free_cancel_hours) out.push(`Cancelamento grátis: ${b.free_cancel_hours ?? '—'} h → ${a.free_cancel_hours} h antes`)
    if (b.payment_window_minutes !== a.payment_window_minutes) out.push(`Tempo para pagar: ${b.payment_window_minutes ?? '—'} → ${a.payment_window_minutes} min`)
    return out.join(' · ') || 'Alteração'
  }
  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div style={{ padding: '16px 18px 4px' }}>
        <h3 style={{ margin: 0, fontSize: 17 }}>Histórico</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 150 }}>Quando</th>
              <th style={{ width: 180 }}>Quem</th>
              <th>O que mudou</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="muted" style={{ whiteSpace: 'nowrap' }}>{when(e.at)}</td>
                <td>{e.actorName}</td>
                <td>{describe(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {entries.length === 0 && <div className="empty">Nenhuma alteração registrada ainda.</div>}
      </div>
      <p className="muted" style={{ padding: '12px 18px 16px', fontSize: 13, margin: 0 }}>
        O histórico guarda só o começo e o fim do token, nunca o valor completo.
      </p>
    </div>
  )
}
