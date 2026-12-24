import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LeitorDoClone } from '../src/adaptadores/acervo-local.js';
import { GitLocal } from '../src/adaptadores/git.js';
import { abrirIndiceEscrita, type IndiceSqlite } from '../src/adaptadores/sqlite/indice.js';
import { montarConsultaFts } from '../src/core/consulta-fts.js';
import { ErroLeis } from '../src/core/erros.js';
import type { LeitorArquivos } from '../src/core/portas.js';
import { sincronizar, type RelatorioSync } from '../src/core/sincronizacao.js';
import { CAMINHO_CDC, CAMINHO_SP_1880, PASTA_FIXTURES } from './apoio.js';

const CAMINHO_SP_1880_ANTIGO = 'estaduais/SP/leis-ordinarias/sem-ano/lei-1-sem-ano-id137931.md';
const CAMINHO_CC = 'federal/leis-ordinarias/2002/lei-10406-2002-01-10.md';
const CAMINHO_MP = 'federal/medidas-provisorias/2001/mpv-2200-2-2001-08-24.md';
const CAMINHO_NOVA = 'federal/leis-ordinarias/2003/lei-10741-2003-10-01.md';
// O registro de pendências de integralidade no acervo: o arquivo único e a pasta que o substitui.
const CAMINHO_DO_REGISTRO = 'scripts/dados/pendencias-integralidade-publicadas.json';
const PASTA_DO_REGISTRO = 'scripts/dados/pendencias-integralidade-publicadas';
const CRITERIO = 'Textos preservados; integralidade não validada.';
const CAMINHO_MG = 'estaduais/MG/decretos/1970/dec-1-1970.md';

