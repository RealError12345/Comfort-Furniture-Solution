import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  readJsonBody,
  requireActiveAdmin,
  logServerError,
  type ServiceClient,
} from '../_shared/http.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * admin-reset-password
 * Verifies the caller is an active Admin, verifies the target profile exists, rotates the real
 * Supabase Auth password, and stamps staff_profiles.password_updated_at. The password is never
 * logged, stored, or returned.
 */
export async function handleResetPassword(
  req: Request,
  service: ServiceClient,
  allowedOrigin?: string
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders(allowedOrigin, req.headers.get('Access-Control-Request-Headers')),
    });
  }
  if (req.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Method not allowed.', allowedOrigin);

  const auth = await requireActiveAdmin(req, service);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message, allowedOrigin);

  const body = await readJsonBody(req);
  if (!body) return errorResponse(400, 'invalid_body', 'Invalid request body.', allowedOrigin);

  const staffId = typeof body.staffId === 'string' ? body.staffId : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!UUID_RE.test(staffId)) return errorResponse(400, 'validation_error', 'Invalid account.', allowedOrigin);
  if (newPassword.length < 8 || newPassword.length > 72 || !newPassword.trim()) {
    return errorResponse(400, 'validation_error', 'New password must be 8–72 characters.', allowedOrigin);
  }

  const { data: target, error: targetError } = await service
    .from('staff_profiles')
    .select('id')
    .eq('id', staffId)
    .maybeSingle();
  if (targetError) {
    logServerError('admin-reset-password: target lookup failed', targetError);
    return errorResponse(500, 'server_error', 'Unable to reset the password right now.', allowedOrigin);
  }
  if (!target) return errorResponse(404, 'not_found', 'This account is not provisioned in Supabase.', allowedOrigin);

  const { error: updateError } = await service.auth.admin.updateUserById(staffId, { password: newPassword });
  if (updateError) {
    const msg = String(updateError.message || '').toLowerCase();
    if ((updateError as { code?: string }).code === 'weak_password' || msg.includes('password')) {
      return errorResponse(400, 'weak_password', 'The password was rejected. Use a stronger password.', allowedOrigin);
    }
    logServerError('admin-reset-password: auth update failed', updateError);
    return errorResponse(500, 'server_error', 'Unable to reset the password right now.', allowedOrigin);
  }

  const stamp = new Date().toISOString();
  const { error: stampError } = await service
    .from('staff_profiles')
    .update({ password_updated_at: stamp })
    .eq('id', staffId);
  if (stampError) {
    // The password HAS changed; report success but flag that the timestamp wasn't recorded.
    logServerError('admin-reset-password: password_updated_at update failed', stampError);
    return jsonResponse(200, { ok: true, passwordUpdatedAt: null, warning: 'Password updated, but the change timestamp could not be recorded.' }, allowedOrigin);
  }

  return jsonResponse(200, { ok: true, passwordUpdatedAt: stamp }, allowedOrigin);
}
