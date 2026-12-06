import { describe, expect, it } from 'vitest';
import { registroDaNorma } from '../src/core/indexacao.js';
import { avisosDaNorma } from '../src/core/servico.js';
import type { RegistroNorma } from '../src/core/tipos.js';
import { avisoDaVersaoDoTexto, classificarVersaoDoTexto, type ClasseDeVersao } from '../src/core/versao-texto.js';

/**
 * Valores do campo versao_texto no acervo de 2026-12-06, como estão nos cabeçalhos. O comentário
 * traz o número de normas com o valor. A classe de cada um veio da leitura do valor.
 */
const VALORES_DO_ACERVO: ReadonlyArray<readonly [ClasseDeVersao, string]> = [
  ['original', 'original'], // 534700
  ['original', 'publicação original'], // 211434
  ['original', 'publicação original — visão original da fonte'], // 73351
  ['original', 'original (arquivo anexado ao SAPL)'], // 58704
  ['original', 'publicação original no Diário Oficial do Município (Dioly)'], // 18016
  ['original', 'republicação/retificação'], // 9478
  ['original', 'texto original (não consolidado); texto da Biblioteca Jurídica da Prefeitura de Campinas (bibjuri), que não substitui o publicado no Diário Oficial do Município'], // 4389
  ['original', 'texto original (não consolidado); recortado da edição do Diário Oficial do Município (PDF do portal da Prefeitura de Paulínia), lida coluna a coluna; não substitui a publicação oficial'], // 2246
  ['original', 'original: PDF da versão original (v1) no portal de normativos do Banco Central do Brasil, sem as alterações posteriores; não substitui a publicação no Diário Oficial da União'], // 2045
  ['original', 'arquivo (PDF) do sistema de legislação da Assembleia (texto original)'], // 1061
  ['original', 'histórica (SINJ-DF; marcações tachadas preservadas)'], // 826
  ['original', 'original (Publicação Original da Câmara dos Deputados)'], // 241
  ['original', 'texto histórico da fonte oficial'], // 175
  ['original', 'texto integral anexado no SAPL da Câmara Municipal de Nova Friburgo (norma/1519), redação original de 2018, a mesma do PDF "Nova Lei Orgânica" do portal da Câmara; não incorpora as Emendas à Lei Orgânica nº 1 a 5 (2019 a 2024), mantidas à parte em emendas-lei-organica; não certifica atualização posterior'], // 1
  ['compilada', 'compilada (Casa Civil do Paraná)'], // 125090
  ['compilada', 'compilada (Legisla Goiás)'], // 52433
  ['compilada', 'compilada (SINJ-DF)'], // 38911
  ['compilada', 'redação atual (PDF gerado pela ALMT)'], // 26444
  ['compilada', 'atualizada'], // 20388
  ['compilada', 'texto mantido pelo Banco Central do Brasil no portal de normativos, com as alterações incorporadas e a redação revogada tachada quando houve alteração; não substitui a publicação no Diário Oficial da União'], // 10699
  ['compilada', 'texto compilado do Catálogo de Legislação Municipal da Prefeitura de São Paulo, com a redação anterior tachada onde a fonte a mantém; a fonte declara que não substitui o original publicado no Diário Oficial da Cidade'], // 6737
  ['compilada', 'caderno consolidado do tribunal'], // 2542
  ['compilada', 'compilada (texto vigente)'], // 2301
  ['compilada', 'texto consolidado pela fonte, que não publica o texto original desta norma; notas de alteração e revogação da fonte permanecem no corpo; texto da Biblioteca Jurídica da Prefeitura de Campinas (bibjuri), que não substitui o publicado no Diário Oficial do Município'], // 277
  ['compilada', 'Texto compilado da ALMT, atualizado até EC 122, D.O. de 08/04/2026'], // 1
  ['incerta', 'texto do Portal de Legislação da Bahia'], // 39925
  ['incerta', 'texto anotado da ALESC'], // 39757
  ['incerta', 'HTML do sistema de legislação da Assembleia (compilado quando disponível)'], // 38767
  ['incerta', 'PDF do Banco de Leis da ALEPA'], // 30395
  ['incerta', 'texto da base de legislação da Governadoria (pode conter alterações incorporadas)'], // 22987
  ['incerta', 'PDF da Assembleia Legislativa (pode conter texto compilado)'], // 17575
  ['incerta', 'HTML do Sistema LEGIS (edição e compilação não verificadas)'], // 16777
  ['incerta', 'texto do portal do CONFAZ (www.confaz.fazenda.gov.br), com as notas de alteração, prorrogação e revogação que o portal acrescenta ao ato; não substitui a publicação no Diário Oficial da União'], // 15741
  ['incerta', 'Camada textual integral do PDF oficial; edição e compilação não verificadas'], // 10970
  ['incerta', 'Banco Nacional de Precedentes do CNJ'], // 7148
  ['incerta', 'texto integral do e-Legis'], // 4425
  ['incerta', 'Edição de 2023, atualizada até a Emenda Regimental n. 58/2022; emendas posteriores não constam.'], // 1
  ['incerta', 'Texto atualizado da ALMG; anotações identificadas até Emenda à Constituição 122, de 15/04/2026; data-limite global não declarada'], // 1
  ['incerta', 'redação vigente identificada no portal oficial, atualizada até a Emenda88 de16/12/2025, publicada noDOM8693 de05/01/2026; notas de revogação/suspensão preservadas; não certifica atualização além do snapshot'], // 1
  ['sem_texto', 'ficha do catálogo da ALESC, sem o texto do ato'], // 10924
];

