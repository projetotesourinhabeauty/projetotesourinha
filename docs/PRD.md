# PRD — Tesourinha Beauty

> Cópia exportada em 28/12/2026 do PRD vivo (Claude Docs): https://claude.ai/artifact/RrrBAPJNGu9dKttWwa1rtH — em caso de diferença, vale a versão online. Reexporte este arquivo quando o PRD mudar.

## Visão geral

Tesourinha Beauty é um marketplace de beleza e cuidados pessoais, ligado à Associação Tesourinha. Ele forma profissionais na Academia e leva clientes até eles: no salão, na clínica, no estúdio, no pet shop ou em casa. A receita vem de comissão sobre os serviços pagos pelo app, com percentual definido pelo admin. Clientes, profissionais e estabelecimentos não pagam mensalidade.

**Problema.** O agendamento de beleza costuma passar por WhatsApp, sem preço, disponibilidade ou reputação verificável. Profissionais autônomos, muitos recém-formados, não têm vitrine nem gestão. Estabelecimentos perdem horários com faltas e não têm canal próprio para atrair clientes novos.

**Proposta de valor**

| Para quem | O que ganha |
| --- | --- |
| Cliente | Encontra, compara e agenda em segundos; paga no app com garantia; acumula pontos. |
| Profissional autônomo | Vitrine, agenda, recebimento por Pix e clientes novos, sem mensalidade. |
| Estabelecimento | Agenda da equipe, menos faltas com sinal, repasse automático e clientes novos. |
| Aluno | Curso gratuito ou pago, certificado verificável e caminho direto para o primeiro cliente. |
| Associação Tesourinha | Receita por comissão que financia a formação gratuita. |

**Diferenciais que nenhum concorrente junta**

1. **Da formação ao primeiro cliente.** Quem conclui um curso vira profissional com selo "Formada Tesourinha", comissão reduzida e destaque nas buscas.
2. **Garantia Tesourinha.** Serviço pago no app que não sai como combinado é refeito ou reembolsado.
3. **Avaliação verificada.** Só avalia quem teve atendimento concluído e pago; fotos de antes e depois só com consentimento.
4. **Passaporte de Beleza.** Ficha do cliente (fórmulas de cor, alergias, preferências) que ele leva a qualquer profissional, com consentimento.
5. **Domicílio seguro.** Identidade verificada dos dois lados, check-in com localização e botão de emergência.
6. **Lembrete de manutenção.** O app avisa quando a progressiva, a unha ou a sobrancelha "vence" e já oferece horários.
7. **Pet Show e Tesourinha Privé.** Verticais próprias para pets e para o público premium, descritas abaixo.

## Personas e perfis de acesso

Uma mesma conta pode ter vários papéis: a aluna de hoje é cliente e, depois de formada, profissional. Hoje o banco guarda um único papel por pessoa (`profiles.role`), o que precisa virar uma tabela de vínculos (pessoa × papel × estabelecimento).

| Perfil | Quem é | O que precisa | Onde usa |
| --- | --- | --- | --- |
| Cliente | Pessoa que agenda serviços de beleza e cuidados | Achar horário perto, preço claro, pagar no app | App Tesourinha |
| Cliente Privé | Cliente premium, exigente ou com agenda apertada | Profissionais de elite, prioridade, sigilo, concierge | App Tesourinha, área Privé |
| Tutor de pet | Dono de cão ou gato | Banho e tosa confiável, leva e traz, histórico do pet | App Tesourinha, Pet Show |
| Aluno | Quem faz curso gratuito, pago ou por assinatura | Aulas, presença, materiais, certificado, vagas | App Tesourinha, Academia |
| Profissional autônomo | Trabalha por conta própria, inclusive a domicílio | Agenda, vitrine, recebimento, clientes novos | App Tesourinha Pro, modo Autônomo |
| Dono ou gestor de estabelecimento | Salão, clínica de estética, estúdio, espaço, pet shop | Agenda da equipe, salas, repasses, relatórios | App Tesourinha Pro, modo Estabelecimento |
| Profissional de equipe | Trabalha dentro de um estabelecimento | Ver a própria agenda e comissão interna | App Tesourinha Pro, convidado pelo estabelecimento |
| Recepção | Atende telefone e balcão do estabelecimento | Lançar encaixes e confirmar chegadas | App Tesourinha Pro, acesso restrito |
| Professor | Instrutor da Academia | Turmas, chamada, materiais, notas | Painel (área do professor) |
| Admin Tesourinha | Equipe da Associação: operação, financeiro, moderação | Comissões, aprovações, curadoria Privé, repasses, auditoria | Painel web |

## Modelo de negócio

A comissão só é cobrada se o pagamento passar pelo app. Sem isso, cliente e profissional combinam por fora e a plataforma não recebe. Por isso o pagamento no app (Pix e cartão, com divisão automática no Mercado Pago) é requisito de lançamento. Hoje o app só cobra pedidos da loja; os serviços são pagos direto ao profissional.

