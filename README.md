# Research

Research is the owner's personal paper reader, published at `https://harsh.bet/research/` from the standalone `Harsh4873/research` repository. Flashcards live in [`Harsh4873/quizlet`](https://github.com/Harsh4873/quizlet) at `https://harsh.bet/quizlet/`.

Upload a PDF or paste a paper link to open the original beside the reading guide. Select a passage to explain it, translate it into English, or ask a question that points back to the paper.

Turning on Sync keeps papers on every signed-in device (phone and laptop).

## Review: read papers fast

- Accepts a PDF file, direct PDF link, arXiv abstract link, PMID, PMCID, DOI, or PubMed / PMC / Europe PMC / doi.org URL. When a publisher restricts PDF access, the reader shows the available article text or abstract and lets you attach your copy.
- **Search your library**: the saved papers list filters as you type — by title, author, journal, year, PMID, PMCID, DOI, or any word in the paper's text (body matches show a snippet). Looking up a saved identifier reopens that paper.
- **Bulk import**: paste a whole reference list, or drop a `.docx` / `.txt` / `.csv` / `.ris` of one. Every PMID, PMCID, and DOI in it is fetched, and the copies of a paper cited three different ways collapse into one set.
- Fetches open-access full text from Europe PMC as JATS XML and converts it to Markdown: sectioned headings, structured abstract, tables with captions and footnotes, equations (LaTeX and MathML), figures with their published artwork, supplementary material, glossary, and references.
- **Tables keep their shape.** A table is laid out on a grid before it becomes Markdown, so a cell that spans rows or columns is written at every position it covers and a two-row header is flattened into one (`Time point — 0 month`). Dropping a `rowspan` shifts every later row a column to the left, which quietly files values under the wrong heading; that no longer happens.
- **Figures show the figure.** The artwork published with the article is carried through and rendered; if the image will not load, or the article never published one, the figure degrades to a link to it rather than a broken box. Tables the source only published as a picture say so and link out.
- **Asks both archives for the full text.** Europe PMC does not serve `fullTextXML` for author manuscripts (the NIHMS and EMS deposits), so those used to arrive as an abstract even though the whole paper was in PubMed Central. Review now tries Europe PMC, then NCBI, and takes whichever copy actually carries an article body. Across a 63-paper reference list this took full text from 23 papers to 32.
- Falls back to the PubMed abstract (via Europe PMC, then NCBI E-utilities) when neither archive has the article, and says so plainly.
- **Re-fetch** on any saved paper pulls it again from its own identifier and keeps the better copy, so a paper saved before an extraction fix — or before its full text was reachable — can be brought up to date without being re-imported. It never trades a saved full text for an abstract.
- **PDF upload** for anything paywalled: the file is parsed on the device with PDF.js — column-aware line reconstruction, heading detection, running-head removal, table and equation heuristics, and caption capture. Nothing is uploaded.
- Mines an abbreviations glossary from the prose, so `Operational taxonomic unit (OTU)` is defined for you.
- Review is for **reading**, not drilling. A paper opens with its own tabs:
  - **Explain** opens with a local plain-English reading and passage navigation. Translate and Ask use the selected passage or relevant excerpts. Supported browsers can translate to English on the device.
  - **Notes** — the whole paper as clean markdown, with every DOI, PMID, and PMC id clickable.
  - **Data** — every supplementary file (linked straight to its download), table, figure (artwork and caption, or a link when it cannot be shown), equation, and data-availability statement in one place.
  - **Claims** — the sentences where the authors say what they found, filtered by findings / conclusions / quantified results.
  - **Find** — instant search across the paper, plus a Numbers mode listing every effect size, p-value, percentage, and count with its sentence.
  - **Skim** — the paper in one pass (what was asked, what they did, what they found, what to watch for), a **Study at a glance** panel (design, sample sizes, organisms, methods, and statistics, each tied to the sentence it came from), a strip of the paper's figures, then a section-by-section gist that prefers findings and numbers over the first sentence. **Download synthesis** saves all of it as one Markdown file. Dropped PDFs stream these cards as headings appear.
  - **Related** — PubMed's similar articles, the papers that cite this one, and its reference list, each with **Open here** to pull that paper into the library.
