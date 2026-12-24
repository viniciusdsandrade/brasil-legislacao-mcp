import { normalizarChave, textoOuNulo } from './texto.js';
import type { Cabecalho, VigenciaNaFonte } from './tipos.js';

/** Valores do legislationLegalForce da fonte, sem maiúsculas nem separadores. */
const FORCA_LEGAL: Readonly<Record<string, VigenciaNaFonte>> = {
  inforce: 'em_vigor',
  notinforce: 'sem_vigor',
  partiallyinforce: 'parcial',
};

/**
 * Lê o campo `forca_legal_fonte` do cabeçalho: uma lista JSON com o legislationLegalForce da
 * fonte oficial, por exemplo ["NotInForce"]. Uma lista vazia quer dizer que a fonte não
 * informa. Valores diferentes na mesma lista viram "parcial".
 */
export function vigenciaNaFonte(valor: unknown): VigenciaNaFonte | null {
  const texto = textoOuNulo(valor);
  if (texto === null) return null;
  let lido: unknown;
  try {
    lido = JSON.parse(texto);
  } catch {
    lido = texto;
  }
  const lidas = new Set<VigenciaNaFonte>();
  for (const item of Array.isArray(lido) ? (lido as unknown[]) : [lido]) {
    if (typeof item !== 'string') continue;
    const vigencia = FORCA_LEGAL[item.replace(/[^A-Za-z]/g, '').toLowerCase()];
    if (vigencia !== undefined) lidas.add(vigencia);
  }
  const [unica] = [...lidas];
  if (unica === undefined) return null;
  return lidas.size === 1 ? unica : 'parcial';
}

/**
 * Vigência que a fonte informa: o campo `vigente_fonte` (true ou false) ou, sem ele, o campo
 * `forca_legal_fonte`. A Receita Federal, a Câmara (medidas provisórias) e os portais dos
 * estados dão o primeiro; a base do Senado dá o segundo.
 */
export function vigenciaDoCabecalho(cabecalho: Cabecalho): VigenciaNaFonte | null {
  if (cabecalho['vigente_fonte'] === false) return 'sem_vigor';
  return vigenciaNaFonte(cabecalho['forca_legal_fonte']) ?? (cabecalho['vigente_fonte'] === true ? 'em_vigor' : null);
}

/** Situação que tira a norma inteira de vigor, pelo começo do texto. É a regra REVOGADA do site do acervo. */
const SITUACAO_DE_FIM =
  /^(?:revogad|cancelad|anulad|caducad|extint|declarad[ao] (?:a )?inconstitucional|sem efeito|tornad[ao] sem efeito)/;

/**
 * Verdadeiro quando o cabeçalho diz que a norma inteira saiu de vigor. É a regra sem_vigor do
 * site do acervo (scripts/catalogo_site.py), para o servidor e o site darem a mesma resposta:
 * - `revogada: true` ou `vigente_fonte: false`;
 * - NotInForce na base do Senado, menos com `revogada: false`, que é a exceção conferida à mão:
 *   a revogação foi desfeita, e a base não registrou;
 * - `situacao` que começa por uma palavra de fim ("Cancelado", "Declarada inconstitucional"),
 *   sem "parcial". O campo `situacao_fonte` do CONFAZ fica de fora: ele fala muitas vezes de uma
 *   cláusula só ("Revogada a alínea g do item 1").
 */
export function semVigorNoCabecalho(cabecalho: Cabecalho): boolean {
  const revogada = cabecalho['revogada'];
  if (revogada === true || cabecalho['vigente_fonte'] === false) return true;
  if (revogada !== false && vigenciaNaFonte(cabecalho['forca_legal_fonte']) === 'sem_vigor') return true;
  const situacao = textoOuNulo(cabecalho['situacao']);
  if (situacao === null) return false;
  const chave = normalizarChave(situacao);
  return SITUACAO_DE_FIM.test(chave) && !chave.includes('parcial');
}

/** "Sem revogação expressa", "Não consta revogação expressa": a fonte diz que a norma não foi revogada. */
const SEM_REVOGACAO = /\b(?:sem|n[ãa]o\s+(?:consta|h[áa]|possui))\s+revoga[çc][ãa]o(?:\s+expressa)?/giu;
/** Situações do cabeçalho que tiram a norma de vigor, no todo ou em parte. O campo é texto livre. */
const FALA_DE_FIM =
  /revog|sem efic|cancelad|inconstitucional|n[ãa]o vigente|n[ãa]o entrou em vigor|caduc|rejeitad|prejudicad|sem efeito|efeitos cessados|suspens|sustad|anulad|insubsist|insubisist|extint/i;

/** Verdadeiro quando a situação informada pela fonte merece aviso. */
export function situacaoPedeAviso(situacao: string): boolean {
  return FALA_DE_FIM.test(situacao.replace(SEM_REVOGACAO, ' '));
}
