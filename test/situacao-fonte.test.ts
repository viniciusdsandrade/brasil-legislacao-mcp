import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AcervoLocal } from '../src/adaptadores/acervo-local.js';
import { RipgrepLocal } from '../src/adaptadores/ripgrep.js';
import { abrirIndiceEscrita, type IndiceSqlite } from '../src/adaptadores/sqlite/indice.js';
import { separarCabecalho } from '../src/core/cabecalho.js';
import { situacaoDoCabecalho } from '../src/core/documento.js';
import { registroDaNorma } from '../src/core/indexacao.js';
import { ServicoLeis } from '../src/core/servico.js';
import { VERSAO_ESQUEMA } from '../src/core/sincronizacao.js';
import type { RegistroNorma } from '../src/core/tipos.js';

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

// Atos do CONFAZ no acervo de 2026-12-06. O portal do CONFAZ põe a situação do ato numa nota no alto
// do texto, e o acervo guarda essa nota no campo situacao_fonte: estes cabeçalhos não têm o campo situacao.
/** Sem ementa no cabeçalho e com `revogada: null`. Cabeçalho inteiro e o corpo até a cláusula primeira. */
const SEM_EFICACIA = 'reguladores/confaz/protocolos/1971/protocolo-2-1971.md';
/** Sem ementa no cabeçalho e com `revogada: true`. Arquivo inteiro. */
const REVOGADO = 'reguladores/confaz/protocolos/1973/protocolo-ae-11-1973.md';
/** Com ementa no cabeçalho e com `revogada: null`. Arquivo inteiro. */
const REJEITADO = 'reguladores/confaz/convenios/1982/convenio-icm-26-1982.md';
/** Sem nota de situação no portal: o cabeçalho não tem situacao nem situacao_fonte. Arquivo inteiro. */
const EM_VIGOR = 'reguladores/confaz/protocolos/1989/protocolo-icms-18-1989.md';

