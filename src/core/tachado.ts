import { separarCabecalho } from './cabecalho.js';

export interface ResultadoTachado {
  texto: string;
  removidos: number;
}

/** Linha de um arquivo que casa com a busca fora das redações tachadas. */
export interface OcorrenciaSemTachado {
  /** Número da linha no arquivo, a partir de 1. */
  linha: number;
  /** A linha, sem os trechos tachados. */
  trecho: string;
}

const HTML_TACHADO = /<(del|s|strike)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
/** Separa parágrafos e guarda o separador (índices ímpares do split). */
const SEPARADOR_DE_PARAGRAFO = /(\n[ \t]*\n)/;
const PAR_DE_TACHADO = /~~([\s\S]*?)~~/g;

/** Mantém só as quebras de linha de um trecho, para não mudar a numeração das linhas. */
function soQuebras(trecho: string): string {
  return trecho.replace(/[^\n]/g, '');
}

/**
 * Remove as redações tachadas: `~~texto~~` (html2md fora de tabelas) e `<del>`, `<s>`,
 * `<strike>` (dentro de tabelas HTML). O número de linhas do texto não muda.
 *
 * Um par de `~~` só vale dentro do mesmo parágrafo. Um parágrafo com número ímpar de
 * marcas (ruído de OCR, por exemplo) fica como está: sem par seguro, nada é apagado.
 */
export function removerTachado(texto: string): ResultadoTachado {
  let removidos = 0;
  const semHtml = texto.replace(HTML_TACHADO, (trecho) => {
    removidos += 1;
    return soQuebras(trecho);
  });
  const partes = semHtml.split(SEPARADOR_DE_PARAGRAFO).map((parte, indice) => {
    if (indice % 2 === 1) return parte;
    const marcas = parte.split('~~').length - 1;
    if (marcas === 0 || marcas % 2 === 1) return parte;
    return parte.replace(PAR_DE_TACHADO, (trecho, miolo: string) => {
      if (miolo.trim() === '') return trecho;
      removidos += 1;
      return soQuebras(miolo);
    });
  });
  return { texto: partes.join(''), removidos };
}

/** Verdadeiro quando a linha é só tachado (com espaços e marcas de ênfase). */
export function linhaSoTachada(linha: string): boolean {
  const semMarcas = linha.trim().replace(/^[*_]+|[*_]+$/g, '');
  return semMarcas.startsWith('~~') && semMarcas.endsWith('~~') && semMarcas.length > 4;
}

/** Tira as marcas `~~` de uma linha, para ler o rótulo de uma redação tachada. */
export function semMarcasDeTachado(linha: string): string {
  return linha.replace(/~~/g, '');
}

/**
 * Arruma o texto para exibir: tira linhas que ficaram só com marcas de ênfase
 * depois da remoção e junta linhas em branco repetidas.
 */
export function arrumarParaExibir(texto: string): string {
  return texto
    .split('\n')
    .map((linha) => (/^[\s*_\\]*$/.test(linha) ? '' : linha.replace(/[ \t]+$/g, '')))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Procura os padrões no arquivo de uma norma sem as redações tachadas. Cada padrão precisa casar
 * em alguma linha, como na busca do ripgrep. Devolve a primeira linha que casa com algum padrão,
 * ou null quando algum padrão só casa em redação tachada.
 *
 * O cabeçalho entra como está: o tachado só existe no corpo. Os padrões não podem ter as marcas
 * `g` nem `y`, que guardam a posição da última busca.
 */
export function ocorrenciaSemTachado(conteudo: string, padroes: readonly RegExp[]): OcorrenciaSemTachado | null {
  const normal = (conteudo.startsWith('\uFEFF') ? conteudo.slice(1) : conteudo).replace(/\r\n?/g, '\n');
  const todas = normal.split('\n');
  // A remoção do tachado não muda o número de linhas: as linhas antes do corpo são as do cabeçalho.
  const doCorpo = removerTachado(separarCabecalho(normal).corpo).texto.split('\n');
  const linhas = todas.slice(0, todas.length - doCorpo.length).concat(doCorpo);
  const faltam = new Set(padroes);
  let primeira: OcorrenciaSemTachado | null = null;
  for (let indice = 0; indice < linhas.length && faltam.size > 0; indice += 1) {
    const linha = linhas[indice] ?? '';
    if (linha === '') continue;
    for (const padrao of faltam) {
      if (!padrao.test(linha)) continue;
      faltam.delete(padrao);
      primeira ??= { linha: indice + 1, trecho: linha };
    }
  }
  return faltam.size === 0 ? primeira : null;
}
