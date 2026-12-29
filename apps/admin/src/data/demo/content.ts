import type { AdminClass, AdminMaterial } from '../academic'
import type { Entry } from '../points'
import type { SettingsAudit } from '../settings'
import type { AdminOrder, AdminProduct } from '../shop'
import { addDays, dayKey, demoState, hoursAgo, isoAt, round2 } from './mode'

/* Loja, pontos, aulas e histórico de ajustes de exemplo. */

export const demoProducts = (): AdminProduct[] =>
  ([
    ['Tesoura profissional 6"', 'Aço inox, fio navalha.', 'Ferramentas', 189.9, 149.9, 8, true],
    ['Secador profissional 2.100 W', 'Motor AC, dois bicos.', 'Ferramentas', 349.9, 289.9, 3, true],
    ['Máquina de acabamento sem fio', 'Bateria para 3 horas de uso.', 'Ferramentas', 219.9, null, 0, false],
    ['Máscara de hidratação 1 kg', 'Tratamento profundo.', 'Cabelo', 79.9, 64.9, 15, true],
    ['Shampoo pós-química 1 L', 'Limpa sem ressecar.', 'Cabelo', 49.9, null, 22, false],
    ['Óleo para barba 30 ml', 'Hidrata e perfuma.', 'Barba', 34.9, null, 18, false],
    ['Kit esmaltes em gel', 'Seis cores.', 'Unhas', 99.9, 82.9, 6, false],
    ['Avental Tesourinha', 'Renda revertida para os cursos.', 'Associação', 59.9, null, 30, true],
  ] as const).map(([name, description, category, price, proPrice, stock, featured], i) => ({ id: `d${i + 1}`, name, description, category, price, proPrice, stock, featured, active: i !== 6, sortOrder: i }))

export function demoOrders(): AdminOrder[] {
  const products = demoProducts()
  const make = (number: number, userId: string, hours: number, status: AdminOrder['status'], cart: [number, number][], o: Partial<AdminOrder> = {}): AdminOrder => {
    const user = demoState.db?.users.find((u) => u.id === userId)
    const items = cart.map(([i, qty]) => ({ name: products[i]!.name, qty, unitPrice: (o.proPrice && products[i]!.proPrice) || products[i]!.price }))
    const subtotal = round2(items.reduce((s, i) => s + i.qty * i.unitPrice, 0))
    const discount = o.discount ?? 0
    const deliveryFee = o.delivery === 'entrega' ? 15 : 0
    const online = o.paymentMethod === 'mercadopago'
    return {
      id: `o${number}`, number, userName: user?.name ?? 'Cliente', phone: user?.phone ?? '', status, proPrice: false, subtotal, delivery: 'retirada', createdAt: hoursAgo(hours),
      paymentMethod: 'retirada', paymentStatus: status === 'entregue' || online ? 'aprovado' : 'pendente', items, ...o, discount, deliveryFee, total: round2(subtotal - discount + deliveryFee),
    }
  }
  return [
    make(1048, 'u1', 1, 'novo', [[3, 1], [4, 1]], { discount: 5, notes: 'Retiro depois das 18h.' }),
    make(1047, 'u-p-carlos', 5, 'novo', [[0, 1], [5, 3]], { proPrice: true }),
    make(1046, 'u5', 22, 'pago', [[7, 2]], { delivery: 'entrega', address: 'Rua de Exemplo, 100 · Santo Amaro', paymentMethod: 'mercadopago' }),
    make(1045, 'u9', 30, 'separando', [[5, 2]], { paymentMethod: 'mercadopago' }),
    make(1044, 'u-p-ana', 52, 'pronto', [[1, 1]], { proPrice: true }),
    make(1043, 'u15', 75, 'enviado', [[4, 2], [3, 1]], { delivery: 'entrega', address: 'Avenida de Exemplo, 250 · Moema', paymentMethod: 'mercadopago' }),
    make(1042, 'u3', 150, 'entregue', [[7, 1]], { discount: 10 }),
    make(1041, 'u-p-jessica', 210, 'entregue', [[6, 2]], { proPrice: true }),
    make(1040, 'u18', 260, 'cancelado', [[1, 1]]),
  ]
}

