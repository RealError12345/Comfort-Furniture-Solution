// Pre-launch checks against your REAL Supabase project, using only the public anon key.
// Run:  node scripts/live-check.mjs            (reads .env.local)
// Optional: ADMIN_EMAIL=... ADMIN_PASSWORD=... STAFF_EMAIL=... STAFF_PASSWORD=... for signed-in checks.
// Nothing here writes data except one harmless sign-up probe that is expected to be REJECTED.
import fs from 'node:fs';

const env = Object.fromEntries(
  fs.readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')])
);
const URL_ = env.VITE_SUPABASE_URL, KEY = env.VITE_SUPABASE_ANON_KEY;
if (!URL_ || !KEY) { console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in .env.local'); process.exit(2); }

const TABLES = ['activity_logs','admin_notifications','bed_order_forms','company_settings','customers','invoice_items','invoice_payments','invoice_revisions','invoices','payment_reversal_requests','product_templates','service_charge_payments','service_charges','showroom_sequences','showrooms','sofa_order_forms','staff_profiles','warranties','warranty_complaint_logs','warranty_complaints'];
const BUCKETS = ['order-media', 'warranty-photos'];
const FUNCS = ['admin-create-staff', 'admin-reset-password'];
let fail = 0;
const ok = (m) => console.log('  PASS ', m);
const bad = (m) => { fail++; console.log('  FAIL ', m); };
const H = (tok) => ({ apikey: KEY, Authorization: `Bearer ${tok || KEY}`, 'Content-Type': 'application/json' });

console.log('\n1. Auth settings');
const s = await (await fetch(`${URL_}/auth/v1/settings`, { headers: H() })).json();
s.disable_signup ? ok('public sign-ups are disabled') : bad('public sign-ups are ENABLED — turn off in Auth → Sign In / Providers');
const su = await fetch(`${URL_}/auth/v1/signup`, { method: 'POST', headers: H(), body: JSON.stringify({ email: `probe-${Date.now()}@example.com`, password: 'Probe-pass-12345' }) });
su.status >= 400 ? ok(`sign-up attempt rejected (${su.status})`) : bad('anonymous sign-up SUCCEEDED — delete that probe user in Auth → Users');

console.log('\n2. Anonymous (not logged in) cannot read business tables');
for (const t of TABLES) {
  const r = await fetch(`${URL_}/rest/v1/${t}?select=*&limit=1`, { headers: H() });
  const body = await r.json().catch(() => null);
  const leaked = r.ok && Array.isArray(body) && body.length > 0;
  leaked ? bad(`${t}: anonymous can READ rows`) : ok(`${t}: no data for anon (${r.status})`);
}
console.log('\n3. Anonymous cannot write');
const w = await fetch(`${URL_}/rest/v1/customers`, { method: 'POST', headers: H(), body: JSON.stringify({}) });
w.status === 401 || w.status === 403 || w.status === 400 || w.status === 404 ? ok(`insert into customers blocked (${w.status})`) : bad(`insert into customers returned ${w.status}`);

console.log('\n4. Storage buckets are private');
for (const b of BUCKETS) {
  const l = await fetch(`${URL_}/storage/v1/object/list/${b}`, { method: 'POST', headers: H(), body: JSON.stringify({ prefix: '', limit: 1 }) });
  const j = await l.json().catch(() => null);
  Array.isArray(j) && j.length ? bad(`${b}: anon can list files`) : ok(`${b}: anon cannot list files (${l.status})`);
}

console.log('\n5. Edge functions reject non-admins');
for (const f of FUNCS) {
  const r = await fetch(`${URL_}/functions/v1/${f}`, { method: 'POST', headers: H(), body: '{}' });
  r.status === 404 ? bad(`${f}: NOT DEPLOYED`) : [401, 403].includes(r.status) ? ok(`${f}: anon rejected (${r.status})`) : bad(`${f}: anon got ${r.status}`);
}

async function login(email, password) {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: 'POST', headers: H(), body: JSON.stringify({ email, password }) });
  return r.ok ? (await r.json()).access_token : null;
}
if (process.env.STAFF_EMAIL) {
  console.log('\n6. Staff user is limited to their own showroom');
  const tok = await login(process.env.STAFF_EMAIL, process.env.STAFF_PASSWORD);
  if (!tok) bad('staff login failed'); else {
    const sh = await (await fetch(`${URL_}/rest/v1/showrooms?select=code`, { headers: H(tok) })).json();
    Array.isArray(sh) && sh.length <= 1 ? ok(`staff sees ${sh.length} showroom(s)`) : bad(`staff sees ${sh.length} showrooms — RLS not scoping`);
    const f = await fetch(`${URL_}/functions/v1/admin-create-staff`, { method: 'POST', headers: H(tok), body: '{}' });
    f.status === 403 ? ok('staff blocked from admin-create-staff (403)') : bad(`staff got ${f.status} from admin-create-staff`);
  }
}
if (process.env.ADMIN_EMAIL) {
  console.log('\n7. Admin can sign in and see all showrooms');
  const tok = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  if (!tok) bad('admin login failed'); else {
    const sh = await (await fetch(`${URL_}/rest/v1/showrooms?select=code,status`, { headers: H(tok) })).json();
    Array.isArray(sh) && sh.length ? ok(`admin sees ${sh.length} showroom(s)`) : bad('admin sees no showrooms — add at least one Active showroom');
  }
}
console.log(fail ? `\n${fail} check(s) FAILED — fix before launch.\n` : '\nAll checks passed.\n');
process.exit(fail ? 1 : 0);
