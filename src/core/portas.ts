import type {
  Autoria,
  Contagem,
  ContagemDePendencias,
  ContagemDeRelacoes,
  Dimensao,
  EstadoIndice,
  FiltroNormas,
  Norma,
  NormaRelacionada,
  Pendencia,
  RegistroAutoria,
  RegistroDeRelacoes,
  RegistroNorma,
  ResumoPendencias,
  SentidoDeRelacao,
  TipoDeRelacao,
} from './tipos.js';

/** Leitura do índice. O servidor só usa esta porta. */
export interface ConsultaIndice {
  /** Estado do índice, ou null quando o índice não existe. */
  estado(): EstadoIndice | null;
  buscar(parametros: {
    fts: string | null;
    filtro: FiltroNormas;
    limite: number;
    deslocamento: number;
  }): Norma[];
  /** Total da busca, até o teto. Acima do teto, devolve teto + 1. */
  contar(parametros: { fts: string | null; filtro: FiltroNormas; teto: number }): number;
  porCaminho(caminho: string): Norma | null;
  porCaminhos(caminhos: readonly string[], filtro: FiltroNormas): Norma[];
  porUrn(urn: string): Norma[];
  porReferencia(parametros: {
    pastas: readonly string[];
    numero: string;
    anos: readonly number[];
    data: string | null;
    esfera: string | null;
    uf: string | null;
    tribunal: string | null;
    limite: number;
  }): Norma[];
  facetas(parametros: { dimensao: Dimensao; fts: string | null; filtro: FiltroNormas; limite: number }): Contagem[];
  autoriaDe(caminho: string): Autoria | null;
  normasDoSignatario(parametros: { nome: string; limite: number; deslocamento: number }): {
    nome: string | null;
    normas: Norma[];
    total: number;
  };
  signatariosParecidos(nome: string, limite: number): string[];
  /** Caminhos dos arquivos _falhas.jsonl que o sync registrou. */
  arquivosDeFalhas(): string[];
  /** Normas do índice com autoria registrada. */
  contarComAutoria(): number;
  /** Pendência de integralidade de uma norma no registro do acervo, ou null. */
  pendenciaDe(caminho: string): Pendencia | null;
  /** Pendências de integralidade dos caminhos dados. Um caminho sem pendência fica de fora. */
  pendenciasDosCaminhos(caminhos: readonly string[]): Pendencia[];
  /** Normas do índice com pendência de integralidade dentro de um filtro. */
  contarPendencias(filtro: FiltroNormas): number;
  /** As mesmas normas, contadas por estado e motivo do registro. */
  contarPendenciasPorMotivo(filtro: FiltroNormas): ContagemDePendencias[];
  /** Data, critério e total do registro de pendências que o sync gravou. */
  resumoDasPendencias(): ResumoPendencias;
  /** Normas ligadas a esta num sentido, da mais recente para a mais antiga. Sem tipos, vale qualquer relação. */
  relacoesDe(parametros: {
    caminho: string;
    sentido: SentidoDeRelacao;
    tipos: readonly TipoDeRelacao[];
    limite: number;
    deslocamento: number;
  }): NormaRelacionada[];
  /** Quantas normas se ligam a esta num sentido, com algum dos tipos. */
  contarRelacionadas(parametros: { caminho: string; sentido: SentidoDeRelacao; tipos: readonly TipoDeRelacao[] }): number;
  /** Quantas normas se ligam a esta, por sentido e tipo. */
  contarRelacoes(caminho: string): ContagemDeRelacoes;
  /** Assuntos que o acervo dá à norma. */
  assuntosDe(caminho: string): string[];
  /** Normas que agem sobre outras no índice. Zero quer dizer que o índice não tem relações. */
  contarNormasComRelacoes(): number;
}

/** Escrita do índice. Só o comando sync usa esta porta. */
export interface GravadorIndice {
  lerMeta(chave: string): string | null;
  gravarMeta(valores: Record<string, string>): void;
  /** Apaga normas, autoria, falhas e metadados. */
  limpar(): void;
  gravarNormas(registros: readonly RegistroNorma[]): void;
  removerNormas(caminhos: readonly string[]): number;
  /**
   * Apaga normas, autoria e falhas fora dos pathspecs do escopo. Os arquivos de falhas em
   * falhasPermitidas ficam, mesmo fora dos pathspecs.
   */
  removerForaDoEscopo(pathspecs: readonly string[], falhasPermitidas?: readonly string[]): number;
  /** Apaga signatários sem nenhuma autoria. Devolve quantos apagou. */
  podarSignatarios(): number;
  gravarAutoria(registros: readonly RegistroAutoria[]): void;
  /** Liga a autoria cujo caminho da base sumiu à norma de mesma fonte. Devolve quantas ligou. */
  religarAutoria(): number;
  registrarFalhas(caminhos: readonly string[]): void;
  removerFalhas(caminhos: readonly string[]): void;
  /** Caminhos de normas indexadas sob um pathspec (arquivo ou pasta). */
  caminhosSob(pathspec: string): string[];
  /** Arquivos _falhas.jsonl registrados sob um pathspec. */
  falhasSob(pathspec: string): string[];
  /** Troca todas as pendências de integralidade pelas do registro lido. */
  substituirPendencias(pendentes: readonly Pendencia[]): void;
  /** Arquivos de relações gravados, cada um com o identificador do conteúdo. */
  arquivosDeRelacoes(): Map<string, string>;
  /** Troca as relações de um arquivo do acervo pelas dadas, e guarda o identificador do conteúdo dele. */
  gravarRelacoes(arquivo: string, objeto: string, registros: readonly RegistroDeRelacoes[]): void;
  /** Tira do índice as relações de um arquivo. */
  removerRelacoes(arquivo: string): void;
  /** Apaga das relações as normas que nenhum arquivo cita mais. */
  podarRelacoes(): void;
  contarNormasComRelacoes(): number;
  contarNormas(): number;
  otimizar(): void;
}

