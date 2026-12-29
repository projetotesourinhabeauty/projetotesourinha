import { BadgePercent, BellRing, CalendarClock, GraduationCap, Handshake, Megaphone, Plus, Sprout } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { categories } from '@shared/catalog'

import { Badge, Drawer, Field, PageHeader, Segmented, Switch, useToast, type Tone } from '../components/ui'
import {
  UFS,
  VERTICALS,
  brl,
  changeLabel,
  deleteRule,
  fromLocalInput,
  getCommissionOnTravel,
  getNoticeDays,
  impactOf,
  impactSummary,
  listAudit,
  listNotices,
  listRules,
  pct,
  preview,
  saveCommissionOnTravel,
  saveNoticeDays,
  saveRule,
  statusOf,
  toLocalInput,
  validate,
  when,
  type AuditEntry,
  type CommissionRule,
  type Impact,
  type Kind,
  type Notice,
  type Preview,
  type RuleInput,
  type Scope,
  type Status,
} from '../data/commission'
import { useStore, type AdminProfessional } from '../data/store'

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  'em vigor': { label: 'Em vigor', tone: 'green' },
  agendada: { label: 'Agendada', tone: 'blue' },
  encerrada: { label: 'Encerrada', tone: 'gray' },
  desativada: { label: 'Desativada', tone: 'gray' },
}

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'global', label: 'Toda a plataforma' },
  { value: 'vertical', label: 'Uma vertical' },
  { value: 'cidade', label: 'Uma cidade' },
  { value: 'categoria', label: 'Uma categoria' },
  { value: 'parceiro', label: 'Um profissional' },
]
const ORDER: Record<Scope, number> = { global: 0, vertical: 1, cidade: 2, categoria: 3, parceiro: 4, novos: 5, formados: 6 }
const KIND_NAME: Record<Kind, string> = { regra: 'regra', campanha: 'campanha', beneficio: 'benefício' }

type Tab = 'regras' | 'campanhas' | 'beneficios' | 'avisos' | 'historico'

/** Alvo de uma regra, em português. Aceita a regra do painel ou a linha crua da auditoria. */
function useTargetLabel() {
  const { db } = useStore()
  return useCallback(
    (scope: Scope, vertical: string | null, categoryId: string | null, professionalId: string | null, city?: string | null, state?: string | null, days?: number | null) => {
      if (scope === 'cidade') return `Cidade ${city} - ${state}`
      if (scope === 'formados') return 'Formados pela Tesourinha'
      if (scope === 'novos') return `Parceiros novos (${days} dias desde a aprovação)`
      if (scope === 'vertical') return `Vertical ${VERTICALS.find((v) => v.value === vertical)?.label ?? vertical}`
      if (scope === 'categoria') return `Categoria ${categories.find((c) => c.id === categoryId)?.name ?? categoryId}`
      if (scope === 'parceiro') return db.professionals.find((p) => p.id === professionalId)?.name ?? 'Profissional removido'
      return 'Toda a plataforma'
    },
    [db.professionals],
  )
}

const period = (r: CommissionRule) => {
  if (r.kind === 'campanha' && r.startsAt && r.endsAt) return `${when(r.startsAt)} até ${when(r.endsAt)}`
  const from = r.startsAt ? `A partir de ${when(r.startsAt)}` : 'Desde o início'
  return r.endsAt ? `${from} até ${when(r.endsAt)}` : from
}

/** Benefício novo, com valores de partida que o admin ajusta. */
const blankBenefit = (scope: 'novos' | 'formados'): RuleInput => ({
  ...blank('beneficio'),
  scope,
  name: scope === 'novos' ? 'Boas-vindas' : 'Formados Tesourinha',
  percent: scope === 'novos' ? 0 : 5,
  welcomeDays: scope === 'novos' ? 60 : null,
})

const blank = (kind: Kind): RuleInput => {
  const start = new Date()
  start.setMinutes(0, 0, 0)
  start.setDate(start.getDate() + 1)
  start.setHours(0)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  return {
    name: '',
    kind,
    scope: 'global',
    vertical: null,
    categoryId: null,
    professionalId: null,
    city: null,
    state: null,
    welcomeDays: null,
    percent: 0,
    maxAmount: null,
    startsAt: kind === 'campanha' ? start.toISOString() : null,
    endsAt: kind === 'campanha' ? end.toISOString() : null,
    active: true,
    notes: '',
  }
}

