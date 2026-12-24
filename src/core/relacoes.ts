import { escopoToca, validarCaminho } from './caminho.js';
import { ordinal, paraRomano, truncar } from './texto.js';
import {
  TIPOS_DE_RELACAO,
  type AtoDaRelacao,
  type Norma,
  type NormaRelacionada,
  type RegistroDeRelacoes,
  type SentidoDeRelacao,
  type TipoDeRelacao,
} from './tipos.js';
import { classificarVersaoDoTexto, type ClasseDeVersao } from './versao-texto.js';

/**
 * Relações entre normas: o que cada uma revoga, altera, acrescenta, regulamenta etc. O acervo as
 * guarda em arquivos JSONL, fora das pastas de normas: federal/_relacoes/<pasta>/<década>.jsonl e
 * estaduais/_relacoes/<UF>.jsonl. Uma linha tem a norma que age e, para cada relação, as normas
 * que sofrem, com os dispositivos. Os caminhos vêm sem a esfera e sem ".md".
 */
export const ESFERAS_COM_RELACOES = ['federal', 'estaduais'] as const;
export type EsferaComRelacoes = (typeof ESFERAS_COM_RELACOES)[number];

/** De onde vêm as relações, para quem lê a resposta. É a nota SEGUNDO do site do acervo. */
export const NOTA_DAS_RELACOES: Readonly<Record<EsferaComRelacoes, string>> = {
  federal: 'Relações segundo a base de normas do Senado (normas.leg.br), que pode não ter todas.',
  estaduais:
    'Relações tiradas por programa do que as próprias normas do estado dizem na ementa, no artigo que altera outra e na cláusula que revoga. Pode faltar alguma.',
};

export function esferaComRelacoes(esfera: string): EsferaComRelacoes | null {
  return ESFERAS_COM_RELACOES.find((valida) => valida === esfera) ?? null;
}

export function pastaDasRelacoes(esfera: EsferaComRelacoes): string {
  return `${esfera}/_relacoes`;
}

/** Esferas do escopo que podem ter relações. */
export function esferasDeRelacoesNoEscopo(escopo: readonly string[]): EsferaComRelacoes[] {
  return ESFERAS_COM_RELACOES.filter((esfera) => escopoToca(escopo, esfera));
}

/**
 * Verdadeiro quando o arquivo de relações interessa ao escopo. No federal entram todos: a norma
 * que revoga uma lei pode ser um decreto. Nos estados, só os das UF do escopo, porque uma norma
 * só se liga às do mesmo estado.
 */
export function arquivoDeRelacoesNoEscopo(esfera: EsferaComRelacoes, relativo: string, escopo: readonly string[]): boolean {
  if (!relativo.endsWith('.jsonl')) return false;
  if (esfera === 'federal') return true;
  const uf = /^([A-Z]{2})\.jsonl$/.exec(relativo)?.[1];
  return uf !== undefined && escopoToca(escopo, `estaduais/${uf}`);
}

// ---------------------------------------------------------------------------
// Dispositivos por extenso

const ARTIGO_NA_BASE = /^Art\. ?(\d+(?:\.\d{3})*)[º°]?(?:-([A-Z]{1,2}))?/;
/** A base numera de 200 em diante os anexos sem número: o número não é da norma. */
const MAX_ANEXO = 200;

function rotuloOrdinal(numero: string, letra: string | undefined): string {
  const chave = String(Number(numero.replace(/\./g, '')));
  return ordinal(letra === undefined ? chave : `${chave}-${letra}`).replace(/^(\d{1,3})(\d{3})(?=\D|$)/, '$1.$2');
}

