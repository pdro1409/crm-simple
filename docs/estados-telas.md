# Estados das telas — redesign Atendy CRM

Cada estado está marcado como **aplica**, **não aplica** (com motivo) ou **em aberto**. Os estados de interação (hover, foco, desabilitado, carregando) vêm dos componentes shadcn/ui e não são repetidos por tela, salvo quando mudam layout ou conteúdo.

Estados que valem para todas as telas logadas, desenhados uma vez só no layout:

- **Offline**: aplica. Faixa no topo "Sem conexão com a internet desde 13:54. As mensagens serão atualizadas quando voltar." O conteúdo já carregado continua na tela e o botão de enviar fica desabilitado.
- **Sessão expirada**: aplica. Volta para o login com o aviso "Sua sessão expirou. Entre de novo." O usuário retorna à mesma tela depois de entrar.
- **Atualizando / Realtime reconectando**: aplica. O conteúdo continua na tela, sem skeleton. Só a faixa de offline aparece, depois de 5 s sem conexão.
- **Papel**: aplica. O atendente não vê Conexões nem Configurações; o admin vê tudo.

## 1. Login (`/entrar`)
- **Padrão**: aplica. Tela dividida, com o formulário (logo, "Entrar", e-mail, senha com botão de mostrar, "Esqueci minha senha", botão Entrar) e um painel azul com uma frase e uma prévia do produto. No celular, só o formulário.
- **Erro de credencial**: aplica. "E-mail ou senha incorretos." aparece acima do botão, e o campo senha é limpo.
- **E-mail não confirmado**: aplica. "Confirme seu e-mail pelo link que enviamos." com o botão "Reenviar e-mail".
- **Muitas tentativas**: aplica. "Muitas tentativas. Tente de novo em alguns minutos." (rate limit do Supabase).
- **Entrando (lento)**: aplica. O botão mostra spinner e "Entrando…" sem mudar de largura, e os campos ficam desabilitados.
- **Usuário sem conta vinculada**: aplica. "Seu acesso ainda não foi liberado. Fale com o administrador da sua empresa." com o botão Sair.
- **Sessão expirada**: aplica (ver acima).
- **Vazio / lista / muitos**: não aplica (não é tela de dados).
- **Já logado**: aplica. Redireciona direto para Mensagens.

## 2. Esqueci minha senha (`/esqueci-senha`)
- **Padrão**: aplica. Campo de e-mail, botão "Enviar link" e "Voltar para o login".
- **Enviado**: aplica. "Se esse e-mail tiver acesso, você vai receber um link em alguns minutos." A mensagem é a mesma exista o e-mail ou não, para não revelar quem tem conta.
- **Enviando**: aplica (spinner no botão).
- **Muitas tentativas**: aplica.

## 3. Definir senha (`/definir-senha`)
- **Padrão (convite)**: aplica. "Crie sua senha" com nome da empresa, senha, confirmar senha e a regra de mínimo de 8 caracteres visível.
- **Padrão (redefinição)**: aplica. Mesma tela com o título "Nova senha".
- **Senhas diferentes / curta**: aplica. Erro inline no campo.
- **Link expirado ou inválido**: aplica. "Este link expirou. Peça um novo ao administrador ou use 'Esqueci minha senha'." com os botões correspondentes.
- **Salvando**: aplica. **Salvo**: entra direto no sistema.

## 4. Layout / barra lateral
- **Padrão**: aplica. Logo "A" azul, itens Mensagens · Funil · Leads · Automações · Configurações (Conexões fica dentro de Configurações), item ativo com fundo e barra azul, e o avatar com menu (nome, e-mail, empresa, Sair) embaixo.
- **Contador de não lidas no item Mensagens**: aplica. Badge com o total de conversas com mensagens não lidas.
- **Alerta de conexão caída**: aplica. Ponto vermelho no item Configurações (e no item Conexões da coluna de Configurações) quando alguma conexão não está `conectado`.
- **Celular**: aplica. Barra inferior com os mesmos itens.
- **Nome longo**: aplica. O nome do usuário é truncado no menu.

