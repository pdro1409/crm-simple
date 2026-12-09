import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { executarCicloAgendadas } from '../src/agendadas.js';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const NUMERO = '5511987650001';
const MINUTO = 60_000;

/** PNG de teste (largura × altura), com cor sólida. */
function png(largura: number, altura: number) {
  return sharp({ create: { width: largura, height: altura, channels: 3, background: '#cc3366' } })
    .png()
    .toBuffer();
}

describe('perfil do atendente', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  describe('nome', () => {
    it('PATCH /api/eu/perfil troca o nome (1 a 120 caracteres) sem mexer na assinatura', async () => {
      const { contaId } = await amb.criarConta();
      const atendente = await amb.criarMembro(contaId, 'Atendente');
      const r = await amb.api(atendente).patch('/api/eu/perfil').send({ nome: '  Ana Souza  ' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ nome: 'Ana Souza', nomeAssinatura: null, assinatura: 'Ana Souza', fotoPath: null });
      const { data } = await amb.admin.from('membros').select('nome').eq('usuario_id', atendente.id).single();
      expect(data).toEqual({ nome: 'Ana Souza' });

      expect((await amb.api(atendente).patch('/api/eu/perfil').send({ nome: '   ' })).status).toBe(422);
      expect((await amb.api(atendente).patch('/api/eu/perfil').send({ nome: 'x'.repeat(121) })).status).toBe(422);
      expect((await amb.api(atendente).patch('/api/eu/perfil').send({})).status).toBe(422);

      // Nome e nome da assinatura juntos.
      const ambos = await amb.api(atendente).patch('/api/eu/perfil').send({ nome: 'Ana', nomeAssinatura: 'Ana (vendas)' });
      expect(ambos.body).toMatchObject({ nome: 'Ana', assinatura: 'Ana (vendas)' });
    });
  });

  describe('e-mail', () => {
    /** Membro com senha conhecida e cliente do Supabase logado (como o front). */
    async function membroLogado(contaId: string) {
      const email = `troca-${randomUUID().slice(0, 8)}@example.test`;
      const senha = `senha-de-teste-${randomUUID()}`;
      const { data, error } = await amb.admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
      if (error || !data.user) throw error ?? new Error('createUser falhou');
      amb.registrarUsuario(data.user.id);
      const cargoId = await amb.cargoId(contaId, 'Atendente');
      await amb.admin.from('membros').insert({ conta_id: contaId, usuario_id: data.user.id, cargo_id: cargoId, nome: 'Troca', email });
      const cliente = createClient(inject('supabaseUrl'), inject('supabaseAnonKey'), {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const login = await cliente.auth.signInWithPassword({ email, password: senha });
      if (login.error || !login.data.session) throw login.error ?? new Error('login falhou');
      const u: Usuario = { id: data.user.id, email, jwt: login.data.session.access_token };
      return { u, cliente, senha };
    }

    it('troca pelo Auth do próprio usuário fica pendente; o login segue com o antigo; DELETE cancela', async () => {
      const { contaId } = await amb.criarConta();
      const { u, cliente, senha } = await membroLogado(contaId);
      const novo = `novo-${randomUUID().slice(0, 8)}@example.test`;

      const pedido = await cliente.auth.updateUser({ email: novo });
      expect(pedido.error).toBeNull();
      expect(pedido.data.user?.new_email).toBe(novo);
      expect(pedido.data.user?.email).toBe(u.email);

      // Até a confirmação, o login continua com o e-mail antigo (e o novo não entra).
      expect(await amb.login(u.email, senha)).toBeTruthy();
      await expect(amb.login(novo, senha)).rejects.toBeTruthy();

      const cancelar = await amb.api(u).delete('/api/eu/email-pendente');
      expect(cancelar.status).toBe(204);
      const { data } = await amb.admin.auth.admin.getUserById(u.id);
      expect(data.user?.email).toBe(u.email);
      expect(data.user?.new_email ?? '').toBe('');
      // Sem troca pendente, cancelar de novo não dá erro.
      expect((await amb.api(u).delete('/api/eu/email-pendente')).status).toBe(204);
    });

    it('troca confirmada no Auth: membros.email acompanha', async () => {
      const { contaId } = await amb.criarConta();
      const { u } = await membroLogado(contaId);
      const novo = `Confirmado-${randomUUID().slice(0, 8)}@example.test`;
      const r = await amb.admin.auth.admin.updateUserById(u.id, { email: novo, email_confirm: true });
      expect(r.error).toBeNull();
      const { data } = await amb.admin.from('membros').select('email').eq('usuario_id', u.id).single();
      expect(data).toEqual({ email: novo.toLowerCase() });
    });
  });

  describe('foto', () => {
    async function enviarFoto(u: Usuario, arquivo: Buffer, recorte: unknown, tipo = 'image/png', nome = 'foto.png') {
      return amb
        .api(u)
        .post('/api/eu/foto')
        .field('recorte', JSON.stringify(recorte))
        .attach('arquivo', arquivo, { filename: nome, contentType: tipo });
    }

    it('recorta, grava WebP 256×256 por conta, troca a anterior e remove; outra conta não lê', async () => {
      const { admin, contaId } = await amb.criarConta();
      const atendente = await amb.criarMembro(contaId, 'Atendente');

      const r = await enviarFoto(atendente, await png(800, 600), { x: 100, y: 50, largura: 500, altura: 500 });
      expect(r.status).toBe(200);
      const caminho = r.body.fotoPath as string;
      expect(caminho).toMatch(new RegExp(`^${contaId}/avatares/${atendente.id}-[0-9a-f]{12}\\.webp$`));
      const { data: membro } = await amb.admin.from('membros').select('foto_path').eq('usuario_id', atendente.id).single();
      expect(membro).toEqual({ foto_path: caminho });

      // Qualquer membro da conta lê (RLS do storage); outra conta não.
      const { data: arquivo, error } = await amb.clienteDe(admin).storage.from('avatares').download(caminho);
      expect(error).toBeNull();
      const meta = await sharp(Buffer.from(await arquivo!.arrayBuffer())).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });
      const outra = await amb.criarConta();
      const negado = await amb.clienteDe(outra.admin).storage.from('avatares').download(caminho);
      expect(negado.data).toBeNull();

      // Foto nova: outro caminho (cache), a anterior sai do bucket.
      const jpg = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#112233' } }).jpeg().toBuffer();
      const r2 = await enviarFoto(atendente, jpg, { x: 0, y: 0, largura: 300, altura: 300 }, 'image/jpeg', 'eu.jpg');
      expect(r2.status).toBe(200);
      expect(r2.body.fotoPath).not.toBe(caminho);
      expect((await amb.admin.storage.from('avatares').download(caminho)).error).toBeTruthy();

      // Remover: volta às iniciais e o arquivo sai.
      const removida = await amb.api(atendente).delete('/api/eu/foto');
      expect(removida.status).toBe(200);
      expect(removida.body.fotoPath).toBeNull();
      expect((await amb.admin.storage.from('avatares').download(r2.body.fotoPath)).error).toBeTruthy();
    });

    it('recusa recorte fora da imagem, formato errado, arquivo que não é imagem e acima de 5 MB', async () => {
      const { contaId } = await amb.criarConta();
      const atendente = await amb.criarMembro(contaId, 'Atendente');
      const imagem = await png(200, 100);

      const fora = await enviarFoto(atendente, imagem, { x: 150, y: 0, largura: 100, altura: 100 });
      expect(fora.status).toBe(422);
      expect(fora.body.erro.codigo).toBe('recorte_invalido');
      expect((await enviarFoto(atendente, imagem, { x: 0, y: 0, largura: 0, altura: 10 })).status).toBe(422);
      expect((await enviarFoto(atendente, imagem, 'não é json')).status).toBe(422);

      const gif = await enviarFoto(atendente, imagem, { x: 0, y: 0, largura: 100, altura: 100 }, 'image/gif', 'a.gif');
      expect(gif.body.erro.codigo).toBe('formato_invalido');
      const lixo = await enviarFoto(atendente, Buffer.from('não é imagem'), { x: 0, y: 0, largura: 1, altura: 1 });
      expect(lixo.body.erro.codigo).toBe('formato_invalido');

      const grande = await enviarFoto(atendente, Buffer.alloc(5 * 1024 * 1024 + 1), { x: 0, y: 0, largura: 1, altura: 1 });
      expect(grande.status).toBe(413);

      const { data } = await amb.admin.from('membros').select('foto_path').eq('usuario_id', atendente.id).single();
      expect(data).toEqual({ foto_path: null });
    });
  });
});