/** Uma parte do dispositivo na grafia usual: "Inciso 3" vira "III", "§ 5" vira "§ 5º", "Alínea a" vira "a". */
function parteDoDispositivo(texto: string): string {
  const parte = texto.trim();
  const paragrafo = /^§ ?(\d+)[º°]?(?:-([A-Z]{1,2}))?$/.exec(parte);
  if (paragrafo) return `§ ${rotuloOrdinal(paragrafo[1] ?? '', paragrafo[2])}`;
  const inciso = /^Inciso (\d+|[IVXLC]+)(?:-([A-Z]{1,2}))?$/.exec(parte);
  if (inciso) {
    const numero = inciso[1] ?? '';
    return `${/^\d/.test(numero) ? paraRomano(Number(numero)) : numero}${inciso[2] === undefined ? '' : `-${inciso[2]}`}`;
  }
  const alinea = /^Al[íi]nea ([a-z]{1,2}(?:-[A-Z])?)$/.exec(parte);
  if (alinea) return alinea[1] ?? parte;
  if (/^(?:apenas o )?caput$/i.test(parte)) return 'caput';
  if (/^par[áa]grafo [úu]nico$/i.test(parte)) return 'parágrafo único';
  const item = /^Item (\d+)$/.exec(parte);
  if (item) return `item ${item[1] ?? ''}`;
  if (parte === 'Pena/Penalidade') return 'pena';
  if (parte === 'Inciso Único') return 'inciso único';
  return parte;
}

/**
 * Dispositivo por extenso, na grafia das leis: "Art. 1, caput, Inciso 5" vira "art. 1º, V". É a
 * função ler_dispositivo do site do acervo. Em "§ 6º do Art. 206 na Alteração 1 no Caput do
 * Art. 1º", o dispositivo é o do começo; o resto diz em que ponto da norma que o criou ele está.
 */
export function dispositivoPorExtenso(bruto: string): string {
  let texto = bruto
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ na Altera[çc][ãa]o \d+ (?:no|na|do|da) .+$/, '');
  const anexo = /^Anexo (\d+)(-[A-Z]{1,2})?(?:[ ,]+(.+))?$/.exec(texto);
  if (anexo && Number(anexo[1]) < MAX_ANEXO) {
    const numero = Number(anexo[1]);
    // O artigo citado depois é o do anexo, não o da norma.
    const depois = anexo[3];
    const resto =
      depois === undefined
        ? ''
        : `, ${depois.startsWith('Art') ? dispositivoPorExtenso(depois) : depois.split(/,\s*/).map(parteDoDispositivo).join(', ')}`;
    return `Anexo ${numero === 0 ? '0' : paraRomano(numero)}${anexo[2] ?? ''}${resto}`;
  }
  // "Inciso IX do Caput do Art. 7º" vira "Art. 7º, Caput, Inciso IX".
  if (/ d[oae] /.test(texto) && /\bArt\. ?\d/.test(texto)) {
    const partes = texto.split(/ d[oae] /);
    const artigo = partes.findIndex((parte) => /^Art\. ?\d/.test(parte));
    // A seção e o capítulo do artigo não entram na citação.
    if (artigo >= 0) texto = partes.slice(0, artigo + 1).reverse().join(', ');
  }
  const artigo = ARTIGO_NA_BASE.exec(texto);
  if (!artigo) {
    return texto.replace(/\b(CAPÍTULO|TÍTULO|LIVRO|PARTE|SEÇÃO|SUBSEÇÃO)\b/g, (nome) => nome.charAt(0) + nome.slice(1).toLowerCase());
  }
  let partes = texto
    .slice(artigo[0].length)
    .replace(/^[ ,]+|[ ,]+$/g, '')
    .split(/,\s*/)
    .filter((parte) => parte.trim() !== '')
    .map(parteDoDispositivo);
  // "caput, III" é o inciso III do artigo; "§ 5º, caput" fica.
  if (partes.length > 1) partes = partes.filter((parte, i) => parte !== 'caput' || i === partes.length - 1);
  return [`art. ${rotuloOrdinal(artigo[1] ?? '', artigo[2])}`, ...partes].join(', ');
}

/** Verdadeiro quando o dispositivo por extenso é do artigo dado, pela chave ("5", "4-A"), ou o contém. */
export function dispositivoDoArtigo(dispositivo: string, chave: string): boolean {
  return [...dispositivo.matchAll(/\bart\. ([\d.]+)º?(-[A-Z]{1,2})?(?=,|$)/g)].some(
    (artigo) => `${(artigo[1] ?? '').replace(/\./g, '')}${artigo[2] ?? ''}` === chave,
  );
}

