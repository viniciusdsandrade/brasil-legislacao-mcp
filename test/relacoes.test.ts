import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AcervoLocal } from '../src/adaptadores/acervo-local.js';
import { RipgrepLocal } from '../src/adaptadores/ripgrep.js';
import { abrirIndiceEscrita, type IndiceSqlite } from '../src/adaptadores/sqlite/indice.js';
import { registroDaNorma } from '../src/core/indexacao.js';
import {
  alcanceDoAto,
  arquivoDeRelacoesNoEscopo,
  dataDoCaminho,
  dispositivoDoArtigo,
  dispositivoPorExtenso,
  esferasDeRelacoesNoEscopo,
  lerArquivoDeRelacoes,
  lerRelacoesDaNorma,
  quemRevogou,
} from '../src/core/relacoes.js';
import { ServicoLeis } from '../src/core/servico.js';
import { VERSAO_ESQUEMA } from '../src/core/sincronizacao.js';
import type { AtoDaRelacao, Norma, NormaRelacionada } from '../src/core/tipos.js';

type Objeto = Record<string, unknown>;

function objeto(valor: unknown): Objeto {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw new Error('não é objeto');
  return valor as Objeto;
}

function lista(valor: unknown): Objeto[] {
  if (!Array.isArray(valor)) throw new Error('não é lista');
  return valor.map(objeto);
}

function textos(valor: unknown): string[] {
  if (!Array.isArray(valor)) throw new Error('não é lista');
  return valor.map((item) => String(item));
}

describe('dispositivos das relações por extenso', () => {
  it.each([
    ['Art. 1, caput, Inciso 5', 'art. 1º, V'],
    ['Art. 13, caput', 'art. 13, caput'],
    ['Art. 5, § 1', 'art. 5º, § 1º'],
    ['Art. 477, § 6, Alínea a', 'art. 477, § 6º, a'],
    ['Art. 1.026-A', 'art. 1.026-A'],
    ['Art. 1026', 'art. 1.026'],
    ['Art. 8, Parágrafo Único', 'art. 8º, parágrafo único'],
    ['Inciso IX do Caput do Art. 7º', 'art. 7º, IX'],
    ['§ 6º do Art. 206 na Alteração 1 no Caput do Art. 1º', 'art. 206, § 6º'],
    // O artigo citado depois de um anexo é o do anexo.
    ['Anexo 1 Art. 84, caput, Inciso 5', 'Anexo I, art. 84, V'],
    ['Anexo 2', 'Anexo II'],
    // De 200 em diante, o número é da base, e não da norma.
    ['Anexo 201', 'Anexo 201'],
    ['CAPÍTULO II', 'Capítulo II'],
  ])('%s vira %s', (bruto, esperado) => {
    expect(dispositivoPorExtenso(bruto)).toBe(esperado);
  });

  it('reconhece o artigo de um dispositivo sem confundir números parecidos', () => {
    expect(dispositivoDoArtigo('art. 5º, § 1º', '5')).toBe(true);
    expect(dispositivoDoArtigo('art. 5º', '5')).toBe(true);
    expect(dispositivoDoArtigo('art. 1.026-A, II', '1026-A')).toBe(true);
    expect(dispositivoDoArtigo('Anexo I, art. 84, V', '84')).toBe(true);
    expect(dispositivoDoArtigo('art. 5º-A', '5')).toBe(false);
    expect(dispositivoDoArtigo('art. 50', '5')).toBe(false);
    expect(dispositivoDoArtigo('Anexo II', '2')).toBe(false);
  });
});

