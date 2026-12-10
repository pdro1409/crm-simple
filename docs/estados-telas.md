# Estados das telas — redesign Atendy CRM

Cada estado está marcado como **aplica**, **não aplica** (com motivo) ou **em aberto**. Os estados de interação (hover, foco, desabilitado, carregando) vêm dos componentes shadcn/ui e não são repetidos por tela, salvo quando mudam layout ou conteúdo.

Estados que valem para todas as telas logadas, desenhados uma vez só no layout:

- **Offline**: aplica. Faixa no topo "Sem conexão com a internet desde 13:54. As mensagens serão atualizadas quando voltar." O conteúdo já carregado continua na tela e o botão de enviar fica desabilitado.
- **Sessão expirada**: aplica. Volta para o login com o aviso "Sua sessão expirou. Entre de novo." O usuário retorna à mesma tela depois de entrar.
- **Atualizando / Realtime reconectando**: aplica. O conteúdo continua na tela, sem skeleton. Só a faixa de offline aparece, depois de 5 s sem conexão.
- **Papel**: aplica. O atendente vê Configurações só com "Meu perfil"; o admin vê tudo.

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
- **Padrão**: aplica. Logo "A" azul, itens Mensagens · Funil · Leads · Automações · Configurações (Conexões fica dentro de Configurações), item ativo com fundo e barra azul, e o avatar com menu (nome, e-mail, empresa, Meu perfil, Sair) embaixo.
- **Contador de não lidas no item Mensagens**: aplica. Badge com o total de conversas com mensagens não lidas.
- **Título da aba**: aplica. `(N) Atendy CRM` com o mesmo total do badge; sem não lidas, `Atendy CRM`.
- **Som de nova mensagem**: aplica. "Plim" curto quando chega mensagem do lead com a aba oculta ou em outra conversa; no máximo um a cada 3 s; mudo até o primeiro clique ou tecla na página. Toggle "Som de novas mensagens" (ligado por padrão) em Configurações › Meu perfil.
- **Alerta de conexão caída**: aplica. Ponto vermelho no item Configurações (e no item Conexões da coluna de Configurações) quando alguma conexão não está `conectado`.
- **Celular**: aplica. Barra inferior com os mesmos itens e "Menções".
- **Sino de menções**: aplica. Desktop acima do menu da conta, contador azul; popover com as menções (não lidas em destaque, link para a conversa). Vazio: "Nenhuma menção ainda." Carregando: skeleton. Erro: "Não foi possível carregar." com "Tentar de novo". Plim ao chegar menção (mesma preferência do som).
- **Nome longo**: aplica. O nome do usuário é truncado no menu.

## 5. Mensagens (estilo WhatsApp, bolha enviada em azul claro)
**Lista (esquerda)**
- **Padrão**: aplica. Abas Minhas / Todas, busca, botão "Filtros" (atendente com "Sem responsável", etapa, status, período, conexão e tag; popover no desktop, sheet no celular; estado na URL) com chips removíveis e "Limpar", itens com a foto do lead (ou iniciais coloridas), mini-avatar do responsável no canto, nome, ícone do tipo da última mensagem e prévia (truncada), hora, contador, chip da etapa na cor da etapa e até 2 tags com "+N". A selecionada tem fundo cinza.
- **Sem responsável / sem etapa / sem tags**: aplica (o mini-avatar, o chip ou as tags não aparecem; sem nada disso, a terceira linha some).
- **Muitas**: aplica (rolagem infinita, cabeçalho fixo). **Nome longo**: aplica (trunca em 1 linha). **Prévia longa**: aplica (trunca).
- **Sem nome**: aplica (mostra o telefone formatado).
- **Vazio, primeira vez**: aplica. "Nenhuma conversa ainda." Para o admin: "Conecte um número em Conexões" com o botão. Para o atendente: "Quando alguém escrever para um número da empresa, a conversa aparece aqui."
- **Vazio por filtro**: aplica. "Nenhuma conversa com esses filtros" com "Limpar filtros" (mantém a aba). Só Minhas, sem filtro: "Nenhuma conversa com você" com "Ver todas".
- **Menção**: aplica. Selo "@" ao lado do contador quando o usuário foi mencionado numa nota e ainda não abriu a conversa (só para ele; não mexe nas não lidas). **Atendente principal diferente**: a dica do mini-avatar cita o principal do lead. **Sem `conversas.ver_todas`**: o painel não tem a seção Atendente.
- **Carregando**: aplica (skeleton de 8 itens). **Erro ao carregar**: aplica ("Não foi possível carregar as conversas." + "Tentar de novo").

