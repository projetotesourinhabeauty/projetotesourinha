import { PawPrint, Gem, Store } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import BookingRulesCard from '../components/BookingRulesCard'
import TravelCommission from '../components/TravelCommission'
import { Field, PageHeader, Segmented, Switch, useToast } from '../components/ui'
import { getSettings, saveRules, saveSettings, when, type PaymentSettings } from '../data/payments'
import { getAppSettings, listSettingsAudit, saveAppSettings, type AppSettings, type Area, type SettingKey, type SettingsAudit } from '../data/settings'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const AREAS: { value: Area; label: string }[] = [
  { value: 'ligada', label: 'Ligada' },
  { value: 'em_breve', label: 'Em breve' },
  { value: 'desligada', label: 'Desligada' },
]

/** Ajustes: tudo que a equipe decide sem mexer no código. */
export default function Settings() {
  const toast = useToast()
  const [s, setS] = useState<AppSettings | null>(null)
  const [pay, setPay] = useState<PaymentSettings | null>(null)
  const [audit, setAudit] = useState<SettingsAudit[]>([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([getAppSettings(), getSettings(), listSettingsAudit()])
      setS(a)
      setPay(b)
      setAudit(c)
      setError('')
    } catch (e) {
      setError(message(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const save = async (patch: Partial<AppSettings>) => {
    await saveAppSettings(patch)
    toast('Ajustes salvos')
    await load()
  }
  const area = (key: 'pet_area' | 'prive_area', name: string) => (v: Area) => {
    if (v === s?.[key]) return
    if (v !== 'ligada' && !window.confirm(`${v === 'desligada' ? 'Desligar' : 'Marcar como "Em breve"'} ${name}?\n\nNinguém consegue fazer reservas novas nesta área. As reservas já feitas continuam valendo.`)) return
    save({ [key]: v }).catch((e) => setError(message(e)))
  }

  return (
    <>
      <PageHeader title="Ajustes" subtitle="Opções do app que a equipe decide. As mudanças valem na hora e ficam no histórico." />
      {error && <div className="alert">{error}</div>}
      {!s && !error && <div className="empty">Carregando…</div>}
      {s && pay && (
        <div style={{ display: 'grid', gap: 18 }}>
          <Title>Áreas do app</Title>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            <AreaCard icon={<PawPrint size={20} />} title="Pet Show" value={s.pet_area} onChange={area('pet_area', 'o Pet Show')}>Banho, tosa e cuidados para pets.</AreaCard>
            <AreaCard icon={<Gem size={20} />} title="Tesourinha Privé" value={s.prive_area} onChange={area('prive_area', 'a área Privé')}>
              Profissionais selecionados, horários reservados e concierge. <Link to="/prive">Ver pedidos e membros</Link>
            </AreaCard>
          </div>

          <Group title="Atendimento ao cliente" text="Aparece na Ajuda dos dois apps. Em branco, o contato não é mostrado." s={s} keys={['support_whatsapp', 'support_email']} onSave={save}>
            {(f) => (
              <Grid>
                <Phone label="WhatsApp" {...f('support_whatsapp')} />
                <Txt label="E-mail" placeholder="contato@…" {...f('support_email')} />
              </Grid>
            )}
          </Group>

          <Title>Reservas e pagamento</Title>
          <div className="card card-pad" style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
            <Store size={22} style={{ color: 'var(--brand)', flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Cliente pode escolher pagar no local</h3>
              <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                Vale para profissionais que já conectaram o Mercado Pago. Desligado, a reserva com eles só é feita pagando pelo app, e a comissão é sempre cobrada.
                Profissionais sem conta conectada continuam recebendo no local.
              </p>
            </div>
            <Switch
              on={pay.allowPayLocal}
              label="Cliente pode escolher pagar no local"
              onChange={(v) => void saveSettings({ allowPayLocal: v }).then(() => { toast(v ? 'Pagar no local liberado' : 'Pagamento pelo app obrigatório'); return load() }).catch((e) => setError(message(e)))}
            />
          </div>
          <BookingRulesCard settings={pay} onSave={async (r) => { await saveRules(r); toast('Regras de sinal e cancelamento salvas'); await load() }} />
          <div style={{ marginTop: -18 }}><TravelCommission onError={setError} /></div>
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            Outras opções: <Link to="/comissoes">taxas e campanhas</Link> · <Link to="/pagamentos">conta do Mercado Pago</Link> · <Link to="/pontos">pontos e níveis</Link> · <Link to="/servicos">serviços do catálogo</Link>
          </p>

          <Title>Pet Show</Title>
          <Group title="Lembretes e termo do tutor" text={`O tutor aceita o termo antes da primeira reserva. Se o texto mudar, todos precisam aceitar de novo. Versão atual: ${s.pet_term_version}.`} s={s} keys={['pet_vaccine_reminder_days', 'pet_term']} onSave={save}>
            {(f) => (
              <>
                <Grid><Num label="Avisar vacina a vencer (dias antes)" {...f('pet_vaccine_reminder_days')} /></Grid>
                <Long label="Termo de responsabilidade" {...f('pet_term')} />
              </>
            )}
          </Group>

          <Title>Tesourinha Privé</Title>
          <Group title="Concierge" text="O WhatsApp aparece só para membros. Sem número, os pedidos chegam pelo app, na tela Privé." s={s} keys={['concierge_whatsapp', 'concierge_hours', 'prive_guarantee_days']} onSave={save}>
            {(f) => (
              <Grid>
                <Phone label="WhatsApp do concierge" {...f('concierge_whatsapp')} />
                <Txt label="Horário de atendimento" placeholder="Ex.: seg. a sáb., 9h às 20h" {...f('concierge_hours')} />
                <Num label="Garantia Privé (dias depois do atendimento)" {...f('prive_guarantee_days')} />
              </Grid>
            )}
          </Group>
          <Group title="Quem entra como cliente" text="Basta um destes caminhos. Quem já é membro continua, mesmo se os critérios mudarem." s={s} keys={['prive_client_min_spent', 'prive_invites_per_member', 'prive_client_top_level', 'prive_open_booking']} onSave={save}>
            {(f) => (
              <>
                <Grid>
                  <Num label="Gasto em 12 meses (R$; vazio não vale)" optional {...f('prive_client_min_spent')} />
                  <Num label="Convites por membro" {...f('prive_invites_per_member')} />
                </Grid>
                <Check label="Nível máximo de pontos (Ouro) dá acesso" {...f('prive_client_top_level')} />
                <Check label="Qualquer cliente pode reservar pela área Privé, sem ser membro" {...f('prive_open_booking')} />
              </>
            )}
          </Group>
          <Group title="Critérios do profissional" text="Valem para a candidatura e são conferidos toda segunda-feira. Quem fica abaixo é avisado e tem o prazo abaixo para recuperar. Convidados pela curadoria não perdem o selo." s={s} keys={['prive_pro_min_rating', 'prive_pro_min_bookings', 'prive_pro_max_cancel', 'prive_grace_days']} onSave={save}>
            {(f) => (
              <Grid>
                <Num label="Nota mínima" step={0.1} {...f('prive_pro_min_rating')} />
                <Num label="Atendimentos concluídos" {...f('prive_pro_min_bookings')} />
                <Num label="Cancelamentos (até %)" step={0.5} {...f('prive_pro_max_cancel')} />
                <Num label="Prazo para recuperar (dias)" {...f('prive_grace_days')} />
              </Grid>
            )}
          </Group>
          <Group title="Termo de sigilo" text={`O profissional aceita ao se candidatar. Versão atual: ${s.prive_nda_version}. Quem já tem o selo não precisa aceitar de novo.`} s={s} keys={['prive_nda']} onSave={save}>
            {(f) => <Long label="Texto do termo" {...f('prive_nda')} />}
          </Group>

          <Title>Histórico</Title>
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead><tr><th style={{ width: 150 }}>Quando</th><th style={{ width: 180 }}>Quem</th><th>O que mudou</th></tr></thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id}>
                      <td className="muted" style={{ whiteSpace: 'nowrap' }}>{when(a.at)}</td>
                      <td>{a.actorName}</td>
                      <td>{a.changes.map((c) => <div key={c}>{c}</div>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {audit.length === 0 && <div className="empty">Nenhuma alteração registrada ainda.</div>}
            </div>
            <p className="muted" style={{ padding: '12px 18px 16px', fontSize: 13, margin: 0 }}>
              Mudanças em sinal, cancelamento e deslocamento ficam no histórico de <Link to="/pagamentos">Pagamentos</Link>.
            </p>
          </div>
        </div>
      )}
    </>
  )
}

const Title = ({ children }: { children: ReactNode }) => <h2 style={{ margin: '14px 0 -4px', fontSize: 20, letterSpacing: '-0.02em' }}>{children}</h2>
const Grid = ({ children }: { children: ReactNode }) => <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, alignItems: 'end' }}>{children}</div>

function AreaCard({ icon, title, value, onChange, children }: { icon: ReactNode; title: string; value: Area; onChange: (v: Area) => void; children: ReactNode }) {
  return (
    <div className="card card-pad" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
      <h3 style={{ margin: 0, fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>{icon} {title}</h3>
      <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{children}</p>
      <Segmented<Area> value={value} onChange={onChange} options={AREAS} />
    </div>
  )
}

/* ---------- Formulário de um grupo de ajustes ---------- */

interface Bind { value: unknown; onChange: (v: unknown) => void }

/** Guarda só o que a pessoa mudou; ao salvar, envia só isso. */
function Group({ title, text, s, keys, onSave, children }: { title: string; text: string; s: AppSettings; keys: SettingKey[]; onSave: (p: Partial<AppSettings>) => Promise<void>; children: (f: (k: SettingKey) => Bind) => ReactNode }) {
  const [draft, setDraft] = useState<Partial<Record<SettingKey, unknown>>>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const changed = keys.filter((k) => k in draft && draft[k] !== s[k])

  const submit = async () => {
    setErr('')
    setBusy(true)
    try {
      await onSave(Object.fromEntries(changed.map((k) => [k, draft[k]])))
      setDraft({})
    } catch (e) {
      setErr(message(e))
    }
    setBusy(false)
  }
  return (
    <div className="card card-pad" style={{ display: 'grid', gap: 14 }}>
      <div>
        <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>{title}</h3>
        <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{text}</p>
      </div>
      {children((k) => ({ value: k in draft ? draft[k] : s[k], onChange: (v) => setDraft((d) => ({ ...d, [k]: v })) }))}
      {err && <div className="alert">{err}</div>}
      <div><button className="btn primary" disabled={busy || !changed.length} onClick={() => void submit()}>{busy ? 'Salvando…' : 'Salvar'}</button></div>
    </div>
  )
}

const Txt = ({ label, placeholder, value, onChange }: Bind & { label: string; placeholder?: string }) => (
  <Field label={label}><input value={String(value ?? '')} placeholder={placeholder} onChange={(e) => onChange(e.target.value.trimStart() || null)} /></Field>
)
const Phone = ({ label, value, onChange }: Bind & { label: string }) => {
  const d = String(value ?? '')
  const shown = d.length > 6 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : d
  return <Field label={label}><input type="tel" value={shown} placeholder="(11) 90000-0000" onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 11) || null)} /></Field>
}
const Num = ({ label, step = 1, optional, value, onChange }: Bind & { label: string; step?: number; optional?: boolean }) => (
  <Field label={label}>
    <input type="number" min={0} step={step} value={typeof value === 'number' ? value : ''} onChange={(e) => onChange(e.target.value === '' ? (optional ? null : '') : Number(e.target.value))} />
  </Field>
)
const Long = ({ label, value, onChange }: Bind & { label: string }) => (
  <Field label={label}><textarea rows={10} maxLength={8000} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} /></Field>
)
const Check = ({ label, value, onChange }: Bind & { label: string }) => (
  <div className="check-row" style={{ gap: 12 }}>{label}<Switch on={!!value} label={label} onChange={onChange} /></div>
)
