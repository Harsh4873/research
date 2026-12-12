# Architecture

Research is a client-side React + Vite single-page app for paper reading (explain, skim, notes, data, claims, find); the deployed site is static files on GitHub Pages served under `/research/`. There is no app server. The browser fetches article sources and loads Firebase only for optional sync. The reading guide accepts a personal TAMU API key in a masked field. It authenticates requests directly to TAMU for model discovery and answers. Google Sync stores the key separately from the shared paper vault in `recall_credentials/{uid}`. Only the same verified, active Google member can read or change the document. The reader accesses it with authenticated Firestore REST requests to keep it out of the offline library cache and exports. Flashcards live in `Harsh4873/quizlet`.

## Pipeline

```
markdown text
  → lib/markdown.ts   parse to a block model (headings, paragraphs, lists, tables, quotes, code)
  → lib/extract.ts    derive explicit concepts, section recall cards, contextual clozes, outline, stats
  → lib/questions.ts  build multiple-choice quizzes and match rounds (seeded RNG, word-overlap distractors)
  → components/*      study modes render the derived material
```

Study material is always **derived** from the stored markdown at load time (memoized per set). Storage keeps only the source markdown plus progress, so extraction improvements apply retroactively to existing sets.

## Modules

- `src/lib/markdown.ts` — small deterministic Markdown parser producing typed blocks with inline runs (bold, italic, code, links). ATX headings only; front matter is skipped (a `title:` is honored).
- `src/lib/extract.ts` — deterministic semantic heuristics that turn blocks into cards: bold definition sentences, bold-term bullets (`**Term** — definition`), plain `Term: definition` bullets, two-plus-column tables, `Q:`/`A:` pairs, and section recall questions backed by the section's opening explanation. Cloze sentences blank bounded concepts rather than arbitrary emphasized words, with generic status words and oversized claims filtered out. Cards get stable content-hash ids so progress survives re-parsing.
- `src/lib/speech.ts` — optional browser-native speech recognition for the Notes composer. Audio is not stored by Recall; support and speech processing depend on the browser.
- `src/lib/questions.ts` — quiz builder (term→definition, definition→term, and cloze multiple choice) with distractors preferred by word overlap, plus match-round sampling. Uses a seeded mulberry32 PRNG so tests are deterministic.
- `src/lib/answer.ts` — typed-answer checking: Unicode/diacritic normalization, punctuation and leading-article stripping, and length-scaled Levenshtein tolerance.
- `src/lib/store.ts` — versioned `localStorage` persistence (`recall.data.v1`) for sets, per-card progress boxes, match best times, and theme preference. Works against an injectable storage so tests run in Node without a DOM.
- `src/App.tsx` — hash router (`#/`, `#/set/<id>/<mode>`) so deep links work on GitHub Pages without a SPA fallback.
- `public/sw.js` — cache-first app-shell service worker; its activate step also deletes caches left behind by the previous app that lived at this scope.

## Review (papers → markdown)

Review reuses the whole study pipeline; it only adds a front end that produces markdown from a paper. A Review paper is an ordinary `StudySet` whose id carries a `paper-` prefix (`src/lib/paper-set.ts`), so it syncs, exports, and studies with no schema or rules change. Paper metadata rides in YAML front matter, which `parseMarkdown` now returns as `meta`.

```
PMID / PMCID / DOI ─→ lib/paper-id.ts     parse and normalise the identifier
                   ─→ lib/europepmc.ts    Europe PMC metadata, then full text from
                                          Europe PMC or NCBI PMC, whichever has a
                                          body; NCBI E-utilities as metadata fallback
                   ─→ lib/jats.ts         JATS XML → sectioned study markdown
PDF file           ─→ lib/pdf-import.ts   PDF.js text runs (lazy-loaded)
                   ─→ lib/pdf-layout.ts   lines, columns, headings, tables → markdown
                                        ↓
                              the same extract → questions pipeline
```

