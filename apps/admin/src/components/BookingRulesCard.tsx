import { CalendarClock } from 'lucide-react'
import { useState } from 'react'

import type { BookingRules, PaymentSettings } from '../data/payments'
import { Field } from './ui'

/** Sinal, cancelamento grátis e tempo para pagar (0021). */
export default function BookingRulesCard({ settings: s, onSave }: { settings: PaymentSettings; onSave: (r: BookingRules) => Promise<void> }) {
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
    <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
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
