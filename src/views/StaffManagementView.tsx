import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MapPin,
  Power,
  RefreshCw,
  ShieldCheck,
  Store,
  UserCheck,
  UserPlus,
  UsersRound,
  Trash2,
  CalendarCheck,
  UserX,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { TypedConfirmDialog } from '../components/TypedConfirmDialog';
import { useApp } from '../context/AppContext';
import {
  generateTemporaryPassword,
} from '../services/authContract';
import { StaffMember, UserRole } from '../types';
import {
  Avatar,
  Button,
  CodeChip,
  DetailList,
  EmptyState,
  Field,
  HeaderBar,
  IconButton,
  inputCls,
  Modal,
  Drawer,
  Notice,
  PageContainer,
  SearchInput,
  SelectField,
  StatCard,
  StatGrid,
  StatusBadge,
  Table,
  TableCard,
  TBody,
  Td,
  THead,
  Th,
} from '../components/ui';

interface HandoverCredential {
  name: string;
  username: string;
  email: string;
  appRole: UserRole;
  showroomCode: string;
  password: string;
  actionLabel: string;
}

export const StaffManagementView: React.FC = () => {
  const {
    staff,
    showrooms,
    invoices,
    sessionCredentialIds,
    createStaff,
    adminResetStaffPassword,
    assignStaffShowroom,
    toggleStaffStatus,
    deleteStaffAccount,
    authUser,
    showToast,
    setActiveSection,
  } = useApp();

  const [deleteMember, setDeleteMember] = useState<StaffMember | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [search, setSearch] = useState('');
  const [showroomFilter, setShowroomFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Create Staff Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newAppRole, setNewAppRole] = useState<UserRole>('staff');
  const [newRoleTitle, setNewRoleTitle] = useState('Sales Executive');
  const [newShowroomCode, setNewShowroomCode] = useState(showrooms[0]?.code || 'DHK');
  const [newStatus, setNewStatus] = useState<'Active' | 'Inactive'>('Active');
  const [newInitialPassword, setNewInitialPassword] = useState(() => generateTemporaryPassword(10));
  const [showCreatePwd, setShowCreatePwd] = useState(false);
  const [createError, setCreateError] = useState('');

  // Reset Password Modal State
  const [resetMember, setResetMember] = useState<StaffMember | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);
  const [resetAdminConfirmed, setResetAdminConfirmed] = useState(false);
  const [resetError, setResetError] = useState('');

  // One-Time Handover Dialog (never saved to state/localStorage; cleared on close)
  const [handoverCred, setHandoverCred] = useState<HandoverCredential | null>(null);
  const [copiedHandover, setCopiedHandover] = useState(false);

  // Showroom Assignment Modal
  const [assignMember, setAssignMember] = useState<StaffMember | null>(null);
  const [assignCode, setAssignCode] = useState('DHK');

  // Staff Detail Modal
  const [detailMember, setDetailMember] = useState<StaffMember | null>(null);

  useEffect(() => {
    if (!createOpen && !resetMember && !handoverCred && !assignMember && !detailMember) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (detailMember) setDetailMember(null);
      else if (assignMember) setAssignMember(null);
      else if (handoverCred) setHandoverCred(null);
      else if (resetMember) setResetMember(null);
      else if (createOpen) setCreateOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen, resetMember, handoverCred, assignMember, detailMember]);

  const activeShowrooms = showrooms.filter((s) => s.status === 'Active');
  const activeAccounts = staff.filter((m) => m.status === 'Active').length;
  const inactiveAccounts = staff.length - activeAccounts;

  const filtered = staff.filter((m) => {
    const q = search.toLowerCase().trim();
    const matchSearch =
      !q ||
      m.name.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q) ||
      (m.username || '').toLowerCase().includes(q);
    const matchSr = showroomFilter === 'all' || m.showroomCode === showroomFilter;
    const matchStatus = statusFilter === 'all' || m.status === statusFilter;
    return matchSearch && matchSr && matchStatus;
  });

  const openCreateModal = () => {
    setNewName('');
    setNewUsername('');
    setNewEmail('');
    setNewAppRole('staff');
    setNewRoleTitle('Sales Executive');
    setNewShowroomCode(activeShowrooms[0]?.code || 'DHK');
    setNewStatus('Active');
    setNewInitialPassword(generateTemporaryPassword(10));
    setShowCreatePwd(true);
    setCreateError('');
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');

    const trimmedName = newName.trim();
    const trimmedEmail = newEmail.trim().toLowerCase();
    const derivedUsername =
      newUsername.trim().toLowerCase() ||
      trimmedEmail.split('@')[0]?.replace(/[^a-z0-9._-]/g, '') ||
      trimmedName.toLowerCase().replace(/\s+/g, '.');

    if (!trimmedName || !trimmedEmail) {
      setCreateError('Full name and login email are required.');
      return;
    }
    if (newInitialPassword.length < 8) {
      setCreateError('Initial password must be at least 8 characters.');
      return;
    }
    if (staff.some((s) => s.email.toLowerCase() === trimmedEmail)) {
      setCreateError('A staff account with this login email already exists.');
      return;
    }
    if (staff.some((s) => (s.username || '').toLowerCase() === derivedUsername)) {
      setCreateError('This username is already taken. Choose a unique username.');
      return;
    }

    const tempPwd = newInitialPassword;
    const created = await createStaff({
      name: trimmedName,
      username: derivedUsername,
      email: trimmedEmail,
      appRole: newAppRole,
      roleTitle: newRoleTitle.trim() || (newAppRole === 'admin' ? 'Central Admin' : 'Sales Executive'),
      showroomCode: newShowroomCode,
      status: newStatus,
      initialPassword: tempPwd,
    });

    if (created) {
      setCreateOpen(false);
      setCopiedHandover(false);
      setHandoverCred({
        name: created.name,
        username: created.username || derivedUsername,
        email: created.email,
        appRole: created.appRole,
        showroomCode: created.showroomCode,
        password: tempPwd,
        actionLabel: 'New Account Provisioned',
      });
      setNewInitialPassword('');
    }
  };

  const openResetModal = (member: StaffMember) => {
    setResetMember(member);
    const suggested = generateTemporaryPassword(10);
    setResetPassword(suggested);
    setResetConfirmPassword(suggested);
    setShowResetPwd(true);
    setResetAdminConfirmed(false);
    setResetError('');
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetMember) return;
    setResetError('');

    if (resetPassword.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    if (resetPassword !== resetConfirmPassword) {
      setResetError('Password confirmation does not match.');
      return;
    }
    if (!resetAdminConfirmed) {
      setResetError('Admin confirmation checkbox is required before resetting credentials.');
      return;
    }

    const tempPwd = resetPassword;
    const ok = await adminResetStaffPassword(resetMember.id, tempPwd);
    if (ok) {
      const target = resetMember;
      setResetMember(null);
      setResetPassword('');
      setResetConfirmPassword('');
      setResetAdminConfirmed(false);
      setCopiedHandover(false);
      setHandoverCred({
        name: target.name,
        username: target.username || target.email.split('@')[0],
        email: target.email,
        appRole: target.appRole,
        showroomCode: target.showroomCode,
        password: tempPwd,
        actionLabel: 'Password Reset Complete',
      });
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignMember) return;
    const ok = await assignStaffShowroom(assignMember.id, assignCode);
    if (ok) setAssignMember(null);
  };

  const copyHandoverText = () => {
    if (!handoverCred) return;
    const text = [
      'COMFORT FURNITURE SOLUTION — Staff Portal Credentials',
      `Name: ${handoverCred.name}`,
      `Role: ${handoverCred.appRole.toUpperCase()}`,
      `Assigned Showroom: ${handoverCred.appRole === 'admin' ? 'ALL' : handoverCred.showroomCode}`,
      `Login Email: ${handoverCred.email}`,
      `Username: ${handoverCred.username}`,
      `Temporary Password: ${handoverCred.password}`,
      'Note: Passwords are managed by Central Admin only.',
    ].join('\n');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedHandover(true);
        showToast('One-time credentials copied to clipboard.');
      });
    }
  };

  const staffCount = staff.filter((s) => s.appRole === 'staff').length;
  const adminCount = staff.filter((s) => s.appRole === 'admin').length;
  const staffedShowrooms = new Set(
    staff.filter((s) => s.appRole === 'staff' && s.status === 'Active').map((s) => s.showroomCode)
  ).size;

  const scopeLabel = (m: StaffMember) => {
    if (m.appRole === 'admin') return { code: 'ALL', name: 'All showrooms' };
    if (m.appRole === 'factory_manager') return { code: 'FACTORY', name: 'Factory Production (All)' };
    const sr = showrooms.find((x) => x.code === m.showroomCode);
    return {
      code: m.showroomCode || (m.appRole === 'demo' ? 'DEMO' : ''),
      name:
        m.appRole === 'demo'
          ? `Demo Sandbox (${sr?.name || m.showroomCode || 'DHK'})`
          : sr?.name || m.showroomCode,
    };
  };

  const rowActions = (member: StaffMember) => {
    const isActive = member.status === 'Active';
    return (
      <div className="inline-flex items-center gap-0.5">
        <IconButton icon={KeyRound} label="Reset password" onClick={() => openResetModal(member)} />
        {member.appRole === 'staff' && (
          <IconButton
            icon={Store}
            label="Change showroom"
            onClick={() => {
              setAssignMember(member);
              setAssignCode(member.showroomCode);
            }}
          />
        )}
        <IconButton
          icon={isActive ? UserX : UserCheck}
          label={isActive ? 'Deactivate account' : 'Activate account'}
          tone={isActive ? 'danger' : 'success'}
          onClick={() => toggleStaffStatus(member.id)}
        />
        <IconButton icon={CalendarCheck} label={`Attendance report for ${member.name}`} onClick={() => setActiveSection('attendance')} />
        {authUser?.id !== member.id && (
          <IconButton icon={Trash2} label="Delete account permanently" tone="danger" onClick={() => setDeleteMember(member)} />
        )}
        <Button size="sm" variant="secondary" className="ml-1.5" onClick={() => setDetailMember(member)}>
          Details
        </Button>
      </div>
    );
  };

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Staff"
          subtitle="Accounts, showroom assignment and credentials"
          actions={
            <Button variant="primary" icon={UserPlus} onClick={openCreateModal}>
              Add staff account
            </Button>
          }
        />
      }
    >
      <PageContainer>
        <StatGrid cols={4}>
          <StatCard label="Total accounts" value={staff.length} hint={`${adminCount} admin · ${staffCount} showroom staff`} icon={UsersRound} />
          <StatCard label="Active" value={activeAccounts} hint="Can sign in" icon={UserCheck} tone="success" />
          <StatCard label="Deactivated" value={inactiveAccounts} hint="Login revoked" icon={UserX} tone={inactiveAccounts > 0 ? 'error' : 'neutral'} />
          <StatCard label="Showrooms staffed" value={staffedShowrooms} hint={`of ${activeShowrooms.length} active showrooms`} icon={Store} tone="gold" />
        </StatGrid>

        <Notice tone="neutral" icon={ShieldCheck}>
          Passwords are set and reset by Central Admin through secure server functions. They are never stored in
          plain text or shown again after the handover screen. Staff cannot change their own password, role or showroom.
        </Notice>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput
              wrapperClassName="flex-1 min-w-[220px] max-w-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, username or email"
              aria-label="Search staff"
            />
            <SelectField
              wrapperClassName="w-full sm:w-56"
              value={showroomFilter}
              onChange={(e) => setShowroomFilter(e.target.value)}
              aria-label="Filter by showroom"
            >
              <option value="all">All showrooms</option>
              {showrooms.map((sr) => (
                <option key={sr.id} value={sr.code}>
                  {sr.code} · {sr.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              wrapperClassName="w-full sm:w-40"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </SelectField>
            <span className="text-[12.5px] text-on-surface-variant ml-auto tabular-nums">
              {filtered.length} of {staff.length} accounts
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="saas-card">
              <EmptyState
                icon={UsersRound}
                title="No accounts match your filters"
                description="Try a different search term, or clear the showroom and status filters."
              />
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <TableCard className="hidden md:block">
                <Table>
                  <THead>
                    <Th>Member</Th>
                    <Th>Showroom</Th>
                    <Th>Status</Th>
                    <Th>Last login</Th>
                    <Th align="right">Actions</Th>
                  </THead>
                  <TBody>
                    {filtered.map((member) => {
                      const isActive = member.status === 'Active';
                      const hasSessionPwd = sessionCredentialIds.includes(member.id);
                      const scope = scopeLabel(member);
                      return (
                        <tr key={member.id}>
                          <Td>
                            <div className="flex items-center gap-3">
                              <Avatar initials={member.initials} muted={!isActive} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className={`font-semibold ${isActive ? 'text-on-surface' : 'text-on-surface-variant'}`}>{member.name}</p>
                                  <StatusBadge
                                    tone={
                                      member.appRole === 'admin'
                                        ? 'gold'
                                        : member.appRole === 'factory_manager'
                                        ? 'success'
                                        : member.appRole === 'demo'
                                        ? 'warning'
                                        : 'info'
                                    }
                                    dot={false}
                                  >
                                    {member.appRole === 'admin'
                                      ? 'Admin'
                                      : member.appRole === 'factory_manager'
                                      ? 'Factory Manager'
                                      : member.appRole === 'demo'
                                      ? 'Demo Training'
                                      : 'Staff'}
                                  </StatusBadge>
                                </div>
                                <p className="text-[12px] text-on-surface-variant truncate max-w-[270px]" title={member.email}>
                                  {member.roleTitle} · {member.email}
                                </p>
                                {hasSessionPwd && <p className="text-[11.5px] font-medium text-success">Session password ready</p>}
                              </div>
                            </div>
                          </Td>
                          <Td nowrap>
                            <div className="flex items-center gap-2">
                              <CodeChip>{scope.code}</CodeChip>
                              <span className="text-[13px] text-on-surface">{scope.name}</span>
                            </div>
                          </Td>
                          <Td nowrap>
                            <StatusBadge tone={isActive ? 'success' : 'error'}>{member.status}</StatusBadge>
                          </Td>
                          <Td nowrap className="text-[12.5px]">
                            <p className="text-on-surface">{member.lastLoginAt || 'Never signed in'}</p>
                            <p className="text-on-surface-variant">Created {member.createdAt}</p>
                          </Td>
                          <Td align="right" nowrap>
                            {rowActions(member)}
                          </Td>
                        </tr>
                      );
                    })}
                  </TBody>
                </Table>
              </TableCard>

              {/* Mobile cards */}
              <div className="md:hidden flex flex-col gap-3">
                {filtered.map((member) => {
                  const isActive = member.status === 'Active';
                  const scope = scopeLabel(member);
                  return (
                    <div key={member.id} className="saas-card saas-card-float p-4 flex flex-col gap-3">
                      <div className="flex items-start gap-3">
                        <Avatar initials={member.initials} muted={!isActive} />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-on-surface">{member.name}</p>
                          <p className="text-[12px] text-on-surface-variant truncate">{member.roleTitle} · {member.email}</p>
                        </div>
                        <StatusBadge tone={isActive ? 'success' : 'error'}>{member.status}</StatusBadge>
                      </div>
                      <div className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
                        <MapPin className="w-3.5 h-3.5" />
                        <CodeChip>{scope.code}</CodeChip>
                        {scope.name}
                      </div>
                      <div className="flex justify-end border-t border-outline-variant pt-3">{rowActions(member)}</div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </PageContainer>

      {/* ADD STAFF */}
      {createOpen && (
        <Modal
          size="md"
          icon={UserPlus}
          title="Add staff account"
          description="You set the credentials and showroom scope. Staff can't change them."
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" type="submit" form="create-staff-form">
                Create account
              </Button>
            </>
          }
        >
          {createError && (
            <div className="mb-4">
              <Notice tone="error">{createError}</Notice>
            </div>
          )}
          <form id="create-staff-form" onSubmit={handleCreateSubmit} className="flex flex-col gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full name" required>
                <input type="text" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Farhan Sadiq" className={inputCls} />
              </Field>
              <Field label="Username" required>
                <input type="text" required value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="e.g. farhan.sadiq" className={`${inputCls} font-mono`} />
              </Field>
            </div>
            <Field label="Login email" required>
              <input type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="farhan.sadiq@comfortfurniture.com.bd" className={inputCls} />
            </Field>

            <div className="border-t border-outline-variant pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="System role">
                <SelectField
                  value={newAppRole}
                  onChange={(e) => {
                    const next = e.target.value as UserRole;
                    setNewAppRole(next);
                    setNewRoleTitle(
                      next === 'admin'
                        ? 'Central Admin'
                        : next === 'factory_manager'
                        ? 'Factory Manager'
                        : next === 'demo'
                        ? 'Demo Trainee'
                        : 'Sales Executive'
                    );
                  }}
                >
                  <option value="staff">Staff (one showroom)</option>
                  <option value="factory_manager">Factory Manager (all branches · non-financial)</option>
                  <option value="demo">Demo / Training Account (isolated sandbox)</option>
                  <option value="admin">Admin (all showrooms)</option>
                </SelectField>
              </Field>
              <Field label="Job title">
                <input type="text" value={newRoleTitle} onChange={(e) => setNewRoleTitle(e.target.value)} className={inputCls} />
              </Field>
              <Field
                label={
                  newAppRole === 'admin' || newAppRole === 'factory_manager'
                    ? 'Home office'
                    : newAppRole === 'demo'
                    ? 'Demo base showroom'
                    : 'Assigned showroom'
                }
                required
              >
                <SelectField required value={newShowroomCode} onChange={(e) => setNewShowroomCode(e.target.value)}>
                  {activeShowrooms.map((sr) => (
                    <option key={sr.id} value={sr.code}>
                      {sr.code} · {sr.name}
                    </option>
                  ))}
                </SelectField>
              </Field>
              <Field label="Account status">
                <SelectField value={newStatus} onChange={(e) => setNewStatus(e.target.value as 'Active' | 'Inactive')}>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </SelectField>
              </Field>
            </div>

            <div className="border-t border-outline-variant pt-5">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[12.5px] font-medium text-on-surface">
                  Initial password <span className="text-error">*</span>
                </span>
                <button
                  type="button"
                  onClick={() => setNewInitialPassword(generateTemporaryPassword(10))}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
                >
                  <RefreshCw className="w-3 h-3" />
                  Generate strong password
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showCreatePwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={newInitialPassword}
                  onChange={(e) => setNewInitialPassword(e.target.value)}
                  className={`${inputCls} pl-9 pr-10 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePwd((v) => !v)}
                  aria-label={showCreatePwd ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-subtle hover:text-on-surface"
                >
                  {showCreatePwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[12px] text-on-surface-variant mt-1.5">At least 8 characters. Shown once on the handover screen after creation.</p>
            </div>
          </form>
        </Modal>
      )}

      {/* RESET PASSWORD */}
      {resetMember && (
        <Modal
          size="sm"
          icon={KeyRound}
          title="Reset password"
          description={`${resetMember.name} · ${resetMember.email}`}
          ariaLabel="Admin Password Reset"
          onClose={() => setResetMember(null)}
          footer={
            <>
              <Button onClick={() => setResetMember(null)}>Cancel</Button>
              <Button variant="primary" type="submit" form="reset-staff-form">
                Confirm reset
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <p className="text-[12.5px] text-on-surface-variant leading-relaxed">
              The old password stops working immediately and the reset is written to the security audit log.
            </p>
            {resetError && <Notice tone="error">{resetError}</Notice>}
            <form id="reset-staff-form" onSubmit={handleResetSubmit} className="flex flex-col gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[12.5px] font-medium text-on-surface">
                    New password <span className="text-error">*</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = generateTemporaryPassword(10);
                      setResetPassword(next);
                      setResetConfirmPassword(next);
                    }}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showResetPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    className={`${inputCls} pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPwd((v) => !v)}
                    aria-label={showResetPwd ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-subtle hover:text-on-surface"
                  >
                    {showResetPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <Field label="Confirm new password" required>
                <input
                  type={showResetPwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={resetConfirmPassword}
                  onChange={(e) => setResetConfirmPassword(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </Field>
              <label className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-container p-3.5 cursor-pointer">
                <input type="checkbox" checked={resetAdminConfirmed} onChange={(e) => setResetAdminConfirmed(e.target.checked)} className="mt-0.5 w-4 h-4 rounded" />
                <span className="text-[12.5px] leading-relaxed text-on-warning-container">
                  I confirm I'm replacing this user's login password as Central Admin, and that the reset will be recorded in the security audit log.
                </span>
              </label>
            </form>
          </div>
        </Modal>
      )}

      {/* ONE-TIME CREDENTIAL HANDOVER */}
      {handoverCred && (
        <Modal
          size="sm"
          icon={ShieldCheck}
          title="One-time credential handover"
          description={handoverCred.actionLabel}
          onClose={() => setHandoverCred(null)}
          footer={
            <>
              <Button icon={copiedHandover ? Check : Copy} onClick={copyHandoverText}>
                {copiedHandover ? 'Copied' : 'Copy credentials'}
              </Button>
              <Button variant="primary" onClick={() => setHandoverCred(null)}>
                Done
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-outline-variant overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3.5 bg-surface-container-low border-b border-outline-variant">
                <Avatar initials={handoverCred.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()} />
                <div className="min-w-0">
                  <p className="font-semibold text-on-surface">{handoverCred.name}</p>
                  <p className="text-[12px] text-on-surface-variant">
                    {handoverCred.appRole === 'admin' ? 'Admin · all showrooms' : `Staff · ${handoverCred.showroomCode} showroom`}
                  </p>
                </div>
              </div>
              <dl className="divide-y divide-outline-variant text-[13px]">
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <dt className="text-on-surface-variant">Login email</dt>
                  <dd className="font-mono text-on-surface break-all text-right">{handoverCred.email}</dd>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <dt className="text-on-surface-variant">Username</dt>
                  <dd className="font-mono text-on-surface">@{handoverCred.username}</dd>
                </div>
                <div className="flex justify-between items-center gap-4 px-4 py-3 bg-primary-container">
                  <dt className="font-medium text-on-primary-container">Temporary password</dt>
                  <dd className="font-mono text-[14px] font-semibold text-on-primary-container select-all">{handoverCred.password}</dd>
                </div>
              </dl>
            </div>
            <Notice tone="warning">
              Deliver these through a secure channel. Once you close this dialog, the password can't be viewed again.
            </Notice>
          </div>
        </Modal>
      )}

      {/* CHANGE SHOWROOM */}
      {assignMember && (
        <Modal
          size="sm"
          icon={Store}
          title="Change showroom"
          ariaLabel="Change Showroom Assignment"
          description="Each staff account belongs to exactly one showroom."
          onClose={() => setAssignMember(null)}
          footer={
            <>
              <Button onClick={() => setAssignMember(null)}>Cancel</Button>
              <Button variant="primary" type="submit" form="assign-staff-form">
                Save assignment
              </Button>
            </>
          }
        >
          <form id="assign-staff-form" onSubmit={handleAssignSubmit} className="flex flex-col gap-4">
            <div className="flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3">
              <Avatar initials={assignMember.initials} />
              <div className="min-w-0">
                <p className="font-semibold text-on-surface">{assignMember.name}</p>
                <p className="text-[12px] text-on-surface-variant">Currently {assignMember.showroomCode}</p>
              </div>
            </div>
            <Field label="Assigned showroom">
              <SelectField value={assignCode} onChange={(e) => setAssignCode(e.target.value)}>
                {activeShowrooms.map((sr) => (
                  <option key={sr.id} value={sr.code}>
                    {sr.code} · {sr.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          </form>
        </Modal>
      )}

      {/* STAFF DETAILS */}
      {detailMember && (
        <Drawer
          title="Account details"
          onClose={() => setDetailMember(null)}
          footer={
            <>
              <Button
                icon={KeyRound}
                onClick={() => {
                  const m = detailMember;
                  setDetailMember(null);
                  openResetModal(m);
                }}
              >
                Reset password
              </Button>
              <Button variant="primary" onClick={() => setDetailMember(null)}>
                Close
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <Avatar initials={detailMember.initials} size="lg" muted={detailMember.status !== 'Active'} />
              <div className="min-w-0">
                <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-on-surface">{detailMember.name}</h3>
                <p className="text-[13px] text-on-surface-variant">{detailMember.roleTitle}</p>
                <div className="flex gap-2 mt-2">
                  <StatusBadge tone={detailMember.appRole === 'admin' ? 'gold' : 'info'} dot={false}>
                    {detailMember.appRole === 'admin' ? 'Admin' : 'Staff'}
                  </StatusBadge>
                  <StatusBadge tone={detailMember.status === 'Active' ? 'success' : 'error'}>{detailMember.status}</StatusBadge>
                </div>
              </div>
            </div>

            <DetailList
              cols={2}
              items={[
                { label: 'Login email', value: detailMember.email },
                { label: 'Username', value: <span className="font-mono">@{detailMember.username || detailMember.email.split('@')[0]}</span> },
                {
                  label: 'Assigned showroom',
                  value:
                    detailMember.appRole === 'admin'
                      ? 'All showrooms'
                      : `${detailMember.showroomCode} · ${showrooms.find((s) => s.code === detailMember.showroomCode)?.name ?? ''}`,
                },
                { label: 'Workspace invoices', value: <span className="tabular-nums">{invoices.filter((i) => i.staffName === detailMember.name).length}</span> },
              ]}
            />

            <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
              <p className="text-[12.5px] font-semibold text-on-surface mb-3">Activity</p>
              <DetailList
                cols={2}
                items={[
                  { label: 'Created', value: detailMember.createdAt },
                  { label: 'Last login', value: detailMember.lastLoginAt || 'Never signed in' },
                  { label: 'Last password reset', value: detailMember.passwordUpdatedAt || 'Initial provision' },
                ]}
              />
            </div>
          </div>
        </Drawer>
      )}
      {deleteMember && (
        <TypedConfirmDialog
          title={`Delete ${deleteMember.name}?`}
          expected={deleteMember.name}
          confirmLabel="Delete permanently"
          busy={deleting}
          onCancel={() => setDeleteMember(null)}
          onConfirm={async () => {
            setDeleting(true);
            const ok = await deleteStaffAccount(deleteMember.id);
            setDeleting(false);
            if (ok) {
              setDeleteMember(null);
              setDetailMember(null);
            }
          }}
        >
          <p>
            This permanently removes the login of <strong className="text-on-surface">{deleteMember.name}</strong> ({deleteMember.email}). They can never sign in again.
          </p>
          <p className="mt-2">
            Invoices, payments and other records they created are <strong className="text-on-surface">kept</strong> and will still show their name. The deletion is recorded in Activity History and you will get an alert. If you only want to stop them signing in for now, use Deactivate instead.
          </p>
        </TypedConfirmDialog>
      )}
    </AppShell>
  );
};
