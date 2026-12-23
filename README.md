# Paper reader

Opens a research paper with a summary, its findings, tables, figures and references beside the text.

https://harsh.bet/research/

## What it does

- Opens a DOI, PubMed number, PubMed Central number, link, PDF, or a whole reference list (Word, text, CSV or RIS).
- Gets free full text from Europe PMC, then PubMed Central, and falls back to the abstract.
- Reads PDFs in the browser with PDF.js (with page jump and zoom). They are never uploaded.
- Lets you adjust article text size and font (serif or sans), and remembers your reading position on each paper.
- Picks out the question, method, result and limits using the authors' own sentences, each linked to its place in the paper.
- Lists findings, numbers, tables (with CSV download), figures, extra files, similar papers and citations.
- Saves, edits, copies and exports notes as Markdown, with one-click jumps to quoted lines.
- Supports tags, tag filtering, sorting, and library search (including tags and keywords).
- Cites in APA, BibTeX and RIS, including exporting the listed library papers as a single `.bib` or `.ris` file.
- Keeps everything in the browser, with a backup file. Sync is only set up for the site owner.

## Run it

```sh
npm ci
npm run dev
```

Checks before publishing:

```sh
npm test
npm run test:rules   # needs the Firestore emulator and Java 25+
npm run typecheck
npm run build
```

## How it works

There is no server. A paper is stored as Markdown with its details in the front matter, and every view is worked out from that text when it opens, so improvements also reach papers saved earlier.

| Part | Where |
| --- | --- |
| Reading identifiers and links | `src/lib/paper-id.ts`, `reference-file.ts` |
| Finding the full text | `src/lib/europepmc.ts`, then `jats.ts` turns the article XML into Markdown |
| Reading PDFs | `src/lib/pdf-import.ts`, `pdf-layout.ts` |
| Summary, findings, tables, numbers | `src/lib/paper-skim.ts`, `synthesis.ts`, `paper-view.ts` |
| Saved papers and backups | `src/lib/store.ts`; PDFs are in IndexedDB (`pdf-store.ts`) |
| Reading comfort and saved progress | `src/lib/reading-prefs.ts`, `reading-state.ts` |
| Explain and TAMU AI | `src/lib/paper-guide.ts`, `reader-chat.ts` |

Tables are laid out on a grid before they become Markdown, so merged cells keep their values under the right heading.

## Sync

Papers are documents under `recall_users/{vaultId}`. Only accounts listed in `owner_vault_members` can read or write them, and the most recent change wins. PDFs stay on the device.

`firestore.rules` is shared by several apps in the same Firebase project. Deploying it replaces the rules for all of them, so keep it identical across those repositories.

## Deploy

A push to `main` runs the checks and publishes to GitHub Pages. It does not deploy the Firestore rules.
