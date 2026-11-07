import type { FunctionRegion } from '@supabase/supabase-js';
import type { WorkspaceSupabaseClient } from './client';

export interface SupabaseFunctionInvokeOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  region?: string;
}

export async function invokeSupabaseFunction<TResponse>(
  client: WorkspaceSupabaseClient,
  functionName: string,
  options: SupabaseFunctionInvokeOptions = {},
): Promise<TResponse> {
  const { data, error } = await client.functions.invoke<TResponse>(functionName, {
    method: options.method,
    headers: options.headers,
    body: options.body as Record<string, unknown> | undefined,
    region: options.region as FunctionRegion | undefined,
  });
  if (error) throw error;
  return data as TResponse;
}