// ---------------------------------------------------------------------------
// Leitura dos arquivos

function lerAlvo(esfera: EsferaComRelacoes, valor: unknown): string | null {
  return typeof valor === 'string' ? validarCaminho(`${esfera}/${valor}.md`) : null;
}

function lerLinha(linha: string, esfera: EsferaComRelacoes): RegistroDeRelacoes | null {
  let lida: unknown;
  try {
    lida = JSON.parse(linha);
  } catch {
    return null;
  }
  if (typeof lida !== 'object' || lida === null || Array.isArray(lida)) return null;
  const campos = lida as Record<string, unknown>;
  const caminho = lerAlvo(esfera, campos['norma']);
  if (caminho === null) return null;
  const alvos = new Map<string, AtoDaRelacao[]>();
  for (const tipo of TIPOS_DE_RELACAO) {
    const daRelacao = campos[tipo];
    if (typeof daRelacao !== 'object' || daRelacao === null || Array.isArray(daRelacao)) continue;
    for (const [bruto, valor] of Object.entries(daRelacao)) {
      const alvo = lerAlvo(esfera, bruto);
      if (alvo === null || alvo === caminho) continue;
      const lista = Array.isArray(valor) ? valor.filter((item): item is string => typeof item === 'string') : [];
      const dispositivos = [...new Set(lista.filter((item) => item.trim() !== '').map(dispositivoPorExtenso))];
      // Lista vazia: a relação é com a norma, sem dispositivo. O texto vazio na lista é a norma inteira.
      const ato: AtoDaRelacao = { tipo, inteira: dispositivos.length === 0 || lista.some((item) => item.trim() === ''), dispositivos };
      const atos = alvos.get(alvo);
      if (atos === undefined) alvos.set(alvo, [ato]);
      else atos.push(ato);
    }
  }
  const assuntos = Array.isArray(campos['assuntos'])
    ? (campos['assuntos'] as unknown[]).filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
  return {
    caminho,
    assuntos,
    semVigor: campos['sem_vigor'] === true,
    alvos: [...alvos].map(([alvo, atos]) => ({ caminho: alvo, atos })),
  };
}

/**
 * Lê um arquivo de relações. Uma linha que não se lê fica de fora. Devolve null quando o arquivo
 * tem linhas e nenhuma se lê: o formato mudou, e é melhor manter o que o índice já tem.
 */
export function lerArquivoDeRelacoes(conteudo: string, esfera: EsferaComRelacoes): RegistroDeRelacoes[] | null {
  const linhas = conteudo.split('\n').filter((linha) => linha.trim() !== '');
  const registros = linhas.map((linha) => lerLinha(linha, esfera)).filter((registro): registro is RegistroDeRelacoes => registro !== null);
  return linhas.length > 0 && registros.length === 0 ? null : registros;
}

/** Data que o nome do arquivo traz, para a norma fora do índice: AAAA-MM-DD ou só o ano. */
export function dataDoCaminho(caminho: string): string | null {
  const nome = caminho.slice(caminho.lastIndexOf('/') + 1);
  return /(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)/.exec(nome)?.[1] ?? /\/(\d{4})\/[^/]+$/.exec(caminho)?.[1] ?? null;
}

// ---------------------------------------------------------------------------
// O que as relações querem dizer

/**
 * Alcance de um ato, em palavras de máquina:
 * - norma_inteira: a revogação é da norma toda;
 * - dispositivos: só os da lista;
 * - nao_informado: a base liga as duas normas e não diz o dispositivo.
 */
export type Alcance = 'norma_inteira' | 'dispositivos' | 'nao_informado';

/**
 * Alcance de um ato sobre a norma que o sofre. A base do Senado dá sem dispositivo a revogação de
 * uma norma que ela mesma mantém em vigor: não se sabe de que parte. Nos estados, a revogação da
 * norma inteira está escrita na que revoga e vale mesmo quando a fonte não a registrou.
 */
export function alcanceDoAto(ato: AtoDaRelacao, alvo: { caminho: string; semVigor: boolean }): Alcance {
  if (ato.tipo === 'revoga' && ato.inteira && (alvo.semVigor || alvo.caminho.startsWith('estaduais/'))) return 'norma_inteira';
  return ato.dispositivos.length > 0 ? 'dispositivos' : 'nao_informado';
}