const ARQUIVOS: Record<string, string> = {
  [SEM_EFICACIA]: [
    '---',
    'titulo: "Protocolo nº 2, de 9 de março de 1971"',
    'orgao: "Conselho Nacional de Política Fazendária (CONFAZ)"',
    'tipo: "Protocolo"',
    'numero: "2"',
    'data: 1971-03-09',
    'revogada: null',
    'situacao_fonte: "Sem eficácia em virtude de legislação posterior."',
    'versao_texto: "texto do portal do CONFAZ (www.confaz.fazenda.gov.br), com as notas de alteração, prorrogação e revogação que o portal acrescenta ao ato; não substitui a publicação no Diário Oficial da União"',
    'fonte: "https://www.confaz.fazenda.gov.br/legislacao/protocolos/1971/pt002_71"',
    'sha256_html_fonte: "4e990782b0edaae6ad2665c2d47eaa5da9e6ae31231cfb3a5d7a97c5e81d844d"',
    'baixado_em: 2026-11-23',
    '---',
    '# Protocolo nº 2, de 9 de março de 1971',
    '',
    '**PROTOCOLO 02/71**',
    '',
    '**Sem eficácia em virtude de legislação posterior.**',
    '',
    '**Dispõe sobre a fixação de base de cálculo, por pauta fiscal, para as operações com café cru.**',
    '',
    '(A ementa não consta do texto original)',
    '',
    'Aos nove dias do mês de março de 1971, no Instituto Brasileiro do Café, na cidade do Rio de Janeiro, presentes os senhores: Carlos Viacava, pelo IBC, Dr. Francisco de Paula Schettini, pelo Ministério da Fazenda, Dr. César Machado Scartezini, pelo Estado de São Paulo, Dr. Ericksen Madsen, pelo Estado de Minas Gerais, Dr. Julice de Almeida, pelo Estado do Espírito Santo e Dr. Antônio de Pádua Bittencourt, pelo Estado da Guanabara, foi celebrado o presente protocolo, com a finalidade de uniformização dos critérios a serem adotados, pelos Estados signatários, na fixação de pautas para base de cálculo do ICM nas operações que tenham como objeto o café cru, tendo sido convencionado o seguinte:',
    '',
    'Cláusula primeira',
    '',
    'Nas exportações para o Exterior, a base de cálculo do ICM será a diferença entre o preço mínimo de registro e o valor da quota de contribuição, convertidos em cruzeiros à taxa de compra de câmbio vigente na data da resolução do IBC.',
    '',
    '**Parágrafo único.** Sempre que modificados o preço mínimo de registro ou o valor da quota de contribuição a que se refere esta cláusula, as operações já registradas no IBC anteriormente à modificação reger-se-ão pelos critérios vigentes à data dos respectivos registros, desde que os embarques se realizem nas épocas declaradas.',
    '',
  ].join('\n'),
  [REVOGADO]: [
    '---',
    'titulo: "Protocolo AE nº 11, de 17 de agosto de 1973"',
    'orgao: "Conselho Nacional de Política Fazendária (CONFAZ)"',
    'tipo: "Protocolo AE"',
    'numero: "11"',
    'data: 1973-08-17',
    'revogada: true',
    'situacao_fonte: "Revogado, a partir de 01.01.76, pelo Conv. ICM 46/75."',
    'versao_texto: "texto do portal do CONFAZ (www.confaz.fazenda.gov.br), com as notas de alteração, prorrogação e revogação que o portal acrescenta ao ato; não substitui a publicação no Diário Oficial da União"',
    'fonte: "https://www.confaz.fazenda.gov.br/legislacao/protocolos/1973/pt011_73"',
    'sha256_html_fonte: "0eac25463910339f76d13f6b1f2784257c91b34274ce8d1519d349cee05cd5e8"',
    'baixado_em: 2026-11-23',
    '---',
    '# Protocolo AE nº 11, de 17 de agosto de 1973',
    '',
    '**PROTOCOLO AE 11/73**',
    '',
    '**Convalidado pelo Conv. ICM**',
    '',
    '**01/75 , efeitos a partir de 07.03.75.**',
    '',
    '**Revogado, a partir de 01.01.76, pelo Conv. ICM 46/75.**',
    '',
    '**Estabelece a faculdade aos exportadores de algodão em pluma de aplicação de percentual de 7% sobre o preço FOB. constante da guia de exportação para efeito de estorno do crédito fiscal.**',
    '',
    '(A ementa não consta do texto original)',
    '',
    'Os Secretários de Fazenda dos Estados de São Paulo e Paraná, reunidos na cidade de São Paulo, em 17 de agosto de 1973, resolvem celebrar o seguinte',
    '',
    'PROTOCOLO',
    '',
    '**Cláusula primeira**',
    '',
    'Para os efeitos do disposto na cláusula terceira do Convênio AE 04/72 , assinado na cidade do Rio de Janeiro em 22 de novembro de 1972, acordam os Estados signatários em facultar aos contribuintes, como forma de cálculo, a aplicação do percentual de 7% (sete por cento) sobre o preço FOB. de algodão em pluma constante da guia de exportação emitida pela Carteira de Comércio Exterior (CACEX).',
    '',
    'Cláusula segunda',
    '',
    'O Critério previsto na cláusula anterior será aplicado a partir da safra 73/74.',
    '',
    'São Paulo, 17 de agosto de 1973.',
    '',
  ].join('\n'),
  [REJEITADO]: [
    '---',
    'titulo: "Convênio ICM nº 26, de 21 de outubro de 1982"',
    'orgao: "Conselho Nacional de Política Fazendária (CONFAZ)"',
    'tipo: "Convênio ICM"',
    'numero: "26"',
    'data: 1982-10-21',
    'ementa: "Autoriza o Estado de Santa Catarina a cancelar créditos tributários de ICM referentes a entradas de pescados destinados ao exterior."',
    'revogada: null',
    'situacao_fonte: "Rejeitado pelo Ato COTEPE-ICM 08/82, DOU de 19.11.82."',
    'versao_texto: "texto do portal do CONFAZ (www.confaz.fazenda.gov.br), com as notas de alteração, prorrogação e revogação que o portal acrescenta ao ato; não substitui a publicação no Diário Oficial da União"',
    'publicacao: "Publicado no DOU de 29.10.82."',
    'data_publicacao: "1982-10-29"',
    'fonte: "https://www.confaz.fazenda.gov.br/legislacao/convenios/1982/CV026_82"',
    'sha256_html_fonte: "476731f57c06fcfe17c189a36f9236f308684130fb30bb030f674f87633a9507"',
    'baixado_em: 2026-11-23',
    '---',
    '# Convênio ICM nº 26, de 21 de outubro de 1982',
    '',
    '**CONVÊNIO ICM 26/82**',
    '',
    '**Publicado no DOU de 29.10.82.**',
    '',
    '**Rejeitado pelo Ato COTEPE-ICM**',
    '',
    '**08/82 , DOU de 19.11.82.**',
    '',
    '**Autoriza o Estado de Santa Catarina a cancelar créditos tributários de ICM referentes a entradas de pescados destinados ao exterior.**',
    '',
    'O Ministro da Fazenda e os Secretários de Fazenda ou Finanças dos Estados e do Distrito Federal, na 28ª. Reunião Ordinária do Conselho de Política Fazendária, realizada em João Pessoa, PB, no dia 21 de outubro de 1982, tendo em vista o disposto na Lei Complementar n° 24, de 7 de janeiro de 1975, resolvem celebrar o seguinte',
    '',
    'CONVÊNIO',
    '',
    '**Cláusula primeira**',
    '',
    'Fica o Estado de Santa Catarina autorizado a cancelar créditos tributários, constituídos ou não, decorrentes da falta de pagamento do imposto diferido ou do estorno do crédito fiscal de ICM, a que se refere a parte final do § 3º do art. 3º do Decreto-Lei nº 406 , de 31 de dezembro de 1968, relativamente às entradas que corresponderem às saídas de pescados para o exterior.',
    '',
    'Cláusula segunda',
    '',
    'Este convênio entrará em vigor na data da publicação de sua ratificação nacional.',
    '',
    'João Pessoa, PB, 21 de outubro de 1982.',
    '',
  ].join('\n'),
  [EM_VIGOR]: [
    '---',
    'titulo: "Protocolo ICMS nº 18, de 29 de maio de 1989"',
    'orgao: "Conselho Nacional de Política Fazendária (CONFAZ)"',
    'tipo: "Protocolo ICMS"',
    'numero: "18"',
    'data: 1989-05-29',
    'ementa: "Revoga o Protocolo ICM 18/86."',
    'revogada: null',
    'versao_texto: "texto do portal do CONFAZ (www.confaz.fazenda.gov.br), com as notas de alteração, prorrogação e revogação que o portal acrescenta ao ato; não substitui a publicação no Diário Oficial da União"',
    'publicacao: "Publicado no DOU de 06.06.89."',
    'data_publicacao: "1989-06-06"',
    'fonte: "https://www.confaz.fazenda.gov.br/legislacao/protocolos/1989/pt018_89"',
    'sha256_html_fonte: "2024c04b092017dc86e42a01642d16947961c63fe28bdc916057e8d6438a9a0c"',
    'baixado_em: 2026-11-23',
    '---',
    '# Protocolo ICMS nº 18, de 29 de maio de 1989',
    '',
    'PROTOCOLO ICMS 18/89',
    '',
    '· Publicado no DOU de 06.06.89.',
    '',
    'Revoga o Protocolo ICM 18/86.',
    '',
    'Os Estados de São Paulo e do Paraná, representados, neste ato, por seus respectivos Secretários de Fazenda, resolvem celebrar o seguinte',
    '',
    'PROTOCOLO',
    '',
    '**Cláusula primeira** Fica revogado o Protocolo ICM 18/86 , de 9 de dezembro de 1986.',
    '',
    '**Cláusula segunda** Este Protocolo entra em vigor na data de sua publicação no Diário Oficial da União, tendo eficácia a partir de 1º de julho de 1989.',
    '',
    'Brasília, DF, 29 de maio de 1989.',
    '',
  ].join('\n'),
};

