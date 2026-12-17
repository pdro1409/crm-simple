# Plano: tema escuro

Frente `pdro1409/tema-escuro`. Decisões do grilling de 2026-12-16; vão para `docs/decisoes/tema-escuro.md` no merge.

## Decisões

1. **Modos**: claro, escuro e seguir o sistema. Padrão: segue o sistema (`prefers-color-scheme`) até a pessoa clicar no switch; a partir daí vale a escolha. Preferência no navegador, por usuário: `localStorage` `atendy:tema:<usuarioId>` (`claro` | `escuro`; ausente = sistema). Aplicada antes da primeira pintura (script inline no `index.html`, lendo a última preferência conhecida neste navegador, ex.: chave `atendy:tema:ultimo`), para não piscar branco. Mudança do sistema com o app aberto é seguida em tempo real enquanto a pessoa não escolheu.
2. **Switch sol/lua**: rodapé da barra lateral, acima do sino e do avatar (trilho ~44×24 px, ícone 16 px); no celular, no menu da conta. Bolinha desliza ~200 ms; sol (`Sun`) e lua (`Moon`) trocam com rotação e escala; a página troca as cores com transição de ~150 ms (só cor de fundo, texto e borda, sem animar layout). `prefers-reduced-motion: reduce` → troca seca. `role="switch"`, `aria-checked`, rótulo "Tema escuro". Em "Meu perfil": link "Usar o tema do sistema" (só aparece quando há escolha salva).
3. **Paleta escura neutra (zinc)**: fundo `zinc-950` `#09090B`; superfícies `zinc-900`/`zinc-800`; bordas `zinc-800`; texto `zinc-100` (principal) / `zinc-400` (secundário); marca cheia `blue-600` com texto branco (hover `blue-700`) e traço de marca `blue-400` para texto, ícone e borda (ajuste da revisão visual); bolha enviada `blue-950` com texto `zinc-100` (hora/meta legíveis AA), recebida `zinc-800`; etapas, tags, sucesso, perigo e aviso com fundos escurecidos (`color-mix` sobre o fundo) e texto claro que passe AA.
4. **Escopo**: todas as telas, pela redefinição dos tokens de `apps/web/src/index.css` sob `.dark` (o `@custom-variant dark` já existe). Inclui login, editor de automações (React Flow), Dashboard (gráficos), seletor de emoji, player de áudio, toasts, diálogos, popovers e sheets. Cor fixa em componente vira token.
5. **DESIGN.md**: sai a restrição "Só tema claro na v1"; entra a decisão do tema escuro.

## Entrega

Um PR, base `main`. Checagens: `pnpm lint && pnpm typecheck && pnpm test` (`test:db` não se aplica: não toca banco).
