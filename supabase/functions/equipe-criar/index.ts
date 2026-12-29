// Edge Function "equipe-criar": o administrador cria no painel a conta de alguém da equipe que ainda
// não tem cadastro. POST { name, email, level, modules } ou { reset: id }. Devolve a senha provisória uma única vez;
// a pessoa cria a própria senha na primeira entrada. Quem já tem conta recebe o acesso direto pelo
// painel (admin_set_team), sem passar por aqui.
import { asCaller, cors, reply, service } from '../_shared/mp.ts';

/** 12 letras e números sem os que se confundem (0/O, 1/l/I), em grupos de 4 para ditar. */
function newPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  while (out.length < 12) {
    // Descarta o fim da faixa para todas as letras terem a mesma chance.
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < 256 - (256 % alphabet.length) && out.length < 12) out += alphabet[b % alphabet.length];
    }
  }
  return /[a-z]/.test(out) && /[A-Z]/.test(out) && /\d/.test(out) ? out.replace(/(.{4})(?=.)/g, '$1-') : newPassword();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Método não permitido' }, 405);

  const caller = asCaller(req);
  const { data: me } = await caller.auth.getUser();
  if (!me.user) return reply({ error: 'Entre na sua conta' }, 401);
  const { data: admin } = await caller.rpc('is_admin');
  if (admin !== true) return reply({ error: 'Somente administradores' }, 403);

  const body = await req.json().catch(() => null);

  // Senha provisória perdida: gera outra, só enquanto a pessoa não criou a dela.
  if (body?.reset) {
    const { data: found } = await service.auth.admin.getUserById(String(body.reset));
    if (found?.user?.user_metadata?.trocar_senha !== true) return reply({ error: 'Esta pessoa já usa a própria senha.' }, 400);
    const password = newPassword();
    const { error } = await service.auth.admin.updateUserById(found.user.id, { password });
    if (error) {
      console.error('equipe-criar: nova senha', error.message);
      return reply({ error: 'Não foi possível gerar outra senha. Tente de novo.' }, 500);
    }
    return reply({ id: found.user.id, password });
  }

  const name = String(body?.name ?? '').trim().slice(0, 120);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const level = String(body?.level ?? '');
  if (name.length < 2) return reply({ error: 'Informe o nome' }, 400);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: 'E-mail inválido' }, 400);
  if (!['admin', 'subadmin', 'operador'].includes(level)) return reply({ error: 'Escolha o nível de acesso' }, 400);

  const password = newPassword();
  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name, trocar_senha: true },
  });
  if (error || !data.user) {
    if (error?.code === 'email_exists') return reply({ error: 'Este e-mail já tem conta. Atualize a página e procure a pessoa na lista.' }, 409);
    console.error('equipe-criar', error?.message);
    return reply({ error: 'Não foi possível criar a conta. Tente de novo.' }, 500);
  }

  // Com o login de quem chamou: quem decide e registra na auditoria é o banco.
  const { error: denied } = await caller.rpc('admin_set_team', { p_user: data.user.id, p_level: level, p_modules: body?.modules ?? {} });
  if (denied) {
    const { error: undo } = await service.auth.admin.deleteUser(data.user.id);
    if (undo) console.error('equipe-criar: conta sem acesso não foi desfeita', data.user.id, undo.message);
    return reply({ error: denied.message }, 400);
  }
  return reply({ id: data.user.id, password });
});
