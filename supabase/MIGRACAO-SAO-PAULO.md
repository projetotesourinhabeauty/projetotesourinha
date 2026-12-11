# Migração do Supabase para São Paulo (plano Free)

O Supabase não muda a região de um projeto. O caminho é este:

1. Copiar os dados do projeto atual para o seu computador.
2. Pausar o projeto atual.
3. Criar um projeto novo em São Paulo.
4. Montar o banco pelas migrações do repositório.
5. Restaurar os dados.

O plano Pro fica para o lançamento.

| | Projeto atual | Projeto novo |
| --- | --- | --- |
| Ref | `nwykuwvtmvwlycizojom` | `NOVOREF` (aparece na URL do painel depois de criado) |
| Região | us-east-1 (Virgínia, EUA) | sa-east-1 (São Paulo) |
| Dados em 11/12/2026 | 3 contas, 4 agendamentos, 2 matrículas, 1 pedido, 4 fotos | — |

Os comandos abaixo são para o PowerShell, rodados de dentro de `supabase/scripts/migracao`. Não é preciso Docker.

## 0. Antes de começar

- [ ] Rode `npm install` em `supabase/scripts/migracao`.
- [ ] Tenha à mão o token do Mercado Pago (`MP_ACCESS_TOKEN`), pego no painel do Mercado Pago. O Supabase não mostra de volta os segredos já salvos.
- [ ] Anote as configurações de login do projeto atual (**Authentication**): Site URL, Redirect URLs, se "Confirm email" está ligado, SMTP e modelos de e-mail. Um print de cada tela basta.

## 1. Backup do projeto atual

No painel do projeto atual:

1. Clique em **Connect**, escolha **Session pooler** e copie a connection string.
2. Se não souber a senha do banco, troque-a em **Database > Settings**. Prefira uma senha só com letras e números, para não precisar codificar caracteres especiais na URL.

Depois rode:

```powershell
$env:ORIGEM_DB_URL = "postgresql://postgres.nwykuwvtmvwlycizojom:SENHA@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
$env:ORIGEM_URL    = "https://nwykuwvtmvwlycizojom.supabase.co"
node exportar.mjs
```

O script salva em `backup/AAAA-MM-DD-HHMM/`:

- as contas de login (`auth.users`, `auth.identities`), com as senhas criptografadas;
- todas as tabelas do schema `public`, em JSON;
- os arquivos dos buckets `fotos` e `materiais`.

Confira na tabela que ele imprime se as quantidades batem com o painel. Copie a pasta para um lugar seguro fora do computador, como o Google Drive. Ela tem dados pessoais: nunca faça commit dela (o `.gitignore` já bloqueia).

