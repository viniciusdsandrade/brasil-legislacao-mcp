import { validarCaminho } from './caminho.js';
import { dataIso, dobrar, truncar } from './texto.js';
import type { ContagemDePendencias, Pendencia } from './tipos.js';

/**
 * Registro auditável de pendências de integralidade, no repositório do acervo. Ele lista as
 * normas cujo arquivo ainda não foi validado como completo. Em parte delas o texto está
 * preservado e pode faltar um anexo ou uma imagem. Em outra parte o arquivo não traz o texto do
 * ato: traz só a epígrafe e a ementa, a ficha do catálogo ou o texto de outro ato.
 */
export const CAMINHO_DO_REGISTRO_DE_PENDENCIAS = 'scripts/dados/pendencias-integralidade-publicadas.json';

/**
 * Pasta que substitui o arquivo único do registro. Ela tem um arquivo JSON por pasta do acervo,
 * com o nome dos dois primeiros componentes do caminho das normas (estaduais/GO.json,
 * federal/decretos.json); um caminho de dois componentes, como federal/a.md, vai para federal.json.
 * Cada arquivo tem o formato do arquivo único. Um commit sem a pasta, anterior à divisão ou de um
 * fork, ainda tem o arquivo único.
 */
export const PASTA_DO_REGISTRO_DE_PENDENCIAS = 'scripts/dados/pendencias-integralidade-publicadas';

const MAX_ESTADO = 120;
const MAX_MOTIVO = 1_000;
const MAX_CRITERIO = 600;
const MAX_MOTIVO_NO_AVISO = 300;

export interface RegistroDePendencias {
  /** Data do registro (AAAA-MM-DD), ou null. */
  data: string | null;
  /** Critério do registro, nas palavras dele, ou null. */
  criterio: string | null;
  pendentes: Pendencia[];
}

function textoLimitado(valor: unknown, maximo: number): string | null {
  if (typeof valor !== 'string') return null;
  const limpo = valor.replace(/\s+/g, ' ').trim();
  return limpo === '' ? null : truncar(limpo, maximo);
}

/**
 * Lê o registro de pendências: { data, criterio, pendentes: [{ path, estado, motivo, ... }] }.
 * Devolve null quando o conteúdo não é esse registro. Um item sem caminho de norma é ignorado,
 * e um caminho repetido vale uma vez.
 */
export function lerRegistroDePendencias(conteudo: string): RegistroDePendencias | null {
  let lido: unknown;
  try {
    lido = JSON.parse(conteudo);
  } catch {
    return null;
  }
  if (typeof lido !== 'object' || lido === null || Array.isArray(lido)) return null;
  const registro = lido as Record<string, unknown>;
  const itens = registro['pendentes'];
  if (!Array.isArray(itens)) return null;
  const vistos = new Set<string>();
  const pendentes: Pendencia[] = [];
  for (const item of itens as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const campos = item as Record<string, unknown>;
    const caminho = validarCaminho(campos['path']);
    if (caminho === null || vistos.has(caminho)) continue;
    vistos.add(caminho);
    pendentes.push({
      caminho,
      estado: textoLimitado(campos['estado'], MAX_ESTADO) ?? 'pendente',
      motivo: textoLimitado(campos['motivo'], MAX_MOTIVO) ?? '',
    });
  }
  return { data: dataIso(registro['data']), criterio: textoLimitado(registro['criterio'], MAX_CRITERIO), pendentes };
}

/**
 * Junta os arquivos da pasta do registro, na ordem dada, que é a dos caminhos. As pendências
 * seguem essa ordem, e um caminho repetido vale uma vez: fica o primeiro. A data é a mais
 * recente, e o critério é o primeiro que existe.
 */
export function juntarRegistrosDePendencias(registros: readonly RegistroDePendencias[]): RegistroDePendencias {
  const vistos = new Set<string>();
  const pendentes: Pendencia[] = [];
  let data: string | null = null;
  let criterio: string | null = null;
  for (const registro of registros) {
    // As datas têm a forma AAAA-MM-DD: a ordem do texto é a do tempo.
    if (registro.data !== null && (data === null || registro.data > data)) data = registro.data;
    criterio ??= registro.criterio;
    for (const pendencia of registro.pendentes) {
      if (vistos.has(pendencia.caminho)) continue;
      vistos.add(pendencia.caminho);
      pendentes.push(pendencia);
    }
  }
  return { data, criterio, pendentes };
}

