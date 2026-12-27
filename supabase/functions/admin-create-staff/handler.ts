import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  readJsonBody,
  requireActiveAdmin,
  logServerError,
  type ServiceClient,
} from '../_shared/http.ts';

const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHOWROOM_CODE_RE = /^[A-Z0-9]{2,6}$/;

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : name.trim().slice(0, 2)
  ).toUpperCase();
}

/**
 * admin-create-staff
 * 1. verify caller JWT + active Admin profile   2. validate input
 * 3. create auth.users via Admin API            4. insert staff_profiles with the same UUID
 * On profile failure the auth user is deleted so no orphan login is left behind.
 */
export async function handleCreateStaff(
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

  // ---- Validation (server-side; role is only ever the *requested new* role, never the caller's) ----
  const fullName = str(body.name).trim();
  const username = str(body.username).trim().toLowerCase();
  const email = str(body.email).trim().toLowerCase();
  const role = str(body.appRole);
  const status = str(body.status) || 'Active';
  const password = str(body.initialPassword);
  const showroomCode = str(body.showroomCode).trim().toUpperCase();
  const roleTitle =
    str(body.roleTitle).trim() ||
    (role === 'admin'
      ? 'Central Admin'
      : role === 'factory_manager'
      ? 'Factory Manager'
      : role === 'demo'
      ? 'Demo Trainee'
      : 'Sales Executive');

  const bad = (message: string, code = 'validation_error') => errorResponse(400, code, message, allowedOrigin);

  if (fullName.length < 2 || fullName.length > 100) return bad('Full name must be 2–100 characters.');
  if (!USERNAME_RE.test(username)) return bad('Username must be 3–32 characters: lowercase letters, numbers, dot, underscore or hyphen.');
  if (email.length > 254 || !EMAIL_RE.test(email)) return bad('Enter a valid login email address.');
  if (role !== 'admin' && role !== 'staff' && role !== 'factory_manager' && role !== 'demo') {
    return bad('Role must be Admin, Staff, Factory Manager, or Demo.');
  }
  if (status !== 'Active' && status !== 'Inactive') return bad('Status must be Active or Inactive.');
  if (roleTitle.length > 80) return bad('Role title is too long.');
  // 72 = bcrypt input limit used by Supabase Auth
  if (password.length < 8 || password.length > 72 || !password.trim()) return bad('Initial password must be 8–72 characters.');

  // ---- Resolve showroom UUID from the real showrooms table (never store the code) ----
  let showroomId: string | null = null;
  let resolvedShowroomCode: string | null = null;
  if (role === 'staff' || role === 'demo') {
    if (!SHOWROOM_CODE_RE.test(showroomCode)) return bad('A valid assigned showroom is required for Staff and Demo accounts.');
    const { data: showroom, error: showroomError } = await service
      .from('showrooms')
      .select('id, code, status')
      .eq('code', showroomCode)
      .maybeSingle();
    if (showroomError) {
      logServerError('admin-create-staff: showroom lookup failed', showroomError);
      return errorResponse(500, 'server_error', 'Unable to create the account right now.', allowedOrigin);
    }
    if (!showroom) return bad('The selected showroom does not exist in the database.', 'showroom_not_found');
    if (showroom.status !== 'Active') return bad('The selected showroom is inactive.', 'showroom_inactive');
    showroomId = showroom.id;
    resolvedShowroomCode = showroom.code;
  }

  // ---- Duplicate pre-checks (friendly errors; DB unique constraints remain the final guard) ----
  const [{ data: emailDup, error: e1 }, { data: userDup, error: e2 }] = await Promise.all([
    service.from('staff_profiles').select('id').eq('login_email', email).maybeSingle(),
    service.from('staff_profiles').select('id').eq('username', username).maybeSingle(),
  ]);
  if (e1 || e2) {
    logServerError('admin-create-staff: duplicate check failed', e1 || e2);
    return errorResponse(500, 'server_error', 'Unable to create the account right now.', allowedOrigin);
  }
  if (emailDup) return errorResponse(409, 'duplicate_email', 'A staff account with this login email already exists.', allowedOrigin);
  if (userDup) return errorResponse(409, 'duplicate_username', 'This username is already taken. Choose a unique username.', allowedOrigin);

  // ---- 1) Create the Auth user (service-role Admin API; never exposed to the browser) ----
  const { data: created, error: createError } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (createError || !created?.user) {
    const msg = String(createError?.message || '').toLowerCase();
    const code = (createError as { code?: string } | null)?.code;
    if (code === 'email_exists' || msg.includes('already') || msg.includes('registered')) {
      return errorResponse(409, 'duplicate_email', 'A login with this email already exists.', allowedOrigin);
    }
    if (code === 'weak_password' || msg.includes('password')) {
      return bad('The password was rejected. Use a stronger password.', 'weak_password');
    }
    logServerError('admin-create-staff: auth user creation failed', createError);
    return errorResponse(500, 'server_error', 'Unable to create the login account right now.', allowedOrigin);
  }
  const newUserId: string = created.user.id;

  // ---- 2) Insert the profile with the SAME UUID; roll back the Auth user on any failure ----
  const nowIso = new Date().toISOString();
  const { data: profile, error: insertError } = await service
    .from('staff_profiles')
    .insert({
      id: newUserId,
      full_name: fullName,
      initials: makeInitials(fullName),
      username,
      login_email: email,
      role,
      role_title: roleTitle,
      showroom_id: role === 'staff' || role === 'demo' ? showroomId : null,
      status,
      password_updated_at: nowIso,
    })
    .select('id, full_name, initials, username, login_email, role, role_title, status, created_at, password_updated_at')
    .single();

  if (insertError || !profile) {
    const { error: cleanupError } = await service.auth.admin.deleteUser(newUserId);
    if (cleanupError) {
      // Safe log: ids only, no credentials. Needs manual cleanup in Authentication → Users.
      console.error(`admin-create-staff: ROLLBACK FAILED for auth user ${newUserId}`);
    }
    const dupCode = (insertError as { code?: string } | null)?.code === '23505';
    if (dupCode) {
      return errorResponse(409, 'duplicate', 'An account with this email or username already exists.', allowedOrigin);
    }
    logServerError('admin-create-staff: profile insert failed', insertError);
    return errorResponse(500, 'server_error', 'Unable to create the staff profile. No account was created.', allowedOrigin);
  }

  return jsonResponse(
    201,
    {
      ok: true,
      profile: { ...profile, showroom_code: resolvedShowroomCode },
    },
    allowedOrigin
  );
}
