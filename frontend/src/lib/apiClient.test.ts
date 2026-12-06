import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiExpandExploration,
  apiHealth,
  apiRecapExploration,
  apiStartExploration,
  setApiMode,
} from './apiClient';

describe('apiClient live mode contract handling', () => {
  beforeEach(() => {
    setApiMode('live');
  });

  afterEach(() => {
    setApiMode('mock');
    vi.unstubAllGlobals();
  });

  it('parses 200 GET /api/health response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              status: 'ok',
              capabilities: { zhihuSearch: true, zhihuHot: true, webSearch: false },
              timestamp: '2026-11-25T16:50:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const res = await apiHealth();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.status).toBe('ok');
      expect(res.data.capabilities.zhihuSearch).toBe(true);
    }
  });

  it('probes health without a JSON request header or cached response', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true, data: { status: 'ok' } }));
    vi.stubGlobal('fetch', fetch);

    await apiHealth();

    const options = fetch.mock.calls[0][1];
    expect(options.method).toBe('GET');
    expect(options.cache).toBe('no-store');
    expect(options.headers.has('Content-Type')).toBe(false);
  });

  it('cancels an active health request when its caller aborts', async () => {
    const controller = new AbortController();
    const fetch = vi.fn((_url: string, { signal }: RequestInit) => new Promise<Response>((_, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', fetch);

    const request = apiHealth(controller.signal);
    controller.abort();

    expect(await request).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } });
    expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true);
  });

  it('passes through FastAPI 422 INVALID_INPUT envelopes on start', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: 'INVALID_INPUT',
              message: '请输入非空的探索主题。',
              retryable: false,
            },
          }),
          { status: 422, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const res = await apiStartExploration({ topic: ' ', entry: 'search' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('INVALID_INPUT');
      expect(res.error.retryable).toBe(false);
    }
  });

  it('parses 200 no_new_knowledge expand response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              status: 'no_new_knowledge',
              nodes: [],
              edges: [],
              sources: [],
              weakSuggestions: [{ topic: '延伸主题', reason: '关联较弱' }],
              message: '这次没有找到足以扩展当前图谱的新资料。',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const res = await apiExpandExploration({
      rootTopic: 'AI 编程能否显著提效',
      rootId: 'n_root',
      targetNodeId: 'n_root',
      direction: 'lateral',
      focusHint: null,
      pathNodeIds: ['n_root'],
      existingNodes: [{ id: 'n_root', title: 'AI 编程能否显著提效', summary: '概览' }],
      existingSourceIds: [],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.status).toBe('no_new_knowledge');
      expect(res.data.weakSuggestions).toHaveLength(1);
    }
  });

  it('maps FastAPI default 404 Not Found on recap to friendly non-retryable UPSTREAM_UNAVAILABLE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const res = await apiRecapExploration({
      rootTopic: 'AI 编程能否显著提效',
      visitedNodes: [],
      visitedEdges: [],
      sources: [],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('UPSTREAM_UNAVAILABLE');
      expect(res.error.retryable).toBe(false);
      expect(res.error.message).toContain('404');
    }
  });

  it('maps AbortError to retryable TIMEOUT error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation was aborted', 'AbortError')),
    );

    const res = await apiHealth();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('TIMEOUT');
      expect(res.error.retryable).toBe(true);
    }
  });
});