**Qual percentual vale.** A regra mais específica vence:

1. Acordo com o parceiro (um profissional ou estabelecimento específico)
2. Categoria (ex.: coloração, estética facial, banho e tosa)
3. Cidade
4. Vertical (Beleza, Pet Show, Privé)
5. Padrão global

Campanhas com prazo se sobrepõem a qualquer nível, inclusive com taxa 0%: dias de incentivo e campanhas por cidade. Benefícios (boas-vindas e formados Tesourinha) são automáticos e só valem quando deixam a comissão menor; nunca encarecem.

Se duas campanhas valem ao mesmo tempo, vence a mais específica; no mesmo nível, a de menor taxa. Entre regras fixas do mesmo nível, vale a que começou por último, o que permite agendar um aumento com aviso prévio. A data que conta é a da reserva. Encaixes lançados pelo profissional são pagos por fora e não têm comissão.

**Regras obrigatórias**

- O percentual fica gravado no agendamento no momento da reserva. Mudança no painel vale só para agendamentos novos.
- Toda alteração fica no histórico de auditoria: quem mudou, de quanto para quanto e quando.
- Aumento de comissão tem aviso prévio aos parceiros no app Pro, com push, e lembrete 7 dias antes. Prazo de 30 dias, editável no painel; quando uma mudança não respeita o prazo, o painel alerta mas não bloqueia (decisão de 28/12/2026). O aviso por e-mail entra quando o servidor de e-mail for configurado.
- Teto opcional em reais por atendimento, para não penalizar serviços caros.
- Antes de confirmar, o parceiro vê quanto recebe líquido.
- A taxa do meio de pagamento (Pix ou cartão) é separada da comissão e aparece no extrato.

**Como reduzir a barreira de entrada**

- **Comissão em todos os serviços.** Todo atendimento pago pelo app gera comissão; é a receita que sustenta a plataforma.
- **Campanhas de taxa 0%.** O admin agenda períodos sem comissão (um dia, uma semana, datas comemorativas) e escolhe o alcance: toda a plataforma, uma vertical, categoria, cidade ou parceiro. Cada campanha tem início e fim, é anunciada aos parceiros com antecedência e fica no histórico de auditoria; o agendamento grava 0% e o nome da campanha.
- **Boas-vindas sem comissão.** Prazo configurável no painel para parceiros novos, contado da aprovação de cada um, com lembrete 7 dias antes de acabar.
- **Desconto por mérito.** Comissão menor para formados Tesourinha e para quem mantém nota alta e poucas faltas.
- **Ferramentas grátis.** Agenda, lembretes, vitrine e link próprio de agendamento, sem mensalidade.
- **Dinheiro rápido.** Repasse por Pix e antecipação opcional.

**Fontes de receita** (nenhuma é mensalidade de parceiro)

| Fonte | Como cobra |
| --- | --- |
| Serviços de beleza e Pet Show | Comissão percentual configurável |
| Tesourinha Privé | Comissão própria sobre preços premium |
| Academia: curso pago | Venda avulsa |
| Academia: assinatura | Mensal ou anual, só para alunos |
| Academia: curso gratuito | Sem cobrança (missão social) |
| Loja | Margem dos produtos; preço Pro para profissionais (já existe) |
| Destaque pago | Opcional, por uso, avaliado depois do lançamento |

## Arquitetura de apps

Decisão recomendada: dois apps nas lojas e um painel web. O app **Tesourinha** atende cliente, aluno, tutor de pet e cliente Privé. O app **Tesourinha Pro** tem dois modos, **Autônomo** e **Estabelecimento**, alternados por um toque no topo da tela. Atendimento a domicílio é uma opção de cada serviço dentro do Pro, não um app separado.

**Diagrama: um app Pro com dois modos atende autônomos e estabelecimentos** (versão em texto do diagrama do PRD online)

```
App Tesourinha          Tesourinha Pro               Painel web                Site e PWA
- Beleza e Pet Show     - Modo Autônomo              - Regras de comissão      - Landing e busca
- Área Privé (VIP)        (inclui domicílio)           e auditoria             - Venda de cursos online
- Academia do aluno     - Modo Estabelecimento       - Aprovação e curadoria     e assinatura
- Loja e pontos           (salões, clínicas,         - Repasses e financeiro   - Verificação de
- Pagamento no app         estúdios, pet shops)      - Cursos e professores      certificados
                        - Equipe e repasses
        |                       |                         |                        |
        v                       v                         v                        v
+--------------------------------------------------------------------------------------------+
|  Supabase em São Paulo (sa-east-1)                                                         |
|  Login (Auth) · Postgres com RLS · Arquivos privados · Edge Functions                      |
+--------------------------------------------------------------------------------------------+
        |                       |                         |
        v                       v                         v
Mercado Pago            Streaming de vídeo          Push e e-mail
(Pix, cartão e divisão) (aulas com link assinado)   (Expo Push e SMTP próprio)
```

