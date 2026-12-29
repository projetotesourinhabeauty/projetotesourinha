# Tesourinha Beauty · Painel administrativo

Painel web para a equipe da Associação Tesourinha gerenciar:

- **Visão geral**: agendamentos do dia, movimento da semana, inscrições e candidaturas.
- **Agendamentos**: filtros por período e profissional, mudança de status.
- **Profissionais** e **Serviços**: cadastro, edição e visibilidade no app.
- **Cursos**: turmas, vagas preenchidas e lista de inscritos.
- **Vagas**: publicação de vagas e funil de candidaturas.
- **Usuários**: busca, filtro por perfil e exportação CSV.

```bash
npm install
npm run dev      # desenvolvimento
npm run build    # typecheck + build de produção em dist/
```

Com o Supabase configurado, o painel usa os dados reais, e o administrador pode abrir os dados de exemplo pela Visão geral. Eles ficam só na memória da aba (`src/data/demo`) e recomeçam ao recarregar. Sem o Supabase, o painel abre direto neles. O catálogo vem de `../mobile/src/data` (alias `@shared`).