/** Acesso somente leitura aos arquivos do clone local. */
export interface Acervo {
  /** Lê uma norma pelo caminho relativo. O caminho é validado. */
  ler(caminho: string): Promise<string>;
  /** Lê um arquivo da raiz do acervo (COBERTURA.md, PROGRESSO.md), ou null. */
  lerRaiz(nome: 'COBERTURA.md' | 'PROGRESSO.md'): Promise<string | null>;
  /** Lê um _falhas.jsonl, ou null. */
  lerFalhas(caminho: string): Promise<string | null>;
}

export interface OcorrenciaTexto {
  caminho: string;
  linha: number;
  trecho: string;
}

export interface ArquivosEncontrados {
  /** Caminhos em ordem estável (ordem alfabética do caminho). */
  caminhos: string[];
  /** Verdadeiro quando a busca parou no limite ou com erro parcial. */
  parcial: boolean;
}

/** Busca no corpo dos arquivos, fora do índice (ripgrep). */
export interface BuscaTextual {
  /**
   * Arquivos dos alvos (pastas ou arquivos) que casam com todos os padrões (AND), até o limite.
   * A lista sai em ordem estável.
   */
  arquivos(parametros: { padroes: readonly string[]; alvos: readonly string[]; maxArquivos: number }): Promise<ArquivosEncontrados>;
  /** A primeira linha de cada arquivo que casa com algum dos padrões, para mostrar o trecho. */
  trechos(parametros: { padroes: readonly string[]; caminhos: readonly string[] }): Promise<OcorrenciaTexto[]>;
}

export type StatusMudanca = 'A' | 'M' | 'D';

export interface Mudanca {
  status: StatusMudanca;
  caminho: string;
}

/** Arquivo dentro de uma árvore do git. */
export interface ArquivoDaArvore {
  /** Caminho relativo à árvore. */
  caminho: string;
  /** Identificador do conteúdo do arquivo. */
  objeto: string;
}

/** Operações git do comando sync. */
export interface RepositorioGit {
  existe(): Promise<boolean>;
  /** URL do remoto origin do clone, ou null. */
  remotoAtual(): Promise<string | null>;
  /** Clone parcial, sem blobs, e esparso: só os arquivos da raiz vão para o disco. */
  clonar(): Promise<void>;
  /** Pastas do sparse-checkout em modo cone. */
  definirPastas(pastas: readonly string[]): Promise<void>;
  /** Pastas sob um pathspec num commit, em qualquer nível, a própria pasta incluída. Lê só árvores, sem baixar blobs. */
  pastas(commit: string, pathspec: string): AsyncIterable<string>;
  /** Busca o ramo no remoto sem mexer nos arquivos do clone. Devolve o commit da ponta do ramo. */
  buscar(): Promise<string>;
  /** Avança o ramo local até o commit, só por fast-forward, e traz os arquivos das pastas do checkout. */
  avancar(commit: string): Promise<void>;
  /**
   * Identificador do conteúdo de um arquivo num commit, ou null quando o arquivo não existe. Não baixa o conteúdo.
   * Para uma pasta, é o identificador da árvore dela.
   */
  objetoDoArquivo(commit: string, caminho: string): Promise<string | null>;
  /** Arquivos de uma árvore, em qualquer nível, cada um com o identificador do conteúdo. Lê só árvores, sem baixar blobs. */
  listarArquivos(arvore: string): Promise<ArquivoDaArvore[]>;
  /** Conteúdo de um objeto, mesmo fora do checkout. No clone parcial, baixa só esse objeto. */
  lerObjeto(objeto: string): Promise<string>;
  head(): Promise<string>;
  temCommit(commit: string): Promise<boolean>;
  mudancas(de: string, ate: string, pathspecs: readonly string[]): AsyncIterable<Mudanca>;
  arquivos(commit: string, pathspecs: readonly string[]): AsyncIterable<string>;
  logAutoria(pathspecs: readonly string[], intervalo: string | null): AsyncIterable<string>;
}

/** Leitura de arquivos do clone durante o sync. */
export interface LeitorArquivos {
  ler(caminho: string): Promise<string | null>;
}

export interface Relogio {
  agora(): Date;
}
