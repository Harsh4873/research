import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { once } from 'node:events';
import { get } from 'node:http';
import { createReaderServer } from '../public/tamu-reader.mjs';

const origin = 'https://harsh.bet';
const pairingCode = 'test-pairing-code';
const apiKey = 'test-university-key';
const opus = 'protected.Student-Opus-5';
let server, base, fetchService;

function request(path, init = {}) {
  return fetch(base + path, {
    ...init,
    headers: { Origin: origin, Authorization: 'Bearer ' + pairingCode, ...init.headers },
  });
}
function ask(body) {
  return request('/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
function loadModels() {
  fetchService.mockResolvedValueOnce(Response.json({ data: [{ id: 'chat' }, { id: opus }, { id: 'embedding' }] }));
  return request('/models');
}

beforeEach(async () => {
  fetchService = vi.fn();
  server = createReaderServer({ apiKey, pairingCode, fetchService });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
afterEach(async () => {
  const stopped = new Promise(resolve => server.close(resolve));
  server.closeAllConnections();
  await stopped;
});

describe('personal TAMU bridge', () => {
  it('allows paired, source-grounded tasks for models returned by the account', async () => {
    expect(await (await loadModels()).json()).toEqual({ models: ['chat', opus], preferredModel: opus });
    const passages = [{ label: 'Results, p. 3', text: 'Patience increased by 10%.' }];
    for (const mode of ['ask', 'translate', 'explain']) {
      fetchService.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Answer [p. 3].' } }] }));
      const response = await ask({ model: opus, mode, question: 'By how much?', passages, apiKey: 'ignored', url: 'https://example.org' });
      expect(await response.json()).toEqual({ answer: 'Answer [p. 3].' });
      const [url, options] = fetchService.mock.lastCall;
      expect(url).toBe('https://chat-api.tamu.ai/openai/chat/completions');
      expect(options.headers.Authorization).toBe('Bearer ' + apiKey);
      expect(options.redirect).toBe('error');
      const payload = JSON.parse(options.body);
      expect(payload.model).toBe(opus);
      expect(payload.messages[0].content).toMatch(/source passages/);
      expect(JSON.parse(payload.messages[1].content)).toEqual({ passages, ...(mode === 'ask' && { question: 'By how much?' }) });
    }
  });

  it('requires a matching origin, loopback host and pairing code', async () => {
    const headers = { 'Access-Control-Request-Method': 'GET' };
    const preflight = await request('/models', { method: 'OPTIONS', headers });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-private-network')).toBe('true');
    const otherSite = await request('/models', { method: 'OPTIONS', headers: { ...headers, Origin: 'https://example.org' } });
    expect(otherSite.status).toBe(403);
    expect(otherSite.headers.get('access-control-allow-origin')).toBeNull();
    // Native http.request allows Host to be set explicitly across Node releases.
    const [foreignHost] = await once(get(base + '/models', { headers: { Origin: origin, Host: 'example.org' } }), 'response');
    expect(foreignHost.statusCode).toBe(403);
    foreignHost.resume();
    expect((await request('/models', { headers: { Authorization: 'Bearer incorrect' } })).status).toBe(401);
    expect(fetchService).not.toHaveBeenCalled();
  });

  it('rejects unsupported models, oversized paper text, and empty questions before inference', async () => {
    await loadModels();
    const task = { mode: 'ask', question: 'What?', model: opus, passages: [{ label: 'A', text: 'B' }] };
    expect((await ask({ ...task, model: 'unlisted' })).status).toBe(400);
    expect((await ask({ ...task, question: '' })).status).toBe(400);
    expect((await ask({ ...task, passages: [{ label: 'A', text: 'x'.repeat(60001) }] })).status).toBe(413);
    expect((await ask({ ...task, passages: [{ label: 'A', text: 'x'.repeat(500000) }] })).status).toBe(413);
    expect(fetchService).toHaveBeenCalledTimes(1);
  });

  it('reports university errors without relaying credentials or raw upstream messages', async () => {
    fetchService.mockResolvedValueOnce(new Response('private upstream text', { status: 401 }));
    const failed = await request('/models');
    expect(failed.status).toBe(502);
    const { error } = await failed.json();
    expect(error).toMatch(/TAMU rejected/);
    expect(error).not.toContain('private upstream text');
    expect(error).not.toContain(apiKey);
  });
});