describe('sincronização com um repositório git local', () => {
  let raiz: string;
  let origem: string;
  let clone: string;
  let indice: IndiceSqlite;
  let configuracaoGit: string;

  const git = (cwd: string, argumentos: string[], ambiente: NodeJS.ProcessEnv = {}): string =>
    execFileSync('git', argumentos, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: configuracaoGit, GIT_CONFIG_NOSYSTEM: '1', ...ambiente },
    });

  const colocar = (caminhoNaOrigem: string, fixture: string): void => {
    const destino = join(origem, caminhoNaOrigem);
    mkdirSync(dirname(destino), { recursive: true });
    copyFileSync(join(PASTA_FIXTURES, fixture), destino);
  };

  /** Grava um arquivo na origem: o texto dado ou o JSON do valor. */
  const gravarNaOrigem = (caminho: string, conteudo: unknown): void => {
    const destino = join(origem, caminho);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo, null, 2));
  };

  const commitar = (mensagem: string, autor = 'Acervo <acervo@example.com>', data = '2026-10-20T12:00:00Z'): void => {
    git(origem, ['add', '--all']);
    git(origem, ['commit', '-q', '--author', autor, '-m', mensagem], { GIT_AUTHOR_DATE: data, GIT_COMMITTER_DATE: data });
  };

  const commitarBase = (caminho: string, fixture: string, autor: string, mensagem: string, data: string): void => {
    colocar(caminho, fixture);
    commitar(mensagem, autor, data);
  };

  const sync = (escopo: string[], corpo: string[] = [], leitor?: LeitorArquivos): Promise<RelatorioSync> => {
    const remoto = `file://${origem}`;
    return sincronizar(
      {
        git: new GitLocal({ binario: 'git', diretorio: clone, remoto, ramo: 'main' }),
        gravador: indice,
        leitor: leitor ?? new LeitorDoClone(clone),
        relogio: { agora: () => new Date() },
        log: () => undefined,
      },
      { remoto, ramo: 'main', escopo, corpo },
    );
  };

  /** Sync do escopo federal que guarda os avisos do log e os dados deles. ajustar troca métodos do git do sync. */
  const syncComAvisos = async (
    ajustar: (git: GitLocal) => void = () => undefined,
  ): Promise<{ relatorio: RelatorioSync; avisos: string[]; dados: Array<Record<string, unknown>> }> => {
    const remoto = `file://${origem}`;
    const avisos: string[] = [];
    const dados: Array<Record<string, unknown>> = [];
    const gitDoSync = new GitLocal({ binario: 'git', diretorio: clone, remoto, ramo: 'main' });
    ajustar(gitDoSync);
    const relatorio = await sincronizar(
      {
        git: gitDoSync,
        gravador: indice,
        leitor: new LeitorDoClone(clone),
        relogio: { agora: () => new Date() },
        log: (nivel, mensagem, extra) => {
          if (nivel !== 'aviso') return;
          avisos.push(mensagem);
          dados.push(extra ?? {});
        },
      },
      { remoto, ramo: 'main', escopo: ['federal'], corpo: [] },
    );
    return { relatorio, avisos, dados };
  };

  beforeAll(() => {
    raiz = mkdtempSync(join(tmpdir(), 'leis-mcp-sync-'));
    configuracaoGit = join(raiz, 'gitconfig');
    writeFileSync(
      configuracaoGit,
      '[user]\n\tname = Acervo\n\temail = acervo@example.com\n[init]\n\tdefaultBranch = main\n[uploadpack]\n\tallowFilter = true\n\tallowAnySHA1InWant = true\n',
    );
    process.env['GIT_CONFIG_GLOBAL'] = configuracaoGit;
    process.env['GIT_CONFIG_NOSYSTEM'] = '1';
    origem = join(raiz, 'origem');
    clone = join(raiz, 'clone');
    mkdirSync(origem);
    git(origem, ['init', '-q', '-b', 'main']);
    colocar('constituicao.md', 'constituicao.md');
    colocar('COBERTURA.md', 'COBERTURA.md');
    colocar('PROGRESSO.md', 'PROGRESSO.md');
    commitar('chore: arquivos da raiz');
    commitarBase(
      CAMINHO_CDC,
      CAMINHO_CDC,
      'Fernando Collor <fernando-collor-74701@exemplo.com>',
      'Lei nº 8.078 de 11/09/1990\n\nDispõe sobre a proteção do consumidor.\n\nAutoria: assinatura no texto.\n' +
        'Fonte: https://normas.leg.br/?urn=urn:lex:br:federal:lei:1990-09-11;8078\n\n' +
        'Co-Authored-By: Fulana de Tal <fulana-de-tal-12345@exemplo.com>',
      '1990-09-11T12:00:00Z',
    );
    commitarBase(
      CAMINHO_CC,
      CAMINHO_CC,
      'Fernando Henrique Cardoso <fernando-henrique-11111@exemplo.com>',
      'Lei nº 10.406 de 10/01/2002\n\nInstitui o Código Civil.\n\nAutoria: assinatura no texto.\n' +
        'Fonte: https://normas.leg.br/?urn=urn:lex:br:federal:lei:2002-01-10;10406',
      '2002-01-10T12:00:00Z',
    );
    commitarBase(
      CAMINHO_MP,
      CAMINHO_MP,
      'Fernando Henrique Cardoso <fernando-henrique-11111@exemplo.com>',
      'Medida Provisória nº 2.200-2 de 24/08/2001\n\nInstitui a ICP-Brasil.\n\nAutoria: assinatura no texto.\n' +
        'Fonte: https://normas.leg.br/?urn=urn:lex:br:federal:medida.provisoria:2001-08-24;2200-2',
      '2001-08-24T12:00:00Z',
    );
    commitarBase(
      CAMINHO_SP_1880_ANTIGO,
      CAMINHO_SP_1880,
      'Estado de São Paulo <estado-de-sao-99979@exemplo.com>',
      'Lei nº 1, de 25/02/1880 | 25-02-1880\n\nAutoriza o governo a aumentar os combustores.\n\nData da norma: 1880-02-25\n' +
        'Autoria: signatário não identificado no texto; autoria institucional.\nFonte: https://www.al.sp.gov.br/norma/137931',
      '1970-01-01T00:00:00Z',
    );
    colocar('estaduais/SP/leis-ordinarias/1990/lei-8078-1990-12-01-id900001.md', 'estaduais/SP/leis-ordinarias/1990/lei-8078-1990-12-01-id900001.md');
    colocar('estaduais/SP/_falhas.jsonl', 'estaduais/SP/_falhas.jsonl');
    colocar('estaduais/PB/leis-ordinarias/2025/lei-ordinaria-100-2025-id1.md', 'estaduais/PB/leis-ordinarias/2025/lei-ordinaria-100-2025-id1.md');
    commitar('Acrescenta 3 normas estaduais\n\nAutoria: lote sem autoria por norma.');
    mkdirSync(dirname(join(origem, CAMINHO_SP_1880)), { recursive: true });
    git(origem, ['mv', CAMINHO_SP_1880_ANTIGO, CAMINHO_SP_1880]);
    commitar('refactor: move a lei de 1880 para a pasta do ano\n\nCo-Authored-By: Ferramenta <noreply@example.com>');
    indice = abrirIndiceEscrita(join(raiz, 'indice.sqlite'));
  });

  afterAll(() => {
    indice?.fechar();
    rmSync(raiz, { recursive: true, force: true });
  });

  it('clona com filtro de blobs e sparse-checkout, indexa e lê a autoria da base', async () => {
    const relatorio = await sync(['constituicao', 'federal']);
    expect(relatorio).toMatchObject({ modo: 'completo', anterior: null, gravadas: 4, removidas: 0, autorias: 3, normas: 4 });
    expect(git(clone, ['config', 'remote.origin.partialclonefilter']).trim()).toBe('blob:none');
    expect(git(clone, ['sparse-checkout', 'list']).trim().split('\n')).toEqual(['federal']);
    expect(indice.autoriaDe(CAMINHO_CDC)).toMatchObject({ autor: 'Fernando Collor', coautores: ['Fulana de Tal'] });
    expect(indice.porCaminho('estaduais/SP/leis-ordinarias/1990/lei-8078-1990-12-01-id900001.md')).toBeNull();
  });

  it('não muda nada quando a origem não mudou', async () => {
    const relatorio = await sync(['constituicao', 'federal']);
    expect(relatorio).toMatchObject({ modo: 'sem_mudancas', gravadas: 0, removidas: 0, autorias: 0, normas: 4 });
  });

  it('aplica só as mudanças desde o commit indexado', async () => {
    appendFileSync(join(origem, CAMINHO_CDC), '\nTexto acrescentado depois.\n');
    git(origem, ['rm', '-q', CAMINHO_MP]);
    colocar(CAMINHO_NOVA, CAMINHO_CC);
    commitar('Atualiza normas federais');
    const relatorio = await sync(['constituicao', 'federal']);
    expect(relatorio).toMatchObject({ modo: 'incremental', gravadas: 2, removidas: 1, normas: 4 });
    expect(indice.porCaminho(CAMINHO_MP)).toBeNull();
    expect(indice.porCaminho(CAMINHO_NOVA)).not.toBeNull();
  });

  it('indexa uma UF nova do escopo e religa a autoria do arquivo que mudou de pasta', async () => {
    const relatorio = await sync(['constituicao', 'federal', 'estaduais/SP']);
    expect(relatorio).toMatchObject({ modo: 'incremental', gravadas: 2, autorias: 1, religadas: 1, normas: 6 });
    expect(indice.autoriaDe(CAMINHO_SP_1880)?.autor).toBe('Estado de São Paulo');
    expect(indice.arquivosDeFalhas()).toEqual(['estaduais/SP/_falhas.jsonl']);
    expect(indice.porCaminho('estaduais/PB/leis-ordinarias/2025/lei-ordinaria-100-2025-id1.md')).toBeNull();
  });

  it('tira do índice o que saiu do escopo e passa a indexar o corpo quando pedido', async () => {
    const reduzido = await sync(['federal']);
    expect(reduzido).toMatchObject({ removidas: 3, normas: 3 });
    expect(indice.arquivosDeFalhas()).toEqual([]);
    const consulta = montarConsultaFts('probidade', []);
    expect(consulta).not.toBeNull();
    const buscar = (): string[] =>
      indice.buscar({ fts: consulta?.expressao ?? '', filtro: {}, limite: 10, deslocamento: 0 }).map((norma) => norma.caminho);
    expect(buscar()).toEqual([]);
    const comCorpo = await sync(['federal'], ['federal']);
    expect(comCorpo).toMatchObject({ gravadas: 3, corpo: ['federal'] });
    expect(buscar().sort()).toEqual([CAMINHO_CC, CAMINHO_NOVA].sort());
  });

  it('ao reler uma entrada inteira, tira do índice o arquivo que saiu da árvore', async () => {
    git(origem, ['rm', '-q', CAMINHO_NOVA]);
    commitar('Remove uma norma federal');
    // O corpo sai do índice: a entrada federal é relida inteira, sem o diff.
    const relatorio = await sync(['federal']);
    expect(relatorio).toMatchObject({ gravadas: 2, removidas: 1, normas: 2, corpo: [] });
    expect(indice.porCaminho(CAMINHO_NOVA)).toBeNull();
  });

  it('depois de um sync interrompido, o próximo relê o que saiu do índice', async () => {
    const doClone = new LeitorDoClone(clone);
    const interrompido: LeitorArquivos = {
      ler: async (caminho) => {
        if (caminho === 'constituicao.md') throw new Error('sync interrompido');
        return doClone.ler(caminho);
      },
    };
    await expect(sync(['constituicao'], [], interrompido)).rejects.toThrow('sync interrompido');
    expect(indice.contarNormas()).toBe(0);
    const retomado = await sync(['federal']);
    expect(retomado).toMatchObject({ gravadas: 2, normas: 2 });
    expect(indice.porCaminho(CAMINHO_CC)).not.toBeNull();
  });

  it('compara o remoto pela URL gravada no clone, sem aplicar insteadOf', async () => {
    const pasta = join(raiz, 'remoto-insteadof');
    mkdirSync(pasta);
    git(pasta, ['init', '-q']);
    git(pasta, ['remote', 'add', 'origin', 'https://example.com/acervo/leis.git']);
    git(pasta, ['config', 'url.ssh://git@example.com/.insteadOf', 'https://example.com/']);
    expect(git(pasta, ['remote', 'get-url', 'origin']).trim()).toBe('ssh://git@example.com/acervo/leis.git');
    const local = new GitLocal({ binario: 'git', diretorio: pasta, remoto: 'https://example.com/acervo/leis.git', ramo: 'main' });
    expect(await local.remotoAtual()).toBe('https://example.com/acervo/leis.git');
  });

  it('registra o _falhas.jsonl da pasta acima de uma entrada e limita o corpo ao escopo', async () => {
    const relatorio = await sync(['estaduais/SP/leis-ordinarias'], ['estaduais']);
    expect(relatorio).toMatchObject({ escopo: ['estaduais/SP/leis-ordinarias'], corpo: ['estaduais/SP/leis-ordinarias'], normas: 2 });
    expect(indice.arquivosDeFalhas()).toEqual(['estaduais/SP/_falhas.jsonl']);
    expect(indice.porCaminho(CAMINHO_SP_1880)).not.toBeNull();
  });

  it('nunca baixa uma pasta "_" que chega do remoto e traz a pasta nova de normas', async () => {
    const caminhoLc = 'federal/leis-complementares/2006/lcp-123-2006-12-14.md';
    const caminhoFonte = 'federal/_fonte/lote-1/fonte.html';
    colocar('federal/_fonte/lote-1/lei-8078.html', CAMINHO_CDC);
    writeFileSync(join(origem, caminhoFonte), '<html>fonte que nunca entra no clone</html>\n');
    writeFileSync(join(origem, 'federal/_auditoria.json'), '{}\n');
    colocar(caminhoLc, CAMINHO_CC);
    // Uma norma de outra esfera muda no mesmo commit: ela fica fora do escopo deste sync.
    const caminhoDeOutraEsfera = 'estaduais/PB/leis-ordinarias/2025/lei-ordinaria-100-2025-id1.md';
    appendFileSync(join(origem, caminhoDeOutraEsfera), '\nTexto que este clone nunca baixa.\n');
    commitar('Acrescenta as fontes, uma auditoria e uma pasta nova');
    // No clone, a pasta federal ainda está inteira no checkout. O sync busca o commit novo,
    // tira _fonte do checkout pelas árvores dele e só então traz os arquivos.
    const relatorio = await sync(['federal']);
    expect(relatorio).toMatchObject({ escopo: ['federal'], normas: 3 });
    expect(git(clone, ['sparse-checkout', 'list']).trim().split('\n')).toEqual(['federal/leis-complementares', 'federal/leis-ordinarias']);
    expect(existsSync(join(clone, 'federal/_fonte'))).toBe(false);
    // O conteúdo de _fonte e o da norma de outra esfera não foram baixados, nem de passagem
    // (o resumo de mudanças do merge baixaria os dois). O rev-list com --missing não busca o que falta.
    const ausentes = git(clone, ['rev-list', '--objects', '--missing=print', 'HEAD']).split('\n');
    for (const caminho of [caminhoFonte, caminhoDeOutraEsfera]) {
      const blob = git(clone, ['ls-tree', 'HEAD', '--', caminho]).split(/\s+/)[2];
      expect(blob, caminho).toMatch(/^[0-9a-f]{40,64}$/);
      expect(ausentes, caminho).toContain(`?${blob}`);
    }
    // O modo cone traz os arquivos da pasta acima de cada pasta, como os _falhas.jsonl.
    expect(existsSync(join(clone, 'federal/_auditoria.json'))).toBe(true);
    expect(indice.porCaminho(caminhoLc)).not.toBeNull();
    const deNovo = await sync(['federal']);
    expect(deNovo).toMatchObject({ modo: 'sem_mudancas', normas: 3 });
  });

  it('um clone novo já nasce sem as pastas que começam com "_"', async () => {
    const outroClone = join(raiz, 'clone-novo');
    const remoto = `file://${origem}`;
    const outroIndice = abrirIndiceEscrita(join(raiz, 'indice-novo.sqlite'));
    try {
      const relatorio = await sincronizar(
        {
          git: new GitLocal({ binario: 'git', diretorio: outroClone, remoto, ramo: 'main' }),
          gravador: outroIndice,
          leitor: new LeitorDoClone(outroClone),
          relogio: { agora: () => new Date() },
          log: () => undefined,
        },
        { remoto, ramo: 'main', escopo: ['constituicao', 'federal'], corpo: [] },
      );
      expect(relatorio).toMatchObject({ modo: 'completo', normas: 4 });
      expect(existsSync(join(outroClone, 'federal/_fonte'))).toBe(false);
      expect(existsSync(join(outroClone, 'constituicao.md'))).toBe(true);
      // O blob de _fonte não veio no clone parcial. O rev-list com --missing não busca o que falta.
      const blob = git(outroClone, ['ls-tree', 'HEAD', '--', 'federal/_fonte/lote-1/lei-8078.html']).split(/\s+/)[2];
      expect(blob).toMatch(/^[0-9a-f]{40,64}$/);
      expect(git(outroClone, ['rev-list', '--objects', '--missing=print', 'HEAD']).split('\n')).toContain(`?${blob}`);
    } finally {
      outroIndice.fechar();
    }
  });

  it('grava as pendências de integralidade do registro do acervo, só relê o registro quando ele muda e não para quando a leitura falha', async () => {
    const gravarRegistro = (data: string, pendentes: unknown[]): void => gravarNaOrigem(CAMINHO_DO_REGISTRO, { data, criterio: CRITERIO, pendentes });
    // Pendências inventadas para o teste: o registro real não lista as normas das fixtures.
    gravarRegistro('2026-11-01', [
      { path: CAMINHO_CC, sha256_md: 'abc', estado: 'pendencia_de_teste', motivo: 'Pendência inventada para o teste.', evidencia: {} },
      // Uma norma fora do escopo deste sync continua no registro.
      { path: CAMINHO_MG, estado: 'pendencia_de_teste', motivo: 'Outra pendência inventada.' },
      { path: '../fora-do-acervo.md', estado: 'x', motivo: 'y' },
    ]);
    commitar('Acrescenta o registro de pendências de integralidade');
    const relatorio = await sync(['federal']);
    expect(relatorio).toMatchObject({ modo: 'incremental', gravadas: 0, pendencias: 2 });
    expect(indice.pendenciaDe(CAMINHO_CC)).toEqual({
      caminho: CAMINHO_CC,
      estado: 'pendencia_de_teste',
      motivo: 'Pendência inventada para o teste.',
    });
    expect(indice.contarPendencias({ esfera: 'federal' })).toBe(1);
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-11-01', criterio: CRITERIO, total: 2 });
    // O registro fica fora das pastas de normas: o sync lê o objeto do git, sem pôr a pasta scripts no disco.
    expect(existsSync(join(clone, 'scripts'))).toBe(false);

    const semMudancas = await sync(['federal']);
    expect(semMudancas).toMatchObject({ modo: 'sem_mudancas', pendencias: 2 });

    // O registro muda, mas a leitura do objeto falha (sem rede, por exemplo): o sync termina, as
    // pendências do índice ficam como estavam e o sync seguinte lê o registro de novo.
    gravarRegistro('2026-11-05', [{ path: CAMINHO_CC, estado: 'pendencia_de_teste', motivo: 'Pendência inventada para o teste.' }]);
    commitar('Atualiza o registro de pendências');
    const semLeitura = await syncComAvisos((gitDoSync) => {
      gitDoSync.lerObjeto = () => Promise.reject(new Error('git cat-file falhou: sem rede'));
    });
    expect(semLeitura.relatorio).toMatchObject({ modo: 'incremental', pendencias: 2 });
    expect(semLeitura.avisos).toEqual([expect.stringContaining('não foi possível ler o registro de pendências')]);
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-11-01', criterio: CRITERIO, total: 2 });
    const comLeitura = await sync(['federal']);
    expect(comLeitura).toMatchObject({ modo: 'incremental', gravadas: 0, pendencias: 1 });
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-11-05', criterio: CRITERIO, total: 1 });

    // O acervo valida o texto e tira a norma do registro: a pendência sai do índice.
    gravarRegistro('2026-11-07', []);
    commitar('Resolve as pendências de integralidade');
    const depois = await sync(['federal']);
    expect(depois).toMatchObject({ modo: 'incremental', pendencias: 0 });
    expect(indice.pendenciaDe(CAMINHO_CC)).toBeNull();
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-11-07', criterio: CRITERIO, total: 0 });

    // Um registro ilegível não derruba o sync: fica sem pendências.
    gravarNaOrigem(CAMINHO_DO_REGISTRO, 'isto não é JSON');
    commitar('Quebra o registro');
    const quebrado = await syncComAvisos();
    expect(quebrado.relatorio).toMatchObject({ pendencias: 0 });
    expect(quebrado.avisos).toEqual([expect.stringContaining('não tem o formato esperado')]);
    expect(indice.resumoDasPendencias()).toEqual({ data: null, criterio: null, total: 0 });
  });

  it('grava as relações entre normas do escopo, só relê o arquivo que mudou e não para quando a leitura falha', async () => {
    const DAS_LEIS = 'federal/_relacoes/leis-ordinarias/2000.jsonl';
    const DAS_MPS = 'federal/_relacoes/medidas-provisorias/2000.jsonl';
    const CC = 'leis-ordinarias/2002/lei-10406-2002-01-10';
    const CDC = 'leis-ordinarias/1990/lei-8078-1990-09-11';
    // Relações inventadas para o teste.
    gravarNaOrigem(DAS_LEIS, `${JSON.stringify({ norma: CC, altera: { [CDC]: ['Art. 5'] } })}\n`);
    gravarNaOrigem(DAS_MPS, `${JSON.stringify({ norma: 'medidas-provisorias/2001/mpv-2200-2-2001-08-24', menciona: { [CDC]: [] } })}\n`);
    gravarNaOrigem('federal/_relacoes/LEIA-ME.md', 'Não é um arquivo de relações.\n');
    gravarNaOrigem('estaduais/_relacoes/SP.jsonl', `${JSON.stringify({ norma: 'SP/leis-ordinarias/2000/lei-1-2000', revoga: { 'SP/leis-ordinarias/1999/lei-2-1999': [''] } })}\n`);
    commitar('Acrescenta as relações entre normas');
    const recebidas = (): Record<string, number | undefined> => indice.contarRelacoes(CAMINHO_CDC).recebidas;

    // O arquivo das relações não é norma, e o dos estados fica fora do escopo.
    expect(await sync(['federal'])).toMatchObject({ modo: 'incremental', gravadas: 0, relacoes: 2 });
    expect(recebidas()).toEqual({ altera: 1, menciona: 1 });
    expect([...indice.arquivosDeRelacoes().keys()].sort()).toEqual([DAS_LEIS, DAS_MPS]);
    expect(await sync(['federal'])).toMatchObject({ modo: 'sem_mudancas', relacoes: 2 });

    // Só o arquivo que mudou é lido de novo.
    gravarNaOrigem(DAS_LEIS, `${JSON.stringify({ norma: CC, acrescenta: { [CDC]: ['Art. 54-A'] } })}\n`);
    commitar('Atualiza as relações');
    const lidos: string[] = [];
    const comContagem = await syncComAvisos((gitDoSync) => {
      const ler = gitDoSync.lerObjeto.bind(gitDoSync);
      gitDoSync.lerObjeto = (objeto) => {
        lidos.push(objeto);
        return ler(objeto);
      };
    });
    expect(comContagem.avisos).toEqual([]);
    expect(lidos).toEqual([git(origem, ['rev-parse', `HEAD:${DAS_LEIS}`]).trim()]);
    expect(recebidas()).toEqual({ acrescenta: 1, menciona: 1 });

    // A leitura falha: o que está no índice fica, e o sync seguinte tenta de novo.
    gravarNaOrigem(DAS_LEIS, `${JSON.stringify({ norma: CC, revoga: { [CDC]: ['Art. 6'] } })}\n`);
    commitar('Atualiza as relações outra vez');
    const semLeitura = await syncComAvisos((gitDoSync) => {
      gitDoSync.lerObjeto = () => Promise.reject(new Error('git cat-file falhou: sem rede'));
    });
    expect(semLeitura.avisos).toEqual([expect.stringContaining('não foi possível ler um arquivo de relações')]);
    expect(recebidas()).toEqual({ acrescenta: 1, menciona: 1 });
    await sync(['federal']);
    expect(recebidas()).toEqual({ revoga: 1, menciona: 1 });

    // Um arquivo ilegível também não apaga o que o índice tem.
    gravarNaOrigem(DAS_LEIS, '<html>erro</html>\n');
    commitar('Quebra um arquivo de relações');
    const quebrado = await syncComAvisos();
    expect(quebrado.avisos).toEqual([expect.stringContaining('não tem o formato esperado')]);
    expect(recebidas()).toEqual({ revoga: 1, menciona: 1 });

    // Com o estado no escopo, entra o arquivo da UF; fora dele, as relações saem.
    expect(await sync(['federal', 'estaduais/SP'])).toMatchObject({ relacoes: 3 });
    expect(await sync(['constituicao'])).toMatchObject({ relacoes: 0 });
    expect(indice.arquivosDeRelacoes().size).toBe(0);

    git(origem, ['rm', '-rq', 'federal/_relacoes', 'estaduais/_relacoes']);
    commitar('Remove as relações do teste');
    expect(await sync(['federal'])).toMatchObject({ relacoes: 0 });
  });

  it('lista os arquivos de uma árvore com o identificador de cada um, sem baixar o conteúdo', async () => {
    const pasta = 'scripts/arvore-de-teste';
    // Um nome com espaço e acento: com -z, o ls-tree não põe aspas nem escapes no caminho.
    const arquivos = ['b.json', 'a/c d ç.json', 'a/e.txt'];
    arquivos.forEach((arquivo, i) => gravarNaOrigem(`${pasta}/${arquivo}`, { arquivo: i }));
    commitar('Acrescenta uma árvore de teste');
    const objetoNaOrigem = (caminho: string): string => git(origem, ['rev-parse', `HEAD:${caminho}`]).trim();
    const local = new GitLocal({ binario: 'git', diretorio: clone, remoto: `file://${origem}`, ramo: 'main' });
    // Só o fetch: o clone recebe os commits e as árvores, sem o conteúdo dos arquivos.
    const commit = await local.buscar();
    const arvore = await local.objetoDoArquivo(commit, pasta);
    expect(arvore).toBe(objetoNaOrigem(pasta));
    expect(await local.listarArquivos(arvore ?? '')).toEqual([
      { caminho: 'a/c d ç.json', objeto: objetoNaOrigem(`${pasta}/a/c d ç.json`) },
      { caminho: 'a/e.txt', objeto: objetoNaOrigem(`${pasta}/a/e.txt`) },
      { caminho: 'b.json', objeto: objetoNaOrigem(`${pasta}/b.json`) },
    ]);
    // A lista não baixou o conteúdo. O rev-list com --missing não busca o que falta.
    const ausentes = git(clone, ['rev-list', '--objects', '--missing=print', commit]).split('\n');
    for (const arquivo of arquivos) expect(ausentes, arquivo).toContain(`?${objetoNaOrigem(`${pasta}/${arquivo}`)}`);
    // O identificador é validado antes de ir para o git.
    await expect(local.listarArquivos('--output=x')).rejects.toThrow(ErroLeis);
  });

  it('lê o registro de pendências dividido em pastas: junta os arquivos, conta uma vez o caminho repetido e fica com a data mais recente', async () => {
    // O arquivo único continua no commit, com outro conteúdo: a pasta vale mais que ele.
    gravarNaOrigem(CAMINHO_DO_REGISTRO, {
      data: '2026-12-04',
      criterio: 'Critério do arquivo único.',
      pendentes: [{ path: CAMINHO_CC, estado: 'pendencia_de_teste', motivo: 'Pendência do arquivo único.' }],
    });
    // Pendências inventadas para o teste. Na ordem dos caminhos, estaduais/MG.json vem antes de federal/leis-ordinarias.json.
    gravarNaOrigem(`${PASTA_DO_REGISTRO}/estaduais/MG.json`, {
      data: '2026-12-03',
      pendentes: [
        { path: CAMINHO_MG, sha256_md: 'abc', estado: 'pendencia_de_teste', motivo: 'Pendência inventada de MG.', evidencia: {} },
        { path: CAMINHO_CC, estado: 'pendencia_de_teste', motivo: 'Primeira ocorrência do caminho.' },
      ],
    });
    gravarNaOrigem(`${PASTA_DO_REGISTRO}/federal/leis-ordinarias.json`, {
      data: '2026-12-01',
      criterio: CRITERIO,
      pendentes: [
        { path: CAMINHO_CC, estado: 'outro_estado', motivo: 'Segunda ocorrência do caminho.' },
        { path: CAMINHO_CDC, estado: 'pendencia_de_teste', motivo: 'Pendência inventada para o teste.' },
      ],
    });
    // Um arquivo que não termina em .json fica de fora.
    gravarNaOrigem(`${PASTA_DO_REGISTRO}/LEIA-ME.md`, 'Um arquivo por pasta do acervo.\n');
    commitar('Divide o registro de pendências de integralidade em pastas');
    const relatorio = await sync(['federal']);
    expect(relatorio).toMatchObject({ modo: 'incremental', gravadas: 0, pendencias: 3 });
    // Um caminho repetido vale uma vez: fica o primeiro na ordem dos caminhos.
    expect(indice.pendenciaDe(CAMINHO_CC)).toEqual({ caminho: CAMINHO_CC, estado: 'pendencia_de_teste', motivo: 'Primeira ocorrência do caminho.' });
    expect(indice.pendenciaDe(CAMINHO_MG)).toMatchObject({ motivo: 'Pendência inventada de MG.' });
    expect(indice.contarPendencias({ esfera: 'federal' })).toBe(2);
    // A data é a mais recente dos arquivos, e o critério é o primeiro que existe.
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-12-03', criterio: CRITERIO, total: 3 });
    // A pasta também fica fora do checkout.
    expect(existsSync(join(clone, 'scripts'))).toBe(false);
  });

  it('não lê a pasta do registro de novo quando a árvore dela não mudou', async () => {
    // Só o arquivo único muda. Com a pasta no commit, o sync não olha o arquivo único.
    gravarNaOrigem(CAMINHO_DO_REGISTRO, {
      data: '2026-12-04',
      criterio: 'Critério do arquivo único.',
      pendentes: [{ path: CAMINHO_CC, estado: 'pendencia_de_teste', motivo: 'Pendência do arquivo único, atualizada.' }],
    });
    commitar('Atualiza o arquivo único do registro');
    let leituras = 0;
    const { relatorio, avisos } = await syncComAvisos((gitDoSync) => {
      const listar = gitDoSync.listarArquivos.bind(gitDoSync);
      const ler = gitDoSync.lerObjeto.bind(gitDoSync);
      gitDoSync.listarArquivos = (arvore) => {
        leituras += 1;
        return listar(arvore);
      };
      gitDoSync.lerObjeto = (objeto) => {
        leituras += 1;
        return ler(objeto);
      };
    });
    expect(relatorio).toMatchObject({ modo: 'incremental', pendencias: 3 });
    expect(leituras).toBe(0);
    expect(avisos).toEqual([]);
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-12-03', criterio: CRITERIO, total: 3 });
  });

  it('mantém as pendências do índice quando um arquivo da pasta não tem o formato esperado ou não se lê', async () => {
    const anteriores = { data: '2026-12-03', criterio: CRITERIO, total: 3 };
    // O arquivo de MG muda, mas o federal quebra: nada do registro novo entra no índice.
    gravarNaOrigem(`${PASTA_DO_REGISTRO}/estaduais/MG.json`, { data: '2026-12-05', criterio: CRITERIO, pendentes: [] });
    gravarNaOrigem(`${PASTA_DO_REGISTRO}/federal/leis-ordinarias.json`, { data: '2026-12-05' });
    commitar('Quebra um arquivo do registro de pendências');
    // O identificador da pasta não é gravado: o sync seguinte lê a pasta de novo e avisa de novo.
    for (const modo of ['incremental', 'sem_mudancas']) {
      const quebrado = await syncComAvisos();
      expect(quebrado.relatorio).toMatchObject({ modo, pendencias: 3 });
      expect(quebrado.avisos).toEqual([expect.stringContaining('não tem o formato esperado')]);
      expect(quebrado.dados).toEqual([{ arquivo: `${PASTA_DO_REGISTRO}/federal/leis-ordinarias.json` }]);
      expect(indice.resumoDasPendencias()).toEqual(anteriores);
      expect(indice.pendenciaDe(CAMINHO_MG)).not.toBeNull();
    }

    // O arquivo volta ao formato esperado, mas a leitura de um objeto falha (sem rede, por exemplo).
    gravarNaOrigem(`${PASTA_DO_REGISTRO}/federal/leis-ordinarias.json`, {
      data: '2026-12-05',
      pendentes: [{ path: CAMINHO_CC, estado: 'pendencia_de_teste', motivo: 'Pendência inventada para o teste.' }],
    });
    commitar('Conserta o arquivo do registro de pendências');
    const semLeitura = await syncComAvisos((gitDoSync) => {
      gitDoSync.lerObjeto = () => Promise.reject(new Error('git cat-file falhou: sem rede'));
    });
    expect(semLeitura.relatorio).toMatchObject({ modo: 'incremental', pendencias: 3 });
    expect(semLeitura.avisos).toEqual([expect.stringContaining('não foi possível ler o registro de pendências')]);
    expect(semLeitura.dados).toEqual([{ arquivo: `${PASTA_DO_REGISTRO}/estaduais/MG.json`, erro: 'git cat-file falhou: sem rede' }]);
    expect(indice.resumoDasPendencias()).toEqual(anteriores);

    // Com a leitura de volta, o sync lê a pasta inteira, no mesmo commit.
    const comLeitura = await sync(['federal']);
    expect(comLeitura).toMatchObject({ modo: 'incremental', gravadas: 0, pendencias: 1 });
    expect(indice.pendenciaDe(CAMINHO_MG)).toBeNull();
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-12-05', criterio: CRITERIO, total: 1 });
  });

  it('volta ao arquivo único quando o commit não tem a pasta do registro', async () => {
    git(origem, ['rm', '-r', '-q', PASTA_DO_REGISTRO]);
    commitar('Volta ao registro de pendências em um arquivo só');
    const relatorio = await sync(['federal']);
    expect(relatorio).toMatchObject({ modo: 'incremental', pendencias: 1 });
    expect(indice.pendenciaDe(CAMINHO_CC)).toMatchObject({ motivo: 'Pendência do arquivo único, atualizada.' });
    expect(indice.resumoDasPendencias()).toEqual({ data: '2026-12-04', criterio: 'Critério do arquivo único.', total: 1 });

    // Sem a pasta e sem o arquivo, as pendências saem do índice, com um aviso.
    git(origem, ['rm', '-q', CAMINHO_DO_REGISTRO]);
    commitar('Remove o registro de pendências');
    const semRegistro = await syncComAvisos();
    expect(semRegistro.relatorio).toMatchObject({ modo: 'incremental', pendencias: 0 });
    expect(semRegistro.avisos).toEqual([expect.stringContaining('o commit não tem o registro de pendências')]);
    expect(indice.resumoDasPendencias()).toEqual({ data: null, criterio: null, total: 0 });
    // O sync seguinte não avisa de novo.
    const deNovo = await syncComAvisos();
    expect(deNovo.relatorio).toMatchObject({ modo: 'sem_mudancas', pendencias: 0 });
    expect(deNovo.avisos).toEqual([]);
  });
});