**Chat (centro)**
- **Padrão**: aplica. Cabeçalho (foto de 48 px, nome, telefone · conexão, chip da etapa a partir de 768 px, responsável com foto e nome a partir de 1024 px, tags, botão "Recolher painel" / "Expandir painel"). Fundo bege claro com textura, bolhas com rabinho, separador de dia em pílula destacada, hora e tiques dentro da bolha.
- **Blocos do mesmo autor**: aplica. Mensagens seguidas do mesmo autor (mesmo dia e lado) ficam coladas, com o canto do lado do autor quase reto; a primeira leva o rabinho. Na última enviada do bloco: foto de 28 px do atendente à direita e o nome na meta ("Ana · 14:32 ✓✓"); automação, celular, fora do horário e ex-atendente com ícone no lugar da foto. Assinada não repete o nome na meta. Membros ainda carregando: sem foto e sem nome (ninguém pisca como "Ex-atendente").
- **Não lidas ao abrir**: aplica. Separador "N mensagens não lidas" antes da primeira não lida (fixo enquanto a conversa está aberta, mesmo depois de marcada como lida) e a conversa abre rolada até ele. Mais não lidas que mensagens carregadas: antes da mais antiga carregada, com a contagem visível.
- **Formatação do WhatsApp**: aplica. Negrito, itálico, riscado, monoespaçado, código, citação, listas e links clicáveis (abrem em nova aba) no texto e na legenda, nas duas direções. Marcador colado em palavra (`a*b*c`) não formata; HTML aparece como texto.
- **Assinatura**: aplica. Bolha enviada assinada mostra o nome em negrito acima do texto. Não há botão na caixa: com "Assinar mensagens com o nome do atendente" ligado em Configurações › Empresa, todo texto e legenda digitados pelo atendente (envio, resposta, reenvio e agendada) saem assinados; desligado, nenhum. Áudio, figurinha, automação e fora do horário nunca.
- **Anexo pendente**: aplica. Nome, tipo, tamanho e "Remover anexo"; o campo vira "Adicionar legenda". Arquivo acima de 50 MB: toast.
- **Agendar**: aplica. Seta no botão de enviar (ou botão direito) → "Agendar mensagem…". Dialog com atalhos, data e hora, texto e prévia (com o nome em negrito quando a empresa assina; a regra vale na hora do envio). Erros: "Escreva a mensagem.", "Escolha a data e a hora.", "Escolha um horário no futuro.", "Dá para agendar até 1 ano à frente.", "Este agendamento já foi enviado ou cancelado.". Agendado: toast "Mensagem agendada" e a caixa limpa.
- **Faixa de agendadas**: aplica. Sem agendadas, não aparece. "N mensagens agendadas · próxima amanhã 09:00" (+ "· 1 falhou" em vermelho). Abre a lista: horário, autor, anexo, texto em 2 linhas; editar, cancelar (confirmação), "Enviar agora"; "Enviando…" enquanto envia; falha com motivo, "Tentar de novo" e "Dispensar" (some depois de 24 h). Sem ser autor nem admin: só leitura. Muda em tempo real.
- **Reações**: aplica. Botão ao lado da bolha (hover e foco; no toque, toque longo na bolha abre o menu com reações, "+", "Responder" e "Copiar texto") com 6 rápidas e "+". Chips abaixo da bolha: do lead e do CRM; clicar na do CRM remove. Pendente (sem confirmação do WhatsApp): desabilitado. Falha da Evolution: a reação volta e toast "Não foi possível reagir pelo WhatsApp.". Reação recebida aparece em tempo real, sem som e sem contar como não lida.
- **Emoji**: aplica. Botão de carinha na caixa de envio abre o seletor (busca em português, categorias, "Recentes" do usuário); o emoji entra onde está o cursor e o foco volta ao campo. Carregando (spinner) e "Nenhum emoji encontrado" na busca. Desabilitado junto com a caixa (offline, conversa assumida).
- **Tipos de mensagem**: aplica.
  - **Figurinha**: 160 px, sem fundo de bolha, hora numa pílula sobreposta; carregando (skeleton 160 px, só enquanto a mensagem tem menos de 2 minutos); indisponível ("Figurinha indisponível", também quando passa de 2 minutos sem o arquivo).
  - **Localização**: cartão com mapa ilustrativo (tokens, sem imagem externa), nome, endereço (ou coordenadas) e "Abrir no Google Maps" (nova aba). Em tempo real: "Localização em tempo real" e "Última posição recebida". Coordenada inválida: "📍 Localização".
  - **Contato**: nome, telefone formatado e "Abrir conversa" (só com `conversas.iniciar` e número reconhecido: `waid` ou TEL com DDI; sem isso, só o telefone como veio no vCard). Abre a conversa do lead com aquele número (prefere o número atual da empresa), inicia uma se o lead não tem conversa, ou avisa "Este número ainda não é um lead…" em toast. Vários contatos: lista.
  - **Enquete**: pergunta e opções (círculo para uma resposta, quadrado para várias), "votos só no WhatsApp"; sem botões.
  - **Visualização única**: "📷 Foto / 🎥 Vídeo / 🎤 Áudio de visualização única" e "Abra no celular para ver".
  - **Chamada perdida**: mensagem de sistema centralizada no estilo do separador de dia, "📞 Chamada de voz perdida · 14:32" (ou de vídeo); sem reagir nem responder.
  - **Apagada**: "🚫 Mensagem apagada" em itálico com "Ver original" (expande o conteúdo numa moldura tracejada; "Ocultar original").
  - **Editada**: "editada" em itálico ao lado da hora. Com o texto anterior guardado, é um botão (alvo de 44 px no toque, Enter/Espaço no teclado) que expande e recolhe "Antes da edição" abaixo do texto, como o "Ver original" da apagada.
