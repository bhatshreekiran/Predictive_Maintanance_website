import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL, USE_MOCK } from './appConfig';

let client: SupabaseClient | null = null;

/**
 * Returns the singleton read-only Supabase client configured solely with the public anon key.
 * Throws if Supabase environment variables are missing outside of mock mode.
 */
export function getSupabaseClient(): SupabaseClient {
  if (client) {
    return client;
  }

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    if (USE_MOCK) {
      throw new Error('Supabase client is unavailable in mock mode.');
    }
    throw new Error(
      'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in environment configuration.',
    );
  }

  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });

  return client;
}
