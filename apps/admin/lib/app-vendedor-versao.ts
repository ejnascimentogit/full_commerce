// Versões do app do vendedor (PWA instalado pelo link). A mais nova fica primeiro. Ao publicar mudança no app, acrescente
// uma linha aqui: aparece no Portal de vendas (aba App do vendedor) e no rodapé de Mais, pra todo mundo saber qual versão
// está usando. O app atualiza sozinho ao abrir com internet (service worker busca sempre a versão nova).
export interface AppVersion {
  version: string;
  date: string; // AAAA-MM-DD
  notes: string[];
}

export const APP_VENDEDOR_VERSIONS: AppVersion[] = [
  {
    version: "1.6.0",
    date: "2026-11-30",
    notes: [
      "Ativação do celular sem e-mail e senha: link só do vendedor (gerado no cadastro dele) mostra \"código · nome\" e ativa com um toque; no iPhone, código de ativação.",
      "Celular ativado entra com um toque. Com a trava ligada pela empresa, o app só funciona instalado e no celular ativado; pedido feito antes fica na fila.",
      "Sinal para a Equipe em campo (versão, última sincronização e, se a empresa ligar, localização) e aviso para atualizar quando a empresa exigir versão mínima.",
    ],
  },
  {
    version: "1.5.0",
    date: "2026-11-30",
    notes: [
      "Botão \"Enviar espelho pelo WhatsApp\" depois de enviar o pedido e no resumo do pedido (aba Pedidos): gera o PDF no celular, mesmo sem internet, e abre o compartilhar para escolher o WhatsApp e o contato.",
    ],
  },
  {
    version: "1.4.1",
    date: "2026-11-30",
    notes: ["Incluir item: sai a linha \"atualizado\" embaixo do estoque."],
  },
  {
    version: "1.4.0",
    date: "2026-11-30",
    notes: [
      "Tela de incluir item compacta: foto, código e nome em cima; unidade, quantidade, preço e desconto numa linha; estoque e total do item embaixo.",
    ],
  },
  {
    version: "1.3.1",
    date: "2026-11-29",
    notes: [
      "Campo de estoque ao incluir o item: quanto tem, quanto sobra depois do item e quando foi atualizado.",
      "Estoque, pedidos e financeiro são baixados de novo a cada pedido enviado; sem sinal, o estoque do aparelho já desconta.",
    ],
  },
  {
    version: "1.3.0",
    date: "2026-11-29",
    notes: [
      "Modo supervisor/gerente (liga em Configurações → App de vendas): aba Autorizar para aprovar ou recusar preço fora da faixa pelo celular.",
    ],
  },
  {
    version: "1.2.1",
    date: "2026-11-29",
    notes: [
      "Botão \"Instalar o app no celular\" na tela de entrada (Chrome/Android) e passo a passo para iPhone.",
      "Foto do produto à esquerda em Produtos e na lista de itens do pedido.",
    ],
  },
  {
    version: "1.2.0",
    date: "2026-11-29",
    notes: [
      "Ícone novo (família Full) e tela de entrada nova.",
      "Pedidos: tocar abre o resumo do pedido; itens e linha do tempo abrem sob demanda.",
      "Busca por cliente, código do cliente, número do pedido ou data.",
    ],
  },
  {
    version: "1.1.0",
    date: "2026-11-29",
    notes: [
      "Novo visual da família Full e aba Início com o resumo do dia, meta e gráfico dos últimos 7 dias.",
      "Abas Início, Clientes, Pedidos e Mais; Sincronizar no topo.",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-11-28",
    notes: ["Primeira versão: pedidos, clientes e produtos, funcionando sem internet."],
  },
];

export const APP_VENDEDOR_VERSION = APP_VENDEDOR_VERSIONS[0].version;