- **Figurinhas**: aplica. Aba "Figurinhas" ao lado de "Emoji" no seletor da caixa de envio: "Criar figurinha" (PNG, JPG ou WebP até 5 MB; outro formato ou maior: toast), "Favoritas" (da empresa) e "Recentes" (30, sem repetir). Clicar envia na hora (com a citação, se houver), com bolha otimista e "Reenviar" se falhar. Carregando (4 skeletons por seção), vazio ("Nenhuma favorita. Use a estrela numa figurinha do chat." / "Nenhuma figurinha recebida ou enviada ainda."), erro ("Não foi possível carregar." + "Tentar de novo"). Favoritar: estrela ao lado da bolha (hover e foco) ou "Favoritar figurinha" / "Remover das favoritas" no menu de toque longo; toast de confirmação.
- **Nota interna**: aplica. Alternador "Mensagem | Nota interna"; no modo nota, caixa amarela, só texto (até 4000), placeholder "Só a equipe vê — não vai para o cliente", "@" abre a lista de quem vê a conversa (menção ignorada pela API: toast). Balão amarelo centralizado com cadeado, foto, nome ("Ex-membro") e hora, intercalado por horário; nunca vai ao WhatsApp nem muda prévia, não lidas ou responsável. Erro: toast e o texto continua no campo. Sem `mensagens.enviar` (com `mensagens.ver`): a caixa abre direto no modo nota, sem "Mensagem", com o aviso "Seu cargo não envia mensagens ao cliente; você pode escrever notas internas." acima do campo.
- **Nenhuma conversa selecionada**: aplica. `EstadoVazio` "Selecione uma conversa" com "Ver sem responsável" (liga o filtro de atendente "Sem responsável"; filtra a lista; some quando o filtro já está nessa aba).
- **Muitas mensagens**: aplica ("carregar anteriores" ao rolar para cima). **Mensagem muito longa**: aplica (quebra, largura máxima de 65%). **Mídias**: aplica (imagem, áudio com player, vídeo, documento com ícone, nome e tamanho, e "não suportada" em itálico).
- **Enviando / falhou**: aplica. Relógio na bolha; se falhar, ícone vermelho e "Não enviada · Reenviar".
- **Gravando áudio**: aplica. A caixa de envio vira a barra de gravação (ponto vermelho, cronômetro, cancelar, enviar).
- **Conexão desconectada**: aplica. Faixa amarela "O número Vendas está desconectado. As mensagens não serão entregues." Para o admin, botão "Reconectar".
- **Conversa assumida por outro enquanto vê**: aplica. "Esta conversa foi assumida por Carlos." e ela sai da lista.
- **Microfone negado**: aplica (toast com instrução).
- **Erro ao carregar o histórico**: aplica (inline + "Tentar de novo").

**Painel do lead (3ª coluna fixa, direita)**
- **Layout**: aplica. Coluna de 360 px (320 px no aperto) com `border-l` e fundo `superficie`, rolando sozinha; o chat não é empurrado. Decide pela largura da área chat + lead: a coluna só fica ao lado se o chat mantiver 520 px.
- **Não cabe ao lado**: aplica. Vira gaveta de 380 px à direita, com véu; fecha com Esc, clique no véu ou "×".
- **Celular**: aplica. Tela cheia com "←" para voltar à conversa.
- **Chat no celular**: aplica. Cabeçalho com o seletor de número compacto (só o ponto de status). Caixa de envio com "+" (anexar, agendar), emoji na pílula e enviar/microfone sempre visíveis; com o teclado aberto, a caixa fica logo acima dele.
- **Recolhido**: aplica. "Recolher painel" / "Expandir painel" no cabeçalho do chat; o chat ocupa o espaço. A preferência fica salva no navegador. Começa expandido.
- **Padrão**: aplica. Cabeçalho com foto de 54 px (ou iniciais), nome editável, telefone com copiar ("Telefone copiado") e "Lead desde 08/12/2026". Blocos recolhíveis: Funil (etapa com a cor da etapa; nome do funil no título), Responsável (Assumir/Transferir conforme a permissão), Número (conexão desta conversa com status e as outras conversas do lead por outros números, como links), Tags (chips com "×" e "+ Tag") e Histórico (entrada, manual com quem moveu, reentrada automática; data e hora).
- **Ficha (dados do lead)**: aplica. O painel e a tela de Leads usam o mesmo componente (`FichaLead`). Depois de Funil, "Atendente principal" (seletor com foto, `leads.editar`; sem a chave, só leitura; vazio "Sem atendente principal"), Responsável e Número vêm os blocos "Dados de contato" (e-mail, outros telefones), "Dados pessoais" (aniversário, CPF ou CNPJ), "Empresa e endereço", Tags, "Anotações" e Histórico.
  - **Campo vazio**: aplica ("Adicionar e-mail", "Adicionar aniversário", "Adicionar CPF ou CNPJ", "Adicionar empresa", "Adicionar endereço", "Adicionar telefone", em `texto-3`).
  - **Editando**: aplica. Um clique vira campo de texto; Enter ou sair do campo salva; Esc cancela. **Salvando**: campo só leitura com spinner e "Salvando…". **Erro**: mensagem em vermelho abaixo do campo, valor digitado mantido (sair do campo com o mesmo texto não tenta de novo; Enter tenta). Validação local antes da API: e-mail, data (`dd/mm` ou `dd/mm/aaaa`), CPF/CNPJ com dígito verificador.
  - **Documento**: mascarado só com os 2 últimos dígitos (`***.***.***-55`; CNPJ `**.***.***/****-81`) com o olho "Revelar CPF"; revelado mostra o número inteiro e "Ocultar CPF" (registra no histórico). **CPF repetido**: "Já existe um lead com este CPF. Abrir lead" (link para `/leads?lead=<id>`).
  - **Aniversário**: "12 de março" ou "12 de março de 1990 (36 anos)". 🎂 ao lado do nome no dia.
  - **Endereço**: resumo em até 3 linhas ("Rua, nº · complemento", bairro, "Cidade/UF · CEP"); clique abre o dialog. **CEP**: ao completar 8 dígitos, spinner e preenchimento de rua, bairro, cidade e UF (tudo editável), foco vai para Número; "CEP não encontrado. Preencha o endereço." ou "Não foi possível consultar o CEP. Preencha o endereço." em tom de aviso.
  - **Telefones extras**: lista com número e rótulo; clique abre o popover (número, rótulo com sugestões Trabalho, Recado, Casa, Pessoal; Remover). Telefone repetido: "Este telefone já está na ficha." Até 10.
  - **Anotações**: campo "Adicionar anotação" (Salvar aparece ao digitar; Ctrl/⌘+Enter salva; contador a partir de 4500 de 5000). Lista da mais recente para a mais antiga com autor ("Você", nome ou "Ex-atendente"), data, "· editada". Editar só na própria; Apagar na própria ou, para o admin, em qualquer uma (confirmação). Sem anotações: só o campo.
  - **Outra pessoa editou**: aplica (Realtime de `leads`, `lead_telefones` e `lead_anotacoes`; a ficha se atualiza sozinha).
  - **360 px**: aplica (rótulo acima do valor, textos quebram ou truncam, sem rolagem horizontal; alvos de 44 px no toque).