/** A regra anterior: sem uma destas palavras no campo, o aviso dizia que o texto não é a versão compilada. */
const REGRA_ANTERIOR = /compilad|atualizad|vigente|consolidad/i;

// Arquivos do acervo de 2026-12-06, inteiros.
const CAMPINAS_ORIGINAL = 'municipais/SP/campinas/decretos/1966/decretos-2808-1966-sapl-30709.md';
const BCB_COMPILADA = 'reguladores/bcb/cartas-circulares/2013/carta-circ-3594-2013.md';

const ARQUIVOS: Record<string, string> = {
  [CAMPINAS_ORIGINAL]: [
    '---',
    'titulo: "Decreto nº 2.808, de 24 de maio de 1966"',
    'tipo: "Decreto"',
    'tipo_na_fonte: "Decreto"',
    'numero: "2808"',
    'data: "1966-05-24"',
    'municipio: "Campinas"',
    'uf: "SP"',
    'codigo_ibge: "3509502"',
    'versao_texto: "texto original (não consolidado); texto da Biblioteca Jurídica da Prefeitura de Campinas (bibjuri), que não substitui o publicado no Diário Oficial do Município"',
    'publicacao: ""',
    'fonte: "https://sapl.campinas.sp.leg.br/norma/30709"',
    'fonte_texto: "https://bibjuri.campinas.sp.gov.br/index/visualizaroriginal/id/97669"',
    'sha256_fonte: "98c867dd9e374e6e8293f3647f0d9ee7ba64bc6567d6d02106b08578f8dac7f9"',
    'sha256_texto: "183a2a00e97999704e508f7aee1f95c12d718614b9732b2d01bd4ae45fb940b4"',
    'baixado_em: "2026-11-01"',
    '---',
    '',
    '# Decreto nº 2.808, de 24 de maio de 1966',
    '',
    'DECRETO Nº 2.808 DE 24 DE MAIO DE 1966',
    '',
    'Revoga o Decreto nº 2.789, de 20 de abril de 1966.',
    '',
    'O Prefeito Municipal de Campinas, usando de sutis atribuições legais,',
    '',
    'DECRETA:',
    '',
    '**Art. 1º** Fica revogado, em seu inteiro teor, o Decreto de número 2.789, de 20 de abril de 1966, que alterou o Orçamento Analítico da Despesa.',
    '',
    '**Art. 2º** Este decreto entrará em vigor na data de sua publicação, revogadas as disposições em contrário.',
    '',
    'Campinas, 24 de maio de 1966.',
    '',
    'RUY HELLMEISTER NOVAES  ',
    'Prefeito de Campinas',
    '',
    'Publicado no Departamento do Expediente, da Prefeitura Municipal, na data supra.',
    '',
    'DEOCLÉSIO LÉO CHIACCHIO  ',
    'Diretor do D.E.',
    '',
  ].join('\n'),
  [BCB_COMPILADA]: [
    '---',
    'titulo: "Carta Circular nº 3.594, de 22 de abril de 2013"',
    'orgao: "Banco Central do Brasil"',
    'tipo: "Carta Circular"',
    'tipo_na_fonte: "Carta Circular"',
    'numero: "3594"',
    'data: 2013-04-22',
    'ementa: "Esclarece acerca das disposições das Resoluções ns. 3.919, de 25 de novembro de 2010, e 4.196, de 15 de março de 2013."',
    'revogada: false',
    'versao_texto: "texto mantido pelo Banco Central do Brasil no portal de normativos, com as alterações incorporadas e a redação revogada tachada quando houve alteração; não substitui a publicação no Diário Oficial da União"',
    'publicacao: "Publicada no DOU de 23/4/2013, Seção 1, p. 38/39."',
    'data_publicacao: "2013-04-23"',
    'fonte: "https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Carta%20Circular&numero=3594"',
    'fonte_texto: "https://www.bcb.gov.br/api/conteudo/app/normativos/exibenormativo?p1=Carta%20Circular&p2=3594"',
    'sha256_fonte: "6d3589b66790fdac1d6f2b247be264a71214083f89699cccb92a32fcb0300c47"',
    'baixado_em: 2026-11-20',
    '---',
    '# Carta Circular nº 3.594, de 22 de abril de 2013',
    '',
    'OBS: o inteiro teor desta carta-circular está disponível no endereço eletrônico http://www.bcb.gov.br/?ESPECIALNOR.',
    '',
  ].join('\n'),
};

