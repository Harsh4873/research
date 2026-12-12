import { afterEach, describe, expect, it, vi } from 'vitest';
import { questionContext, chatPassages, handoffPrompt, connectReader, requestAnswer } from '../src/lib/reader-chat';

describe('source context for the reader assistant', () => {
  it('includes the selected text and matching evidence before sampling other sections', () => {
    const passages = Array.from({ length: 35 }, (_, i) => ({ id: String(i), section: 'Section ' + i, text: 'Passage ' + i }));
    const selected = { id: 'selection', section: 'Selection · page 8', text: 'A selected line.' };
    const context = questionContext(passages, [passages[34], passages[33], passages[0]], selected);
    expect(context).toHaveLength(12);
    expect(new Set(context.map(p => p.text)).size).toBe(12);
    expect(context.slice(0, 3)).toEqual([selected, passages[34], passages[33]]);
    const prompt = handoffPrompt('ask', 'Which groups improved?', chatPassages(context));
    expect(prompt).toContain('[1] Selection · page 8\nA selected line.');
    expect(prompt).toContain('[2] Section 34\nPassage 34');
    expect(prompt).toContain('Which groups improved?');
  });
});

describe('direct personal TAMU connection', () => {
  const signal = new AbortController().signal;
  const key = 'test-reader-key';
  const opus = 'protected.Claude-Opus-5';
  const passages = [{ label: '[1] Results', text: 'La valeur a augmenté de 10 %.' }];
  const connection = { apiKey: key, models: [opus], model: opus };
  afterEach(() => vi.unstubAllGlobals());

  it('discovers chat models with the personal bearer key and selects the exact reported Opus 5', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: [
      { id: 'protected.Claude Opus 4.8' }, { id: 'protected.text-embedding-3' }, { id: opus }, { id: opus },
    ] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await connectReader('  ' + key + ' ', signal)).toEqual({
      apiKey: key, model: opus, models: ['protected.Claude Opus 4.8', opus],
    });
    expect(fetchMock).toHaveBeenCalledWith('https://chat-api.tamu.ai/openai/models', expect.objectContaining({
      method: 'GET', headers: { Authorization: 'Bearer ' + key }, credentials: 'omit',
      cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', body: undefined,
    }));
  });

  it('uses a model from the account if Opus is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'other-chat-model' }] })));
    expect((await connectReader(key, signal)).model).toBe('other-chat-model');
  });

  it.each(['explain', 'translate', 'ask'] as const)('sends the %s task as a grounded chat request', async mode => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: '  Answer.  ' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await requestAnswer(connection, mode, passages, '  By how much? ', signal)).toBe('Answer.');
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://chat-api.tamu.ai/openai/chat/completions');
    expect(options.headers).toEqual({ Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' });
    const payload = JSON.parse(options.body);
    expect(payload.model).toBe(opus);
    expect(payload.messages[0].content).toMatch(/source passages as evidence/);
    expect(JSON.parse(payload.messages[1].content)).toEqual({ passages, ...(mode === 'ask' && { question: 'By how much?' }) });
    expect(options.body).not.toContain(key);
  });

  it.each([[401, /rejected the API key/], [403, /denied access/], [429, /usage limit/], [500, /HTTP 500/]] as const)(
    'reports status %s without exposing upstream error details', async (status, message) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('private upstream detail', { status })));
      await expect(connectReader(key, signal)).rejects.toThrow(message);
    },
  );

  it('distinguishes browser/network errors from cancellation and malformed response data', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('invalid JSON'))
      .mockResolvedValueOnce(Response.json({ choices: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(connectReader(key, signal)).rejects.toThrow(/browser could not read TAMU/);
    await expect(connectReader(key, signal)).rejects.toThrow(/unreadable response/);
    await expect(requestAnswer(connection, 'translate', passages, '', signal)).rejects.toThrow(/empty answer/);
    await expect(connectReader(key, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