- **Lead sem nome**: aplica (o telefone aparece no lugar do nome).
- **Sem responsável**: aplica ("Sem responsável" em tom de aviso, com "Assumir" se puder).
- **Só um número**: aplica (sem a lista "Outras conversas").
- **Sem tags / sem histórico**: aplica ("Sem movimentos ainda."). **Histórico longo**: aplica (mostra 5, com "Ver todos (N)").
- **Carregando**: aplica (skeleton do cabeçalho e das seções). **Erro**: aplica ("Não foi possível carregar o lead." + "Tentar de novo").

## 6. Funil
- **Padrão**: aplica. Cabeçalho "Funil" com "N leads · Nome do funil", abas sublinhadas por funil com contagem, barra de filtros (busca, Responsável, Etapa, Tag, Conexão, botão "Filtros" com painel lateral) e chips dos filtros ativos com "N de M leads · Limpar". Colunas com bolinha na cor da etapa, nome, total e menu de ordem; cards com foto, nome, telefone, prévia, tags, conexão, responsável, último contato, menu e botão de abrir conversa.
- **Atendente do card**: aplica. O avatar do rodapé é o atendente principal do lead (com foto); a dica cita "Conversa com {nome}" quando a conversa mais recente está com outra pessoa. Sem principal: avatar neutro "Sem atendente principal".
- **Coluna vazia**: aplica ("Sem leads" discreto; durante o arrasto, "Soltar aqui"). **Funil inteiro vazio**: aplica ("Nenhum lead neste funil ainda. Leads entram aqui quando mandam mensagem para uma conexão ligada a este funil."). **Nada encontrado com filtros**: aplica ("Nenhum lead encontrado" + "Limpar filtros").
- **Muitas colunas / muitos funis**: aplica (rolagem horizontal com setas e degradê; arrastar em área vazia rola o quadro). **Muitos cards**: aplica ("Carregar mais (N restantes)" por coluna). **Nome longo / muitas tags**: aplica (trunca; até 3 tags + "+N").
- **Sem foto**: aplica (iniciais coloridas). **Sem conversa visível**: aplica (botão de abrir desabilitado).
- **Arrastando**: aplica (cópia inclinada, origem apagada, coluna destino tracejada na cor da etapa, abas de outros funis e zonas Ganho/Perdido como alvos). **Funil sem etapa de ganho/perda**: aplica (zona desabilitada com dica). **Falhou ao mover**: aplica (card volta + toast "Não foi possível mover o lead. Tente novamente."). **Movido**: aplica (toast "Lead movido para {funil} · {etapa}" e realce do card por 3 s).
- **Sem mouse**: aplica (menu de ações do card: Ganho, Perdido, Mover para etapa, Abrir conversa).
- **Movido por outra pessoa enquanto vê**: aplica (o card muda de coluna em tempo real, sem aviso).
- **Carregando / erro**: aplica (esqueleto com colunas no tamanho real; erro por coluna com "Tentar de novo"; botão de atualizar gira enquanto busca).
- **Editar funil (admin)**: aplica (painel lateral). **Atendente**: não vê "Editar funil" nem "Novo funil".

## 7. Leads (nova)
- **Padrão**: aplica. Tabela com nome (🎂 no dia do aniversário), telefone, funil · etapa, tags, responsável, conexão, última mensagem e cadastrado em. Busca (nome, telefone, e-mail ou CPF), filtros (funil/etapa, tag, período, aniversariantes: hoje, esta semana, este mês) e contagem "1.284 leads".
- **Abrir o lead**: aplica. Clique ou Enter na linha abre a ficha (a mesma do painel de Mensagens) numa gaveta à direita de até 420 px (tela cheia no celular), com "Abrir conversa" quando há conversa visível; `?lead=<id>` na URL. Lead sem conversa também abre a ficha.
- **Muitos**: aplica (paginação de 50, cabeçalho fixo). **Nome longo / muitas tags**: aplica (trunca; mostra até 2 tags + "+N").
- **Campos opcionais vazios**: aplica (sem nome → telefone; sem responsável → "—").
- **Vazio, primeira vez**: aplica ("Nenhum lead ainda. Leads são criados quando alguém manda mensagem para uma conexão."). **Vazio por filtro**: aplica ("Nenhum lead encontrado." + "Limpar filtros").
- **Celular**: aplica. Cartões no lugar da tabela (avatar, nome em até 2 linhas, 🎂, telefone, funil · etapa, tags) e filtros num sheet pelo botão "Filtros".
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

