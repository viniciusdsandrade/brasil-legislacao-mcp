import { describe, expect, it } from 'vitest';
import { registroDaNorma } from '../src/core/indexacao.js';
import { limparParaSaida, ocultarCpf, semInvisiveis } from '../src/core/limpeza.js';

describe('letras invisíveis', () => {
  it('tira as que escondem texto e deixa o hífen opcional', () => {
    const escondido = [...'ordem'].map((letra) => String.fromCodePoint(0xe0000 + (letra.codePointAt(0) ?? 0))).join('');
    expect(semInvisiveis(`Art.\u200b 1º${escondido} \u202eTexto\ufeff`)).toBe('Art. 1º Texto');
    expect(semInvisiveis('cons\u00adtituição')).toBe('cons\u00adtituição');
    expect(semInvisiveis('a\u200b\nb\n')).toBe('a\nb\n');
  });
});

// Números de exemplo, com os dígitos verificadores certos, que não são de ninguém conhecido.
describe('números de CPF', () => {
  it('esconde o CPF válido e o que vem depois da sigla', () => {
    expect(ocultarCpf('Fulana, CPF nº 123.456.789-09, viúva')).toEqual({ texto: 'Fulana, CPF nº •••.456.789-••, viúva', ocultos: 1 });
    expect(ocultarCpf('Fulana (111.444.777-35)')).toEqual({ texto: 'Fulana (•••.444.777-••)', ocultos: 1 });
    // Com a sigla antes, vale também o número com dígito errado e o que não tem pontos.
    expect(ocultarCpf('CPF 123.456.789-00').texto).toBe('CPF •••.456.789-••');
    expect(ocultarCpf('C.P.F. 12345678909').texto).toBe('C.P.F. •••456789••');
  });

  it('não mexe em número que não é CPF', () => {
    for (const texto of ['Processo 123.456.789-00', 'CNPJ 12.345.678/0001-95', 'R$ 1.123.456.789-09', 'Lei nº 8.078/1990']) {
      expect(ocultarCpf(texto)).toEqual({ texto, ocultos: 0 });
    }
  });

  it('o índice guarda o título, a ementa e o corpo já limpos', () => {
    const registro = registroDaNorma(
      'federal/leis-ordinarias/2000/lei-1-2000-01-01.md',
      '---\ntitulo: "Decreto de 02/10/1998 ( seq-sf: 1 )"\nementa: "Concede\u200b pensão a Fulana, CPF 123.456.789-09."\n---\n**Art. 1º** Pensão a Fulana, CPF 123.456.789-09.\n',
      true,
    );
    expect(registro).toMatchObject({ titulo: 'Decreto de 02/10/1998', ementa: 'Concede pensão a Fulana, CPF •••.456.789-••.' });
    expect(JSON.stringify(registro)).not.toContain('123.456.789-09');
    expect(limparParaSaida('sem nada')).toEqual({ texto: 'sem nada', cpfsOcultos: 0 });
  });
});