describe('arquivos de relações do acervo', () => {
  it('lê as linhas, monta os caminhos e separa a norma inteira dos dispositivos', () => {
    const linha = {
      norma: 'leis-ordinarias/2020/lei-13974-2020-01-07',
      revoga: { 'leis-ordinarias/1998/lei-9613-1998-03-03': ['Art. 13, caput'] },
      altera: { 'leis-ordinarias/1998/lei-9613-1998-03-03': [], 'leis-ordinarias/1990/lei-8112-1990-12-11': ['', 'Art. 5'] },
      assuntos: ['Crédito Suplementar'],
      sem_vigor: true,
      campo_novo: 1,
    };
    expect(lerArquivoDeRelacoes(`${JSON.stringify(linha)}\n\n`, 'federal')).toEqual([
      {
        caminho: 'federal/leis-ordinarias/2020/lei-13974-2020-01-07.md',
        assuntos: ['Crédito Suplementar'],
        semVigor: true,
        alvos: [
          {
            caminho: 'federal/leis-ordinarias/1998/lei-9613-1998-03-03.md',
            atos: [
              { tipo: 'revoga', inteira: false, dispositivos: ['art. 13, caput'] },
              { tipo: 'altera', inteira: true, dispositivos: [] },
            ],
          },
          {
            caminho: 'federal/leis-ordinarias/1990/lei-8112-1990-12-11.md',
            atos: [{ tipo: 'altera', inteira: true, dispositivos: ['art. 5º'] }],
          },
        ],
      },
    ]);
  });

  it('ignora a linha ruim, o caminho fora do acervo e a norma que cita a si mesma', () => {
    const boa = { norma: 'RR/leis-ordinarias/2000/lei-1-2000', altera: { '../../etc/passwd': [], 'RR/leis-ordinarias/2000/lei-1-2000': [] } };
    expect(lerArquivoDeRelacoes(`não é JSON\n[]\n{"norma": 5}\n${JSON.stringify(boa)}`, 'estaduais')).toEqual([
      { caminho: 'estaduais/RR/leis-ordinarias/2000/lei-1-2000.md', assuntos: [], semVigor: false, alvos: [] },
    ]);
  });

  it('devolve null quando nenhuma linha se lê, e lista vazia para o arquivo vazio', () => {
    expect(lerArquivoDeRelacoes('<html>\n</html>\n', 'federal')).toBeNull();
    expect(lerArquivoDeRelacoes('\n', 'federal')).toEqual([]);
  });

  it('escolhe os arquivos do escopo: todos os federais e só as UF pedidas', () => {
    expect(esferasDeRelacoesNoEscopo(['constituicao', 'federal/decretos'])).toEqual(['federal']);
    expect(esferasDeRelacoesNoEscopo(['estaduais/SP', 'municipais'])).toEqual(['estaduais']);
    expect(esferasDeRelacoesNoEscopo(['jurisprudencia'])).toEqual([]);
    expect(arquivoDeRelacoesNoEscopo('federal', 'decretos/1990.jsonl', ['federal/leis-ordinarias'])).toBe(true);
    expect(arquivoDeRelacoesNoEscopo('estaduais', 'SP.jsonl', ['estaduais/SP/leis-ordinarias'])).toBe(true);
    expect(arquivoDeRelacoesNoEscopo('estaduais', 'RJ.jsonl', ['estaduais/SP'])).toBe(false);
    expect(arquivoDeRelacoesNoEscopo('estaduais', 'RJ.jsonl', ['estaduais'])).toBe(true);
    expect(arquivoDeRelacoesNoEscopo('federal', 'LEIA-ME.md', ['federal'])).toBe(false);
  });

  it('tira a data do nome do arquivo ou, sem ela, o ano da pasta', () => {
    expect(dataDoCaminho('federal/leis-ordinarias/2020/lei-13974-2020-01-07.md')).toBe('2020-01-07');
    expect(dataDoCaminho('estaduais/RR/leis-ordinarias/2000/lei-1-2000-id5.md')).toBe('2000');
    expect(dataDoCaminho('estaduais/PE/decretos-lei/sem-ano/dl-207.md')).toBeNull();
  });
});

function ato(tipo: AtoDaRelacao['tipo'], dispositivos: string[] = []): AtoDaRelacao {
  return { tipo, inteira: dispositivos.length === 0, dispositivos };
}

function relacionada(caminho: string, data: string, atos: AtoDaRelacao[]): NormaRelacionada {
  return { caminho, titulo: `Norma de ${data}`, data, semVigor: false, noIndice: true, atos };
}

function norma(extra: Partial<Norma> = {}): Norma {
  const registro = registroDaNorma(
    'federal/leis-ordinarias/2000/lei-1-2000-01-01.md',
    '---\ntitulo: "Lei nº 1"\nversao_texto: "compilada (texto vigente)"\nbaixado_em: 2026-10-13\n---\n**Art. 1º** Texto da lei.\n',
    false,
  );
  if (registro === null) throw new Error('fixture inválida');
  return { ...registro, ...extra };
}