## 9. Configurações
- **Layout**: coluna de seções à esquerda (Meu perfil · Conexões · Usuários · Cargos · Funis · Tags · Produtos · Horário comercial · Empresa), item ativo em azul suave com `aria-current`, seção à direita com título, descrição e ação. `/configuracoes` (desktop) abre em Conexões para o admin e em Meu perfil para o atendente. **Celular**: lista de seções; a seção abre na tela inteira com "‹ Configurações". **Papel**: o atendente vê só "Meu perfil"; qualquer outra seção leva a ela.
- **Meu perfil** (todos): foto (PNG, JPG ou WebP até 5 MB; outro formato ou maior: toast) com recorte redondo (arrastar e zoom; "Salvar foto" desabilitado até o quadro assentar), "Trocar foto" e "Remover" (confirmação; volta às iniciais); nome editável ("Informe o seu nome.", até 120; toast "Nome salvo"); cargo só leitura. E-mail de acesso: "Trocar e-mail" → "Novo e-mail" + "Enviar link" (inválido, igual ao atual, já em uso, limite de envio: mensagem em português); pendente: faixa "Aguardando confirmação em novo@…" com "Reenviar" e "Cancelar troca"; o login segue com o e-mail atual até o clique no link. "Nome da assinatura" (vazio = o nome; até 60, sem asterisco, erro inline e "Salvar" desabilitado), prévia em bolha e o texto `*Nome:*`; salvo com toast "Assinatura salva". Toggle "Som de novas mensagens". Carregando (skeleton) e erro ("Não foi possível carregar o perfil." + "Tentar de novo").
- **Empresa** (só acesso total; a API confere): toggle "Assinar mensagens com o nome do atendente", com toast ao salvar; erro volta o toggle e mostra toast.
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
- **Resposta fora do horário** (cartão abaixo do horário): interruptor "Responder fora do horário", campo "Mensagem" (até 1000, contador), botões "+ {nome}" e "+ {proxima_abertura}" (inserem no cursor), prévia em bolha com "⏰ Fora do horário" e os exemplos "Maria" / "amanhã às 8h", e Salvar.
  - **Padrão (nunca salva)**: aplica. Desligada, com o texto padrão sugerido; Salvar desabilitado até mudar algo.
  - **Sem faixas**: aplica. Aviso "Cadastre ao menos um horário para a resposta funcionar" (pelo horário salvo).
  - **Carregando**: aplica (skeleton). **Erro de leitura**: aplica ("Não foi possível carregar a resposta fora do horário." + "Tentar de novo").
  - **Validação**: aplica. Vazio: "Escreva a mensagem." depois de sair do campo ou ao salvar; o limite de 1000 é do campo, e os botões de variável desabilitam se passariam dele.
  - **Salvando / salvo / erro**: aplica (spinner no Salvar, "Salvo às 13:54", toast "Resposta salva", aviso de erro no rodapé).
  - **Sem permissão (só leitura)**: aplica. Sem `automacoes.editar` (ou 403 ao salvar): interruptor desabilitado, campo só leitura, sem botões de variável nem Salvar, "Seu cargo só permite ver esta resposta.".
  - **Celular (360 px)**: aplica. Cartão em coluna, botões quebram linha, alvos de 44 px no toque.
- **Chat**: a resposta aparece como bolha enviada com o rótulo "⏰ Fora do horário" no lugar do atendente; falhou mostra "Reenviar" como as outras.

## 14. Funil — quadro de negócios (substitui a seção 6 no que diverge: o card é o negócio; layout do redesign, `docs/decisoes/redesign-funis.md`)
- **Padrão**: aplica. Barra lateral "Pipelines" (grupos, contagem de negócios por funil; recolhível; Sheet no celular). Cabeçalho com o nome do funil em maiúsculas, Quadro/Tabela/Gráfico, "Pesquisar...", "Filtros" (Responsável, Situação, Etapa, Sem interação, Tag, Conexão), Ordenação, ⋮ e "Novo negócio" (com `negocios.editar`; "+" no celular). Linha de chips com ordem, intervalo (criação do negócio) e filtros ativos; "N de M negócios" com filtro. Coluna com borda superior na cor da etapa, nome em maiúsculas, "+" (abre "Novo negócio" nessa etapa, com `negocios.editar`) e ⋯ (com `funis.gerenciar`); embaixo, **soma em R$** à esquerda e "N negócios" à direita. Card: título (sem título, o nome do lead) com o lead ou o telefone embaixo, valor em R$, atendente, entrada (criação do negócio), último contato, WhatsApp com ponto de não lidas, tags do lead e bandeira de ganho/perdido. Sem prévia (decisão do redesign).
- **Ordenação**: aplica. Contato (última mensagem do negócio, cópia da do lead), entrada (criação do negócio) e nome do lead; vale para quadro e tabela.
- **Tabela**: aplica. Negócios do funil com negócio (título e lead), valor, etapa em pílula, situação, tags, responsável, última mensagem e criado em; ⋯ com "Excluir negócio" (com `negocios.excluir`). Clicar abre o painel do negócio. Celular: cartões. Vazio: "Nenhum negócio neste funil"; com filtro: "Nenhum negócio encontrado" + "Limpar filtros".
- **Gráfico**: aplica. "Negócios por etapa": barra por etapa com quantidade e soma em R$ ("…" enquanto calcula) e a taxa de passagem entre etapas. Segue busca, filtros, situação e intervalo.
- **Situação**: aplica. Todos (padrão) mostra todas as colunas; Abertos só as etapas normais; Ganhos e Perdidos só as colunas desse tipo. Chip "Situação · Ganhos".
- **Soma da coluna**: aplica. "…" enquanto calcula ou com erro; "R$ 0,00" sem valores. Segue os filtros. Não recalcula quando só chega mensagem nova (salvo com "Sem interação").
- **Coluna vazia**: aplica ("Sem negócios"; durante o arrasto, "Soltar aqui"). **Funil inteiro vazio**: aplica ("Nenhum negócio neste funil" + "Entram aqui com a mensagem de um lead novo ou pelo “Novo negócio”."). **Nada encontrado com filtros**: aplica ("Nenhum negócio encontrado" + "Limpar filtros").
- **Vários negócios do mesmo lead**: aplica (um card por negócio, inclusive dois no mesmo funil).
- **Arrastando / movido / falhou**: aplica (como na seção 6; toast "Negócio movido para {funil} · {etapa}"; falha volta o card + "Não foi possível mover o negócio. Tente novamente."). **Sem `funil.mover`**: não arrasta.
- **Excluir negócio**: aplica (menu do card, só com `negocios.excluir`; confirmação "Excluir {título}?"; toast "Negócio excluído").
- **Clicar no card**: aplica (abre o painel do negócio, seção 15, com `?negocio=<id>` na URL).
- **Tempo real**: aplica. Negócio criado, movido ou excluído por outra pessoa aparece, muda de coluna ou some sozinho; colunas, somas e contagens recarregam.
- **Carregando / erro**: aplica (esqueleto das colunas; erro por coluna "Não foi possível carregar." + "Tentar de novo"; "Não foi possível carregar o funil." na página).