/** Medida provisória, pelo caminho: o título pode faltar quando a norma está fora do índice. */
function ehMedidaProvisoria(caminho: string): boolean {
  return caminho.includes('/medidas-provisorias/');
}

function atoDe(relacionada: NormaRelacionada, tipo: TipoDeRelacao): AtoDaRelacao | undefined {
  return relacionada.atos.find((ato) => ato.tipo === tipo);
}

type Alvo = Pick<Norma, 'caminho' | 'semVigor'>;

/**
 * Quem tirou a norma de vigor: a primeira revogação da norma inteira. Medida provisória só
 * responde por isso se nenhuma outra norma a revogou, e aí conta a última: até 2001, era
 * reeditada todo mês até virar lei. `recebidas` vem da mais recente para a mais antiga.
 */
export function quemRevogou(norma: Alvo, recebidas: readonly NormaRelacionada[]): NormaRelacionada | null {
  const inteiras = recebidas.filter((relacionada) => {
    const ato = atoDe(relacionada, 'revoga');
    return ato !== undefined && alcanceDoAto(ato, norma) === 'norma_inteira';
  });
  const definitivas = inteiras.filter((relacionada) => !ehMedidaProvisoria(relacionada.caminho));
  return definitivas[definitivas.length - 1] ?? inteiras[0] ?? null;
}

const MUDAM_O_TEXTO: readonly TipoDeRelacao[] = ['altera', 'acrescenta', 'revoga'];

/** Atos que mudam o texto de uma norma. A revogação da norma inteira não muda o texto. */
export function atosQueMudam(norma: Alvo, relacionada: NormaRelacionada): AtoDaRelacao[] {
  return relacionada.atos.filter((ato) => MUDAM_O_TEXTO.includes(ato.tipo) && alcanceDoAto(ato, norma) !== 'norma_inteira');
}

/** Normas que mudaram o texto desta depois do dia dado, ou desde sempre quando ele é vazio. */
export function mudancasDesde(norma: Alvo, recebidas: readonly NormaRelacionada[], desde: string): NormaRelacionada[] {
  return recebidas.filter((relacionada) => (relacionada.data ?? '') > desde && atosQueMudam(norma, relacionada).length > 0);
}

/** As relações que citam um artigo, cada uma só com os atos e dispositivos dele. */
export function relacoesDoArtigo(relacionadas: readonly NormaRelacionada[], chave: string): NormaRelacionada[] {
  return relacionadas.flatMap((relacionada) => {
    const atos = relacionada.atos.flatMap((ato) => {
      const dispositivos = ato.dispositivos.filter((dispositivo) => dispositivoDoArtigo(dispositivo, chave));
      return dispositivos.length === 0 ? [] : [{ ...ato, inteira: false, dispositivos }];
    });
    return atos.length === 0 ? [] : [{ ...relacionada, atos }];
  });
}

/** As mudanças do texto que citam um artigo. */
export function mudancasDoArtigo(norma: Alvo, recebidas: readonly NormaRelacionada[], chave: string): NormaRelacionada[] {
  return relacoesDoArtigo(
    recebidas.map((relacionada) => ({ ...relacionada, atos: atosQueMudam(norma, relacionada) })),
    chave,
  );
}

/** "Lei nº 9.876 de 26/11/1999 (federal/leis-ordinarias/1999/lei-9876-1999-11-26.md)". */
export function citarRelacionada(relacionada: NormaRelacionada): string {
  return relacionada.titulo === null
    ? `${relacionada.caminho} (fora do índice local)`
    : `${truncar(relacionada.titulo, 160)} (${relacionada.caminho})`;
}

/**
 * Mudanças que o texto pode não trazer. O texto original não traz nenhuma; o compilado já traz as
 * que existiam no dia da cópia; o de versão incerta pode trazer ou não.
 */
