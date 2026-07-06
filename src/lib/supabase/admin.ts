import { createClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client for trusted server-side writes that must
 * bypass RLS — e.g. posting messages as the facilitator AI (no auth user).
 * NEVER import this into client components.
 */
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
