# ADR 0001. Architecture and corpus contract

- Status: accepted
- Date: 2026-11-02

## Context

leis-mcp is an MCP server for the corpus [viniciusdsandrade/leis](https://github.com/viniciusdsandrade/leis). The first client is Claude Code. Other harnesses come later and must use the same core.

We analyzed the corpus before we wrote code. We read `README.md`, `COBERTURA.md`, `PROGRESSO.md`, `scripts/comum.py` and `scripts/html2md.py`. We took a stratified sample of 3,926 files from 169 folder groups. We also searched all files for some markers and read the git history.

## Corpus facts

### Header

1. Each norm file has a YAML header between two `---` lines. The only exception is `constituicao.md`, which has no header.
2. In the sample, each header line has the form `key: value` on one line. There are no block scalars and no lists in the headers.
3. Strings are in double quotes (JSON style). Dates are ISO dates with or without quotes, or empty. `revogada` is `true`, `false` or `null`.
4. The keys that each sphere always has:

| Sphere | Keys in all sampled files | Frequent optional keys |
| --- | --- | --- |
| federal | `titulo`, `tipo`, `numero`, `data`, `ementa`, `revogada`, `versao_texto`, `fonte`, `baixado_em` | `urn` (84%), `situacao` (26%) |
| estaduais | `titulo`, `uf`, `tipo`, `numero`, `data`, `versao_texto`, `fonte`, `baixado_em` | `ementa` (96%), `revogada` (34%), `situacao` (29%) |
| municipais | `titulo`, `tipo`, `numero`, `data`, `municipio`, `uf`, `versao_texto`, `fonte`, `baixado_em` | `codigo_ibge` (85%), `revogada` (69%, mostly `null`), `ementa` (4.5%) |
| reguladores | `titulo`, `orgao`, `tipo`, `numero`, `data`, `revogada`, `versao_texto`, `fonte`, `baixado_em` | `publicacao`, `edicao` |
| jurisprudencia | `titulo`, `tribunal`, `tipo`, `numero`, `data`, `versao_texto`, `fonte`, `baixado_em` | `situacao`, `revogada` |
| tratados | `titulo`, `tipo`, `fonte`, `numero`, `data`, `pais`, `ato_promulgacao`, `ocr`, `baixado_em`, `versao_texto` | |

5. `numero` uses thousands dots in some states (`"19.493"`), suffixes (`"01-a"`, `"4-A"`) and reissue numbers (`"2200-2"`).
6. `tipo` is not always canonical in `municipais` (`"Lei ordinária"` and `"Lei Ordinária"`). The folder name is canonical.

### Paths

| Sphere | Path form |
| --- | --- |
| constitution | `constituicao.md` |
| federal | `federal/<kind>/<year>/<file>.md`, and `federal/regimentos/<file>.md` |
| estaduais | `estaduais/<UF>/<kind>/<year or sem-ano>/<file>.md` |
| municipais | `municipais/<UF>/<city>/<kind>/<year>/<file>.md` |
| reguladores | `reguladores/<agency>/<kind>/<year>/<file>.md`, and `reguladores/rfb/<year>/<file>.md` (73,020 files without a kind folder) |
| jurisprudencia | `jurisprudencia/<court>/<kind>/<file>.md`, and `jurisprudencia/regimentos/<file>.md` |
| tratados | `tratados/<group>/<file>.md` |

Folders that start with `_` (`_fonte`, `_lotes`, `_indice`) are not norms. They hold 40,987 Markdown files. The file names do not have one pattern, so the number and the date come from the header, not from the file name. No path has a comma or a quotation mark. 249 norm paths have a space, and 2 of these paths also have the character `°` (for example `estaduais/DF/portarias/2020/port-N° 322-2020-09-16.md`). The server accepts these paths. It refuses an empty segment, a segment that starts with `.`, `_` or a space, a backslash, NUL and control characters.

### Struck text

`html2md.py` writes struck text as `~~text~~`, and as `<del>` inside HTML tables. The converter of the Constitution removes struck text. The other files keep it.

| Sphere | Files with `~~` | Files with `<del>` |
| --- | ---: | ---: |
| constitution | 0 | 0 |
| federal | 200 | 16 |
| estaduais | 4,616 | 12 |
| municipais | 167 | 3 |
| reguladores | 1,336 | 185 |
| jurisprudencia | 0 | 0 |
| tratados | 6 | 0 |

### OCR signal

There are three signals:

1. A notice line after the title: `> Texto obtido por OCR a partir de PDF escaneado; ...` (24,171 files), `... a partir de imagem; ...` (79 files) and the two-column variant (2 files).
2. The header key `ocr`: `true` (43 files), `false` (118 files) or a text that names the engine (28 files).
3. The header key `ocr_motor` (53 files).

### Norms without text

Ten files have the notice `> A fonte oficial não disponibiliza o texto desta norma: ...`. The norms that did not enter the corpus have one line each in a `_falhas.jsonl` file (34 files, with the keys `motivo` and `status`).

### Authorship in the history

1. The base of the history has one commit for each norm: 323,849 commits with an `Autoria:` line.
2. The commit author is the first signatory, or an institution such as `Estado de São Paulo`. The other signatories are `Co-Authored-By` trailers. The e-mail addresses are synthetic (`name-NNNNN@exemplo.com`).
3. The `Autoria:` line tells the origin: `assinatura no texto.`, `signatário não identificado no texto; autoria institucional.` or `promulgação pelo Legislativo.`
4. Commits before 1970 have the date 1970-01-01. The real date is in the title and in the header.
5. Later commits are batches without authorship. Some development commits have `Co-Authored-By` trailers of tools. They are not signatories.
6. In a sample of 3,000 base commits of `estaduais`, 208 paths (7%) do not exist at `HEAD`, because a later change moved the files. The `Fonte:` line of the commit is equal to the `fonte` key of the moved file.
7. A blobless clone with the full history has about 295 MiB of commits and trees.

## Decisions

### D1. Language, runtime and SDK

We use TypeScript in strict mode, ESM and Node 22 or later. We use `@modelcontextprotocol/server` 2.4.0. The 2.x line is the stable line of the official TypeScript SDK and implements the MCP specification of 2026-07-28. The 1.x package `@modelcontextprotocol/sdk` is a maintenance line. We use `serveStdio`, which serves the 2025 handshake and the 2026 handshake from one server factory.

### D2. Hexagonal architecture

The core in `src/core/` has the domain rules, the use cases and the ports. The core has no MCP code, no file access and no subprocess. The adapters in `src/adaptadores/` connect the ports to SQLite, git, ripgrep, the file system and MCP. The MCP adapter is thin: it validates the input schema, calls the service and serializes the result. A Streamable HTTP adapter can use the same server factory later.

### D3. Local corpus, read-only

The server reads only the local clone and the local index. It does not call the GitHub API, because the API has a rate limit. The `sync` command clones with `--filter=blob:none --sparse` and sets a cone sparse checkout from `LEIS_ESCOPO`. The default scope is `constituicao,federal`. A scope entry can be a sphere, a UF (`estaduais/SP`), a city or a kind folder. Root files (`COBERTURA.md`, `PROGRESSO.md`) are always present in cone mode. Subfolders that start with `_` stay out of the checkout (D22).

We keep the full history, because `leis_autoria` needs the base commits. The cost is about 295 MiB.

### D4. Index

We use SQLite FTS5 through `better-sqlite3`. Its bundled SQLite (3.53.4) has FTS5. `node:sqlite` does not always have FTS5. The FTS5 table uses `tokenize='unicode61 remove_diacritics 2'` and `contentless_delete=1`, so the index does not keep a second copy of the text. The columns are `titulo`, `ementa` and `corpo`. The body goes into the index only for the paths in `LEIS_CORPO`. Without the body in the index, a body search uses ripgrep. When the filter has 2,000 norms or fewer in the index, ripgrep reads only these files. Else ripgrep reads the folders of the sphere, UF, city, agency or court of the filter, in path order, and stops at 20,000 files. The kind does not select the folder, because the kind folder is different in each sphere. A UF without a sphere selects the state folder and the city folder of the UF. The index filter comes after ripgrep. When ripgrep stops at the limit, the result has `total_aproximado: true` and a notice in `avisos`.

### D5. Sync

`sync` is a separate command. It does these steps:

1. Clone when there is no clone. Run `git fetch` for the branch. The fetch brings commits and trees, not blobs.
2. Set the sparse checkout from the scope and from the trees of the fetched commit (D22). Then run `git merge --ff-only --no-stat` to that commit. Git downloads only the blobs of the checkout files that changed.
3. Read the changes from the indexed commit to `HEAD` with `git diff --name-status --no-renames`. `--no-renames` prevents a download of blobs in the partial clone.
4. Index new scope entries with `git ls-tree`. Index again the entries whose body status changes, and all entries when the indexed commit is not in the history. For each of these entries, remove the norms that are in the index but not in the tree.
5. Before step 4, write as scope and body only the entries that stay complete. Thus, if the sync stops, the next sync reads these entries again, also when the scope goes back to the old value.
6. Write in batches. Write the new commit only at the end. If the sync stops, the next sync does the same changes again. All writes are idempotent.

The server opens the index read-only and only at the first tool call. It does not block the handshake. The index uses WAL mode, so the server sees the data of a sync when the sync writes it. You do not have to start the server again.

### D6. Header parser

The parser reads one `key: value` per line, because the corpus has only this form. It also accepts single quotes, block scalars and continuation lines, so an odd header does not stop the sync. Dates stay strings.

### D7. Kind key

Each norm has a `tipo_chave`. It is the canonical folder of `CANONICO` for the header `tipo`. When `tipo` is not in `CANONICO`, it is the folder name if the folder is canonical, else the slug of `tipo`. This repairs the non-canonical `tipo` of `municipais` and the RFB files without a kind folder. The `tipo` filter accepts a label, an abbreviation or a folder name.

### D8. Derived summary

Only 4.5% of the sampled `municipais` files have `ementa`. When the header has no `ementa`, the index takes the summary from the text before the first article. The item shows `ementa_derivada: true`.

### D9. OCR, missing text and struck text

`ocr` is true when one of the three OCR signals is present. `sem_texto` is true for the notice of missing text, or when the body has no text after the title. `leis_obter` removes struck text by default and tells how many parts it removed. The parameter `incluir_tachado` shows them.

A pair of `~~` marks is valid only in one paragraph. OCR files can have a single `~~` that is noise. When a paragraph has an odd number of marks, the parser removes nothing in that paragraph, because it cannot find the pairs. Thus OCR noise does not delete real text.

Some provisions are only in struck text, because they are revoked or changed. When the clean text does not have the provision, `leis_obter` looks in the struck text. Without `incluir_tachado`, the error tells you to set it. With `incluir_tachado`, the result has the struck text and a notice.

### D10. Provisions

The parser finds articles (`Art.`, `Artigo`), paragraphs (`§`, `Parágrafo único`), items (Roman numerals) and letters (`a)`). It accepts the OCR forms `Art. 1o` and `Art. l97`. It ignores lines that start with a quotation mark, because they quote the text of another law. When the article numbers start again in one file (Constitution and ADCT), the parser makes a new block. The parameter `bloco` selects a block. The citation `ADCT art. 10` selects the transitory block.

### D11. Authorship

`sync` reads only commits that add one norm file and have an `Autoria:` line. This excludes batch commits and the `Co-Authored-By` trailers of development tools. The sync uses `git log --full-diff`. Without it, git shows only the files in the scope, and a batch commit that adds files in two folders can look like a commit of one norm. The index keeps the path of the base commit and the `fonte`. When the path does not exist at `HEAD`, the sync links the record to the norm with the same `fonte`. The dates in the result come from the header, never from the commit.

### D12. Tool contract

The tools are `leis_buscar`, `leis_obter`, `leis_relacoes` (D32), `leis_facetas`, `leis_cobertura` and `leis_autoria`. All have `readOnlyHint` and `idempotentHint`. The analysis gave these changes to the first contract:

1. `leis_buscar` has the parameter `alcance` (`cabecalho` or `texto`). `cabecalho` searches the title and the summary. `texto` searches the body.
2. `leis_obter` has the parameters `bloco`, `esfera` and `uf`, because a number and a year are not unique across spheres. Without a sphere, a citation prefers the federal norm and tells about the other matches. When the result is from another sphere, the result has a notice. The notice also tells when the federal sphere is not in the local scope. A citation of a state constitution has no number: the UF, from the citation or from the parameter `uf`, selects the norm in the folder `constituicao` of the UF.
3. The items have `ementa_derivada` (D8).
4. `leis_cobertura` reads the `_falhas.jsonl` files that the sync records.
5. `leis_autoria` links moved files by `fonte` (D11).

Each result has `structuredContent` and a text block with the same JSON. A result without items tells the coverage of the slice, because absence in the corpus does not prove that a norm does not exist. This is also true for `leis_facetas`. A norm without authorship tells how many norms of the index have authorship. Each error tells the next step. `LEIS_ORCAMENTO_TOKENS` sets the token budget. A larger list is cut and gets a cursor. Candidates, facets and coverage are cut and get `truncado: true`. The resource text is cut with a notice that tells the client to use `leis_obter` and its cursor.

We do not declare an `outputSchema`. The structured content is still present, and some clients reject a result that does not match a declared schema.

### D13. Schemas

We write the input schemas as JSON Schema and wrap them with `fromJsonSchema` from the SDK. The schemas use only `type`, `properties`, `required`, `items`, `enum`, `default`, `minimum`, `maximum` and `description`. They do not use `oneOf`, `anyOf`, `allOf` or `$ref`. The service validates the values again.

### D14. Resource template

The template is `leis://{caminho}`. In RFC 6570, the simple expansion `{caminho}` encodes `/` as `%2F`, and the SDK matcher does not accept `/` in the variable. Thus the URI has the encoded path, for example `leis://federal%2Fleis-ordinarias%2F1990%2Flei-8078-1990-09-11.md`. `leis_obter` gives the URI of each norm.

### D15. Security

1. A path must be relative, end in `.md`, have no `.` or `..` segment, have no segment that starts with `_` or `.`, and stay in the clone after symbolic links.
4. `leis-mcp http` listens only on `127.0.0.1`, `::1` or `localhost`. It checks the `Host` and `Origin` headers before the SDK, against DNS rebinding. It has no authentication.
2. Subprocesses start with an argument list and without a shell. ripgrep gets `--no-config` and never gets `--pre`. The pattern comes after `--`. git gets the scope through `--stdin` or after `--`.
3. A user term goes into FTS5 only as a quoted string. The service removes operators, column filters and parentheses.

### D16. Logs and configuration

Logs go to stderr only. The configuration comes from environment variables: `LEIS_REMOTO`, `LEIS_RAMO`, `LEIS_CLONE`, `LEIS_INDICE`, `LEIS_ESCOPO`, `LEIS_CORPO`, `LEIS_ORCAMENTO_TOKENS`, `LEIS_RG`, `LEIS_GIT`, `LEIS_LOG`, `LEIS_HTTP_HOST` and `LEIS_HTTP_PORTA`. `LEIS_CORPO` is limited to the scope: `LEIS_CORPO=estaduais` with `LEIS_ESCOPO=estaduais/SP` indexes the body of `estaduais/SP`.

### D17. Search rules

`leis_buscar` reads the same terms for FTS5 and for ripgrep: words, phrases in quotation marks and prefixes (`word*`, 3 letters or more). A norm must have all the terms. For ripgrep, each term is one pattern that matches a full word and ignores accents. The first pattern reads the targets, and each next pattern reads only the files that are left. Thus the two engines give the same kind of result.

### D18. Courts in `outros-tribunais`

The corpus keeps TCU (292 files) and STM (17 files) in `jurisprudencia/outros-tribunais/<court>/`, without a kind folder. The path parser gives the court from the third segment. The slice of `tribunal=tcu` is `jurisprudencia/outros-tribunais/tcu`. The index schema has version 2 for this change, so an index of version 1 is made again.

### D19. Failure files above the scope

The cone mode of the sparse checkout also brings the files of the parent folders. When the scope has `estaduais/SP/leis-ordinarias`, the sync records `estaduais/SP/_falhas.jsonl` and `estaduais/_falhas.jsonl` when they exist. Thus `leis_cobertura` shows the failures that apply to the slice.

### D20. Streamable HTTP transport

`leis-mcp http` uses `createMcpHandler` of `@modelcontextprotocol/server` and `toNodeHandler` of `@modelcontextprotocol/node`. Each request gets a new MCP server instance on the same service and index. The endpoint is `/mcp`. The default address is `127.0.0.1:3920`.

### D21. Distribution

A tag `vX.Y.Z` starts a release workflow. It runs the tests, runs `npm pack`, starts the package with `npx` and attaches the package to a GitHub release. Clients start the package with `npx -y --allow-remote=all <release URL> serve`. Since npm 12, the default of `allow-remote` is `none`, and npm refuses a package from a URL with the error `EALLOWREMOTE`. The option `--allow-remote=all` allows the URL for that command only. npm 10 and npm 11 accept the option without a warning. A CI job installs npm 12 and runs the package from a URL. We did not publish to the npm registry: the registry shows the email of the npm account in the package metadata, and the owner of the account must decide this. When the secret `NPM_TOKEN` exists, the same workflow publishes to the registry with provenance.

### D22. Checkout without the `_` folders

The corpus keeps data that is not a norm in folders that start with `_` inside the sphere folders. On 2026-11-06, `federal/` has 88 of these folders. `federal/_fonte` alone has more than 1.6 GiB, and its norm folders have about 0.8 GiB. A cone entry brings all its subfolders, so the default scope downloaded and wrote to disk more than two times the norms.

The sync reads the folders of each scope entry from the trees with `git ls-tree -r -d`. The trees are in the blobless clone, so this reads no blob. An entry that has a `_` folder at any level is replaced by its valid subfolders. A folder without valid subfolders stays complete, because the cone mode cannot bring only the files of one folder. A folder name from the tree goes to git only when it has the characters of a scope entry. If a valid subfolder has a different name (a space or an accent), its parent folder stays complete: the sync downloads more, but it does not stop.

The order of the steps is important. The sync runs `git fetch`, reads the folders from the trees of the fetched commit, sets the checkout, and only then moves the clone forward with `git merge --ff-only --no-stat`. Thus git never downloads the contents of a `_` folder, also in the sync in which the folder first shows in the corpus, and a new norm folder is on the disk before the sync reads its files.

Before this change, the sync ran `git pull --ff-only`. The pull prints a diffstat at the end. To make the diffstat, git downloads the blob of each file that changed in the corpus, also outside the checkout. A sync with the scope `constituicao,federal` downloaded 5,534 blobs of `estaduais` in this way. `--no-stat` prevents this.

The cone mode still brings the loose files of each parent folder. This keeps the `_falhas.jsonl` files (D19). It also brings 494 audit files at the top of `federal/`, about 560 MiB. Only a change in the corpus can remove this cost.

### D23. Summary of jurisprudence

Almost no jurisprudence file has an `ementa` key, so the index derives the summary from the body. The rule for laws took a line of the CNJ JSON record (`"decisao": "MERITO",`), the situation (`APROVADO`, `Cancelado`, `Afetado`), a standard notice of suspension, the branch of law of an STJ summary, or one line of a paragraph that the PDF conversion broke (TST, TNU). In a sync of `jurisprudencia/stf` and `jurisprudencia/stj` on 2026-11-06, 6,285 of 9,613 summaries had one of these problems. The summary is in the FTS5 index, so a search by subject did not find these decisions.

A file with the key `tribunal` in the header is a court record, not the text of a law. All 11,700 files of `jurisprudencia` have this key. The derived summary of a court record comes from these rules:

1. It is the first paragraph of the section `Ementa`, `Enunciado`, `Questão` (`questaoSubmetidaAJulgamento`), `Tese` or of the line with the number of the summary (`SÚMULA 23`, `SÚMULA Nº 10 - Cancelada (...)`), in this order, or the field `textoEmenta` of the CNJ JSON record. A paragraph joins its lines up to the empty line. The JSON record is read to its end, because it grows with the history of the case.
2. `não informado` makes a section empty. When the record has these sections and all of them are empty, the norm has no summary. Other text of the record, such as the situation or a notice, is not a summary.
3. The line with the number of the summary is a label only when the number is the number of the norm. A citation of a different summary at the start of a line is text. A line `Art. N` is also text.
4. When the record has no section (TST, the summaries of TNU, TRF4), the summary is the first paragraph of text with its lines joined.

For the text of a law, the rule for laws applies as before. A section label counts only before the first article. The rule skips the lines of ```` ```json ```` blocks and the value of `situacao`. A ```` ```text ```` block is text of the norm (for example, the preformatted text of a PDF), so the rule reads it. The verb of the rule for laws still matches the start of a word, because nominal summaries (`Autorização para...`) and OCR text (`ALTERAA REDAÇÃO`) need it.

On 2026-11-06, the new rules change 8,971 of the 11,700 derived summaries of `jurisprudencia`. They change no summary of a law in the 191,564 files of `federal` and in 14,943 files of `estaduais/RR`, `municipais/RJ`, `reguladores/aneel` and `tratados`. Two limits stay. The joined paragraphs of TST keep the hyphens of the line breaks of the PDF (`gratifi- cação`). The two files of `jurisprudencia/regimentos` are texts with articles, and they get the first paragraph of the document. The index schema has version 3 for this change, so an index of version 2 is made again.

### D24. Provision labels with partial emphasis

The batches of the corpus from October 2026 keep the bold of the source (fidelity of rendering). In these files, the emphasis covers only part of a label: `**Art**. 1º`, `**Art.** 4º`, `Art. **3º**`, `**§** 2º`, `**I** –`. The parser accepted only `Art. 1º` and `**Art. 1º**`. On 2026-11-06, it read no article in 83,658 of the 189,400 federal norms that have articles (44%), for example Decreto 3.000/1999 with 1,004 articles. For these norms, `leis_obter` gave `dispositivo_nao_encontrado` and could not make pages by article. In the decrees of the State of São Paulo, the parser did not read the items with a bold Roman numeral.

The parser now removes the Markdown emphasis from the first 24 characters of a line before it looks for a label. This is only to find the provision: the text that `leis_obter` returns keeps the original marks. In `federal`, the parser reads 983,208 articles (560,444 before), and no norm with articles stays without an article. In a sample of 5,773 norms of `estaduais/SP`, the paragraphs, items and letters that the parser reads go from 20,878 to 33,372. The files with the old format do not change: the Constitution keeps its 424 articles and 2,867 units. The index does not keep the provisions, so this change needs no new sync.

A letter after the number is a suffix (`Art. 4º-A`). When a space separates the number and the hyphen, the letter is a suffix only when punctuation follows it: `**Art. 4º** -B. As fundações` is article 4º-B, and `**Artigo 2º** -O crédito aberto` is article 2º, because the dash starts the sentence. Before, the bold hid these cases, and 11 federal files had an article with a wrong key (4º-B read as 4º).

### D25. Legal force from the source

The federal collector of the corpus writes the key `forca_legal_fonte`. It is the `legislationLegalForce` of the Senate API (normas.leg.br): a JSON list with `InForce`, `NotInForce` or `PartiallyInForce`. The collector writes `revogada: false` only when the source says `InForce`. In all other cases it writes `revogada: null` and keeps the value of the source. On 2026-11-06, 89,792 federal norms (47% of `federal`, 82% of the federal decrees) have `["NotInForce"]`, and all of them have `revogada: null`. The index read only `revogada`, so it did not know that these norms are not in force. A search with `revogada: true` found 1,456 federal decrees, and the compact item did not show `revogada`.

The index now keeps the legal force of the source in the column `vigencia_fonte`: `em_vigor`, `sem_vigor`, `parcial`, or null when the source does not give it or the list is empty. The value is what the source says. The index does not conclude that a norm is in force.

1. The item has `vigencia_na_fonte` in words (`em vigor`, `sem vigor`, `parcialmente em vigor`) when the source gives it. The compact item also has `revogada: true` when the header marks the norm as revoked.
2. `leis_obter` gives a notice when the source marks the norm as not in force or partially in force.
3. The filter `revogada: true` selects the norms with `revogada: true` in the header or with `sem_vigor` in the source. The filter `revogada: false` removes these norms and keeps the norms without information. Before, `revogada: false` selected only the norms with `revogada: false` in the header, and almost all decrees were out of the result.
4. The filter does not read the key `situacao`, because it is free text. On 2026-11-06, 5,604 federal norms have `revogada: false` and the status `Reeditada`, `Reeditada com alteração` or `Sem Eficácia`. They are provisional measures and resolutions of the Chamber of Deputies. They stay in the result of `revogada: false`, and the item shows `situacao`. For this reason the compact item does not show `revogada: false`: it does not mean that the norm is in force.

The index schema has version 4 for this change and for D26, so an index of version 3 is made again. The table `normas` of an old index gets the new column when the sync opens the index.

### D26. Pending integrity

The corpus has a registry of pending integrity. It lists the norms whose text is preserved but not validated as complete. The registry is the file `scripts/dados/pendencias-integralidade-publicadas.json` or, after the split of D27, the folder `scripts/dados/pendencias-integralidade-publicadas/`. Each item has `path`, `sha256_md`, `estado`, `motivo` and `evidencia`. On 2026-11-06 the registry has the date 2026-11-01 and 7,639 norms: 6,209 federal decrees, 1,421 state norms (MG and PE), 6 municipal norms and 3 acts of regulators. In most cases the norm approves an annex, a statute or a table, and the text ends at the signatures. In 5,545 of the 6,209 federal files, the text has only an empty label in the place of the object, for example `<<Anexo>>` or `<TABELA>`. The server gave these texts without a notice.

The registry is not in a norm folder, so the checkout does not have it. For the single file, the sync gets the object identifier of the file from the trees (`git rev-parse <commit>:<path>`). When the identifier is different from the one in the index, the sync reads the object with `git cat-file blob`. In the partial clone, git downloads only this object (about 12 MB). The sync writes all items of the registry to the table `pendencias`, also the items out of the local scope. The registry does not stop the sync. When git cannot read the object, the sync gives a warning in the log, keeps the pending norms that the index has, and reads the registry again in the next sync. When the content does not have the expected format, the sync gives a warning and writes no pending norms. D27 gives the rules for the folder.

1. The item of a pending norm has `integralidade: pendente`.
2. `leis_obter` gives the state, the reason and the date of the registry in `integralidade`, and a notice. The notice says in plain words what the registry points at. For 7,408 norms, the text may not have an annex, a supplement or another object that the norm refers to. For 224 norms, the text may have characters that are different from the source. For the other 7 norms, the text or the data of the norm may be incomplete or different from the source. The notice does not say that text is missing, because the criterion of the registry is conservative.
3. `leis_cobertura` gives the number of pending norms in the slice and in the registry, with the date and the criterion. The short coverage that comes with an empty result does not have this number: it explains why a norm is not found.
4. The resource `leis://{caminho}` is the file of the corpus. For a pending norm, the text ends with the same notice, in brackets. The resource does not use the index for the text: without an index, the text does not have the notice.

### D27. Registry of pending integrity in a folder

In December 2026 the single file of D26 has 54 MiB. The corpus moves the registry to the folder `scripts/dados/pendencias-integralidade-publicadas/`, with one JSON file for each corpus folder. The first two components of the norm path give the name of the file: `estaduais/GO.json`, `federal/decretos.json`, `reguladores/bcb.json`, `municipais/SP.json`. A norm path with only two components, such as `federal/a.md`, goes to `federal.json`. Each file has the format of the single file: `data`, `criterio` and `pendentes`. New commits do not have the single file. Before this change, when a commit did not have the single file, the sync removed all pending norms from the index without a warning. Thus the first sync after the split would remove them all.

The sync reads the folder when the commit has it. Else it reads the single file as in D26, so an older commit or a fork still works.

1. The identifier of the registry is the identifier of the tree of the folder (`git rev-parse <commit>:<folder>`). It changes when a file of the folder changes. When it is equal to the identifier in the index, the sync reads nothing.
2. The sync lists the files of the tree with `git ls-tree -r -z`, which reads only trees. Then it reads each `.json` file with `git cat-file blob`, in path order. In the partial clone, git downloads only the files that it does not have yet. The sync ignores the other files of the folder.
3. The sync joins the files in path order. The pending norms keep this order. A path that is in two files counts once, and the sync keeps the first one. The date is the latest date of the files. The criterion is the first one that is not empty.
4. When git cannot list the folder or read a file, or a file does not have the expected format, the sync gives a warning with the name of the file. It keeps the pending norms that the index has and does not write the new identifier, so the next sync reads the folder again. This rule is different from the rule of the single file in D26, because one bad file must not remove all pending norms. A folder without a `.json` file has the same result.
5. When the commit has neither the folder nor the single file, the sync removes the pending norms from the index, as before. Now it also gives a warning.

### D28. Classes of pending integrity

In December 2026 the registry of D26 has new states. On 2026-12-06 it has 48,968 norms and 24 states. For 24,187 of these norms, the file does not have the text of the act:

- `pagina_em_imagem_sem_transcricao` in GO (13,175 norms) and CE (4): the page of the source has only the heading and the summary, and the text is in a scanned file.
- `somente_ficha_do_catalogo` (10,932 norms, 10,924 of them in SC): the source publishes only the catalogue card of the act.
- `texto_de_outro_ato_na_fonte` (76 norms): the page of the source has the text of a different act.

The notice of D26 told for all pending norms that the text is preserved. These files also looked complete: the body is not empty, so `sem_texto` was false, and in GO the header has `versao_texto: "compilada (Legisla Goiás)"`.

The service now gives a class to each pending norm. The class comes from the state of the registry. Only the state `pagina_em_imagem_sem_transcricao` also needs the reason, because BCB (485 norms) and RS (32) use this state for a text with only some pages missing. A state that the service does not know gets the class `outra`.

| Class | Meaning | Norms on 2026-12-06 |
| --- | --- | ---: |
| `sem_texto_do_ato` | The file has only what the source publishes as text: the heading and the summary, or the catalogue card. | 24,111 |
| `texto_de_outro_ato` | The page of the source has the text of a different act. | 76 |
| `texto_incompleto` | The source cuts the text, or a page is only an image. | 524 |
| `trecho_ilegivel` | The conversion did not recover the letters of some parts. | 250 |
| `anexo_ausente` | The text may not have an annex, a supplement or another object. | 21,056 |
| `imagem_ausente` | The text does not have an image from the body of the act. | 2,944 |
| `caracteres_divergentes` | The text may have characters that are different from the source. | 0 |
| `outra` | Other cases. | 7 |

1. The item of a pending norm has the field `pendencia` with the class. For the first two classes, the item also has `sem_texto: true`.
2. `leis_obter` gives the class in `integralidade.classe`. For the first two classes, the notice of the registry is the first notice, and it does not tell that the text is preserved. For the first four classes, the notice tells what is missing. For `imagem_ausente`, the notice tells that the text is preserved and that an image is missing. The other three classes keep the notices of D26.
3. `leis_obter` still returns what the file has, because the registry can be wrong or late. On 2026-12-06, 3 of the 24,111 files of the class `sem_texto_do_ato` have articles, all in GO. For example, `estaduais/GO/decretos/2021/dec-10017-2021-id104734.md` has its two articles, and the file stops at the title of the annexes. When the registry gives this class and the file has articles, `leis_obter` adds a second notice with the number of articles. `leis_buscar` does not open the file, so its item shows only what the registry says.
4. When the client asks for a provision that the file does not have, the error tells what the registry says: the file does not have the text of the act (class `sem_texto_do_ato`, file without articles), or the file has the text of a different act (class `texto_de_outro_ato`). This error has no suggestions of other articles.
5. `leis_cobertura` gives the number of norms of each class in `integralidade.por_classe`. The gap line names the classes and does not tell that the text is preserved.

The service finds the class when the tool answers, from the state and the reason that the index has. The registry has only 261 different pairs of state and reason. Thus this change needs no new column and no new sync.

### D29. Body search without struck text

The FTS5 index does not have struck text: the sync removes it from the body, with the rules of D9, before it writes the body. ripgrep reads the files, so a body search without `LEIS_CORPO` also matched struck text, which is revoked or changed text. The item did not tell this, and the snippet could be the struck line. On 2026-12-06, 44,759 files have struck text, and 42,742 of them are in `estaduais` (MS, ES, PR, SC and GO have the most). Of these state files, 671 have the phrase `regime jurídico`, and 230 of them have it only in struck text. `estaduais/MS/decretos/2015/dec-14115-2015-c83dbfa11291.md` is a revoked decree with all its text struck: a search for a phrase of its article 1 found it.

The service now checks the files that ripgrep finds:

1. The index tells which norms have struck text (`tem_tachado`). The service reads only these files again, through the port of the corpus, 16 files at a time. The other norms need no check.
2. The check removes the struck text from the body with the function that `leis_obter` uses, so the rules of D9 are the same. The header stays as it is: it has no struck text, and a match in the header counts, as before.
3. Each pattern must match a line of the clean file. Else the norm stays out of the result. `total` and the cursor count only the norms that stay.
4. The snippet of a norm with struck text comes from this check: it is the first line of the clean file that matches a pattern. ripgrep gives the snippet of the other norms.
5. When a norm stays out, the result has a notice in `avisos` with the number of these norms and up to three paths. The notice tells the client to use `leis_obter` with `incluir_tachado` to read the old text.
6. A file that the service cannot read stays in the result, because nothing proves that it matches only in struck text.

The check is in the service, not in the ripgrep adapter, because the core has the rules of struck text and has no file access (D2). On the development computer, the check of the 42,742 state files (459 MB) takes about 3 seconds. ripgrep stops at 20,000 files (D4), so a search checks at most 20,000 files.

For struck text, one difference between the two engines stays. A phrase can have a struck part in the middle of it, in the same line. FTS5 finds the phrase, because the index does not have the struck part. ripgrep does not find it, because it reads the line with the struck part.

### D30. Class of the text version

`versao_texto` is free text. On 2026-12-06 the corpus has 8,462 different values in 1,587,263 files. `leis_obter` gave the notice "the text is not the compiled version" when the value did not have one of the words `compilad`, `atualizad`, `vigente` or `consolidad`. This rule was wrong in the two directions:

- No notice for 72,354 norms whose value does not make sure that the text is compiled. `texto original (não consolidado)` (15,989 norms of Campinas, Valinhos, Paulínia and Vinhedo) has the word in a negation. `compilado quando disponível` (38,767 norms of ES and SE) and `pode conter texto compilado` (17,575 norms of RS) only tell that the text can be compiled.
- A wrong notice for 37,144 norms with compiled text. Almost all of them have `com as alterações incorporadas` (10,699 norms of BCB) or `redação atual` (26,444 norms of MT).

The service now reads the value into one of four classes:

| Class | Rule | Norms on 2026-12-06 | Notice |
| --- | --- | ---: | --- |
| `original` | The first clause has a mark of original text, or a negated mark of compiled text. | 929,879 | The text is not the compiled version. |
| `compilada` | The first clause has a mark of compiled text, and no clause has a caveat. | 285,934 | None. |
| `incerta` | The first clause has no mark, or the value has a caveat. | 360,526 | It is not sure that the text is the compiled version. |
| `sem_texto` | The value tells that the file is without the text. | 10,924 | The file does not have the text of the act. |

1. Only the first clause, before the first `;`, tells what the text is. The next clauses are caveats, such as `não substitui o original publicado no Diário Oficial`. In the SAPL files, the next clause is a free note of the city council.
2. In the first clause, the first mark wins: `texto consolidado pela fonte, que não publica o texto original desta norma` is compiled text.
3. A caveat in any clause makes a compiled text `incerta`: `pode conter`, `quando disponível`, `não verificada`, `não certifica`, `não constam`.
4. A value without a mark is `incerta`, for example `texto do Portal de Legislação da Bahia`. The notice tells that the value does not make sure of the compiled text. It does not tell that the text is the original.

The rule is conservative: when it cannot decide, the result is `incerta` and the client gets a notice. A constitution with the value `10ª edição, 2024; texto compilado até EC 137, de 26/06/2024` is `incerta`, because the mark is not in the first clause. We tested a rule that also reads the marks of the next clauses. It changed 9 norms, and for some of them the result was wrong, because the note of the SAPL was about a different text. The index keeps the value as it is, so this change needs no new sync.

### D31. Status of the source in `situacao_fonte`

The collector of CONFAZ writes the note that the portal puts at the top of an act to the key `situacao_fonte`, for example `Sem eficácia em virtude de legislação posterior.` or `Revogado a partir de 01.01.16 pelo Conv. ICMS 155/15.`. These headers do not have the key `situacao`. On 2026-12-06, 896 files of `reguladores/confaz` have `situacao_fonte`: 737 with `revogada: true` and 159 with `revogada: null`. The index read only `situacao`. Thus, for these 159 acts, nothing in the item or in the notices told that the act is not in force. For the other 737, the result did not tell the act that revoked them.

1. The status of a norm is now the key `situacao` or, when the header does not have it, the key `situacao_fonte`. No other folder of the corpus has `situacao_fonte`.
2. The item shows the status in `situacao`. `leis_obter` gives the notice of the status as before, when the text of the status tells that the norm is not in force. All 896 acts get the notice.
3. The filter `revogada` does not change (D25; D33 replaces this rule for `situacao`, but not for `situacao_fonte`): it does not read the status, because the status is free text. The 159 acts stay in the result of `revogada: false`, and the item shows the status.
4. The derived summary (D8) does not use the line of the status. Before, 7 acts of CONFAZ without `ementa` had the note of the status as their summary.

The index schema has version 5 for this change, so the sync makes an index of version 4 again from the local clone.

### D32. Relations between norms

In December 2026 the corpus got the relations between norms: which norm revokes, changes, adds to, regulates, rectifies, consolidates, succeeds, converts or mentions another one. They are in `federal/_relacoes/<kind>/<decade>.jsonl` (from the base of the Senate) and in `estaduais/_relacoes/<UF>.jsonl` (read by a program from the text of the state norms). On 2026-12-24 there are 118 files with 363,460 pairs of norms. The website of the corpus uses them for its notices, but the server did not read them. Thus an agent could read the original text of an act and not know that a later act changed it.

1. The sync adds the folders `_relacoes` of the spheres in the scope to the sparse checkout. They are the only `_` folders in the checkout (D22). Thus git gets their contents in one request.
2. The index keeps the git identifier of each file of relations, and the sync reads only the files that changed. For the states, it reads only the files of the states in the scope. For the federal sphere it reads all files, because a decree can revoke a law of a different folder. When a file cannot be read or has a different format, the relations in the index stay and the next sync tries again.
3. The index has one row for each pair of norms, with the types in a bit mask and the provisions as JSON. A norm can be in a relation without being in the corpus or in the scope. The result then has `titulo: null` and `fora_do_indice: true`.
4. The new tool `leis_relacoes` gives the list in the two directions, from the newest to the oldest, with a filter for the type and for the article. `leis_obter` gives a count, the notices and, for one article, the last five norms that changed it.
5. The notices use the rules of the website:
   - A revocation without a provision is of the full norm only when the norm is not in force or is a state norm. For a federal norm that is in force in the base, the part is not known.
   - The norm that revoked is the first one that is not a provisional measure. If there are only provisional measures, it is the last one, because they were issued again each month until 2001.
   - For compiled text, only the changes after the date of the copy count. For original text, all changes count. For text of an uncertain version, the notice tells that the text can be without them.
   - When the corpus checked the text in the website of the Planalto after the change (`texto_conferido_em`), the notice is softer.
6. The base does not have all relations. Each result tells this, and an empty result tells that it does not prove that the relation does not exist.

With the federal folders of the main kinds, one state and the jurisprudence (202,974 norms), the sync reads the 92 files of relations in about 10 seconds. A page of `leis_relacoes` takes some milliseconds, and 0.13 s for the norm that acts on the most norms (11,770 in this index).

### D33. One rule for "not in force"

D25 and D31 kept the status out of the filter `revogada`. The corpus then got more fields: `vigente_fonte` (`false` in more than 7,000 norms that had no notice), and the status `Cancelado` in 346 records of jurisprudence that the filter did not see. The notice of the status had the opposite problem: it read the word `revogação` in `Sem revogação expressa` and gave a wrong notice for about 255,000 norms.

1. The index has the column `sem_vigor`. The rule is the function `sem_vigor` of `scripts/catalogo_site.py`, so the server and the website give the same answer: `revogada: true`, `vigente_fonte: false`, `NotInForce` without `revogada: false`, or a `situacao` that starts with a word such as `Revogado`, `Cancelado` or `Declarada inconstitucional` and does not have `parcial`. The filter `revogada` reads only this column.
2. `situacao_fonte` stays out of the rule, because the note of CONFAZ is often about one clause.
3. `revogada: false` with `NotInForce` is an exception that a person checked in the corpus: the revocation was undone. The result tells this and gives `observacao_fonte`.
4. The notice of the status ignores the negated forms. On 2026-12-24, only two federal norms still show `Não consta revogação expressa`, and in both the source marks the norm as not in force.
5. `leis_obter` gives notices for the header fields `observacao_fonte`, `evidencia_revogacao`, `publicacoes_posteriores` and `anexos_nao_transcritos`, and for the notes that the converters write in the body, also when the client reads only one article.

### D34. Text without invisible letters and with part of the CPF hidden

The website of the corpus removes the letters that a person cannot see but an agent reads (zero-width spaces, direction marks and Unicode tags), because they can hide an order. It also hides part of the CPF numbers in acts such as pensions. The server now uses the same rules for the index, the tools and the resource. The soft hyphen stays. A result with a hidden CPF has a notice that the file and the source have the full number.

### D35. Citations and summaries of the new jurisprudence

The corpus now has 15,228 records of jurisprudence from the superior courts, the regional courts and the state courts.

1. The citations accept `IRDR`, `IAC`, `PUIL`, `ADI`, `ADC`, `ADO`, `ADPF`, normative precedents and `OJ`, and courts such as `TJ-SP` and `TRF da 4ª Região`. An `OJ` without its section gives an error, because each section has its own numbers.
2. `AI-5` and `Ato do Comando Supremo da Revolução nº 5` are in the same folder with the same number. The citation keeps the kind of the header to separate them. `AI` with a long number is an interlocutory appeal, not an institutional act.
3. The summary of an action with more than one decision comes from the decision on the merits, not from the first one in the file. The summary of a TST precedent has the subject and the text in force, without the publication data and the history.

### D36. Class for OCR text without a review

The registry of pending integrity has a new state, `texto_por_ocr_sem_revisao`, with 21,589 norms on 2026-12-24. It fell into the class `outra`, whose notice tells that the text is preserved. It now has the class `ocr_sem_revisao`, and the notice tells that numbers, dates and names can have errors.

The index schema has version 6 for D32 to D35, so the sync makes an older index again from the local clone.

## Consequences

1. A new harness needs only a folder in `clients/`. The folder has guides for Claude Code, Codex, Grok, Antigravity and the GLM clients.
2. The first sync of the default scope downloads the history and the federal files. Later syncs read only the changes.
3. Body search without `LEIS_CORPO` needs ripgrep on the computer.
4. The index and the relations do not prove that a norm is in force. The result always gives `fonte`, `versao_texto`, `baixado_em` and the notices of the source.