Os dois apps, o painel e o site falam com o mesmo banco em São Paulo; pagamentos, vídeos e avisos saem por serviços externos chamados só pelo servidor.

**Por que não um app separado para salões**

- Quem atende no salão e também em casa usaria dois apps e duas agendas, com risco de marcar dois clientes no mesmo horário.
- O app Pro já existe (`apps/pro`); o modo Estabelecimento reaproveita agenda, serviços, horários e ganhos.
- Uma ficha por loja e uma revisão da Apple e do Google em vez de duas.
- O dono do salão costuma ser também profissional: um login, os dois papéis.

Se o dono do projeto quiser uma ficha própria "Tesourinha Salões" nas lojas, o mesmo código gera dois apps com nome e ícone diferentes, com custo baixo.

**Atendimento a domicílio no modo Autônomo e no Estabelecimento**

- Cada serviço marca onde acontece: no local, a domicílio ou os dois.
- O profissional define raio de atendimento e taxa de deslocamento (fixa ou por km).
- O estabelecimento pode enviar um membro da equipe ao endereço do cliente.
- A agenda bloqueia o tempo de deslocamento antes e depois.

| Superfície | Quem usa | O que tem | Situação hoje |
| --- | --- | --- | --- |
| App Tesourinha | Cliente, aluno, tutor de pet, cliente Privé | Busca, agendamento, Pet Show, Privé, Academia, loja, pontos | Existe, com Pet Show e Privé; falta testar o pagamento de serviço |
| App Tesourinha Pro | Autônomos, estabelecimentos, equipe, recepção | Agenda, serviços, horários, ganhos, domicílio, equipe | Existe o modo Autônomo, com domicílio, pets e Privé; falta o modo Estabelecimento |
| Painel web | Equipe Tesourinha, professores | Comissões, aprovações, curadoria Privé, repasses, cursos | Existe; regras de comissão, histórico e repasses prontos; falta auditoria das demais ações |
| Site e PWA | Todos | Landing, versão web dos apps, venda de cursos online, verificação de certificado | Existe; falta venda de cursos |

## Requisitos funcionais

O lançamento depende de 14 requisitos P0: 3 prontos, 8 parciais e 3 por fazer. Os mais pesados são o pagamento de serviços com divisão automática e o motor de comissão, que sustentam o modelo de negócio.

| Módulo | Requisito | Prioridade | Hoje |
| --- | --- | --- | --- |
| Busca | Busca por serviço, bairro, data, preço e nota | P0 · lançamento | Existe |
| Agenda | Dois clientes nunca no mesmo horário, com trava no banco | P0 · lançamento | Existe |
| Agenda | Lista de espera com aviso automático quando um horário vaga | P1 · após lançamento | Falta |
| Agenda | Pacotes e combos: noiva, dia de spa, eventos com equipe | P2 · futuro | Falta |
| Pagamento | Pix e cartão no agendamento, com divisão automática entre parceiro e plataforma | P0 · lançamento | Parcial |
| Pagamento | Sinal configurável e regra de cancelamento e falta | P0 · lançamento | Parcial |
| Pagamento | Extrato do parceiro: bruto, comissão, taxa, líquido e data do repasse | P0 · lançamento | Existe |
| Pagamento | Reembolso e Garantia Tesourinha | P1 · após lançamento | Falta |
| Fiscal | Nota fiscal de serviço sobre a comissão | P0 · lançamento | Falta |
| Painel | Regras de comissão (global, vertical, cidade, categoria, parceiro), campanhas de taxa 0% por período e benefícios (boas-vindas e formados) | P0 · lançamento | Existe |
| Painel | Auditoria de toda ação de admin | P0 · lançamento | Parcial |
| Painel | Aprovação de profissional com documento, selfie e certificados | P0 · lançamento | Parcial |
| Domicílio | Raio de atendimento, taxa de deslocamento e endereço do cliente | P0 · lançamento | Falta |
| Domicílio | Check-in com localização e botão de emergência | P1 · após lançamento | Falta |
| Estabelecimento | Equipe com convites e permissões: dono, gerente, recepção, profissional | P1 · após lançamento | Falta |
| Estabelecimento | Agendas múltiplas, salas e cadeiras | P1 · após lançamento | Falta |
| Estabelecimento | Comissão interna de cada profissional da equipe, calculada no repasse | P1 · após lançamento | Falta |
| Avaliação | Só avalia quem teve atendimento concluído; profissional pode responder | P0 · lançamento | Parcial |
| Comunicação | Push, e-mail e WhatsApp: confirmação, lembrete e manutenção | P1 · após lançamento | Parcial |
| Conta | Login com Google e Apple; telefone verificado | P0 · lançamento | Falta |
| Conta | Exclusão de conta e exportação dos dados (LGPD) | P0 · lançamento | Parcial |
| Loja e pontos | Loja com preço Pro, cupons e pontos, com antifraude | P0 · lançamento | Parcial |
| Cliente | Passaporte de Beleza com consentimento | P2 · futuro | Falta |

## Pet Show

