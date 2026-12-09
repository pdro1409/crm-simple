import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Logger } from '../src/log.js';
import sharp from 'sharp';
import { Ambiente, mensagemTexto } from './ambiente.js';

const NUMERO = '5511987654321';
const URL_FOTO = 'https://pps.whatsapp.net/v/t61.24694-24/foto_n.jpg?ccb=11-4&oh=assinatura&oe=ABC';

function logGravado() {
  const linhas: { nivel: string; msg: string; extra?: Record<string, unknown> }[] = [];
  const log: Logger = {
    info: (msg, extra) => linhas.push({ nivel: 'info', msg, extra }),
    warn: (msg, extra) => linhas.push({ nivel: 'warn', msg, extra }),
    error: (msg, extra) => linhas.push({ nivel: 'error', msg, extra }),
  };
  return { log, linhas };
}

describe('foto de perfil do lead', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function leadDe(contaId: string) {
    const { data } = await amb.admin
      .from('leads')
      .select('id, foto_path, foto_atualizada_em')
      .eq('conta_id', contaId)
      .eq('telefone', NUMERO)
      .single();
    return data!;
  }

  it('lead novo pelo webhook: busca a foto, sobe no storage e grava foto_path', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    amb.fake.fotoPerfil = URL_FOTO;

    const r = await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    expect(r.status).toBe(200);
    expect(amb.fake.fotosBuscadas).toEqual([NUMERO]);
    expect(amb.cdn.urls).toEqual([URL_FOTO]);

    const lead = await leadDe(contaId);
    expect(lead.foto_path).toBe(`${contaId}/leads/${lead.id}.webp`);
    expect(lead.foto_atualizada_em).not.toBeNull();
    // Cópia nossa: WebP quadrado de 256 px (a URL do WhatsApp expira).
    const { data: arquivo } = await amb.admin.storage.from('fotos-leads').download(lead.foto_path!);
    const meta = await sharp(Buffer.from(await arquivo!.arrayBuffer())).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });

    // Segunda mensagem com a foto em dia: não busca de novo. Mensagem nossa (fromMe) também não.
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'de novo'));
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'resposta', { fromMe: true }));
    expect(amb.fake.fotosBuscadas).toHaveLength(1);
  });

  it('no máximo 1 busca a cada 24 h: com 23 h não busca; com mais de 24 h busca e troca a foto antiga (.jpg)', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const lead = await leadDe(contaId);
    const HORA = 60 * 60 * 1000;
    amb.fake.fotoPerfil = URL_FOTO;

    await amb.admin.from('leads').update({ foto_atualizada_em: new Date(Date.now() - 23 * HORA).toISOString() }).eq('id', lead.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'ainda hoje'));
    expect(amb.fake.fotosBuscadas).toHaveLength(1);

    // Foto no caminho antigo ({conta}/{lead}.jpg, antes desta versão): sai do bucket quando a nova sobe.
    const antigo = `${contaId}/${lead.id}.jpg`;
    await amb.admin.storage.from('fotos-leads').upload(antigo, Buffer.from('x'), { contentType: 'image/jpeg' });
    await amb.admin
      .from('leads')
      .update({ foto_path: antigo, foto_atualizada_em: new Date(Date.now() - 25 * HORA).toISOString() })
      .eq('id', lead.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'voltei'));
    expect(amb.fake.fotosBuscadas).toHaveLength(2);
    expect((await leadDe(contaId)).foto_path).toBe(`${contaId}/leads/${lead.id}.webp`);
    const { data: raiz } = await amb.admin.storage.from('fotos-leads').list(contaId);
    expect((raiz ?? []).map((a) => a.name)).not.toContain(`${lead.id}.jpg`);
  });

  it('lead sem foto: foto_path null e foto_atualizada_em gravado (não tenta a cada mensagem)', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    amb.fake.fotoPerfil = null;
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const lead = await leadDe(contaId);
    expect(lead.foto_path).toBeNull();
    expect(lead.foto_atualizada_em).not.toBeNull();
    expect(amb.cdn.urls).toEqual([]);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi de novo'));
    expect(amb.fake.fotosBuscadas).toHaveLength(1);
  });

  it('host fora da lista é recusado: nada é baixado, a tentativa fica marcada e a falha vira warn sem a URL', async () => {
    const { log, linhas } = logGravado();
    const outro = new Ambiente({ log });
    try {
      const { admin, contaId, funil } = await outro.criarConta();
      const { webhook, conexao } = await outro.criarConexao(admin, funil.id);
      outro.fake.fotoPerfil = 'https://evil.example.com/foto.jpg?token=segredo';
      const r = await outro.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
      expect(r.status).toBe(200);
      expect(outro.cdn.urls).toEqual([]);
      const { data: lead } = await outro.admin
        .from('leads')
        .select('id, foto_path, foto_atualizada_em')
        .eq('conta_id', contaId)
        .single();
      // Falha permanente: marca a tentativa (foto_path inalterado) para não repetir a cada mensagem.
      expect(lead!.foto_path).toBeNull();
      expect(lead!.foto_atualizada_em).not.toBeNull();
      await outro.webhook(webhook, mensagemTexto(NUMERO, 'de novo'));
      expect(outro.fake.fotosBuscadas).toHaveLength(1);
      const aviso = linhas.find((l) => l.msg === 'falha ao buscar a foto do lead');
      expect(aviso).toMatchObject({ nivel: 'warn', extra: { conexaoId: conexao.id, leadId: lead!.id, tipo: 'url_bloqueada' } });
      expect(JSON.stringify(linhas)).not.toContain('evil.example.com');
      expect(JSON.stringify(linhas)).not.toContain('segredo');
    } finally {
      await outro.limpar();
    }
  });

  it('URL fora do WhatsApp (outro CDN) é recusada sem baixar nada', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    amb.fake.fotoPerfil = 'https://scontent.xx.fbcdn.net/v/foto.jpg?oh=1';
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    expect(amb.cdn.urls).toEqual([]);
    const lead = await leadDe(contaId);
    expect(lead.foto_path).toBeNull();
    expect(lead.foto_atualizada_em).not.toBeNull();
  });

  it('falha permanente (content-type, tamanho ou imagem ilegível) mantém a foto antiga e marca a tentativa', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    amb.fake.fotoPerfil = URL_FOTO;
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const antes = await leadDe(contaId);
    expect(antes.foto_path).not.toBeNull();

    for (const [campo, valor] of [
      ['contentType', 'text/html'],
      ['corpo', Buffer.alloc(2 * 1024 * 1024 + 1)],
      ['corpo', Buffer.from('não é imagem')],
    ] as const) {
      await amb.admin.from('leads').update({ foto_atualizada_em: null }).eq('id', antes.id);
      const original = { contentType: amb.cdn.contentType, corpo: amb.cdn.corpo };
      Object.assign(amb.cdn, { [campo]: valor });
      await amb.webhook(webhook, mensagemTexto(NUMERO, `de novo ${campo}`));
      Object.assign(amb.cdn, original);
      const depois = await leadDe(contaId);
      expect(depois.foto_path, campo).toBe(antes.foto_path);
      expect(depois.foto_atualizada_em, campo).not.toBeNull();
    }
  });

  it('falha passageira (5xx do CDN) não marca a tentativa: tenta de novo na próxima mensagem', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    amb.fake.fotoPerfil = URL_FOTO;
    amb.cdn.status = 503;
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    expect(await leadDe(contaId)).toMatchObject({ foto_path: null, foto_atualizada_em: null });

    amb.cdn.status = 200;
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'de novo'));
    expect(amb.fake.fotosBuscadas).toHaveLength(2);
    expect((await leadDe(contaId)).foto_path).not.toBeNull();
  });

  it('POST /api/leads/:id/foto/atualizar força a busca; atendente sem acesso recebe 404', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const lead = await leadDe(contaId);
    expect(lead.foto_path).toBeNull();

    amb.fake.fotoPerfil = URL_FOTO;
    const r = await amb.api(admin).post(`/api/leads/${lead.id}/foto/atualizar`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ fotoPath: `${contaId}/leads/${lead.id}.webp` });
    expect(amb.fake.fotosBuscadas).toEqual([NUMERO, NUMERO]);
    expect((await leadDe(contaId)).foto_path).toBe(`${contaId}/leads/${lead.id}.webp`);

    const comAcesso = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    expect((await amb.api(comAcesso).post(`/api/leads/${lead.id}/foto/atualizar`)).status).toBe(200);

    const semAcesso = await amb.criarMembro(contaId, 'Atendente');
    const negado = await amb.api(semAcesso).post(`/api/leads/${lead.id}/foto/atualizar`);
    expect(negado.status).toBe(404);

    // Contato tirou a foto: o arquivo sai do bucket e foto_path volta a null.
    amb.fake.fotoPerfil = null;
    const sem = await amb.api(admin).post(`/api/leads/${lead.id}/foto/atualizar`);
    expect(sem.body).toEqual({ fotoPath: null });
    const { data: lista } = await amb.admin.storage.from('fotos-leads').list(`${contaId}/leads`);
    expect(lista ?? []).toHaveLength(0);
  });

  it('POST /api/leads/:id/foto/atualizar usa a conversa mais recente entre as que o membro vê', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const sufixo = Math.random().toString(36).slice(2, 8);
    const visivel = await amb.criarConexao(admin, funil.id, `visivel-${sufixo}`);
    const oculta = await amb.criarConexao(admin, funil.id, `oculta-${sufixo}`);
    await amb.webhook(visivel.webhook, mensagemTexto(NUMERO, 'oi'));
    await amb.webhook(oculta.webhook, mensagemTexto(NUMERO, 'oi'));
    const lead = await leadDe(contaId);

    // A conversa mais recente (oculta) é de outra pessoa; o atendente só vê a da conexão "visivel".
    const dono = await amb.criarMembro(contaId, 'Atendente', [oculta.conexao.id]);
    const atendente = await amb.criarMembro(contaId, 'Atendente', [visivel.conexao.id, oculta.conexao.id]);
    await amb.admin
      .from('conversas')
      .update({ responsavel_id: dono.id, ultima_mensagem_em: new Date(Date.now() + 60_000).toISOString() })
      .eq('lead_id', lead.id)
      .eq('conexao_id', oculta.conexao.id);

    amb.fake.dados = [];
    const r = await amb.api(atendente).post(`/api/leads/${lead.id}/foto/atualizar`);
    expect(r.status).toBe(200);
    expect(amb.fake.dados.map((d) => d.instancia)).toEqual([`visivel-${sufixo}`]);

    // Admin vê tudo: vai pela mais recente.
    amb.fake.dados = [];
    expect((await amb.api(admin).post(`/api/leads/${lead.id}/foto/atualizar`)).status).toBe(200);
    expect(amb.fake.dados.map((d) => d.instancia)).toEqual([`oculta-${sufixo}`]);
  });

  it('rate limit do botão de atualizar por usuário → 429', async () => {
    const outro = new Ambiente({ limites: { fotoPorMinuto: 1 } });
    try {
      const { admin, contaId, funil } = await outro.criarConta();
      const { webhook } = await outro.criarConexao(admin, funil.id);
      await outro.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
      const { data: lead } = await outro.admin.from('leads').select('id').eq('conta_id', contaId).single();
      expect((await outro.api(admin).post(`/api/leads/${lead!.id}/foto/atualizar`)).status).toBe(200);
      const r = await outro.api(admin).post(`/api/leads/${lead!.id}/foto/atualizar`);
      expect(r.status).toBe(429);
    } finally {
      await outro.limpar();
    }
  });
});
