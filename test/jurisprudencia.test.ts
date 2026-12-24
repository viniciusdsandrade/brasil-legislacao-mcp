import { describe, expect, it } from 'vitest';
import { analisarReferencia } from '../src/core/citacao.js';
import { avisosDoArquivo, analisarDocumento } from '../src/core/documento.js';
import { registroDaNorma } from '../src/core/indexacao.js';
import { chaveDeTipo, chaveDeTribunal, lerTribunal, rotuloDeChave } from '../src/core/vocabulario.js';

describe('tribunais', () => {
  it.each([
    ['TJ-SP', 'tjsp'],
    ['TJ/SP', 'tjsp'],
    ['do TJSP', 'tjsp'],
    ['TJDF', 'tjdft'],
    ['TJDFT', 'tjdft'],
    ['TRF4', 'trf4'],
    ['TRF da 4ª Região', 'trf4'],
    ['TRT-2', 'trt2'],
    ['TRT da 15ª Região', 'trt15'],
    ['STF', 'stf'],
    ['da TNU', 'tnu'],
  ])('lê %s como %s', (texto, chave) => {
    expect(lerTribunal(texto)).toBe(chave);
  });

  it('o filtro de um tribunal desconhecido fica com o texto', () => {
    expect(lerTribunal('Tribunal Marítimo')).toBeNull();
    expect(chaveDeTribunal('Tribunal Marítimo')).toBe('tribunal-maritimo');
    expect(chaveDeTribunal('TJ SP')).toBe('tjsp');
  });
});

describe('citações de julgados', () => {
  it.each([
    ['IRDR 13 do TJSP', 'irdr', '13', 'tjsp'],
    ['IRDR nº 1 do TRF da 4ª Região', 'irdr', '1', 'trf4'],
    ['IAC 5 do STJ', 'iac', '5', 'stj'],
    ['PUIL 1 do STJ', 'puil', '1', 'stj'],
    ['ADI 4.277', 'adi', '4277', 'stf'],
    ['ADPF nº 132', 'adpf', '132', 'stf'],
    ['ADC 43', 'adc', '43', 'stf'],
    ['ADO 26', 'ado', '26', 'stf'],
    ['ADI 100 do TJSP', 'adi', '100', 'tjsp'],
    ['Precedente Normativo 119 do TST', 'precedente-normativo', '119', 'tst'],
    ['Ação direta de inconstitucionalidade por omissão 26', 'ado', '26', 'stf'],
  ])('%s', (citacao, pasta, numero, tribunal) => {
    expect(analisarReferencia(citacao)).toMatchObject({ forma: 'citacao', esfera: 'jurisprudencia', pastas: [pasta], numero, tribunal });
  });

  it.each([
    ['OJ 384 da SDI-1', 'SDI1-384'],
    ['OJ nº 384 da SBDI-1 do TST', 'SDI1-384'],
    ['OJ SDI-2 99', 'SDI2-99'],
    ['OJ 5 da SDC', 'SDC-5'],
    ['OJ transitória 37 da SDI-1', 'SDI1T-37'],
    ['Orientação Jurisprudencial 1 do Tribunal Pleno', 'TP/OE-1'],
    // Sem a seção, a citação não aponta para uma orientação só.
    ['OJ 384', null],
  ])('%s tem o número %s', (citacao, numero) => {
    expect(analisarReferencia(citacao)).toMatchObject({ tribunal: 'tst', pastas: ['orientacao-jurisprudencial'], numero });
  });

  it('a súmula aceita os tribunais regionais e de justiça', () => {
    expect(analisarReferencia('Súmula 10 do TRF da 4ª Região')).toMatchObject({ pastas: ['sumulas'], numero: '10', tribunal: 'trf4' });
    expect(analisarReferencia('Súmula 5 do TJ-SP')).toMatchObject({ tribunal: 'tjsp' });
  });
});

describe('atos institucionais e complementares', () => {
  it('lê o nome e a sigla, e separa o Ato do Comando Supremo da Revolução pelo tipo', () => {
    for (const citacao of ['AI-5', 'AI 5', 'AI nº 5', 'Ato Institucional nº 5']) {
      expect(analisarReferencia(citacao), citacao).toMatchObject({ pastas: ['atos-institucionais'], numero: '5', tipo: 'ato institucional' });
    }
    expect(analisarReferencia('Ato do Comando Supremo da Revolução nº 5')).toMatchObject({
      pastas: ['atos-institucionais'],
      numero: '5',
      tipo: 'ato do comando supremo da revolucao',
    });
    expect(analisarReferencia('Ato Complementar nº 38')).toMatchObject({ pastas: ['atos-complementares'], numero: '38', tipo: null });
    // Agravo de instrumento, que tem a mesma sigla, tem número longo.
    expect(analisarReferencia('AI 791292')).toBeNull();
  });
});

