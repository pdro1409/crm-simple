import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto } from './ambiente.js';

describe('envio de mensagens', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function cenario() {
    const base = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(base.admin, base.funil.id);
    await amb.webhook(webhook, mensagemTexto('5511987654321', 'oi'));
    const { data: conversa } = await amb.admin.from('conversas').select('*').eq('conta_id', base.contaId).single();
    return { ...base, webhook, conexao, conversa: conversa! };
  }

  it('texto: chama o provedor, vira enviada e o remetente vira responsável', async () => {
    const { contaId, conexao, conversa } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'atendente', [conexao.id]);

    const r = await amb.api(atendente).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'Olá! Como posso ajudar?' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'enviada', origem: 'crm', direcao: 'saida', enviado_por: atendente.id });
    expect(r.body.externo_id).toMatch(/^FAKE-/);
    expect(amb.fake.enviosTexto).toEqual([{ numero: '5511987654321', texto: 'Olá! Como posso ajudar?' }]);
    // O token da conexão chega decifrado ao provedor.
    expect(amb.fake.dados.at(-1)).toMatchObject({ token: 'token-de-teste-1234', instancia: expect.stringMatching(/^loja-/) });

    const { data: depois } = await amb.admin.from('conversas').select('responsavel_id, nao_lidas').eq('id', conversa.id).single();
    expect(depois).toEqual({ responsavel_id: atendente.id, nao_lidas: 0 });
  });

  it('falha do provedor marca falhou; reenviar funciona', async () => {
    const { admin, conversa } = await cenario();
    amb.fake.falharEnvio = true;
    const r = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'vai falhar' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'falhou', externo_id: null });
    expect(r.body.erro).toBeTruthy();

    amb.fake.falharEnvio = false;
    const re = await amb.api(admin).post(`/api/mensagens/${r.body.id}/reenviar`);
    expect(re.status).toBe(200);
    expect(re.body).toMatchObject({ id: r.body.id, status: 'enviada', erro: null });
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['vai falhar']);

    const outra = await amb.api(admin).post(`/api/mensagens/${r.body.id}/reenviar`);
    expect(outra.status).toBe(409);
  });

  it('eco fromMe do webhook não duplica a mensagem enviada pelo CRM; status do webhook avança', async () => {
    const { admin, conversa, webhook } = await cenario();
    const r = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'resposta' });
    await amb.webhook(webhook, mensagemTexto('5511987654321', 'resposta', { id: r.body.externo_id, fromMe: true }));
    await amb.webhook(webhook, { event: 'messages.update', data: { keyId: r.body.externo_id, status: 'READ' } });
    const { data: msgs } = await amb.admin.from('mensagens').select('origem, status').eq('conversa_id', conversa.id).eq('direcao', 'saida');
    expect(msgs).toEqual([{ origem: 'crm', status: 'lida' }]);
  });

  it('mídia: imagem e áudio sobem para o storage e vão pelo provedor', async () => {
    const { admin, contaId, conversa } = await cenario();
    const img = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/midia`)
      .field('tipo', 'imagem')
      .field('legenda', 'veja')
      .attach('arquivo', Buffer.from('png-falso'), { filename: 'foto.png', contentType: 'image/png' });
    expect(img.status).toBe(201);
    expect(img.body).toMatchObject({ tipo: 'imagem', status: 'enviada', texto: 'veja', midia_mime: 'image/png', midia_nome: 'foto.png' });
    expect(img.body.midia_path).toMatch(new RegExp(`^${contaId}/${conversa.id}/`));
    expect(amb.fake.enviosMidia[0]!.midia).toMatchObject({ tipo: 'imagem', mime: 'image/png', legenda: 'veja' });
    expect(Buffer.from(amb.fake.enviosMidia[0]!.midia.base64, 'base64').toString()).toBe('png-falso');

    const audio = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/midia`)
      .field('tipo', 'audio')
      .attach('arquivo', Buffer.from('webm-falso'), { filename: 'gravacao.webm', contentType: 'audio/webm;codecs=opus' });
    expect(audio.status).toBe(201);
    expect(audio.body).toMatchObject({ tipo: 'audio', status: 'enviada', midia_mime: 'audio/webm' });
    expect(amb.fake.enviosAudio).toHaveLength(1);

    const invalido = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/midia`)
      .field('tipo', 'audio')
      .attach('arquivo', Buffer.from('x'), { filename: 'a.wav', contentType: 'audio/wav' });
    expect(invalido.status).toBe(422);

    // Reenvio de mídia baixa do storage.
    amb.fake.falharEnvio = true;
    const falhou = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/midia`)
      .field('tipo', 'documento')
      .attach('arquivo', Buffer.from('pdf-falso'), { filename: 'orçamento.pdf', contentType: 'application/pdf' });
    expect(falhou.body.status).toBe('falhou');
    amb.fake.falharEnvio = false;
    const re = await amb.api(admin).post(`/api/mensagens/${falhou.body.id}/reenviar`);
    expect(re.body.status).toBe('enviada');
    const doc = amb.fake.enviosMidia.at(-1)!.midia;
    expect(doc).toMatchObject({ tipo: 'documento', nomeArquivo: 'orçamento.pdf' });
    expect(Buffer.from(doc.base64, 'base64').toString()).toBe('pdf-falso');
  });
  it('timeout do provedor deixa pendente; reenvio só depois de 2 minutos', async () => {
    const { admin, conversa } = await cenario();
    amb.fake.falharEnvio = true;
    amb.fake.tipoFalha = 'timeout';
    const r = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'sem resposta' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'pendente', erro: null, externo_id: null });

    amb.fake.falharEnvio = false;
    const cedo = await amb.api(admin).post(`/api/mensagens/${r.body.id}/reenviar`);
    expect(cedo.status).toBe(409);

    await amb.admin
      .from('mensagens')
      .update({ tentado_em: new Date(Date.now() - 3 * 60_000).toISOString() })
      .eq('id', r.body.id);
    const re = await amb.api(admin).post(`/api/mensagens/${r.body.id}/reenviar`);
    expect(re.status).toBe(200);
    expect(re.body).toMatchObject({ status: 'enviada' });
  });

  it('reenvio exige origem crm e direção saída', async () => {
    const { admin, contaId, conversa, webhook } = await cenario();
    const { data: recebida } = await amb.admin.from('mensagens').select('id').eq('conta_id', contaId).single();
    await amb.admin.from('mensagens').update({ status: 'falhou' }).eq('id', recebida!.id);
    expect((await amb.api(admin).post(`/api/mensagens/${recebida!.id}/reenviar`)).status).toBe(409);

    await amb.webhook(webhook, mensagemTexto('5511987654321', 'do celular', { id: 'CEL1', fromMe: true }));
    const { data: celular } = await amb.admin
      .from('mensagens')
      .select('id, origem')
      .eq('conversa_id', conversa.id)
      .eq('externo_id', 'CEL1')
      .single();
    expect(celular!.origem).toBe('celular');
    await amb.admin.from('mensagens').update({ status: 'falhou' }).eq('id', celular!.id);
    expect((await amb.api(admin).post(`/api/mensagens/${celular!.id}/reenviar`)).status).toBe(409);
  });

  it('eco do webhook chega antes da confirmação do envio: fica uma mensagem só, enviada', async () => {
    const { admin, conversa, webhook } = await cenario();
    amb.fake.antesDeConfirmar = async (externoId, numero, texto) => {
      const eco = await amb.webhook(webhook, mensagemTexto(numero, texto, { id: externoId, fromMe: true }));
      expect(eco.status).toBe(200);
    };
    const r = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'eco rápido' });
    expect(r.status).toBe(201);
    const { data: msgs } = await amb.admin
      .from('mensagens')
      .select('origem, status, externo_id')
      .eq('conversa_id', conversa.id)
      .eq('direcao', 'saida');
    expect(msgs).toEqual([{ origem: 'crm', status: 'enviada', externo_id: r.body.externo_id }]);
  });

  it('upload: imagem exige mime de imagem da lista; extensão vem do mime; nome original só em midia_nome', async () => {
    const { admin, conversa } = await cenario();
    const svg = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/midia`)
      .field('tipo', 'imagem')
      .attach('arquivo', Buffer.from('<svg/>'), { filename: 'x.svg', contentType: 'image/svg+xml' });
    expect(svg.status).toBe(422);

    const html = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/midia`)
      .field('tipo', 'documento')
      .attach('arquivo', Buffer.from('<html></html>'), { filename: 'pagina.html', contentType: 'text/html' });
    expect(html.status).toBe(201);
    expect(html.body.midia_path).toMatch(/\.bin$/);
    expect(html.body).toMatchObject({ midia_mime: 'application/octet-stream', midia_nome: 'pagina.html' });

    const pdf = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/midia`)
      .field('tipo', 'documento')
      .attach('arquivo', Buffer.from('pdf-falso'), { filename: 'enganoso.exe', contentType: 'application/pdf' });
    expect(pdf.body.midia_path).toMatch(/\.pdf$/);
    expect(pdf.body.midia_nome).toBe('enganoso.exe');
  });
});