describe('o que as relações querem dizer', () => {
  it('a revogação sem dispositivo só é da norma inteira quando a norma está sem vigor ou é de estado', () => {
    const federal = 'federal/leis-ordinarias/2000/lei-1-2000-01-01.md';
    expect(alcanceDoAto(ato('revoga'), { caminho: federal, semVigor: true })).toBe('norma_inteira');
    expect(alcanceDoAto(ato('revoga'), { caminho: federal, semVigor: false })).toBe('nao_informado');
    expect(alcanceDoAto(ato('revoga'), { caminho: 'estaduais/RR/leis-ordinarias/2000/lei-1.md', semVigor: false })).toBe('norma_inteira');
    expect(alcanceDoAto(ato('revoga', ['art. 5º']), { caminho: federal, semVigor: true })).toBe('dispositivos');
    expect(alcanceDoAto(ato('altera'), { caminho: federal, semVigor: true })).toBe('nao_informado');
  });

  it('quem revogou é a primeira norma definitiva; só com medidas provisórias, a última delas', () => {
    const mp = (data: string): NormaRelacionada => relacionada(`federal/medidas-provisorias/2001/mpv-${data}.md`, data, [ato('revoga')]);
    const lei = (data: string): NormaRelacionada => relacionada(`federal/leis-ordinarias/2001/lei-${data}.md`, data, [ato('revoga')]);
    const alvo = norma({ semVigor: true });
    expect(quemRevogou(alvo, [lei('2003-01-01'), lei('2002-01-01'), mp('2001-02-01'), mp('2001-01-01')])?.data).toBe('2002-01-01');
    expect(quemRevogou(alvo, [mp('2001-02-01'), mp('2001-01-01')])?.data).toBe('2001-02-01');
    // A norma segue em vigor na base: não se sabe que parte a outra revogou.
    expect(quemRevogou(norma(), [lei('2002-01-01')])).toBeNull();
    expect(quemRevogou(alvo, [])).toBeNull();
  });

  it('num texto compilado, só avisa a mudança mais nova do que a cópia', () => {
    const antiga = relacionada('federal/leis-ordinarias/2020/lei-2-2020-01-01.md', '2020-01-01', [ato('altera', ['art. 1º'])]);
    const nova = relacionada('federal/leis-ordinarias/2026/lei-3-2026-11-01.md', '2026-11-01', [ato('altera')]);
    expect(lerRelacoesDaNorma(norma(), [antiga], null)).toEqual({ vigencia: [], mudancas: null, foraDoTexto: [] });
    const leitura = lerRelacoesDaNorma(norma(), [nova, antiga], null);
    expect(leitura.foraDoTexto).toEqual([nova]);
    expect(leitura.mudancas).toBe(
      'Há mudança mais nova do que este texto, copiado da fonte em 2026-10-13: Norma de 2026-11-01 (federal/leis-ordinarias/2026/lei-3-2026-11-01.md) mudou esta norma.',
    );
    // O acervo conferiu o texto no Planalto depois da mudança: o aviso fica mais brando.
    expect(lerRelacoesDaNorma(norma(), [nova], '2026-12-01').mudancas).toMatch(/^Pode ter havido mudança: .* conferida em 2026-12-01/);
    expect(lerRelacoesDaNorma(norma(), [nova], '2026-10-20').mudancas).toMatch(/^Há mudança mais nova/);
  });

  it('num texto original, avisa todas as mudanças; numa versão incerta, diz que elas podem faltar', () => {
    const altera = relacionada('federal/leis-ordinarias/2020/lei-2-2020-01-01.md', '2020-01-01', [ato('altera', ['art. 1º'])]);
    const outra = relacionada('federal/leis-ordinarias/2010/lei-3-2010-01-01.md', '2010-01-01', [ato('acrescenta', ['art. 2º'])]);
    const menciona = relacionada('federal/leis-ordinarias/2021/lei-4-2021-01-01.md', '2021-01-01', [ato('menciona'), ato('regulamenta')]);
    const original = lerRelacoesDaNorma(norma({ versaoTexto: 'original' }), [menciona, altera, outra], null);
    expect(original.foraDoTexto).toEqual([altera, outra]);
    expect(original.mudancas).toMatch(/^O texto é o da publicação, sem as mudanças posteriores: 2 normas mudaram esta norma; a mais recente é Norma de 2020-01-01/);
    expect(lerRelacoesDaNorma(norma({ versaoTexto: null }), [altera], null).mudancas).toMatch(/^O texto pode não trazer as mudanças posteriores/);
  });
});