function arquivo(caminho: string): string {
  const conteudo = ARQUIVOS[caminho];
  if (conteudo === undefined) throw new Error(`sem arquivo: ${caminho}`);
  return conteudo;
}

function registro(caminho: string): RegistroNorma {
  const lido = registroDaNorma(caminho, arquivo(caminho), false);
  if (lido === null) throw new Error(`fixture inválida: ${caminho}`);
  return lido;
}

describe('situação que a fonte informa no campo situacao_fonte', () => {
  it('o cabeçalho do CONFAZ só tem o campo situacao_fonte', () => {
    for (const caminho of [SEM_EFICACIA, REVOGADO, REJEITADO]) {
      const { cabecalho } = separarCabecalho(arquivo(caminho));
      expect(cabecalho).not.toHaveProperty('situacao');
      expect(cabecalho).toHaveProperty('situacao_fonte');
    }
    const { cabecalho } = separarCabecalho(arquivo(EM_VIGOR));
    expect(cabecalho).not.toHaveProperty('situacao');
    expect(cabecalho).not.toHaveProperty('situacao_fonte');
  });

  it('a situação da norma vem do campo situacao_fonte quando o campo situacao falta', () => {
    expect(registro(SEM_EFICACIA)).toMatchObject({ situacao: 'Sem eficácia em virtude de legislação posterior.', revogada: null });
    expect(registro(REVOGADO)).toMatchObject({ situacao: 'Revogado, a partir de 01.01.76, pelo Conv. ICM 46/75.', revogada: true });
    expect(registro(REJEITADO)).toMatchObject({ situacao: 'Rejeitado pelo Ato COTEPE-ICM 08/82, DOU de 19.11.82.', revogada: null });
    expect(registro(EM_VIGOR)).toMatchObject({ situacao: null, revogada: null });
  });

  it('o campo situacao vale antes do campo situacao_fonte, e um campo vazio não conta', () => {
    expect(situacaoDoCabecalho({ situacao: 'Em Vigor', situacao_fonte: 'Revogado pelo Conv. ICMS 1/90.' })).toBe('Em Vigor');
    expect(situacaoDoCabecalho({ situacao: null, situacao_fonte: 'Revogado pelo Conv. ICMS 1/90.' })).toBe('Revogado pelo Conv. ICMS 1/90.');
    expect(situacaoDoCabecalho({ situacao: '', situacao_fonte: '  ' })).toBeNull();
    expect(situacaoDoCabecalho({ titulo: 'Lei nº 1' })).toBeNull();
  });

  it('a nota de situação do corpo não vira a ementa da norma', () => {
    // Sem a situação, a ementa derivada era a nota "Revogado, a partir de 01.01.76, pelo Conv. ICM 46/75."
    expect(registro(REVOGADO)).toMatchObject({
      ementa:
        'Estabelece a faculdade aos exportadores de algodão em pluma de aplicação de percentual de 7% sobre o preço FOB. constante da guia de exportação para efeito de estorno do crédito fiscal.',
      ementaDerivada: true,
    });
    expect(registro(SEM_EFICACIA)).toMatchObject({
      ementa: 'Dispõe sobre a fixação de base de cálculo, por pauta fiscal, para as operações com café cru.',
      ementaDerivada: true,
    });
    // Com ementa no cabeçalho, nada é derivado.
    expect(registro(REJEITADO)).toMatchObject({
      ementa: 'Autoriza o Estado de Santa Catarina a cancelar créditos tributários de ICM referentes a entradas de pescados destinados ao exterior.',
      ementaDerivada: false,
    });
  });
});

