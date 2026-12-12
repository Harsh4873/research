import { useEffect, useRef, useState } from 'react';
import { GraduationCap, Monitor, Moon, Sun } from 'lucide-react';
import type { AppData, Mode, StudyMaterial, StudySet, SyncStatus, Theme } from './model';
import { MODES } from './model';
import type { CloudEngine, ReaderCredentialStore } from './lib/cloud';
import { ReaderConnectionProvider } from './components/TamuConnection';
import { extractStudyMaterial } from './lib/extract';
import {
  deleteSet,
  exportSetJson,
  getProgress,
  hasAccountData,
  libraryUnreadable,
  loadAccountData,
  loadData,
  loadOrAdoptOwnerVaultData,
  nextDataTimestamp,
  readActiveAccountId,
  recordAnswer,
  saveAccountData,
  saveData,
  toggleStar,
  upsertSet,
  withProgress,
  writeActiveAccountId,
} from './lib/store';
import { recordBestMatch } from './lib/sync-core';
import { FigureLightbox } from './components/FigureLightbox';
import { SetShell } from './components/SetShell';
import { SyncMenu } from './components/SyncMenu';
import { ReviewView, type BulkOutcome, type ImportStatus, type PaperDraft } from './components/ReviewView';
import { appendPaperNote, applyPaperRefresh, createPaperSet, isPaperSet, paperFrontMatter, paperIdentity } from './lib/paper-set';
import { parsePaperId, describePaperId, type PaperId } from './lib/paper-id';
import { deletePdf, getPdf, putPdf } from './lib/pdf-store';
import { delay } from './lib/delay';

/** A reference list can be long; keep one paste from running away. */
const MAX_BULK_LOOKUPS = 120;
/** NCBI asks clients to stay under a few requests a second. */
const BULK_LOOKUP_GAP_MS = 400;

const SYNC_FLAG_KEY = 'recall.sync.on';
const LIBRARY_SAVE_WARNING =
  'Could not save the library in this browser. It is still open in this tab, but a reload may bring back an older copy.';
const PDF_SAVE_WARNING =
  'Could not store the PDF on this device. The paper text is still available.';
const LIBRARY_UNREADABLE_WARNING =
  'The saved library in this browser could not be read, so it was left untouched. This tab will not write over it.';

