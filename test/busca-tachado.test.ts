import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AcervoLocal } from '../src/adaptadores/acervo-local.js';
import { RipgrepLocal } from '../src/adaptadores/ripgrep.js';
import { abrirIndiceEscrita, type IndiceSqlite } from '../src/adaptadores/sqlite/indice.js';
import { padroesDaBusca } from '../src/core/consulta-fts.js';
import { registroDaNorma } from '../src/core/indexacao.js';
import type { Acervo, BuscaTextual } from '../src/core/portas.js';
import { ServicoLeis } from '../src/core/servico.js';
import { VERSAO_ESQUEMA } from '../src/core/sincronizacao.js';
import { ocorrenciaSemTachado } from '../src/core/tachado.js';
import { CAMINHO_CDC, PASTA_FIXTURES, criarIndiceDasFixtures, lerFixture, servicoDasFixtures, temRipgrep, type IndiceDeTeste } from './apoio.js';

type Objeto = Record<string, unknown>;

function objeto(valor: unknown): Objeto {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw new Error('não é objeto');
  return valor as Objeto;
}

function lista(valor: unknown): Objeto[] {
  if (!Array.isArray(valor)) throw new Error('não é lista');
  return valor.map(objeto);
}

function caminhos(resposta: Objeto): string[] {
  return lista(resposta['itens']).map((item) => String(item['caminho']));
}

/** Os padrões da busca, compilados como o serviço compila. */
function padroes(texto: string): RegExp[] {
  return padroesDaBusca(texto).map((padrao) => new RegExp(padrao, 'iu'));
}

// Arquivos do acervo de 2026-12-06, inteiros.
/** A redação antiga do art. 2º está tachada (linha 34) e a nova vem depois (linha 36). */
const SC_JOGOS = 'estaduais/SC/leis-ordinarias/2006/lei-13846-2006-id15651.md';
/** A ementa do cabeçalho guarda a redação antiga, que no corpo está tachada (linhas 21 e 28). */
const GO_IDOSOS = 'estaduais/GO/leis-ordinarias/2014/lei-18482-2014-id90705.md';
/** A redação antiga do art. 1º está tachada (linha 26). */
const GO_TITULO = 'estaduais/GO/leis-ordinarias/2023/lei-21975-2023-id107186.md';
/** Decreto revogado: a fonte tacha o texto inteiro, do preâmbulo à assinatura. */
const MS_GASTOS = 'estaduais/MS/decretos/2015/dec-14115-2015-c83dbfa11291.md';

