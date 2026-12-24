/** Esferas do acervo, na ordem de preferência usada para desempate. */
export const ESFERAS = [
  'constituicao',
  'federal',
  'estaduais',
  'municipais',
  'reguladores',
  'jurisprudencia',
  'tratados',
] as const;

export type Esfera = (typeof ESFERAS)[number];

export function ehEsfera(valor: string): valor is Esfera {
  return (ESFERAS as readonly string[]).includes(valor);
}

/** Dados que o caminho de uma norma revela. */
export interface InfoCaminho {
  caminho: string;
  esfera: Esfera;
  uf: string | null;
  municipio: string | null;
  orgao: string | null;
  tribunal: string | null;
  pasta: string | null;
  anoPasta: number | null;
}

export type ValorCabecalho = string | boolean | null;
export type Cabecalho = Record<string, ValorCabecalho>;

/**
 * Vigência que a fonte oficial informa: o campo `vigente_fonte` do cabeçalho (true ou false) ou o
 * campo `forca_legal_fonte` (legislationLegalForce da API do Senado: InForce, NotInForce ou
 * PartiallyInForce).
 */
export const VIGENCIAS_NA_FONTE = ['em_vigor', 'sem_vigor', 'parcial'] as const;
export type VigenciaNaFonte = (typeof VIGENCIAS_NA_FONTE)[number];

/** Uma norma como o índice a guarda. */
export interface Norma {
  caminho: string;
  esfera: Esfera;
  uf: string | null;
  municipio: string | null;
  orgao: string | null;
  tribunal: string | null;
  pasta: string | null;
  tipo: string | null;
  tipoChave: string | null;
  numero: string | null;
  numeroNormalizado: string | null;
  data: string | null;
  ano: number | null;
  titulo: string;
  ementa: string | null;
  ementaDerivada: boolean;
  situacao: string | null;
  revogada: boolean | null;
  /** Vigência segundo a fonte oficial. Null quando a fonte não informa. */
  vigenciaNaFonte: VigenciaNaFonte | null;
  /** O cabeçalho diz que a norma inteira saiu de vigor (semVigorNoCabecalho). O filtro revogada usa este campo. */
  semVigor: boolean;
  versaoTexto: string | null;
  fonte: string | null;
  baixadoEm: string | null;
  urn: string | null;
  ocr: boolean;
  semTexto: boolean;
  temTachado: boolean;
}

/** Norma pronta para gravação. `corpo` só existe quando o escopo indexa o corpo. */
export interface RegistroNorma extends Norma {
  corpo: string | null;
}

/** Filtro sobre os metadados do índice. Campo ausente não filtra. */
export interface FiltroNormas {
  esfera?: Esfera | undefined;
  uf?: string | undefined;
  municipio?: string | undefined;
  orgao?: string | undefined;
  tribunal?: string | undefined;
  tipoChave?: string | undefined;
  numeroNormalizado?: string | undefined;
  dataDe?: string | undefined;
  dataAte?: string | undefined;
  /**
   * true: só as normas que o cabeçalho dá como fora de vigor (campo semVigor da norma). false:
   * tira essas normas; as normas sem informação de vigência continuam.
   */
  revogada?: boolean | undefined;
  /** Prefixo de caminho (pasta do recorte), sem barra final. */
  prefixo?: string | undefined;
}

export const DIMENSOES = ['esfera', 'tipo', 'uf', 'orgao', 'tribunal', 'municipio', 'decada'] as const;
export type Dimensao = (typeof DIMENSOES)[number];

export interface Contagem {
  valor: string;
  quantidade: number;
  rotulo?: string | undefined;
}

export interface EstadoIndice {
  versaoEsquema: number;
  commit: string | null;
  sincronizadoEm: string | null;
  remoto: string | null;
  ramo: string | null;
  escopo: string[];
  corpo: string[];
  total: number;
  porEsfera: Contagem[];
}

/**
 * Norma que o registro de pendências de integralidade do acervo lista: o arquivo ainda não foi
 * validado como completo. O estado diz o que falta: um anexo, uma imagem, parte do texto ou o
 * texto inteiro do ato.
 */
export interface Pendencia {
  caminho: string;
  /** Estado no registro, por exemplo "suplemento_ausente_na_transcricao". */
  estado: string;
  /** Motivo, nas palavras do registro. */
  motivo: string;
}

/** Quantas normas de um filtro têm a mesma pendência no registro: o mesmo estado e o mesmo motivo. */
export interface ContagemDePendencias {
  estado: string;
  motivo: string;
  quantidade: number;
}

/** Dados gerais do registro de pendências gravado no índice. */
export interface ResumoPendencias {
  /** Data do registro (AAAA-MM-DD), ou null. */
  data: string | null;
  /** Critério do registro, nas palavras dele, ou null. */
  criterio: string | null;
  /** Normas listadas no registro. */
  total: number;
}

/** O que uma norma faz com outra, com os nomes do acervo. A ordem dá o bit de cada tipo no índice: só acrescente no fim. */
export const TIPOS_DE_RELACAO = [
  'revoga',
  'altera',
  'acrescenta',
  'regulamenta',
  'retifica',
  'consolida',
  'sucede',
  'converte',
  'menciona',
] as const;
export type TipoDeRelacao = (typeof TIPOS_DE_RELACAO)[number];

/** recebidas: o que outras normas fizeram com esta. feitas: o que esta norma fez com outras. */
export const SENTIDOS_DE_RELACAO = ['recebidas', 'feitas'] as const;
export type SentidoDeRelacao = (typeof SENTIDOS_DE_RELACAO)[number];

/** Um ato de uma norma sobre outra. */
export interface AtoDaRelacao {
  tipo: TipoDeRelacao;
  /** O acervo cita a norma inteira, ou não diz o dispositivo. */
  inteira: boolean;
  /** Dispositivos por extenso, por exemplo "art. 5º, V". */
  dispositivos: string[];
}

/** O que uma norma faz com as outras, de uma linha dos arquivos _relacoes do acervo. */
export interface RegistroDeRelacoes {
  caminho: string;
  assuntos: string[];
  /** O acervo dá a norma como fora de vigor. */
  semVigor: boolean;
  alvos: Array<{ caminho: string; atos: AtoDaRelacao[] }>;
}

/** A outra norma de uma relação, com o que ela fez (recebidas) ou sofreu (feitas). */
export interface NormaRelacionada {
  caminho: string;
  /** Null quando a norma está fora do índice local. */
  titulo: string | null;
  /** Data do cabeçalho ou, fora do índice, a que o caminho traz: AAAA-MM-DD ou só o ano. */
  data: string | null;
  /** A outra norma está fora de vigor, segundo o índice ou o arquivo de relações. */
  semVigor: boolean;
  noIndice: boolean;
  atos: AtoDaRelacao[];
}

/** Quantas normas em cada sentido, por tipo de relação. */
export type ContagemDeRelacoes = Record<SentidoDeRelacao, Partial<Record<TipoDeRelacao, number>>>;

/** Autoria de uma norma, lida dos commits da base inicial. */
export interface Autoria {
  caminho: string;
  autor: string;
  coautores: string[];
  origem: string | null;
  commit: string;
}

/** Um commit da base inicial que acrescentou uma norma. */
export interface RegistroAutoria {
  commit: string;
  autor: string;
  coautores: string[];
  origem: string | null;
  fonte: string | null;
  /** Caminho no commit da base. Pode não existir mais no HEAD. */
  caminho: string;
}
