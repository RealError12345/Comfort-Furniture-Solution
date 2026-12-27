import { StaffMember, UserRole } from '../types';

/**
 * Frontend Authentication, Role-Permission & Supabase Readiness Contract
 * ----------------------------------------------------------------------
 * SECURITY BOUNDARY:
 * - This client-side prototype does NOT store plain-text passwords in localStorage
 *   or inside StaffMember / database tables.
 * - Prototype password checks run strictly against ephemeral in-memory SHA-256
 *   digests created in the current browser session (lost on page reload).
 * - Production authentication, session JWTs, RLS enforcement, and Admin password
 *   resets must run in Supabase Auth + PostgreSQL RLS + Edge Functions using
 *   server-only secrets (NEVER embed service-role keys in frontend code).
 */

export type SystemPermission =
  | 'create_staff_account'
  | 'reset_staff_password'
  | 'assign_staff_showroom'
  | 'toggle_staff_status'
  | 'change_staff_role'
  | 'void_or_delete_invoice'
  | 'delete_draft_invoice'
  | 'change_own_password'
  | 'self_reset_password'
  | 'access_all_showrooms'
  | 'access_assigned_showroom'
  | 'manage_production_status'
  | 'view_financials'
  | 'edit_invoices'
  | 'manage_deliveries'
  | 'is_demo_sandbox';

const ROLE_PERMISSIONS: Record<UserRole, Record<SystemPermission, boolean>> = {
  admin: {
    create_staff_account: true,
    reset_staff_password: true,
    assign_staff_showroom: true,
    toggle_staff_status: true,
    change_staff_role: true,
    void_or_delete_invoice: true,
    delete_draft_invoice: true,
    change_own_password: false, // Admin resets passwords through Edge Function admin flow
    self_reset_password: false,
    access_all_showrooms: true,
    access_assigned_showroom: true,
    manage_production_status: true,
    view_financials: true,
    edit_invoices: true,
    manage_deliveries: true,
    is_demo_sandbox: false,
  },
  staff: {
    create_staff_account: false,
    reset_staff_password: false,
    assign_staff_showroom: false,
    toggle_staff_status: false,
    change_staff_role: false,
    void_or_delete_invoice: false,
    delete_draft_invoice: true,
    change_own_password: false, // Staff CANNOT change or reset their own password
    self_reset_password: false,
    access_all_showrooms: false,
    access_assigned_showroom: true,
    manage_production_status: false,
    view_financials: true,
    edit_invoices: true,
    manage_deliveries: true,
    is_demo_sandbox: false,
  },
  factory_manager: {
    create_staff_account: false,
    reset_staff_password: false,
    assign_staff_showroom: false,
    toggle_staff_status: false,
    change_staff_role: false,
    void_or_delete_invoice: false,
    delete_draft_invoice: false,
    change_own_password: false,
    self_reset_password: false,
    access_all_showrooms: true,
    access_assigned_showroom: false,
    manage_production_status: true,
    view_financials: false, // Critical: zero financial data exposed
    edit_invoices: false,
    manage_deliveries: false,
    is_demo_sandbox: false,
  },
  demo: {
    create_staff_account: false,
    reset_staff_password: false,
    assign_staff_showroom: false,
    toggle_staff_status: false,
    change_staff_role: false,
    void_or_delete_invoice: false,
    delete_draft_invoice: true,
    change_own_password: false,
    self_reset_password: false,
    access_all_showrooms: false,
    access_assigned_showroom: true,
    manage_production_status: false,
    view_financials: true, // Isolated sandbox only
    edit_invoices: true,
    manage_deliveries: true,
    is_demo_sandbox: true,
  },
};

export function canPerformPermission(role: UserRole, permission: SystemPermission): boolean {
  return Boolean(ROLE_PERMISSIONS[role]?.[permission]);
}

export interface EphemeralCredentialDigest {
  salt: string;
  hashHex: string;
}

/**
 * Generates a cryptographically random salt + SHA-256 digest in memory only.
 * Never persisted to localStorage or serialized into StaffMember records.
 */
export async function createEphemeralCredentialDigest(
  plainPassword: string
): Promise<EphemeralCredentialDigest> {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const salt = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const hashHex = await sha256Hex(`${salt}:${plainPassword}`);
  return { salt, hashHex };
}

export async function verifyEphemeralCredentialDigest(
  plainPassword: string,
  digest: EphemeralCredentialDigest
): Promise<boolean> {
  const candidate = await sha256Hex(`${digest.salt}:${plainPassword}`);
  return candidate === digest.hashHex;
}

async function sha256Hex(value: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const encoded = new TextEncoder().encode(value);
    const buffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback for non-WebCrypto environments (only used for ephemeral in-memory demo check)
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Resolves a username or login email to the matching StaffMember account.
 * In production Supabase Auth, username login resolves via a narrow RPC
 * (`resolve_staff_login_email(p_identifier)`) returning only the auth email
 * before calling `supabase.auth.signInWithPassword({ email, password })`.
 */
export function resolveLoginIdentifier(
  identifier: string,
  accounts: StaffMember[]
): StaffMember | undefined {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return undefined;

  return accounts.find((acc) => {
    const emailMatch = acc.email.trim().toLowerCase() === normalized;
    const usernameMatch = acc.username ? acc.username.trim().toLowerCase() === normalized : false;
    return emailMatch || usernameMatch;
  });
}

export function generateTemporaryPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const arr = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i += 1) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

/**
 * Production Supabase Architecture & Edge Function Contracts
 * Used as the direct integration blueprint once Supabase is provisioned.
 */
export interface SupabaseStaffProfileContract {
  id: string; // uuid references auth.users(id)
  full_name: string;
  username: string;
  login_email: string;
  role: UserRole;
  role_title: string;
  showroom_id: string | null; // null only for Central Admin; required single showroom UUID for Staff
  status: 'Active' | 'Inactive';
  created_at: string;
  last_login_at: string | null;
  password_updated_at: string | null;
}

export const SUPABASE_PRODUCTION_CONTRACT = {
  tables: {
    staffProfiles: 'public.staff_profiles (no password columns; auth stored solely in auth.users)',
    showrooms: 'public.showrooms',
    invoices: 'public.invoices (RLS scoped by auth.uid() -> staff_profiles.showroom_id unless role = admin)',
    auditLog: 'public.activity_audit_log (records admin password resets without secrets)',
  },
  edgeFunctions: {
    createStaff: 'POST /functions/v1/admin-create-staff (requires Admin JWT; uses server-side service role)',
    resetPassword: 'POST /functions/v1/admin-reset-password (requires Admin JWT; rotates auth.users password & writes audit log)',
  },
  rlsGuarantees: [
    'Staff cannot INSERT/UPDATE/DELETE rows in public.staff_profiles.',
    'Staff cannot read or mutate invoices outside their assigned showroom_id.',
    'Staff cannot void or delete invoices; only Admin JWT role passes delete/void policies.',
    'Self-service password reset/update routes are disabled for Staff accounts.',
  ],
} as const;