## 5. Mensagens (estilo WhatsApp, bolha enviada em azul claro)
**Lista (esquerda)**
- **Padrão**: aplica. Abas Minhas / Sem responsável / Todas, busca, filtros, itens com avatar redondo, nome, prévia, hora e contador. A selecionada tem fundo cinza.
- **Muitas**: aplica (rolagem infinita, cabeçalho fixo). **Nome longo**: aplica (trunca em 1 linha). **Prévia longa**: aplica (trunca).
- **Sem nome**: aplica (mostra o telefone formatado).
- **Vazio, primeira vez**: aplica. "Nenhuma conversa ainda." Para o admin: "Conecte um número em Conexões" com o botão. Para o atendente: "Quando alguém escrever para um número da empresa, a conversa aparece aqui."
- **Vazio por filtro**: aplica. "Nenhuma conversa encontrada." com "Limpar filtros".
- **Carregando**: aplica (skeleton de 8 itens). **Erro ao carregar**: aplica ("Não foi possível carregar as conversas." + "Tentar de novo").

**Chat (centro)**
- **Padrão**: aplica. Cabeçalho (avatar, nome, telefone · conexão, botão do painel). Fundo bege claro com textura, bolhas com rabinho, separador de dia, hora e tiques dentro da bolha.
- **Nenhuma conversa selecionada**: aplica. Tela de descanso com logo e "Selecione uma conversa".
- **Muitas mensagens**: aplica ("carregar anteriores" ao rolar para cima). **Mensagem muito longa**: aplica (quebra, largura máxima de 65%). **Mídias**: aplica (imagem, áudio com player, vídeo, documento com ícone, nome e tamanho, e "não suportada" em itálico).
- **Enviando / falhou**: aplica. Relógio na bolha; se falhar, ícone vermelho e "Não enviada · Reenviar".
- **Gravando áudio**: aplica. A caixa de envio vira a barra de gravação (ponto vermelho, cronômetro, cancelar, enviar).
- **Conexão desconectada**: aplica. Faixa amarela "O número Vendas está desconectado. As mensagens não serão entregues." Para o admin, botão "Reconectar".
- **Conversa assumida por outro enquanto vê**: aplica. "Esta conversa foi assumida por Carlos." e ela sai da lista.
- **Microfone negado**: aplica (toast com instrução).
- **Erro ao carregar o histórico**: aplica (inline + "Tentar de novo").

**Painel do lead (direita)**
- **Padrão**: aplica. Avatar grande, nome editável, telefone, etapa, responsável (assumir/transferir), tags e histórico do funil.
- **Sem tags / sem histórico longo**: aplica. **Histórico longo**: aplica (mostra 5, com "ver todos").
- **Fechado**: aplica (o chat ocupa o espaço). Abre por padrão em telas a partir de 1440 px.

## 6. Funil
- **Padrão**: aplica. Cabeçalho "Funil" com "N leads · Nome do funil", abas sublinhadas por funil com contagem, barra de filtros (busca, Responsável, Etapa, Tag, Conexão, botão "Filtros" com painel lateral) e chips dos filtros ativos com "N de M leads · Limpar". Colunas com bolinha na cor da etapa, nome, total e menu de ordem; cards com foto, nome, telefone, prévia, tags, conexão, responsável, último contato, menu e botão de abrir conversa.
- **Coluna vazia**: aplica ("Sem leads" discreto; durante o arrasto, "Soltar aqui"). **Funil inteiro vazio**: aplica ("Nenhum lead neste funil ainda. Leads entram aqui quando mandam mensagem para uma conexão ligada a este funil."). **Nada encontrado com filtros**: aplica ("Nenhum lead encontrado" + "Limpar filtros").
- **Muitas colunas / muitos funis**: aplica (rolagem horizontal com setas e degradê; arrastar em área vazia rola o quadro). **Muitos cards**: aplica ("Carregar mais (N restantes)" por coluna). **Nome longo / muitas tags**: aplica (trunca; até 3 tags + "+N").
- **Sem foto**: aplica (iniciais coloridas). **Sem conversa visível**: aplica (botão de abrir desabilitado).
- **Arrastando**: aplica (cópia inclinada, origem apagada, coluna destino tracejada na cor da etapa, abas de outros funis e zonas Ganho/Perdido como alvos). **Funil sem etapa de ganho/perda**: aplica (zona desabilitada com dica). **Falhou ao mover**: aplica (card volta + toast "Não foi possível mover o lead. Tente novamente."). **Movido**: aplica (toast "Lead movido para {funil} · {etapa}" e realce do card por 3 s).
- **Sem mouse**: aplica (menu de ações do card: Ganho, Perdido, Mover para etapa, Abrir conversa).
- **Movido por outra pessoa enquanto vê**: aplica (o card muda de coluna em tempo real, sem aviso).
- **Carregando / erro**: aplica (esqueleto com colunas no tamanho real; erro por coluna com "Tentar de novo"; botão de atualizar gira enquanto busca).
- **Editar funil (admin)**: aplica (painel lateral). **Atendente**: não vê "Editar funil" nem "Novo funil".

