import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AcervoLocal } from '../src/adaptadores/acervo-local.js';
import { RipgrepLocal } from '../src/adaptadores/ripgrep.js';
import { abrirIndiceEscrita, type IndiceSqlite } from '../src/adaptadores/sqlite/indice.js';
import { registroDaNorma } from '../src/core/indexacao.js';
import {
  avisoDaPendencia,
  classeDaPendencia,
  contarPorClasse,
  descreverClasses,
  semTextoProprio,
  type ClasseDePendencia,
} from '../src/core/integralidade.js';
import { ServicoLeis } from '../src/core/servico.js';
import { VERSAO_ESQUEMA } from '../src/core/sincronizacao.js';
import type { Pendencia, RegistroNorma } from '../src/core/tipos.js';

type Objeto = Record<string, unknown>;

function objeto(valor: unknown): Objeto {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw new Error('não é objeto');
  return valor as Objeto;
}

function lista(valor: unknown): Objeto[] {
  if (!Array.isArray(valor)) throw new Error('não é lista');
  return valor.map(objeto);
}

function textos(valor: unknown): string[] {
  if (!Array.isArray(valor)) throw new Error('não é lista');
  return valor.map((item) => String(item));
}

/**
 * Estados do registro de pendências do acervo de 2026-12-06, com a fonte e um motivo, como o registro os
 * traz. Os estados que dizem que falta o texto do ato vêm com todos os motivos. O comentário traz o
 * número de normas da fonte com o motivo. A classe de cada linha veio da leitura do motivo.
 */