function syncFlag(): boolean {
  try {
    return localStorage.getItem(SYNC_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function setSyncFlag(on: boolean) {
  try {
    if (on) localStorage.setItem(SYNC_FLAG_KEY, '1');
    else localStorage.removeItem(SYNC_FLAG_KEY);
  } catch {
    /* storage blocked */
  }
}

type Route =
  | { view: 'review'; open?: string }
  | { view: 'set'; setId: string; mode: Mode };

function parseHash(): Route {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'set' && parts[1]) {
    const mode = (MODES as readonly string[]).includes(parts[2])
      ? (parts[2] as Mode)
      : 'explain';
    return { view: 'set', setId: parts[1], mode };
  }
  // A related-paper link: import (or find) the paper, then open it.
  if (parts[0] === 'papers' && parts[1] === 'open' && parts[2]) {
    return { view: 'review', open: decodeURIComponent(parts[2]) };
  }
  // Flashcards moved to harsh.bet/quizlet/; old hashes land on papers.
  return { view: 'review' };
}

function navigate(hash: string) {
  window.location.hash = hash;
}

export default function App() {
  const baseTitle = useRef(typeof document === 'undefined' ? '' : document.title);
  const activeAccountRef = useRef<string | null>(readActiveAccountId());
  const preserveUnreadable = useRef(libraryUnreadable(activeAccountRef.current));
  const [data, setData] = useState<AppData>(() => (
    activeAccountRef.current ? loadAccountData(activeAccountRef.current) : loadData()
  ));
  const dataRef = useRef(data);
  dataRef.current = data;
  const [route, setRoute] = useState<Route>(parseHash);
  const [notice, setNotice] = useState<string | null>(null);
  const [libraryWarning, setLibraryWarning] = useState<string | null>(() =>
    preserveUnreadable.current ? LIBRARY_UNREADABLE_WARNING : null,
  );
  const [pdfWarning, setPdfWarning] = useState(false);
  const libraryFailKey = useRef<string | null>(null);
  const pdfInflight = useRef(0);
  const pdfFailed = useRef(0);
  const [pdfNonce, setPdfNonce] = useState(0);
  const [pdfSession, setPdfSession] = useState<{
    id: string;
    status: 'loading' | 'checking' | 'ready' | 'missing' | 'error';
    bytes: ArrayBuffer | null;
  }>({ id: '', status: 'missing', bytes: null });
  const pdfToken = useRef(0);
  const attachingToken = useRef<number | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ state: 'off' });
  const cloudRef = useRef<CloudEngine | null>(null);
  const [credentialStore, setCredentialStore] = useState<ReaderCredentialStore | null>(null);

  const noteLibrarySave = (uid: string | null, saved: boolean) => {
    if (preserveUnreadable.current) {
      setLibraryWarning(LIBRARY_UNREADABLE_WARNING);
      return;
    }
    const key = uid ?? '';
    if (!saved) {
      libraryFailKey.current = key;
      setLibraryWarning(LIBRARY_SAVE_WARNING);
      return;
    }
    // A later save of a different account must not hide a failure to write the previous one.
    if (libraryFailKey.current !== null && libraryFailKey.current !== key) return;
    libraryFailKey.current = null;
    setLibraryWarning(null);
  };

  const finishPdf = (ok: boolean) => {
    pdfInflight.current = Math.max(0, pdfInflight.current - 1);
    if (!ok) {
      pdfFailed.current += 1;
      setPdfWarning(true);
    }
    if (pdfInflight.current === 0) {
      const failed = pdfFailed.current > 0;
      pdfFailed.current = 0;
      if (!failed) setPdfWarning(false);
    }
  };

  const storePdf = async (id: string, bytes: ArrayBuffer): Promise<boolean> => {
    pdfInflight.current += 1;
    let ok = false;
    try {
      await putPdf(id, bytes.slice(0));
      ok = true;
      return true;
    } catch {
      return false;
    } finally {
      finishPdf(ok);
    }
  };

  const bootCloud = async (): Promise<CloudEngine> => {
    const { startCloud } = await import('./lib/cloud');
    const engine = startCloud({
      onStatus: setSyncStatus,
      onCredentialStore: setCredentialStore,
      onAccount: (vaultId, legacyUid) => {
        const previousUid = activeAccountRef.current;
        if (previousUid === vaultId) return dataRef.current;

        const localUnreadable = previousUid ? libraryUnreadable(previousUid) : libraryUnreadable(null);
        if (previousUid && !localUnreadable && !saveAccountData(previousUid, dataRef.current)) {
          noteLibrarySave(previousUid, false);
        }

        const next = loadOrAdoptOwnerVaultData(
          vaultId,
          legacyUid,
          previousUid,
          dataRef.current,
        );
        activeAccountRef.current = vaultId;
        // A missing vault must not be created from the empty stand-in of an unreadable cache.
        preserveUnreadable.current = libraryUnreadable(vaultId) || (localUnreadable && !hasAccountData(vaultId));
        writeActiveAccountId(vaultId);
        dataRef.current = next;
        setData(next);
        return next;
      },
      onRemote: (fold) => setData((d) => fold(d)),
    });
    cloudRef.current = engine;
    return engine;
  };

  useEffect(() => {
    if (syncFlag()) void bootCloud();
  }, []);

  const enableSync = async () => {
    setSyncFlag(true);
    const engine = await bootCloud();
    await engine.signIn();
  };

  const switchSyncAccount = async () => {
    setSyncFlag(true);
    const engine = await bootCloud();
    await engine.switchAccount();
  };

  const disableSync = async () => {
    setSyncFlag(false);
    setSyncStatus({ state: 'off' });
    await cloudRef.current?.signOut();
  };

  useEffect(() => {
    const onHash = () => {
      const raw = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
      if (raw[0] === 'flashcards' || raw[0] === 'recall') {
        navigate('/papers');
        return;
      }
      setRoute(parseHash());
    };
    window.addEventListener('hashchange', onHash);
    onHash();
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (preserveUnreadable.current) {
      setLibraryWarning(LIBRARY_UNREADABLE_WARNING);
      return;
    }
    const uid = activeAccountRef.current;
    const saved = uid ? saveAccountData(uid, data) : saveData(data);
    noteLibrarySave(uid, saved);
    cloudRef.current?.push(data);
  }, [data]);

  useEffect(() => {
    const root = document.documentElement;
    if (data.theme === 'auto') delete root.dataset.theme;
    else root.dataset.theme = data.theme;

    const meta = document.querySelector('meta[name="theme-color"]');
    if (!(meta instanceof HTMLMetaElement)) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = data.theme === 'dark' || (data.theme === 'auto' && media.matches);
      meta.content = dark ? '#121410' : '#f3efe6';
    };
    apply();
    if (data.theme !== 'auto') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [data.theme]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  const materialCache = useRef(new Map<string, StudyMaterial>());
  const materialFor = (set: StudySet): StudyMaterial => {
    const key = `${set.id}:${set.updatedAt}`;
    let material = materialCache.current.get(key);
    if (!material) {
      material = extractStudyMaterial(set.markdown);
      materialCache.current.set(key, material);
      if (materialCache.current.size > 50) {
        const first = materialCache.current.keys().next().value;
        if (first) materialCache.current.delete(first);
      }
    }
    return material;
  };

  const removeSet = (set: StudySet) => {
    const synced = syncFlag() || syncStatus.state !== 'off';
    const where = synced
      ? 'This also removes it from synced devices.'
      : 'Sync is off, so this only removes it from this browser.';
    if (!window.confirm(`Remove “${set.title}” and its progress? ${where}`)) return;
    void deletePdf(set.id);
    setData((d) => deleteSet(d, set.id, nextDataTimestamp(d)));
    if (route.view === 'set' && route.setId === set.id) navigate('/papers');
  };

  const readPdf = async (pdf: ArrayBuffer, title: string, onStatus: ImportStatus, source?: URL): Promise<PaperDraft> => {
    const { pdfToMarkdown, publicArchivePdfUrl } = await import('./lib/pdf-import');
    const conversion = await pdfToMarkdown(pdf, {
      fallbackTitle: title,
      pdfUrl: source && publicArchivePdfUrl(source),
      onProgress: ({ page, pages, sections }) =>
        onStatus(`Reading page ${page} of ${pages}…`, { sections }),
    });
    return { ...conversion, fullText: conversion.hasText, pdf };
  };

  const importPdf = async (file: File, onStatus: ImportStatus): Promise<PaperDraft> => {
    onStatus('Opening the PDF…');
    return readPdf(await file.arrayBuffer(), file.name, onStatus);
  };

  const lookupPaper = async (source: PaperId | URL, onStatus: ImportStatus): Promise<PaperDraft> => {
    const { lookupPaper: lookup } = await import('./lib/europepmc');
    if (source instanceof URL) {
      onStatus('Opening the paper link…');
      const { resolvePaperLink } = await import('./lib/paper-link');
      const linked = await resolvePaperLink(source);
      if (linked.pdf) {
        const filename = decodeURIComponent(linked.url.pathname).split('/').filter(Boolean).pop();
        return readPdf(linked.pdf, filename || 'Linked paper', onStatus, linked.url);
      }
      if (!linked.id) {
        throw new Error('This link did not return a PDF the browser can read. Download the PDF and drop it here, or paste the paper’s DOI or PubMed link.');
      }
      source = linked.id;
    }
    onStatus(`Looking up ${describePaperId(source)}…`);
    return lookup(source);
  };

  /** Review: resolve a whole reference list, one paper at a time. */
  const lookupPapers = async (found: PaperId[], onStatus: ImportStatus, signal?: AbortSignal): Promise<BulkOutcome> => {
    const ids = found.slice(0, MAX_BULK_LOOKUPS);
    const { lookupPaper: lookup } = await import('./lib/europepmc');
    const drafts: PaperDraft[] = [];
    const failures: BulkOutcome['failures'] = [];
    const seen = new Set(data.sets.filter((s) => isPaperSet(s.id)).map((s) => paperIdentity(paperFrontMatter(s.markdown))));
    const stopped = { label: 'Stopped', message: 'The rest of the list was not fetched.' };

    for (const [index, id] of ids.entries()) {
      if (signal?.aborted) {
        failures.push(stopped);
        break;
      }
      if (index > 0) {
        try {
          await delay(BULK_LOOKUP_GAP_MS, signal);
        } catch (error) {
          if ((error as Error)?.name === 'AbortError') {
            failures.push(stopped);
            break;
          }
          throw error;
        }
      }
      onStatus(`Fetching ${index + 1} of ${ids.length}: ${describePaperId(id)}…`);
      try {
        const result = await lookup(id, signal);
        const identity = paperIdentity(result.meta);
        if (seen.has(identity)) continue;
        seen.add(identity);
        drafts.push(result);
      } catch (error) {
        if (signal?.aborted || (error as Error)?.name === 'AbortError') {
          failures.push(stopped);
          break;
        }
        const err = error as { message?: string; hint?: string };
        const message = [err?.message || 'Lookup failed.', err?.hint].filter(Boolean).join(' ');
        failures.push({ label: describePaperId(id), message });
      }
    }
    if (found.length > ids.length && !signal?.aborted) {
      failures.push({
        label: `${found.length - ids.length} more identifiers`,
        message: `Only the first ${MAX_BULK_LOOKUPS} were fetched.`,
      });
    }
    return { drafts, failures };
  };

  const readReferenceFile = async (file: File): Promise<string> => {
    const { readReferenceFile: read } = await import('./lib/reference-file');
    return read(file);
  };

  const savePaper = (draft: PaperDraft) => {
    const created = createPaperSet(
      draft.meta.title,
      draft.markdown,
      nextDataTimestamp(dataRef.current),
    );
    if (draft.pdf) {
      setPdfSession({ id: created.id, status: 'ready', bytes: draft.pdf });
      void storePdf(created.id, draft.pdf);
    }
    setData((d) => upsertSet(d, created));
    navigate(`/set/${created.id}/explain`);
  };

  /**
   * Re-fetch a saved paper from its own identifier and keep the better result.
   * A paper saved before an extraction improvement — or before its full text
   * was reachable — stays as it was imported, so the fix has to be applied to
   * the library, not only to the next import.
   */
  const refreshPaper = async (set: StudySet): Promise<string> => {
    const front = paperFrontMatter(set.markdown);
    const identifier = front.pmcid ?? front.pmid ?? front.doi;
    if (!identifier) return 'This paper has no identifier to re-fetch it by.';
    const id = parsePaperId(identifier);
    if (!id) return 'This paper has no identifier to re-fetch it by.';

    const token = pdfToken.current;
    if (attachingToken.current === token) return 'A PDF is being attached. Try refreshing again when it opens.';
    const currentPaper = () => {
      const route = parseHash();
      return pdfToken.current === token && route.view === 'set' && route.setId === set.id &&
        dataRef.current.sets.some((paper) => paper.id === set.id);
    };
    const wasAbstractOnly = /PubMed abstract/i.test(front.source ?? '');
    try {
      const { lookupPaper: lookup } = await import('./lib/europepmc');
      const result = await lookup(id);
      // Fill a missing original without replacing a local attachment. A newer
      // attachment or navigation owns its reader session as soon as it starts.
      const newPdf = result.pdf && !(pdfSession.id === set.id && pdfSession.bytes) && !(await getPdf(set.id))
        ? result.pdf : null;
      if (!currentPaper()) return 'The paper changed during refresh.';
      if (newPdf) {
        pdfToken.current += 1;
        setPdfSession({ id: set.id, bytes: newPdf, status: 'ready' });
        void storePdf(set.id, newPdf);
      }
      if (wasAbstractOnly === false && !result.fullText) {
        return 'The source only offered the abstract this time, so the saved copy was kept.';
      }
      // Merge inside the updater against the live copy, so notes written while
      // the request was in flight survive the refresh.
      setData((d) => {
        const current = d.sets.find((candidate) => candidate.id === set.id);
        if (!current) return d;
        const merged = applyPaperRefresh(current.markdown, result.markdown);
        if (merged.trim() === current.markdown.trim()) return d;
        return upsertSet(d, { ...current, markdown: merged, updatedAt: nextDataTimestamp(d) });
      });
      if (wasAbstractOnly && result.fullText) return `Full text found. ${result.openAccessNote}`;
      return 'Re-fetched from the source.';
    } catch (error) {
      return (error as Error)?.message ?? 'That re-fetch failed.';
    }
  };

  const savePapers = (drafts: PaperDraft[]) => {
    if (drafts.length === 0) return;
    setData((d) => drafts.reduce((acc, draft) => {
      const created = createPaperSet(draft.meta.title, draft.markdown, nextDataTimestamp(acc));
      if (draft.pdf) void storePdf(created.id, draft.pdf);
      return upsertSet(acc, created);
    }, d));
    setNotice(`Added ${drafts.length} paper${drafts.length === 1 ? '' : 's'}.`);
  };

  const exportSet = (set: StudySet) => {
    const blob = new Blob([exportSetJson(set)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${set.title.replace(/[^\w\d-]+/g, '-').replace(/^-+|-+$/g, '') || 'research-paper'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const answerFor = (setId: string) => (cardId: string, correct: boolean) => {
    setData((d) => withProgress(
      d,
      setId,
      recordAnswer(getProgress(d, setId), cardId, correct, nextDataTimestamp(d)),
    ));
  };

  const starFor = (setId: string) => (cardId: string) => {
    setData((d) => withProgress(
      d,
      setId,
      toggleStar(getProgress(d, setId), cardId, nextDataTimestamp(d)),
    ));
  };

  const bestTimeFor = (setId: string) => (ms: number) => {
    setData((d) => withProgress(
      d,
      setId,
      recordBestMatch(getProgress(d, setId), ms, nextDataTimestamp(d)),
    ));
  };

  const saveMarkdown = (set: StudySet) => (markdown: string) => {
    setData((d) => {
      const current = d.sets.find((candidate) => candidate.id === set.id) ?? set;
      return upsertSet(d, { ...current, markdown, updatedAt: nextDataTimestamp(d) });
    });
  };

  const appendNote = (set: StudySet) => (note: string) => {
    // Append inside the updater against the live copy, so a note written while
    // a re-fetch is in flight cannot clobber the refreshed content.
    setData((d) => {
      const current = d.sets.find((candidate) => candidate.id === set.id) ?? set;
      const markdown = appendPaperNote(current.markdown, note);
      return upsertSet(d, { ...current, markdown, updatedAt: nextDataTimestamp(d) });
    });
    setNotice('Note added. Your study material has been refreshed.');
  };

  const cycleTheme = () => {
    const order: Theme[] = ['auto', 'light', 'dark'];
    setData((d) => ({ ...d, theme: order[(order.indexOf(d.theme) + 1) % order.length] }));
  };

  const paperData: AppData = {
    ...data,
    sets: data.sets.filter((set) => isPaperSet(set.id)),
  };

  const activeSet = route.view === 'set'
    ? paperData.sets.find((s) => s.id === route.setId)
    : undefined;

  useEffect(() => {
    document.title = activeSet?.title ? `${activeSet.title} - Research` : baseTitle.current;
  }, [activeSet?.title]);

  useEffect(() => {
    if (route.view === 'set' && !activeSet) navigate('/papers');
  }, [route, activeSet]);

  const activeFront = activeSet && paperFrontMatter(activeSet.markdown);
  const activePdfKey = activeSet
    ? `${activeSet.id}\n${activeFront?.pmcid ?? ''}\n${activeFront?.pdfurl ?? ''}`
    : '';

  useEffect(() => {
    if (!activeSet) return;
    const setId = activeSet.id;
    const token = ++pdfToken.current;
    if (pdfSession.id === setId && pdfSession.bytes) {
      return () => { pdfToken.current += 1; };
    }
    const pmcid = activeFront?.pmcid;
    const controller = new AbortController();
    const keepExisting = (fallback: 'missing' | 'error') => {
      setPdfSession((prev) => (prev.id === setId && prev.bytes ? prev : { id: setId, status: fallback, bytes: null }));
    };
    void (async () => {
      const local = await getPdf(setId);
      if (pdfToken.current !== token) return;
      if (local) {
        setPdfSession({ id: setId, status: 'ready', bytes: local });
        return;
      }
      if (!pmcid && !activeFront?.pdfurl) {
        keepExisting('missing');
        return;
      }
      setPdfSession((prev) => (prev.id === setId && prev.bytes ? prev : { id: setId, status: 'checking', bytes: null }));
      try {
        const { fetchOpenAccessPdf } = await import('./lib/europepmc');
        const remote = await fetchOpenAccessPdf(pmcid, controller.signal, activeFront?.pdfurl);
        if (pdfToken.current !== token) return;
        if (!remote) {
          keepExisting('missing');
          return;
        }
        await storePdf(setId, remote);
        if (pdfToken.current !== token) return;
        setPdfSession({ id: setId, status: 'ready', bytes: remote });
      } catch (error) {
        if (pdfToken.current !== token) return;
        if ((error as Error)?.name === 'AbortError') return;
        keepExisting('error');
      }
    })();
    return () => {
      pdfToken.current += 1;
      controller.abort();
    };
    // pmcid is part of activePdfKey. pdfNonce retries a failed download.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePdfKey, pdfNonce]);

  const attachPdf = async (file: File) => {
    if (!activeSet) return;
    const token = ++pdfToken.current;
    attachingToken.current = token;
    try {
      const bytes = await file.arrayBuffer();
      const { pdfToMarkdown } = await import('./lib/pdf-import');
      const front = paperFrontMatter(activeSet.markdown);
      const conversion = await pdfToMarkdown(bytes, {
        fallbackTitle: file.name,
        knownPaper: {
          title: activeSet.title, journal: front.journal, year: front.year,
          pmid: front.pmid, pmcid: front.pmcid, doi: front.doi, license: front.license,
          authors: front.authors?.split(/,\s*/), keywords: front.keywords?.split(/,\s*/),
        },
      });
      if (pdfToken.current !== token) return;
      setPdfSession({ id: activeSet.id, status: 'ready', bytes });
      void storePdf(activeSet.id, bytes);
      // Keep published structured text when it is already present. A searchable
      // attachment can supply the body for an abstract or an earlier PDF import.
      if (conversion.hasText && /abstract|PDF import|open access PDF/i.test(front.source ?? '')) {
        setData((d) => {
          const current = d.sets.find((item) => item.id === activeSet.id);
          if (!current) return d;
          const markdown = applyPaperRefresh(current.markdown, conversion.markdown);
          return upsertSet(d, { ...current, markdown, updatedAt: nextDataTimestamp(d) });
        });
      }
    } catch (error) {
      if (pdfToken.current !== token) return;
      setNotice((error as Error)?.message || 'This PDF could not be opened.');
      setPdfNonce((n) => n + 1);
    } finally {
      if (attachingToken.current === token) attachingToken.current = null;
    }
  };

  const pdfBytes = activeSet && pdfSession.id === activeSet.id ? pdfSession.bytes : null;
  const pdfStatus = activeSet && pdfSession.id === activeSet.id ? pdfSession.status : 'loading';

  const themeIcon = data.theme === 'light' ? <Sun size={16} aria-hidden /> : data.theme === 'dark' ? <Moon size={16} aria-hidden /> : <Monitor size={16} aria-hidden />;

  const page = (
    <div className={`app-shell${route.view === 'set' ? ' app-shell-reader' : ''}`}>
      <header className="app-header">
        <div className="header-inner">
          <button type="button" className="brand" onClick={() => navigate('/papers')}>
            <span className="brand-badge">
              <GraduationCap size={18} aria-hidden />
            </span>
            Research
          </button>
          <nav className="header-nav" aria-label="Sections">
            <button
              type="button"
              className={`header-tab header-tab-papers ${route.view === 'review' ? 'header-tab-active' : ''}`}
              aria-current={route.view === 'review' ? 'page' : undefined}
              onClick={() => navigate('/papers')}
            >
              Papers
            </button>
          </nav>
          <div className="header-actions">
            <SyncMenu
              status={syncStatus}
              onEnable={() => void enableSync()}
              onSignOut={() => void disableSync()}
              onSwitchAccount={() => void switchSyncAccount()}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={cycleTheme}
              title={`Theme: ${data.theme}`}
              aria-label={`Theme: ${data.theme}. Click to change.`}
            >
              {themeIcon} {data.theme === 'auto' ? 'Auto' : data.theme === 'light' ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">
        {libraryWarning && (
          <div className="notice notice-persist" role="alert">
            <span>{libraryWarning}</span>
            <button type="button" className="link-btn" onClick={() => setLibraryWarning(null)} aria-label="Dismiss library warning">
              Dismiss
            </button>
          </div>
        )}
        {pdfWarning && (
          <div className="notice notice-persist" role="alert">
            <span>{PDF_SAVE_WARNING}</span>
            <button type="button" className="link-btn" onClick={() => setPdfWarning(false)} aria-label="Dismiss PDF save warning">
              Dismiss
            </button>
          </div>
        )}
        {notice && (
          <div className="notice fade-in" role="status">
            {notice}
          </div>
        )}
        {route.view === 'set' && activeSet ? (
          <SetShell
            key={activeSet.id}
            set={activeSet}
            material={materialFor(activeSet)}
            progress={getProgress(data, activeSet.id)}
            mode={route.mode}
            onNavigate={(mode) => navigate(`/set/${activeSet.id}/${mode}`)}
            onBack={() => navigate('/papers')}
            backLabel="Papers"
            onAnswer={answerFor(activeSet.id)}
            onToggleStar={starFor(activeSet.id)}
            onBestTime={bestTimeFor(activeSet.id)}
            onSaveMarkdown={saveMarkdown(activeSet)}
            onAddNote={appendNote(activeSet)}
            onDelete={() => removeSet(activeSet)}
            onExport={() => exportSet(activeSet)}
            onRefresh={refreshPaper}
            pdfBytes={pdfBytes}
            pdfStatus={pdfStatus}
            onAttachPdf={(file) => void attachPdf(file)}
            onRetryPdf={() => setPdfNonce((n) => n + 1)}
          />
        ) : (
          <ReviewView
            data={paperData}
            materialFor={materialFor}
            onLookup={lookupPaper}
            onLookupMany={lookupPapers}
            onImportPdf={importPdf}
            onReadReferenceFile={readReferenceFile}
            onSave={savePaper}
            onSaveMany={savePapers}
            onOpen={(set) => navigate(`/set/${set.id}/explain`)}
            onDelete={removeSet}
            onExport={exportSet}
            autoOpen={route.view === 'review' ? route.open : undefined}
            onAutoOpened={() => window.location.replace('#/papers')}
          />
        )}
      </main>

      <footer className="app-footer">
        Papers stay on this device. Turn on Sync only if you want them on your other devices.
        {' · '}
        <a href={`${import.meta.env.BASE_URL}documentation/`}>Docs</a>
      </footer>
      <FigureLightbox />
    </div>
  );
  return <ReaderConnectionProvider account={credentialStore}>{page}</ReaderConnectionProvider>;
}