/** Pontos ganhos nos atendimentos concluídos da agenda, mais trocas, avaliações e ajustes. */
export function demoEntries(): Entry[] {
  const db = demoState.db
  if (!db) return []
  const name = (id: string) => db.users.find((u) => u.id === id)?.name ?? 'Usuário'
  const out: Entry[] = []
  const add = (userId: string, delta: number, reason: string, description: string, createdAt: string) => out.push({ id: `pt${out.length + 1}`, userId, userName: name(userId), delta, reason, description, createdAt })
  db.bookings
    .filter((b) => b.status === 'concluido' && b.commissionPercent != null)
    .slice(-90)
    .forEach((b, i) => {
      const at = `${b.date}T${b.time}:00-03:00`
      add(b.userId, 50, 'atendimento', `Atendimento concluído: ${db.services.find((s) => s.id === b.serviceId)?.name}`, at)
      if (i % 4 === 0) add(b.userId, 20, 'avaliacao', 'Avaliação publicada', at)
    })
  db.enrollments.filter((e) => e.status === 'concluído').forEach((e) => add(e.userId, 200, 'curso', `Curso concluído: ${db.courses.find((c) => c.id === e.courseId)?.title}`, isoAt(-15, 17)))
  // Só troca quem tem saldo.
  const balance = new Map<string, number>()
  for (const e of out) balance.set(e.userId, (balance.get(e.userId) ?? 0) + e.delta)
  ;[...balance].filter(([, v]) => v >= 200).slice(0, 8).forEach(([id], i) => add(id, i % 3 === 0 ? -200 : -100, 'resgate', `Trocou por cupom de R$ ${i % 3 === 0 ? 10 : 5}`, isoAt(-1 - i, 20)))
  add('u7', 100, 'ajuste', 'Ajudou no mutirão da Associação', isoAt(-3, 11))
  return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

const TEACHER: Record<string, string> = { 'c-cabeleireiro': 'Ana Paula', 'c-barbeiro': 'Carlos Silva', 'c-manicure': 'Jéssica Rocha', 'c-depilacao': 'Fernanda Alves', 'c-facial': 'Fernanda Alves', 'c-empreender': 'Otávio Reis' }

/** Uma aula por módulo, toda semana a partir do início da turma; presença marcada nas que já passaram. */
export function demoClasses(): AdminClass[] {
  const db = demoState.db
  return (db?.courses ?? []).flatMap((c) => {
    const students = db!.enrollments.filter((e) => e.courseId === c.id && e.status !== 'lista de espera')
    return c.modules.map((title, i) => {
      const day = new Date(`${c.startDate}T12:00:00`)
      day.setDate(day.getDate() + i * 7)
      const date = dayKey(day)
      return {
        id: `${c.id}-${i}`, courseId: c.id, title, startsAt: new Date(`${date}T19:00:00-03:00`).toISOString(), endsAt: new Date(`${date}T22:00:00-03:00`).toISOString(),
        room: c.modality === 'Online' ? 'On-line' : 'Sala 2', teacher: TEACHER[c.id] ?? '', code: `exemplo${c.id.slice(2)}${i}`,
        // Quem concluiu foi a todas; dos outros, um ou outro faltou.
        attendees: day < addDays(0) ? students.filter((e, k) => e.status === 'concluído' || (k + i) % 6 !== 0).map((e) => e.userId) : [],
      }
    })
  })
}

export const demoMaterials = (): AdminMaterial[] =>
  ['c-cabeleireiro', 'c-barbeiro', 'c-manicure', 'c-empreender'].flatMap((courseId) => [
    { id: `${courseId}-m1`, courseId, title: 'Apostila da turma (exemplo)', url: 'https://example.com/apostila', kind: 'pdf' as const },
    { id: `${courseId}-m2`, courseId, title: 'Vídeo da primeira aula (exemplo)', url: 'https://example.com/video', kind: 'video' as const },
  ])

export const demoCertificates = (): [string, string][] => (demoState.db?.enrollments ?? []).filter((e) => e.status === 'concluído').map((e) => [e.id, `EXEMPLO${e.id.toUpperCase()}`])

export const demoSettingsAudit = (): SettingsAudit[] => [
  { id: '3', actorName: 'Helena Prado', at: isoAt(-10, 15), changes: ['Convites por membro: 2 → 3'] },
  { id: '2', actorName: 'Helena Prado', at: isoAt(-34, 11), changes: ['Pet Show: em breve → ligada', 'Lembrete de vacina (dias antes): 10 → 15'] },
  { id: '1', actorName: 'Helena Prado', at: isoAt(-56, 9), changes: ['Tesourinha Privé: em breve → ligada', 'Nota mínima do profissional: 4.5 → 4.8'] },
]