const ESTADOS_DO_REGISTRO: ReadonlyArray<readonly [ClasseDePendencia, string, string, string]> = [
  ['sem_texto_do_ato', 'pagina_em_imagem_sem_transcricao', 'estaduais/GO', 'A página da fonte traz só a epígrafe e a ementa: o texto do ato está no arquivo digitalizado ligado a ela, sem transcrição.'], // 13175
  ['sem_texto_do_ato', 'pagina_em_imagem_sem_transcricao', 'estaduais/CE', 'A página da fonte não traz o texto do ato, que está no arquivo anexo a ela, sem transcrição.'], // 4
  ['sem_texto_do_ato', 'somente_ficha_do_catalogo', 'estaduais/SC', 'A Assembleia só publica a ficha do decreto no catálogo (data, publicação e ementa), sem o texto.'], // 10924
  ['sem_texto_do_ato', 'somente_ficha_do_catalogo', 'estaduais/CE', 'A fonte abre o item só para dizer que não há lei com esse número: a numeração salta.'], // 5
  ['sem_texto_do_ato', 'somente_ficha_do_catalogo', 'estaduais/CE', 'A página da fonte traz só o título do ato, e diz que no corpo se repetia o de outra lei.'], // 1
  ['sem_texto_do_ato', 'somente_ficha_do_catalogo', 'estaduais/AP', 'O e-Legis não traz o texto desta norma, só o título, a ementa e a publicação.'], // 1
  ['sem_texto_do_ato', 'somente_ficha_do_catalogo', 'estaduais/ES', 'A página da fonte traz só a nota de que a lei não foi publicada, isto é, não existiu: o número ficou sem lei.'], // 1
  ['texto_de_outro_ato', 'texto_de_outro_ato_na_fonte', 'estaduais/ES', 'A página da fonte para este ato traz o texto de outro ("RESOLUÇÃO Nº 6.731, de 20 de novembro de 2019"): falta o texto próprio.'], // 2
  ['texto_de_outro_ato', 'texto_de_outro_ato_na_fonte', 'estaduais/AP', 'A página da fonte para este ato traz o texto de outro ("DECRETO LEGISLATIVO Nº 0126, DE 08 DE JULHO DE 2002"): falta o texto próprio.'], // 2
  ['texto_incompleto', 'pagina_em_imagem_sem_transcricao', 'reguladores/bcb', 'PDF da versão original com página em imagem (anexo, tabela ou formulário escaneado) sem camada de texto: o arquivo traz só o texto das outras páginas.'], // 485
  ['texto_incompleto', 'pagina_em_imagem_sem_transcricao', 'estaduais/RS', 'O PDF da fonte traz página só em imagem, sem texto: o arquivo tem as demais páginas e falta a transcrição dessa.'], // 32
  ['texto_incompleto', 'texto_cortado_na_fonte', 'estaduais/CE', 'A página da fonte corta o texto do ato antes do fim; o resto só está no arquivo anexo a ela, quando há, sem transcrição.'], // 7
  ['trecho_ilegivel', 'texto_ilegivel_na_transcricao', 'municipais/BA', 'O PDF do Diário Oficial do Município traz trechos em fonte sem mapa de caracteres, que não têm leitura: o arquivo os marca em 24 pontos.'], // 10
  ['trecho_ilegivel', 'texto_ilegivel_na_transcricao', 'estaduais/PI', 'A camada de texto do PDF da fonte usa letra sem mapa de caracteres: 10 dos 62 parágrafos do arquivo trazem trecho ilegível (número do glifo no lugar da letra).'], // 2
  ['trecho_ilegivel', 'texto_ilegivel_na_transcricao', 'estaduais/SC', 'O texto da fonte traz 32 caracteres perdidos (U+FFFD) no lugar de letras ou sinais.'], // 1
  ['trecho_ilegivel', 'texto_ilegivel_na_transcricao', 'reguladores/confaz', 'A página da fonte traz o caractere de controle U+007F no lugar das caixas de seleção dos formulários do anexo: 55 vezes, em 4 dos 68 parágrafos. O resto do texto é legível.'], // 1
  ['imagem_ausente', 'conteudo_visual_sem_transcricao', 'estaduais/ES', 'Texto da fonte com imagem no corpo do ato (quadro, figura ou organograma): o arquivo traz o texto sem ela.'], // 1057
  ['imagem_ausente', 'conteudo_visual_sem_transcricao', 'estaduais/MS', 'Página ou anexo da fonte com imagem (tabela, figura ou mapa): o arquivo traz o texto sem ela.'], // 567
  ['imagem_ausente', 'conteudo_visual_sem_transcricao', 'reguladores/confaz', 'Página da fonte com imagem no corpo do ato (modelo de documento, mapa ou tabela escaneada): o arquivo traz o texto sem ela.'], // 389
  ['imagem_ausente', 'conteudo_visual_sem_transcricao', 'federal/decretos', 'Página da fonte com imagem (traço ou chave de tabela, figura ou quadro escaneado): o arquivo traz o texto sem ela.'], // 264
  ['anexo_ausente', 'anexo_em_arquivo_sem_transcricao', 'estaduais/PR', 'Arquivo anexo do ato (PDF com página escaneada, imagem ou camada textual insuficiente, ou arquivo que não é PDF) sem transcrição fiel: o arquivo traz o texto do ato e identifica o anexo, sem o conteúdo dele.'], // 12675
  ['anexo_ausente', 'integra_suplemento_proprio_nao_validada', 'federal/decretos', 'Comando proprio remete a anexo deste decreto; a transcricao termina em assinaturas e rotulos vazios, sem tabela/objeto representado. Indicador forte reproduzido individualmente; nao afirma inexistencia em outra publicacao nem revisao humana universal.'], // 5178
  ['anexo_ausente', 'suplemento_ausente_na_transcricao', 'federal/decretos', 'Suplemento próprio referido pelo decreto ausente da transcrição: somente fecho, assinaturas, nota ou rótulo/link vazio, sem corpo do objeto.'], // 851
  ['anexo_ausente', 'suplemento_ausente_na_transcricao', 'reguladores/bcb', 'Anexo próprio referido pelo normativo ausente do texto do portal: folhas, modelos, instruções ou tabelas citadas sem o corpo do objeto.'], // 213
  ['anexo_ausente', 'suspeita_conservadora_objeto_aprovado_sem_representacao_comprovada', 'estaduais/MG', 'Objeto próprio aprovado: representação integral ainda não comprovada; suspeita conservadora, sem afirmar ausência definitiva'], // 805
  ['anexo_ausente', 'ausencia_confirmada_na_fonte_textual_por_aviso_explicito', 'estaduais/MG', 'Aviso explícito de material não reproduzido na fonte textual.'], // 194
  ['anexo_ausente', 'objeto_proprio_ausente_na_transcricao', 'federal/decretos', 'Aprovação própria aponta suplemento; fonte e MD terminam no fecho/assinaturas/notas/rótulo sem texto, tabela ou conteúdo visual do objeto. Rótulo/link não é suplemento transcrito.'], // 296
  ['anexo_ausente', 'suspeita_conservadora_nao_confirmada', 'estaduais/MG', 'Remissão a anexo próprio sem representação identificada; suspeita conservadora, exige revisão.'], // 131
  ['anexo_ausente', 'anexo_ausente_na_fonte_textual', 'federal/decretos', 'Tabela ou relação própria determinada pelo decreto, representada somente pelo ponteiro bibliográfico; zero tabelas HTML/objetos visuais não substitui leitura do conteúdo inline.'], // 54
  ['anexo_ausente', 'suplemento_em_revisao_contextual', 'federal/decretos', 'Projeto, planta ou especificações próprias expressamente referidos como documentos que baixam com o ato não estão representados nesta transcrição. Valores, relações e articulado presentes são preservados; não se afirma inexistência em outras fontes nem causa no conversor.'], // 29
  ['anexo_ausente', 'objeto_aprovado_nao_reproduzido', 'federal/decretos', 'Aprovação de objeto identificado sem reprodução do objeto, ou remissão própria em outro parágrafo com somente fecho/assinaturas/rótulo; texto/números/pessoas substituídos por pontilhado também não são objeto reproduzido.'], // 10
  ['anexo_ausente', 'suplemento_tecnico_em_revisao_contextual', 'federal/decretos', 'Art. 1 aprova projetos e orçamentos que baixam com o ato. A tabela discrimina custos e arredondamento, mas não representa o projeto da variante/estação. Não confundir quadro de custos com desenho de engenharia. Integralidade não certificada até fonte complementar; nenhuma afirmação de inexistência universal ou causa no conversor.'], // 1
  ['anexo_ausente', 'modelo_proprio_ausente_na_transcricao', 'federal/decretos', 'Suplemento próprio referido pelo decreto ausente da transcrição: somente fecho, assinaturas, nota ou rótulo/link vazio, sem corpo do objeto.'], // 3
  ['anexo_ausente', 'nota_diplomatica_ausente_na_fonte_textual', 'federal/decretos', 'Nota diplomática integrante ausente nos HTML oficiais conferidos; aviso no próprio documento.'], // 1
  ['anexo_ausente', 'ambiguidade_documental_retida', 'federal/decretos', 'Aprovação/revisão de plano/quadro/estatuto remete a objeto ou ato externo, mas a transcrição mostra apenas aprovação/regras gerais/efeitos. Não foi demonstrado se essas disposições constituem integralmente o objeto; exige conferência da publicação/documento aprovado, sem afirmar incompletude comprovada.'], // 1
  ['anexo_ausente', 'orcamento_proprio_em_revisao_contextual', 'federal/decretos', 'Art. 1 aprova orçamento que com este baixa; tabela de Art. 3 só soma Fundos de Melhoramentos e Renovação. Não representa automaticamente orçamento de aquisição e montagem das 38 locomotivas. O literal do Art. 1 também contém a sequência truncada aparente “locomotivas ao deCr$”; preservada sem correção ou diagnóstico de causa. Integralidade não certificada até fonte complementar; nenhuma afirmação de inexistência universal ou causa no conversor.'], // 1
  ['outra', 'fidelidade_renderizada_em_revisao', 'reguladores/mds', 'Alerta conservador de renderização de listas, separadores ou apresentação. Exige contexto da estrutura HTML antes de inferir ausência; sem ausência normativa confirmada.'], // 1
  ['outra', 'cor_sem_significado_juridico_esclarecido', 'municipais/MA', 'Disposição em vermelho sem nota suficiente para inferir seu status; manter cor/rótulo e edição ou obter esclarecimento oficial.'], // 1
  ['outra', 'tipo_divergente_confirmado', 'municipais/PR', 'Epígrafe é Emenda à Lei Orgânica, não Lei Orgânica completa; tipo/rota exigem correção com controle de duplicatas.'], // 2
];

// Arquivos do acervo de 2026-12-06.
/** O arquivo traz só a epígrafe, a ementa e a data da publicação. Arquivo inteiro. */
const GO_SO_EPIGRAFE = 'estaduais/GO/decretos/1978/dec-1501-1978-id69409.md';
/** O registro lista este decreto com o mesmo estado e o mesmo motivo, mas o arquivo tem os dois artigos. Arquivo inteiro. */
const GO_COM_ARTIGOS = 'estaduais/GO/decretos/2021/dec-10017-2021-id104734.md';
/** O arquivo traz a ficha do catálogo da Assembleia. Arquivo inteiro. */
const SC_SO_FICHA = 'estaduais/SC/decretos/1989/dec-3194-1989-id37947.md';
/** O arquivo só tem a nota do conversor. Arquivo inteiro. */
const AP_SEM_CORPO = 'estaduais/AP/leis-ordinarias/2006/lei-1029-2006-p9793.md';
/** O corpo é o da Resolução nº 6.731, outro ato. Arquivo inteiro. */
const ES_OUTRO_ATO = 'estaduais/ES/resolucoes/2019/res-6732-2019-id40437.md';
/** O texto do ato está no arquivo e falta uma imagem. Cabeçalho inteiro e o corpo até o art. 1º. */
const ES_COM_IMAGEM = 'estaduais/ES/decretos-legislativos/2020/del-11-2020-id40768.md';
/** Fora do registro de pendências. Arquivo inteiro. */
const SEM_PENDENCIA = 'estaduais/GO/leis-ordinarias/2023/lei-21975-2023-id107186.md';