## 7. Leads (nova)
- **Padrão**: aplica. Tabela com nome, telefone, funil · etapa, tags, responsável, conexão, última mensagem e cadastrado em. Busca, filtros (funil/etapa, tag, período) e contagem "1.284 leads".
- **Muitos**: aplica (paginação de 50, cabeçalho fixo). **Nome longo / muitas tags**: aplica (trunca; mostra até 2 tags + "+N").
- **Campos opcionais vazios**: aplica (sem nome → telefone; sem responsável → "—").
- **Vazio, primeira vez**: aplica ("Nenhum lead ainda. Leads são criados quando alguém manda mensagem para uma conexão."). **Vazio por filtro**: aplica ("Nenhum lead encontrado." + "Limpar filtros").
- **Carregando / erro**: aplica.
- **Papel**: aplica. O atendente vê só os leads das conversas que pode ver, e o texto da contagem diz "visíveis para você".
- **Exportar / editar em massa**: não aplica (fora desta versão).

## 8. Conexões (admin, seção de Configurações em `/configuracoes/conexoes`; `/conexoes` redireciona)
- **Padrão**: aplica. Cards por conexão: nome, número, status (conectado verde, aguardando QR amarelo, desconectado vermelho), funil de entrada, token mascarado, atendentes com acesso e menu de ações.
- **Nenhuma conexão**: aplica. Vazio com explicação curta e "Nova conexão".
- **QR**: aplica (abre sozinho depois de criar ou salvar uma conexão que não volta `conectado`; dialog com QR, código de pareamento, atualização a cada 20 s, fecha sozinho ao conectar). **QR falhou**: aplica ("Não foi possível gerar o QR." + "Tentar de novo").
- **Testando conexão ao salvar**: aplica ("Testando conexão com a Evolution…"). **Falhou**: aplica (erro inline no dialog: URL não permitida, instância já em uso, Evolution não respondeu).
- **Status mudou enquanto vê**: aplica (tempo real).
- **Excluir com conversas**: aplica (explica por que está bloqueado).

## 9. Configurações (admin)
- **Layout**: coluna de seções à esquerda (Conexões · Usuários · Cargos · Funis · Tags · Horário comercial), item ativo em azul suave com `aria-current`, seção à direita com título, descrição e ação. `/configuracoes` abre a primeira seção permitida. **Celular**: lista de seções; a seção abre na tela inteira com "‹ Configurações". **Papel**: sem seção visível, Configurações some da barra.
- **Usuários**: lista com nome, e-mail, papel e status (convite pendente / ativo). Convidar abre um dialog. Estados: convidando, convite recusado (409), lista com um usuário só ("Você é o único usuário. Convide sua equipe.").
- **Tags**: lista com cor e nome, renomear inline e excluir com confirmação. Vazio: "Nenhuma tag ainda. Tags são criadas no painel do lead."
- **Funis**: lista de funis com etapas e uso (quantos leads e conexões). Excluir é bloqueado quando há leads ou conexão, com explicação.
- **Carregando / erro**: aplica em cada seção.

