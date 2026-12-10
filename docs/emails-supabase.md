# Modelos de e-mail do Supabase · Atendy CRM

Onde colar: painel do Supabase → **Authentication → Emails → Templates**. Em cada modelo, copie o **Assunto** e o **Corpo (HTML)** abaixo.

Antes, confira em **Authentication → URL Configuration**:
- Site URL: `https://crm.devpdro.com.br`;
- Redirect URLs: `https://crm.devpdro.com.br/**`.

O `{{ .ConfirmationURL }}` já leva para `/definir-senha` (convite e redefinição), porque a API e o front passam esse `redirectTo`.

Notas de design:
- Mesma identidade do app: monograma "A" em quadrado azul `#2563EB`, texto `#18181B` (zinc-900), secundário `#52525B` (zinc-600), fundo `#F4F4F5` (zinc-100), cartão branco, raio de 8 px.
- HTML de e-mail: só tabelas e estilos inline, largura de 560 px, sem imagem externa (o logo é feito em HTML, então funciona com imagens bloqueadas) e sem web font. Usa Inter se estiver instalada, senão a fonte do sistema.
- Botão "à prova de Outlook": `<a>` com padding dentro de uma célula com fundo, mais o link em texto puro embaixo para quando o botão não renderiza.
- Textos curtos, diretos e sem jargão. Cada e-mail diz o que fazer, quando o link expira e o que fazer se não foi você.
- Variáveis do Supabase usadas: `{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .NewEmail }}`, `{{ .Token }}`, `{{ .SiteURL }}`.

Ao trocar a cor ou o nome do produto, troque nos cinco modelos: `#2563EB` (botão e monograma), `#1D4ED8` (link) e "Atendy".

---

## 1. Convite (Invite user)

Enviado quando um admin convida alguém (tela Usuários) e quando a equipe cria uma empresa nova com o comando `criar-conta`.

**Assunto:** `Você foi convidado para o Atendy CRM`

**Corpo (HTML):**

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <title>Convite para o Atendy CRM</title>
</head>
<body style="margin:0;padding:0;background:#F4F4F5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Crie sua senha e comece a atender pelo Atendy CRM.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F4F5;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
          <!-- Logo -->
          <tr>
            <td style="padding:0 4px 20px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="32" height="32" align="center" valign="middle" style="width:32px;height:32px;background:#2563EB;border-radius:8px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:700;color:#FFFFFF;line-height:32px;">A</td>
                  <td style="padding-left:10px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;color:#18181B;">Atendy CRM</td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Cartão -->
          <tr>
            <td style="background:#FFFFFF;border:1px solid #E4E4E7;border-radius:8px;padding:32px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;font-weight:600;color:#18181B;">Você foi convidado</h1>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:24px;color:#52525B;">Sua equipe liberou seu acesso ao Atendy CRM. Crie sua senha para entrar e começar a atender as conversas do WhatsApp.</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="background:#2563EB;border-radius:6px;">
                    <a href="{{ .ConfirmationURL }}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:6px;">Criar minha senha</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:#71717A;">Acesso para <strong style="color:#18181B;font-weight:600;">{{ .Email }}</strong>. O link vale por 24 horas. Se expirar, peça um novo convite ao administrador.</p>
            </td>
          </tr>
          <!-- Link em texto -->
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#71717A;">
              O botão não funcionou? Copie e cole no navegador:<br>
              <a href="{{ .ConfirmationURL }}" style="color:#1D4ED8;word-break:break-all;">{{ .ConfirmationURL }}</a>
            </td>
          </tr>
          <!-- Rodapé -->
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#A1A1AA;">
              Não esperava este convite? Pode ignorar este e-mail: nenhuma conta é ativada sem a sua senha.<br>
              Atendy CRM · Atendimento pelo WhatsApp
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 2. Redefinir senha (Reset password)

Enviado pela tela **Esqueci minha senha**.

**Assunto:** `Redefina sua senha do Atendy CRM`

**Corpo (HTML):**

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <title>Redefinir senha</title>
</head>
<body style="margin:0;padding:0;background:#F4F4F5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Use o link para criar uma nova senha. Ele vale por 1 hora.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F4F5;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
          <tr>
            <td style="padding:0 4px 20px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="32" height="32" align="center" valign="middle" style="width:32px;height:32px;background:#2563EB;border-radius:8px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:700;color:#FFFFFF;line-height:32px;">A</td>
                  <td style="padding-left:10px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;color:#18181B;">Atendy CRM</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#FFFFFF;border:1px solid #E4E4E7;border-radius:8px;padding:32px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;font-weight:600;color:#18181B;">Redefinir senha</h1>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:24px;color:#52525B;">Recebemos um pedido para trocar a senha de <strong style="color:#18181B;font-weight:600;">{{ .Email }}</strong>. Clique no botão para criar uma nova.</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="background:#2563EB;border-radius:6px;">
                    <a href="{{ .ConfirmationURL }}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:6px;">Criar nova senha</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:#71717A;">O link vale por 1 hora e só pode ser usado uma vez. Se expirar, peça outro em "Esqueci minha senha".</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#71717A;">
              O botão não funcionou? Copie e cole no navegador:<br>
              <a href="{{ .ConfirmationURL }}" style="color:#1D4ED8;word-break:break-all;">{{ .ConfirmationURL }}</a>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#A1A1AA;">
              Não foi você? Ignore este e-mail: sua senha continua a mesma.<br>
              Atendy CRM · Atendimento pelo WhatsApp
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 3. Alterar e-mail (Change email address)