const ARQUIVOS: Record<string, string> = {
  [GO_SO_EPIGRAFE]: [
    '---',
    'titulo: "Decreto nº 1.501, de 29/05/1978"',
    'uf: "GO"',
    'tipo: "Decreto"',
    'numero: "1.501"',
    'data: 1978-05-29',
    'ementa: "Aprova o Regulamento do Instituto de Avaliação de Imóveis do Estado de Goiás - INAI."',
    'situacao: "Em Vigor"',
    'revogada: false',
    'versao_texto: "compilada (Legisla Goiás)"',
    'publicacao: ""',
    'fonte: "https://legisla.casacivil.go.gov.br/pesquisa_legislacao/69409"',
    'baixado_em: 2026-10-15',
    '---',
    '# Decreto nº 1.501, de 29/05/1978',
    '',
    '**GOVERNO DO ESTADO DE GOIÁS Secretaria de Estado da Casa Civil**',
    '',
    'DECRETO N° 1.501, DE 29 DE MAIO DE 1978',
    '',
    'Aprova o Regulamento do Instituto de Avaliação de Imóveis do Estado de Goiás - INAI.',
    '',
    '(D.O. de 11-08-1978)',
    '',
  ].join('\n'),
  [GO_COM_ARTIGOS]: [
    '---',
    'titulo: "Decreto nº 10.017, de 29/12/2021"',
    'uf: "GO"',
    'tipo: "Decreto"',
    'numero: "10.017"',
    'data: 2021-12-29',
    'ementa: "Altera o Decreto nº 9.836, de 22 de março de 2021, que estabelece para o exercício de 2021, os limites anuais de empenho e pagamento para os órgãos da Administração Direta e Indireta."',
    'situacao: "Em Vigor"',
    'revogada: false',
    'versao_texto: "compilada (Legisla Goiás)"',
    'publicacao: "DOE nº 23.707, 2021-12-30"',
    'fonte: "https://legisla.casacivil.go.gov.br/pesquisa_legislacao/104734"',
    'baixado_em: 2026-10-15',
    '---',
    '# Decreto nº 10.017, de 29/12/2021',
    '',
    'DECRETO Nº 10.017, DE 29 DE DEZEMBRO DE 2021',
    '',
    'Altera o Decreto nº 9.836, de 22 de março de 2021, que estabelece para o exercício de 2021, os limites anuais de empenho e pagamento para os órgãos da Administração Direta e Indireta.',
    '',
    'O **GOVERNADOR DO ESTADO DE GOIÁS**, no uso de suas atribuições constitucionais e legais, tendo e vista o que consta do Processo nº 202100004104666,',
    '',
    '**DECRETA:**',
    '',
    '**Art. 1º** Os Anexos I, II e III do Decreto nº 9.836, de 22 de março de 2021, passam a vigorar conforme os Anexos I, II e III deste Decreto.',
    '',
    '**Art. 2º** Este Decreto entra em vigor na data de sua publicação.',
    '',
    'Goiânia, 29 de dezembro de 2021; 133º da República.',
    '',
    'RONALDO CAIADO',
    '',
    'Governador do Estado',
    '',
    'ANEXOS I, II e III',
    '',
  ].join('\n'),
  [SC_SO_FICHA]: [
    '---',
    'titulo: "Decreto nº 3.194, de 3 de maio de 1989"',
    'uf: "SC"',
    'tipo: "Decreto"',
    'numero: "3194"',
    'data: 1989-05-03',
    'ementa: "APROVA O TERMO DE CONVENIO 087/89, CELEBRADO ENTRE O GOVERNO DO ESTADO DE SANTA CATARINA, ATRAVES DA SECRETARIA DE ESTADO DA EDUCAÇÃO E A PREFEITURA MUNICIPAL DE BRUSQUE."',
    'revogada: false',
    'publicacao: "DOSC 04/05/1989 PAG 003"',
    'data_publicacao: 1989-05-04',
    'versao_texto: "ficha do catálogo da ALESC, sem o texto do ato"',
    'fonte: "https://leis.alesc.sc.gov.br/ato-normativo/37947"',
    'baixado_em: 2026-10-15',
    '---',
    '# Decreto nº 3.194, de 3 de maio de 1989',
    '',
    'DEC-003194',
    '',
    'ORIGEM EXECUTIVO. DEC-003194 03/05/1989 VIG 04/05/1989 STATUS VIGENTE FONTE PUB DOSC 04/05/1989 PAG 003. EMENTA APROVA O TERMO DE CONVENIO 087/89, CELEBRADO ENTRE O GOVERNO DO ESTADO DE SANTA CATARINA, ATRAVES DA SECRETARIA DE ESTADO DA EDUCAÇÃO E A PREFEITURA MUNICIPAL DE BRUSQUE. INDEXACACONVENIO, SECRETARIA DA EDUCAÇÃO, PREFEITURA MUNICIPAL, BRUSQUE, (SC), DESENVOLVIMENTO, ENSINO DE PRIMEIRO GRAU. CATALOGOCONVENIO.',
    '',
  ].join('\n'),
  [AP_SEM_CORPO]: [
    '---',
    'titulo: "Lei Ordinária nº 1029, de 13/07/06"',
    'uf: "AP"',
    'tipo: "Lei Ordinária"',
    'numero: "1029"',
    'data: 2006-07-13',
    'ementa: "Proíbe a exigência de caução ou depósito prévio nas internações de pacientes em Hospitais Clínicas Particulares Conveniados, e dá outras providências."',
    'versao_texto: "texto integral do e-Legis"',
    'publicacao: "DOE nº 3813, 25/07/2006"',
    'fonte: "https://elegis.al.ap.leg.br/portal/proposicao/9793/texto-integral"',
    'baixado_em: 2026-10-13',
    '---',
    '# Lei Ordinária nº 1029, de 13/07/06',
    '',
    '> O e-Legis não traz o texto desta norma, só o título, a ementa e a publicação.',
    '',
  ].join('\n'),
  [ES_OUTRO_ATO]: [
    '---',
    'titulo: "Resolução nº 6732/2019"',
    'uf: "ES"',
    'tipo: "Resolução"',
    'numero: "6732"',
    'data: 2019-11-20',
    'ementa: "Requerimento de Prorrogação da CPI das Licenças por mais 360 dias."',
    'situacao: "Em Vigor"',
    'revogada: false',
    'versao_texto: "HTML do sistema de legislação da Assembleia (compilado quando disponível)"',
    'fonte: "https://www3.al.es.gov.br/legislacao/norma.aspx?id=40437"',
    'arquivo: "https://www3.al.es.gov.br/Arquivo/Documents/legislacao/html/RES67322019.html"',
    'baixado_em: 2026-10-15',
    '---',
    '# Resolução nº 6732/2019',
    '',
    'RESOLUÇÃO Nº 6.731, de 20 de novembro de 2019.',
    '',
    'Autoriza a Transposição do prazo da Comissão Parlamentar de Inquérito, criada pela Resolução nº 5.909, de 05 de fevereiro de 2019.',
    '',
    '**A MESA DA ASSEMBLEIA LEGISLATIVA DO ESTADO DO ESPÍRITO SANTO**, usando das atribuições que lhe são conferidas pelo artigo 17, XXVI, combinado com o artigo 59, § 12 do Regimento Interno, aprovado pela Resolução nº 2.700, de 15 de julho de 2009, de acordo com a aprovação do Requerimento nº 15/2019, na Sessão Ordinária do dia 20 de novembro de 2019, promulga a seguinte Resolução:',
    '',
    '**Art. 1º** Fica autorizada a utilização na Sessão Legislativa de 2020 (Segunda Sessão Legislativa Ordinária da Décima Nona Legislatura), o prazo de funcionamento da Comissão Parlamentar de Inquérito, criada pela Resolução nº 5.909, de 05.02.2019, para, apurar as recorrentes denúncias de maus-tratos contra animais no Espírito Santo, inclusive com relatos recentes de cães mantidos amarrados, abandonados sem comida e sem proteção no bairro Jardim Camburi e casos de gatos envenenados no Bairro São Pedro, em Vitória, fatos amplamente divulgados na imprensa local, ante o grande interesse da população que busca pelo término desses atos de crueldade contra animais indefesos.',
    '',
    '**Art. 2º** Esta Resolução entra em vigor na data de sua publicação.',
    '',
    'Palácio Domingos Martins, em 20 de novembro de 2019.',
    '',
    'ERICK MUSSO',
    '',
    'Presidente',
    '',
    'Este texto não substitui o publicado no DPL. de 21/11/2019.',
    '',
  ].join('\n'),
  [ES_COM_IMAGEM]: [
    '---',
    'titulo: "Decreto Legislativo nº 11/2020"',
    'uf: "ES"',
    'tipo: "Decreto Legislativo"',
    'numero: "11"',
    'data: 2020-04-30',
    'ementa: "Reconhece, para os fins do disposto no art. 65 da Lei Complementar Federal nº 101, de 4 de maio de 2000, a ocorrência do estado de calamidade pública no Município de Ibiraçu."',
    'situacao: "Em Vigor"',
    'revogada: false',
    'versao_texto: "arquivo (Word) do sistema de legislação da Assembleia (texto original)"',
    'fonte: "https://www3.al.es.gov.br/legislacao/norma.aspx?id=40768"',
    'arquivo: "https://www3.al.es.gov.br/Arquivo/Documents/legislacao/image/DeLe112020.docx"',
    'observacao_fonte: "A epígrafe do texto traz a data 2020-05-30; o fecho e a listagem da fonte dão 2020-04-30."',
    'imagens_nao_transcritas: "1: imagem ou objeto dentro do arquivo"',
    'baixado_em: 2026-12-03',
    '---',
    '# Decreto Legislativo nº 11/2020',
    '',
    '**ESTADO DO ESPÍRITO SANTO**',
    '',
    '**ASSEMBLEIA LEGISLATIVA**',
    '',
    'DECRETO LEGISLATIVO N° 11/2020, DE 30 DE MAIO DE 2020',
    '',
    'Reconhece, para os fins do disposto no art. 65 da Lei Complementar Federal nº 101, de 4 de maio de 2000, a ocorrência do estado de calamidade pública no Município de Ibiraçu/ES.',
    '',
    '**A MESA DA ASSEMBLEIA LEGISLATIVA DO ESTADO DO ESPÍRITO SANTO**, usando das atribuições que lhe são conferidas pelo artigo 17, XXVI do Regimento Interno, aprovado pela Resolução nº 2.700, de 15 de julho de 2009, promulga o seguinte Decreto Legislativo:',
    '',
    '**Art. 1º** Fica reconhecida, para efeitos do art. 65 da Lei Complementar Federal nº 101, de 4 de maio de 2000, a ocorrência do estado de calamidade pública no âmbito do Município de Ibiraçu/ES, para fins de enfrentamento à pandemia causada pelo novo coronavírus (Covid-19), com efeitos até 31 de julho de 2020.',
    '',
  ].join('\n'),
  [SEM_PENDENCIA]: [
    '---',
    'titulo: "Lei Ordinária nº 21.975, de 29/05/2023"',
    'uf: "GO"',
    'tipo: "Lei Ordinária"',
    'numero: "21.975"',
    'data: 2023-05-29',
    'ementa: "Concede o título de cidadania que especifica."',
    'situacao: "Em Vigor"',
    'revogada: false',
    'versao_texto: "compilada (Legisla Goiás)"',
    'publicacao: "DOE nº 24.049, 2023-05-29"',
    'fonte: "https://legisla.casacivil.go.gov.br/pesquisa_legislacao/107186"',
    'baixado_em: 2026-12-04',
    '---',
    '# Lei Ordinária nº 21.975, de 29/05/2023',
    '',
    'LEI Nº 21.975, DE 29 DE MAIO DE 2023',
    '',
    'Concede o título de cidadania que especifica.',
    '',
    'A **ASSEMBLEIA LEGISLATIVA DO ESTADO DE GOIÁS**, nos termos do art. 10 da Constituição Estadual, decreta e eu sanciono a seguinte Lei:',
    '',
    '**Art. 1º** Fica concedido a CAROLLINE REBELLATO SANCHES PIOVESAN o Título Honorífico de Cidadã Goiana.  ',
    '- Redação dada pela Lei nº 22.303, de 3-10-2023.',
    '',
    '~~Art. 1º Fica concedido a CAROLLINE REBELLATO SANCHES o Título Honorífico de Cidadã Goiana.~~',
    '',
    '**Art. 2º** Esta Lei entra em vigor na data de sua publicação.',
    '',
    'Goiânia, 29 de maio de 2023; 135º da República.',
    '',
    'RONALDO CAIADO',
    '',
    'Governador do Estado',
    '',
    'DELEGADO EDUARDO PRADO',
    '',
    'Deputado Estadual',
    '',
    '.',
    '',
  ].join('\n'),
};