## 15. Painel do negócio (lateral até 440 px; tela cheia no celular; Funil, Leads e Mensagens)
- **Padrão**: aplica. Título "Negócio" e fechar; cabeçalho com título (ou nome do lead) e pílula de situação (Aberto, Ganho, Perdido); Título e Valor editáveis no lugar; seletor de etapa (qualquer funil) com o nome do funil; blocos recolhíveis Lead, Arquivos e Histórico; "Excluir negócio" no fim (com `negocios.excluir`).
- **Lead**: aplica. Foto, nome (link para a ficha em Leads, com `leads.ver`) e telefone. "Abrir conversa" abre a conversa visível **mais recente** do lead; sem conversa visível ou sem `mensagens.ver`, o botão não aparece.
- **Editar valor**: aplica. "Valor inválido" inline e sem chamada à API quando o texto não é um valor; vazio apaga o valor.
- **Mover de etapa**: aplica (toast "Negócio movido para {funil} · {etapa}"; erro em toast). Sem `funil.mover`, o seletor fica desabilitado.
- **Arquivos**: aplica. "Enviar arquivo" ou arrastar para a área (contorno tracejado ao passar por cima), "até 20 MB". Arquivo grande ou de tipo não aceito: aviso inline com o nome ("contrato.pdf: O arquivo passa do limite de 20 MB."), sem chamar a API; recusa da API aparece no mesmo aviso. Lista com nome, tamanho, data e quem enviou (sem a pessoa: "Ex-atendente"); clicar baixa; menu com Renomear (inline, Enter salva, Esc cancela) e Apagar (confirmação; toast "Arquivo apagado"). A extensão do nome segue o tipo do arquivo. Vazio: "Sem arquivos". Erro: "Não foi possível carregar os arquivos." Falha ao baixar: toast.
- **Histórico**: aplica ("Sem movimentos ainda."; mostra 5 com "Ver todos (N)"; erro "Não foi possível carregar o histórico.").
- **Sem `negocios.editar`**: aplica. Só leitura: título e valor sem edição, sem envio, renomear ou apagar arquivos.
- **Não encontrado / excluído enquanto aberto**: aplica. "Negócio não encontrado" + "Pode ter sido excluído." com "Fechar" (inclusive quando outra pessoa exclui com o painel aberto).
- **Carregando**: aplica (skeleton). **Erro**: aplica ("Não foi possível carregar o negócio." + "Tentar de novo").
- **Título longo**: aplica (quebra linha no cabeçalho; trunca nas listas).

## 16. Ficha do lead — bloco Negócios (Leads e painel das Mensagens)
- **Padrão**: aplica. Bloco recolhível "Negócios" com a quantidade; totais Ganho (verde), Em aberto e Perdido (vermelho) em R$; lista do mais recente ao mais antigo, perdidos incluídos, com título (ou nome do lead), "Funil · Etapa" com a bolinha, valor ("—" sem valor) e pílula de situação. Clicar abre o painel do negócio (seção 15).
- **Lead sem negócio**: aplica (totais "R$ 0,00" e "Sem negócios").
- **Novo negócio**: aplica (com `negocios.editar`; dialog com o lead já escolhido, funil/etapa, título e valor; toast "Negócio criado"; erro da API no dialog). Sem a chave, o botão não aparece.
- **Carregando**: aplica (skeleton dos totais e de 2 linhas). **Erro**: aplica ("Não foi possível carregar os negócios.").
- **Tempo real**: aplica (negócio criado, movido, editado ou excluído atualiza lista e totais).