// Um acervo pequeno com normas inventadas para o teste e as relações entre elas.
const LEI = 'federal/leis-ordinarias/2000/lei-100-2000-01-01.md';
const REVOGADA = 'federal/leis-ordinarias/1990/lei-50-1990-01-01.md';
const MP = 'federal/medidas-provisorias/1999/mpv-10-1999-12-01.md';
const DE_ESTADO = 'estaduais/RR/leis-ordinarias/2001/lei-7-2001-id7.md';
const FORA_DO_INDICE = 'federal/decretos/2010/dec-900-2010-05-05.md';
const MUNICIPAL = 'municipais/SP/campinas/leis-ordinarias/1990/lei-1-1990.md';

function arquivo(campos: Record<string, string>, corpo: string): string {
  return `---\n${Object.entries(campos)
    .map(([campo, valor]) => `${campo}: ${valor}`)
    .join('\n')}\n---\n# ${campos['titulo']?.replace(/"/g, '') ?? ''}\n\n${corpo}\n`;
}

const ARQUIVOS: Record<string, string> = {
  [LEI]: arquivo(
    { titulo: '"Lei nº 100 de 01/01/2000"', tipo: '"Lei Ordinária"', numero: '"100"', data: '2000-01-01', versao_texto: '"original"', baixado_em: '2026-10-13' },
    '**Art. 1º** Primeiro artigo.\n\n**Art. 2º** Segundo artigo.\n\n**Art. 3º** Terceiro artigo.',
  ),
  [REVOGADA]: arquivo(
    { titulo: '"Lei nº 50 de 01/01/1990"', tipo: '"Lei Ordinária"', numero: '"50"', data: '1990-01-01', revogada: 'true', versao_texto: '"compilada (texto vigente)"', baixado_em: '2026-10-13' },
    '**Art. 1º** Texto da lei revogada.',
  ),
  [MP]: arquivo(
    { titulo: '"Medida Provisória nº 10 de 01/12/1999"', tipo: '"Medida Provisória"', numero: '"10"', data: '1999-12-01', versao_texto: '"original"' },
    '**Art. 1º** Texto da medida provisória.',
  ),
  [DE_ESTADO]: arquivo(
    { titulo: '"Lei nº 7 de 2001"', uf: '"RR"', tipo: '"Lei Ordinária"', numero: '"7"', data: '2001-03-03', versao_texto: '"original"' },
    '**Art. 1º** Texto da lei de estado.',
  ),
  [MUNICIPAL]: arquivo({ titulo: '"Lei nº 1 de 1990"', uf: '"SP"', tipo: '"Lei Ordinária"', numero: '"1"', data: '1990-01-01' }, '**Art. 1º** Texto municipal.'),
};

const FEDERAIS = [
  { norma: 'leis-ordinarias/2000/lei-100-2000-01-01', revoga: { 'leis-ordinarias/1990/lei-50-1990-01-01': [] }, converte: { 'medidas-provisorias/1999/mpv-10-1999-12-01': [] }, assuntos: ['Trânsito'] },
  { norma: 'decretos/2010/dec-900-2010-05-05', altera: { 'leis-ordinarias/2000/lei-100-2000-01-01': ['Art. 2, § 1', 'Art. 3'] }, regulamenta: { 'leis-ordinarias/2000/lei-100-2000-01-01': [] }, sem_vigor: true },
];
const DE_RR = [{ norma: 'RR/leis-ordinarias/2005/lei-9-2005-id9', revoga: { 'RR/leis-ordinarias/2001/lei-7-2001-id7': [''] } }];

function jsonl(linhas: readonly unknown[]): string {
  return linhas.map((linha) => JSON.stringify(linha)).join('\n');
}