const ARQUIVOS: Record<string, string> = {
  [SC_JOGOS]: [
    '---',
    'titulo: "LEI Nº 13.846, de 03 de outubro de 2006"',
    'uf: "SC"',
    'tipo: "Lei Ordinária"',
    'numero: "13.846"',
    'data: 2006-10-03',
    'revogada: false',
    'versao_texto: "texto anotado da ALESC"',
    'fonte: "https://leis.alesc.sc.gov.br/ato-normativo/15651"',
    'baixado_em: 2026-12-03',
    '---',
    '# LEI Nº 13.846, de 03 de outubro de 2006',
    '',
    'LEI N 13.846, de 03 de outubro de 2006',
    '',
    'Procedência: Dep. Antonio Aguiar',
    '',
    'Natureza: PL 486/05',
    '',
    'DOE: 17.979 de 03/10/06',
    '',
    'Alterada pela Lei 18.001/20',
    '',
    'Fonte: ALESC/GCAN',
    '',
    'Institui os Jogos Abertos da Terceira Idade no Estado de Santa Catarina.',
    '',
    'O GOVERNADOR DO ESTADO DE SANTA CATARINA,',
    '',
    'Faço saber a todos os habitantes deste Estado que a Assembléia Legislativa decreta e eu sanciono a seguinte Lei Complementar:',
    '',
    '**Art. 1º** Ficam instituídos os Jogos Abertos da Terceira Idade no Estado de Santa Catarina.',
    '',
    '~~Art. 2º O evento ocorrerá após os Jogos Abertos de Santa Catarina, e no mesmo município sede.~~',
    '',
    '**Art. 2º** O evento ocorrerá, anualmente, de acordo com calendário de eventos da Fundação Catarinense de Esporte (FESPORTE). (NR) (Redação dada pela Lei 18.001, de 2020)',
    '',
    '**Art. 3º** Esta Lei entra em vigor na data de sua publicação.',
    '',
    'Florianópolis, 03 de outubro de 2006.',
    '',
    'EDUARDO PINHO MOREIRA',
    '',
    'Governador do Estado',
    '',
  ].join('\n'),
  [GO_IDOSOS]: [
    '---',
    'titulo: "Lei Ordinária nº 18.482, de 19/05/2014"',
    'uf: "GO"',
    'tipo: "Lei Ordinária"',
    'numero: "18.482"',
    'data: 2014-05-19',
    'ementa: "Institui o Dia Estadual do Cuidador de Idosos"',
    'situacao: "Em Vigor"',
    'revogada: false',
    'versao_texto: "compilada (Legisla Goiás)"',
    'publicacao: "DOE nº 21.834, 2014-05-19"',
    'fonte: "https://legisla.casacivil.go.gov.br/pesquisa_legislacao/90705"',
    'baixado_em: 2026-12-04',
    '---',
    '# Lei Ordinária nº 18.482, de 19/05/2014',
    '',
    'LEI Nº 18.482, DE 19 DE MAIO DE 2014.',
    '',
    'Institui o Dia Estadual do Cuidador da Pessoa Idosa.  ',
    '- Redação dada pela Lei nº 23.092, de 21-11-2024.  ',
    '~~Institui o Dia Estadual do Cuidador de Idosos.~~',
    '',
    'A ASSEMBLEIA LEGISLATIVA DO ESTADO DE GOIÁS, nos termos do art. 10 da Constituição Estadual, decreta e eu sanciono a seguinte Lei:',
    '',
    '**Art. 1º** Fica instituído o Dia Estadual do Cuidador da Pessoa Idosa, a ser comemorado, anualmente, no dia 20 de março.  ',
    '- Redação dada pela Lei nº 23.092, de 21-11-2024.',
    '',
    '~~Art. 1º Fica instituído o Dia Estadual do Cuidador de Idosos, a ser comemorado, anualmente, no dia 20 de março.~~',
    '',
    '**Art. 2º** Esta Lei entra em vigor na data de sua publicação.',
    '',
    'PALÁCIO DO GOVERNO DO ESTADO DE GOIÁS, em Goiânia, 19 de maio de 2014, 126º da República.',
    '',
    'MARCONI FERREIRA PERILLO JÚNIOR',
    '',
  ].join('\n'),
  [GO_TITULO]: [
    '---',
    'titulo: "Lei Ordinária nº 21.975, de 29/05/2023"',
    'uf: "GO"',
    'tipo: "Lei Ordinária"',
    'numero: "21.975"',
    'data: 2023-05-29',
    'ementa: "Concede o título de cidadania que especifica."',
    'situacao: "Em Vigor"',
    'revogada: false',
    'versao_texto: "compilada (Legisla Goiás)"',
    'publicacao: "DOE nº 24.049, 2023-05-29"',
    'fonte: "https://legisla.casacivil.go.gov.br/pesquisa_legislacao/107186"',
    'baixado_em: 2026-12-04',
    '---',
    '# Lei Ordinária nº 21.975, de 29/05/2023',
    '',
    'LEI Nº 21.975, DE 29 DE MAIO DE 2023',
    '',
    'Concede o título de cidadania que especifica.',
    '',
    'A **ASSEMBLEIA LEGISLATIVA DO ESTADO DE GOIÁS**, nos termos do art. 10 da Constituição Estadual, decreta e eu sanciono a seguinte Lei:',
    '',
    '**Art. 1º** Fica concedido a CAROLLINE REBELLATO SANCHES PIOVESAN o Título Honorífico de Cidadã Goiana.  ',
    '- Redação dada pela Lei nº 22.303, de 3-10-2023.',
    '',
    '~~Art. 1º Fica concedido a CAROLLINE REBELLATO SANCHES o Título Honorífico de Cidadã Goiana.~~',
    '',
    '**Art. 2º** Esta Lei entra em vigor na data de sua publicação.',
    '',
    'Goiânia, 29 de maio de 2023; 135º da República.',
    '',
    'RONALDO CAIADO',
    '',
    'Governador do Estado',
    '',
    'DELEGADO EDUARDO PRADO',
    '',
    'Deputado Estadual',
    '',
    '.',
    '',
  ].join('\n'),
  [MS_GASTOS]: [
    '---',
    'titulo: "DECRETO Nº 14.115, DE 2 DE JANEIRO DE 2015"',
    'uf: "MS"',
    'tipo: "Decreto"',
    'numero: "14.115"',
    'data: 2015-01-02',
    'ementa: "Dispõe sobre o controle de gastos públicos, e dá outras providências."',
    'revogada: true',
    'versao_texto: "texto da base de legislação da Governadoria (pode conter alterações incorporadas)"',
    'fonte: "https://aacpdappls.net.ms.gov.br/appls/legislacao/secoge/govato.nsf/0/C83DBFA112916B2004257DC40054E864?OpenDocument"',
    'baixado_em: 2026-12-03',
    '---',
    '# DECRETO Nº 14.115, DE 2 DE JANEIRO DE 2015',
    '',
    '***(\\*) ESTE TEXTO NÃO SUBSTITUI O ORIGINAL PUBLICADO NO DIÁRIO OFICIAL DO ESTADO.***',
    '',
    '**ESTADO DE MATO GROSSO DO SUL**',
    '',
    '**DECRETO Nº 14.115, DE 2 DE JANEIRO DE 2015.**',
    '',
    '*Dispõe sobre o controle de gastos públicos, e dá outras providências.*',
    '',
    'Notas:  ',
    '**Publicado no Diário Oficial nº 8.833, de 5 de janeiro de 2015, página 1. Revogado pelo Decreto nº 16.205, de 2 de junho de 2023.**',
    '',
    '~~O GOVERNADOR DO ESTADO DE MATO GROSSO DO SUL, no exercício da competência que lhe confere o art. 89, inciso VII, da Constituição Estadual,~~  ',
    '  ',
    '~~D E C R E T A:~~  ',
    '  ',
    '~~Art. 1º Fica vedado, pelo prazo de cem dias, contado da vigência deste Decreto, aos órgãos, às entidades, às autarquias e às fundações do Poder Executivo Estadual a assunção de compromissos que impliquem gastos com as seguintes despesas:~~  ',
    '  ',
    '~~I - diárias de viagem para fora do Estado;~~  ',
    '  ',
    '~~II - aquisição de passagens aéreas;~~  ',
    '  ',
    '~~III - participação em cursos, congressos, seminários e eventos afins, bem como promoção destes;~~  ',
    '  ',
    '~~IV - contratação ou renovação de contratos de consultoria;~~  ',
    '  ',
    '~~V - contratação ou prorrogação de contratos de locação de mão de obra temporária;~~  ',
    '  ',
    '~~VI - contratação ou renovação de contratos de prestação de serviços de terceiros;~~  ',
    '  ',
    '~~VII - celebração ou prorrogação de convênios que impliquem despesas para o Estado;~~  ',
    '  ',
    '~~VIII - celebração de contratos de aluguel de imóveis e de equipamentos;~~  ',
    '  ',
    '~~IX - aquisição de material permanente e contratação de obras e instalações;~~  ',
    '  ',
    '~~X - realização e contratação de novas despesas de investimento.~~  ',
    '  ',
    '~~Parágrafo único. Aplica-se o disposto neste artigo às empresas públicas e às sociedades de economia mista que recebam recursos do Tesouro Estadual.~~  ',
    '  ',
    '~~Art. 2º A execução das despesas mencionadas no art. 1º deste Decreto está vedada, independentemente, das fontes de recursos que irão financiá-las.~~  ',
    '  ',
    '~~Art. 3º Os pleitos de excepcionalidade ao disposto neste Decreto, em virtude de relevante interesse público, serão encaminhados à Secretaria de Estado de Governo e Gestão Estratégica, devidamente motivados e instruídos com as respectivas planilhas de custos, para serem submetidos à aprovação do Governador do Estado.~~  ',
    '  ',
    '~~Art. 4º Este Decreto entra em vigor na data de sua publicação.~~  ',
    '  ',
    '~~Campo Grande, 2 de janeiro de 2015.~~',
    '',
    '~~REINALDO AZAMBUJA~~  ',
    '~~Governador do Estado~~',
    '',
  ].join('\n'),
};