describe('situação do CONFAZ nas ferramentas', () => {
  let pasta: string;
  let indice: IndiceSqlite;
  let servico: ServicoLeis;

  beforeAll(() => {
    pasta = mkdtempSync(join(tmpdir(), 'leis-mcp-situacao-'));
    const acervo = join(pasta, 'acervo');
    for (const [caminho, conteudo] of Object.entries(ARQUIVOS)) {
      mkdirSync(dirname(join(acervo, caminho)), { recursive: true });
      writeFileSync(join(acervo, caminho), conteudo);
    }
    indice = abrirIndiceEscrita(join(pasta, 'indice.sqlite'));
    indice.gravarNormas(Object.keys(ARQUIVOS).map(registro));
    indice.gravarMeta({
      versao_esquema: String(VERSAO_ESQUEMA),
      commit: 'a'.repeat(40),
      sincronizado_em: '2026-12-06T12:00:00.000Z',
      escopo: JSON.stringify(['reguladores']),
      corpo: JSON.stringify([]),
      remoto: 'file:///fixtures',
      ramo: 'main',
    });
    servico = new ServicoLeis({ indice: () => indice, acervo: new AcervoLocal(acervo), buscaTextual: new RipgrepLocal({ binario: 'rg', raiz: acervo }) });
  });

  afterAll(() => {
    indice?.fechar();
    rmSync(pasta, { recursive: true, force: true });
  });

  it('o índice guarda a situação e a devolve na leitura', () => {
    expect(indice.porCaminho(SEM_EFICACIA)?.situacao).toBe('Sem eficácia em virtude de legislação posterior.');
    expect(indice.porCaminho(REJEITADO)?.situacao).toBe('Rejeitado pelo Ato COTEPE-ICM 08/82, DOU de 19.11.82.');
    expect(indice.porCaminho(EM_VIGOR)?.situacao).toBeNull();
  });

  it('leis_buscar mostra a situação no item, também quando o cabeçalho não diz se a norma está revogada', async () => {
    const resposta = await servico.buscar({ orgao: 'confaz', limite: 20 });
    const itens = new Map(lista(resposta['itens']).map((item) => [String(item['caminho']), item]));
    expect(itens.size).toBe(4);
    expect(itens.get(SEM_EFICACIA)).toMatchObject({ situacao: 'Sem eficácia em virtude de legislação posterior.' });
    expect(itens.get(SEM_EFICACIA)).not.toHaveProperty('revogada');
    expect(itens.get(REJEITADO)).toMatchObject({ situacao: 'Rejeitado pelo Ato COTEPE-ICM 08/82, DOU de 19.11.82.' });
    expect(itens.get(REJEITADO)).not.toHaveProperty('revogada');
    expect(itens.get(REVOGADO)).toMatchObject({ situacao: 'Revogado, a partir de 01.01.76, pelo Conv. ICM 46/75.', revogada: true });
    expect(itens.get(EM_VIGOR)).not.toHaveProperty('situacao');
  });

  it('leis_obter avisa a situação que a fonte informa, com um ponto só no fim', async () => {
    const semEficacia = await servico.obter({ referencia: SEM_EFICACIA });
    expect(objeto(semEficacia['norma'])).toMatchObject({ situacao: 'Sem eficácia em virtude de legislação posterior.' });
    expect(textos(semEficacia['avisos'])).toContain('Situação informada na fonte: Sem eficácia em virtude de legislação posterior.');
    const rejeitado = await servico.obter({ referencia: REJEITADO });
    expect(textos(rejeitado['avisos'])).toContain('Situação informada na fonte: Rejeitado pelo Ato COTEPE-ICM 08/82, DOU de 19.11.82.');
    // Na norma revogada, a situação diz o ato que revogou e a data.
    const revogado = await servico.obter({ referencia: REVOGADO });
    const avisos = textos(revogado['avisos']);
    expect(avisos).toContain('O cabeçalho marca a norma como revogada (revogada: true).');
    expect(avisos).toContain('Situação informada na fonte: Revogado, a partir de 01.01.76, pelo Conv. ICM 46/75.');
  });

  it('leis_obter não avisa situação numa norma sem a nota, mesmo com "Revoga" na ementa', async () => {
    const resposta = await servico.obter({ referencia: EM_VIGOR });
    expect(objeto(resposta['norma'])).toMatchObject({ ementa: 'Revoga o Protocolo ICM 18/86.' });
    expect(objeto(resposta['norma'])).not.toHaveProperty('situacao');
    expect(textos(resposta['avisos']).join(' ')).not.toContain('Situação informada na fonte');
  });

  it('o filtro revogada continua a ler só o campo revogada: a situação aparece no item', async () => {
    const revogadas = await servico.buscar({ orgao: 'confaz', revogada: true });
    expect(lista(revogadas['itens']).map((item) => item['caminho'])).toEqual([REVOGADO]);
    const outras = await servico.buscar({ orgao: 'confaz', revogada: false, limite: 20 });
    const itens = new Map(lista(outras['itens']).map((item) => [String(item['caminho']), item]));
    expect([...itens.keys()].sort()).toEqual([REJEITADO, SEM_EFICACIA, EM_VIGOR].sort());
    // O cabeçalho destas duas tem `revogada: null`: o filtro não as tira, e a situação diz o que houve.
    expect(itens.get(SEM_EFICACIA)).toMatchObject({ situacao: 'Sem eficácia em virtude de legislação posterior.' });
    expect(itens.get(REJEITADO)).toMatchObject({ situacao: 'Rejeitado pelo Ato COTEPE-ICM 08/82, DOU de 19.11.82.' });
  });
});