- Full text is requested from both archives. `fetchAnyFullTextXml` asks Europe PMC first and NCBI's `efetch db=pmc` second, keeping the copy `hasArticleBody` accepts: Europe PMC holds no `fullTextXML` for author manuscripts, and PMC keeps citation-only stubs for some articles, so neither source alone answers "is the full text available". The old `inEPMC !== 'N'` gate is gone — that flag marks exactly the author-manuscript case worth trying.
- `src/lib/xml.ts` — a small dependency-free well-formed-XML parser, so JATS parsing behaves identically in the browser and in Node tests without a DOM implementation.
- `src/lib/reference-file.ts` — reads a reference list out of a dropped file, including `.docx` (a minimal central-directory ZIP reader plus `DecompressionStream('deflate-raw')`, then the same XML parser over `word/document.xml`).
- Bulk import: `parsePaperIds` scans free text for every identifier, matching bare numbers only in the 7–8 digit PMID range so years, volumes, and page numbers are not mistaken for ids. Because a reference list cites one paper by PMID, DOI, *and* PMCID, results are collapsed by `paperIdentity` after resolution — the real list this was built against yields 98 identifiers and 37 distinct papers.
- `src/lib/jats.ts` — the converter. `tableGrid` lays each table on a grid first, expanding `colspan` and `rowspan` into every cell they cover, because Markdown has no spans and silently dropping one shifts later rows into the wrong columns; multi-row headers are then joined into the single header row Markdown allows. The PMC id is read from whichever `pub-id-type` the feed uses (`pmcid`, `pmc`, `pmcaid`), since every float link and image URL hangs off it. Floats render in place under level-4 headings so they stay navigable without becoming section questions; reference lists are collected once from anywhere in the article; equations published only as images are counted and explained rather than stamped as empty placeholders; licences are normalised to short labels (`CC BY-NC`).
- `src/lib/pdf-layout.ts` — pure layout reconstruction (spans → lines → cells → blocks) so every heuristic is unit-tested without a PDF engine. Mashed PDF lines that glue `Abstract We found…` onto one run are split onto real headings (the same trick the owner's Simplfy app uses). `pdf-import.ts` is the thin PDF.js bridge and uses the **legacy** build, because the modern one calls platform APIs (`Math.sumPrecise`, `Map.getOrInsertComputed`) that most shipping browsers lack. As each page is read, `liveSkimFromLines` reports the section gists so far.
- `src/lib/section-split.ts` / `src/lib/paper-skim.ts` — heading explosion, IMRAD roles, and the scored gist/brief used by Skim and by the live PDF import list.
- Markdown is shaped for the extractor: glossary bullets and two-column tables become term cards, prose sections become recall prompts, and citation/keyword lines are deliberately written without bold or `Term: value` shapes so they cannot turn into junk cards.
- `extract.ts` skips publishing apparatus (references, acknowledgements, funding, conflicts) entirely, and skips section-question generation for headings that make poor questions (glossary, contents, supplementary material) while still mining their contents.

`src/lib/paper-search.ts` searches the saved papers. Every query token must match somewhere (so extra words narrow the result), while *where* it matched sets the rank: an exact identifier outranks a title hit, which outranks author, journal, year, and finally body text — body matches carry a snippet. `findExistingPaper` resolves an identifier against the library so a lookup of something already saved opens it rather than refetching.

### Review reading views

`src/lib/paper-view.ts` derives everything the Review tabs show from the parsed document, so the heuristics are unit-tested without a browser:

- **Data** — tables, equations, and figures are recovered by pairing each level-4 float heading (`#### Table 1. …`) with the blocks that follow it. A figure's artwork arrives as a Markdown image, so it is stored with the document and renders retroactively for papers imported before this existed; `components/Inline.tsx` renders it and falls back to a link on a load error. A float the source could not express — a table published only as a picture — is kept as a note plus a PMC link rather than dropped. Supplementary entries are parsed back out of the markdown list and linked to their PMC download path (`/pmc/articles/{PMCID}/bin/{file}`); data-availability sections are matched by heading.
- **Claims** — sentences are scored against authorial-claim patterns (`we found`, `our results suggest`, `taken together`), boosted by the numbers they contain and penalised for hedging, then classified as finding / conclusion / quantified.
- **Find** — a linear scan over blocks returning match ranges for highlighting, plus a numbers mode built on a measurement-shaped regex (p-values, effect sizes, percentages, units, ratios) that deliberately skips bare small integers, plain years, and digits belonging to identifiers.
- **Skim** — a paper-level brief (asked / did / found / caveat) plus per-section gists. Sentences are scored (findings and numbers beat “this paper is organized”), apparatus headings are dropped, and PDF imports stream the same cards as pages are read.
- **Study at a glance** — `src/lib/synthesis.ts` reads design, sample sizes, organisms, methods, and statistics from the study sections with fixed patterns, keeps the first sentence behind each label as evidence, and writes the downloadable Markdown synthesis.

`SetShell` picks its tab set from the set id: `paper-` sets get Explain / Skim / Notes / Data / Claims / Find / Related, everything else keeps the study modes. A paper with no mode in the hash opens on Explain. `components/Inline.tsx` turns DOIs, PMIDs, PMC ids, and bare URLs written as plain text into links, so existing sets gain clickable identifiers without being re-imported.

## Naming

The app is **Research**; Recall and Review are its two halves. Only the visible
naming changed: the persisted keys (`recall.data.v1`, `recall.sync.on`) and the
Firestore collection (`recall_users`) keep their original names, because
renaming them would orphan saved data and break the deployed security rules.

## Sync

Sync is optional and lazy: `src/lib/cloud.ts` (and the Firebase SDK with it) is `import()`ed only when the user enables Sync or has it enabled from a previous session (`recall.sync.on` flag).

- `src/firebase.ts` — shared-project Firebase init (named app, persistent Firestore cache, Google provider). The web config is public by design; access control lives in the rules.
- `src/lib/sync-core.ts` — pure, unit-tested merge logic. Sets replicate to `recall_users/{uid}/sets/{setId}` and progress to `recall_users/{uid}/progress/{setId}`. Deletions write tombstones (`deleted`, `deletedAt`) so they propagate; live docs win by `updatedAt` (last writer wins), per-card progress wins by `last` touch, and match best-times keep the minimum. `planPush` diffs local state against the last-known remote index so only strictly-newer docs are written.
- Creation time belongs to the cloud. The rules pin `createdAt` immutable once a set doc exists, so `planPush` rewrites every push of an existing doc with the stored `createdAt` and `applyRemoteSets` adopts it locally. A client that pushes its own idea of when a set was made — the trap in any scheme that gives sets fixed ids and a build-time timestamp — is denied on that document forever.
- `src/lib/cloud.ts` — Firestore adapter: snapshot listeners fold remote changes into app state, local changes push through a debounced diff, and auth uses popup sign-in with a redirect fallback for installed PWAs. Failures are recoverable: writes retry on a doubling backoff (2s to 30s), a dropped listener re-opens on the same backoff, and the next healthy snapshot clears the error — only an account the rules reject stays on screen. Auth codes are matched exactly, never by substring.
- Account gate: sets live under `recall_users/{uid}`, so each verified Google account has a separate library. `checkSyncAccount` (pure, in `sync-core.ts`) verifies the email claims before any listener opens. Firestore then enforces that the authenticated UID matches the path on every read and write.
- `firestore.rules` — the complete ruleset for every app in the shared Firebase project; Recall's block validates document shapes, requires a verified Google session, keeps `createdAt` immutable, and requires monotonic `updatedAt`. Covered by `tests/firestore.rules.test.ts` against the emulator (`npm run test:rules`).

## Testing

Vitest (Node environment) covers the parser, extraction heuristics, question building, answer checking, and storage round-trips. `npm run build` type-checks then produces `dist/`, which the Pages workflow verifies before deploying.

### Reader extras

- `src/lib/related.ts` asks NCBI E-utilities (`elink` with `cmd=neighbor`, then one `esummary`) for similar, citing, and cited papers; E-utilities answers browsers directly. `#/papers/open/<pmid>` imports or reopens a paper from those lists.
- `src/lib/bio-links.ts` maps database identifiers to their home pages and repairs relative-looking links from JATS (`www.…`, `ftp://…`, bare accessions).
- `src/lib/table-tools.ts` turns repeated group labels into spanning rows and writes CSV; `components/DocTable.tsx` is the one table renderer.
- `src/lib/cite.ts` builds APA, BibTeX, and RIS from the paper's front matter.
- `components/PdfEmbed.tsx` shows the open-access PDF in the browser's viewer when the bytes could not be fetched; `components/FigureLightbox.tsx` is the full-screen figure viewer that every paper image opens.