/**
 * Classes das pendências, pelo que cada uma quer dizer para quem lê a norma. O registro tem mais
 * de vinte estados. As duas primeiras classes são as do arquivo sem o texto do próprio ato.
 */
export const CLASSES_DE_PENDENCIA = [
  'sem_texto_do_ato',
  'texto_de_outro_ato',
  'texto_incompleto',
  'trecho_ilegivel',
  'ocr_sem_revisao',
  'anexo_ausente',
  'imagem_ausente',
  'caracteres_divergentes',
  'outra',
] as const;
export type ClasseDePendencia = (typeof CLASSES_DE_PENDENCIA)[number];

export interface ClasseContada {
  classe: ClasseDePendencia;
  quantidade: number;
}

// Regras sobre o estado, com as palavras separadas por espaço e sem acento.
const TEXTO_DE_OUTRO_ATO = /\btexto de outr[oa] (?:ato|norma)\b/;
const SO_A_FICHA = /\b(?:somente|so) (?:a )?ficha\b/;
const PAGINA_EM_IMAGEM = /\bpagina em imagem\b/;
const TEXTO_CORTADO = /\btexto cortado\b/;
const OCR_SEM_REVISAO = /\bocr sem revisao\b/;
const ILEGIVEL = /\bilegive(?:l|is)\b/;
const CONTEUDO_VISUAL = /\bconteudo visual\b/;
/**
 * No motivo de uma página em imagem. Em Goiás e no Ceará a página da fonte traz só a epígrafe e a
 * ementa, e o texto do ato está num arquivo digitalizado. No Banco Central e no Rio Grande do Sul
 * falta só a página em imagem, e o arquivo tem o texto das outras.
 */
const MOTIVO_SEM_TEXTO = /\bso a epigrafe\b|\bnao traz o texto d[oae]\b|\bsem o texto\b/;
// Regras sobre o estado e o motivo juntos.
const DIFERENCA_DE_CARACTERES = /unicode|decodificac/;
// "Não reproduzido" cobre os avisos da própria fonte, como o de um convênio que acompanha a norma e não foi transcrito.
const FALTA_ANEXO = /\b(?:anexo|suplemento|objeto|modelo|orcamento|tabela|planta)s?\b|nota diplomatica|nao reproduzid/;

/**
 * Classe de uma pendência, pelo estado e, quando o estado não basta, pelo motivo. Um estado que o
 * registro venha a criar cai na regra das palavras dele ou na classe "outra".
 */
export function classeDaPendencia(pendencia: Pick<Pendencia, 'estado' | 'motivo'>): ClasseDePendencia {
  const estado = dobrar(pendencia.estado.replace(/_/g, ' '));
  const motivo = dobrar(pendencia.motivo);
  if (TEXTO_DE_OUTRO_ATO.test(estado)) return 'texto_de_outro_ato';
  if (SO_A_FICHA.test(estado)) return 'sem_texto_do_ato';
  // Sem a pista no motivo, a página em imagem é só uma parte do texto: a classe menos grave.
  if (PAGINA_EM_IMAGEM.test(estado)) return MOTIVO_SEM_TEXTO.test(motivo) ? 'sem_texto_do_ato' : 'texto_incompleto';
  if (TEXTO_CORTADO.test(estado)) return 'texto_incompleto';
  if (ILEGIVEL.test(estado)) return 'trecho_ilegivel';
  if (OCR_SEM_REVISAO.test(estado)) return 'ocr_sem_revisao';
  const pista = `${estado} ${motivo}`;
  if (DIFERENCA_DE_CARACTERES.test(pista)) return 'caracteres_divergentes';
  if (CONTEUDO_VISUAL.test(estado)) return 'imagem_ausente';
  if (FALTA_ANEXO.test(pista)) return 'anexo_ausente';
  return 'outra';
}

/** Verdadeiro quando o arquivo não traz o texto do próprio ato: traz só a ficha ou a epígrafe, ou o texto de outro ato. */
export function semTextoProprio(classe: ClasseDePendencia): boolean {
  return classe === 'sem_texto_do_ato' || classe === 'texto_de_outro_ato';
}