function arquivo(caminho: string): string {
  const conteudo = ARQUIVOS[caminho];
  if (conteudo === undefined) throw new Error(`sem arquivo: ${caminho}`);
  return conteudo;
}

/** O aviso de leis_buscar: as normas citadas e o número das outras que também ficaram de fora. */
function avisoDeFora(citadas: readonly string[], outras = 0): string {
  return (
    `${citadas.length + outras} norma(s) ficaram fora do resultado porque só casam em redação tachada, que é texto revogado ou alterado: ` +
    `${citadas.join(', ')}${outras === 0 ? '' : ` e mais ${outras}`}. Use leis_obter com incluir_tachado=true para ler a redação antiga.`
  );
}

describe('ocorrência de um texto fora das redações tachadas', () => {
  it('não acha a redação que só existe no tachado e devolve a linha da redação em vigor', () => {
    expect(ocorrenciaSemTachado(arquivo(SC_JOGOS), padroes('"mesmo município sede"'))).toBeNull();
    expect(ocorrenciaSemTachado(arquivo(SC_JOGOS), padroes('evento ocorrerá'))).toEqual({
      linha: 36,
      trecho:
        '**Art. 2º** O evento ocorrerá, anualmente, de acordo com calendário de eventos da Fundação Catarinense de Esporte (FESPORTE). (NR) (Redação dada pela Lei 18.001, de 2020)',
    });
    // No arquivo cru, a primeira linha com as duas palavras é a tachada.
    expect(arquivo(SC_JOGOS).split('\n')[33]).toBe('~~Art. 2º O evento ocorrerá após os Jogos Abertos de Santa Catarina, e no mesmo município sede.~~');
  });

  it('cada termo precisa casar fora do tachado, em qualquer linha', () => {
    // "sede" só existe na redação tachada do art. 2º.
    expect(ocorrenciaSemTachado(arquivo(SC_JOGOS), padroes('Jogos sede'))).toBeNull();
    // "Jogos" casa na ementa (linha 26) e "calendário" no art. 2º (linha 36): vale a primeira linha.
    expect(ocorrenciaSemTachado(arquivo(SC_JOGOS), padroes('calendário Jogos'))).toEqual({
      linha: 26,
      trecho: 'Institui os Jogos Abertos da Terceira Idade no Estado de Santa Catarina.',
    });
    expect(ocorrenciaSemTachado(arquivo(GO_TITULO), padroes('"SANCHES o Título"'))).toBeNull();
    expect(ocorrenciaSemTachado(arquivo(GO_TITULO), padroes('"SANCHES PIOVESAN"'))?.linha).toBe(23);
  });

  it('o cabeçalho conta como está, e o tachado só sai do corpo', () => {
    // A ementa do cabeçalho de Goiás ainda traz a redação que o corpo tacha.
    expect(ocorrenciaSemTachado(arquivo(GO_IDOSOS), padroes('"Cuidador de Idosos"'))).toEqual({
      linha: 7,
      trecho: 'ementa: "Institui o Dia Estadual do Cuidador de Idosos"',
    });
    // Esta frase só existe no art. 1º tachado (linha 28).
    expect(ocorrenciaSemTachado(arquivo(GO_IDOSOS), padroes('"Cuidador de Idosos, a ser comemorado"'))).toBeNull();
    expect(ocorrenciaSemTachado(arquivo(GO_IDOSOS), padroes('"Cuidador da Pessoa Idosa, a ser comemorado"'))?.linha).toBe(25);
  });

  it('num decreto com o texto inteiro tachado, só casa o que a fonte deixou sem tachar', () => {
    for (const frase of ['"convênios que impliquem despesas"', '"economia mista que recebam"', '"diárias de viagem"', 'AZAMBUJA']) {
      expect(ocorrenciaSemTachado(arquivo(MS_GASTOS), padroes(frase))).toBeNull();
    }
    expect(ocorrenciaSemTachado(arquivo(MS_GASTOS), padroes('"Revogado pelo Decreto nº 16.205"'))).toEqual({
      linha: 24,
      trecho: '**Publicado no Diário Oficial nº 8.833, de 5 de janeiro de 2015, página 1. Revogado pelo Decreto nº 16.205, de 2 de junho de 2023.**',
    });
  });

  it('o número da linha é o do arquivo, como no ripgrep', () => {
    const cdc = lerFixture(CAMINHO_CDC);
    expect(ocorrenciaSemTachado(cdc, padroes('"na redação antiga"'))).toBeNull();
    expect(ocorrenciaSemTachado(cdc, padroes('"informação adequada"'))).toEqual({
      linha: 33,
      trecho: 'III - a informação adequada e clara sobre os diferentes produtos e serviços; (Redação dada pela Lei nº 12.741, de 2012)',
    });
    expect(ocorrenciaSemTachado(cdc, padroes('desistir prazo'))?.linha).toBe(49);
  });

  it('segue as regras de removerTachado: par em duas linhas, HTML, marca ímpar, CRLF e BOM', () => {
    const cabecalho = '---\ntitulo: "Lei de teste"\n---\n';
    // O par de marcas em linhas diferentes do mesmo parágrafo some inteiro.
    const emDuasLinhas = `${cabecalho}# Lei de teste\n\n~~redação velha\nque continua aqui~~\n\nArt. 1º Redação nova.\n`;
    expect(ocorrenciaSemTachado(emDuasLinhas, padroes('continua'))).toBeNull();
    expect(ocorrenciaSemTachado(emDuasLinhas, padroes('nova'))).toEqual({ linha: 9, trecho: 'Art. 1º Redação nova.' });
    // Dentro de tabela HTML, o tachado é <del>, <s> ou <strike>.
    const emTabela = `${cabecalho}<table><tr><td><del>alíquota de 5%</del> alíquota de 7%</td></tr></table>\n<s>isento</s> tributado\n`;
    expect(ocorrenciaSemTachado(emTabela, padroes('"alíquota de 5"'))).toBeNull();
    expect(ocorrenciaSemTachado(emTabela, padroes('isento'))).toBeNull();
    expect(ocorrenciaSemTachado(emTabela, padroes('"alíquota de 7"'))?.linha).toBe(4);
    expect(ocorrenciaSemTachado(emTabela, padroes('tributado'))).toEqual({ linha: 5, trecho: ' tributado' });
    // Com número ímpar de marcas no parágrafo, nada é apagado: o texto continua na busca.
    const marcaImpar = `${cabecalho}ruído de OCR ~~ no meio do texto\n\n~~velho~~ novo\n`;
    expect(ocorrenciaSemTachado(marcaImpar, padroes('ruído meio'))?.linha).toBe(4);
    expect(ocorrenciaSemTachado(marcaImpar, padroes('velho'))).toBeNull();
    // Quebras de linha do Windows e BOM não mudam o número da linha.
    const windows = `﻿${emDuasLinhas.replace(/\n/g, '\r\n')}`;
    expect(ocorrenciaSemTachado(windows, padroes('continua'))).toBeNull();
    expect(ocorrenciaSemTachado(windows, padroes('nova'))).toEqual({ linha: 9, trecho: 'Art. 1º Redação nova.' });
    // Sem cabeçalho, o arquivo inteiro é corpo.
    expect(ocorrenciaSemTachado('~~velho~~\nnovo\n', padroes('velho'))).toBeNull();
    expect(ocorrenciaSemTachado('~~velho~~\nnovo\n', padroes('novo'))).toEqual({ linha: 2, trecho: 'novo' });
  });
});