function mudancasForaDoTexto(norma: Norma, recebidas: readonly NormaRelacionada[], classe: ClasseDeVersao): NormaRelacionada[] {
  if (classe === 'sem_texto') return [];
  // Sem a data da cópia, não há como saber o que é mais novo que ela.
  return mudancasDesde(norma, recebidas, classe === 'compilada' ? (norma.baixadoEm ?? '9999') : '');
}

function avisoDeMudancas(
  norma: Norma,
  mudancas: readonly NormaRelacionada[],
  classe: ClasseDeVersao,
  conferidoEm: string | null,
): string | null {
  const ultima = mudancas[0];
  if (ultima === undefined) return null;
  const quem =
    mudancas.length === 1
      ? `${citarRelacionada(ultima)} mudou esta norma`
      : `${mudancas.length} normas mudaram esta norma; a mais recente é ${citarRelacionada(ultima)}`;
  if (conferidoEm !== null && conferidoEm >= (ultima.data ?? '')) {
    return `Pode ter havido mudança: ${quem}, segundo a base do Senado, sem indicar o dispositivo. A página do Planalto, conferida em ${conferidoEm}, não mostra a mudança no texto.`;
  }
  if (classe === 'compilada') return `Há mudança mais nova do que este texto, copiado da fonte em ${norma.baixadoEm ?? 'data desconhecida'}: ${quem}.`;
  return classe === 'original'
    ? `O texto é o da publicação, sem as mudanças posteriores: ${quem}. Veja leis_relacoes.`
    : `O texto pode não trazer as mudanças posteriores: ${quem}. Veja leis_relacoes.`;
}

export interface LeituraDasRelacoes {
  /** Avisos sobre a vigência: quem revogou, revogação que a fonte não mostra, conversão em lei. */
  vigencia: string[];
  /** Aviso sobre mudanças que o texto pode não trazer, ou null. */
  mudancas: string | null;
  /** As normas desse aviso, da mais recente para a mais antiga. */
  foraDoTexto: NormaRelacionada[];
}

/** O que as relações recebidas dizem a quem vai citar a norma. São as regras dos avisos do site do acervo. */
export function lerRelacoesDaNorma(
  norma: Norma,
  recebidas: readonly NormaRelacionada[],
  conferidoEm: string | null,
): LeituraDasRelacoes {
  const vigencia: string[] = [];
  const revogadora = quemRevogou(norma, recebidas);
  if (revogadora !== null) {
    vigencia.push(
      norma.semVigor
        ? `Quem revogou esta norma: ${citarRelacionada(revogadora)}.`
        : `Outra norma diz que revogou esta: ${citarRelacionada(revogadora)}. A fonte deste texto não mostra a revogação. Confira a vigência na fonte oficial antes de usar.`,
    );
  }
  const lei = recebidas.find((relacionada) => atoDe(relacionada, 'converte') !== undefined);
  if (lei !== undefined) vigencia.push(`Esta medida provisória foi convertida em lei: ${citarRelacionada(lei)}.`);
  const classe = norma.versaoTexto === null ? 'incerta' : classificarVersaoDoTexto(norma.versaoTexto);
  const foraDoTexto = mudancasForaDoTexto(norma, recebidas, classe);
  return { vigencia, mudancas: avisoDeMudancas(norma, foraDoTexto, classe, conferidoEm), foraDoTexto };
}

/**
 * Atos de uma relação para a resposta: { altera: ["art. 5º"], revoga: ["norma inteira"] }. Lista
 * vazia: a base liga as duas normas e não diz o dispositivo.
 */
export function descreverAtos(
  relacionada: NormaRelacionada,
  sentido: SentidoDeRelacao,
  norma: Alvo,
  maximo: number,
): Partial<Record<TipoDeRelacao, string[]>> {
  const alvo = sentido === 'recebidas' ? norma : relacionada;
  const saida: Partial<Record<TipoDeRelacao, string[]>> = {};
  for (const ato of relacionada.atos) {
    const sobra = ato.dispositivos.length - maximo;
    if (alcanceDoAto(ato, alvo) === 'norma_inteira') saida[ato.tipo] = ['norma inteira'];
    else saida[ato.tipo] = sobra > 0 ? [...ato.dispositivos.slice(0, maximo), `e mais ${sobra}`] : ato.dispositivos;
  }
  return saida;
}