describe('assinatura: regra da conta de ponta a ponta', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  it('só o cargo com acesso total muda a regra (403 para os outros, conferido no servidor)', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { conexao } = await amb.criarConexao(admin, funil.id);
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const supervisor = await amb.criarMembro(contaId, 'Supervisor', [conexao.id]);
    for (const u of [atendente, supervisor]) {
      const r = await amb.api(u).patch('/api/conta').send({ assinaturaPadrao: true });
      expect(r.status).toBe(403);
    }
    const { data: conta } = await amb.admin.from('contas').select('assinatura_padrao').eq('id', contaId).single();
    expect(conta).toEqual({ assinatura_padrao: false });
    const r = await amb.api(admin).patch('/api/conta').send({ assinaturaPadrao: true });
    expect(r.status).toBe(200);
    expect(r.body.assinaturaPadrao).toBe(true);
  });

  for (const ligada of [false, true]) {
    it(`regra ${ligada ? 'ligada' : 'desligada'}: envio, citação, reenvio e agendada seguem a conta; áudio e figurinha nunca`, async () => {
      const { admin, contaId, funil } = await amb.criarConta();
      const { webhook, conexao } = await amb.criarConexao(admin, funil.id);
      await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi', { id: 'LEAD-ASS-1' }));
      const { data: conversa } = await amb.admin.from('conversas').select('id').eq('conta_id', contaId).single();
      const { data: doLead } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'LEAD-ASS-1').single();
      const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      await amb.api(atendente).patch('/api/eu/perfil').send({ nomeAssinatura: 'Ana' });
      await amb.api(admin).patch('/api/conta').send({ assinaturaPadrao: ligada });
      const esperado = (texto: string) => (ligada ? `*Ana:*\n${texto}` : texto);
      const api = amb.api(atendente);
      const url = `/api/conversas/${conversa!.id}`;

      // Envio: o campo do cliente é ignorado nos dois sentidos.
      const envio = await api.post(`${url}/mensagens`).send({ texto: 'olá', assinar: !ligada });
      expect(envio.status).toBe(201);
      expect(envio.body.assinatura).toBe(ligada ? 'Ana' : null);
      expect(amb.fake.enviosTexto.at(-1)!.texto).toBe(esperado('olá'));

      // Citação.
      const citacao = await api.post(`${url}/mensagens`).send({ texto: 'respondendo', respondeA: doLead!.id });
      expect(citacao.body).toMatchObject({ responde_a_id: doLead!.id, assinatura: ligada ? 'Ana' : null });
      expect(amb.fake.enviosTexto.at(-1)!.texto).toBe(esperado('respondendo'));

      // Reenvio: repete o que foi gravado no envio.
      amb.fake.falharEnvio = true;
      const falhou = await api.post(`${url}/mensagens`).send({ texto: 'de novo' });
      expect(falhou.body.status).toBe('falhou');
      amb.fake.falharEnvio = false;
      const reenvio = await api.post(`/api/mensagens/${falhou.body.id}/reenviar`);
      expect(reenvio.status).toBe(200);
      expect(amb.fake.enviosTexto.at(-1)!.texto).toBe(esperado('de novo'));

      // Agendada: vale a regra da conta na hora do envio.
      const quando = new Date(Date.now() + 5 * MINUTO).toISOString();
      const agendada = await api.post(`${url}/agendadas`).send({ texto: 'lembrete', agendadaPara: quando, assinar: !ligada });
      expect(agendada.status).toBe(201);
      const ciclo = await executarCicloAgendadas(amb.deps, { contaId, agora: () => new Date(Date.now() + 6 * MINUTO) });
      expect(ciclo.enviadas).toBe(1);
      expect(amb.fake.enviosTexto.at(-1)!.texto).toBe(esperado('lembrete'));

      // Mídia com legenda segue a regra; áudio e figurinha nunca assinam.
      const img = await api
        .post(`${url}/midia`)
        .field('tipo', 'imagem')
        .field('legenda', 'veja')
        .attach('arquivo', await png(10, 10), { filename: 'f.png', contentType: 'image/png' });
      expect(amb.fake.enviosMidia.at(-1)!.midia.legenda).toBe(esperado('veja'));
      expect(img.body.assinatura).toBe(ligada ? 'Ana' : null);
      const audio = await api
        .post(`${url}/midia`)
        .field('tipo', 'audio')
        .field('assinar', 'true')
        .attach('arquivo', Buffer.from('ogg'), { filename: 'a.ogg', contentType: 'audio/ogg' });
      expect(audio.body.assinatura).toBeNull();
      const figurinha = await api
        .post(`${url}/figurinha`)
        .attach('arquivo', await png(64, 64), { filename: 'f.png', contentType: 'image/png' });
      expect(figurinha.status).toBe(201);
      expect(figurinha.body.assinatura).toBeNull();
    });
  }
});

