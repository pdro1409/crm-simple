# Decisões — Tema escuro

Frente `tema-escuro`. O plano está em `docs/plano-tema-escuro.md`; o registro visual, no `DESIGN.md` (entrada de 2026-12-16).

## Decisões

1. **Modos**: claro, escuro e seguir o sistema. Até a pessoa tocar no switch, o app segue o sistema operacional, inclusive quando ele muda com o app aberto. A escolha fica no navegador, por usuário (`localStorage`), sem coluna no banco; salvar na conta pode vir depois sem retrabalho.
2. **Sem piscar**: um script no `index.html` aplica o tema antes do React, pela última escolha conhecida neste navegador ou pelo sistema.
3. **Switch sol/lua** no rodapé da barra lateral (no celular, no menu da conta), com a bolinha deslizando e os ícones girando; as cores da página trocam com uma transição curta só no momento da troca. Com movimento reduzido, a troca é seca. Em Meu perfil, "Usar o tema do sistema" volta ao automático.
4. **Paleta escura neutra (zinc)**: fundo `#09090B`, superfícies zinc-900/800, texto zinc-100/400. Tudo por redefinição dos tokens de cor, sem segunda paleta nem ajuste tela a tela.
5. **Azul e vermelho cheios com texto branco** nos dois temas (`blue-600` e `red-600`). Texto, ícone e borda de marca usam um token de traço (`primaria-traco`, `perigo-traco`), mais claro no escuro. Motivo: branco sobre `blue-500` não passa AA, e texto escuro sobre o azul ficou ruim.
6. **Sombras** trocam com o tema (mais fortes no escuro); no claro ficaram iguais às de antes.
7. **Papel de parede no chat**: bege `#EFEAE2` no claro e `#0B141A` no escuro, com textura de ícones de contorno desenhada para o app. Substitui o fundo branco da frente fechar-conversas, que deixou a leitura ruim. A bolha recebida volta a ser branca sem borda no claro; pílulas e avisos ganham fundo sólido.
8. **Contraste conferido por teste** (`features/tema/contraste.test.ts`) nos dois temas. Os pares do tema claro que já ficavam um pouco abaixo de 4,5:1 antes desta frente (`texto-3` sobre fundo, pontos das etapas ganho e perdido, vermelho de texto sobre fundo) seguem registrados como exceção.