## 17. Dashboard (`/dashboard`, `dashboard.ver`; tela inicial do Administrador)
- **Padrão**: aplica. Cabeçalho "Dashboard" com o período por extenso e "Atualizar". Barra com Período (Hoje, 7 dias, Este mês [padrão], Mês passado, Personalizado), Funil ("Todos os funis" ou um funil, destacado quando escolhido) e a dica "Funil vale só para negócios". Blocos: números (leads novos, atendimentos, ganhos qtd e R$, ticket médio, conversão, em aberto), Por dia (gráfico de mensagens e de atendimentos, com tabela), 1ª resposta (mediana, respondidas, esperas), Funil agora e Atendentes (tabela).
- **Personalizado**: aplica. Campos De e Até (até hoje); intervalo inválido ou acima de 366 dias: aviso inline e "Período inválido" no lugar dos blocos.
- **Sem dados no período**: aplica ("Sem dados no período" + "Nenhuma mensagem, lead ou negócio."). Vazios por bloco: "Nenhuma mensagem no período", "Nenhum atendimento no período", "Nenhum atendente", "Nenhum funil", "Nenhuma etapa aberta". Sem ganho com valor: ticket médio "—"; sem fechados: conversão "—".
- **Trocando filtro / atualizando**: aplica (os blocos ficam na tela com opacidade reduzida; o ícone de atualizar gira). Não é tempo real.
- **Carregando**: aplica (skeleton no tamanho dos blocos). **Erro**: aplica ("Não foi possível carregar o Dashboard." + "Tentar de novo"). **Erro ao atualizar com dados na tela**: aplica ("Não foi possível atualizar." acima dos blocos, que continuam). Muitas requisições seguidas (limite de 10 por minuto) caem no mesmo erro.
- **Cargo**: aplica. Sem `dashboard.ver`, Dashboard some do menu e `/dashboard` volta para a primeira tela permitida, com o aviso "Seu cargo não dá acesso a essa tela.". Se a API recusar (403, cargo mudou com a tela aberta): "Seu cargo não dá acesso ao Dashboard." + "Fale com o administrador.", sem filtros.
- **Celular**: aplica (blocos empilham numa coluna; números em 2 colunas; a tabela de atendentes rola na horizontal).

## 18. Configurações → Produtos (`/configuracoes/produtos`, `produtos.gerenciar`)
- **Padrão**: aplica. Título "Produtos" com a quantidade de ativos, descrição "Catálogo usado nos negócios. Mudar o preço não altera negócios já feitos." e "Novo produto". Busca pelo nome (ignora acento e maiúsculas; Esc limpa) e abas Ativos (N) / Arquivados (N). Linha: nome, preço em R$ (`1.234,50`), Editar (só ativos), Arquivar/Desarquivar e Excluir.
- **Criar / editar**: aplica. Linha vira formulário com "Nome do produto" (até 120) e "Preço em reais" (`R$`, aceita `1.500,00`, `1500,5`, `2.000`); Enter salva, Esc cancela; foco no nome. Preço vazio: "Informe o preço."; inválido: "Valor inválido. Ex.: 1.500,00"; nome repetido entre os ativos (409): "Já existe um produto ativo com esse nome." — tudo no formulário, sem fechar. Editar envia só o que mudou. Toasts "Produto criado" / "Produto salvo".
- **Arquivar / desarquivar**: aplica. Um clique, com toast ("Produto arquivado" / "Produto desarquivado"). Arquivado sai da escolha nos negócios e continua nos que já o têm. Desarquivar com nome igual a um ativo: toast com a mensagem da API.
- **Excluir**: aplica. Confirmação "Excluir {nome}?" ("Sai do catálogo. Não dá para desfazer."). **Em uso** (409 `produto_em_uso`): a confirmação explica "Este produto está em negócios e não pode ser excluído. Arquive para tirar da escolha sem mexer nos negócios." e o botão vira "Arquivar". Arquivado em uso: só o aviso, sem ação.
- **Vazio**: aplica ("Nenhum produto ainda" + "Cadastre o que você vende para somar o valor dos negócios." com "Novo produto"; sem busca nem abas). **Sem arquivados**: "Nenhum produto arquivado". **Busca sem resultado**: "Nenhum produto encontrado" + "Limpar busca".
- **Carregando**: aplica (skeleton de 4 linhas). **Erro**: aplica ("Não foi possível carregar os produtos." + "Tentar de novo").
- **Nome longo**: aplica (trunca em 1 linha com `title`; o preço não encolhe). **Celular**: aplica (busca e abas quebram linha; formulário empilha nome, preço e botões).
- **Sem permissão**: aplica. Sem `produtos.gerenciar`, Produtos some da coluna e o endereço volta para `/configuracoes` com "Seu cargo não dá acesso a essa tela.". A API confere de novo (403).
- **Tempo real**: aplica (mudança de outra pessoa no catálogo atualiza a lista).

## 19. Editar funil → Campos adicionais (painel "Editar funil", `funis.gerenciar`)
- **Padrão**: aplica. Seção "Campos adicionais" depois de Etapas, com a quantidade. Cada campo: alça para arrastar, nome editável no lugar (sair do campo ou Enter salva; Esc volta o nome), tipo só leitura com ícone (Texto, Número, Data, Lista, Sim/Não; dica "O tipo não muda depois de criado"), "Opções N" nos campos Lista e Excluir.
- **Novo campo**: aplica. Nome (até 60) + tipo + "Adicionar"; Lista mostra "Opções (uma por linha)". Validação local: ao menos uma opção, até 50, cada uma até 60, sem repetir. Erro da API (ex.: nome repetido no funil) aparece abaixo do formulário. Toast "Campo criado".
- **Opções da lista**: aplica. "Opções N" abre o editor inline (uma por linha; Ctrl/⌘+Enter salva; Esc cancela) com a dica "Tirar uma opção não apaga o que já foi preenchido." Toast "Opções salvas".
- **Reordenar**: aplica (arrastar ou teclado: Espaço pega, setas movem, Espaço solta). A lista muda na hora e volta com toast se a API recusar.
- **Excluir**: aplica. Confirmação "Excluir o campo {nome}?" com "Os valores preenchidos nos negócios serão apagados. Não dá para desfazer."; erro aparece na confirmação. Toast "Campo excluído".
- **Vazio**: aplica ("Nenhum campo ainda. Os campos aparecem nos negócios deste funil."). **Carregando**: aplica (2 linhas em skeleton). **Erro**: aplica ("Não foi possível carregar os campos." + "Tentar de novo").
- **Nome longo**: aplica (o campo de nome rola o texto; no celular tipo, opções e lixeira descem para a linha de baixo).
- **Sem permissão**: aplica. O painel só abre com `funis.gerenciar`; a API confere (403).
- **Tempo real**: aplica (campo criado, renomeado, reordenado ou excluído por outra pessoa atualiza a lista; o quadro e o painel do negócio recarregam).

