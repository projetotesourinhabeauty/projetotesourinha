import { FlaskConical } from 'lucide-react'
import { useLocation } from 'react-router-dom'

import { exitDemo } from '../data/demo/mode'
import { hasBackend } from '../data/supabase'

/** O que experimentar em cada tela. */
const TRY: Record<string, string> = {
  '/': 'Abra cada tela do menu. Esta faixa sugere o que testar em cada uma.',
  '/agendamentos': 'Cancele um horário da semana que vem: se ele foi pago pelo app, a devolução aparece em Pagamentos. O selo Privé e o domicílio aparecem no serviço.',
  '/comissoes': 'Crie uma campanha de taxa 0% e veja quem seria avisado antes de salvar. Depois confira Avisos e Histórico.',
  '/pagamentos': 'Mude o sinal ou o prazo de cancelamento e veja o Histórico. Não cole credenciais reais aqui.',
  '/repasses': 'Clique num parceiro para ver cada atendimento e baixe a planilha. Troque o mês no alto.',
  '/profissionais': 'Procure Paulo Henrique Dias: é um cadastro novo esperando a sua aprovação.',
  '/servicos': 'Edite um preço de referência ou oculte um serviço do catálogo.',
  '/prive': 'Responda a noiva no Concierge e analise as candidaturas que estão esperando.',
  '/loja': 'Abra um pedido novo e avance a situação até a entrega. Um produto está sem estoque de propósito.',
  '/cursos': 'Abra uma turma para ver aulas, chamada, materiais e certificados. A turma de barbeiro tem lista de espera.',
  '/vagas': 'Veja quem se candidatou e mude a situação de uma candidatura nova.',
  '/usuarios': 'Filtre por Equipe do painel e crie um operador para ver como o acesso funciona.',
  '/pontos': 'Mude quanto vale cada ação, veja o extrato e lance um ajuste manual.',
  '/ajustes': 'Ligue e desligue áreas do app e veja a mudança no Histórico, no fim da tela.',
}

/** Faixa fixa enquanto o painel mostra dados de exemplo, para ninguém confundir com o real. */
export default function DemoBanner() {
  const { pathname } = useLocation()
  return (
    <div className="demo-banner" role="status">
      <FlaskConical size={20} style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 220 }}>
        <strong>Dados de exemplo.</strong> Nada aqui é real nem vai para o banco. Ao recarregar a página, tudo recomeça.
        {TRY[pathname] && <div className="muted" style={{ marginTop: 2 }}>Experimente: {TRY[pathname]}</div>}
      </div>
      {hasBackend && <button className="btn sm" onClick={exitDemo}>Voltar ao painel real</button>}
    </div>
  )
}
