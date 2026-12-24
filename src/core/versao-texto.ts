import { dobrar, truncar } from './texto.js';

/**
 * O que o campo `versao_texto` do cabeçalho diz sobre o texto:
 * - compilada: o texto traz as alterações posteriores;
 * - original: o texto é o da publicação, sem as alterações posteriores;
 * - incerta: o cabeçalho não garante nem uma coisa nem outra;
 * - sem_texto: o arquivo não traz o texto do ato.
 */
export const CLASSES_DE_VERSAO = ['compilada', 'original', 'incerta', 'sem_texto'] as const;
export type ClasseDeVersao = (typeof CLASSES_DE_VERSAO)[number];

const MAX_VERSAO_NO_AVISO = 300;

/** "ficha do catálogo da ALESC, sem o texto do ato". */
const SEM_TEXTO = /\bsem o texto\b/;
/** A compilação negada: "texto original (não consolidado)", "sem as alterações posteriores". */
const COMPILACAO_NEGADA =
  /\bnao (?:e |esta |foi |sao |estao |foram )?(?:compilad|consolidad|atualizad)[a-z]*|\bsem (?:as )?alteracoes(?: posteriores)?\b/g;
/** Fica no lugar de uma compilação negada, para ela valer como marca de texto original. */
const NEGADA = '\u0001';
const MARCA_DE_ORIGINAL = /\u0001|\b(?:origina(?:l|is)|historic[oa]s?|republica(?:cao|coes|d[oa]s?)|retifica(?:cao|coes|d[oa]s?))\b/;
const MARCA_DE_COMPILADA =
  /\b(?:compilad[oa]s?|compilacao|consolidad[oa]s?|consolidacao|atualizad[oa]s?|vigentes?|(?:redacao|texto|versao) atual|alteracoes incorporadas)\b/;
/**
 * O cabeçalho diz que a compilação é possível, que ninguém a conferiu ou que ela parou numa data:
 * "compilado quando disponível", "compilação não verificada", "emendas posteriores não constam".
 */
const RESSALVA =
  /\bpodem? (?:conter|trazer|ter)\b|\bquando disponivel\b|\bnao (?:foi |foram |esta |estao )?(?:verificad|declarad|certificad|identificad)[a-z]*|\bnao certifica\b|\bsem certifica[a-z]*|\bnao constam?\b/;

/**
 * Classifica o campo `versao_texto`. O campo é texto livre, com milhares de valores diferentes no acervo.
 *
 * A natureza do texto vem na primeira oração, antes do primeiro ponto e vírgula: as outras são
 * ressalvas ("não substitui o original publicado no Diário Oficial"). Nela vale a primeira marca:
 * "texto consolidado pela fonte, que não publica o texto original" é compilada. Uma marca de
 * compilação negada vale como original, e uma marca de compilação com ressalva em qualquer oração
 * fica incerta. Sem marca nenhuma ("texto do Portal de Legislação da Bahia"), a versão é incerta.
 */
export function classificarVersaoDoTexto(versaoTexto: string): ClasseDeVersao {
  const texto = dobrar(versaoTexto);
  if (SEM_TEXTO.test(texto)) return 'sem_texto';
  const oracao = (texto.split(';')[0] ?? '').replace(COMPILACAO_NEGADA, NEGADA);
  const original = MARCA_DE_ORIGINAL.exec(oracao);
  const compilada = MARCA_DE_COMPILADA.exec(oracao);
  if (original !== null && (compilada === null || original.index < compilada.index)) return 'original';
  if (compilada === null) return 'incerta';
  return RESSALVA.test(texto) ? 'incerta' : 'compilada';
}

/** Aviso sobre a versão do texto para as respostas de leis_obter, ou null quando o texto é a versão compilada. */
export function avisoDaVersaoDoTexto(versaoTexto: string | null): string | null {
  if (versaoTexto === null) return 'A fonte não informa a versão do texto.';
  const citada = `versao_texto: "${truncar(versaoTexto, MAX_VERSAO_NO_AVISO)}"`;
  switch (classificarVersaoDoTexto(versaoTexto)) {
    case 'compilada':
      return null;
    case 'original':
      return `O texto não é a versão compilada (${citada}); alterações posteriores podem faltar.`;
    case 'sem_texto':
      return `O arquivo não traz o texto do ato (${citada}).`;
    case 'incerta':
      return `Não há garantia de que o texto é a versão compilada (${citada}); alterações posteriores podem faltar.`;
  }
}