/** Comissão da plataforma: regras fixas, campanhas com prazo, histórico e simulador. */
export default function Commission() {
  const toast = useToast()
  const target = useTargetLabel()
  const [tab, setTab] = useState<Tab>('regras')
  const [rules, setRules] = useState<CommissionRule[] | null>(null)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [noticeDays, setNoticeDays] = useState(30)
  const [onTravel, setOnTravel] = useState(false)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<RuleInput | null>(null)

  const load = useCallback(async () => {
    try {
      setError('')
      const [r, a, n, d, t] = await Promise.all([listRules(), listAudit(), listNotices(), getNoticeDays(), getCommissionOnTravel()])
      setRules(r)
      setAudit(a)
      setNotices(n)
      setNoticeDays(d)
      setOnTravel(t)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const all = useMemo(() => rules ?? [], [rules])
  const live = all.filter((r) => statusOf(r) === 'em vigor')
  const standard = live
    .filter((r) => r.scope === 'global' && r.kind === 'regra')
    .sort((a, b) => (b.startsAt ?? '').localeCompare(a.startsAt ?? ''))[0]
  const globalCampaign = live.filter((r) => r.scope === 'global' && r.kind === 'campanha').sort((a, b) => a.percent - b.percent)[0]
  const liveCampaigns = live.filter((r) => r.kind === 'campanha').length
  const scheduled = all.filter((r) => statusOf(r) === 'agendada').length
  const deals = live.filter((r) => r.scope === 'parceiro' && r.kind === 'regra').length

  const list = useMemo(() => {
    const kind: Kind = tab === 'campanhas' ? 'campanha' : tab === 'beneficios' ? 'beneficio' : 'regra'
    return all
      .filter((r) => r.kind === kind)
      .sort((a, b) =>
        kind === 'campanha'
          ? (b.startsAt ?? '').localeCompare(a.startsAt ?? '')
          : ORDER[a.scope] - ORDER[b.scope] || a.name.localeCompare(b.name, 'pt-BR'),
      )
  }, [all, tab])

  const toggleTravel = async (on: boolean) => {
    const question = on
      ? `Cobrar comissão também sobre a taxa de deslocamento?\n\nVale já nas próximas reservas a domicílio, sem o prazo de aviso de ${noticeDays} dias. Quem atende a domicílio recebe um aviso agora.`
      : 'Deixar de cobrar comissão sobre a taxa de deslocamento?\n\nVale já nas próximas reservas a domicílio. Quem atende a domicílio recebe um aviso agora.'
    if (!window.confirm(question)) return
    try {
      await saveCommissionOnTravel(on)
      setOnTravel(on)
      toast(on ? 'Comissão sobre o deslocamento ligada' : 'Comissão sobre o deslocamento desligada')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const toggle = async (r: CommissionRule, active: boolean) => {
    try {
      const summary = impactSummary(await impactOf({ ...r, active }))
      if (summary && !window.confirm(`${active ? 'Ativar' : 'Desativar'} "${r.name}"?\n\n${summary}`)) return
      await saveRule({ ...r, active })
      toast(active ? 'Regra ativada' : 'Regra desativada')
      void load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <>
      <PageHeader title="Comissões" subtitle="Percentual cobrado sobre os serviços pagos pelo app. Vale o percentual do momento da reserva: mudanças aqui não alteram agendamentos já feitos.">
        <button className="btn" onClick={() => setEdit(blank('campanha'))}><Megaphone size={16} /> Nova campanha</button>
        <button className="btn primary" onClick={() => setEdit(blank('regra'))}><Plus size={16} /> Nova regra</button>
      </PageHeader>

      {error && <div className="alert">{error}</div>}

      <div className="grid kpis">
        <Kpi label="Taxa padrão agora" icon={<BadgePercent size={18} />} value={globalCampaign ? pct(globalCampaign.percent) : standard ? pct(standard.percent) : '—'}>
          {globalCampaign ? `Campanha "${globalCampaign.name}" (padrão ${standard ? pct(standard.percent) : '—'})` : standard ? standard.name : 'Nenhuma regra padrão em vigor'}
        </Kpi>
        <Kpi label="Campanhas em vigor" icon={<Megaphone size={18} />} value={String(liveCampaigns)}>Taxa reduzida ou zero por período</Kpi>
        <Kpi label="Mudanças agendadas" icon={<CalendarClock size={18} />} value={String(scheduled)}>Regras e campanhas que ainda vão começar</Kpi>
        <Kpi label="Acordos com parceiros" icon={<Handshake size={18} />} value={String(deals)}>Taxa própria de um profissional</Kpi>
      </div>

      <div style={{ margin: '18px 0 12px' }}>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'regras', label: 'Regras fixas' },
            { value: 'campanhas', label: 'Campanhas' },
            { value: 'beneficios', label: 'Benefícios' },
            { value: 'avisos', label: 'Avisos aos parceiros' },
            { value: 'historico', label: 'Histórico' },
          ]}
        />
      </div>

      {tab === 'historico' ? (
        <History entries={audit} />
      ) : tab === 'avisos' ? (
        <Notices
          notices={notices}
          days={noticeDays}
          onDays={async (d) => {
            await saveNoticeDays(d)
            setNoticeDays(d)
            toast('Prazo do aviso salvo')
          }}
        />
      ) : (
        <>
          {tab === 'beneficios' && (
            <div className="grid two" style={{ marginBottom: 18 }}>
              <BenefitCard icon={<Sprout size={18} />} title="Boas-vindas" button="Criar boas-vindas" onCreate={() => setEdit(blankBenefit('novos'))}>
                Taxa menor ou zero para parceiros novos. O prazo conta da aprovação de cada um, e ele é lembrado 7 dias antes de acabar.
              </BenefitCard>
              <BenefitCard icon={<GraduationCap size={18} />} title="Formados pela Tesourinha" button="Criar desconto" onCreate={() => setEdit(blankBenefit('formados'))}>
                Taxa menor para quem tem o selo de formado(a). O selo entra sozinho ao concluir um curso, ou quando você confirma em Profissionais.
              </BenefitCard>
            </div>
          )}
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{tab === 'campanhas' ? 'Campanha' : tab === 'beneficios' ? 'Benefício' : 'Regra'}</th>
                    <th>Vale para</th>
                    <th className="right">Taxa</th>
                    <th>Período</th>
                    <th>Situação</th>
                    <th style={{ width: 70 }}>Ativa</th>
                    <th className="right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => {
                    const st = STATUS[statusOf(r)]
                    return (
                      <tr key={r.id}>
                        <td>
                          <div className="t" style={{ fontWeight: 600 }}>{r.name}</div>
                          {r.notes && <div className="muted" style={{ fontSize: 12.5 }}>{r.notes}</div>}
                        </td>
                        <td className="muted">{target(r.scope, r.vertical, r.categoryId, r.professionalId, r.city, r.state, r.welcomeDays)}</td>
                        <td className="right" style={{ whiteSpace: 'nowrap' }}>
                          <strong>{pct(r.percent)}</strong>
                          {r.maxAmount != null && <div className="muted" style={{ fontSize: 12.5 }}>teto {brl(r.maxAmount)}</div>}
                        </td>
                        <td className="muted" style={{ fontSize: 13 }}>{period(r)}</td>
                        <td><Badge tone={st.tone}>{st.label}</Badge></td>
                        <td><Switch on={r.active} label={`Ativar ${r.name}`} onChange={(v) => void toggle(r, v)} /></td>
                        <td className="right"><button className="btn sm" onClick={() => setEdit({ ...r })}>Editar</button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {rules && list.length === 0 && (
                <div className="empty">
                  {tab === 'campanhas' ? 'Nenhuma campanha ainda. Crie uma para dar taxa reduzida ou zero por um período.' : tab === 'beneficios' ? 'Nenhum benefício ligado. Crie um acima.' : 'Nenhuma regra fixa.'}
                </div>
              )}
              {!rules && !error && <div className="empty">Carregando…</div>}
            </div>
          </div>

          {tab === 'regras' && (
            <div className="card card-pad" style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 16 }}>
              <div style={{ flex: 1 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Comissão sobre a taxa de deslocamento</h3>
                <p className="muted" style={{ fontSize: 13.5, margin: 0, lineHeight: 1.5 }}>
                  {onTravel
                    ? 'Ligada: no atendimento a domicílio, a comissão vale sobre o serviço e o deslocamento.'
                    : 'Desligada: no atendimento a domicílio, a comissão vale só sobre o serviço, e o deslocamento fica com o profissional.'}
                </p>
              </div>
              <Switch on={onTravel} label="Comissão sobre a taxa de deslocamento" onChange={(v) => void toggleTravel(v)} />
            </div>
          )}

          <div className="grid two" style={{ marginTop: 18 }}>
            <Simulator />
            <div className="card card-pad">
              <h3 style={{ margin: '0 0 10px', fontSize: 17 }}>Como a taxa é escolhida</h3>
              <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6, fontSize: 14 }}>
                <li><strong>Campanha em vigor</strong> vence qualquer regra fixa. Se duas valem ao mesmo tempo, vale a mais específica; empate, a de menor taxa.</li>
                <li>Sem campanha, vale a <strong>regra fixa mais específica</strong>: profissional, depois categoria, cidade, vertical e a padrão da plataforma.</li>
                <li><strong>Benefícios</strong> (boas-vindas e formados) só entram quando deixam a comissão menor. Nunca encarecem.</li>
                <li>A taxa fica <strong>gravada na reserva</strong>. Mudar uma regra só afeta reservas novas.</li>
                <li>Encaixes lançados pelo profissional são pagos por fora e <strong>não têm comissão</strong>.</li>
              </ol>
              <p className="muted" style={{ fontSize: 13, margin: '12px 0 0' }}>
                Toda mudança que altera a taxa de algum parceiro gera um aviso no app Pro. Aumentos precisam de {noticeDays} dias de antecedência: crie uma nova regra com data de início em vez de editar a atual.
              </p>
            </div>
          </div>
        </>
      )}

      {edit && (
        <RuleDrawer
          value={edit}
          original={edit.id ? all.find((r) => r.id === edit.id) : undefined}
          onClose={() => setEdit(null)}
          onDone={(msg) => {
            setEdit(null)
            toast(msg)
            void load()
          }}
        />
      )}
    </>
  )
}

function BenefitCard({ icon, title, button, onCreate, children }: { icon: ReactNode; title: string; button: string; onCreate: () => void; children: ReactNode }) {
  return (
    <div className="card card-pad">
      <h3 style={{ margin: '0 0 6px', fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>{icon} {title}</h3>
      <p className="muted" style={{ fontSize: 13.5, margin: '0 0 12px', lineHeight: 1.5 }}>{children}</p>
      <button className="btn" onClick={onCreate}><Plus size={16} /> {button}</button>
    </div>
  )
}

function Kpi({ label, value, icon, children }: { label: string; value: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi-top">
        <span>{label}</span>
        <div className="kpi-icon">{icon}</div>
      </div>
      <div className="kpi-value">{value}</div>
      <div className="muted" style={{ fontSize: 12.5 }}>{children}</div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Criar e editar                                                      */
/* ------------------------------------------------------------------ */

function RuleDrawer({ value, original, onClose, onDone }: { value: RuleInput; original?: CommissionRule; onClose: () => void; onDone: (msg: string) => void }) {
  const { db } = useStore()
  const [f, setF] = useState<RuleInput>(value)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [review, setReview] = useState<Impact[] | null>(null)
  const set = (p: Partial<RuleInput>) => {
    setF((x) => ({ ...x, ...p }))
    setReview(null)
  }
  const isNew = !f.id
  const campaign = f.kind === 'campanha'
  const benefit = f.kind === 'beneficio'
  const cities = useMemo(() => [...new Set(db.professionals.map((p) => p.city).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [db.professionals])
  const raising = !!original && statusOf(original) === 'em vigor' && f.percent > original.percent

  const submit = async () => {
    const problem = validate(f)
    if (problem) return setErr(problem)
    setErr('')
    setSaving(true)
    try {
      // Primeiro clique: mostra quem será avisado. Segundo: grava.
      if (!review) {
        const list = await impactOf(f)
        if (list.length) {
          setReview(list)
          return
        }
      }
      await saveRule(f)
      onDone(isNew ? (campaign ? 'Campanha criada' : benefit ? 'Benefício criado' : 'Regra criada') : 'Alterações salvas')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    const extra = f.scope === 'global' && f.kind === 'regra' ? '\n\nEsta é uma regra padrão: sem ela, serviços sem outra regra ficam com 0%.' : ''
    if (!f.id) return
    setSaving(true)
    let summary = ''
    try {
      summary = impactSummary(await impactOf(f, true))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setSaving(false)
      return
    }
    if (!window.confirm(`Excluir "${f.name}"? Agendamentos já feitos não mudam, e a exclusão fica no histórico.${extra}${summary ? `\n\n${summary}` : ''}`)) {
      setSaving(false)
      return
    }
    try {
      await deleteRule(f.id)
      onDone(campaign ? 'Campanha excluída' : benefit ? 'Benefício excluído' : 'Regra excluída')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  return (
    <Drawer
      title={isNew ? (campaign ? 'Nova campanha' : benefit ? 'Novo benefício' : 'Nova regra') : `Editar ${KIND_NAME[f.kind]}`}
      open
      onClose={onClose}
      footer={
        <>
          {!isNew && <button className="btn ghost" style={{ marginRight: 'auto', color: '#FF3B30' }} disabled={saving} onClick={() => void remove()}>Excluir</button>}
          <button className="btn ghost" onClick={() => (review ? setReview(null) : onClose())}>{review ? 'Voltar' : 'Cancelar'}</button>
          <button className="btn primary" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Salvando…' : review ? 'Salvar e avisar' : 'Salvar'}
          </button>
        </>
      }>
      <>
        {isNew && !benefit && (
          <Segmented<Kind>
            value={f.kind}
            onChange={(k) => set(k === 'campanha' && !f.startsAt ? { kind: k, startsAt: blank('campanha').startsAt, endsAt: blank('campanha').endsAt } : { kind: k })}
            options={[{ value: 'regra', label: 'Regra fixa' }, { value: 'campanha', label: 'Campanha com prazo' }]}
          />
        )}
        <Field label="Nome">
          <input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={campaign ? 'Ex.: Semana sem taxa' : 'Ex.: Acordo Studio Bella'} autoFocus />
        </Field>
        {benefit ? (
          <p className="muted" style={{ fontSize: 13.5, margin: 0, lineHeight: 1.5 }}>
            Vale para {f.scope === 'novos' ? 'parceiros recém-aprovados, contando da data de aprovação de cada um' : 'profissionais com o selo de formado(a) pela Tesourinha'}, e só quando deixa a comissão menor.
          </p>
        ) : (
          <Field label="Vale para">
            <select value={f.scope} onChange={(e) => set({ scope: e.target.value as Scope })}>
              {SCOPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
        )}
        {f.scope === 'novos' && (
          <Field label="Duração (dias desde a aprovação)">
            <input type="number" min={1} max={365} step={1} value={f.welcomeDays ?? ''} onChange={(e) => set({ welcomeDays: e.target.value === '' ? null : Number(e.target.value) })} />
          </Field>
        )}
        {f.scope === 'cidade' && (
          <div className="fields-2">
            <Field label="Cidade">
              <input list="cidades" value={f.city ?? ''} onChange={(e) => set({ city: e.target.value || null })} placeholder="Ex.: São Paulo" />
              <datalist id="cidades">{cities.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label="Estado">
              <select value={f.state ?? ''} onChange={(e) => set({ state: e.target.value || null })}>
                <option value="">Escolha…</option>
                {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </Field>
          </div>
        )}
        {f.scope === 'vertical' && (
          <Field label="Vertical">
            <select value={f.vertical ?? ''} onChange={(e) => set({ vertical: (e.target.value || null) as RuleInput['vertical'] })}>
              <option value="">Escolha…</option>
              {VERTICALS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
            </select>
          </Field>
        )}
        {f.scope === 'categoria' && (
          <Field label="Categoria">
            <select value={f.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value || null })}>
              <option value="">Escolha…</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        {f.scope === 'parceiro' && (
          <Field label="Profissional">
            <select value={f.professionalId ?? ''} onChange={(e) => set({ professionalId: e.target.value || null })}>
              <option value="">Escolha…</option>
              {[...db.professionals].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <div className="fields-2">
          <Field label="Taxa (%)">
            <input type="number" min={0} max={100} step={0.5} value={f.percent} onChange={(e) => set({ percent: Number(e.target.value) })} />
          </Field>
          <Field label="Teto por atendimento (R$, opcional)">
            <input type="number" min={0} step={1} value={f.maxAmount ?? ''} placeholder="Sem teto" onChange={(e) => set({ maxAmount: e.target.value === '' ? null : Number(e.target.value) })} />
          </Field>
        </div>
        <div className="fields-2">
          <Field label={campaign ? 'Início' : 'Começa em (opcional)'}>
            <input type="datetime-local" value={toLocalInput(f.startsAt)} onChange={(e) => set({ startsAt: fromLocalInput(e.target.value) })} />
          </Field>
          <Field label={campaign ? 'Fim' : 'Termina em (opcional)'}>
            <input type="datetime-local" value={toLocalInput(f.endsAt)} onChange={(e) => set({ endsAt: fromLocalInput(e.target.value) })} />
          </Field>
        </div>
        <p className="muted" style={{ fontSize: 12.5, margin: '-6px 0 0' }}>
          {campaign
            ? 'Vale para reservas feitas entre o início e o fim, mesmo que o atendimento seja depois.'
            : benefit
              ? 'Datas opcionais: use para ligar ou encerrar o benefício num dia certo.'
              : 'Sem data de início, vale a partir de agora. Use uma data futura para agendar uma mudança.'}
        </p>
        <Field label="Observação (opcional)">
          <input value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Ex.: combinado em reunião de 10/01" />
        </Field>
        <div className="check-row">Ativa <Switch on={f.active} onChange={(v) => set({ active: v })} /></div>
        {raising && !review && (
          <div className="badge b-orange plain" style={{ display: 'block', padding: '10px 14px', borderRadius: 12, whiteSpace: 'normal', lineHeight: 1.45 }}>
            Você está aumentando uma taxa em vigor: o novo valor vale para as próximas reservas assim que salvar. Para avisar os parceiros com antecedência, cancele e crie uma nova regra com data de início.
          </div>
        )}
        {review && <ImpactReview list={review} />}
        {err && <div className="alert">{err}</div>}
      </>
    </Drawer>
  )
}

/* ------------------------------------------------------------------ */
/* Simulador                                                           */
/* ------------------------------------------------------------------ */

function Simulator() {
  const { db } = useStore()
  const pros = useMemo(() => [...db.professionals].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), [db.professionals])
  const [proId, setProId] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [at, setAt] = useState(() => toLocalInput(new Date().toISOString()))
  const [result, setResult] = useState<Preview | null>(null)
  const [err, setErr] = useState('')

  const pro: AdminProfessional | undefined = pros.find((p) => p.id === proId)
  const offered = pro?.serviceIds?.length ? db.services.filter((s) => pro.serviceIds.includes(s.id)) : db.services
  const service = db.services.find((s) => s.id === serviceId)

  const run = async () => {
    setErr('')
    setResult(null)
    if (!pro || !service) return setErr('Escolha o profissional e o serviço.')
    try {
      setResult(await preview(pro.id, service.id, at ? new Date(at) : new Date(), {
        categoryId: service.categoryId, vertical: 'beleza', price: service.priceFrom, city: pro.city, state: pro.state, alumni: pro.tesourinhaAlumni, approvedAt: pro.approvedAt,
      }))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const fee = result && service ? Math.min((service.priceFrom * result.percent) / 100, result.maxAmount ?? Infinity) : 0

  return (
    <div className="card card-pad">
      <h3 style={{ margin: '0 0 4px', fontSize: 17 }}>Simulador</h3>
      <p className="muted" style={{ fontSize: 13, margin: '0 0 12px' }}>Veja qual taxa valeria numa reserva, considerando todas as regras e campanhas.</p>
      <div className="fields-2">
        <Field label="Profissional">
          <select value={proId} onChange={(e) => { setProId(e.target.value); setServiceId(''); setResult(null) }}>
            <option value="">Escolha…</option>
            {pros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Serviço">
          <select value={serviceId} onChange={(e) => { setServiceId(e.target.value); setResult(null) }}>
            <option value="">Escolha…</option>
            {offered.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="fields-2" style={{ alignItems: 'end' }}>
        <Field label="Data da reserva">
          <input type="datetime-local" value={at} onChange={(e) => { setAt(e.target.value); setResult(null) }} />
        </Field>
        <div className="field"><button className="btn primary" onClick={() => void run()}>Simular</button></div>
      </div>
      {err && <div className="alert">{err}</div>}
      {result && service && (
        <div className="check-row" style={{ display: 'block', lineHeight: 1.5 }}>
          Vale <strong>{result.ruleName}</strong>: <strong>{pct(result.percent)}</strong>
          {result.maxAmount != null && <> com teto de {brl(result.maxAmount)}</>}.
          <div className="muted" style={{ fontSize: 13 }}>
            No preço base de {brl(service.priceFrom)}, a comissão é {brl(fee)} e o profissional recebe {brl(service.priceFrom - fee)} (antes da taxa do meio de pagamento).
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Aviso antecipado aos parceiros                                      */
/* ------------------------------------------------------------------ */

const servicesLabel = (x: { services: number; totalServices: number }) =>
  x.services >= x.totalServices ? 'todos os serviços' : `${x.services} de ${x.totalServices} serviços`

/** Antes de salvar: quem tem a taxa alterada, de quanto para quanto e se o prazo foi respeitado. */
function ImpactReview({ list }: { list: Impact[] }) {
  const up = list.filter((x) => x.kind === 'aumento')
  const short = up.filter((x) => x.shortNotice)
  return (
    <div className="card card-pad" style={{ background: 'var(--muted)', boxShadow: 'none' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <BellRing size={16} />
        <strong>{list.length === 1 ? '1 parceiro será avisado' : `${list.length} parceiros serão avisados`}</strong>
      </div>
      {short.length > 0 && (
        <div className="badge b-orange plain" style={{ display: 'block', padding: '10px 14px', borderRadius: 12, whiteSpace: 'normal', lineHeight: 1.45, margin: '6px 0 10px' }}>
          {short.length === 1 ? '1 aumento começa' : `${short.length} aumentos começam`} antes do prazo de {short[0].noticeDays} dias. Você pode salvar mesmo
          assim: o aviso sai na hora e fica marcado como "em cima da hora". Para respeitar o prazo, volte e mude a data de início.
        </div>
      )}
      <div style={{ maxHeight: 260, overflow: 'auto' }}>
        <table>
          <tbody>
            {list.map((x) => (
              <tr key={x.professionalId}>
                <td>
                  <div style={{ fontWeight: 600 }}>{x.professionalName}</div>
                  <div className="muted" style={{ fontSize: 12.5 }}>{servicesLabel(x)} · a partir de {when(x.effectiveAt)}</div>
                </td>
                <td className="right" style={{ whiteSpace: 'nowrap' }}>
                  {changeLabel(x)}
                  <div>
                    {x.kind === 'reducao' ? <Badge tone="blue">Redução</Badge> : x.shortNotice ? <Badge tone="orange">Em cima da hora</Badge> : <Badge tone="green">No prazo</Badge>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: 12.5, margin: '8px 0 0' }}>Clique em "Salvar e avisar" para gravar. Cada parceiro recebe o aviso no app Pro; aumentos ganham um lembrete 7 dias antes.</p>
    </div>
  )
}

function Notices({ notices, days, onDays }: { notices: Notice[]; days: number; onDays: (d: number) => Promise<void> }) {
  const { db } = useStore()
  const [value, setValue] = useState(String(days))
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [now] = useState(() => Date.now())
  const name = (id: string) => db.professionals.find((p) => p.id === id)?.name ?? 'Profissional removido'
  const live = notices.filter((x) => !x.supersededAt)
  const upcoming = live.filter((x) => x.kind === 'aumento' && Date.parse(x.effectiveAt) > now).length
  const short = live.filter((x) => x.shortNotice).length

  const save = async () => {
    setErr('')
    setSaving(true)
    try {
      await onDays(Number(value))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const state = (x: Notice): { label: string; tone: Tone } => {
    if (x.supersededAt) return { label: 'Substituído', tone: 'gray' }
    if (x.kind === 'reducao') return { label: 'Redução', tone: 'blue' }
    if (x.shortNotice) return { label: 'Em cima da hora', tone: 'orange' }
    return { label: 'No prazo', tone: 'green' }
  }

  return (
    <>
      <div className="grid two" style={{ marginBottom: 18 }}>
        <div className="card card-pad">
          <h3 style={{ margin: '0 0 4px', fontSize: 17 }}>Prazo do aviso de aumento</h3>
          <p className="muted" style={{ fontSize: 13, margin: '0 0 12px' }}>
            Antecedência mínima entre o aviso e o início de uma taxa maior. O painel alerta quando uma mudança não respeita o prazo, mas não impede de salvar.
          </p>
          <div className="fields-2" style={{ alignItems: 'end' }}>
            <Field label="Dias de antecedência">
              <input type="number" min={0} max={180} step={1} value={value} onChange={(e) => setValue(e.target.value)} />
            </Field>
            <div className="field">
              <button className="btn primary" disabled={saving || Number(value) === days} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar prazo'}</button>
            </div>
          </div>
          {err && <div className="alert">{err}</div>}
        </div>
        <div className="card card-pad">
          <h3 style={{ margin: '0 0 10px', fontSize: 17 }}>Como funciona</h3>
          <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6, fontSize: 14 }}>
            <li>Ao salvar uma regra ou campanha, o banco compara a taxa de cada serviço de cada parceiro antes e depois.</li>
            <li>Quem tiver a taxa alterada recebe um aviso no app Pro, com push: de quanto para quanto e a partir de quando.</li>
            <li>Aumentos ganham um lembrete 7 dias antes de valer.</li>
            <li>{upcoming} aumento(s) anunciado(s) ainda por começar · {short} aviso(s) em cima da hora.</li>
          </ul>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: 140 }}>Enviado</th>
                <th>Parceiro</th>
                <th>Mudança</th>
                <th>Vale a partir de</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {notices.map((x) => {
                const st = state(x)
                return (
                  <tr key={x.id} style={x.supersededAt ? { opacity: 0.55 } : undefined}>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{when(x.createdAt)}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{name(x.professionalId)}</div>
                      <div className="muted" style={{ fontSize: 12.5 }}>{x.ruleName} · {servicesLabel(x)}</div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{changeLabel(x)}</td>
                    <td className="muted" style={{ fontSize: 13 }}>
                      {when(x.effectiveAt)}
                      {x.endsAt && <> até {when(x.endsAt)}</>}
                      {x.remindedAt && <div style={{ fontSize: 12 }}>Lembrete enviado em {when(x.remindedAt)}</div>}
                    </td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {notices.length === 0 && <div className="empty">Nenhum aviso enviado ainda. Os avisos aparecem aqui quando uma mudança altera a taxa de algum parceiro.</div>}
        </div>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Histórico                                                           */
/* ------------------------------------------------------------------ */

const FIELDS: [string, string][] = [
  ['name', 'nome'],
  ['percent', 'taxa'],
  ['max_amount', 'teto'],
  ['welcome_days', 'prazo em dias'],
  ['starts_at', 'início'],
  ['ends_at', 'fim'],
  ['active', 'ativa'],
  ['notes', 'observação'],
]

function History({ entries }: { entries: AuditEntry[] }) {
  const target = useTargetLabel()
  const fmt = (k: string, v: unknown) => {
    if (v == null || v === '') return k === 'max_amount' ? 'sem teto' : k === 'starts_at' || k === 'ends_at' ? 'sem data' : 'vazio'
    if (k === 'percent') return pct(Number(v))
    if (k === 'max_amount') return brl(Number(v))
    if (k === 'starts_at' || k === 'ends_at') return when(String(v))
    if (k === 'active') return v ? 'sim' : 'não'
    return String(v)
  }
  const targetOf = (r: Record<string, any>) => target(r.scope, r.vertical, r.category_id, r.professional_id, r.city, r.state, r.welcome_days)

  const describe = (e: AuditEntry): ReactNode => {
    if (e.action === 'criou' && e.after) return <>Criou {e.after.kind === 'campanha' ? 'a campanha' : e.after.kind === 'beneficio' ? 'o benefício' : 'a regra'} <strong>{e.after.name}</strong>: {pct(Number(e.after.percent))} para {targetOf(e.after).toLowerCase()}</>
    if (e.action === 'apagou' && e.before) return <>Excluiu <strong>{e.before.name}</strong> ({pct(Number(e.before.percent))}, {targetOf(e.before).toLowerCase()})</>
    if (!e.before || !e.after) return 'Alteração'
    const b = e.before
    const a = e.after
    const changes = FIELDS.filter(([k]) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null)).map(([k, label]) => `${label}: ${fmt(k, b[k])} → ${fmt(k, a[k])}`)
    if (targetOf(b) !== targetOf(a)) changes.push(`vale para: ${targetOf(b)} → ${targetOf(a)}`)
    return <>Alterou <strong>{a.name}</strong>{changes.length ? ` · ${changes.join(' · ')}` : ''}</>
  }

  return (
    <div className="card">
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
        O histórico é gravado pelo banco a cada mudança e não pode ser editado nem apagado pelo painel.
      </p>
    </div>
  )
}
