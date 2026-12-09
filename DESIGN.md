# DESIGN.md · Atendy CRM

> Se este arquivo e o código discordarem, vale o código até a pessoa decidir. Registre o conflito em Perguntas em aberto.

## Produto
Atendy CRM: CRM de atendimento por WhatsApp para pequenas e médias empresas, inspirado no DataCrazy. Admins conectam números (Evolution API), atendentes respondem pelo inbox, e todo lead que escreve entra no funil sozinho.
Uso principal no notebook ou desktop (1280–1440 px), o dia inteiro. O celular é secundário: inbox com uma coluna por vez.
Tarefa da tela mais usada (Mensagens): achar a conversa certa e responder em segundos.

## Público e voz
Atendentes e donos de pequenas empresas brasileiras, pouco técnicos. Português do Brasil, com textos curtos e escaneáveis, cara de sistema (rótulos, não frases). Datas `08/12`, horas `13:54`, telefone `(11) 98765-0001`.

## Clima
Palavras: profissional, limpo, ágil (assumido).
Nunca parecer: tema de template genérico, dashboard poluído com gráficos decorativos, gradientes chamativos ou neon (assumido).

## Marca
- Nome: **Atendy CRM** (confirmado).
- Logo: não existe ainda. Usar um monograma "A" num quadrado azul até haver logo (assumido).
- Cor principal: **azul**, `blue-600` `#2563EB`, com hover `blue-700` (o azul foi confirmado; o tom exato foi assumido).
- Neutros: `zinc`, que já está nos tokens.
- Fonte: Inter Variable, que já está no código.
- Design system em código: `apps/web/src/index.css` (tokens `@theme`) e `apps/web/src/components/ui` (14 componentes no estilo shadcn/ui). Os componentes oficiais do shadcn/ui podem ser usados (pedido da pessoa).

## Referências
- Pipedrive / Kommo (login): pegar a tela dividida, com formulário enxuto de um lado e painel da marca do outro. Evitar ilustração genérica; no painel, usar uma prévia do próprio produto.
- HubSpot (login): pegar a simplicidade, com um único botão forte. Evitar excesso de links (SSO, Google, cadastre-se).
- Grandes CRMs em geral (telas internas): pegar a densidade de ferramenta de trabalho, a hierarquia por peso e o acento de cor só na ação principal (assumido).

## Restrições
- Desktop primeiro (1280–1440 px). Celular a partir de 390 px.
- WCAG AA, foco visível, alvos com pelo menos 32 px no desktop e 44 px no celular.
- Só tema claro na v1 (assumido).
- Ícones: lucide, em contorno.
- Movimento só para feedback (toast, abrir dialog e drawer).
- Sem cadastro público: o acesso é por convite ou por conta criada pela equipe.

## Registro de decisões
- 2026-12-08: nome Atendy CRM. Escolhido pela pessoa.
- 2026-12-08: cor principal azul no lugar do verde. Pedido da pessoa.
- 2026-12-08: login sem "Criar conta"; cadastro público desligado. Conta nova por comando interno, usuários por convite. Pedido da pessoa (opção A).
- 2026-12-08: login em tela dividida, com painel azul e prévia do produto. Direção recomendada e aceita.
- 2026-12-08: importação do design system para uma ferramenta de design recusada. A pessoa pediu para não criar artefatos, então o trabalho é direto no código.

