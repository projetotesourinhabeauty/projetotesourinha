/**
 * Regras de senha para contas novas (cliente e profissional).
 * Mantenha igual à configuração do Supabase Auth (Authentication > Sign In / Providers > Email):
 * mínimo de 8 caracteres e "Letters and digits". O banco recusa o que fugir disso.
 * O login continua aceitando as senhas antigas, de 6+ caracteres.
 */
export const PASSWORD_MIN = 8;

export type PasswordRule = { label: string; ok: boolean };

export function passwordRules(password: string, confirm: string): PasswordRule[] {
  return [
    { label: `Pelo menos ${PASSWORD_MIN} caracteres`, ok: password.length >= PASSWORD_MIN },
    { label: 'Pelo menos uma letra (a-z)', ok: /[a-z]/i.test(password) },
    { label: 'Pelo menos um número (0-9)', ok: /\d/.test(password) },
    { label: 'As duas senhas são iguais', ok: confirm.length > 0 && password === confirm },
  ];
}

/** Mensagem de erro para o cadastro, ou null se a senha estiver boa. */
export function passwordProblem(password: string, confirm: string): string | null {
  const [len, letter, digit, same] = passwordRules(password, confirm);
  if (!len!.ok || !letter!.ok || !digit!.ok) return `Crie uma senha com pelo menos ${PASSWORD_MIN} caracteres, misturando letras e números.`;
  if (!same!.ok) return 'As senhas não conferem. Digite a mesma senha nos dois campos.';
  return null;
}