## 20. Card do negócio no quadro (cópia do card do DataCrazy; substitui as linhas do card da seção 14)
- **Padrão**: aplica. Avatar de 32 px, nome do negócio (título ou nome do lead; com título, o lead vai na dica), selo "Pessoa" (`User`) ou "Empresa" (`Building2`, CNPJ = documento com "/"), `#número` em `texto-3` à direita. Sob o nome, o link de produtos. Linhas: atendente principal (foto de 16 px no lugar do ícone), valor (`Banknote`), entrada (`Calendar`), próxima atividade (`CalendarClock`) com o WhatsApp à direita, "Campos adicionais" (`ListPlus`) com o "+" de nova atividade à direita. Divisor, até 3 tags, ⋯ (no hover e no foco; no toque, sempre) e o ícone de tags. A linha "Último contato" e o telefone saíram.
- **Produtos**: "Sem produto", "Plano anual" (1 item) ou "Plano anual +2" (primeiro por ordem de inclusão; todos os nomes na dica).
- **Valor**: vazio mostra "R$ 0,00". Link azul que vira campo no próprio card (`R$` à esquerda, `inputMode=decimal`, texto selecionado). Enter ou sair salva; Esc cancela; valor inválido: toast "Valor inválido. Ex.: 1.500,00" e nada muda; erro da API: o valor volta e toast "Valor não salvo. {mensagem}". Editar o valor deixa o negócio com valor digitado (a soma dos produtos não sobrescreve).
- **Atividade**: próxima pendente como "Ligar · amanhã 14:00" (`hoje`, `amanhã`, `ontem`, `20/12`, `05/01/27`); atrasada em `perigo` com "(atrasada)" no rótulo acessível; sem pendente, "Sem atividades" em `texto-3`. Clicar abre o popover de atividades.
- **Campos adicionais**: sempre link; com valores do funil atual preenchidos, "Campos adicionais (3)" (valores de campos de outro funil não contam).
- **Sem `negocios.editar`**: valor vira texto comum; sem o "+"; os links abrem os popovers só para leitura.
- **Clique**: links e ícones não abrem o painel nem iniciam o arrasto; o resto do card abre o painel do negócio.
- **Nomes longos**: nome do negócio e produto truncam com `title`; selo e número não encolhem.
- **Celular**: alvos de 44 px no toque (links com área ampliada); popovers com 8 px de folga da borda, largura até a tela − 16 px e rolagem interna.
- **Tempo real**: itens, atividades e valores de outra pessoa recarregam o card (`useCardNegocioTempoReal`).
- **Busca**: `#123` acha só o negócio 123; `123` acha o negócio 123 e os leads com 123 no telefone.

## 21. Popovers do card e seções do painel do negócio (mesmos componentes)
- **Produtos**: lista com nome, "qtd × preço" editáveis (Enter ou sair salva; Esc volta; inválido volta e avisa), subtotal e remover (×); "(arquivado)" ao lado do produto arquivado; Total. "Usar soma dos produtos" só com valor digitado e ao menos um item (toast "Valor atualizado para R$ …"). "Adicionar produto" abre a busca no catálogo (só não arquivados, com o preço); catálogo vazio: "Nenhum produto no catálogo. Cadastre em Configurações › Produtos."; busca sem resultado: "Nenhum produto encontrado". Vazio: "Sem produtos".
- **Atividades**: pendentes primeiro (vence antes, antes), depois as feitas (riscadas). Caixa marca/desmarca feita na hora (volta se a API recusar). Atrasada: "Atrasada · hoje 10:00" em `perigo`. Apagar pela lixeira (toast "Atividade apagada"). Vazio: "Sem atividades". "Nova atividade" abre o formulário.
- **Nova atividade** (popover do "+" e dentro de Atividades): Título (até 200), Data e Hora (sugere a próxima hora cheia); sem título: "Informe o título."; erro da API no formulário; toast "Atividade criada". Responsável: quem cria.
- **Campos adicionais**: campos do funil atual na ordem do funil. Texto (até 1000; Enter ou sair salva; vazio apaga), Número (aceita `1.234,5`; inválido: "Número inválido. Ex.: 1.234,5", não salva), Data (seletor nativo), Lista (select com "—" para limpar; valor que saiu das opções aparece como "{valor} (fora da lista)" com borda e aviso `aviso` "Valor fora da lista"), Sim/Não (dois botões; clicar no marcado limpa). Funil sem campos: "Este funil não tem campos adicionais. Crie em Editar funil."
- **Carregando**: skeleton de 2 linhas. **Erro**: "Não foi possível carregar …" + "Tentar de novo".
- **Sem `negocios.editar`**: só leitura (valores formatados, "—" quando vazio; sem adicionar, remover, marcar ou criar).
- **Painel**: `#N` ao lado do título; blocos recolhíveis Produtos, Atividades e Campos adicionais entre Lead e Arquivos. Esc fecha o popover (no painel, o Sheet).

## Em aberto
1. **Usuários: "convite pendente" e "ativo"**. Mostrar esse status exige ler `auth.users` pela API (um endpoint novo para o admin). Proposta: incluir.
2. **Desativar ou remover usuário**: não existe hoje. Proposta: fica para depois.
3. ~~**Leads: clicar em lead sem conversa visível**~~. Resolvido em 2026-12-09: o clique abre a ficha do lead; "Abrir conversa" aparece só quando há conversa.