// Itens do registro para os arquivos acima, como o registro os traz.
const PENDENCIAS: Pendencia[] = [
  {
    caminho: GO_SO_EPIGRAFE,
    estado: 'pagina_em_imagem_sem_transcricao',
    motivo: 'A página da fonte traz só a epígrafe e a ementa: o texto do ato está no arquivo digitalizado ligado a ela, sem transcrição.',
  },
  {
    caminho: GO_COM_ARTIGOS,
    estado: 'pagina_em_imagem_sem_transcricao',
    motivo: 'A página da fonte traz só a epígrafe e a ementa: o texto do ato está no arquivo digitalizado ligado a ela, sem transcrição.',
  },
  {
    caminho: SC_SO_FICHA,
    estado: 'somente_ficha_do_catalogo',
    motivo: 'A Assembleia só publica a ficha do decreto no catálogo (data, publicação e ementa), sem o texto.',
  },
  {
    caminho: AP_SEM_CORPO,
    estado: 'somente_ficha_do_catalogo',
    motivo: 'O e-Legis não traz o texto desta norma, só o título, a ementa e a publicação.',
  },
  {
    caminho: ES_OUTRO_ATO,
    estado: 'texto_de_outro_ato_na_fonte',
    motivo: 'A página da fonte para este ato traz o texto de outro ("RESOLUÇÃO Nº 6.731, de 20 de novembro de 2019"): falta o texto próprio.',
  },
  {
    caminho: ES_COM_IMAGEM,
    estado: 'conteudo_visual_sem_transcricao',
    motivo: 'Texto da fonte com imagem no corpo do ato (quadro, figura ou organograma): o arquivo traz o texto sem ela.',
  },
];