describe('busca no texto sem as redações tachadas', () => {
  let pasta: string;
  let acervo: string;
  let semCorpo: IndiceSqlite;
  let comCorpo: IndiceSqlite;

  function criarIndice(nome: string, corpo: readonly string[]): IndiceSqlite {
    const indice = abrirIndiceEscrita(join(pasta, nome));
    indice.gravarNormas(
      Object.entries(ARQUIVOS).map(([caminho, conteudo]) => {
        const registro = registroDaNorma(caminho, conteudo, corpo.length > 0);
        if (registro === null) throw new Error(`fixture inválida: ${caminho}`);
        return registro;
      }),
    );
    indice.gravarMeta({
      versao_esquema: String(VERSAO_ESQUEMA),
      commit: 'a'.repeat(40),
      sincronizado_em: '2026-12-06T12:00:00.000Z',
      escopo: JSON.stringify(['estaduais']),
      corpo: JSON.stringify(corpo),
      remoto: 'file:///fixtures',
      ramo: 'main',
    });
    return indice;
  }

  function servico(indice: IndiceSqlite, busca?: BuscaTextual, leitor?: Acervo): ServicoLeis {
    return new ServicoLeis({
      indice: () => indice,
      acervo: leitor ?? new AcervoLocal(acervo),
      buscaTextual: busca ?? new RipgrepLocal({ binario: 'rg', raiz: acervo }),
    });
  }

  beforeAll(() => {
    pasta = mkdtempSync(join(tmpdir(), 'leis-mcp-tachado-'));
    acervo = join(pasta, 'acervo');
    for (const [caminho, conteudo] of Object.entries(ARQUIVOS)) {
      mkdirSync(dirname(join(acervo, caminho)), { recursive: true });
      writeFileSync(join(acervo, caminho), conteudo);
    }
    semCorpo = criarIndice('sem-corpo.sqlite', []);
    comCorpo = criarIndice('com-corpo.sqlite', ['estaduais']);
  });

  afterAll(() => {
    semCorpo?.fechar();
    comCorpo?.fechar();
    rmSync(pasta, { recursive: true, force: true });
  });

  it('o índice marca os quatro arquivos como normas com tachado', () => {
    for (const caminho of Object.keys(ARQUIVOS)) expect(semCorpo.porCaminho(caminho)?.temTachado).toBe(true);
  });

  it.skipIf(!temRipgrep)('o ripgrep, sozinho, casa a redação tachada', async () => {
    const ripgrep = new RipgrepLocal({ binario: 'rg', raiz: acervo });
    const antiga = await ripgrep.arquivos({ padroes: padroesDaBusca('"mesmo município sede"'), alvos: ['estaduais'], maxArquivos: 10 });
    expect(antiga.caminhos).toEqual([SC_JOGOS]);
    // E o primeiro trecho que ele mostra é a linha tachada.
    const trechos = await ripgrep.trechos({ padroes: padroesDaBusca('evento ocorrerá'), caminhos: [SC_JOGOS] });
    expect(trechos).toEqual([
      { caminho: SC_JOGOS, linha: 34, trecho: '~~Art. 2º O evento ocorrerá após os Jogos Abertos de Santa Catarina, e no mesmo município sede.~~' },
    ]);
  });

  it.skipIf(!temRipgrep)('leis_buscar tira a norma que só casa em redação tachada e avisa', async () => {
    const resposta = await servico(semCorpo).buscar({ texto: '"mesmo município sede"', alcance: 'texto', esfera: 'estaduais' });
    expect(resposta).toMatchObject({ motor: 'ripgrep', total: 0, total_aproximado: false, itens: [] });
    expect(resposta['avisos']).toEqual([avisoDeFora([SC_JOGOS])]);
    expect(String(resposta['mensagem'])).toContain('Nenhuma norma encontrada.');
    // O decreto revogado de Mato Grosso do Sul tem o texto inteiro tachado.
    const revogado = await servico(semCorpo).buscar({ texto: '"convênios que impliquem despesas"', alcance: 'texto', uf: 'MS' });
    expect(revogado).toMatchObject({ motor: 'ripgrep', total: 0, itens: [] });
    expect(revogado['avisos']).toEqual([avisoDeFora([MS_GASTOS])]);
  });

  it.skipIf(!temRipgrep)('o trecho de uma norma com tachado vem da redação em vigor', async () => {
    const resposta = await servico(semCorpo).buscar({ texto: 'evento ocorrerá', alcance: 'texto', esfera: 'estaduais' });
    expect(resposta).toMatchObject({ motor: 'ripgrep', total: 1 });
    expect(resposta).not.toHaveProperty('avisos');
    expect(lista(resposta['itens'])).toHaveLength(1);
    expect(lista(resposta['itens'])[0]).toMatchObject({
      caminho: SC_JOGOS,
      linha: 36,
      trecho:
        '**Art. 2º** O evento ocorrerá, anualmente, de acordo com calendário de eventos da Fundação Catarinense de Esporte (FESPORTE). (NR) (Redação dada pela Lei 18.001, de 2020)',
    });
  });

  it.skipIf(!temRipgrep)('conta e pagina só as normas que casam fora do tachado', async () => {
    // "publicação" está na cláusula de vigência das quatro normas; a de Mato Grosso do Sul está tachada.
    const todas = await servico(semCorpo).buscar({ texto: 'publicação', alcance: 'texto', esfera: 'estaduais' });
    expect(todas).toMatchObject({ motor: 'ripgrep', total: 3, cursor: null });
    expect(caminhos(todas)).toEqual([GO_IDOSOS, GO_TITULO, SC_JOGOS]);
    expect(todas['avisos']).toEqual([avisoDeFora([MS_GASTOS])]);
    expect(lista(todas['itens'])[2]).toMatchObject({ linha: 38, trecho: '**Art. 3º** Esta Lei entra em vigor na data de sua publicação.' });
    const primeira = await servico(semCorpo).buscar({ texto: 'publicação', alcance: 'texto', esfera: 'estaduais', limite: 2 });
    expect(primeira['total']).toBe(3);
    expect(caminhos(primeira)).toEqual([GO_IDOSOS, GO_TITULO]);
    const segunda = await servico(semCorpo).buscar({ texto: 'publicação', alcance: 'texto', esfera: 'estaduais', limite: 2, cursor: String(primeira['cursor']) });
    expect(segunda).toMatchObject({ total: 3, cursor: null });
    expect(caminhos(segunda)).toEqual([SC_JOGOS]);
  });

  it.skipIf(!temRipgrep)('a busca no texto acha as mesmas normas com o corpo no índice (FTS5) e sem ele (ripgrep)', async () => {
    const esperado: ReadonlyArray<readonly [string, readonly string[]]> = [
      ['"mesmo município sede"', []],
      ['evento ocorrerá', [SC_JOGOS]],
      ['"convênios que impliquem despesas"', []],
      ['"economia mista que recebam"', []],
      ['"SANCHES o Título"', []],
      ['"SANCHES PIOVESAN"', [GO_TITULO]],
      // A ementa do cabeçalho de Goiás ainda traz a redação antiga: a norma casa pelo cabeçalho nos dois motores.
      ['"Cuidador de Idosos"', [GO_IDOSOS]],
      ['"Cuidador da Pessoa Idosa"', [GO_IDOSOS]],
      ['publicação', [GO_IDOSOS, GO_TITULO, SC_JOGOS]],
      ['decreta', [GO_IDOSOS, GO_TITULO, SC_JOGOS]],
      ['"controle de gastos públicos"', [MS_GASTOS]],
    ];
    for (const [texto, normas] of esperado) {
      const ripgrep = await servico(semCorpo).buscar({ texto, alcance: 'texto', esfera: 'estaduais' });
      const fts5 = await servico(comCorpo).buscar({ texto, alcance: 'texto', esfera: 'estaduais' });
      expect(ripgrep['motor'], texto).toBe('ripgrep');
      expect(fts5['motor'], texto).toBe('fts5');
      expect(caminhos(ripgrep), texto).toEqual(normas);
      expect(caminhos(fts5).sort(), texto).toEqual(normas);
      expect(ripgrep['total'], texto).toBe(normas.length);
      expect(fts5['total'], texto).toBe(normas.length);
    }
  });

  it('só as normas com tachado são lidas de novo, e o ripgrep só dá o trecho das outras', async () => {
    const teste: IndiceDeTeste = criarIndiceDasFixtures({ corpo: [] });
    try {
      const semTachado = 'estaduais/SP/leis-ordinarias/1990/lei-8078-1990-12-01-id900001.md';
      expect(teste.indice.porCaminho(semTachado)?.temTachado).toBe(false);
      const lidos: string[] = [];
      const real = new AcervoLocal(PASTA_FIXTURES);
      const leitor: Acervo = {
        ler: async (caminho) => {
          lidos.push(caminho);
          return real.ler(caminho);
        },
        lerRaiz: async () => null,
        lerFalhas: async () => null,
      };
      const pedidos: string[][] = [];
      const busca: BuscaTextual = {
        arquivos: async () => ({ caminhos: [semTachado, CAMINHO_CDC], parcial: false }),
        trechos: async ({ caminhos: pedidosDeTrecho }) => {
          pedidos.push([...pedidosDeTrecho]);
          return pedidosDeTrecho.map((caminho) => ({ caminho, linha: 3, trecho: 'linha que o ripgrep achou' }));
        },
      };
      const servicoComLeitor = new ServicoLeis({ indice: () => teste.indice, acervo: leitor, buscaTextual: busca });
      // "na redação antiga" só existe no tachado do CDC.
      const antiga = await servicoComLeitor.buscar({ texto: '"na redação antiga"', alcance: 'texto' });
      expect(lidos).toEqual([CAMINHO_CDC]);
      expect(caminhos(antiga)).toEqual([semTachado]);
      expect(antiga).toMatchObject({ total: 1 });
      expect(antiga['avisos']).toEqual([avisoDeFora([CAMINHO_CDC])]);
      expect(pedidos).toEqual([[semTachado]]);
      // Quando o CDC casa fora do tachado, o trecho dele vem da conferência, e não do ripgrep.
      pedidos.length = 0;
      const vigente = await servicoComLeitor.buscar({ texto: 'desistir prazo', alcance: 'texto' });
      expect(caminhos(vigente)).toEqual([semTachado, CAMINHO_CDC]);
      expect(vigente).not.toHaveProperty('avisos');
      expect(pedidos).toEqual([[semTachado]]);
      const doCdc = lista(vigente['itens'])[1];
      expect(doCdc).toMatchObject({ caminho: CAMINHO_CDC, linha: 49 });
      expect(String(doCdc?.['trecho'])).toContain('no prazo de 7 dias');
      expect(String(doCdc?.['trecho'])).not.toContain('cinco dias');
    } finally {
      teste.fechar();
    }
  });

  it('uma norma cujo arquivo não abre fica no resultado, com o trecho do ripgrep', async () => {
    const real = new AcervoLocal(acervo);
    const leitor: Acervo = {
      ler: async (caminho) => {
        if (caminho === MS_GASTOS) throw new Error('arquivo fora do clone');
        return real.ler(caminho);
      },
      lerRaiz: async () => null,
      lerFalhas: async () => null,
    };
    const pedidos: string[][] = [];
    const busca: BuscaTextual = {
      arquivos: async () => ({ caminhos: [MS_GASTOS, SC_JOGOS], parcial: false }),
      trechos: async ({ caminhos: pedidosDeTrecho }) => {
        pedidos.push([...pedidosDeTrecho]);
        return pedidosDeTrecho.map((caminho) => ({ caminho, linha: 60, trecho: '~~Art. 4º Este Decreto entra em vigor na data de sua publicação.~~' }));
      },
    };
    const resposta = await servico(semCorpo, busca, leitor).buscar({ texto: 'publicação', alcance: 'texto', esfera: 'estaduais' });
    expect(caminhos(resposta)).toEqual([MS_GASTOS, SC_JOGOS]);
    expect(resposta).toMatchObject({ total: 2 });
    expect(resposta).not.toHaveProperty('avisos');
    expect(pedidos).toEqual([[MS_GASTOS]]);
    expect(lista(resposta['itens'])[1]).toMatchObject({ caminho: SC_JOGOS, linha: 38 });
  });

  it('o aviso cita até três normas e conta as outras', async () => {
    // Para todo caminho, o leitor devolve o decreto de Mato Grosso do Sul, que tem a cláusula de vigência tachada.
    const leitor: Acervo = { ler: async () => arquivo(MS_GASTOS), lerRaiz: async () => null, lerFalhas: async () => null };
    const todos = [GO_IDOSOS, GO_TITULO, MS_GASTOS, SC_JOGOS];
    const busca: BuscaTextual = { arquivos: async () => ({ caminhos: todos, parcial: false }), trechos: async () => [] };
    const resposta = await servico(semCorpo, busca, leitor).buscar({ texto: 'publicação', alcance: 'texto', esfera: 'estaduais' });
    expect(resposta).toMatchObject({ total: 0, itens: [] });
    expect(resposta['avisos']).toEqual([
      '4 norma(s) ficaram fora do resultado porque só casam em redação tachada, que é texto revogado ou alterado: ' +
        `${GO_IDOSOS}, ${GO_TITULO}, ${MS_GASTOS} e mais 1. Use leis_obter com incluir_tachado=true para ler a redação antiga.`,
    ]);
  });

  it.skipIf(!temRipgrep)('nas fixtures, a frase que só existe no tachado do CDC não acha a lei', async () => {
    const teste = criarIndiceDasFixtures({ corpo: [] });
    try {
      const resposta = await servicoDasFixtures(teste.indice).buscar({ texto: '"na redação antiga"', alcance: 'texto', esfera: 'federal' });
      expect(resposta).toMatchObject({ motor: 'ripgrep', total: 0, itens: [] });
      expect(resposta['avisos']).toEqual([avisoDeFora([CAMINHO_CDC])]);
      const vigente = await servicoDasFixtures(teste.indice).buscar({ texto: 'desistir prazo', alcance: 'texto', esfera: 'federal' });
      expect(vigente).toMatchObject({ motor: 'ripgrep', total: 1 });
      expect(lista(vigente['itens'])[0]).toMatchObject({ caminho: CAMINHO_CDC, linha: 49 });
    } finally {
      teste.fechar();
    }
  });
});