## 10. Automações — lista (`/automacoes`)
- **Padrão (`automacoes.editar`)**: aplica. Cabeçalho "N automações" com "Nova automação". Busca pelo nome (ignora acento) e filtro de status (Todos, Ativa, Pausada, Rascunho, Precisa de revisão). Uma seção recolhível por grupo, em ordem alfabética, com contagem; "Sem grupo" fica por último. Cada linha mostra o nome, o gatilho em texto curto ("Entrou em Novo · Atendimento"), os selos (Ativa verde, Pausada cinza com ícone, Rascunho contorno, "Precisa de revisão" âmbar, "Alterações não publicadas" azul), "editada 08/12 13:54" e o menu.
- **Menu da linha**: aplica. Duplicar (toast "Cópia criada" com Abrir), Mover para grupo (com "Novo grupo…"), Pausar/Ativar e Excluir. Ativar fica desabilitado com a dica "Publique no editor antes" num fluxo nunca publicado. Excluir fica desabilitado com "Pause antes de excluir" num fluxo ativo; nos outros casos pede confirmação ("As execuções em andamento serão canceladas.").
- **Menu do grupo**: aplica. Renomear (dialog) e Excluir, que confirma com "Os N fluxos vão para Sem grupo." ("O fluxo vai…" / "O grupo está vazio.").
- **Grupo recolhido**: aplica. Fica guardado no navegador (localStorage).
- **Grupo vazio**: aplica (sem filtro): "Nenhuma automação neste grupo".
- **Vazio, primeira vez**: aplica. "Nenhuma automação ainda", com explicação curta e, com `automacoes.editar`, "Nova automação".
- **Vazio por filtro**: aplica. "Nenhuma automação encontrada" com "Limpar filtros"; a barra mostra "N de M · Limpar".
- **Carregando**: aplica (skeleton de 2 seções × 4 linhas). **Erro**: aplica ("Não foi possível carregar as automações." + "Tentar de novo").
- **Nome longo**: aplica. Trunca em 1 linha e mostra tooltip só quando está cortado. **Muitas**: aplica (rolagem da área de seções).
- **Tempo real**: aplica. Mudanças de outra pessoa (status, grupos, rascunho) atualizam a lista sozinhas. Exclusão de grupo que não está na tela (de outra conta) é ignorada.
- **Cargo**: aplica. A tela exige `automacoes.ver`: sem ela, Automações some do menu e `/automacoes` volta para a primeira tela permitida, com o aviso "Seu cargo não dá acesso a essa tela.". Só com `automacoes.ver` (ex.: Supervisor): vê todos os fluxos, grupos, selos, filtro de status, gatilho e data, sem "Nova automação", sem os menus da linha e do grupo, e a linha não abre o editor. `automacoes.editar` libera criar, editar, publicar, pausar/ativar, duplicar, mover, excluir e os grupos.
- **Celular**: aplica. Busca e filtro quebram em duas linhas; a data some; os selos ficam.

## 11. Nova automação (dialog)
- **Padrão**: aplica. Nome, Gatilho (5 cartões em 2 colunas, cada um com uma frase) e Grupo opcional (select com "Sem grupo" + "Criar grupo" inline).
- **Erros inline**: aplica. "Dê um nome", "Escolha um gatilho", "Já existe um grupo com esse nome" (conferido antes, e de novo se a API recusar).
- **Criando**: aplica. Spinner no Criar sem mudar de largura; ao terminar, abre o editor.
- **Falha da API**: aplica. Aviso de erro no dialog, que continua aberto com os campos preenchidos.

