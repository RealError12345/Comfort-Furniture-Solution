import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleCreateStaff } from './handler.ts';

// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase into Edge Functions.
// The service-role key lives ONLY here (server side) and is never sent to the browser.
const service = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

Deno.serve((req) => handleCreateStaff(req, service, Deno.env.get('ALLOWED_ORIGIN') || undefined));