const PRESERVADO = 'O texto está preservado, mas ainda não foi validado como completo.';

/** O que a classe quer dizer para quem lê a norma. Só as classes com o texto do ato dizem que ele está preservado. */
const SIGNIFICADO: Readonly<Record<ClasseDePendencia, string>> = {
  sem_texto_do_ato:
    'O arquivo do acervo não traz o texto do ato: traz só o que a fonte publica em texto, como a epígrafe e a ementa ou a ficha do catálogo. Não cite esse conteúdo como o texto da norma.',
  texto_de_outro_ato:
    'O texto do arquivo é de outro ato: na fonte, a página desta norma traz o texto de outra. Não cite esse texto como o desta norma.',
  texto_incompleto: 'Falta parte do texto do ato: a fonte corta o texto ou traz página só em imagem, sem transcrição.',
  trecho_ilegivel: 'O texto tem trechos ilegíveis: a conversão da fonte não recuperou as letras desses trechos.',
  ocr_sem_revisao:
    'O texto do ato veio de reconhecimento de caracteres (OCR) da página digitalizada, sem revisão: pode ter erros, inclusive em números, datas e nomes.',
  anexo_ausente: `${PRESERVADO} O texto pode não trazer um anexo, um suplemento ou outro objeto a que a norma remete.`,
  imagem_ausente: `${PRESERVADO} O texto não traz uma imagem que a fonte tem no corpo do ato, como tabela, figura, mapa ou quadro.`,
  caracteres_divergentes: `${PRESERVADO} O texto pode ter caracteres diferentes dos da fonte.`,
  outra: `${PRESERVADO} O texto ou os dados da norma podem estar incompletos ou diferentes da fonte.`,
};

/** Aviso de integralidade pendente para as respostas de leis_obter. */
export function avisoDaPendencia(pendencia: Pendencia, dataDoRegistro: string | null): string {
  const quando = dataDoRegistro === null ? '' : ` de ${dataDoRegistro}`;
  const motivo = truncar(pendencia.motivo, MAX_MOTIVO_NO_AVISO).replace(/[.\s]+$/, '');
  const citado = motivo === '' ? '' : ` Motivo registrado: "${motivo}".`;
  return (
    `Integralidade pendente: o registro de pendências do acervo${quando} lista esta norma. ` +
    `${SIGNIFICADO[classeDaPendencia(pendencia)]}${citado} Confira a fonte antes de citar.`
  );
}

/** Soma as pendências por classe, da classe com mais normas para a com menos. */
export function contarPorClasse(contagens: readonly ContagemDePendencias[]): ClasseContada[] {
  const quantidades = new Map<ClasseDePendencia, number>();
  for (const contagem of contagens) {
    const classe = classeDaPendencia(contagem);
    quantidades.set(classe, (quantidades.get(classe) ?? 0) + contagem.quantidade);
  }
  return CLASSES_DE_PENDENCIA.flatMap((classe) => {
    const quantidade = quantidades.get(classe);
    return quantidade === undefined ? [] : [{ classe, quantidade }];
  }).sort((a, b) => b.quantidade - a.quantidade);
}

const ROTULO: Readonly<Record<ClasseDePendencia, string>> = {
  sem_texto_do_ato: 'sem o texto do ato (o arquivo traz só a epígrafe e a ementa, ou a ficha do catálogo)',
  texto_de_outro_ato: 'com o texto de outro ato no lugar do próprio',
  texto_incompleto: 'com parte do texto faltando',
  trecho_ilegivel: 'com trechos ilegíveis',
  ocr_sem_revisao: 'com texto de OCR sem revisão',
  anexo_ausente: 'com anexo, suplemento ou outro objeto que pode faltar',
  imagem_ausente: 'com imagem do corpo do ato sem transcrição',
  caracteres_divergentes: 'com caracteres que podem diferir dos da fonte',
  outra: 'com outra pendência',
};

/** As classes em palavras, para as lacunas de leis_cobertura: "894 sem o texto do ato (...); 190 com anexo (...)". */
export function descreverClasses(classes: readonly ClasseContada[]): string {
  return classes.map(({ classe, quantidade }) => `${quantidade} ${ROTULO[classe]}`).join('; ');
}
