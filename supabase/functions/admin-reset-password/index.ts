import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleResetPassword } from './handler.ts';

// Service-role key is injected by Supabase into the Edge Function runtime only.
const service = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

Deno.serve((req) => handleResetPassword(req, service, Deno.env.get('ALLOWED_ORIGIN') || undefined));
