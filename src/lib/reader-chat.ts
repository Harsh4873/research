import type { GuidePassage } from './paper-guide';

const READER_BRIDGE = 'http://127.0.0.1:43157';

export type GuideMode = 'explain' | 'translate' | 'ask';

export interface ReaderConnection {
  code: string;
  models: string[];
  model: string;
}

export interface ChatPassage {
  label: string;
  text: string;
}

export function questionContext(
  passages: GuidePassage[],
  evidence: GuidePassage[],
  current: GuidePassage | undefined,
): GuidePassage[] {
  const context: GuidePassage[] = [];
  const include = (passage: GuidePassage | undefined) => {
    if (passage && context.length < 12 && !context.some((item) => item.text === passage.text)) {
      context.push(passage);
    }
  };
  include(current);
  evidence.forEach(include);
  // Give broad questions coverage across the paper, even without a keyword match.
  const sections = new Set<string>();
  for (const passage of passages) {
    if (sections.has(passage.section)) continue;
    sections.add(passage.section);
    include(passage);
  }
  passages.forEach(include);
  return context;
}

export function chatPassages(passages: GuidePassage[]): ChatPassage[] {
  return passages.slice(0, 12).map((passage, i) => ({
    label: `[${i + 1}] ${passage.section}`.slice(0, 180),
    text: passage.text,
  }));
}

export function handoffPrompt(mode: GuideMode, question: string, passages: ChatPassage[]): string {
  const instruction = mode === 'ask'
    ? `Answer this question using the excerpts below. Cite the excerpt numbers. If they do not answer it, say what is missing.\nQuestion: ${question.trim()}`
    : mode === 'translate'
      ? 'Translate this passage into English. Keep numbers, units, uncertainty and citations intact.'
      : 'Explain this passage in everyday English. Define technical terms and preserve the authors’ numbers and uncertainty.';
  return [instruction, ...passages.map(({ label, text }) => `${label}\n${text}`)].join('\n\n');
}

async function bridgeRequest(path: string, code: string, signal: AbortSignal, body?: object) {
  let response: Response;
  try {
    response = await fetch(`${READER_BRIDGE}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${code}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('Could not reach the connector. Run it on this device and allow the browser to connect to the local network.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The connector could not complete the request.');
  return result;
}

export async function connectReader(code: string, signal: AbortSignal): Promise<ReaderConnection> {
  const result = await bridgeRequest('models', code, signal);
  const models: string[] = Array.isArray(result.models) ? result.models.filter((m: unknown) => typeof m === 'string' && m) : [];
  if (!models.length) throw new Error('TAMU returned no models for this account.');
  return { code, models, model: models.includes(result.preferredModel) ? result.preferredModel : models[0] };
}

export async function requestAnswer(connection: ReaderConnection, mode: GuideMode, passages: ChatPassage[], question: string, signal: AbortSignal): Promise<string> {
  const result = await bridgeRequest('answer', connection.code, signal, {
    model: connection.model, mode, passages, question: mode === 'ask' ? question.trim() : undefined,
  });
  if (typeof result.answer !== 'string' || !result.answer.trim()) throw new Error('TAMU returned an empty answer. Try again.');
  return result.answer;
}