function pendenciaDe(caminho: string): Pendencia {
  const pendencia = PENDENCIAS.find((item) => item.caminho === caminho);
  if (pendencia === undefined) throw new Error(`sem pendência: ${caminho}`);
  return pendencia;
}

function registros(): RegistroNorma[] {
  return Object.entries(ARQUIVOS).map(([caminho, conteudo]) => {
    const registro = registroDaNorma(caminho, conteudo, false);
    if (registro === null) throw new Error(`fixture inválida: ${caminho}`);
    return registro;
  });
}

const ABERTURA = 'Integralidade pendente: o registro de pendências do acervo de 2026-12-03 lista esta norma. ';
const FECHO = ' Confira a fonte antes de citar.';

describe('classes das pendências de integralidade', () => {
  it.each(ESTADOS_DO_REGISTRO)('%s: estado %s em %s', (classe, estado, _fonte, motivo) => {
    expect(classeDaPendencia({ estado, motivo })).toBe(classe);
  });

  it('a tabela tem os 24 estados do registro de 2026-12-03', () => {
    expect(new Set(ESTADOS_DO_REGISTRO.map(([, estado]) => estado)).size).toBe(24);
  });

  it('um estado sem regra cai na classe "outra", e a página em imagem sem pista no motivo é texto incompleto', () => {
    expect(classeDaPendencia({ estado: 'estado_que_o_registro_ainda_nao_tem', motivo: 'Motivo novo.' })).toBe('outra');
    expect(classeDaPendencia({ estado: 'pendente', motivo: '' })).toBe('outra');
    // Sem motivo, nada diz que o texto do ato falta inteiro: vale a classe menos grave.
    expect(classeDaPendencia({ estado: 'pagina_em_imagem_sem_transcricao', motivo: '' })).toBe('texto_incompleto');
    // Estado do registro de 2026-11-01, que o de dezembro não tem mais.
    expect(
      classeDaPendencia({
        estado: 'representacao_unicode_divergente',
        motivo: 'Diferença literal de dupla decodificação demonstrada entre MD publicado e fonte UTF-8; recuperação ainda retida pelos gates individuais. Não afirma ausência normativa.',
      }),
    ).toBe('caracteres_divergentes');
  });

  it('o texto por OCR sem revisão tem classe própria, com o aviso de que números e datas podem ter erro', () => {
    const pendencia = {
      caminho: 'estaduais/GO/decretos-lei/1937/dl-004-1937-id102911.md',
      estado: 'texto_por_ocr_sem_revisao',
      motivo: 'O texto do ato veio por OCR do arquivo digitalizado ligado à página da fonte, sem revisão: pode ter erro de reconhecimento, inclusive no número e na data.',
    };
    expect(classeDaPendencia(pendencia)).toBe('ocr_sem_revisao');
    expect(semTextoProprio('ocr_sem_revisao')).toBe(false);
    const aviso = avisoDaPendencia(pendencia, '2026-12-24');
    expect(aviso).toContain('O texto do ato veio de reconhecimento de caracteres (OCR) da página digitalizada, sem revisão');
    expect(aviso).not.toContain('O texto está preservado');
    expect(descreverClasses([{ classe: 'ocr_sem_revisao', quantidade: 3 }])).toBe('3 com texto de OCR sem revisão');
  });

  it('só duas classes são de arquivo sem o texto do próprio ato', () => {
    const semTexto = ESTADOS_DO_REGISTRO.map(([classe]) => classe).filter(semTextoProprio);
    expect([...new Set(semTexto)]).toEqual(['sem_texto_do_ato', 'texto_de_outro_ato']);
    expect(semTextoProprio('texto_incompleto')).toBe(false);
    expect(semTextoProprio('anexo_ausente')).toBe(false);
  });

  it('o aviso de uma norma sem o texto do ato não diz que o texto está preservado', () => {
    const goias = avisoDaPendencia(pendenciaDe(GO_SO_EPIGRAFE), '2026-12-03');
    expect(goias).toBe(
      `${ABERTURA}O arquivo do acervo não traz o texto do ato: traz só o que a fonte publica em texto, como a epígrafe e a ementa ou a ficha do catálogo. ` +
        'Não cite esse conteúdo como o texto da norma. ' +
        `Motivo registrado: "A página da fonte traz só a epígrafe e a ementa: o texto do ato está no arquivo digitalizado ligado a ela, sem transcrição".${FECHO}`,
    );
    const outroAto = avisoDaPendencia(pendenciaDe(ES_OUTRO_ATO), '2026-12-03');
    expect(outroAto).toBe(
      `${ABERTURA}O texto do arquivo é de outro ato: na fonte, a página desta norma traz o texto de outra. Não cite esse texto como o desta norma. ` +
        `Motivo registrado: "A página da fonte para este ato traz o texto de outro ("RESOLUÇÃO Nº 6.731, de 20 de novembro de 2019"): falta o texto próprio".${FECHO}`,
    );
    for (const aviso of [goias, outroAto, avisoDaPendencia(pendenciaDe(SC_SO_FICHA), '2026-12-03')]) {
      expect(aviso).not.toContain('O texto está preservado');
    }
  });

  it('o aviso diz o que falta nas classes de texto incompleto, trecho ilegível e imagem ausente', () => {
    const [, , , motivoBcb = ''] = ESTADOS_DO_REGISTRO.find(([, estado, fonte]) => estado === 'pagina_em_imagem_sem_transcricao' && fonte === 'reguladores/bcb') ?? [];
    const incompleto = avisoDaPendencia(
      { caminho: 'reguladores/bcb/cartas-circulares/1984/carta-circ-1002-1984.md', estado: 'pagina_em_imagem_sem_transcricao', motivo: motivoBcb },
      '2026-12-03',
    );
    expect(incompleto).toBe(
      `${ABERTURA}Falta parte do texto do ato: a fonte corta o texto ou traz página só em imagem, sem transcrição. ` +
        `Motivo registrado: "PDF da versão original com página em imagem (anexo, tabela ou formulário escaneado) sem camada de texto: o arquivo traz só o texto das outras páginas".${FECHO}`,
    );
    const ilegivel = avisoDaPendencia(
      {
        caminho: 'municipais/BA/salvador/decretos/2020/decretos-33082-2020-dom-7834-dec-33082.md',
        estado: 'texto_ilegivel_na_transcricao',
        motivo: 'O PDF do Diário Oficial do Município traz trechos em fonte sem mapa de caracteres, que não têm leitura: o arquivo os marca em 46 pontos.',
      },
      '2026-12-03',
    );
    expect(ilegivel).toContain('O texto tem trechos ilegíveis: a conversão da fonte não recuperou as letras desses trechos.');
    expect(ilegivel).not.toContain('O texto está preservado');
    // A imagem que falta não tira o texto do ato: o aviso mantém que o texto está preservado.
    expect(avisoDaPendencia(pendenciaDe(ES_COM_IMAGEM), '2026-12-03')).toBe(
      `${ABERTURA}O texto está preservado, mas ainda não foi validado como completo. ` +
        'O texto não traz uma imagem que a fonte tem no corpo do ato, como tabela, figura, mapa ou quadro. ' +
        `Motivo registrado: "Texto da fonte com imagem no corpo do ato (quadro, figura ou organograma): o arquivo traz o texto sem ela".${FECHO}`,
    );
  });

  it('soma as pendências por classe, da maior para a menor, e descreve as classes em palavras', () => {
    // Todos os pares de estado e motivo do registro de 2026-12-06 para Santa Catarina, com as contagens.
    const classes = contarPorClasse([
      { estado: 'conteudo_visual_sem_transcricao', motivo: 'Página da fonte com imagem no corpo do ato (tabela, figura ou mapa): o arquivo traz o texto sem ela.', quantidade: 215 },
      { estado: 'somente_ficha_do_catalogo', motivo: 'A Assembleia só publica a ficha do decreto no catálogo (data, publicação e ementa), sem o texto.', quantidade: 10924 },
      { estado: 'texto_de_outro_ato_na_fonte', motivo: 'A página da fonte para este ato traz o texto de outro ("Lei Complementar nº 322, de 2 de março de 2006"): falta o texto próprio.', quantidade: 1 },
      { estado: 'texto_de_outro_ato_na_fonte', motivo: 'A página da fonte para este ato traz o texto de outro ("Lei nº 16.673, de 11 de agosto de 2015"): falta o texto próprio.', quantidade: 1 },
      { estado: 'texto_de_outro_ato_na_fonte', motivo: 'A página da fonte para este ato traz o texto de outro ("Lei nº 18.302, de 23 de dezembro de 2021"): falta o texto próprio.', quantidade: 1 },
      { estado: 'texto_de_outro_ato_na_fonte', motivo: 'A página da fonte para este ato traz o texto de outro ("Lei nº 18.329, de 5 de janeiro de 2022"): falta o texto próprio.', quantidade: 1 },
      { estado: 'texto_de_outro_ato_na_fonte', motivo: 'A página da fonte para este ato traz o texto de outro ("Lei nº 19.231, de 22 de janeiro de 2025"): falta o texto próprio.', quantidade: 1 },
      { estado: 'texto_de_outro_ato_na_fonte', motivo: 'A página da fonte para este ato traz o texto de outro ("Lei nº 19.241, de 22 de janeiro de 2025"): falta o texto próprio.', quantidade: 1 },
      { estado: 'texto_de_outro_ato_na_fonte', motivo: 'A página da fonte para este ato traz o texto de outro ("Lei nº 6.696, de 6 de dezembro de 1985"): falta o texto próprio.', quantidade: 1 },
      { estado: 'texto_ilegivel_na_transcricao', motivo: 'O texto da fonte traz 32 caracteres perdidos (U+FFFD) no lugar de letras ou sinais.', quantidade: 1 },
      { estado: 'texto_ilegivel_na_transcricao', motivo: 'O texto da fonte traz 41 caracteres perdidos (U+FFFD) no lugar de letras ou sinais.', quantidade: 1 },
    ]);
    expect(classes).toEqual([
      { classe: 'sem_texto_do_ato', quantidade: 10_924 },
      { classe: 'imagem_ausente', quantidade: 215 },
      { classe: 'texto_de_outro_ato', quantidade: 7 },
      { classe: 'trecho_ilegivel', quantidade: 2 },
    ]);
    expect(descreverClasses(classes)).toBe(
      '10924 sem o texto do ato (o arquivo traz só a epígrafe e a ementa, ou a ficha do catálogo); ' +
        '215 com imagem do corpo do ato sem transcrição; 7 com o texto de outro ato no lugar do próprio; 2 com trechos ilegíveis',
    );
    expect(contarPorClasse([])).toEqual([]);
  });
});