> A estrutura do banco (tabelas, regras, gatilhos) não vai no backup, porque ela é recriada pelas migrações do repositório. Para guardar também uma cópia completa no formato do Supabase, use `supabase db dump` (precisa de Docker); veja o [guia oficial](https://supabase.com/docs/guides/platform/migrating-within-supabase).

## 2. Pausar o projeto atual

O plano Free permite 2 projetos ativos por organização, e hoje a organização já tem 2 (`projetotesourinha` e `grava`).

- **Opção A, sem tempo fora do ar:** se o `grava` puder ficar parado alguns dias, pause ele. O projeto atual continua no ar até o passo 7 e só então é pausado.
- **Opção B, a sua ideia original:** pause o projeto atual em **Project Settings > General > Pause project**. Do passo 2 ao passo 7 os apps ficam sem banco. Hoje isso não afeta ninguém.

Um projeto pausado pode ser restaurado pelo painel por até 90 dias. Depois disso, só dá para baixar o backup e os arquivos.

## 3. Criar o projeto em São Paulo

Em **New project**:

- Organização: a mesma.
- Nome: `projetotesourinha`.
- Região: **South America (São Paulo)**.
- Plano: Free.
- Senha do banco: forte, guardada num gerenciador de senhas.

## 4. Estrutura do banco

1. Abra `supabase/setup-completo.sql`. Ele já inclui as migrações 0001 a 0017, com as correções de segurança.
2. Troque o único `nwykuwvtmvwlycizojom` do arquivo pelo `NOVOREF`. É a URL que o gatilho de push usa para chamar a função `enviar-push`.
3. Cole tudo no **SQL Editor** do projeto novo e clique em **Run**.
4. Em **Integrations > Cron**, confira se a tarefa `lembretes-agendamento` aparece, rodando a cada 10 minutos.

## 5. Restaurar dados e arquivos

No projeto novo, pegue a connection string em **Connect > Session pooler** e a chave secreta em **Project Settings > API Keys**. A chave secreta dá acesso total: use só nesta janela do PowerShell e não salve em arquivo.

```powershell
$env:DESTINO_DB_URL      = "postgresql://postgres.NOVOREF:SENHA@aws-0-sa-east-1.pooler.supabase.com:5432/postgres"
$env:DESTINO_URL         = "https://NOVOREF.supabase.co"
$env:DESTINO_SERVICE_KEY = "sb_secret_..."
node importar.mjs backup/AAAA-MM-DD-HHMM
```

O que o script faz, numa única transação (se algo falhar, nada é gravado):

- recusa um destino que já tenha contas;
- esvazia as tabelas do `public`, porque as migrações já inserem categorias, regras de pontos e dados de demonstração;
- copia contas e dados com os gatilhos desligados, como manda o guia oficial, para não gerar pontos, avisos ou perfis em dobro;
- troca a URL do projeto antigo pela do novo nas fotos de cursos e produtos;
- acerta a numeração dos pedidos.

Depois envia os arquivos para o Storage. Se algum arquivo falhar, reenvie só os arquivos com `node importar.mjs backup/AAAA-MM-DD-HHMM --so-arquivos`.

As senhas continuam as mesmas, mas todo mundo precisa entrar de novo, porque as sessões não são copiadas.

## 6. Edge Functions e segredos

As três funções (`enviar-push`, `mp-pagar`, `mp-webhook`) rodam sem exigir login do Supabase. O Mercado Pago e o próprio banco chamam essas funções sem token, então publique com `--no-verify-jwt`:

```powershell
npx supabase@latest login
npx supabase@latest functions deploy --no-verify-jwt --project-ref NOVOREF   # na raiz do repositório
```

Se o comando pedir Docker, acrescente `--use-api`. Também dá para publicar pelo painel (**Edge Functions > Deploy a new function**), colando o `index.ts` de cada pasta e desligando "Verify JWT".

Em **Edge Functions > Secrets**, cadastre:

- `MP_ACCESS_TOKEN`
- `SITE_URL` = `https://tesourinhabeauty1.vercel.app`

`SUPABASE_URL` e as chaves do projeto já vêm prontas. O endereço de aviso do Mercado Pago é montado a partir de `SUPABASE_URL`, então não precisa mudar nada no painel do Mercado Pago.

## 7. Configurações e apps

**No painel do projeto novo (Authentication):** refaça o que você anotou no passo 0: Site URL, Redirect URLs, Confirm email, SMTP e modelos de e-mail.

**Na Vercel (projeto `projetotesourinha`, Settings > Environment Variables):**

- troque `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY`, e também as `VITE_SUPABASE_*`, se existirem;
- a chave pública é a publishable (`sb_publishable_...`), em **API Keys**;
- faça um novo deploy da `main`.

**No repositório:** `apps/mobile/eas.json` e `apps/pro/eas.json` têm a URL e a chave pública do projeto antigo. Troque as duas em cada arquivo, faça commit e gere novos builds no EAS.

**Na sua máquina:** atualize os arquivos `.env` locais de cada app.

Se escolheu a opção A no passo 2, pause agora o projeto dos EUA e reative o `grava` quando quiser.

## 8. Testar

- [ ] Entrar com uma conta antiga, com a mesma senha.
- [ ] Criar uma conta nova: o perfil aparece em `profiles`.
- [ ] Agendar, concluir pelo app Pro e ver os pontos.
- [ ] Receber o push do aviso.
- [ ] Abrir um material de curso: o link é temporário e só funciona para quem está inscrito.
- [ ] Ver fotos de profissionais, cursos e produtos.
- [ ] Pagar um pedido da loja no modo de teste do Mercado Pago e ver o status mudar.
- [ ] Usar o painel admin: listas, aprovação e upload de PDF.
- [ ] Conferir o Security Advisor do projeto novo, que deve vir sem erros.

## 9. Depois da migração

- Deixe o projeto antigo pausado como reserva e apague-o quando o novo estiver estável, antes dos 90 dias se não quiser mais restaurá-lo.
- O Free não tem backup automático. Até o lançamento, rode `node exportar.mjs` contra o projeto novo pelo menos uma vez por dia, de preferência agendado, por exemplo numa GitHub Action com os segredos do repositório. Guarde as cópias fora do Supabase.
- O Free pausa o projeto depois de 7 dias sem uso. Fique atento ao e-mail de aviso.
- No lançamento, passe para o Pro: backup diário com 7 dias de retenção, sem pausa e com bloqueio de senhas vazadas.

Os scripts foram testados de ponta a ponta em bancos locais. O teste exporta de um banco com as migrações 0001 a 0016 e dados reais de uso, e importa num banco novo com 0001 a 0017. Ele confere que:

- as quantidades de contas, perfis, pontos, avisos e pedidos batem;
- as senhas foram preservadas;
- as URLs das fotos foram trocadas;
- a numeração dos pedidos continua;
- o bucket `materiais` está privado;
- os arquivos foram enviados.