Enviado quando alguém troca o e-mail de acesso em Configurações › Meu perfil › "Trocar e-mail" (o app chama `auth.updateUser({ email })`; "Reenviar" chama de novo). Até o clique no link, o login continua com o e-mail atual e o perfil mostra "Aguardando confirmação em novo@…". Com "Secure email change" ligado (`double_confirm_changes` no `config.jsonc`, e no painel do Supabase em Authentication › Providers › Email), o Supabase manda o link aos dois endereços e a troca só vale depois das duas confirmações. O link de volta (`emailRedirectTo`) é `{site}/configuracoes/perfil`: precisa estar em Redirect URLs.

**Assunto:** `Confirme seu novo e-mail no Atendy CRM`

**Corpo (HTML):**

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <title>Confirmar novo e-mail</title>
</head>
<body style="margin:0;padding:0;background:#F4F4F5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Confirme a troca do e-mail de acesso ao Atendy CRM.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F4F5;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
          <tr>
            <td style="padding:0 4px 20px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="32" height="32" align="center" valign="middle" style="width:32px;height:32px;background:#2563EB;border-radius:8px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:700;color:#FFFFFF;line-height:32px;">A</td>
                  <td style="padding-left:10px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;color:#18181B;">Atendy CRM</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#FFFFFF;border:1px solid #E4E4E7;border-radius:8px;padding:32px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;font-weight:600;color:#18181B;">Confirme seu novo e-mail</h1>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:24px;color:#52525B;">O e-mail de acesso vai mudar de <strong style="color:#18181B;font-weight:600;">{{ .Email }}</strong> para <strong style="color:#18181B;font-weight:600;">{{ .NewEmail }}</strong>. Confirme para concluir.</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="background:#2563EB;border-radius:6px;">
                    <a href="{{ .ConfirmationURL }}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:6px;">Confirmar novo e-mail</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:#71717A;">Até você confirmar, o acesso continua pelo e-mail atual.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#71717A;">
              O botão não funcionou? Copie e cole no navegador:<br>
              <a href="{{ .ConfirmationURL }}" style="color:#1D4ED8;word-break:break-all;">{{ .ConfirmationURL }}</a>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#A1A1AA;">
              Não pediu essa troca? Não clique no botão e avise o administrador da sua empresa.<br>
              Atendy CRM · Atendimento pelo WhatsApp
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 4. Código de verificação (Reauthentication)

Enviado quando o Supabase pede um código para confirmar uma ação sensível (por exemplo, trocar a senha com "Secure password change" ligado).

**Assunto:** `Seu código do Atendy CRM: {{ .Token }}`

**Corpo (HTML):**

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <title>Código de verificação</title>
</head>
<body style="margin:0;padding:0;background:#F4F4F5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Use este código para confirmar a ação no Atendy CRM.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F4F5;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
          <tr>
            <td style="padding:0 4px 20px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="32" height="32" align="center" valign="middle" style="width:32px;height:32px;background:#2563EB;border-radius:8px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:700;color:#FFFFFF;line-height:32px;">A</td>
                  <td style="padding-left:10px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;color:#18181B;">Atendy CRM</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#FFFFFF;border:1px solid #E4E4E7;border-radius:8px;padding:32px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;font-weight:600;color:#18181B;">Seu código de verificação</h1>
              <p style="margin:0 0 20px 0;font-size:15px;line-height:24px;color:#52525B;">Digite este código no Atendy CRM para confirmar a ação:</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="background:#EFF6FF;border:1px solid #BFDBFE;border-radius:6px;padding:12px 20px;font-family:'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace;font-size:24px;font-weight:700;letter-spacing:6px;color:#1E40AF;">{{ .Token }}</td>
                </tr>
              </table>
              <p style="margin:20px 0 0 0;font-size:13px;line-height:20px;color:#71717A;">O código expira em alguns minutos. Não compartilhe com ninguém: a equipe do Atendy nunca pede este código.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#A1A1AA;">
              Não foi você? Troque sua senha em "Esqueci minha senha" e avise o administrador.<br>
              Atendy CRM · Atendimento pelo WhatsApp
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 5. Confirmar cadastro (Confirm signup): reserva

O cadastro público está **desligado** (contas novas saem do comando `criar-conta`, que cria o usuário já confirmado ou por convite). Este modelo só será usado se o cadastro for religado. Mesmo assim, deixe-o configurado para não sair o e-mail padrão em inglês.

**Assunto:** `Confirme seu e-mail no Atendy CRM`

**Corpo (HTML):** use o modelo **1. Convite** trocando apenas:
- o título "Você foi convidado" por **"Confirme seu e-mail"**;
- o parágrafo por **"Falta só confirmar seu e-mail para entrar no Atendy CRM."**;
- o botão por **"Confirmar e-mail"**;
- a linha "O link vale por 24 horas…" por **"O link vale por 24 horas."**

---

## Não usados

- **Magic Link** e **Invite with OTP**: o app entra com e-mail e senha. Se algum dia for ativado, use o modelo 2 com o texto adaptado.

## Como testar

1. Cole o modelo e salve.
2. Dispare o e-mail real: um convite pela tela **Configurações → Usuários** ou "Esqueci minha senha" no login.
3. Abra no Gmail (web e celular) e no Outlook. Confira se:
   - o botão aparece azul;
   - o "A" do logo aparece mesmo com as imagens bloqueadas (é texto, não imagem);
   - o link leva para `https://crm.devpdro.com.br/definir-senha`.
4. Se o link levar para `localhost`, a Site URL ou a Redirect URL não foi salva (ver o topo deste arquivo).

Sem SMTP próprio, o Supabase limita o envio a poucos e-mails por hora, e eles podem cair no spam. Para produção, configure um SMTP (Resend, SES, Postmark…) em **Project Settings → Auth → SMTP Settings**, com o remetente `Atendy CRM <nao-responda@seudominio.com.br>`.
