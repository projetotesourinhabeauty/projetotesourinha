# Tesourinha Beauty

Marketplace de beleza e cuidados pessoais ligado à Associação Tesourinha: clientes agendam serviços, profissionais e estabelecimentos atendem, alunos fazem cursos na Academia. O produto, as regras de negócio e o roadmap estão no PRD: [docs/PRD.md](docs/PRD.md) (cópia do PRD vivo; o link está no topo do arquivo).

## Repositório

- Oficial: `github.com/projetotesourinhabeauty/projetotesourinha`. A Vercel publica a branch `main` em produção (`tesourinhabeauty1.vercel.app`).
- Trabalhe numa branch e abra PR para `main`. Não faça push direto na `main`.
- O repositório antigo `terapimax/tesourinha_beauty` está desatualizado: não use como base.

## Estrutura

| Pasta | O que é | Stack |
| --- | --- | --- |
| `apps/mobile` | App do cliente (Tesourinha): busca, agendamento, Academia, loja, pontos | Expo SDK 58, Expo Router, TypeScript |
| `apps/pro` | App do profissional (Tesourinha Pro) | Expo SDK 58, Expo Router, TypeScript |
| `apps/admin` | Painel web da equipe Tesourinha e dos professores | React + Vite |
| `apps/landing` | Site institucional | Vite |
| `supabase/migrations` | Banco: tabelas, RLS, gatilhos, funções (`NNNN_descricao.sql`) | Postgres 17 |
| `supabase/functions` | Edge Functions `enviar-push`, `mp-pagar`, `mp-webhook`, `mp-conectar`, `mp-testar`, `mp-devolver`, `cep`, `equipe-criar` (código comum em `_shared/mp.ts`) | Deno |
| `supabase/tests` | Testes de segurança do banco em PGlite, sem Docker | Node |
| `scripts/build-vercel.mjs` | Monta o site único: `/`, `/app`, `/profissional`, `/admin` (PWA) | Node |

### Código compartilhado

- A fonte é sempre `apps/mobile/src`. Não edite as cópias.
- `apps/pro/scripts/sync-shared.mjs` copia tema, `lib/`, `data/` e componentes do mobile para `apps/pro/src`. As cópias estão versionadas: depois de mudar um arquivo compartilhado, rode `npm run sync-shared` em `apps/pro` e faça commit dos dois lados.
- `apps/admin/scripts/sync-shared.mjs` copia só `catalog.ts`, `types.ts` e `icons.ts` para `apps/admin/src/shared` (fora do git).

## Comandos

Instale as dependências em cada app com `npm ci` (não há workspace na raiz).

```bash
# Tipos (rode antes de dar uma tarefa por concluída)
cd apps/mobile && npm run typecheck
cd apps/pro    && npm run typecheck     # já roda o sync-shared
cd apps/admin  && npm run typecheck     # já roda o sync-shared

# Lint
cd apps/admin && npm run lint           # oxlint

# Testes
cd apps/mobile     && npm run test:mappers
cd supabase/tests  && npm install && npm test   # aplica todas as migrações e roda os 4 arquivos de teste em paralelo

# Edge Functions (tipos; precisa do Deno ou npx deno@2)
npx deno@2 check --node-modules-dir=none supabase/functions/*/index.ts

# Site completo, como na Vercel
node scripts/build-vercel.mjs           # saída em dist/
```

- `npx expo lint` em `apps/mobile` instala ESLint, altera `package.json` e `package-lock.json` e cria `eslint.config.js`. Se não for a intenção, desfaça antes do commit.
- Em `apps/mobile` e `apps/pro`, siga o `AGENTS.md` de cada app: consulte a documentação da versão do Expo e use `npx expo install` para adicionar pacotes.

- O GitHub roda tudo isso a cada PR (`.github/workflows/testes.yml`), sem acesso ao banco de produção.

## Banco de dados (Supabase)

- Cada mudança é uma migração nova em `supabase/migrations`, com o próximo número. Nunca edite uma migração já aplicada.
- Depois de criar uma migração, regenere o arquivo único `supabase/setup-completo.sql`:
  `node --experimental-strip-types supabase/scripts/generate-seed.mjs` (na raiz; também regenera `0004_seed_demo.sql` a partir de `apps/mobile/src/data/catalog.ts`).