Pet Show usa o mesmo motor de agendamento, com o pet no lugar da pessoa. O tutor agenda banho, tosa e spa em pet shops, com groomers autônomos ou a domicílio, e o preço varia por porte e pelagem. Fica como aba própria dentro do app Tesourinha, com visual mais lúdico, porque o tutor também é cliente de beleza.

**Ficha do pet.** Nome, espécie, raça, porte (P, M, G, GG), pelagem, idade, peso, temperamento (dócil, ansioso, reativo), alergias, foto da carteira de vacinação e veterinário de confiança. Um tutor pode ter vários pets.

**Serviços.** Banho, tosa higiênica, tosa na tesoura, tosa da raça, hidratação, unhas, limpeza de ouvidos, escovação dental e spa. O parceiro preenche uma tabela de preço e duração por porte e pelagem; o app calcula sozinho para cada pet.

**Modalidades**

- No pet shop (estabelecimento do tipo pet shop, no modo Estabelecimento)
- Groomer a domicílio ou em van móvel (modo Autônomo)
- Leva e traz, com rastreamento do trajeto

**Confiança**

- Vacinação em dia conforme a regra de cada parceiro, conferida pela foto da carteira.
- Boletim do atendimento com fotos e observações (pele, pulgas, nós), enviado ao tutor no fim.
- Termo de responsabilidade aceito no app antes do primeiro atendimento.
- Câmera ao vivo opcional para pet shops que tiverem.

**Oferta de profissionais.** Os formados no curso de banho e tosa da Academia, já anunciado na landing, entram direto como groomers com selo "Formada Tesourinha".

**Construído** (migração 0027): ficha do pet, vacinas com lembrete, termo, preço por porte e pelagem, vários pets na mesma visita, leva e traz com aviso por etapas, correção de porte aprovada pelo tutor e boletim com fotos. Falta: pet shop com equipe (depende do modo Estabelecimento), rastreamento no mapa e câmera ao vivo.

## Tesourinha Privé

Tesourinha Privé é a área premium: profissionais escolhidos por curadoria, horários reservados e concierge, sem mensalidade. A receita vem de uma comissão própria, definida pelo admin, sobre preços mais altos. A vitrine Privé fica visível para todos (desperta desejo), mas os benefícios de membro são restritos.

**Como o cliente vira membro Privé**

- Por convite da equipe Tesourinha ou de outro membro.
- Ao chegar ao nível mais alto do programa de pontos.
- Por gasto acumulado em 12 meses, com valor definido no painel.

**O que o membro recebe**

- Concierge humano por WhatsApp para pedidos especiais.
- Horários reservados: profissionais Privé liberam faixas da agenda só para membros.
- Atendimento em casa, hotel, escritório ou evento (noivas, ensaios, viagens).
- Sigilo: termo de confidencialidade assinado pelo profissional e nome do cliente oculto para a equipe do estabelecimento.
- Garantia Privé: refação sem custo e reembolso prioritário.
- Pontualidade garantida: atraso do profissional gera crédito.

**Como o profissional vira Privé** (critérios e valores configuráveis no painel)

- Nota média alta com volume mínimo de atendimentos verificados.
- Poucos cancelamentos e atrasos.
- Portfólio aprovado pela curadoria e entrevista.
- Documentos e antecedentes verificados.
- Certificações da Academia ou externas.
- Reavaliação periódica: quem cai abaixo dos critérios perde o selo.

**Visual.** Variante escura da marca, com vitrine separada da busca comum e selo Privé no perfil do profissional.

**Construído** (migração 0028): área Privé, membros por convite, pontos ou gasto, preço e comissão próprios (só nas reservas feitas pela área Privé), horários reservados, concierge no app e por WhatsApp, Garantia Privé, candidatura do profissional com termo de sigilo e reavaliação semanal. Critérios iniciais, todos editáveis em Ajustes: nota 4,8, 30 atendimentos e até 5% de cancelamentos para o profissional; convite, nível Ouro ou R$ 3.000 em 12 meses para o cliente. Falta: crédito por atraso e conferência de documentos no app.

## Academia e experiência do aluno

O aluno usa a mesma conta e o mesmo app Tesourinha, numa aba Academia. Já existem turma, presença por QR Code, materiais em PDF e certificado com código verificável. Faltam preço, assinatura, aulas em vídeo e progresso; hoje a tabela de cursos nem tem campo de preço.

| Tipo de curso | Como o aluno entra | Pagamento |
| --- | --- | --- |
| Gratuito | Inscrição direta; vagas limitadas nos presenciais | Nenhum |
| Pago | Compra avulsa do curso | Pix ou cartão, com parcelamento |
| Assinatura (Clube Academia) | Todos os cursos online enquanto a assinatura estiver ativa | Mensal ou anual, cobrança recorrente |

A assinatura vale só para alunos; clientes, profissionais e estabelecimentos continuam sem mensalidade.

**Telas da aba Academia**