function registro(caminho: string): RegistroNorma {
  const lido = registroDaNorma(caminho, ARQUIVOS[caminho] ?? '', false);
  if (lido === null) throw new Error(`fixture inválida: ${caminho}`);
  return lido;
}

describe('classe da versão do texto', () => {
  it.each(VALORES_DO_ACERVO)('%s: %s', (classe, valor) => {
    expect(classificarVersaoDoTexto(valor)).toBe(classe);
  });

  it('a tabela tem valores das quatro classes', () => {
    expect([...new Set(VALORES_DO_ACERVO.map(([classe]) => classe))].sort()).toEqual(['compilada', 'incerta', 'original', 'sem_texto']);
  });

  it('a compilação negada vale como texto original, e a palavra "original" numa ressalva não', () => {
    // "não consolidado" tem a palavra que a regra anterior lia como texto compilado.
    expect(classificarVersaoDoTexto('texto original (não consolidado)')).toBe('original');
    expect(classificarVersaoDoTexto('texto não compilado')).toBe('original');
    expect(classificarVersaoDoTexto('PDF da versão publicada, sem as alterações posteriores')).toBe('original');
    // A ressalva vem depois do ponto e vírgula: o texto continua compilado.
    expect(classificarVersaoDoTexto('texto compilado; não substitui o original publicado no Diário Oficial')).toBe('compilada');
    // Na primeira oração, vale a marca que vem primeiro.
    expect(classificarVersaoDoTexto('texto consolidado pela fonte, que não publica o texto original desta norma')).toBe('compilada');
    expect(classificarVersaoDoTexto('texto original do decreto que aprova a consolidação')).toBe('original');
  });

  it('a compilação com ressalva fica incerta, em qualquer oração do campo', () => {
    expect(classificarVersaoDoTexto('compilada')).toBe('compilada');
    expect(classificarVersaoDoTexto('compilada (pode conter redação antiga)')).toBe('incerta');
    expect(classificarVersaoDoTexto('compilada; atualização posterior não verificada')).toBe('incerta');
    expect(classificarVersaoDoTexto('compilada; não certifica atualização posterior')).toBe('incerta');
    expect(classificarVersaoDoTexto('')).toBe('incerta');
  });

  it('a marca de compilação fora da primeira oração não basta para dispensar o aviso', () => {
    // Nos arquivos do SAPL, depois do ponto e vírgula vem a observação livre da Câmara, que nem sempre fala deste texto.
    expect(classificarVersaoDoTexto('texto integral anexado no SAPL municipal; 1. O texto compilado não considera as alterações expressas no artigo 1º desta norma, referentes aos parágrafos 1º, 2º e 3º do art. 85, da Lei Orgânica Municipal, em razão de sua ineficácia, por somente reproduzir o texto vigente.\r\n\r\n2. As revogações não expressas nesta norma foram consideradas no texto compilado em atenção ao disposto no parágrafo 1º do artigo 2º do Decreto-Lei 4.657/1942 (Lei de Introdução às normas do Direito Brasileiro).')).toBe('incerta');
    // O mesmo corte deixa incerta esta Constituição estadual, que diz ser compilada só na segunda oração.
    expect(classificarVersaoDoTexto('10ª edição, 2024; texto compilado até EC 137, de 26/06/2024')).toBe('incerta');
  });
});

