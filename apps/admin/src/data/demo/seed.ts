import { courses as baseCourses, jobs as baseJobs, professionals as basePros, services as baseServices } from '@shared/catalog'
import type { BookingStatus } from '@shared/types'

import { resolve } from '../commission'
import type { AdminBooking, AdminProfessional, AdminUser, Application, ApplicationStatus, DB, Enrollment } from '../store'
import { demoRules } from './commission'
import { addDays, dayKey, DEMO_ME, round2 } from './mode'

/* Pessoas, agenda, cursos e vagas de exemplo. Sempre os mesmos, com datas em volta de hoje. */

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

const FIRST = ['Juliana', 'Patrícia', 'Camila', 'Larissa', 'Aline', 'Bianca', 'Fernanda', 'Rafael', 'Bruno', 'Thiago', 'Mariana', 'Beatriz', 'Gabriela', 'Lucas', 'Pedro', 'Amanda', 'Letícia', 'Vanessa', 'Carla', 'Débora', 'Renato', 'Rodrigo', 'Sabrina', 'Tatiane']
const LAST = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Pereira', 'Costa', 'Ferreira', 'Almeida', 'Ribeiro', 'Carvalho', 'Gomes', 'Martins', 'Rocha']
const HOODS = ['Santo Amaro', 'Capão Redondo', 'Campo Limpo', 'Jardim São Luís', 'Vila Andrade', 'Moema', 'Grajaú']
const PETS = ['Thor (G)', 'Mel (P)', 'Luna (M)', 'Bob (P)', 'Nina (P), Fred (M)']
const HOURS = ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00']
/** Quem atende em casa e quem atende pela área Privé. */
const HOME = new Set(['s-make', 's-spa', 's-escova', 's-manicure'])
export const PRIVE_PROS = ['p-mariana', 'p-renata', 'p-fernanda']

// example.com é reservado para exemplos e a faixa 90000 não é usada: ninguém real recebe nada.
const email = (name: string) => `${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.')}@example.com`
const phone = (n: number) => `(11) 90000-${String(n).padStart(4, '0')}`

function people(): AdminUser[] {
  const r = rng(37)
  const base = (id: string, name: string, n: number, days: number, role: AdminUser['role']): AdminUser => ({
    id, name, email: email(name), phone: phone(n), city: `${HOODS[n % HOODS.length]}, SP`, createdAt: dayKey(addDays(-days)), role,
  })
  const crowd = Array.from({ length: 48 }, (_, i) =>
    base(`u${i + 1}`, `${FIRST[i % 24]} ${LAST[(i * 5 + Math.floor(i / 24) * 3) % 14]}`, i + 1, Math.floor(r() * 120), i % 3 === 2 ? 'aluno' : 'cliente'),
  )
  return [
    { ...base(DEMO_ME, 'Você', 100, 200, 'admin'), email: 'voce@example.com' },
    base('u-helena', 'Helena Prado', 101, 190, 'admin'),
    { ...base('u-otavio', 'Otávio Reis', 102, 150, 'cliente'), team: { level: 'subadmin', modules: {} } },
    { ...base('u-sonia', 'Sônia Braga Neves', 103, 40, 'cliente'), team: { level: 'operador', modules: { agendamentos: 'editar', loja: 'editar', usuarios: 'ver' } } },
    ...basePros.map((p, i) => base(`u-${p.id}`, p.name, 110 + i, 180 - i * 9, 'profissional')),
    ...crowd,
  ]
}

function partners(): AdminProfessional[] {
  const list: AdminProfessional[] = basePros.map((p, i) => ({
    ...p, active: true, city: 'São Paulo', state: 'SP', approvedAt: addDays(-170 + i * 9).toISOString(), prive: PRIVE_PROS.includes(p.id),
  }))
  const extra = (p: Partial<AdminProfessional>): AdminProfessional => ({ ...list[0]!, prive: false, tesourinhaAlumni: false, reviews: [], ...p })
  return [
    ...list,
    extra({
      id: 'p-taina', name: 'Tainá Duarte', role: 'Depiladora', categoryIds: ['depilacao'], serviceIds: ['s-depilacao'], rating: 4.7, reviewsCount: 6,
      neighborhood: 'Grajaú, SP', bio: 'Depilação com cera e linha. Acabou de entrar: paga taxa zero no período de boas-vindas.', yearsExperience: 2, avatarColor: '#5B5B60',
      approvedAt: addDays(-20).toISOString(),
    }),
    extra({
      id: 'p-paulo', name: 'Paulo Henrique Dias', role: 'Barbeiro', categoryIds: ['barba'], serviceIds: ['s-barba', 's-corte-masc'], rating: 0, reviewsCount: 0,
      neighborhood: 'Capão Redondo, SP', bio: 'Cadastro novo, esperando a aprovação da equipe. Diz que fez o curso de barbeiro da Tesourinha.', yearsExperience: 1, avatarColor: '#3A3A3C',
      active: false, alumniClaimed: true, approvedAt: undefined,
    }),
  ]
}