1. **Início:** continuar assistindo, próxima aula presencial com o QR de presença, avisos da turma.
2. **Meus cursos:** progresso por módulo e trilha recomendada.
3. **Aula:** vídeo com velocidade e legenda, material da aula, anotações e dúvidas ao professor.
4. **Avaliação:** quiz por módulo e prova final, com nota mínima para certificar.
5. **Certificados:** PDF com QR Code que abre a verificação pública no site.
6. **Carreira:** vagas recomendadas, currículo e o botão "Quero atender pela Tesourinha", que abre o cadastro Pro já com o selo de formada.

**Regras de acesso**

- Conteúdo pago só abre com matrícula ativa conferida no banco, nunca só no app.
- Vídeos e PDFs saem por link temporário assinado. Hoje o bucket de materiais é público.
- Assinatura cancelada mantém o acesso até o fim do período pago; certificados emitidos continuam válidos.
- Vídeo fica num serviço de streaming (por exemplo Bunny Stream, Mux ou Cloudflare Stream), não no Storage do Supabase.

**Professor.** Área no painel web com turmas, chamada, materiais, notas e dúvidas.

**Regras das lojas.** Apple e Google costumam exigir o próprio sistema de pagamento, com taxa, para conteúdo digital vendido dentro do app. Recomendação: vender cursos online e assinatura pelo site e liberar o acesso no app; cursos presenciais podem ser vendidos no app. A regra vigente no Brasil precisa ser confirmada antes do lançamento.

## Requisitos não funcionais