describe('aviso da versão do texto', () => {
  it('não avisa no texto compilado e diz o que o campo informa nas outras classes', () => {
    expect(avisoDaVersaoDoTexto('compilada (Legisla Goiás)')).toBeNull();
    expect(avisoDaVersaoDoTexto('original')).toBe('O texto não é a versão compilada (versao_texto: "original"); alterações posteriores podem faltar.');
    expect(avisoDaVersaoDoTexto('texto anotado da ALESC')).toBe(
      'Não há garantia de que o texto é a versão compilada (versao_texto: "texto anotado da ALESC"); alterações posteriores podem faltar.',
    );
    expect(avisoDaVersaoDoTexto('ficha do catálogo da ALESC, sem o texto do ato')).toBe(
      'O arquivo não traz o texto do ato (versao_texto: "ficha do catálogo da ALESC, sem o texto do ato").',
    );
    expect(avisoDaVersaoDoTexto(null)).toBe('A fonte não informa a versão do texto.');
  });

  it('corrige os dois erros da regra anterior nos valores do acervo', () => {
    // A regra anterior não avisava nestes valores, que não garantem o texto compilado.
    const semAvisoAntes = [
      'texto original (não consolidado); texto da Biblioteca Jurídica da Prefeitura de Campinas (bibjuri), que não substitui o publicado no Diário Oficial do Município',
      'HTML do sistema de legislação da Assembleia (compilado quando disponível)',
      'PDF da Assembleia Legislativa (pode conter texto compilado)',
    ];
    for (const valor of semAvisoAntes) {
      expect(REGRA_ANTERIOR.test(valor), valor).toBe(true);
      expect(avisoDaVersaoDoTexto(valor), valor).not.toBeNull();
    }
    expect(avisoDaVersaoDoTexto(semAvisoAntes[0] ?? '')).toContain('O texto não é a versão compilada');
    expect(avisoDaVersaoDoTexto(semAvisoAntes[1] ?? '')).toContain('Não há garantia de que o texto é a versão compilada');
    // E avisava "não é a versão compilada" nestes, que são texto compilado.
    const comAvisoAntes = [
      'texto mantido pelo Banco Central do Brasil no portal de normativos, com as alterações incorporadas e a redação revogada tachada quando houve alteração; não substitui a publicação no Diário Oficial da União',
      'redação atual (PDF gerado pela ALMT)',
    ];
    for (const valor of comAvisoAntes) {
      expect(REGRA_ANTERIOR.test(valor), valor).toBe(false);
      expect(avisoDaVersaoDoTexto(valor), valor).toBeNull();
    }
  });

  it('corta no aviso um campo longo', () => {
    const longo = VALORES_DO_ACERVO.map(([, valor]) => valor).find((valor) => valor.includes('Nova Friburgo')) ?? '';
    expect(longo.length).toBeGreaterThan(300);
    const aviso = avisoDaVersaoDoTexto(longo) ?? '';
    expect(aviso.startsWith('O texto não é a versão compilada (versao_texto: "texto integral anexado no SAPL da Câmara Municipal de Nova Friburgo')).toBe(true);
    expect(aviso.endsWith('…"); alterações posteriores podem faltar.')).toBe(true);
    expect(aviso.length).toBeLessThan(400);
  });

  it('nos avisos da norma, o decreto de Campinas é texto original e a carta circular do Banco Central é texto compilado', () => {
    const campinas = registro(CAMPINAS_ORIGINAL);
    expect(campinas.versaoTexto).toBe(
      'texto original (não consolidado); texto da Biblioteca Jurídica da Prefeitura de Campinas (bibjuri), que não substitui o publicado no Diário Oficial do Município',
    );
    expect(avisosDaNorma(campinas)).toContain(
      'O texto não é a versão compilada (versao_texto: "texto original (não consolidado); texto da Biblioteca Jurídica da Prefeitura de Campinas (bibjuri), ' +
        'que não substitui o publicado no Diário Oficial do Município"); alterações posteriores podem faltar.',
    );
    const bcb = registro(BCB_COMPILADA);
    expect(bcb.versaoTexto).toContain('com as alterações incorporadas');
    expect(avisosDaNorma(bcb).join(' ')).not.toContain('versão compilada');
    expect(avisosDaNorma(bcb).join(' ')).not.toContain('versao_texto');
  });
});