describe('responsável automático, atendente principal e nota interna', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function cenario() {
    const { admin, contaId, funil } = await amb.criarConta();
    const { conexao, webhook } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi', { id: 'LEAD-RNF-1' }));
    const { data: conversa } = await amb.admin.from('conversas').select('id, lead_id').eq('conta_id', contaId).single();
    return { admin, contaId, conexao, webhook, conversa: conversa! };
  }

  it('quem envia pelo CRM vira responsável da conversa e do lead só quando estão vazios', async () => {
    const { contaId, conexao, conversa } = await cenario();
    const ana = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const bia = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const aguardando = async () =>
      (await amb.admin.from('conversa_previas').select('aguardando_resposta').eq('conversa_id', conversa.id).single()).data!
        .aguardando_resposta;
    expect(await aguardando()).toBe(true);

    expect((await amb.api(ana).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'olá' })).status).toBe(201);
    // Resposta de pessoa pelo CRM: sai de "Aguardando resposta".
    expect(await aguardando()).toBe(false);
    const depois1 = await amb.admin.from('conversas').select('responsavel_id').eq('id', conversa.id).single();
    const lead1 = await amb.admin.from('leads').select('responsavel_id').eq('id', conversa.lead_id).single();
    expect(depois1.data!.responsavel_id).toBe(ana.id);
    expect(lead1.data!.responsavel_id).toBe(ana.id);

    // Transferida para a Bia: a conversa muda, o principal do lead continua a Ana.
    await amb.api(ana).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: bia.id });
    expect((await amb.api(bia).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'oi' })).status).toBe(201);
    const lead2 = await amb.admin.from('leads').select('responsavel_id').eq('id', conversa.lead_id).single();
    expect(lead2.data!.responsavel_id).toBe(ana.id);
  });

  it('PATCH /api/leads/:id/responsavel: leads.editar, membro da mesma conta, null limpa', async () => {
    const { admin, contaId, conversa } = await cenario();
    const outra = await amb.criarConta();
    const supervisor = await amb.criarMembro(contaId, 'Supervisor');
    const url = `/api/leads/${conversa.lead_id}/responsavel`;

    const r = await amb.api(admin).patch(url).send({ usuarioId: supervisor.id });
    expect(r.status).toBe(200);
    expect(r.body.responsavel_id).toBe(supervisor.id);

    expect((await amb.api(admin).patch(url).send({ usuarioId: outra.admin.id })).status).toBe(422);
    expect((await amb.api(admin).patch(url).send({ usuarioId: 'x' })).status).toBe(422);

    const somenteVer = await amb.criarCargo(contaId, 'Só vê', ['leads.ver']);
    const leitor = await amb.criarMembro(contaId, somenteVer);
    expect((await amb.api(leitor).patch(url).send({ usuarioId: null })).status).toBe(403);

    const limpo = await amb.api(admin).patch(url).send({ usuarioId: null });
    expect(limpo.body.responsavel_id).toBeNull();
  });

  it('nota interna: não vai ao WhatsApp, não mexe na conversa e avisa os mencionados que veem a conversa', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const ana = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const semNumero = await amb.criarMembro(contaId, 'Atendente');
    const antes = await amb.admin.from('conversas').select('*').eq('id', conversa.id).single();
    const previaAntes = await amb.admin.from('conversa_previas').select('*').eq('conversa_id', conversa.id).single();
    const enviosAntes = amb.fake.enviosTexto.length;

    const r = await amb
      .api(admin)
      .post(`/api/conversas/${conversa.id}/notas`)
      .send({ texto: '@Ana confere o pedido', mencoes: [ana.id, semNumero.id] });
    expect(r.status).toBe(201);
    expect(r.body.nota).toMatchObject({ conversa_id: conversa.id, autor_id: admin.id, mencoes: [ana.id] });
    expect(r.body.mencoesIgnoradas).toEqual([semNumero.id]);
    expect(amb.fake.enviosTexto.length).toBe(enviosAntes);

    const depois = await amb.admin.from('conversas').select('*').eq('id', conversa.id).single();
    const previaDepois = await amb.admin.from('conversa_previas').select('*').eq('conversa_id', conversa.id).single();
    expect(depois.data).toEqual(antes.data);
    expect(previaDepois.data).toEqual(previaAntes.data);

    const mencoes = await amb.admin.from('nota_mencoes').select('usuario_id, lida_em').eq('conversa_id', conversa.id);
    expect(mencoes.data).toEqual([{ usuario_id: ana.id, lida_em: null }]);

    // A Ana vê a lista de mencionáveis e, ao abrir a conversa, a menção fica lida.
    const mencionaveis = await amb.api(ana).get(`/api/conversas/${conversa.id}/mencionaveis`);
    expect(mencionaveis.body.usuarioIds).toEqual(expect.arrayContaining([admin.id, ana.id]));
    expect(mencionaveis.body.usuarioIds).not.toContain(semNumero.id);
    expect((await amb.api(ana).post(`/api/conversas/${conversa.id}/lida`)).status).toBe(204);
    const lidas = await amb.admin.from('nota_mencoes').select('lida_em').eq('usuario_id', ana.id).single();
    expect(lidas.data!.lida_em).not.toBeNull();

    // Validação e visibilidade.
    expect((await amb.api(admin).post(`/api/conversas/${conversa.id}/notas`).send({ texto: '   ' })).status).toBe(422);
    expect((await amb.api(admin).post(`/api/conversas/${conversa.id}/notas`).send({ texto: 'x'.repeat(4001) })).status).toBe(422);
    expect((await amb.api(semNumero).post(`/api/conversas/${conversa.id}/notas`).send({ texto: 'oi' })).status).toBe(404);
  });

  it('quem tem mensagens.ver sem mensagens.enviar escreve nota, mas não envia ao cliente', async () => {
    const { contaId, conexao, conversa } = await cenario();
    const soVe = await amb.criarCargo(contaId, 'Só lê mensagens', ['mensagens.ver']);
    const leitor = await amb.criarMembro(contaId, soVe, [conexao.id]);
    const enviosAntes = amb.fake.enviosTexto.length;

    const nota = await amb.api(leitor).post(`/api/conversas/${conversa.id}/notas`).send({ texto: 'cliente pediu retorno' });
    expect(nota.status).toBe(201);
    expect(nota.body.nota).toMatchObject({ conversa_id: conversa.id, autor_id: leitor.id, texto: 'cliente pediu retorno' });
    expect((await amb.api(leitor).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'oi' })).status).toBe(403);
    expect(amb.fake.enviosTexto.length).toBe(enviosAntes);
  });
});