describe('relações no índice e nas ferramentas', () => {
  let pasta: string;
  let indice: IndiceSqlite;
  let servico: ServicoLeis;

  const gravar = (caminho: string, linhas: readonly unknown[], esfera: 'federal' | 'estaduais', objetoGit = 'a'.repeat(40)): void => {
    indice.gravarRelacoes(caminho, objetoGit, lerArquivoDeRelacoes(jsonl(linhas), esfera) ?? []);
    indice.podarRelacoes();
  };

  beforeAll(() => {
    pasta = mkdtempSync(join(tmpdir(), 'leis-mcp-relacoes-'));
    for (const [caminho, conteudo] of Object.entries(ARQUIVOS)) {
      mkdirSync(dirname(join(pasta, 'acervo', caminho)), { recursive: true });
      writeFileSync(join(pasta, 'acervo', caminho), conteudo);
    }
    indice = abrirIndiceEscrita(join(pasta, 'indice.sqlite'));
    indice.gravarNormas(
      Object.entries(ARQUIVOS).map(([caminho, conteudo]) => {
        const registro = registroDaNorma(caminho, conteudo, false);
        if (registro === null) throw new Error(`fixture inválida: ${caminho}`);
        return registro;
      }),
    );
    indice.gravarMeta({
      versao_esquema: String(VERSAO_ESQUEMA),
      commit: 'a'.repeat(40),
      sincronizado_em: '2026-12-24T12:00:00.000Z',
      escopo: JSON.stringify(['estaduais', 'federal', 'municipais']),
      corpo: '[]',
      remoto: 'file:///fixtures',
      ramo: 'main',
    });
    const acervo = join(pasta, 'acervo');
    servico = new ServicoLeis({ indice: () => indice, acervo: new AcervoLocal(acervo), buscaTextual: new RipgrepLocal({ binario: 'rg', raiz: acervo }) });
  });

  afterAll(() => {
    indice?.fechar();
    rmSync(pasta, { recursive: true, force: true });
  });

  it('sem relações no índice, leis_relacoes manda rodar o sync', async () => {
    const resposta = await servico.relacoes({ referencia: LEI });
    expect(resposta).toMatchObject({ total: 0, itens: [], cursor: null });
    expect(resposta['mensagem']).toContain('Rode o comando sync');
  });

  it('grava as relações nos dois sentidos, também com normas fora do índice', () => {
    gravar('federal/_relacoes/leis-ordinarias/2000.jsonl', FEDERAIS, 'federal');
    gravar('estaduais/_relacoes/RR.jsonl', DE_RR, 'estaduais');
    expect(indice.contarNormasComRelacoes()).toBe(3);
    expect(indice.contarRelacoes(LEI)).toEqual({ recebidas: { altera: 1, regulamenta: 1 }, feitas: { revoga: 1, converte: 1 } });
    expect(indice.assuntosDe(LEI)).toEqual(['Trânsito']);
    expect(indice.assuntosDe(MP)).toEqual([]);
    expect(indice.relacoesDe({ caminho: LEI, sentido: 'recebidas', tipos: [], limite: 10, deslocamento: 0 })).toEqual([
      {
        caminho: FORA_DO_INDICE,
        titulo: null,
        data: '2010-05-05',
        semVigor: true,
        noIndice: false,
        atos: [
          { tipo: 'altera', inteira: false, dispositivos: ['art. 2º, § 1º', 'art. 3º'] },
          { tipo: 'regulamenta', inteira: true, dispositivos: [] },
        ],
      },
    ]);
    expect(indice.contarRelacionadas({ caminho: LEI, sentido: 'feitas', tipos: ['revoga'] })).toBe(1);
    expect(indice.contarRelacionadas({ caminho: LEI, sentido: 'feitas', tipos: ['menciona'] })).toBe(0);
  });

  it('leis_relacoes lista as normas da mais recente para a mais antiga, com cursor, filtro e a nota da fonte', async () => {
    const recebidas = await servico.relacoes({ referencia: 'Lei 100/2000' });
    expect(recebidas).toMatchObject({
      sentido: 'recebidas',
      total: 1,
      assuntos: ['Trânsito'],
      itens: [{ caminho: FORA_DO_INDICE, titulo: null, sem_vigor: true, fora_do_indice: true, relacoes: { altera: ['art. 2º, § 1º', 'art. 3º'], regulamenta: [] } }],
    });
    expect(textos(recebidas['avisos'])).toContainEqual(expect.stringContaining('base de normas do Senado'));

    const primeira = await servico.relacoes({ referencia: LEI, sentido: 'feitas', limite: 1 });
    expect(primeira['total']).toBe(2);
    expect(lista(primeira['itens'])[0]).toMatchObject({ caminho: MP, relacoes: { converte: [] } });
    const segunda = await servico.relacoes({ referencia: LEI, sentido: 'feitas', limite: 1, cursor: String(primeira['cursor']) });
    // A lei revogada está sem vigor: a revogação é da norma inteira.
    expect(lista(segunda['itens'])[0]).toMatchObject({ caminho: REVOGADA, relacoes: { revoga: ['norma inteira'] }, sem_vigor: true });
    expect(segunda['cursor']).toBeNull();
    await expect(servico.relacoes({ referencia: LEI, sentido: 'recebidas', cursor: String(primeira['cursor']) })).rejects.toThrow();

    const soRegulamenta = await servico.relacoes({ referencia: LEI, relacao: 'regulamenta' });
    expect(objeto(lista(soRegulamenta['itens'])[0])['relacoes']).toEqual({ regulamenta: [] });
  });

  it('leis_relacoes filtra pelo artigo do parâmetro ou da citação', async () => {
    const porParametro = await servico.relacoes({ referencia: LEI, artigo: '3º' });
    expect(porParametro).toMatchObject({ artigo: 'art. 3º', total: 1, itens: [{ relacoes: { altera: ['art. 3º'] } }] });
    const porCitacao = await servico.relacoes({ referencia: 'Lei 100/2000, art. 2º' });
    expect(porCitacao).toMatchObject({ artigo: 'art. 2º', total: 1, itens: [{ relacoes: { altera: ['art. 2º, § 1º'] } }] });
    const nenhum = await servico.relacoes({ referencia: LEI, artigo: '1' });
    expect(nenhum).toMatchObject({ total: 0, itens: [] });
    expect(nenhum['mensagem']).toContain('Isso não prova que ela não existe');
  });

  it('leis_relacoes recusa a esfera sem relações e os valores que não conhece', async () => {
    await expect(servico.relacoes({ referencia: MUNICIPAL })).rejects.toThrow('só registra relações de normas federais e estaduais');
    await expect(servico.relacoes({ referencia: LEI, relacao: 'apaga' })).rejects.toThrow('Valor inválido para relacao');
    await expect(servico.relacoes({ referencia: LEI, sentido: 'todas' })).rejects.toThrow('Valor inválido para sentido');
    await expect(servico.relacoes({})).rejects.toThrow('Informe a referencia');
  });

  it('leis_obter avisa quem revogou, a conversão em lei e a revogação que a fonte não mostra', async () => {
    const revogada = await servico.obter({ referencia: REVOGADA });
    expect(textos(revogada['avisos'])).toContain(`Quem revogou esta norma: Lei nº 100 de 01/01/2000 (${LEI}).`);
    const convertida = await servico.obter({ referencia: MP });
    expect(textos(convertida['avisos'])).toContain(`Esta medida provisória foi convertida em lei: Lei nº 100 de 01/01/2000 (${LEI}).`);
    const deEstado = await servico.obter({ referencia: DE_ESTADO });
    expect(textos(deEstado['avisos'])).toContainEqual(
      expect.stringMatching(/^Outra norma diz que revogou esta: estaduais\/RR\/leis-ordinarias\/2005\/lei-9-2005-id9\.md \(fora do índice local\)\. A fonte deste texto não mostra a revogação\./),
    );
  });

  it('leis_obter resume as relações e, com artigo, diz se as mudanças o citam', async () => {
    const inteira = await servico.obter({ referencia: LEI });
    expect(inteira['relacoes']).toEqual({ recebidas: { altera: 1, regulamenta: 1 }, feitas: { revoga: 1, converte: 1 }, assuntos: ['Trânsito'] });
    expect(textos(inteira['avisos'])).toContainEqual(expect.stringContaining('O texto é o da publicação, sem as mudanças posteriores'));

    const mudado = await servico.obter({ referencia: LEI, artigo: '2' });
    expect(lista(objeto(mudado['dispositivo'])['mudancas_do_artigo'])).toEqual([
      { caminho: FORA_DO_INDICE, titulo: null, data: '2010-05-05', relacoes: { altera: ['art. 2º, § 1º'] }, sem_vigor: true, fora_do_indice: true },
    ]);
    expect(textos(mudado['avisos'])).toContainEqual(expect.stringContaining('citam o art. 2º: a redação acima pode não ser a atual'));

    const igual = await servico.obter({ referencia: LEI, artigo: '1' });
    expect(objeto(igual['dispositivo'])).not.toHaveProperty('mudancas_do_artigo');
    expect(textos(igual['avisos'])).toContainEqual('Nenhuma dessas mudanças cita o art. 1º, mas a base nem sempre diz o dispositivo.');

    // Uma esfera sem relações não leva o campo nem os avisos.
    const municipal = await servico.obter({ referencia: MUNICIPAL });
    expect(municipal).not.toHaveProperty('relacoes');
  });

  it('a resposta com muitas mudanças cabe no orçamento de tokens', async () => {
    const longa = 'federal/leis-ordinarias/2001/lei-200-2001-01-01.md';
    const conteudo = arquivo(
      { titulo: '"Lei nº 200 de 01/01/2001"', tipo: '"Lei Ordinária"', numero: '"200"', data: '2001-01-01', versao_texto: '"original"' },
      `**Art. 1º** ${'Palavra do artigo. '.repeat(900)}`,
    );
    const acervo = join(pasta, 'acervo-longo');
    mkdirSync(dirname(join(acervo, longa)), { recursive: true });
    writeFileSync(join(acervo, longa), conteudo);
    const registro = registroDaNorma(longa, conteudo, false);
    if (registro === null) throw new Error('fixture inválida');
    indice.gravarNormas([registro]);
    const dispositivos = Array.from({ length: 20 }, (_, i) => `Art. 1, § ${i + 1}, Inciso ${i + 1}`);
    const muitas = Array.from({ length: 8 }, (_, i) => ({
      norma: `decretos/2011/dec-${i + 1}-2011-01-0${i + 1}`,
      altera: { 'leis-ordinarias/2001/lei-200-2001-01-01': dispositivos },
    }));
    gravar('federal/_relacoes/decretos/2010.jsonl', muitas, 'federal', 'c'.repeat(40));
    const orcamentoTokens = 2_000;
    const curto = new ServicoLeis({
      indice: () => indice,
      acervo: new AcervoLocal(acervo),
      buscaTextual: new RipgrepLocal({ binario: 'rg', raiz: acervo }),
      orcamentoTokens,
    });
    const resposta = await curto.obter({ referencia: longa, artigo: '1' });
    const dispositivo = objeto(resposta['dispositivo']);
    // Só as cinco mudanças mais recentes, com até doze dispositivos cada uma.
    expect(lista(dispositivo['mudancas_do_artigo'])).toHaveLength(5);
    expect(dispositivo['mudancas_total']).toBe(8);
    expect(objeto(lista(dispositivo['mudancas_do_artigo'])[0])).toMatchObject({ data: '2011-01-08', relacoes: { altera: expect.arrayContaining(['e mais 8']) } });
    expect(objeto(resposta['pagina'])['truncado']).toBe(true);
    expect(JSON.stringify(resposta).length).toBeLessThanOrEqual(orcamentoTokens * 4);
    indice.removerRelacoes('federal/_relacoes/decretos/2010.jsonl');
    indice.podarRelacoes();
  });

  it('leis_cobertura diz quantas normas do índice têm relações', async () => {
    const cobertura = await servico.cobertura({ esfera: 'federal' });
    expect(objeto(cobertura['indice'])['normas_com_relacoes']).toBe(3);
  });

  it('regravar um arquivo troca as relações dele, e remover apaga também as normas que só ele citava', () => {
    gravar('federal/_relacoes/leis-ordinarias/2000.jsonl', FEDERAIS.slice(0, 1), 'federal', 'b'.repeat(40));
    expect(indice.arquivosDeRelacoes().get('federal/_relacoes/leis-ordinarias/2000.jsonl')).toBe('b'.repeat(40));
    expect(indice.contarRelacoes(LEI).recebidas).toEqual({});
    expect(indice.contarRelacoes(REVOGADA).recebidas).toEqual({ revoga: 1 });
    indice.removerRelacoes('federal/_relacoes/leis-ordinarias/2000.jsonl');
    indice.podarRelacoes();
    expect(indice.contarRelacoes(REVOGADA).recebidas).toEqual({});
    expect(indice.assuntosDe(LEI)).toEqual([]);
    // As relações do outro arquivo continuam.
    expect(indice.contarRelacoes(DE_ESTADO).recebidas).toEqual({ revoga: 1 });
    indice.limpar();
    expect(indice.contarNormasComRelacoes()).toBe(0);
    expect(indice.arquivosDeRelacoes().size).toBe(0);
  });
});
