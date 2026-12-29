import { friendlyError, supabase } from '@/lib/supabase';

/** Tesourinha Privé no app do cliente (migração 0028). Quem é membro é decidido no banco. */

export interface MyPrive {
  member: boolean;
  since?: string;
  spent: number;
  points: number;
  topLevelAt: number;
  conciergeWhatsapp?: string;
  conciergeHours?: string;
  invitesLeft: number;
}

export interface PriveInvite {
  code: string;
  expiresAt: string;
  used: boolean;
}

export type ConciergeKind = 'noiva' | 'evento' | 'viagem' | 'outro' | 'garantia';
export const CONCIERGE_KINDS: { id: ConciergeKind; label: string }[] = [
  { id: 'noiva', label: 'Noiva' },
  { id: 'evento', label: 'Evento' },
  { id: 'viagem', label: 'Hotel ou viagem' },
  { id: 'outro', label: 'Outro pedido' },
];
export const kindLabel = (k: ConciergeKind) => (k === 'garantia' ? 'Garantia Privé' : CONCIERGE_KINDS.find((x) => x.id === k)?.label ?? k);
export const REQUEST_STATUS = {
  novo: { label: 'ENVIADO', tone: 'brand' },
  em_andamento: { label: 'EM ANDAMENTO', tone: 'success' },
  concluido: { label: 'CONCLUÍDO', tone: 'neutral' },
  cancelado: { label: 'ENCERRADO', tone: 'neutral' },
} as const;

export interface ConciergeRequest {
  id: string;
  kind: ConciergeKind;
  status: keyof typeof REQUEST_STATUS;
  wantedOn?: string;
  area?: string;
  createdAt: string;
}
export interface ConciergeMessage {
  id: number;
  fromTeam: boolean;
  body: string;
  createdAt: string;
}

const NONE: MyPrive = { member: false, spent: 0, points: 0, topLevelAt: 1500, invitesLeft: 0 };
const check = (error: { message: string } | null) => {
  if (error) throw new Error(friendlyError(error));
};
const db = () => {
  if (!supabase) throw new Error('Disponível só na versão conectada ao servidor.');
  return supabase;
};

export async function loadMyPrive(): Promise<MyPrive> {
  if (!supabase) return NONE;
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return NONE;
  const { data, error } = await supabase.rpc('my_prive');
  check(error);
  return {
    member: !!data.member,
    since: data.since ?? undefined,
    spent: Number(data.spent),
    points: data.points,
    topLevelAt: data.top_level_at,
    conciergeWhatsapp: data.concierge_whatsapp ?? undefined,
    conciergeHours: data.concierge_hours ?? undefined,
    invitesLeft: data.invites_left,
  };
}

export async function listInvites(): Promise<PriveInvite[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('prive_invites').select('code, expires_at, used_at').eq('from_team', false).order('created_at', { ascending: false });
  check(error);
  return (data ?? []).map((r) => ({ code: r.code, expiresAt: r.expires_at, used: !!r.used_at })).filter((i) => i.used || i.expiresAt > new Date().toISOString());
}
export async function createInvite(): Promise<string> {
  const { data, error } = await db().rpc('create_prive_invite');
  check(error);
  return data;
}
export async function redeemInvite(code: string): Promise<void> {
  const { error } = await db().rpc('redeem_prive_invite', { p_code: code });
  check(error);
}

const toRequest = (r: Record<string, any>): ConciergeRequest => ({
  id: r.id, kind: r.kind, status: r.status, wantedOn: r.wanted_on ?? undefined, area: r.area ?? undefined, createdAt: r.created_at,
});
export async function listRequests(): Promise<ConciergeRequest[]> {
  const { data, error } = await db().from('concierge_requests').select('*').order('updated_at', { ascending: false });
  check(error);
  return (data ?? []).map(toRequest);
}
export async function loadRequest(id: string): Promise<{ request: ConciergeRequest; messages: ConciergeMessage[] }> {
  const [req, msg] = await Promise.all([
    db().from('concierge_requests').select('*').eq('id', id).maybeSingle(),
    db().from('concierge_messages').select('*').eq('request_id', id).order('id'),
  ]);
  check(req.error ?? msg.error);
  if (!req.data) throw new Error('Pedido não encontrado.');
  return {
    request: toRequest(req.data),
    messages: (msg.data ?? []).map((m) => ({ id: m.id, fromTeam: m.from_team, body: m.body, createdAt: m.created_at })),
  };
}
export async function openRequest(r: { kind: ConciergeKind; details: string; wantedOn?: string; area?: string; bookingId?: string }): Promise<string> {
  const { data, error } = await db().rpc('open_concierge_request', {
    p_kind: r.kind, p_details: r.details, p_wanted_on: r.wantedOn ?? null, p_area: r.area ?? null, p_booking: r.bookingId ?? null,
  });
  check(error);
  return data;
}
export async function sayToConcierge(id: string, body: string): Promise<void> {
  const { error } = await db().rpc('concierge_say', { p_request: id, p_body: body });
  check(error);
}