- **Figures open full screen.** Any figure opens in a viewer with zoom, arrow-key stepping through the paper's other figures, and its caption.
- **The original PDF, even when it can't be downloaded.** When the app cannot fetch the PDF bytes itself (a publisher or archive refuses), **Original PDF** shows the published PDF from the publisher, Europe PMC, or PubMed Central in the browser's own viewer, so figures and layout appear as printed.
- **Database ids are links.** GO terms, RefSeq and GenBank accessions, *M. tuberculosis* locus tags, EC numbers, PDB and UniProt ids, KEGG entries, SRA/BioProject/BioSample/GEO accessions, Pfam, InterPro, ChEBI, and HGNC ids open in their own databases, and bare `www.` or `ftp://` links in articles resolve to working addresses.
- **Tables read cleanly.** Group-label rows span the table instead of repeating in every cell, empty rows are dropped, and any table saves as CSV.
- **Cite** any paper as APA, BibTeX, or RIS, to copy or save for a reference manager.
- **Article text has an outline.** A sticky bar jumps to any section and shows how far through the paper you are.
- Papers still sync and export like any other set. Exam flashcards live in Quizlet.

## Connect TAMU AI

Open **Explain → Connect TAMU AI** in the reader and download the connector. In its folder, run `node tamu-reader.mjs` using Node.js 22 or newer. Enter your personal TAMU API key in the terminal, then enter the displayed pairing code in Research. Keep the terminal open while reading. [TAMU API key instructions](https://docs.tamus.ai/docs/prod/api-tool/create-and-test-api-key/)

The connector asks TAMU which models the account can use and prefers Opus 5 when available. Explanations and translations send the current passage. Questions send up to twelve excerpts. **Run as I change passages** enables automatic requests. The university key stays in the connector’s memory. On devices without a connector, **Copy prompt** prepares the text for pasting into TAMU Chat.

## What it does

- Imports `.md` / `.txt` notes by paste, file picker, or drag-and-drop; each document becomes a study set.
- Includes ten removable research-note sets on first load while keeping the uploader available for newer files.
- Extracts term–definition pairs from definition sentences, bold-term bullets, `Term: definition` lines, tables, and `Q:`/`A:` pairs, then adds answerable section-level recall prompts for prose-heavy notes.
- Generates fill-in-the-blank sentences from meaningful concepts and known terms while rejecting generic status words, verbs, and oversized emphasized claims.
- Adds typed or browser-native speech-to-text notes directly from the Notes view; saved notes immediately refresh the generated study material.
- Study modes: **Notes** (rendered outline + glossary), **Flashcards** (flip, star, self-grade), **Quiz** (multiple choice with distractors), **Blanks** (typed answers with fuzzy matching and hints), and **Match** (timed pairing game).
- Tracks per-card mastery (learning → almost → mastered) and per-set progress, with a "focus weak cards" filter in every mode.
- Exports and re-imports sets as JSON.
- Optional cross-device sync: sets and progress replicate through the provisioned shared private owner vault, with tombstoned deletes and last-writer-wins merging.

## Privacy boundary

By default generation and storage run in the browser: notes, generated cards, and progress live in `localStorage` on the device. If a user starts dictation, speech recognition is provided by the browser and may use its configured speech service; Recall does not store audio. Turning on **Sync** signs in with a verified, provisioned Google account and resolves it to `recall_users/{vaultId}/…` in Firestore. Both approved identities see the same data; unprovisioned identities fail closed. There are no analytics.

Only the two provisioned, verified Google identities can resolve the private owner membership. Both identities use the same `recall_users/{vaultId}` library across browsers and devices; every unprovisioned account is rejected before private listeners start.

## Local development

```bash
npm install
npm test
npm run typecheck
npm run test:rules   # Firestore rules against the emulator (needs Java + firebase-tools)
npm run build
npm run dev
```

## Deployment

1. Push to `main`; GitHub Actions tests, builds, and publishes `/research/` to GitHub Pages directly from this repository. There is no app backend to deploy.
2. When `firestore.rules` changes, deploy it once to the shared Firebase project:

   ```bash
   npx --yes firebase-tools login   # once per machine
   npm run deploy:rules             # firebase deploy --only firestore:rules --project pickledgerpro
   ```

   The rules file is the complete ruleset for every private app in the project, so keep it byte-identical across Daymark, Degree, Fare, Goals, Gym, Notes, Radar, Recipes, Research, and Slate — deploying from any of them replaces the project rules. Deploy only when this file itself has changed.