describe('classes das pendências nas ferramentas', () => {
  let pasta: string;
  let indice: IndiceSqlite;
  let servico: ServicoLeis;

  beforeAll(() => {
    pasta = mkdtempSync(join(tmpdir(), 'leis-mcp-integralidade-'));
    const acervo = join(pasta, 'acervo');
    for (const [caminho, conteudo] of Object.entries(ARQUIVOS)) {
      mkdirSync(dirname(join(acervo, caminho)), { recursive: true });
      writeFileSync(join(acervo, caminho), conteudo);
    }
    indice = abrirIndiceEscrita(join(pasta, 'indice.sqlite'));
    indice.gravarNormas(registros());
    indice.substituirPendencias(PENDENCIAS);
    indice.gravarMeta({
      versao_esquema: String(VERSAO_ESQUEMA),
      commit: 'a'.repeat(40),
      sincronizado_em: '2026-12-04T12:00:00.000Z',
      escopo: JSON.stringify(['estaduais']),
      corpo: JSON.stringify([]),
      remoto: 'file:///fixtures',
      ramo: 'main',
      pendencias_data: '2026-12-03',
      pendencias_criterio: 'Textos preservados; integralidade não validada.',
    });
    servico = new ServicoLeis({ indice: () => indice, acervo: new AcervoLocal(acervo), buscaTextual: new RipgrepLocal({ binario: 'rg', raiz: acervo }) });
  });

  afterAll(() => {
    indice?.fechar();
    rmSync(pasta, { recursive: true, force: true });
  });

  it('o índice lê o corpo de Goiás e de Santa Catarina como texto: só o registro diz que o texto do ato falta', () => {
    expect(indice.porCaminho(GO_SO_EPIGRAFE)?.semTexto).toBe(false);
    expect(indice.porCaminho(GO_COM_ARTIGOS)?.semTexto).toBe(false);
    expect(indice.porCaminho(SC_SO_FICHA)?.semTexto).toBe(false);
    expect(indice.porCaminho(ES_OUTRO_ATO)?.semTexto).toBe(false);
    // O arquivo do Amapá só tem a nota do conversor: o índice já o marca sem texto.
    expect(indice.porCaminho(AP_SEM_CORPO)?.semTexto).toBe(true);
  });

  it('leis_buscar mostra a classe da pendência e marca sem texto as normas sem o texto do próprio ato', async () => {
    const resposta = await servico.buscar({ esfera: 'estaduais', limite: 20 });
    const itens = new Map(lista(resposta['itens']).map((item) => [String(item['caminho']), item]));
    expect(itens.size).toBe(7);
    // O item repete o que o registro diz, também para o decreto de Goiás que tem artigos: a busca não abre o arquivo.
    for (const caminho of [GO_SO_EPIGRAFE, GO_COM_ARTIGOS, SC_SO_FICHA, AP_SEM_CORPO]) {
      expect(itens.get(caminho)).toMatchObject({ integralidade: 'pendente', pendencia: 'sem_texto_do_ato', sem_texto: true });
    }
    expect(itens.get(ES_OUTRO_ATO)).toMatchObject({ integralidade: 'pendente', pendencia: 'texto_de_outro_ato', sem_texto: true });
    // A imagem que falta não tira o texto do ato.
    expect(itens.get(ES_COM_IMAGEM)).toMatchObject({ integralidade: 'pendente', pendencia: 'imagem_ausente' });
    expect(itens.get(ES_COM_IMAGEM)).not.toHaveProperty('sem_texto');
    for (const campo of ['integralidade', 'pendencia', 'sem_texto']) expect(itens.get(SEM_PENDENCIA)).not.toHaveProperty(campo);
    // O formato completo sempre tem o campo sem_texto.
    const completo = await servico.buscar({ esfera: 'estaduais', limite: 20, formato: 'completo' });
    const completos = new Map(lista(completo['itens']).map((item) => [String(item['caminho']), item]));
    expect(completos.get(GO_SO_EPIGRAFE)).toMatchObject({ sem_texto: true, pendencia: 'sem_texto_do_ato' });
    expect(completos.get(ES_COM_IMAGEM)).toMatchObject({ sem_texto: false, pendencia: 'imagem_ausente' });
    expect(completos.get(SEM_PENDENCIA)).toMatchObject({ sem_texto: false });
  });

  it('leis_obter devolve o que o arquivo de Goiás traz, com o aviso em primeiro lugar e a marca de norma sem texto', async () => {
    const resposta = await servico.obter({ referencia: GO_SO_EPIGRAFE });
    expect(objeto(resposta['norma'])).toMatchObject({ integralidade: 'pendente', pendencia: 'sem_texto_do_ato', sem_texto: true });
    expect(resposta['integralidade']).toStrictEqual({
      classe: 'sem_texto_do_ato',
      estado: 'pagina_em_imagem_sem_transcricao',
      motivo: 'A página da fonte traz só a epígrafe e a ementa: o texto do ato está no arquivo digitalizado ligado a ela, sem transcrição.',
      registro_de: '2026-12-03',
    });
    const avisos = textos(resposta['avisos']);
    expect(avisos[0]).toBe(avisoDaPendencia(pendenciaDe(GO_SO_EPIGRAFE), '2026-12-03'));
    expect(avisos.join(' ')).not.toContain('O texto está preservado');
    // O arquivo sai como está: a epígrafe, a ementa e a data da publicação.
    expect(resposta['texto']).toBe(
      [
        '# Decreto nº 1.501, de 29/05/1978',
        '',
        '**GOVERNO DO ESTADO DE GOIÁS Secretaria de Estado da Casa Civil**',
        '',
        'DECRETO N° 1.501, DE 29 DE MAIO DE 1978',
        '',
        'Aprova o Regulamento do Instituto de Avaliação de Imóveis do Estado de Goiás - INAI.',
        '',
        '(D.O. de 11-08-1978)',
      ].join('\n'),
    );
    expect(objeto(resposta['pagina'])['artigos']).toBe(0);
  });

  it('leis_obter diz que o arquivo não traz o texto quando o artigo pedido não existe por isso', async () => {
    await expect(servico.obter({ referencia: GO_SO_EPIGRAFE, artigo: '1' })).rejects.toMatchObject({
      codigo: 'dispositivo_nao_encontrado',
      message: 'Art. 1º não encontrado nesta norma. O registro de pendências do acervo diz que o arquivo não traz o texto deste ato.',
      proximoPasso: expect.stringContaining('fonte oficial'),
    });
    // O arquivo do Espírito Santo tem os artigos de outro ato: o erro diz de quem é o texto e não sugere artigos.
    await expect(servico.obter({ referencia: ES_OUTRO_ATO, artigo: '9' })).rejects.toMatchObject({
      codigo: 'dispositivo_nao_encontrado',
      message: 'Art. 9º não encontrado nesta norma. O registro de pendências do acervo diz que o arquivo traz o texto de outro ato.',
      proximoPasso: expect.stringContaining('fonte oficial'),
      sugestoes: [],
    });
    // Numa norma com o texto do ato, o erro continua o de sempre.
    const comum = { codigo: 'dispositivo_nao_encontrado', message: 'Art. 9º não encontrado nesta norma.', proximoPasso: expect.stringContaining('Confira o número') };
    await expect(servico.obter({ referencia: SEM_PENDENCIA, artigo: '9' })).rejects.toMatchObject(comum);
    // O decreto de Goiás que o registro lista tem dois artigos: o art. 9º não está entre eles, e o erro é o comum.
    await expect(servico.obter({ referencia: GO_COM_ARTIGOS, artigo: '9' })).rejects.toMatchObject(comum);
    // A imagem que falta não muda o erro.
    await expect(servico.obter({ referencia: ES_COM_IMAGEM, artigo: '9' })).rejects.toMatchObject(comum);
  });

  it('leis_obter mostra o conflito quando o registro diz que falta o texto e o arquivo tem artigos', async () => {
    // O registro dá a este decreto o mesmo estado e o mesmo motivo do decreto que só tem a epígrafe.
    expect(pendenciaDe(GO_COM_ARTIGOS)).toMatchObject({ estado: pendenciaDe(GO_SO_EPIGRAFE).estado, motivo: pendenciaDe(GO_SO_EPIGRAFE).motivo });
    const resposta = await servico.obter({ referencia: GO_COM_ARTIGOS });
    expect(objeto(resposta['norma'])).toMatchObject({ integralidade: 'pendente', pendencia: 'sem_texto_do_ato', sem_texto: true });
    const avisos = textos(resposta['avisos']);
    expect(avisos[0]).toBe(avisoDaPendencia(pendenciaDe(GO_COM_ARTIGOS), '2026-12-03'));
    expect(avisos[1]).toBe(
      'O arquivo tem 2 artigo(s), ao contrário do que o registro de pendências diz. ' +
        'O registro pode estar errado ou atrasado para esta norma: confira o texto na fonte oficial antes de citar.',
    );
    expect(objeto(resposta['pagina'])['artigos']).toBe(2);
    expect(String(resposta['texto'])).toContain(
      '**Art. 1º** Os Anexos I, II e III do Decreto nº 9.836, de 22 de março de 2021, passam a vigorar conforme os Anexos I, II e III deste Decreto.',
    );
    // O artigo sai, com os dois avisos na frente.
    const artigo = await servico.obter({ referencia: GO_COM_ARTIGOS, artigo: '1' });
    expect(objeto(artigo['dispositivo'])['texto']).toBe(
      '**Art. 1º** Os Anexos I, II e III do Decreto nº 9.836, de 22 de março de 2021, passam a vigorar conforme os Anexos I, II e III deste Decreto.',
    );
    expect(textos(artigo['avisos']).slice(0, 2)).toEqual(avisos.slice(0, 2));
    // No arquivo que só tem a epígrafe, não há conflito para mostrar.
    const soEpigrafe = await servico.obter({ referencia: GO_SO_EPIGRAFE });
    expect(textos(soEpigrafe['avisos']).join(' ')).not.toContain('ao contrário do que o registro');
  });

  it('leis_obter avisa pela ficha do catálogo de Santa Catarina, no registro e na versão do texto', async () => {
    const resposta = await servico.obter({ referencia: SC_SO_FICHA });
    const avisos = textos(resposta['avisos']);
    expect(avisos[0]).toBe(avisoDaPendencia(pendenciaDe(SC_SO_FICHA), '2026-12-03'));
    expect(avisos).toContain('O arquivo não traz o texto do ato (versao_texto: "ficha do catálogo da ALESC, sem o texto do ato").');
    expect(avisos.join(' ')).not.toContain('não é a versão compilada');
    expect(String(resposta['texto'])).toContain('ORIGEM EXECUTIVO. DEC-003194 03/05/1989');
    expect(objeto(resposta['norma'])).toMatchObject({ sem_texto: true, pendencia: 'sem_texto_do_ato' });
  });

  it('leis_obter devolve texto vazio quando o arquivo não tem nada no corpo, com os dois avisos', async () => {
    const resposta = await servico.obter({ referencia: AP_SEM_CORPO });
    expect(resposta['texto']).toBe('');
    const avisos = textos(resposta['avisos']);
    expect(avisos[0]).toBe(avisoDaPendencia(pendenciaDe(AP_SEM_CORPO), '2026-12-03'));
    expect(avisos).toContain('A fonte oficial não disponibiliza o texto desta norma; o acervo guarda só os metadados.');
  });

  it('leis_obter avisa antes de tudo que o texto é de outro ato, também na leitura de um artigo', async () => {
    const inteira = await servico.obter({ referencia: ES_OUTRO_ATO });
    expect(objeto(inteira['norma'])).toMatchObject({ pendencia: 'texto_de_outro_ato', sem_texto: true });
    expect(objeto(inteira['integralidade'])['classe']).toBe('texto_de_outro_ato');
    expect(textos(inteira['avisos'])[0]).toBe(avisoDaPendencia(pendenciaDe(ES_OUTRO_ATO), '2026-12-03'));
    // O corpo é o da Resolução 6.731: o aviso é o que impede a leitura como texto da 6.732.
    expect(String(inteira['texto'])).toContain('RESOLUÇÃO Nº 6.731, de 20 de novembro de 2019.');
    const artigo = await servico.obter({ referencia: ES_OUTRO_ATO, artigo: '2' });
    expect(objeto(artigo['dispositivo'])['texto']).toBe('**Art. 2º** Esta Resolução entra em vigor na data de sua publicação.');
    expect(textos(artigo['avisos'])[0]).toContain('O texto do arquivo é de outro ato');
    // O registro já diz que os artigos do arquivo são de outro ato: não há conflito para mostrar.
    expect(objeto(inteira['pagina'])['artigos']).toBeGreaterThan(0);
    expect(textos(inteira['avisos']).join(' ')).not.toContain('ao contrário do que o registro');
  });

  it('leis_obter põe o aviso da imagem ausente depois dos avisos da norma', async () => {
    const resposta = await servico.obter({ referencia: ES_COM_IMAGEM });
    expect(objeto(resposta['norma'])).toMatchObject({ pendencia: 'imagem_ausente' });
    expect(objeto(resposta['norma'])).not.toHaveProperty('sem_texto');
    const avisos = textos(resposta['avisos']);
    expect(avisos.at(-1)).toBe(avisoDaPendencia(pendenciaDe(ES_COM_IMAGEM), '2026-12-03'));
    expect(avisos.at(-1)).toContain('O texto está preservado');
  });

  it('leis_cobertura conta as pendências por classe e diz na lacuna o que falta', async () => {
    const resposta = await servico.cobertura({ esfera: 'estaduais' });
    expect(resposta['integralidade']).toEqual({
      pendentes_no_recorte: 6,
      por_classe: [
        { classe: 'sem_texto_do_ato', quantidade: 4 },
        { classe: 'texto_de_outro_ato', quantidade: 1 },
        { classe: 'imagem_ausente', quantidade: 1 },
      ],
      pendentes_no_registro: 6,
      registro_de: '2026-12-03',
      criterio: 'Textos preservados; integralidade não validada.',
    });
    const lacunas = textos(resposta['lacunas']);
    expect(lacunas).toContain(
      '6 norma(s) do recorte com integralidade pendente no registro do acervo: ' +
        '4 sem o texto do ato (o arquivo traz só a epígrafe e a ementa, ou a ficha do catálogo); ' +
        '1 com o texto de outro ato no lugar do próprio; 1 com imagem do corpo do ato sem transcrição.',
    );
    expect(lacunas.join(' ')).not.toContain('o texto está preservado');
    const santaCatarina = await servico.cobertura({ uf: 'SC' });
    expect(objeto(santaCatarina['integralidade'])).toMatchObject({
      pendentes_no_recorte: 1,
      por_classe: [{ classe: 'sem_texto_do_ato', quantidade: 1 }],
    });
    // Das três normas de Goiás, a lei de 2023 está fora do registro.
    const goias = await servico.cobertura({ uf: 'GO' });
    expect(objeto(goias['indice'])['normas_no_recorte']).toBe(3);
    expect(objeto(goias['integralidade'])).toMatchObject({
      pendentes_no_recorte: 2,
      por_classe: [{ classe: 'sem_texto_do_ato', quantidade: 2 }],
    });
    const espiritoSanto = await servico.cobertura({ uf: 'ES' });
    expect(objeto(espiritoSanto['integralidade'])).toMatchObject({
      pendentes_no_recorte: 2,
      por_classe: [
        { classe: 'texto_de_outro_ato', quantidade: 1 },
        { classe: 'imagem_ausente', quantidade: 1 },
      ],
    });
  });

  it('o recurso leis:// de uma norma sem o texto do ato termina com o aviso da classe', async () => {
    const recurso = await servico.lerRecurso(GO_SO_EPIGRAFE);
    expect(recurso.endsWith(`[${avisoDaPendencia(pendenciaDe(GO_SO_EPIGRAFE), '2026-12-03')}]\n`)).toBe(true);
    expect(recurso).toContain('O arquivo do acervo não traz o texto do ato');
  });
});
