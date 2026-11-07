/**
 * 轻量 fetch 封装:baseUrl + 可选 Bearer token + JSON/text 响应。
 * 交付包里缺失的原模块按本文件最小实现重建,行为以 generated/runtime.ts 的调用为准。
 */

export type AuthTokenGetter = () => string | null | Promise<string | null>;

export type ErrorType = 'network' | 'auth' | 'not_found' | 'server' | 'unknown';

export interface CustomFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: BodyInit | null;
  responseType?: 'json' | 'text' | 'blob';
}

export class ApiError extends Error {
  status: number;
  type: ErrorType;
  payload: unknown;

  constructor(message: string, status: number, type: ErrorType, payload: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.type = type;
    this.payload = payload;
  }
}

let baseUrl: string | null = null;
let authTokenGetter: AuthTokenGetter | null = null;

export function setBaseUrl(url: string | null): void {
  baseUrl = url;
}

export function setAuthTokenGetter(getter: AuthTokenGetter | null): void {
  authTokenGetter = getter;
}

function errorTypeFromStatus(status: number): ErrorType {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'not_found';
  if (status >= 500) return 'server';
  return 'unknown';
}

export async function customFetch<TResponse>(
  path: string,
  options: CustomFetchOptions = {},
): Promise<TResponse> {
  const token = authTokenGetter ? await authTokenGetter() : null;
  const headers = { ...(options.headers ?? {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  const url = `${(baseUrl ?? '').replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body ?? null,
    });
  } catch (cause) {
    throw new ApiError(`网络请求失败: ${path}`, 0, 'network', cause);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let payload: unknown = text;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      // 保留原始文本
    }
    throw new ApiError(`请求失败(${response.status}): ${path}`, response.status, errorTypeFromStatus(response.status), payload);
  }

  if (options.responseType === 'text') return (await response.text()) as TResponse;
  if (options.responseType === 'blob') return (await response.blob()) as TResponse;
  return (await response.json()) as TResponse;
}
