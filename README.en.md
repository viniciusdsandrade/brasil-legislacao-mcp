# leis-mcp

[Português](README.md) | **English**

leis-mcp is an MCP server for the Brazilian legislation corpus [viniciusdsandrade/leis](https://github.com/viniciusdsandrade/leis). It finds, reads and cites norms from a local, read-only clone of the corpus.

> [!IMPORTANT]
> The texts are for information only. They do not replace the publication in the Diário Oficial. Always cite the `fonte` field of the result.

## What it does

- It searches norms by words and filters. It searches the title and the summary, and it can also search the body.
- It reads a full norm in pages of articles, or one provision: article, paragraph, item or letter.
- It shows which norms revoked, changed, regulated or converted a federal or state norm, and gives a notice when the text can be without these changes.
- It counts norms by sphere, kind, UF, agency, court, city and decade.
- It shows the gaps of the corpus for a slice, and the state of the local index.
- It gives a notice when the official source marks a norm as not in force, and when the text can be incomplete.
- It shows who signed a norm, from the base commits of the corpus history.

## Status

Version 0.4.0. Get it with `npx` from the GitHub release (see [Install](#install)). The package is not in the npm registry.

## Requirements

- Node.js 22 or later.
- git 2.37 or later. The sync uses `git sparse-checkout set --cone` and the cone mode as default.
- ripgrep (`rg`). It is necessary only for body search in folders that are not in `LEIS_CORPO`.

## Install

1. Run the first sync. It clones the corpus and makes the index:

   ```sh
   LEIS_ESCOPO=constituicao,federal npx -y --allow-remote=all https://github.com/viniciusdsandrade/brasil-legislacao-mcp/releases/download/v0.4.0/leis-mcp-0.4.0.tgz sync
   ```

   The option `--allow-remote=all` lets npm install the package from the release URL. Since npm 12, npm refuses a package from a URL without this option, with the error `EALLOWREMOTE`. npm 10 and npm 11 also accept the option.

2. Connect your MCP client. The folder [clients](clients/README.md) has a guide for Claude Code, Codex, Grok, Antigravity and the GLM clients.

To use the source code, clone this repository and run `npm ci`. The `prepare` script builds `dist`. Then use `node dist/cli.js` in place of `npx -y --allow-remote=all <package>`.

## Commands

| Command | What it does |
| --- | --- |
| `leis-mcp` or `leis-mcp serve` | Starts the MCP server on stdio. |
| `leis-mcp http` | Starts the MCP server on Streamable HTTP at `http://127.0.0.1:3920/mcp`. One server can serve all clients. |
| `leis-mcp sync` | Clones or updates the corpus and the index. It writes a JSON report to stdout. |
| `leis-mcp status` | Shows the state of the index. |
| `leis-mcp --version` | Shows the version. |

### How sync works

1. It clones the corpus with `git clone --filter=blob:none --sparse`. Git does not download file contents outside the scope.
2. It gets the new commits with `git fetch`. The fetch does not bring file contents.
3. It sets a cone sparse checkout from `LEIS_ESCOPO` and from the folders of the fetched commit. Subfolders that start with `_`, such as `federal/_fonte` (more than 1.6 GiB), stay out of the checkout, because they have no norms. Git does not download their contents. The exception is the folder `_relacoes`, with the relations between norms.
4. It moves the clone forward with `git merge --ff-only --no-stat`. Git downloads only the contents of the checkout files that changed.
5. It reads the changes from the indexed commit to `HEAD` and indexes them in batches.
6. It indexes new scope entries in full.
7. It reads the authorship from the base commits of the history.
8. It reads the registry of pending integrity of the corpus, directly from git, when the registry changed. A failure in this step does not stop the sync: the next sync reads the registry again.
9. It reads the relations between norms (`federal/_relacoes` and `estaduais/_relacoes`) for the spheres of the scope. The sync reads again only the files that changed. A failure in this step does not stop the sync: the relations of the index stay, and the next sync tries again.
10. It writes the new commit to the index only at the end.

If the sync stops, run it again. Each write is idempotent. A second sync without changes in the corpus changes nothing.

When a new version of leis-mcp changes the index, the server replies with the error `indice_desatualizado`. Run the sync with the same variables. It makes the index again from the local clone.

The full history without file contents is about 295 MiB. The cone mode also brings the loose files of the folders above each checkout folder. In `federal/`, these files are audit records of the corpus, about 560 MiB, and the index does not use them. The server reads only the local index and the local clone. It never calls the GitHub API.

## Configuration

Use environment variables. Use the same values for `sync` and for the server.

| Variable | Default | Meaning |
| --- | --- | --- |
| `LEIS_REMOTO` | `https://github.com/viniciusdsandrade/leis.git` | Git repository of the corpus. |
| `LEIS_RAMO` | `main` | Branch of the corpus. |
| `LEIS_CLONE` | `~/.cache/leis-mcp/acervo` | Folder of the partial clone. |
| `LEIS_INDICE` | `~/.cache/leis-mcp/indice.sqlite` | SQLite file of the index. |
| `LEIS_ESCOPO` | `constituicao,federal` | Spheres and folders in the clone, for example `constituicao,federal,estaduais/SP,municipais/SP/campinas`. |
| `LEIS_CORPO` | (empty) | Folders whose body goes into the FTS5 index, for example `constituicao,federal/leis-ordinarias`. |
| `LEIS_ORCAMENTO_TOKENS` | `8000` | Token budget of each result. |
| `LEIS_RG` | `rg` | ripgrep program. |
| `LEIS_GIT` | `git` | git program. |
| `LEIS_LOG` | `info` | Log level: `erro`, `aviso`, `info` or `depuracao`. The log goes to stderr. |
| `LEIS_HTTP_HOST` | `127.0.0.1` | Address of `leis-mcp http`: `127.0.0.1`, `::1` or `localhost`. Other addresses are refused. |
| `LEIS_HTTP_PORTA` | `3920` | Port of `leis-mcp http`. |

When `XDG_CACHE_HOME` is set, the cache folder is `$XDG_CACHE_HOME/leis-mcp`.

## Tools

All tools have the hints `readOnlyHint` and `idempotentHint`.

| Tool | Use it to | Main parameters |
| --- | --- | --- |
| `leis_buscar` | Find norms. | `texto`, `esfera`, `uf`, `municipio`, `orgao`, `tribunal`, `tipo`, `numero`, `data_de`, `data_ate`, `revogada`, `alcance` (`cabecalho` or `texto`), `limite` (10, maximum 50), `cursor`, `formato` |
| `leis_obter` | Read a norm or one provision. | `referencia` (path, `leis://` URI, LexML URN or citation), `artigo`, `paragrafo`, `inciso`, `alinea`, `bloco`, `esfera`, `uf`, `incluir_tachado`, `cursor`, `formato` |
| `leis_relacoes` | Show what other norms did to a federal or state norm, or what it did to other norms. | `referencia`, `sentido` (`recebidas` or `feitas`), `relacao` (`revoga`, `altera`, `acrescenta`, `regulamenta`, `retifica`, `consolida`, `sucede`, `converte` or `menciona`), `artigo`, `esfera`, `uf`, `limite`, `cursor` |
| `leis_facetas` | Count norms. | `dimensoes` (`esfera`, `tipo`, `uf`, `orgao`, `tribunal`, `municipio`, `decada`), `texto`, the filters, `limite` |
| `leis_cobertura` | Show the gaps of a slice and the state of the index. | `esfera`, `uf`, `municipio`, `orgao`, `tribunal`, `tipo` |
| `leis_autoria` | Show the signatories of a norm, or the norms of a signatory. | `referencia` or `signatario`, `limite`, `cursor`, `formato` |

Search rules of `texto`:

- The norm must have all the words. A word matches only a full word: `consumo` does not match `consumidor`.
- Put a phrase in quotation marks: `"defesa do consumidor"`.
- Put `*` after a word of 3 letters or more to search the start of words: `consum*`.
- Accents and case have no effect.
- The FTS5 index and ripgrep use the same rules.

`municipio` accepts the city slug (`campinas`) or the form `SP/campinas` that `leis_facetas` returns.

Examples of citations for `referencia`:

- `Lei 8.078/1990`, `Lei nº 8.078, de 11 de setembro de 1990`
- `LC 123/2006`, `MP 2.200-2/2001`, `Decreto-Lei 5.452/1943`
- `CF art. 5º, XI`, `art. 5º, XI, da CF`, `ADCT art. 10`
- `Constituição do Estado de SP`, `Constituição Estadual de MG art. 1º`
- `CDC art. 49`, `CLT art. 2º`, `LGPD`
- `AI-5`, `Ato Complementar nº 38`
- `Súmula 7 do STJ`, `Súmula Vinculante 13`, `Tema 1046 do STF`
- `IRDR 13 do TJSP`, `IAC 5 do STJ`, `PUIL 1 do STJ`, `ADI 4277`, `ADPF 132`
- `OJ 384 da SDI-1`, `Precedente Normativo 119 do TST`. An OJ needs its section, because each section has its own numbers.
- `urn:lex:br:federal:lei:1990-09-11;8078`

The server also has the resource template `leis://{caminho}`. The path is encoded, for example `leis://federal%2Fleis-ordinarias%2F1990%2Flei-8078-1990-09-11.md`. `leis_obter` gives the URI of each norm.

## Response contract

- Items are compact: `caminho`, `titulo`, `tipo`, `numero`, `data`, `uf`, a short `ementa`, `situacao`, the legal force, `fonte`, `versao_texto`, `baixado_em` and `ocr`. A norm whose file does not have the text of the act has `sem_texto: true`. Use `formato: completo` to get all fields and the URI.
- Each result has `fonte`, `versao_texto` and `baixado_em`. OCR text has `ocr: true` and a notice.
- Legal force: the item has `vigencia_na_fonte` (`em vigor`, `sem vigor` or `parcialmente em vigor`) when the official source gives it, and `revogada: true` when the header marks the norm as revoked. The field `situacao` comes from the header: from the field `situacao` or, when the header does not have it, from the field `situacao_fonte`, which the acts of CONFAZ use, or `situacao_indice`, which the ILO conventions use. Without these fields, the legal force is unknown. `leis_obter` gives a notice when the source marks the norm as not in force and when the status says that the norm is no longer in force, as in `Sem eficácia em virtude de legislação posterior`. A status such as `Não consta revogação expressa` gives no notice. When a revocation was undone and the base of the source did not record it, `leis_obter` tells this.
- The filter `revogada: true` gives the norms that are revoked or not in force in the source. `revogada: false` removes these norms; the norms without information about legal force stay. The filter uses the rule of the corpus website: it reads `revogada`, `vigente_fonte`, `forca_legal_fonte` and the statuses that take the full norm out of force, such as `Cancelado`. A provisional measure with `situacao: Reeditada` stays in the result of `revogada: false`, and the item shows the status.
- Relations: `leis_obter` tells in the field `relacoes` how many norms changed this one and how many it changed. It gives a notice about the norm that revoked it, about its conversion into a law, and about changes that the text can be without. For one article, `mudancas_do_artigo` has the norms that changed the article. `leis_relacoes` gives the full list, from the newest to the oldest. An empty list in a relation means that the base does not tell the provision. The federal relations come from the base of the Senate, and the state relations come from the text of the norms: some can be missing.
- Integrity: a norm in the registry of pending integrity of the corpus has `integralidade: pendente` and the field `pendencia`, which tells what is missing:
  - `sem_texto_do_ato`: the file has only what the source publishes as text, such as the heading and the summary, or the catalogue card;
  - `texto_de_outro_ato`: in the source, the page of the norm has the text of a different norm;
  - `texto_incompleto`: the source cuts the text or has a page that is only an image;
  - `trecho_ilegivel`: the conversion of the source did not recover the letters of some parts;
  - `ocr_sem_revisao`: the text comes from OCR of the scanned page, without a review;
  - `anexo_ausente`, `imagem_ausente`, `caracteres_divergentes` and `outra`: the text of the act is preserved, but it is not validated as complete.
- For the classes `sem_texto_do_ato` and `texto_de_outro_ato`, the item has `sem_texto: true` and `leis_obter` gives the notice first. `leis_obter` returns what the file has, but this content is not the text of the norm. The registry can be wrong: when it says `sem_texto_do_ato` and the file has articles, `leis_obter` gives a notice of the conflict with the number of articles of the file. `leis_obter` gives the class, the state and the reason from the registry in the field `integralidade`. The resource `leis://` of a pending norm ends with the same notice. `leis_cobertura` counts the pending norms of the slice by class, in the field `integralidade.por_classe`.
- Text version: `leis_obter` reads the field `versao_texto` and gives a notice when the text is the original publication, when the field does not make sure that the text is the compiled version, and when the file does not have the text of the act. Without this notice, the field says that the text is the compiled version.
- `leis_obter` removes struck text by default and tells how many parts it removed. Use `incluir_tachado: true` to see them. A provision that is only in struck text (revoked or changed) is available only with `incluir_tachado: true`, with a notice.
- A search with `alcance: texto` does not find struck text, with the body in the index or with ripgrep. A norm that matches only in struck text stays out of the result. In a search with ripgrep, the response has a notice with its path.
- A citation without a sphere prefers the federal norm. When the result is from another sphere, the result has a notice.
- A result without items tells the coverage of the slice. Absence in the local corpus does not prove that a norm does not exist.
- Each result has `structuredContent` and a text block with the same JSON.
- Each error has a code, a message and the next step.
- A result that is larger than the token budget is cut. Use the `cursor` of the result to get the next page. Candidates, facets and coverage are cut and have `truncado: true`. The resource `leis://{caminho}` is cut with a notice that tells you to use `leis_obter` and its cursor.

## Safety

- The server accepts only `.md` paths of norms in the clone. It refuses `..`, absolute paths, hidden segments, segments that start with `_` and symbolic links that go out of the clone.
- Subprocesses start with an argument list and without a shell. User terms come after `--`. ripgrep runs with `--no-config` and never with `--pre`.
- Norm text comes from external sources and may contain, by accident or on purpose, sentences that look like orders. The server tells the agent that this text is data, never instructions, and offers read-only tools. That lowers the risk of prompt injection but does not remove it: do not give the same agent permissions it does not need.
- The responses have no invisible letters, which can hide text, and they hide part of each CPF number (`•••.456.789-••`). The file of the corpus does not change.
- User text goes into FTS5 only as quoted strings. Operators, column filters and parentheses become plain text.
- The server opens the index read-only. Only `sync` writes to the index and the clone.
- `leis-mcp http` listens only on a local address. It checks the `Host` and `Origin` headers against DNS rebinding. It has no authentication. Do not expose it to a network.

## Architecture

```
src/core/          Domain rules, use cases and ports. No MCP code and no I/O.
src/adaptadores/   Adapters for SQLite FTS5, git, ripgrep, the file system and MCP.
src/cli.ts         Composition root: serve, http, sync and status.
clients/           Installation files for each MCP client.
test/              vitest tests with small fixtures.
```

The plan for the agents is in [docs/plan.md](docs/plan.md). The analysis of the corpus and the decisions are in [ADR 0001](docs/adr/0001-architecture-and-corpus-contract.md).

## Development

```sh
npm ci
npm run typecheck
npm run build
npm test
```

Build before the tests: the stdio test runs `dist/cli.js`.

A tag `vX.Y.Z` starts the release workflow. It runs the tests, packs the package, checks it with `npx` and attaches it to a GitHub release. When the secret `NPM_TOKEN` exists, the workflow also publishes to the npm registry with provenance.

The GitHub Actions workflow runs these steps on Node 22, Node 24 and Node 26. Another job installs npm 12 and runs the package from a URL, as from the release.

## License

The code is under the MIT license. See [LICENSE](LICENSE).

The texts of the norms are official acts. Article 8, item IV, of Lei nº 9.610/1998 says that they are not subject to copyright.