O banco de produção está em us-east-1 (Virgínia, EUA), no plano Free. Ele vai para sa-east-1 (São Paulo) ainda no plano Free, com backup manual, e passa ao Pro no lançamento. O Supabase não muda a região de um projeto existente: cria-se um projeto novo e migram-se os dados ([guia do Supabase](https://supabase.com/docs/guides/platform/migrating-within-supabase)).

**Região e infraestrutura**

- Banco, login, arquivos e funções em São Paulo: menos latência para usuários brasileiros e nenhuma transferência internacional de dados pessoais a justificar pela LGPD.
- Até o lançamento, plano Free com backup manual diário: o Free não tem backup automático e pausa o projeto depois de 7 dias sem uso. No lançamento, plano Pro: backup diário com 7 dias de retenção, sem pausa e com bloqueio de senhas vazadas ([backups](https://supabase.com/docs/guides/platform/backups), [senhas](https://supabase.com/docs/guides/auth/password-security)).
- Ambiente de testes separado, com dados fictícios.
- A Vercel não precisa mudar: o site é estático, sem funções de servidor, e já sai pela rede de borda global.

**Migração para São Paulo**

1. Fazer o backup do projeto atual com a CLI do Supabase (`supabase db dump`: papéis, estrutura e dados) e baixar os arquivos dos buckets `fotos` e `materiais`. Guardar tudo fora do Supabase.
2. Pausar o projeto dos EUA. Projeto pausado não conta no limite de 2 projetos ativos do Free e pode ser restaurado por até 90 dias. Daqui até o passo 9 os apps ficam sem banco.
3. Criar o projeto novo, no Free, na região South America (São Paulo).
4. Aplicar as migrações 0001 a 0017 do repositório oficial; a 0017 traz as correções de segurança. Pular a 0004 (dados de demonstração) se for restaurar os dados reais.
5. Restaurar só os dados (usuários e tabelas públicas) com `psql`, com os gatilhos desligados durante a carga (`session_replication_role = replica`). Hoje são 3 contas e dados de demonstração, então também dá para recomeçar do zero.
6. Publicar as 3 Edge Functions e cadastrar os segredos (`MP_ACCESS_TOKEN`, `SITE_URL`).
7. Recriar os buckets `fotos` e `materiais` (este agora privado) e reenviar os arquivos.
8. Atualizar o que aponta para o projeto antigo: URL fixa no gatilho de push, tarefa agendada de lembretes, URLs de login, SMTP e webhook do Mercado Pago.
9. Trocar `EXPO_PUBLIC_SUPABASE_URL` e a chave pública na Vercel e no EAS e publicar.
10. Testar ponta a ponta. Manter o projeto antigo pausado como reserva e apagá-lo quando o novo estiver estável.
11. Até o lançamento, agendar um backup diário com `supabase db dump` (por exemplo, numa GitHub Action) guardado fora do Supabase. No lançamento, passar para o Pro.

**Segurança**

- Preço, status, pontos, comissão e matrícula são decididos no servidor; o app só pede.
- Admins entram com segundo fator (MFA) e toda ação deles fica auditada.
- Captcha no cadastro e no login.
- Webhooks e funções internas exigem assinatura ou segredo.
- Arquivos privados por padrão, entregues por link temporário.
- Cabeçalhos de segurança no site (CSP, proteção contra iframe).
- Nenhuma migração vai para produção com erro no Security Advisor.

**LGPD**

- Encarregado de dados nomeado, com contato na política de privacidade.
- Consentimento registrado por finalidade: marketing, Passaporte de Beleza, fotos de antes e depois.
- Anamnese de clínica de estética e alergias são dados de saúde, ou seja, sensíveis: consentimento específico e acesso restrito.
- O próprio usuário exporta e exclui seus dados.
- Prazo de retenção definido para logs e documentos de verificação.
- Contrato de tratamento de dados com Supabase, Mercado Pago e demais fornecedores.

**Qualidade e operação**

- Monitoramento de erros (Sentry) e métricas de uso (PostHog ou similar) nos três apps e no painel.
- Integração contínua com typecheck, lint e testes do banco a cada PR. Hoje não há CI nem testes automatizados.
- Desempenho do banco: criar índices nas 17 chaves estrangeiras sem índice e reescrever as 25 políticas que reavaliam o login a cada linha.

## Estado atual

Em 28/12/2026 a Fase 0 está quase concluída e a Fase 1 começou. As 2 falhas críticas e as 4 altas foram corrigidas, o banco roda em São Paulo e o repositório oficial é a única base de código. Para fechar a Fase 0 faltam backup diário e monitoramento de erros.

**GitHub.** O código oficial está em `projetotesourinhabeauty/projetotesourinha`, com `main` como branch padrão; é o que a Vercel publica em produção. A pasta de trabalho local aponta para ele. `CLAUDE.md` e este PRD (`docs/PRD.md`) estão no repositório desde o PR #3. O repositório antigo `terapimax/tesourinha_beauty` está desatualizado e não deve ser usado.

**Supabase** (projeto `projetotesourinha-sp`)

- São Paulo (sa-east-1), plano Free, Postgres 17. Dados migrados do projeto dos EUA em 11/12/2026 e conferidos tabela a tabela.
- Migrações 0001 a 0018 aplicadas. A 0019 (comissão) está pronta e testada, aguardando aplicação.
- 27 tabelas, todas com RLS; Edge Functions `enviar-push`, `mp-pagar` e `mp-webhook`; lembretes a cada 10 minutos.
- Bucket `fotos` público e `materiais` privado, com link temporário.
- Senha de no mínimo 8 caracteres, com letras e números. Confirmação de e-mail desligada durante os testes.
- Sem backup automático: backup manual até o plano Pro.
- O projeto antigo nos EUA (`projetotesourinha`) não é mais usado e deve ser pausado.

**Vercel** (projeto `projetotesourinha`). Site estático em `tesourinhabeauty1.vercel.app`, sem domínio próprio, ligado ao Supabase de São Paulo desde 28/12/2026. Última publicação: PR #3, em 28/12/2026.

**Fase 1 em andamento.** Regras de comissão, campanhas com prazo e histórico de alterações estão prontos no banco e no painel (tela Comissões), e o app Pro mostra a comissão e o valor líquido de cada atendimento. O pagamento de serviços pelo app também está construído: o admin grava as credenciais do Mercado Pago na tela Pagamentos (guardadas criptografadas no cofre do banco, sem leitura de volta), cada profissional conecta a própria conta no app Pro e o cliente paga com Pix ou cartão na reserva, com a comissão separada pelo Mercado Pago (migração 0020, aplicada). Sinal, cancelamento e falta foram construídos na migração 0021: o admin define o sinal mínimo e máximo, o prazo de cancelamento grátis (24 h) e o tempo para pagar; cada profissional escolhe sem sinal, sinal ou valor total; cancelamento tardio ou falta deixa o sinal com o profissional e devolve o resto sozinho pelo Mercado Pago. O extrato do parceiro (migração 0022) mostra, por atendimento, bruto, comissão, taxa do Pix ou cartão, líquido e data do repasse, com os números informados pelo Mercado Pago; está no app Pro (Ganhos › Extrato) e no painel (tela Repasses, com planilha). O aviso antecipado (migração 0023) compara a taxa de cada serviço de cada parceiro antes e depois de toda mudança nas regras e avisa quem for afetado no app Pro, com push: de quanto para quanto e a partir de quando. Antes de salvar, o painel mostra quem será avisado e alerta quando um aumento não respeita o prazo de 30 dias; aumentos ganham um lembrete 7 dias antes, e o app Pro tem a tela Comissão com a taxa de cada serviço e as próximas mudanças. A migração 0024 completa as regras: campanhas por cidade, desconto para formados e boas-vindas para parceiros novos, criados pelo admin em Comissões › Benefícios. Como cidade e selo passam a mexer na taxa, o selo declarado no cadastro só entra depois que a equipe confirma, e a cidade só muda pelo painel depois da aprovação. O teste de pagamento foi adiado para antes do lançamento (decisão de 28/12/2026), incluindo como o Mercado Pago trata a comissão numa devolução parcial.

**O que já está bem feito.** RLS em todas as tabelas; papel do usuário e campos do profissional travados por gatilho; o webhook do Mercado Pago confere o pagamento direto na API; exclusão de conta, política de privacidade e termos publicados; PWA e build das lojas (EAS) configurados.

**Falhas de segurança.** Encontradas lendo políticas, permissões e funções do banco; nada foi explorado. As críticas e as altas foram corrigidas nas migrações 0017 e 0018; a migração para São Paulo ainda depende de backup diário e do plano Pro.

| Falha | O que permite | Correção | Severidade | Status |
| --- | --- | --- | --- | --- |
| Cliente altera qualquer campo do próprio agendamento | Marcar "concluído" gera 50 pontos para si, 20 para o profissional e 100 para quem indicou; pontos viram cupom em reais na loja | Cancelamento só por função no servidor; travar as demais colunas | Crítica | Corrigido |
| Usuário se matricula já como "concluído", com código de certificado escolhido | Certificado falso aceito pela verificação pública, selo de formada e 200 pontos | Matrícula por função no servidor, sempre como "inscrito" | Crítica | Corrigido |
| Qualquer usuário avalia qualquer profissional, sem atendimento | Nota manipulada, inclusive contra concorrentes, e 20 pontos por avaliação | Exigir atendimento concluído do próprio usuário | Alta | Corrigido |
| Profissional lança encaixe e marca como concluído | 20 pontos por encaixe fictício | Pontos só para clientes com conta, com limite diário | Alta | Corrigido |
| Bucket `materiais` público | PDFs dos cursos abertos para quem tiver o link | Bucket privado e link temporário | Alta | Corrigido |
| Banco nos EUA, plano Free, sem backup | Perda de dados irrecuperável e maior latência | Migração para São Paulo com backup manual diário; plano Pro no lançamento | Alta | Em correção |
| Preço do agendamento enviado pelo app | Cliente define o preço; com comissão, vira prejuízo | Preço sempre calculado no servidor | Média | Corrigido |
| Sem trava de horário no banco | Dois clientes reservam o mesmo horário ao mesmo tempo | Trava por profissional e recusa de horário sobreposto no servidor | Média | Corrigido |
| Função `enviar-push` sem autenticação | Qualquer pessoa aciona envios pendentes | Segredo compartilhado no cabeçalho, também na `mp-devolver` (0025) | Média | Corrigido |
| 4 views SECURITY DEFINER e funções internas abertas a visitantes | Consultas ignoram as regras de acesso de quem pergunta | `security_invoker` nas views; revogar acesso anônimo (0025) | Média | Corrigido |
| Consulta de pontos aberta a visitantes | Quem soubesse o id de uma pessoa lia o saldo de pontos dela | Barrar quem não tem login (0025) | Média | Corrigido |
| Webhook do Mercado Pago não confere valor nem assinatura | Risco baixo hoje; obrigatório quando houver divisão de pagamento | Conferir valor pago (0020) e assinatura (0025); falta o admin salvar a assinatura secreta no painel e testar | Média | Em correção |
| Bloqueio de senha vazada desligado; admin sem MFA | Conta de admin exposta a senha fraca | Plano Pro e MFA obrigatório no painel | Média | Em correção |
| 25 políticas lentas, 160 sobrepostas e 17 chaves sem índice | Lentidão com volume | Reescrever políticas e criar índices | Baixa | Aberto |

**Fase 2 e Fase 4.** O atendimento a domicílio está no ar desde 29/12/2026 (migração 0026). Pet Show, Tesourinha Privé e a tela Ajustes do painel foram construídos antes da publicação nas lojas, por decisão de 29/12/2026 (migrações 0027 e 0028). A equipe do painel (migração 0029) tem três níveis, dados pelo administrador em Usuários: administrador, com acesso total; subadministrador, com toda a operação menos comissões, pagamentos, ajustes e equipe; e operador, só com as telas escolhidas, para ver ou editar.

## Roadmap até produção

O lançamento público acontece ao fim da Fase 1, quando a comissão já é cobrada pelo app. Estabelecimentos, Academia paga, Pet Show e Privé entram depois, sobre uma base de clientes já ativa. A duração de cada fase será estimada ao fim da Fase 0, com a base de código unificada.

**Diagrama: o lançamento vem no fim da Fase 1, com a comissão já cobrada pelo app** (versão em texto do diagrama do PRD online)

| Fase | Nome | Entregas | Portão para a fase seguinte |
| --- | --- | --- | --- |
| 0 | Fundação | Repositório único; falhas corrigidas; banco em São Paulo; backup diário | Zero falha crítica e backup diário testado |
| 1 | Comissão | Pagamento no app; divisão automática; regras no painel; sinal e faltas | **Lançamento:** 1º repasse com divisão testada |
| 2 | Salões | Modo equipe; agendas e salas; domicílio seguro; repasse interno | Salões piloto aprovam o modo equipe |
| 3 | Academia | Cursos pagos; assinatura; aulas em vídeo; certificado com QR | 1ª turma paga certificada |
| 4 | Pet e Privé | Pet Show; ficha do pet; curadoria Privé; concierge VIP | — |

Cada fase só começa quando o portão anterior está cumprido; o portão de lançamento exige um repasse real com divisão automática.

**Checklist de lançamento (Fases 0 e 1)**

- [x] Pasta local ligada ao repositório oficial e main como branch padrão
- [x] `CLAUDE.md` e este PRD guardados no repositório
- [x] 2 falhas críticas e 4 altas corrigidas
- [ ] Supabase em São Paulo, com backup diário, uma restauração testada e plano Pro ativo
- [ ] Ambiente de testes separado da produção
- [ ] Sentry e métricas de uso nos apps e no painel
- [x] CI com typecheck, lint e testes do banco (GitHub Actions, a cada PR)
- [ ] Pagamento de serviços com divisão automática, testado com dinheiro real
- [ ] Teste de pagamento com credenciais TEST- do Mercado Pago: reserva, sinal, devolução parcial e extrato (adiado em 28/12/2026; fazer antes de ir para produção)
- [x] Regras de comissão e auditoria no painel
- [x] Equipe do painel: administradores, subadministradores e operadores por tela
- [ ] Emissão de nota fiscal da comissão definida com o contador
- [ ] Login com Google e Apple
- [ ] MFA obrigatório para admins
- [ ] SMTP próprio para os e-mails de login, com o domínio da marca
- [ ] Domínio próprio na Vercel
- [ ] Encarregado de dados nomeado e política de privacidade revisada
- [ ] Contas Apple Developer e Google Play em nome da Associação
- [ ] Piloto com usuários reais em um bairro antes da divulgação

## Métricas de sucesso

A métrica que só a Tesourinha tem é a de alunos que viram profissionais ativos: ela prova a missão social e o modelo ao mesmo tempo. As metas numéricas serão definidas com o dono do projeto depois do piloto.

| Métrica | Como medir | Por que importa |
| --- | --- | --- |
| Valor transacionado (GMV) | Soma dos serviços pagos no app, por mês | Base de toda a receita |
| Comissão efetiva | Comissão recebida dividida pelo GMV | Mostra o custo real de promoções e descontos |
| Pagamento dentro do app | Atendimentos concluídos pagos pelo app, em % | Mede quanto escapa por fora |
| Ativação de parceiros | Aprovados com 1º atendimento pago em até 30 dias, em % | Mostra se a comissão afasta ou não |
| Recompra | Clientes com 2º agendamento em até 90 dias, em % | Retenção e lembrete de manutenção |
| Faltas | Agendamentos com falta do cliente, em % | Efeito do sinal |
| Aluno que vira profissional | Formados com 1º atendimento pago em até 90 dias, em % | Diferencial da Tesourinha |
| Conclusão de curso | Matriculados que concluem, em % | Qualidade da Academia |
| Satisfação (NPS) | Pesquisa trimestral com clientes e parceiros | Saúde da relação |
| Ticket médio Privé e Pet Show | Valor médio por atendimento em cada vertical | Valida as verticais novas |

## Riscos e questões em aberto

O maior risco do modelo é o profissional combinar o pagamento por fora; o maior risco jurídico é a Associação operar diretamente um marketplace com comissão.

| Risco | Mitigação |
| --- | --- |
| Profissional e cliente combinam por fora para fugir da comissão | Garantia, pontos e avaliação só com pagamento no app; campanhas de taxa 0% em datas de incentivo |
| Associação sem fins lucrativos recebendo comissão | Validar com contador e advogado; avaliar empresa separada para operar o marketplace |
| Segurança no atendimento a domicílio | Identidade verificada, check-in com localização, botão de emergência, termos e seguro |
| Procedimentos invasivos em clínicas (toxina, preenchimento) exigem profissional de saúde habilitado | Categoria restrita com registro em conselho verificado, ou fora da plataforma |
| Acidente com animal no Pet Show | Termo de responsabilidade, boletim com fotos e seguro |
| Regras das lojas para cursos digitais | Vender cursos online e assinatura pelo site |
| Dependência de um único provedor de pagamento | Camada de pagamento isolada no código, para trocar de provedor |

**Decisões pendentes do dono do projeto**

- [ ] Quem opera o marketplace: a Associação ou uma empresa, com qual CNPJ e regime tributário
- [ ] Mercado Pago ou outro provedor para a divisão de pagamentos
- [ ] Percentual inicial de comissão e calendário das primeiras campanhas de taxa 0%
- [ ] Prazo de boas-vindas sem comissão
- [ ] Uma ficha "Tesourinha Pro" nas lojas ou duas (Profissionais e Salões)
- [ ] Cidade e bairro do piloto
- [x] Nome da área VIP (Tesourinha Privé) e critérios iniciais de curadoria
- [ ] Revisão jurídica do termo do pet e do termo de sigilo do Privé
- [ ] Número de WhatsApp do concierge (tela Ajustes)
- [ ] Preço da assinatura da Academia e quais cursos continuam gratuitos
- [ ] Seguro para atendimento a domicílio e Pet Show
- [ ] Se procedimentos estéticos invasivos entram na plataforma