- Toda regra de segurança nova ganha um teste em `supabase/tests` (`seguranca.test.mjs`; Pet Show, Privé e Ajustes em `fase4.test.mjs`; equipe do painel em `equipe.test.mjs`). Rode `npm test` lá antes de aplicar em qualquer projeto.
- Antes de aplicar em produção, confira o Security Advisor do Supabase e em qual projeto você está: a mudança para São Paulo está descrita em [supabase/MIGRACAO-SAO-PAULO.md](supabase/MIGRACAO-SAO-PAULO.md).

### Regras de segurança

- RLS ligado em toda tabela.
- Preço, status, pontos, comissão, matrícula e certificado são decididos no banco, por gatilho ou função. O app só pede; nunca confie em valores enviados pelo cliente.
- Funções `security definer` sempre com `set search_path = public` e `revoke execute ... from public, anon` quando não forem públicas.
- A chave `service_role` nunca vai para apps, painel ou site; só para Edge Functions.
- Arquivos privados saem por link assinado. O bucket `materiais` é privado desde a 0017: use `materialUrl` (`apps/mobile/src/lib/materials.ts`) e `materialLink` (`apps/admin/src/data/academic.ts`).
- `enviar-push` e `mp-devolver` só atendem chamadas do banco: use `private.call_function`, que manda o segredo `x-tesourinha-secret`.
- O bucket `pets` (carteirinhas e fotos de boletim) é privado: use `signedUrls` (`apps/mobile/src/data/pets.ts`).
- Views em `public` sempre com `security_invoker = true`. Dado mínimo que precise atravessar o RLS sai de função no schema `leitura`.
- Endereço completo do cliente (`booking_addresses`) só aparece para o profissional com a reserva garantida. A posição no mapa vem do CEP, gravada pela função `cep`; o app nunca envia coordenadas, distância ou taxa.
- Acesso ao painel em três níveis (0029): administrador (`is_admin()`), subadministrador e operador (`panel_team`). Tela nova do painel usa `panel_can(tela, edita?)` nas políticas e funções, e entra em `MODULES` (`apps/admin/src/data/team.ts`) e na lista das funções `panel_can` e `admin_set_team`. Comissões, Pagamentos, Ajustes, auditoria e a própria equipe ficam só com `is_admin()`. Ninguém da equipe age sobre o próprio cadastro, pedido, pontos ou certificado.
- Segredos nunca vão para o repositório. As credenciais do Mercado Pago (Access Token, Client Secret) são gravadas pelo admin no painel (tela Pagamentos) e ficam no Vault do Supabase; só funções `service_role` as leem, e a API nunca devolve o valor. Tokens dos profissionais (OAuth) também ficam no Vault. `SITE_URL` e, como reserva, `MP_ACCESS_TOKEN` ficam nos segredos das Edge Functions.

## Variáveis de ambiente

- Apps Expo: `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY` (modelo em `apps/mobile/.env.example`). Sem elas o app roda em modo demonstração.
- Painel: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (ou as `EXPO_PUBLIC_*`), `VITE_SITE_URL`.
- Dados de exemplo do painel: ficam em `apps/admin/src/data/demo` e só no navegador, nunca no banco. O administrador liga na Visão geral. Tela nova do painel ganha dados ali e uma dica em `DemoBanner.tsx`.
- Na Vercel, as mesmas variáveis ficam no projeto `projetotesourinha`.

## Regras de negócio que o código precisa respeitar

- Receita por comissão sobre todos os serviços pagos pelo app. O admin muda o percentual a qualquer momento (global, por vertical, categoria ou parceiro) e agenda campanhas de taxa 0% por período.
- O percentual vale a partir da reserva: fica gravado no agendamento, e mudanças no painel só afetam agendamentos novos. Toda alteração fica auditada.
- Sem mensalidade para clientes, profissionais ou estabelecimentos. Assinatura existe só para alunos da Academia.
- Um único app Pro com dois modos, Autônomo e Estabelecimento. Atendimento a domicílio é opção de cada serviço, não um app separado.
- Pet Show e Tesourinha Privé (área VIP) são verticais dentro do app do cliente. A comissão Privé vale só para reservas feitas pela área Privé.
- Opção que a equipe possa querer mudar vai para a tela Ajustes do painel (tabela `app_settings`), com valor padrão seguro. O que os apps precisam ler sai pela view `app_config`.

## Convenções

- Interface, comentários, mensagens de erro e mensagens de commit em português do Brasil, no estilo dos commits existentes (frase curta dizendo o que muda para o usuário).
- Imports com o alias `@/` (aponta para `src/`). Rotas do Expo Router ficam em `src/app`; o resto fica fora dessa pasta.
