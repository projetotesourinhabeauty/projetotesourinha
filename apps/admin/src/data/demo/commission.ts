import type { AuditEntry, CommissionRule } from '../commission'
import { isoAt } from './mode'

/* Regras de comissão de exemplo: uma de cada tipo, para o simulador e o histórico terem o que mostrar. */

const rule = (r: Partial<CommissionRule> & Pick<CommissionRule, 'id' | 'name' | 'kind' | 'scope' | 'percent'>): CommissionRule => ({
  vertical: null, categoryId: null, professionalId: null, city: null, state: null, welcomeDays: null, maxAmount: null,
  startsAt: null, endsAt: null, active: true, notes: '', updatedAt: isoAt(-60), ...r,
})

export const demoRules = (): CommissionRule[] => [
  rule({ id: 'demo-padrao', name: 'Padrão da plataforma', kind: 'regra', scope: 'global', percent: 10, notes: 'Vale quando nenhuma outra regra se aplica.' }),
  rule({ id: 'demo-padrao-novo', name: 'Novo padrão', kind: 'regra', scope: 'global', percent: 12, startsAt: isoAt(45, 0), notes: 'Aumento anunciado com 50 dias de antecedência.' }),
  rule({ id: 'demo-pet', name: 'Pet Show', kind: 'regra', scope: 'vertical', vertical: 'pet', percent: 12 }),
  rule({ id: 'demo-prive', name: 'Tesourinha Privé', kind: 'regra', scope: 'vertical', vertical: 'prive', percent: 15, notes: 'Só nas reservas feitas pela área Privé.' }),
  rule({ id: 'demo-make', name: 'Maquiagem com teto', kind: 'regra', scope: 'categoria', categoryId: 'maquiagem', percent: 12, maxAmount: 20 }),
  rule({ id: 'demo-ana', name: 'Acordo Ana Paula', kind: 'regra', scope: 'parceiro', professionalId: 'p-ana', percent: 7, notes: 'Parceira desde a primeira turma.' }),
  rule({ id: 'demo-cabelo', name: 'Semana do cabelo', kind: 'campanha', scope: 'categoria', categoryId: 'cabelo', percent: 0, startsAt: isoAt(-24, 0), endsAt: isoAt(-17, 0), notes: 'Taxa zero por 7 dias.' }),
  rule({ id: 'demo-spa', name: 'Mês do bem-estar', kind: 'campanha', scope: 'categoria', categoryId: 'spa', percent: 5, startsAt: isoAt(-6, 0), endsAt: isoAt(18, 0) }),
  rule({ id: 'demo-cidade', name: 'Chegada em Santo André', kind: 'campanha', scope: 'cidade', city: 'Santo André', state: 'SP', percent: 0, startsAt: isoAt(12, 0), endsAt: isoAt(42, 0) }),
  rule({ id: 'demo-formados', name: 'Formados Tesourinha', kind: 'beneficio', scope: 'formados', percent: 8 }),
  rule({ id: 'demo-novos', name: 'Boas-vindas', kind: 'beneficio', scope: 'novos', welcomeDays: 60, percent: 0 }),
]

export function demoAudit(toRow: (r: CommissionRule) => Record<string, unknown>): AuditEntry[] {
  const rules = demoRules()
  const get = (id: string) => rules.find((r) => r.id === id)!
  const entry = (id: string, days: number, action: AuditEntry['action'], before: CommissionRule | null, after: CommissionRule | null, actorName = 'Helena Prado'): AuditEntry => ({
    id, action, actorName, at: isoAt(days, 9 + (Number(id) % 8), 20), before: before && toRow(before), after: after && toRow(after),
  })
  return [
    entry('8', -4, 'criou', null, get('demo-cidade')),
    entry('7', -5, 'criou', null, get('demo-padrao-novo')),
    entry('6', -9, 'criou', null, get('demo-spa'), 'Otávio Reis'),
    entry('5', -30, 'criou', null, get('demo-cabelo')),
    entry('4', -40, 'alterou', { ...get('demo-make'), maxAmount: null }, get('demo-make'), 'Otávio Reis'),
    entry('3', -48, 'apagou', rule({ id: 'x', name: 'Teste de unhas', kind: 'regra', scope: 'categoria', categoryId: 'unhas', percent: 9 }), null),
    entry('2', -60, 'criou', null, get('demo-ana')),
    entry('1', -62, 'alterou', { ...get('demo-padrao'), percent: 8 }, get('demo-padrao')),
  ]
}