function agenda(users: AdminUser[], pros: AdminProfessional[]): AdminBooking[] {
  const r = rng(91)
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]!
  const rules = demoRules()
  const clients = users.filter((u) => /^u\d+$/.test(u.id))
  const out: AdminBooking[] = []
  for (let offset = -75; offset <= 14; offset++) {
    const d = addDays(offset)
    if (d.getDay() === 0) continue
    // Movimento crescendo aos poucos; sábado é mais cheio.
    const count = Math.floor(r() * 4) + (offset <= 0 ? 4 + Math.floor((offset + 75) / 30) : 2) + (d.getDay() === 6 ? 2 : 0)
    for (let k = 0; k < count; k++) {
      const pro = pick(pros.filter((p) => p.active && (p.id !== 'p-taina' || offset > -20)))
      const serviceId = pick(pro.serviceIds)
      const svc = baseServices.find((s) => s.id === serviceId)!
      const pet = svc.categoryId === 'pet'
      const prive = !!pro.prive && r() < 0.25
      const home = pet ? r() < 0.4 : HOME.has(svc.id) && r() < 0.35
      const walkIn = !prive && !home && r() < 0.05
      const travelFee = home ? 15 + Math.floor(r() * 4) * 5 : null
      const work = Math.round((svc.priceFrom + Math.round(r() * 4) * 10) * (prive ? 1.6 : 1))
      const client = pick(clients)
      const id = `b${out.length + 1}`
      const cancelled = r() < 0.1
      const status: BookingStatus = cancelled ? 'cancelado' : offset < 0 ? 'concluido' : 'confirmado'
      // A taxa é a do dia em que a reserva foi feita, 3 dias antes do atendimento.
      const rule = walkIn
        ? null
        : resolve(rules, {
            professionalId: pro.id, categoryId: svc.categoryId, vertical: prive ? 'prive' : pet ? 'pet' : 'beleza', price: work,
            city: pro.city, state: pro.state, alumni: pro.tesourinhaAlumni, approvedAt: pro.approvedAt,
          }, addDays(Math.min(offset - 3, 0)))
      if (walkIn) users.push({ id: `encaixe:${id}`, name: `${client.name.split(' ')[0]} (encaixe)`, email: '', phone: '', city: '', createdAt: dayKey(d), role: 'cliente' })
      out.push({
        id, userId: walkIn ? `encaixe:${id}` : client.id, professionalId: pro.id, serviceId: svc.id, date: dayKey(d), time: pick(HOURS), status,
        price: work + (travelFee ?? 0),
        commissionPercent: rule?.percent ?? null,
        commissionAmount: rule ? Math.min(round2((work * rule.percent) / 100), rule.maxAmount ?? Infinity) : null,
        commissionRule: rule?.name ?? null,
        homeArea: home ? `${pick(HOODS)}, São Paulo` : null, travelFee, pickup: pet && home, prive, pets: pet ? pick(PETS) : null,
      })
    }
  }
  return out
}

/** Início de cada turma em relação a hoje, inscritos, vagas e quantos já concluíram. */
const TURMAS: Record<string, { start: number; n: number; seats: number; done?: number }> = {
  'c-cabeleireiro': { start: -25, n: 18, seats: 30 },
  'c-barbeiro': { start: -14, n: 15, seats: 12 },
  'c-manicure': { start: -45, n: 9, seats: 20, done: 4 },
  'c-depilacao': { start: 10, n: 4, seats: 18 },
  'c-facial': { start: 20, n: 11, seats: 20 },
  'c-empreender': { start: -40, n: 24, seats: 200, done: 10 },
}

export function seedDemo(): DB {
  const users = people()
  const professionals = partners()
  const bookings = agenda(users, professionals)
  const crowd = users.filter((u) => /^u\d+$/.test(u.id))

  const enrollments: Enrollment[] = []
  const courses = baseCourses.map((c, ci) => {
    const t = TURMAS[c.id] ?? { start: 15, n: 5, seats: c.seats }
    for (let i = 0; i < t.n; i++) {
      enrollments.push({
        id: `e${enrollments.length + 1}`, userId: crowd[(ci * 7 + i) % crowd.length]!.id, courseId: c.id,
        createdAt: dayKey(addDays(Math.min(t.start - 3 - i, -1))),
        status: i >= t.seats ? 'lista de espera' : i < (t.done ?? 0) ? 'concluído' : 'inscrito',
      })
    }
    return { ...c, startDate: dayKey(addDays(t.start)), seats: t.seats, seatsTaken: Math.min(t.n, t.seats), published: true }
  })

  const jobs = baseJobs.map((j, i) => ({ ...j, postedAt: dayKey(addDays(-3 - i * 4)), open: i !== 4 }))
  const flow: ApplicationStatus[] = ['nova', 'em análise', 'aprovada', 'nova', 'recusada']
  const applications: Application[] = jobs.flatMap((j, ji) =>
    Array.from({ length: 5 - (ji % 3) }, (_, i) => ({
      id: `a${ji}-${i}`, userId: crowd[(ji * 9 + i * 4 + 2) % crowd.length]!.id, jobId: j.id,
      createdAt: dayKey(addDays(-Math.min(i, 2 + ji * 4))), status: ji === 4 && flow[i] === 'nova' ? 'recusada' as const : flow[i]!,
    })),
  )

  return { professionals, services: baseServices.map((s) => ({ ...s, active: true })), courses, jobs, users, bookings, enrollments, applications }
}
