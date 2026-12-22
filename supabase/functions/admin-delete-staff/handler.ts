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
 * admin-delete-staff
 *   1. verify the caller is an ACTIVE Admin (real JWT + database profile)
 *   2. archive_staff_for_deletion(): validates (not yourself, not the last admin) and snapshots the person
 *      so old invoices / payments keep showing "created by <name>"
 *   3. delete the Supabase Auth user  -> staff_profiles row is removed by ON DELETE CASCADE
 *   4. log_staff_deletion(): activity history entry + admin notification
 * Business history (invoices, payments, attendance ...) is never deleted.
 */
export async function handleDeleteStaff(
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
  if (!UUID_RE.test(staffId)) return errorResponse(400, 'validation_error', 'Invalid account.', allowedOrigin);

  const { data: archived, error: archiveError } = await service.rpc('archive_staff_for_deletion', {
    p_target: staffId,
    p_actor: auth.adminId,
  });
  if (archiveError) {
    const code = (archiveError as { code?: string }).code;
    // P0001 = our own friendly rule violations; P0002 = not found; 42501 = not allowed
    if (code === 'P0001' || code === 'P0002' || code === '42501') {
      return errorResponse(code === '42501' ? 403 : 400, 'cannot_delete', archiveError.message, allowedOrigin);
    }
    logServerError('admin-delete-staff: archive failed', archiveError);
    return errorResponse(500, 'server_error', 'Unable to delete the account right now.', allowedOrigin);
  }

  const { error: deleteError } = await service.auth.admin.deleteUser(staffId);
  if (deleteError) {
    logServerError('admin-delete-staff: auth deleteUser failed', deleteError);
    return errorResponse(500, 'server_error', 'The login could not be removed. Nothing was deleted; please try again.', allowedOrigin);
  }

  const { error: logError } = await service.rpc('log_staff_deletion', { p_target: staffId, p_actor: auth.adminId });
  if (logError) logServerError('admin-delete-staff: audit log failed (account IS deleted)', logError);

  return jsonResponse(200, { ok: true, name: (archived as { name?: string } | null)?.name ?? null }, allowedOrigin);
}
