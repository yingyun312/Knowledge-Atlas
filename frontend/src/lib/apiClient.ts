import type {
  ApiResponse,
  DiscoverResponseData,
  ExpandExplorationRequest,
  ExpandExplorationResponseData,
  HealthData,
  RecapExplorationRequest,
  RecapExplorationResponseData,
  SimulatedFault,
  StartExplorationRequest,
  StartExplorationResponseData,
} from '../types/atlas';
import {
  mockDiscover,
  mockExpandExploration,
  mockHealth,
  mockRecapExploration,
  mockStartExploration,
} from './mockBackend';

export type ApiMode = 'mock' | 'live';

const ENV_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const ENV_API_MODE: ApiMode =
  (import.meta.env.VITE_API_MODE as string | undefined) === 'live' ? 'live' : 'mock';

let currentMode: ApiMode = ENV_API_MODE;
let currentFault: SimulatedFault = 'none';

export function getApiMode(): ApiMode {
  return currentMode;
}

export function setApiMode(mode: ApiMode): void {
  currentMode = mode;
}

export function getSimulatedFault(): SimulatedFault {
  return currentFault;
}

export function setSimulatedFault(fault: SimulatedFault): void {
  currentFault = fault;
}

async function fetchJson<T>(
  path: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  const { signal } = controller;
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener('abort', abort, { once: true });

  try {
    const headers = new Headers(options.headers);
    if (options.body != null && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${ENV_API_BASE}${path}`, {
      ...options,
      headers,
      signal,
    });

    let json: Partial<ApiResponse<T>> | null = null;
    try {
      json = (await res.json()) as ApiResponse<T>;
    } catch (err) {
      if (signal.aborted) throw err;
    }

    if (res.status === 404 && (!json || json.ok !== false)) {
      return {
        ok: false,
        error: {
          code: 'UPSTREAM_UNAVAILABLE',
          message: '该后端接口暂未上线或路径未配置 (404)，可切换顶部 Mock 模式继续验证交互。',
          retryable: false,
        },
      };
    }

    if (!res.ok && (!json || json.ok !== false)) {
      return {
        ok: false,
        error: {
          code: res.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_UNAVAILABLE',
          message: `后端服务返回异常状态 (${res.status})，已有图谱已保留。`,
          retryable: true,
        },
      };
    }

    if (!json || typeof json.ok !== 'boolean') {
      return {
        ok: false,
        error: {
          code: 'UPSTREAM_UNAVAILABLE',
          message: '后端返回了非预期响应格式，已有图谱已保留。',
          retryable: true,
        },
      };
    }

    return json as ApiResponse<T>;
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return {
        ok: false,
        error: {
          code: 'TIMEOUT',
          message: '请求超时，已有图谱与内容已完整保留，请点击重试。',
          retryable: true,
        },
      };
    }
    return {
      ok: false,
      error: {
        code: 'UPSTREAM_UNAVAILABLE',
        message: '无法连接后端 API 服务（若后端尚未启动，可切换至 Mock 联调模式）。',
        retryable: true,
      },
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}

export async function apiHealth(signal?: AbortSignal): Promise<ApiResponse<HealthData>> {
  if (currentMode === 'mock') return mockHealth();
  return fetchJson<HealthData>('/api/health', { method: 'GET', cache: 'no-store', signal }, 8000);
}

export async function apiDiscover(category?: string, signal?: AbortSignal): Promise<ApiResponse<DiscoverResponseData>> {
  if (currentMode === 'mock') return mockDiscover(currentFault);
  const query = category ? `?category=${encodeURIComponent(category)}` : '';
  return fetchJson<DiscoverResponseData>(`/api/discover${query}`, { method: 'GET', signal }, 15000);
}

export async function apiStartExploration(
  req: StartExplorationRequest,
): Promise<ApiResponse<StartExplorationResponseData>> {
  if (currentMode === 'mock') return mockStartExploration(req, currentFault);
  return fetchJson<StartExplorationResponseData>(
    '/api/explorations/start',
    { method: 'POST', body: JSON.stringify(req) },
    32000,
  );
}

export async function apiExpandExploration(
  req: ExpandExplorationRequest,
): Promise<ApiResponse<ExpandExplorationResponseData>> {
  if (currentMode === 'mock') return mockExpandExploration(req, currentFault);
  return fetchJson<ExpandExplorationResponseData>(
    '/api/explorations/expand',
    { method: 'POST', body: JSON.stringify(req) },
    35000,
  );
}

export async function apiRecapExploration(
  req: RecapExplorationRequest,
): Promise<ApiResponse<RecapExplorationResponseData>> {
  if (currentMode === 'mock') return mockRecapExploration(req, currentFault);
  return fetchJson<RecapExplorationResponseData>(
    '/api/explorations/recap',
    { method: 'POST', body: JSON.stringify(req) },
    25000,
  );
}