describe('vocabulário novo do acervo', () => {
  it('reconhece os tipos e as siglas', () => {
    expect(chaveDeTipo('Ato Institucional')).toBe('atos-institucionais');
    expect(chaveDeTipo('ai')).toBe('atos-institucionais');
    expect(chaveDeTipo('Carta Régia')).toBe('alvaras-e-cartas');
    expect(chaveDeTipo('oj')).toBe('orientacao-jurisprudencial');
    expect(chaveDeTipo('Assunção de competência')).toBe('iac');
    expect(rotuloDeChave('irdr')).toBe('Incidente de resolução de demandas repetitivas (IRDR)');
  });
});

describe('ementa dos julgados', () => {
  const ementaDe = (caminho: string, corpo: string): string | null | undefined =>
    registroDaNorma(caminho, `---\ntitulo: "Julgado"\ntribunal: "STF"\n---\n${corpo}`, false)?.ementa;

  it('no controle concentrado, vale a ementa da decisão de mérito, e não a dos embargos', () => {
    const bloco = (decisao: string, textoEmenta: string): string => `\`\`\`json\n${JSON.stringify({ decisao, textoEmenta }, null, 2)}\n\`\`\`\n`;
    const corpo = `# ADI nº 1 do STF\n\n## Registro original do CNJ\n\n${bloco('EMBARGOS_DE_DECLARACAO', 'Embargos rejeitados por falta de omissão no acórdão.')}\n${bloco('MERITO', 'É inconstitucional a lei estadual que trata de direito civil.')}`;
    expect(ementaDe('jurisprudencia/stf/controle-concentrado/adi-1.md', corpo)).toBe('É inconstitucional a lei estadual que trata de direito civil.');
  });

  it('num verbete do TST, junta o assunto e o enunciado em vigor, sem a publicação nem o histórico', () => {
    const corpo = [
      '# Súmula nº 331 do TST',
      '',
      '**SUM-331 CONTRATO DE PRESTAÇÃO DE SERVIÇOS. LEGALIDADE (item I cancelado) – Res. 225/2025, DEJT divulgado em 30.06.2025**',
      '',
      '~~I - A contratação de trabalhadores por empresa interposta é ilegal.~~',
      '',
      'II - A contratação irregular de trabalhador não gera vínculo de emprego com a Administração.',
      '',
      '## Histórico',
      '',
      'Súmula mantida - Res. 121/2003.',
    ].join('\n');
    expect(ementaDe('jurisprudencia/tst/sumulas/sumula-331.md', corpo)).toBe(
      'CONTRATO DE PRESTAÇÃO DE SERVIÇOS. LEGALIDADE. II - A contratação irregular de trabalhador não gera vínculo de emprego com a Administração.',
    );
  });
});

describe('avisos dos conversores', () => {
  it('acha o OCR e a falta de texto nas formas novas', () => {
    const analise = (linha: string): ReturnType<typeof analisarDocumento> => analisarDocumento({}, `# Norma\n\n${linha}\n\n**Art. 1º** Texto.\n`);
    expect(analise('> Texto extraído da camada textual do PDF oficial; pode ter erros de reconhecimento.').ocr).toBe(true);
    // A camada de texto de um PDF que nasceu digital não é OCR.
    expect(analise('> Texto extraído da camada textual do PDF oficial.').ocr).toBe(false);
    // Só com o aviso no corpo, a norma fica sem texto.
    expect(analisarDocumento({}, '# Lei\n\n> O e-Legis não traz o texto desta norma, só o título.\n').semTexto).toBe(true);
  });

  it('separa os avisos que valem para o arquivo inteiro das outras citações', () => {
    expect(
      avisosDoArquivo([
        '# Norma',
        '> Data incerta: o fecho e a epígrafe têm datas diferentes.',
        '> O texto termina aqui na fonte.',
        '> Citação de outra lei que o artigo transcreve.',
        '> Data incerta: o fecho e a epígrafe têm datas diferentes.',
      ]),
    ).toEqual(['Data incerta: o fecho e a epígrafe têm datas diferentes.', 'O texto termina aqui na fonte.']);
  });
});