## 12. Editor de automação (`/automacoes/:id`)
- **Padrão**: aplica. Barra do topo (voltar, nome editável, grupo, status, "Alterações não publicadas", indicador de salvamento, Opções, Pausar/Ativar, Publicar). Paleta à esquerda (232 px, grupos Ações e Controle, arrastar ou clicar). Canvas com zoom, ajustar à tela e minimapa. Painel à direita (340 px).
- **Nada selecionado**: aplica. O painel mostra o resumo do fluxo (gatilho, reentrada, saídas, botão "Reentrada e saídas") e a configuração do gatilho.
- **Nó selecionado**: aplica. O painel mostra o formulário do nó e o botão de remover (o gatilho não se remove).
- **Fluxo só com o gatilho**: aplica. Dica "Arraste uma ação da esquerda para começar".
- **Ligação recusada**: aplica. Toast explicando: ciclo, saída já ligada, ligação para o gatilho, nó nele mesmo.
- **Salvamento**: aplica. "Salvando…", "Salvo às 13:54", "Não salvo" com "Tentar de novo", "Sem conexão: as alterações serão salvas quando voltar". O salvamento automático espera cerca de 800 ms. "Sem conexão" só quando o navegador está offline; servidor fora do ar ou sem resposta com o navegador online é "Não salvo · Tentar de novo", com nova tentativa automática (2 s, 4 s, 8 s… até 1 min).
- **Editar durante a publicação**: aplica. O salvamento automático espera a publicação terminar; o que foi editado nesse tempo fica na tela e é salvo depois, sem conflito.
- **Releitura com erro**: aplica. Com o editor aberto, só um toast ("Não foi possível atualizar a automação…"); o editor, o desfazer e as alterações continuam. A tela de erro só aparece quando nada foi carregado ainda.
- **Renomeada por outra pessoa**: aplica. O nome no topo muda sozinho, a menos que haja edição do nome ainda não salva.
- **Conflito**: aplica. Faixa "Fulano alterou este fluxo agora. Suas últimas alterações não foram salvas." com Recarregar e Manter o meu.
- **Publicar**: aplica. Destacado quando há alterações; desabilitado sem rede ou em conflito; spinner; toast "Versão N publicada". Com erro, os nós afetados ficam com borda vermelha e ícone, e uma faixa "N problemas impedem a publicação" lista os itens; clicar num item centraliza o nó.
- **Referência quebrada**: aplica, mesmo antes de publicar. O nó mostra "Etapa excluída: escolha outra" (e equivalentes para tag, pessoa e conexão).
- **Pausada**: aplica. Faixa "Pausada. Nenhum lead novo entra; os que estão no fluxo ficam parados."
- **Sair com alteração pendente**: aplica. Salva antes de sair; se não conseguir, pergunta "Sair sem salvar?". Confirmado, nada mais é enviado (nem a nova tentativa automática). Saindo sem pergunta, vai no máximo um envio final, sem novas tentativas (se um envio estava em voo, o que mudou durante ele vai nesse envio final). Voltar durante a publicação espera ela terminar e salva com a base nova. Fechar a aba avisa pelo navegador.
- **Reabrir**: aplica. Cada abertura relê o fluxo do servidor (sem cache de uma visita anterior), com skeleton enquanto carrega.
- **Não encontrada**: aplica. "Automação não encontrada" com Voltar.
- **Carregando**: aplica (skeleton da barra, da paleta, de um nó e do painel). **Erro**: aplica ("Não foi possível abrir a automação." + "Tentar de novo").
- **Celular (< 1024 px)**: aplica. "Abra no computador para editar este fluxo" com Voltar.
- **Cargo**: aplica. Sem `automacoes.ver`, volta para a primeira tela permitida, com aviso; com `automacoes.ver` e sem `automacoes.editar`, é levado para a lista (não há editor só de leitura).
- **Mídia na mensagem**: aplica. Enviando, falhou (com tentar de novo) e pronto (prévia, Trocar, remover).

## 13. Configurações → Horário comercial (`automacoes.editar`)
- **Padrão**: aplica. Uma linha por dia com chave Aberto/Fechado e faixas de horário (seleção a cada 30 min, até 24:00), "+ Faixa", "Horário de Brasília" e Salvar no rodapé.
- **Nunca configurado**: aplica. Aviso "Sem horário definido: as automações consideram sempre aberto", com seg–sex 08:00–18:00 pré-preenchidos.
- **Tudo fechado**: aplica (aviso no mesmo tom).
- **Erros**: aplica. Fim antes do início e faixas sobrepostas, marcados na faixa, depois da primeira alteração ou ao salvar; "Corrija os horários marcados." no rodapé.
- **Salvando / salvo / erro**: aplica ("Salvo às 13:54", toast "Horário salvo", aviso de erro).
- **Carregando**: aplica (7 linhas). **Cargo**: só com `automacoes.editar`; sem ela a seção não aparece e `/configuracoes/horario` volta com aviso.

## Em aberto
1. **Usuários: "convite pendente" e "ativo"**. Mostrar esse status exige ler `auth.users` pela API (um endpoint novo para o admin). Proposta: incluir.
2. **Desativar ou remover usuário**: não existe hoje. Proposta: fica para depois.
3. **Leads: clicar em lead sem conversa visível** (o admin pode ver um lead cuja conversa é de outro atendente). Proposta: abre a conversa mesmo assim, porque o admin vê tudo.
