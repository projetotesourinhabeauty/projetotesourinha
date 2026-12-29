import { Download, Landmark, Percent, Receipt, Wallet } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { Badge, PageHeader } from '../components/ui'
import { brl, when } from '../data/payments'
import { downloadCsv, listPartnerLines, listPartnerTotals, type PartnerLine, type PartnerTotals } from '../data/statements'
import { supabase } from '../data/supabase'
import { useStore } from '../data/store'

const thisMonth = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const RELEASE: Record<string, { label: string; tone: 'green' | 'orange' | 'gray' | 'blue' }> = {
  liberado: { label: 'Liberado', tone: 'green' },
  a_liberar: { label: 'A liberar', tone: 'orange' },
  aguardando: { label: 'Aguardando MP', tone: 'gray' },
  devolvido: { label: 'Devolvido', tone: 'gray' },
}

/** Repasses: extrato de cada parceiro no mês (bruto, comissão, taxa, líquido e data do repasse). */
export default function Statements() {
  const { db } = useStore()
  const [month, setMonth] = useState(thisMonth())
  const [rows, setRows] = useState<PartnerTotals[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [lines, setLines] = useState<PartnerLine[] | null>(null)
  const [error, setError] = useState('')

  const proName = (id: string) => db.professionals.find((p) => p.id === id)?.name ?? 'Profissional removido'
  const svcName = (id: string) => db.services.find((s) => s.id === id)?.name ?? 'Serviço'
  const userName = (id: string | null) => (id && db.users.find((u) => u.id === id)?.name) || 'Cliente'

  const load = useCallback(async (m: string) => {
    try {
      setError('')
      setRows(await listPartnerTotals(m))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setRows([])
    }
  }, [])
  useEffect(() => {
    void load(month)
  }, [load, month])

  const openPartner = async (id: string) => {
    if (open === id) {
      setOpen(null)
      return
    }
    setOpen(id)
    setLines(null)
    try {
      setLines(await listPartnerLines(id, month))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setLines([])
    }
  }

  const list = rows ?? []
  const sum = (k: keyof PartnerTotals) => list.reduce((s, r) => s + (r[k] as number), 0)
  const estimated = list.some((r) => r.estimated)

  const exportCsv = () =>
    downloadCsv(
      `repasses-${month}.csv`,
      ['Parceiro', 'Atendimentos', 'Bruto', 'Pago pelo app', 'Pago no local', 'Devolvido', 'Comissão descontada', 'Comissão (pago no local)', 'Taxa Pix/cartão', 'Líquido ao parceiro', 'A liberar'],
      list.map((r) => [proName(r.professionalId), r.count, r.gross, r.paidApp, r.paidLocal, r.refunded, r.commission, r.commissionLocal, r.fee, r.net, r.toRelease]),
    )

  return (
    <>
      <PageHeader
        title="Repasses"
        subtitle="Extrato de cada parceiro no mês: quanto foi pago pelo app e no local, a comissão que o Mercado Pago separou para a Tesourinha, a taxa do Pix ou cartão, o líquido que ficou com o parceiro e quando o Mercado Pago libera o valor.">
        <input type="month" value={month} max={thisMonth()} onChange={(e) => {
            if (!e.target.value) return
            setOpen(null)
            setMonth(e.target.value)
          }} style={{ width: 170 }} />
        <button className="btn" disabled={!list.length} onClick={exportCsv}>
          <Download size={15} /> Planilha
        </button>
      </PageHeader>

      {error && <div className="alert">{error}</div>}
      {!supabase && <div className="alert">Disponível com o painel conectado ao Supabase.</div>}

      <div className="grid kpis" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <Kpi label="Bruto dos atendimentos" icon={<Receipt size={18} />} value={brl(sum('gross'))}>
          {brl(sum('paidApp'))} pelo app · {brl(sum('paidLocal'))} no local
        </Kpi>
        <Kpi label="Comissão recebida pelo app" icon={<Percent size={18} />} value={brl(sum('commission'))}>
          {sum('commissionLocal') > 0 ? `+ ${brl(sum('commissionLocal'))} registrados em atendimentos pagos no local` : 'Separada pelo Mercado Pago em cada pagamento'}
        </Kpi>
        <Kpi label="Líquido dos parceiros" icon={<Wallet size={18} />} value={brl(sum('net'))}>
          Depois da comissão e de {brl(sum('fee'))} de taxas do Pix ou cartão
        </Kpi>
        <Kpi label="A liberar" icon={<Landmark size={18} />} value={brl(sum('toRelease'))}>
          Ainda não disponível para saque no Mercado Pago
        </Kpi>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Parceiro</th>
                <th>Atend.</th>
                <th>Bruto</th>
                <th>Pelo app</th>
                <th>No local</th>
                <th>Devolvido</th>
                <th>Comissão</th>
                <th>Taxa</th>
                <th>Líquido</th>
                <th>A liberar</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.professionalId} onClick={() => void openPartner(r.professionalId)} style={{ cursor: 'pointer', background: open === r.professionalId ? 'var(--brand-soft, #fff4f0)' : undefined }}>
                  <td style={{ fontWeight: 600 }}>{proName(r.professionalId)}</td>
                  <td>{r.count}</td>
                  <td>{brl(r.gross)}</td>
                  <td>{brl(r.paidApp)}</td>
                  <td>{brl(r.paidLocal)}</td>
                  <td>{r.refunded ? brl(r.refunded) : '—'}</td>
                  <td>{r.estimated ? '≈ ' : ''}{brl(r.commission)}</td>
                  <td>{brl(r.fee)}</td>
                  <td style={{ fontWeight: 600 }}>{r.estimated ? '≈ ' : ''}{brl(r.net)}</td>
                  <td>{r.toRelease ? brl(r.toRelease) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows === null ? (
            <div className="empty">Carregando…</div>
          ) : (
            list.length === 0 && <div className="empty">Nenhum atendimento concluído ou pago pelo app neste mês.</div>
          )}
        </div>
        <p className="muted" style={{ padding: '12px 18px 16px', fontSize: 13, margin: 0 }}>
          Clique num parceiro para ver cada atendimento.{estimated ? ' Valores com ≈ são estimados: o Mercado Pago ainda não informou a taxa, ou houve devolução parcial.' : ''}
        </p>
      </div>

      {open && (
        <div className="card" style={{ marginTop: 18 }}>
          <div style={{ padding: '16px 18px 4px', display: 'flex', alignItems: 'center', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 17, flex: 1 }}>{proName(open)}</h3>
            <button
              className="btn sm"
              disabled={!lines?.length}
              onClick={() =>
                downloadCsv(
                  `extrato-${proName(open).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${month}.csv`,
                  ['Data', 'Cliente', 'Serviço', 'Situação', 'Bruto', 'Pago pelo app', 'Pago no local', 'Devolvido', 'Comissão', 'Taxa', 'Líquido', 'Repasse em', 'Repasse'],
                  (lines ?? []).map((l) => [
                    when(l.startsAt),
                    userName(l.userId),
                    svcName(l.serviceId),
                    l.status,
                    l.gross,
                    l.paidApp,
                    l.paidLocal,
                    l.refunded,
                    l.commission,
                    l.fee,
                    l.net,
                    l.releaseAt ? when(l.releaseAt) : '',
                    l.releaseStatus ?? 'pago no local',
                  ]),
                )
              }>
              <Download size={14} /> Planilha
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Cliente</th>
                  <th>Serviço</th>
                  <th>Bruto</th>
                  <th>Pelo app</th>
                  <th>No local</th>
                  <th>Comissão</th>
                  <th>Taxa</th>
                  <th>Líquido</th>
                  <th>Repasse</th>
                </tr>
              </thead>
              <tbody>
                {(lines ?? []).map((l) => (
                  <tr key={l.bookingId}>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{when(l.startsAt)}</td>
                    <td>{userName(l.userId)}</td>
                    <td>
                      {svcName(l.serviceId)}
                      {l.status !== 'concluido' && <div className="muted" style={{ fontSize: 12 }}>{l.status === 'nao_compareceu' ? 'Falta' : 'Cancelado'}{l.refunded ? ` · devolvido ${brl(l.refunded)}` : ''}</div>}
                    </td>
                    <td>{brl(l.gross)}</td>
                    <td>{l.paidApp ? brl(l.paidApp) : '—'}{l.paymentPlan === 'sinal' && <div className="muted" style={{ fontSize: 12 }}>sinal</div>}</td>
                    <td>{l.paidLocal ? brl(l.paidLocal) : '—'}</td>
                    <td>
                      {l.paidApp > 0 && <>{l.estimated ? '≈ ' : ''}{brl(l.commission)} </>}
                      {(!l.paidApp || l.commissionLocal > 0) && <span className="muted">{brl(l.commissionLocal)} no local</span>}
                    </td>
                    <td>{l.paidApp ? brl(l.fee) : '—'}</td>
                    <td style={{ fontWeight: 600 }}>{l.paidApp ? `${l.estimated ? '≈ ' : ''}${brl(l.net)}` : '—'}</td>
                    <td>
                      {l.releaseStatus ? (
                        <>
                          <Badge tone={RELEASE[l.releaseStatus]?.tone ?? 'gray'}>{RELEASE[l.releaseStatus]?.label ?? l.releaseStatus}</Badge>
                          {l.releaseAt && l.releaseStatus !== 'devolvido' && <div className="muted" style={{ fontSize: 12 }}>{when(l.releaseAt)}</div>}
                        </>
                      ) : (
                        <span className="muted">Pago no local</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {lines === null && <div className="empty">Carregando…</div>}
          </div>
        </div>
      )}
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