- 2026-12-08: tokens `primaria*` em azul (`blue-600`/`700`/`50`/`800`, foco azul) e família nova `sucesso*` (verde) só para "conectado" e confirmações. Motivo: azul é marca e ação; verde ficou com o significado de "ok".
- 2026-12-08: aliases do shadcn/ui (`background`, `foreground`, `muted`, `border`, `ring`, `primary`…) mapeados nos tokens do Atendy em `index.css`. Motivo: componentes oficiais entram sem cor solta e sem segundo vocabulário.
- 2026-12-08: chat estilo WhatsApp: fundo `chat-fundo` `#EFEAE2` com textura SVG inline leve, bolha recebida branca, bolha enviada azul claro `#D9E8FF` (texto zinc-900, hora zinc-600, contraste AA), tique lido `#53BDEB`, rabinho só na primeira bolha de cada sequência, separador de dia em pílula fixa no topo. Motivo: familiaridade para quem já atende pelo WhatsApp; o azul mantém a marca. O tique `#53BDEB` sobre o azul claro tem pouco contraste (ícone com rótulo acessível); foi mantido por pedido.
- 2026-12-08: barra lateral clara de 84 px com ícone + rótulo curto ("Config."), item ativo com fundo `primaria-suave` e traço azul à esquerda; no celular, barra inferior com os mesmos itens e conta, escondida dentro de uma conversa aberta. Motivo: rótulos ajudam quem é pouco técnico sem roubar largura do inbox de 3 colunas.
- 2026-12-08: painel do lead ao lado do chat a partir de 1280 px (aberto por padrão a partir de 1440 px); abaixo disso abre num Sheet por cima. Motivo: a 1280 px, lista + chat + painel deixariam o chat estreito demais.
- 2026-12-08: login e telas de senha em tela dividida; painel azul liso (`blue-700`, sem gradiente) com frase e prévia do produto montada com Avatar, Contador e TagChip, decorativa (`aria-hidden`, `inert`). Motivo: referência Pipedrive/Kommo aprovada.
- 2026-12-08: `Button` ganhou `carregando`/`textoCarregando` (spinner sobreposto na mesma célula, a largura não muda) e alvos `pointer-coarse:` de 44 px em botões, campos, abas e menus. Motivo: nada pula ao carregar e toque confortável sem inflar o desktop.
- 2026-12-08: avatares coloridos pela paleta das tags (fundo suave + texto escuro), cor estável pelo id; `Avatar` aceita `src` com volta às iniciais. Motivo: escanear a lista mais rápido; a foto do lead entra depois.
- 2026-12-08: faixa de offline só depois de 5 s sem rede; o envio fica desabilitado na hora. Motivo: quedas curtas não piscam a faixa.
- 2026-12-08: Conexões em cards com faixa de 2 px na cor do status; Configurações com abas sublinhadas em azul e conteúdo até 880 px; Leads em tabela de layout fixo (mín. 1080 px, linhas de 52 px, cabeçalho fixo). Motivo: densidade de ferramenta de trabalho sem linhas mudando de tamanho.
- 2026-12-08: Funil refeito com a referência do funil do CRM MaquinIA, trocando o violeta por `primaria`. Cabeçalho com "N leads · funil"; abas sublinhadas por funil (no lugar do select) com contagem e setas de rolagem; barra de filtros com busca, atalhos (Responsável, Etapa, Tag, Conexão), botão "Filtros" escuro com contador que abre um Sheet (Pessoas, Andamento, Lead), chips por família e "N de M leads"; tudo na URL (`q`, `resp`, `etapa`, `tag`, `conexao`, `parado`). Motivo: pedido da pessoa; filtros compartilháveis por link.
- 2026-12-08: cor da etapa derivada da posição (paleta fixa `--color-etapa-1…10`, tons 600 sem verde nem vermelho, em `@theme static`); ganho = `sucesso`, perdido = `perigo`. A regra fica em `features/funil/cores-etapa.ts`; fundos e halos saem do mesmo token por `color-mix` (13% halo, 9% pílula, texto escurecido para AA). Motivo: não há coluna de cor no banco e a cor precisa ser estável.
- 2026-12-08: card do funil com cantos de 5 px, barra de 4 px na cor da etapa, foto do lead (34 px, cantos de 10 px, volta às iniciais), telefone, prévia de 1 linha, até 3 tags, rodapé com conexão (ícone WhatsApp em `sucesso-suave`), responsável, último contato curto ("agora", "12m", "3h", "ontem", "5d", "8 dez"), menu e botão azul de abrir conversa. Sombras novas `shadow-card-funil` e `shadow-card-funil-hover`. Motivo: referência aprovada.
- 2026-12-08: arrasto com zonas Ganho/Perdido no rodapé do quadro e abas como alvo (primeira etapa do outro funil). Sem "Excluir": o produto não exclui lead. Zona sem etapa do tipo fica desabilitada com dica. O menu do card (Ganho, Perdido, Mover para etapa, Abrir conversa) é a alternativa ao arrasto pelo teclado; o card em si não é focável, para não aninhar botões. Motivo: a11y sem sensor de teclado do dnd-kit atravessando abas e zonas.
- 2026-12-08: foto do lead por URL assinada em lote (`useFotosLeads` em `lib/fotos-leads.ts`, validade 1 h, renovação a cada 50 min), exportada para as outras telas. O `<img>` do `Avatar` herda o arredondamento do contêiner. Motivo: bucket privado.
- 2026-12-08: Conexões sai da barra principal e vira a primeira seção de Configurações (`/configuracoes/conexoes`); `/conexoes` redireciona com `replace`. O ponto vermelho de conexão caída passa para o item Configurações e para o item Conexões da coluna. Pedido da pessoa.
- 2026-12-08: ícone de Conexões = `Smartphone` (lucide), no lugar do plug. Motivo: remete ao número de WhatsApp no celular e já era o ícone do cartão da conexão; `MessageCircle` confundiria com Mensagens.
- 2026-12-08: Configurações em coluna vertical à esquerda (232 px, título "Configurações", ordem Conexões · Usuários · Funis · Tags), substituindo as abas no topo. Item com ícone + rótulo; ativo com fundo `primaria-suave`, texto `primaria-texto` e ícone `primaria` (mesmo padrão da barra principal, `primaria-texto` pelo contraste AA). Conteúdo à direita até 880 px, com cabeçalho da seção (`TituloSecao`: título, contagem, descrição e ação à direita). Seções por papel em `features/config/secoes.ts`; sem seção visível, Configurações some da barra. `/configuracoes` leva à primeira seção permitida no desktop; no celular (`< md`) mostra a lista de seções e a seção abre na tela inteira com "‹ Configurações" para voltar. Pedido da pessoa.
- 2026-12-08: grade de cartões de Conexões por container query (1 coluna, 2 a partir de `@2xl` do container), porque a largura agora depende da coluna de Configurações e não da tela.
- 2026-12-08: ao criar uma conexão, ou salvar uma edição, que volta com status diferente de `conectado`, o dialog do QR abre sozinho; fecha com o toast "WhatsApp conectado" quando o Realtime (ou o próprio polling do QR, a cada 20 s) indica `conectado`. Pedido da pessoa.
- 2026-12-09: cargos e permissões (docs/plano-cargos.md). Menu, seções e rotas por chave; sem permissão, volta para a primeira tela permitida com o toast "Seu cargo não dá acesso a essa tela."; sem nenhuma, estado "Seu cargo não dá acesso a nenhuma tela." O selo do menu da conta mostra o nome do cargo. Configurações › Cargos (ícone `IdCard`) entre Usuários e Funis; editor com um bloco por grupo, o `ver` como interruptor (`Switch` novo em `components/ui`) e as ações em caixas, desabilitadas sem o `ver`. Sem `mensagens.enviar`, a caixa de envio vira a faixa "Seu cargo não permite responder.". Motivo: plano aprovado.
- 2026-12-09: "Excluir lead" passa a existir (substitui o "Sem Excluir" de 2026-12-08), com a chave `leads.excluir`: item no menu do card do Funil e menu "⋯" na última coluna da tabela de Leads, com confirmação que consulta a API (só exclui quem vê todas as conversas do lead) e mostra quantas conversas vão junto. Motivo: decisão 10 do plano de cargos.
- 2026-12-08: Automações na barra (ícone `Workflow`, rótulo curto "Automaç.") entre Leads e Configurações, para quem tem `automacoes.ver`.
- 2026-12-08: componentes novos `RadioGroup` + `OpcaoRadio` (`components/ui/radio-group.tsx`): cartão inteiro clicável com título e frase, selecionado com borda `primaria/50` e fundo `primaria-suave`. Usado no gatilho da Nova automação e na reentrada. E `Switch` (`components/ui/switch.tsx`): trilho de 36×20, `borda-forte` desligado e `primaria` ligado, área de toque ampliada por pseudo-elemento.
- 2026-12-08: lista de Automações em seções recolhíveis por grupo (cartão por grupo, cabeçalho de 44 px com contagem), "Sem grupo" por último, estado recolhido no localStorage. Linha de 56 px com nome + gatilho, selos à direita e data em coluna fixa de 128 px. A lista ocupa a largura toda. Selos: Ativa = `sucesso` com ponto; Pausada = neutro com `CirclePause`; Rascunho = contorno; "Precisa de revisão" = `aviso` com `TriangleAlert`; "Alterações não publicadas" = `primaria` com `PencilLine` (informação, não alerta).
- 2026-12-08: editor de fluxo em 3 colunas: paleta de 232 px (rótulos em até 2 linhas, sem truncar), canvas `@xyflow/react` em `superficie-2` com pontos, painel de 340 px. Abaixo de 1024 px não abre. O editor é carregado sob demanda (pedaço separado do bundle).
- 2026-12-08: tema do React Flow em `index.css` (`.fluxo-atendy`, variáveis `--xy-*` ligadas aos tokens): controles de 32×32 com borda, minimapa de 168×112 com borda e sombra, alças de 12 px, ligação válida e aresta selecionada em `primaria` (2 px).
- 2026-12-08: nó do fluxo com 248 px de largura: ícone em quadrado (gatilho em `primaria` cheio, ações em `primaria-suave`, controle em cinza), título, resumo em até 2 linhas e, se houver, a referência quebrada em `perigo-texto`. Erro de publicação = borda `perigo` + `CircleAlert`. Saídas com rótulo embaixo (Sim/Respondeu em `sucesso-texto`). Aresta selecionada mostra um botão de remover de 32 px.
- 2026-12-08: indicador de salvamento discreto ao lado do status, sem toast; conflito e pausada em faixas de largura total abaixo da barra; problemas da publicação numa faixa recolhível com itens clicáveis.
- 2026-12-08: o texto vazio da mensagem só vira erro depois que a pessoa sai do campo: o passo recém-criado não nasce vermelho.
- 2026-12-08: Horário comercial: seletor de hora nativo com `estiloCampo` (104 px, passos de 30 min, fim até 24:00). Linha do dia por largura do cartão: acima de 512 px, nome (80 px) + chave (112 px) + faixas lado a lado; abaixo, as faixas quebram para baixo. "+ Faixa" começa no fim da anterior e dura 2 h. Erros inline depois da primeira alteração ou ao salvar. Aviso em tom `aviso` com `TriangleAlert` (também quando tudo está fechado). Rodapé do cartão com o estado à esquerda ("Salvo às", erro ou "Corrija os horários marcados.") e Salvar à direita. "Horário de Brasília" à direita do título. Skeleton de 7 linhas. Dia fechado não repete "Fechado" além do rótulo da chave.

## Perguntas em aberto
- Tom exato do azul (hoje `#2563EB`, assumido). Há hex da marca?
- "Nunca parecer": confirmar a lista acima.
- Tema escuro fica para depois? (assumido que sim)
- Verde continua para status "conectado" e confirmações? (assumido que sim; azul só para ação e marca)
