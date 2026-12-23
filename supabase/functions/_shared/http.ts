// Shared HTTP + auth helpers for Edge Functions that must only be callable by an active Admin.
// Runs on Supabase Edge Functions (Deno). No secrets are ever returned to the caller.

// Optional: set ALLOWED_ORIGIN (e.g. https://your-app.example.com) to restrict browser origins.
// Requests are still authenticated by the caller's JWT, so '*' is safe as a default.
// ALLOWED_ORIGIN may be one origin, or a comma-separated list (e.g. your website plus the Android app's
// "https://localhost" / "capacitor://localhost"). A header can only carry one origin, so several
// entries fall back to '*', which is safe because every function also requires an Admin JWT.
function resolveOrigin(allowedOrigin?: string): string {
  const list = (allowedOrigin || '').split(',').map((o) => o.trim()).filter(Boolean);
  return list.length === 1 ? list[0] : '*';
}

export function corsHeaders(allowedOrigin?: string, requestedHeaders?: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': resolveOrigin(allowedOrigin),
    // Echo what the browser asks for so newer SDK versions' extra headers never fail preflight.
    'Access-Control-Allow-Headers':
      requestedHeaders || 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  allowedOrigin?: string
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(allowedOrigin), 'Content-Type': 'application/json' },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  allowedOrigin?: string
): Response {
  return jsonResponse(status, { ok: false, code, error: message }, allowedOrigin);
}

// Logs a database/auth error's code + message to the function logs (server side only; never
// returned to the browser, never includes request bodies or passwords).
export function logServerError(context: string, err: unknown): void {
  const e = err as { code?: string; message?: string; status?: number } | null;
  console.error(`${context}: code=${e?.code ?? 'n/a'} status=${e?.status ?? 'n/a'} message=${e?.message ?? 'n/a'}`);
}

// Minimal structural type for the service-role Supabase client (keeps handlers testable).
// deno-lint-ignore no-explicit-any
export type ServiceClient = any;

export type AdminCheck =
  | { ok: true; adminId: string }
  | { ok: false; status: number; code: string; message: string };

/**
 * Verifies the caller's real Supabase JWT and that the caller has an ACTIVE Admin profile in the
 * database. Nothing the frontend sends in the request body is trusted for authorization.
 */
export async function requireActiveAdmin(req: Request, service: ServiceClient): Promise<AdminCheck> {
  const header = req.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    return { ok: false, status: 401, code: 'unauthenticated', message: 'Sign in to continue.' };
  }

  const { data: userData, error: userError } = await service.auth.getUser(match[1]);
  const user = userData?.user;
  if (userError || !user) {
    return { ok: false, status: 401, code: 'unauthenticated', message: 'Your session is invalid or expired. Please sign in again.' };
  }

  const { data: profile, error: profileError } = await service
    .from('staff_profiles')
    .select('id, role, status')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) {
    logServerError('requireActiveAdmin: profile lookup failed', profileError);
    return { ok: false, status: 500, code: 'server_error', message: 'Unable to verify permissions right now.' };
  }
  if (!profile || profile.role !== 'admin' || profile.status !== 'Active') {
    return { ok: false, status: 403, code: 'forbidden', message: 'Only an active Central Admin can perform this action.' };
  }

  return { ok: true, adminId: user.id };
}

export async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
