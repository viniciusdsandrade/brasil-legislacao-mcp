/**
 * Letras que não aparecem na tela, mas que um agente lê: espaço de largura zero, inversão da
 * direção do texto e as "tags" do Unicode, com as quais dá para escrever uma frase inteira sem
 * ninguém ver. É a regra INVISIVEIS do site do acervo (scripts/marcacao_site.py). O hífen
 * opcional (U+00AD) fica: só marca onde a palavra pode quebrar.
 */
const INVISIVEIS = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/** Tira as letras invisíveis. O número de linhas do texto não muda. */
export function semInvisiveis(texto: string): string {
  return texto.replace(INVISIVEIS, '');
}

const CPF = /(?<![\d.])(\d{3})\.(\d{3})\.(\d{3})(\s?[-–/]\s?)(\d{2})(?!\d)/g;
/** Sem ponto ou sem traço, o número só vale como CPF com a sigla antes. */
const CPF_DE_OUTRO_JEITO = /(\bC\.?P\.?F\b\D{0,20})(\d{3})([. ]?\d{3}[. ]?\d{3}\s?[-–/.]?\s?)(\d{2})(?!\d)/gi;
const SIGLA_CPF = /\bc\.?p\.?f\b/i;
/** Caracteres antes do número em que a sigla CPF ainda se refere a ele. */
const PERTO = 40;

/** Os dois últimos algarismos conferem com os outros nove? */
function cpfValido(numero: string): boolean {
  const digitos = [...numero].map(Number);
  return [9, 10].every((k) => {
    const soma = digitos.slice(0, k).reduce((total, digito, i) => total + digito * (k + 1 - i), 0);
    return ((soma * 10) % 11) % 10 === digitos[k];
  });
}

/**
 * Esconde parte dos números de CPF: "•••.456.789-••". A lei de homenagem ou de pensão traz às
 * vezes o CPF de alguém. É a regra ocultar_cpf do site do acervo; o arquivo .md fica como está.
 */
export function ocultarCpf(texto: string): { texto: string; ocultos: number } {
  let ocultos = 0;
  const comPontos = texto.replace(
    CPF,
    (inteiro: string, a: string, b: string, c: string, traco: string, d: string, posicao: number, original: string) => {
      const perto = original.slice(Math.max(0, posicao - PERTO), posicao);
      if (!cpfValido(`${a}${b}${c}${d}`) && !SIGLA_CPF.test(perto)) return inteiro;
      ocultos += 1;
      return `•••.${b}.${c}${traco}••`;
    },
  );
  const saida = comPontos.replace(CPF_DE_OUTRO_JEITO, (_inteiro: string, antes: string, _inicio: string, meio: string) => {
    ocultos += 1;
    return `${antes}•••${meio}••`;
  });
  return { texto: saida, ocultos };
}

/** Texto do acervo pronto para sair numa resposta: sem letras invisíveis e com parte do CPF escondida. */
export function limparParaSaida(texto: string): { texto: string; cpfsOcultos: number } {
  const { texto: limpo, ocultos } = ocultarCpf(semInvisiveis(texto));
  return { texto: limpo, cpfsOcultos: ocultos };
}

export const AVISO_CPF =
  'O texto oficial traz número de CPF, e esta resposta esconde parte dos dígitos (•••). O arquivo do acervo e a fonte têm o número inteiro.';
