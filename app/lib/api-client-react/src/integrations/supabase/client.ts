import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type WorkspaceSupabaseClient = SupabaseClient;

export interface CreateSupabaseClientOptions {
  url: string;
  anonKey: string;
}

export function createSupabaseClient(options: CreateSupabaseClientOptions): WorkspaceSupabaseClient {
  return createClient(options.url, options.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
}
