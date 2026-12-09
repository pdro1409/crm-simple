/** Dica do avatar do card: "Atendente principal: Ana" e, se a conversa está com outra pessoa, "· Conversa com Bia". */
export function textoAtendentes(principal: string | null, daConversa: string | null): string {
  const base = principal ? `Atendente principal: ${principal}` : 'Sem atendente principal'
  return daConversa ? `${base} · Conversa com ${daConversa}` : base
}
