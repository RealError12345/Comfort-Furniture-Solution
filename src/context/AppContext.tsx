import { installNativeBackButton } from '../utils/native';
import type { Toast } from '../components/ToastStack';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ActivityEvent,
  CompanySettings,
  Customer,
  CustomerUpdates,
  DailyOperationsNotice,
  FactoryOrder,
  Invoice,
  InvoiceAdditionalDetails,
  MeasurementRequest,
  NavSection,
  AdminNotification,
  AttendanceRecord,
  AttendanceStatus,
  StoredDocument,
  OrderForm,
  OtherProductItem,
  PaymentRecord,
  ProductTemplate,
  ProductionStatus,
  ServiceChargeRecord,
  Showroom,
  StaffMember,
  UserRole,
  WarrantyRecord,
} from '../types';
import { computeInvoiceTotals, formatAuditTimestamp, formatShortDate, formatBDT } from '../data/seedData';
import { canPerformPermission, EphemeralCredentialDigest } from '../services/authContract';
import {
  findDuplicateCustomersByPhone,
  normalizeBangladeshiPhone,
  validateBangladeshiPhone,
} from '../utils/phone';
import {
  getAuthorizedReferringStaff,
  getEffectiveWarrantyMonths,
  validateOtherItemsStaffReferences,
} from '../utils/otherProducts';
import { clearSignedUrlCache } from '../services/storageService';
import {
  adminReviewAttendanceDb,
  adminSetAttendanceDb,
  adminSetWeeklyOffDb,
  deleteShowroomDb,
  deleteStoredDocumentDb,
  getCurrentPosition,
  loadPhase2Dataset,
  markMyAttendanceDb,
  markNotificationsReadDb,
  restoreStoredDocumentDb,
  setShowroomLocationDb,
  resetShowroomLocationDb,
} from '../services/phase2Data';
import {
  ConcurrencyConflictError,
  createCustomerDb,
  createMeasurementRequestDb,
  deleteDraftInvoiceDb,
  editInvoicePaymentDb,
  ensureWarrantyRecordForItemDb,
  friendlySupabaseError,
  getDailyOperationsNoticesDb,
  loadFactoryOrdersDataset,
  loadWorkspaceDataset,
  logActivityDb,
  recordInvoicePaymentDb,
  recordServiceChargePaymentDb,
  registerWarrantyComplaintDb,
  removeFinalizedItemDb,
  saveInvoiceDb,
  saveShowroomDb,
  syncDailyAdminNotificationsDb,
  updateCustomerDb,
  updateInvoiceDeliveryDb,
  updateInvoiceRevisionDb,
  updateItemDeliveryDb,
  updateMeasurementStatusDb,
  updateProductionStatusDb,
  updateSettingsDb,
  updateWarrantyComplaintDb,
  upsertServiceChargeDb,
  voidInvoiceDb,
} from '../services/supabaseData';
import {
  createDemoCustomerDb,
  deleteDemoDraftDb,
  editDemoPaymentDb,
  loadDemoWorkspaceDataset,
  recordDemoPaymentDb,
  resetDemoSandboxDb,
  saveDemoInvoiceDb,
  updateDemoCustomerDb,
  updateDemoDeliveryDb,
  updateDemoItemDeliveryDb,
} from '../services/demoData';
import { buildDailyNoticesFromState } from '../utils/dailyNotices';
import { canDeliverInvoiceProducts, validateProductionChange } from '../utils/productionStatus';
import { supabase } from '../lib/supabase';

export function canAccessShowroomInvoice(
  role: UserRole,
  activeShowroomCode: string,
  invoiceShowroomCode: string
): boolean {
  if (role === 'factory_manager') return false;
  if (role === 'demo') return true;
  return role === 'admin' || invoiceShowroomCode === activeShowroomCode;
}

function summarizeInvoiceChanges(existing: Invoice | undefined, next: Invoice): string[] {
  if (!existing) return [];
  const changes: string[] = [];

  if (
    existing.customerName !== next.customerName ||
    existing.customerPhone !== next.customerPhone ||
    existing.customerAddress !== next.customerAddress ||
    (existing.customerEmail || '') !== (next.customerEmail || '')
  ) {
    changes.push('customer details');
  }

  if (JSON.stringify(existing.additionalDetails || {}) !== JSON.stringify(next.additionalDetails || {})) {
    changes.push('additional details/instructions');
  }

  if (existing.forms.length !== next.forms.length) {
    changes.push(`attached forms (${existing.forms.length} → ${next.forms.length})`);
  } else if (existing.forms.some((f, idx) => JSON.stringify(f) !== JSON.stringify(next.forms[idx]))) {
    changes.push('product form details/specs/prices');
  }

  const prevOther = existing.otherItems || [];
  const nextOther = next.otherItems || [];
  if (prevOther.length !== nextOther.length) {
    changes.push(`other product items (${prevOther.length} → ${nextOther.length})`);
  } else if (JSON.stringify(prevOther) !== JSON.stringify(nextOther)) {
    changes.push('other product items/prices');
  }

  if (
    existing.deliveryFee !== next.deliveryFee ||
    existing.vatRate !== next.vatRate ||
    existing.discount !== next.discount ||
    existing.paymentNotes !== next.paymentNotes ||
    existing.expectedDeliveryDate !== next.expectedDeliveryDate ||
    existing.invoiceDate !== next.invoiceDate ||
    Number(existing.plannedAdvance?.amount || 0) !== Number(next.plannedAdvance?.amount || 0) ||
    (existing.plannedAdvance?.method || '') !== (next.plannedAdvance?.method || '')
  ) {
    changes.push('financials/dates');
  }

  return changes;
}

interface WorkspaceState {
  showrooms: Showroom[];
  staff: StaffMember[];
  customers: Customer[];
  invoices: Invoice[];
  warranties: WarrantyRecord[];
  serviceCharges: ServiceChargeRecord[];
  products: ProductTemplate[];
  activities: ActivityEvent[];
  settings: CompanySettings;
}

const DEFAULT_SETTINGS_SHELL: CompanySettings = {
  companyName: 'COMFORT FURNITURE SOLUTION',
  tagline: 'Sales & Order System',
  defaultVatRate: 7.5,
  headOfficePhone: '+880 2-9884512',
  headOfficeEmail: 'orders@comfortfurniture.com.bd',
  termsVersion: 'Master v1.0',
  warrantyNote:
    'Covers defects in material or workmanship of frame and foam under normal use during the warranty period. Excludes fabric wear, misuse, moisture damage, or unauthorized third-party repairs.',
};

const EMPTY_WORKSPACE_STATE: WorkspaceState = {
  showrooms: [],
  staff: [],
  customers: [],
  invoices: [],
  warranties: [],
  serviceCharges: [],
  products: [],
  activities: [],
  settings: DEFAULT_SETTINGS_SHELL,
};

const FALLBACK_SHOWROOM: Showroom = {
  id: '',
  code: '',
  name: 'No Active Showroom',
  subtitle: '',
  address: '',
  phone: '',
  email: '',
  status: 'Active',
  nextSequence: 1,
};

const FALLBACK_STAFF: StaffMember = {
  id: '',
  name: 'Showroom Staff',
  initials: 'SS',
  email: '',
  appRole: 'staff',
  roleTitle: 'Showroom Staff',
  showroomCode: '',
  status: 'Active',
  invoicesCreated: 0,
  createdAt: '',
  lastActive: '',
};

const localIsoDay = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

type VerifiedProfileResult =
  | { ok: true; staff: StaffMember }
  | { ok: false; error: string; transient?: boolean };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface StaffProfileRow {
  id: string;
  full_name: string;
  initials: string;
  username: string | null;
  login_email: string;
  role: UserRole;
  role_title: string;
  status: 'Active' | 'Inactive';
  created_at?: string | null;
  password_updated_at?: string | null;
  last_login_at?: string | null;
  showroom_code?: string | null;
}

function staffFromProfileRow(row: StaffProfileRow, showroomCode: string): StaffMember {
  return {
    id: row.id,
    name: row.full_name,
    initials: row.initials,
    username: row.username ?? undefined,
    email: row.login_email,
    appRole: row.role,
    roleTitle: row.role_title,
    showroomCode,
    status: row.status,
    invoicesCreated: 0,
    createdAt: row.created_at ? formatShortDate(row.created_at) : formatShortDate(new Date().toISOString()),
    passwordUpdatedAt: row.password_updated_at ? formatShortDate(row.password_updated_at) : undefined,
    lastActive: row.last_login_at ? formatShortDate(row.last_login_at) : 'Account provisioned (never logged in)',
  };
}

async function invokeAdminFunction<T extends { ok: true }>(
  name: string,
  body: Record<string, unknown>
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const { data, error } = await supabase.functions.invoke(name, { body });
    if (error) {
      let message = `Could not reach the "${name}" function. Check your connection, and make sure the Edge Function is deployed to this Supabase project.`;
      const ctx = (error as { context?: unknown }).context as Response | undefined;
      if (ctx && typeof ctx.json === 'function') {
        message = 'The request could not be completed. Please try again.';
        try {
          const payload = await ctx.json();
          if (payload && typeof payload.error === 'string') message = payload.error;
        } catch {
          // keep generic message
        }
      }
      return { ok: false, error: message };
    }
    if (!data || data.ok !== true) {
      return { ok: false, error: (data && typeof data.error === 'string' && data.error) || 'The request could not be completed.' };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: `Could not reach the "${name}" function. Check your connection and try again.` };
  }
}

async function fetchVerifiedStaffProfile(userId: string): Promise<VerifiedProfileResult> {
  const { data: profile, error: profileError } = await supabase
    .from('staff_profiles')
    .select(`
      id,
      full_name,
      initials,
      username,
      login_email,
      role,
      role_title,
      showroom_id,
      status
    `)
    .eq('id', userId)
    .maybeSingle();

  if (profileError) {
    return { ok: false, transient: true, error: 'Your staff profile could not be verified. Please try again.' };
  }
  if (!profile) {
    return { ok: false, error: 'Your staff profile could not be verified. Contact Central Admin.' };
  }
  if (profile.status !== 'Active') {
    return { ok: false, error: 'Your account is inactive. Contact Central Admin.' };
  }
  if (profile.role !== 'admin' && profile.role !== 'staff' && profile.role !== 'factory_manager' && profile.role !== 'demo') {
    return { ok: false, error: 'Your account has an invalid role. Contact Central Admin.' };
  }

  let showroomCode = profile.role === 'factory_manager' ? 'ALL' : '';
  if (profile.role === 'staff' || (profile.role === 'demo' && profile.showroom_id)) {
    if (!profile.showroom_id) {
      return { ok: false, error: 'No showroom is assigned to your account.' };
    }
    const { data: showroom, error: showroomError } = await supabase
      .from('showrooms')
      .select('code, status')
      .eq('id', profile.showroom_id)
      .maybeSingle();

    if (showroomError) {
      if (profile.role === 'demo') {
        showroomCode = 'DHK';
      } else {
        return { ok: false, transient: true, error: 'Your assigned showroom could not be verified. Please try again.' };
      }
    } else if (!showroom || (profile.role === 'staff' && showroom.status !== 'Active')) {
      return { ok: false, error: 'Your assigned showroom is unavailable. Contact Central Admin.' };
    } else {
      showroomCode = showroom.code;
    }
  } else if (profile.role === 'demo') {
    showroomCode = 'DHK';
  }

  return {
    ok: true,
    staff: {
      id: profile.id,
      name: profile.full_name,
      initials: profile.initials,
      username: profile.username ?? undefined,
      email: profile.login_email,
      appRole: profile.role,
      roleTitle: profile.role_title,
      showroomCode,
      status: 'Active',
      invoicesCreated: 0,
      createdAt: new Date().toISOString(),
      lastActive: 'Just now',
    },
  };
}

export type PrintModalType =
  | null
  | {
      type: 'a4-complete' | 'a4-financial' | 'thermal-80mm';
      invoiceId: string;
      receiptId?: string;
      returnSection?: NavSection;
    };

export interface CreateStaffInput {
  name: string;
  username: string;
  email: string;
  appRole: UserRole;
  roleTitle: string;
  showroomCode: string;
  status: 'Active' | 'Inactive';
  initialPassword: string;
}

export interface InvoiceRevisionUpdates {
  expectedDeliveryDate?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerEmail?: string;
  additionalDetails?: InvoiceAdditionalDetails;
  deliveryFee?: number;
  vatRate?: number;
  discount?: number;
  paymentNotes?: string;
  deliveryNotes?: string;
}

export interface PendingLeaveConfirmation {
  targetLabel: string;
  onProceed: () => void;
}

export interface LoginAttemptResult {
  ok: boolean;
  error?: string;
  needsSessionPassword?: boolean;
  user?: StaffMember;
}

interface AppContextValue extends WorkspaceState {
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  selectedInvoiceId: string;
  setSelectedInvoiceId: (id: string) => void;
  selectedCustomerId: string | null;
  setSelectedCustomerId: (id: string | null) => void;
  selectedWarrantyId: string | null;
  setSelectedWarrantyId: (id: string | null) => void;

  // Authentication & live sync status
  authStatus: AuthStatus;
  authUser: StaffMember | null;
  authError: string | null;
  role: UserRole;
  activeStaffId: string;
  dataLoading: boolean;
  dataError: string | null;
  isRefreshing: boolean;
  lastSyncedAt: string | null;
  refreshWorkspaceData: (options?: { silent?: boolean }) => Promise<void>;
  signOut: () => Promise<{ ok: boolean; error?: string }>;

  editingInvoice: Invoice | null;
  setEditingInvoice: React.Dispatch<React.SetStateAction<Invoice | null>>;
  editingFormId: string | null;
  setEditingFormId: (id: string | null) => void;
  hasUnsavedInvoiceChanges: boolean;
  pendingLeaveConfirm: PendingLeaveConfirmation | null;
  setPendingLeaveConfirm: (pending: PendingLeaveConfirmation | null) => void;
  requestSafeNavigation: (targetLabel: string, onProceed: () => void) => void;
  discardUnsavedAndProceed: () => void;
  printModal: PrintModalType;
  setPrintModal: (modal: PrintModalType) => void;
  toastMessage: string | null;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  showToast: (msg: string) => void;
  sessionCredentialIds: string[];

  activeStaff: StaffMember;
  activeShowroom: Showroom;

  // Actions
  formatInvoiceNo: (code: string, seq: number) => string;
  startNewInvoice: (
    initialForm?: OrderForm,
    customer?: Customer,
    initialOtherItem?: OtherProductItem
  ) => void;
  openInvoiceDraft: (invoiceId: string) => void;
  openInvoiceDetail: (invoiceId: string) => void;
  openCustomerProfile: (customerId: string) => void;
  openWarrantyClaim: (warrantyId: string) => void;
  saveInvoice: (
    invoice: Invoice,
    finalize: boolean,
    revisionReason?: string,
    initialAdvancePayment?: Omit<PaymentRecord, 'id' | 'receiptNo'>
  ) => Promise<Invoice | null>;
  authorizedRemoveFormFromInvoice: (invoiceId: string, formId: string, reason: string) => Promise<boolean>;
  authorizedRemoveOtherItemFromInvoice: (
    invoiceId: string,
    itemId: string,
    reason: string
  ) => Promise<boolean>;
  addPaymentToInvoice: (
    invoiceId: string,
    payment: Omit<PaymentRecord, 'id' | 'receiptNo'>
  ) => Promise<boolean>;
  editInvoicePayment: (
    invoiceId: string,
    paymentId: string,
    updates: {
      amount: number;
      method: string;
      stage?: PaymentRecord['stage'];
      note: string;
    },
    reason: string
  ) => Promise<boolean>;
  updateInvoiceDelivery: (
    invoiceId: string,
    deliveryDate: string,
    status: Invoice['deliveryStatus'],
    deliveryNotes?: string,
    expectedDeliveryDate?: string
  ) => Promise<boolean>;
  updateFormDelivery: (
    invoiceId: string,
    formId: string,
    deliveryDate: string,
    status: Invoice['deliveryStatus'],
    deliveryNote?: string
  ) => Promise<boolean>;
  updateOtherItemDelivery: (
    invoiceId: string,
    itemId: string,
    deliveryDate: string,
    status: Invoice['deliveryStatus'],
    deliveryNote?: string
  ) => Promise<boolean>;
  updateInvoiceRevision: (
    invoiceId: string,
    updates: InvoiceRevisionUpdates,
    revisionReason: string
  ) => Promise<boolean>;
  voidInvoice: (invoiceId: string, reason: string) => Promise<boolean>;
  deleteDraftInvoice: (invoiceId: string) => Promise<boolean>;

  saveShowroom: (showroom: Omit<Showroom, 'id'> & { id?: string }) => Promise<boolean>;
  createStaff: (input: CreateStaffInput) => Promise<StaffMember | null>;
  adminResetStaffPassword: (staffId: string, newPassword: string) => Promise<boolean>;
  assignStaffShowroom: (staffId: string, showroomCode: string) => Promise<boolean>;
  toggleStaffStatus: (staffId: string) => Promise<void>;
  deleteStaffAccount: (staffId: string) => Promise<boolean>;
  deleteShowroom: (showroomId: string) => Promise<boolean>;
  resetShowroomLocation: (showroomId: string) => Promise<boolean>;
  saveShowroomLocation: (input: { showroomId: string; latitude: number; longitude: number; radiusM: number; codeRequired: boolean }) => Promise<boolean>;
  // Phase 2: attendance, stored documents, admin alerts
  phase2Ready: boolean;
  attendance: AttendanceRecord[];
  storedDocuments: StoredDocument[];
  deletedDocumentKeys: string[];
  notifications: AdminNotification[];
  unreadAlertCount: number;
  markMyAttendance: (code: string) => Promise<boolean>;
  setAttendanceForStaff: (staffId: string, date: string, status: AttendanceStatus, note: string) => Promise<boolean>;
  setWeeklyOff: (staffId: string, from: string, days: number[]) => Promise<boolean>;
  reviewAttendance: (id: string, decision: 'approved' | 'rejected', note: string) => Promise<boolean>;
  rememberStoredDocument: (doc: StoredDocument) => void;
  deleteStoredDocument: (docKey: string, reason: string) => Promise<boolean>;
  restoreStoredDocument: (docKey: string) => Promise<boolean>;
  markAlertsRead: (ids?: string[]) => Promise<void>;
  refreshPhase2: () => Promise<void>;
  authenticateLogin: (
    email: string,
    password: string,
    expectedRole: UserRole
  ) => Promise<LoginAttemptResult>;
  addCustomer: (customer: Omit<Customer, 'id'>) => Promise<Customer | null>;
  updateCustomer: (
    customerId: string,
    updates: CustomerUpdates,
    options?: { confirmSharedPhone?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>;
  registerWarrantyComplaint: (input: {
    warrantyId?: string;
    itemId?: string;
    invoiceId: string;
    complaintDate: string;
    problemDesc: string;
    photoFiles: File[];
  }) => Promise<WarrantyRecord | null>;
  performWarrantyAction: (
    complaintId: string,
    input: {
      action: 'accept' | 'note' | 'complete' | 'reject' | 'attach_photos';
      inspectionNotes?: string;
      rejectionReason?: string;
      photoFiles?: File[];
    }
  ) => Promise<WarrantyRecord | null>;
  updateWarranty: (record: WarrantyRecord) => void;
  addWarranty: (record: WarrantyRecord) => void;
  saveWarrantyServiceCharge: (
    warrantyId: string,
    description: string,
    chargeAmount: number
  ) => Promise<{ ok: true; record?: ServiceChargeRecord } | { ok: false; error: string }>;
  editServiceChargeDetails: (
    serviceChargeId: string,
    description: string,
    chargeAmount: number
  ) => Promise<{ ok: true; record: ServiceChargeRecord } | { ok: false; error: string }>;
  addServiceChargePayment: (
    serviceChargeIdOrComplaintId: string,
    input: { amount: number; method: string; date: string; note?: string }
  ) => Promise<{ ok: true; record: ServiceChargeRecord } | { ok: false; error: string }>;
  updateSettings: (settings: CompanySettings) => Promise<boolean>;
  addActivity: (event: Omit<ActivityEvent, 'id'>) => void;
  // Factory Manager & Production Tracking
  factoryOrders: FactoryOrder[];
  updateProductionStatus: (invoiceId: string, status: ProductionStatus, note: string) => Promise<boolean>;
  // Daily Notices & Measurement Requests
  dailyNoticesDate: string;
  dailyNotices: DailyOperationsNotice | null;
  dailyNoticesLoading: boolean;
  loadDailyNotices: (dateIso?: string) => Promise<void>;
  createMeasurementRequest: (input: {
    showroomId?: string;
    customerId?: string;
    customerName: string;
    customerPhone: string;
    address: string;
    preferredDate: string;
    preferredTime: string;
    productSummary: string;
    notes: string;
  }) => Promise<boolean>;
  updateMeasurementStatus: (id: string, status: MeasurementRequest['status']) => Promise<boolean>;
  // Isolated Demo Sandbox
  isDemoMode: boolean;
  resetDemoSandbox: () => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);

const LAST_SCREEN_KEY = 'cfs-last-screen';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Purge any legacy browser-persisted business storage from earlier prototype builds
  useEffect(() => {
    try {
      window.localStorage.removeItem('cfs_sales_order_system_v3');
    } catch {
      // ignore storage access issues
    }
  }, []);

  const [state, setState] = useState<WorkspaceState>(EMPTY_WORKSPACE_STATE);
  const [phase2, setPhase2] = useState<{
    ready: boolean;
    attendance: AttendanceRecord[];
    documents: StoredDocument[];
    deletedKeys: string[];
    notifications: AdminNotification[];
  }>({ ready: false, attendance: [], documents: [], deletedKeys: [], notifications: [] });
  const [factoryOrders, setFactoryOrders] = useState<FactoryOrder[]>([]);
  const [dailyNoticesDate, setDailyNoticesDate] = useState<string>(() => localIsoDay());
  const [dailyNotices, setDailyNotices] = useState<DailyOperationsNotice | null>(null);
  const [dailyNoticesLoading, setDailyNoticesLoading] = useState<boolean>(false);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedWarrantyId, setSelectedWarrantyId] = useState<string | null>(null);

  // Browser / phone Back button: every screen change is a history entry, so Back returns to the
  // previous screen instead of leaving the app.
  const navSnapshot = useRef({ section: activeSection, inv: selectedInvoiceId, cust: selectedCustomerId, war: selectedWarrantyId });
  useEffect(
    () => installNativeBackButton(() => navSnapshot.current.section !== 'dashboard'),
    []
  );
  const backGuardRef = useRef<{ unsaved: boolean; ask: (label: string, go: () => void) => void }>({ unsaved: false, ask: () => undefined });
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const st = e.state as { cfs?: boolean; section?: NavSection; inv?: string; cust?: string | null; war?: string | null } | null;
      if (!st?.cfs || !st.section) return;
      const apply = () => {
        setActiveSection(st.section as NavSection);
        setSelectedInvoiceId(st.inv ?? '');
        setSelectedCustomerId(st.cust ?? null);
        setSelectedWarrantyId(st.war ?? null);
      };
      const leavingFlow = ['create-invoice', 'bed-form', 'sofa-form'].includes(navSnapshot.current.section) &&
        !['create-invoice', 'bed-form', 'sofa-form'].includes(st.section);
      if (leavingFlow && backGuardRef.current.unsaved) {
        // Cancel this Back press (re-add the screen we are on) and ask first.
        window.history.pushState({ cfs: true, ...navSnapshot.current }, '');
        backGuardRef.current.ask('the previous screen', apply);
        return;
      }
      apply();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [authUser, setAuthUser] = useState<StaffMember | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    // Wait for sign-in, so a page refresh does not overwrite the saved screen with the dashboard.
    if (!authUser) return;
    const snap = { section: activeSection, inv: selectedInvoiceId, cust: selectedCustomerId, war: selectedWarrantyId };
    navSnapshot.current = snap;
    try {
      window.sessionStorage.setItem(LAST_SCREEN_KEY, JSON.stringify({ uid: authUser.id, ...snap }));
    } catch {
      /* storage unavailable: a refresh simply opens the dashboard */
    }
    const cur = window.history.state as { cfs?: boolean; section?: string; inv?: string } | null;
    if (!cur?.cfs) {
      window.history.replaceState({ cfs: true, ...snap }, '');
    } else if (cur.section !== snap.section || cur.inv !== snap.inv) {
      window.history.pushState({ cfs: true, ...snap }, '');
    }
  }, [activeSection, selectedInvoiceId, selectedCustomerId, selectedWarrantyId, authUser]);

  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const authUserIdRef = useRef<string | null>(null);
  const lastSyncedAtRef = useRef<string | null>(null);
  const recheckProfileRef = useRef<(() => Promise<void>) | null>(null);
  const loginInFlightRef = useRef<boolean>(false);
  const authRequestSeqRef = useRef<number>(0);
  const refreshSeqRef = useRef<number>(0);
  const mutationDepthRef = useRef<number>(0);
  const pendingRealtimeSyncRef = useRef<boolean>(false);
  const opLocksRef = useRef<Set<string>>(new Set());

  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [editingBaselineSnapshot, setEditingBaselineSnapshot] = useState<string | null>(null);
  const [editingFormId, setEditingFormId] = useState<string | null>(null);
  const [pendingLeaveConfirm, setPendingLeaveConfirm] = useState<PendingLeaveConfirmation | null>(null);
  const [printModal, setPrintModal] = useState<PrintModalType>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(0);
  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const inMemoryCredentialsRef = useRef<Record<string, EphemeralCredentialDigest>>({});
  const [sessionCredentialIds, setSessionCredentialIds] = useState<string[]>([]);

  const isInEditWorkspace =
    activeSection === 'create-invoice' || activeSection === 'bed-form' || activeSection === 'sofa-form';

  const hasUnsavedInvoiceChanges = Boolean(
    isInEditWorkspace &&
      editingInvoice &&
      editingBaselineSnapshot !== null &&
      JSON.stringify(editingInvoice) !== editingBaselineSnapshot
  );

  useEffect(() => {
    if (!hasUnsavedInvoiceChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedInvoiceChanges]);

  const requestSafeNavigation = (targetLabel: string, onProceed: () => void) => {
    if (hasUnsavedInvoiceChanges) {
      setPendingLeaveConfirm({ targetLabel, onProceed });
    } else {
      onProceed();
    }
  };

  backGuardRef.current = { unsaved: hasUnsavedInvoiceChanges, ask: requestSafeNavigation };

  const discardUnsavedAndProceed = () => {
    const action = pendingLeaveConfirm?.onProceed;
    setPendingLeaveConfirm(null);
    setEditingBaselineSnapshot(null);
    setEditingInvoice(null);
    if (action) action();
  };

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    const id = ++toastIdRef.current;
    // At most three; a repeated message moves to the front instead of appearing twice.
    setToasts((list) => [...list.filter((t) => t.message !== msg), { id, message: msg }].slice(-3));
    setTimeout(() => setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t))), 3400);
    setTimeout(() => dismissToast(id), 3600);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, [dismissToast]);

  const role: UserRole = authUser?.appRole ?? 'staff';
  const activeStaffId = authUser?.appRole === 'staff' ? authUser.id : '';

  const activeStaff: StaffMember =
    authUser ||
    state.staff.find((s) => s.appRole === 'staff' && s.status === 'Active') ||
    state.staff[0] ||
    FALLBACK_STAFF;

  const matchedShowroom = authUser?.showroomCode
    ? state.showrooms.find((sr) => sr.code === authUser.showroomCode)
    : undefined;
  const activeShowroom: Showroom =
    ((authUser?.appRole === 'staff' || authUser?.appRole === 'demo')
      ? matchedShowroom || state.showrooms.find((sr) => sr.status === 'Active') || { ...FALLBACK_SHOWROOM, code: authUser.showroomCode || 'DHK' }
      : state.showrooms.find((sr) => sr.status === 'Active') || state.showrooms[0]) || FALLBACK_SHOWROOM;

  const staffShowroomMissing =
    authStatus === 'authenticated' &&
    !dataLoading &&
    state.showrooms.length > 0 &&
    authUser?.appRole === 'staff' &&
    !matchedShowroom;

  const refreshWorkspaceData = useCallback(
    async (options: { silent?: boolean; verifiedRole?: UserRole; verifiedName?: string } = {}): Promise<void> => {
      const targetRole = options.verifiedRole || authUser?.appRole;
      const uid = authUserIdRef.current;
      if (!targetRole || !uid) return;

      const seq = ++refreshSeqRef.current;
      if (!options.silent) {
        setIsRefreshing(true);
        if (!lastSyncedAtRef.current) setDataLoading(true);
      }

      try {
        if (targetRole === 'factory_manager') {
          const orders = await loadFactoryOrdersDataset();
          if (seq !== refreshSeqRef.current || !authUserIdRef.current) return;
          setFactoryOrders(orders);
          setState(EMPTY_WORKSPACE_STATE);
          setPhase2({ ready: false, attendance: [], documents: [], deletedKeys: [], notifications: [] });
          setDailyNotices(null);
          setDataError(null);
          const nowIso = new Date().toISOString();
          lastSyncedAtRef.current = nowIso;
          setLastSyncedAt(nowIso);
          return;
        }

        if (targetRole === 'demo') {
          const demoDs = await loadDemoWorkspaceDataset(uid, options.verifiedName || authUser?.name || 'Training Account');
          if (seq !== refreshSeqRef.current || !authUserIdRef.current) return;
          setFactoryOrders([]);
          setPhase2({ ready: false, attendance: [], documents: [], deletedKeys: [], notifications: [] });
          setState(demoDs);
          setDataError(null);
          lastSyncedAtRef.current = demoDs.syncedAt;
          setLastSyncedAt(demoDs.syncedAt);
          setSelectedInvoiceId((prev) => {
            if (prev && demoDs.invoices.some((i) => i.id === prev)) return prev;
            return demoDs.invoices[0]?.id || '';
          });
          setDailyNotices(
            buildDailyNoticesFromState({
              dateIso: dailyNoticesDate,
              todayIso: localIsoDay(),
              role: 'staff',
              activeShowroomCode: authUser?.showroomCode || demoDs.showrooms[0]?.code || 'DHK',
              showrooms: demoDs.showrooms,
              invoices: demoDs.invoices,
              warranties: [],
              measurementRequests: [],
            })
          );
          return;
        }

        if (targetRole === 'admin') {
          await syncDailyAdminNotificationsDb().catch(() => undefined);
        }

        const [dataset, p2, noticesRes] = await Promise.all([
          loadWorkspaceDataset(targetRole),
          loadPhase2Dataset(targetRole).catch(() => ({
            ready: false,
            attendance: [] as AttendanceRecord[],
            documents: [] as StoredDocument[],
            deletedKeys: [] as string[],
            notifications: [] as AdminNotification[],
          })),
          getDailyOperationsNoticesDb(dailyNoticesDate).catch(() => null),
        ]);
        if (seq !== refreshSeqRef.current || !authUserIdRef.current) return;
        setFactoryOrders([]);
        setPhase2({ ready: p2.ready, attendance: p2.attendance, documents: p2.documents, deletedKeys: p2.deletedKeys, notifications: p2.notifications });
        if (noticesRes) setDailyNotices(noticesRes);

        setState({
          showrooms: dataset.showrooms,
          staff: dataset.staff,
          customers: dataset.customers,
          invoices: dataset.invoices,
          warranties: dataset.warranties,
          serviceCharges: dataset.serviceCharges,
          products: dataset.products,
          activities: dataset.activities,
          settings: dataset.settings,
        });
        setDataError(null);
        lastSyncedAtRef.current = dataset.syncedAt;
        setLastSyncedAt(dataset.syncedAt);
        setSelectedInvoiceId((prev) => {
          if (prev && dataset.invoices.some((i) => i.id === prev)) return prev;
          return dataset.invoices[0]?.id || '';
        });
      } catch (err) {
        if (seq !== refreshSeqRef.current) return;
        const msg = friendlySupabaseError(err, 'Failed to sync business records from Supabase.');
        setDataError(msg);
        if (!options.silent) {
          showToast(msg);
        }
      } finally {
        if (seq === refreshSeqRef.current) {
          setDataLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [authUser?.appRole, authUser?.name, authUser?.showroomCode, dailyNoticesDate, showToast]
  );

  const runMutation = async <T,>(lockKey: string, fn: () => Promise<T>): Promise<T> => {
    if (opLocksRef.current.has(lockKey)) {
      throw new Error('This update is already in progress. Please wait a moment.');
    }
    opLocksRef.current.add(lockKey);
    mutationDepthRef.current += 1;
    try {
      return await fn();
    } finally {
      opLocksRef.current.delete(lockKey);
      mutationDepthRef.current = Math.max(0, mutationDepthRef.current - 1);
      if (mutationDepthRef.current === 0 && pendingRealtimeSyncRef.current) {
        pendingRealtimeSyncRef.current = false;
        void refreshWorkspaceData({ silent: true });
      }
    }
  };

  useEffect(() => {
    if (!staffShowroomMissing) return;
    void supabase.auth.signOut({ scope: 'local' }).finally(() => {
      authRequestSeqRef.current += 1;
      clearAuthStateRef.current(
        'Your assigned showroom is not available in the database. Contact Central Admin.'
      );
    });
  }, [staffShowroomMissing]);

  // Multi-user realtime + window focus synchronization
  useEffect(() => {
    if (authStatus !== 'authenticated' || !authUser) return;

    let debounceTimer: number | null = null;
    const scheduleSync = () => {
      if (mutationDepthRef.current > 0) {
        pendingRealtimeSyncRef.current = true;
        return;
      }
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void refreshWorkspaceData({ silent: true });
      }, 450);
    };

    const handleStaffRealtime = () => {
      void recheckProfileRef.current?.();
      scheduleSync();
    };

    const channel =
      authUser.appRole === 'demo'
        ? supabase
            .channel('cfs-demo-sync')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'demo_invoices' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'demo_invoice_payments' }, scheduleSync)
            .subscribe()
        : authUser.appRole === 'factory_manager'
        ? supabase
            .channel('cfs-factory-sync')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'production_status_logs' }, scheduleSync)
            .subscribe()
        : supabase
            .channel('cfs-workspace-sync')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_profiles' }, handleStaffRealtime)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'invoice_items' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'invoice_payments' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'production_status_logs' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'measurement_requests' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_notifications' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'warranties' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'warranty_complaints' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'service_charges' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'service_charge_payments' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'showrooms' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'company_settings' }, scheduleSync)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'product_templates' }, scheduleSync)
            .subscribe();

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (!lastSyncedAtRef.current || Date.now() - new Date(lastSyncedAtRef.current).getTime() > 15_000) {
        scheduleSync();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onVisibleOrFocusCleanup);

    function onVisibleOrFocusCleanup() {
      onFocusOrVisible();
    }

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      void supabase.removeChannel(channel);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onVisibleOrFocusCleanup);
    };
  }, [authStatus, authUser?.id, refreshWorkspaceData]);

  const formatInvoiceNo = (code: string, seq: number) => {
    return `CFS-${code}-${String(seq).padStart(6, '0')}`;
  };

  const getCurrentActorName = () => authUser?.name || activeStaff.name;

  const addActivity = (event: Omit<ActivityEvent, 'id'>) => {
    const sr = state.showrooms.find((s) => s.code === event.showroomCode);
    const inv = event.invoiceNo ? state.invoices.find((i) => i.invoiceNo === event.invoiceNo) : undefined;
    void logActivityDb({
      eventType: event.type,
      message: event.message,
      invoiceId: inv?.id || null,
      showroomId: sr?.id || null,
    }).then(() => refreshWorkspaceData({ silent: true }));
  };

  const startNewInvoice = (
    initialForm?: OrderForm,
    customer?: Customer,
    initialOtherItem?: OtherProductItem
  ) => {
    const showroomCode = activeShowroom.code || state.showrooms[0]?.code || 'DHK';
    const draftNo = `DRAFT-${showroomCode}-NEW`;
    const defaultCustomer = customer; // no auto-selected customer: staff must choose or add one
    const actor = getCurrentActorName();
    const today = localIsoDay();

    const newDraft: Invoice = {
      id: `draft-${Date.now()}`,
      invoiceNo: draftNo,
      showroomCode,
      staffName: actor,
      createdBy: actor,
      lastEditedBy: actor,
      lastEditedAt: formatAuditTimestamp(),
      invoiceDate: today,
      expectedDeliveryDate: localIsoDay(new Date(Date.now() + 7 * 86_400_000)),
      deliveryStatus: 'Pending',
      customerId: defaultCustomer?.id || '',
      customerName: defaultCustomer?.name || '',
      customerPhone: defaultCustomer?.phone || '',
      customerAddress: defaultCustomer?.address || '',
      customerEmail: defaultCustomer?.email || '',
      status: 'Draft',
      forms: initialForm ? [initialForm] : [],
      otherItems: initialOtherItem ? [initialOtherItem] : [],
      deliveryFee: 0,
      vatRate: state.settings.defaultVatRate,
      discount: 0,
      payments: [],
      paymentNotes: '',
      revisionLog: [],
    };

    setEditingInvoice(newDraft);
    setEditingBaselineSnapshot(JSON.stringify(newDraft));
    setActiveSection('create-invoice');
  };

  const openInvoiceDraft = (invoiceId: string) => {
    const found = state.invoices.find((i) => i.id === invoiceId);
    if (!found) return;
    if (!canAccessShowroomInvoice(role, activeShowroom.code, found.showroomCode)) {
      showToast(`Permission denied: You can only edit invoices from ${activeShowroom.code} showroom.`);
      return;
    }
    if (found.voided) {
      showToast('Voided invoices cannot be edited.');
      return;
    }
    const clone: Invoice = JSON.parse(JSON.stringify(found));
    setEditingInvoice(clone);
    setEditingBaselineSnapshot(JSON.stringify(clone));
    setActiveSection('create-invoice');
  };

  const openInvoiceDetail = (invoiceId: string) => {
    setSelectedInvoiceId(invoiceId);
    setActiveSection('invoice-detail');
  };

  const openCustomerProfile = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setActiveSection('customers');
  };

  const openWarrantyClaim = (warrantyId: string) => {
    setSelectedWarrantyId(warrantyId);
    setActiveSection('warranty');
  };

  const saveInvoice = async (
    invoice: Invoice,
    finalize: boolean,
    revisionReason?: string,
    initialAdvancePayment?: Omit<PaymentRecord, 'id' | 'receiptNo'>
  ): Promise<Invoice | null> => {
    const existing = state.invoices.find((i) => i.id === invoice.id);
    if (!canAccessShowroomInvoice(role, activeShowroom.code, invoice.showroomCode)) {
      showToast(`Permission denied: Staff can only edit invoices for ${activeShowroom.code} showroom.`);
      return null;
    }
    if (existing?.voided) {
      showToast('Voided invoices cannot be modified.');
      return null;
    }
    if (invoice.forms.length + (invoice.otherItems || []).length === 0) {
      showToast('Add at least one product before saving this invoice.');
      return null;
    }
    if (existing?.status === 'Finalized') {
      const before = computeInvoiceTotals(existing);
      const after = computeInvoiceTotals({ ...invoice, payments: existing.payments });
      if (after.grandTotal < before.grandTotal - 0.01 && before.paidAmount - after.grandTotal > 0.01) {
        showToast(`Not saved: the new total (${formatBDT(after.grandTotal)}) is less than the amount already paid (${formatBDT(before.paidAmount)}). Reverse the extra payment first.`);
        return null;
      }
    }

    const showroom = state.showrooms.find((sr) => sr.code === invoice.showroomCode);
    if (!showroom || !UUID_RE.test(showroom.id)) {
      showToast(`Showroom ${invoice.showroomCode} is not configured in the database.`);
      return null;
    }
    if (!authUser) {
      showToast('Authentication required.');
      return null;
    }

    const authorizedRefStaff = getAuthorizedReferringStaff({
      staff: state.staff,
      role,
      activeShowroomCode: activeShowroom.code,
      invoiceShowroomCode: invoice.showroomCode,
    });
    const refCheck = validateOtherItemsStaffReferences(
      invoice.otherItems || [],
      existing?.otherItems,
      authorizedRefStaff
    );
    if (!refCheck.ok) {
      showToast(refCheck.error);
      return null;
    }

    const wasFinalized = existing?.status === 'Finalized';
    if (wasFinalized && existing) {
      const nextFormIds = new Set(invoice.forms.map((f) => f.id));
      const missingForms = existing.forms.filter((f) => !nextFormIds.has(f.id)).length;
      const nextOtherIds = new Set((invoice.otherItems || []).map((item) => item.id));
      const missingOthers = (existing.otherItems || []).filter((item) => !nextOtherIds.has(item.id)).length;
      if (missingForms > 0 || missingOthers > 0) {
        showToast(
          'Silent product removal is disabled on finalized invoices. Use Authorized Removal with audit reason.'
        );
        return null;
      }
    }

    try {
      const lockId = existing?.id || invoice.id || 'new-invoice';
      const savedIds = await runMutation(`save-invoice:${lockId}`, async () => {
        // Ensure valid DB customer UUID (create customer row if user started on empty list)
        let customerId = invoice.customerId;
        if (!customerId || !UUID_RE.test(customerId)) {
          const staffNameMap = new Map(state.staff.map((m) => [m.id, m.name]));
          const custPayload = {
            name: invoice.customerName.trim(),
            phone: invoice.customerPhone.trim(),
            normalizedPhone: normalizeBangladeshiPhone(invoice.customerPhone) || undefined,
            address: invoice.customerAddress.trim(),
            email: invoice.customerEmail?.trim() || undefined,
          };
          const createdCust =
            role === 'demo' && authUser
              ? await createDemoCustomerDb(authUser.id, custPayload, staffNameMap)
              : await createCustomerDb(custPayload, staffNameMap);
          customerId = createdCust.id;
        }

        const normalizedForms = invoice.forms.map((f) => ({
          ...f,
          warrantyMonths: getEffectiveWarrantyMonths(f),
        }));
        const normalizedOtherItems = (invoice.otherItems || []).map((item) => ({
          ...item,
          warrantyMonths: getEffectiveWarrantyMonths(item),
        }));

        const diffSummary = summarizeInvoiceChanges(existing, invoice);
        const autoReason =
          revisionReason?.trim() ||
          (diffSummary.length > 0 ? `Updated ${diffSummary.join(', ')}` : undefined);

        const advanceToPost =
          !wasFinalized && finalize && invoice.payments.length === 0 && initialAdvancePayment && initialAdvancePayment.amount > 0
            ? initialAdvancePayment
            : undefined;

        const draftPlannedAdvance =
          !wasFinalized && !finalize && invoice.payments.length === 0
            ? initialAdvancePayment && initialAdvancePayment.amount > 0
              ? {
                  amount: initialAdvancePayment.amount,
                  method: initialAdvancePayment.method,
                }
              : invoice.plannedAdvance && invoice.plannedAdvance.amount > 0
              ? invoice.plannedAdvance
              : undefined
            : undefined;

        const res =
          role === 'demo'
            ? await saveDemoInvoiceDb({
                ownerId: authUser.id,
                invoice: {
                  ...invoice,
                  customerId,
                  forms: normalizedForms,
                  otherItems: normalizedOtherItems,
                  plannedAdvance: draftPlannedAdvance,
                },
                existing,
                showroomId: showroom.id,
                finalize,
                revisionReason: autoReason,
                initialAdvancePayment: advanceToPost,
              })
            : await saveInvoiceDb({
                invoice: {
                  ...invoice,
                  customerId,
                  forms: normalizedForms,
                  otherItems: normalizedOtherItems,
                  plannedAdvance: draftPlannedAdvance,
                },
                existing,
                showroomId: showroom.id,
                actorId: authUser.id,
                finalize,
                revisionReason: autoReason,
                initialAdvancePayment: advanceToPost,
              });

        return res;
      });

      const freshDataset =
        role === 'demo'
          ? await loadDemoWorkspaceDataset(authUser.id, authUser.name)
          : await loadWorkspaceDataset(role);
      setState({
        showrooms: freshDataset.showrooms,
        staff: freshDataset.staff,
        customers: freshDataset.customers,
        invoices: freshDataset.invoices,
        warranties: freshDataset.warranties,
        serviceCharges: freshDataset.serviceCharges,
        products: freshDataset.products,
        activities: freshDataset.activities,
        settings: freshDataset.settings,
      });
      setLastSyncedAt(freshDataset.syncedAt);
      setDataError(null);

      const savedInvoice = freshDataset.invoices.find((i) => i.id === savedIds.invoiceId) || null;
      if (savedInvoice) {
        const clone: Invoice = JSON.parse(JSON.stringify(savedInvoice));
        setEditingInvoice(clone);
        setEditingBaselineSnapshot(JSON.stringify(clone));
        setSelectedInvoiceId(savedInvoice.id);
      }

      if (!wasFinalized && !finalize && initialAdvancePayment && initialAdvancePayment.amount > 0) {
        showToast(
          `Draft ${savedIds.invoiceNo} saved. Finalize the invoice to record the advance payment and issue an official receipt.`
        );
      } else {
        showToast(
          wasFinalized
            ? `Changes saved to finalized invoice ${savedIds.invoiceNo}.`
            : finalize
            ? `Invoice ${savedIds.invoiceNo} finalized — official number assigned by database.`
            : `Draft ${savedIds.invoiceNo} saved.`
        );
      }
      return savedInvoice;
    } catch (err) {
      if (err instanceof ConcurrencyConflictError) {
        await refreshWorkspaceData({ silent: true });
      }
      showToast(friendlySupabaseError(err, 'Could not save invoice changes. Please try again.'));
      return null;
    }
  };

  const authorizedRemoveFormFromInvoice = async (
    invoiceId: string,
    formId: string,
    reason: string
  ): Promise<boolean> => {
    if (role !== 'admin') {
      showToast('Permission denied: Only Central Admin can remove products from a finalized invoice.');
      return false;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) {
      showToast('Enter a mandatory correction reason before removing a finalized item.');
      return false;
    }
    const target = state.invoices.find((i) => i.id === invoiceId);
    if (!target || target.voided) return false;
    if (target.forms.length + (target.otherItems?.length || 0) <= 1) {
      showToast('A finalized invoice must retain at least one product item (or Void the invoice instead).');
      return false;
    }
    const removedForm = target.forms.find((f) => f.id === formId);
    if (!removedForm || !UUID_RE.test(formId)) return false;

    try {
      await runMutation(`remove-item:${formId}`, () => removeFinalizedItemDb(formId, cleanReason));
      const fresh = await loadWorkspaceDataset(role);
      setState((prev) => ({ ...prev, ...fresh }));
      setLastSyncedAt(fresh.syncedAt);
      const updatedTarget = fresh.invoices.find((i) => i.id === invoiceId);
      if (updatedTarget && editingInvoice?.id === invoiceId) {
        const clone: Invoice = JSON.parse(JSON.stringify(updatedTarget));
        setEditingInvoice(clone);
        setEditingBaselineSnapshot(JSON.stringify(clone));
      }
      showToast(`Authorized removal of ${removedForm.productName} logged to audit history.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not remove finalized item.'));
      return false;
    }
  };

  const authorizedRemoveOtherItemFromInvoice = async (
    invoiceId: string,
    itemId: string,
    reason: string
  ): Promise<boolean> => {
    if (role !== 'admin') {
      showToast('Permission denied: Only Central Admin can remove products from a finalized invoice.');
      return false;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) {
      showToast('Enter a mandatory correction reason before removing a finalized item.');
      return false;
    }
    const target = state.invoices.find((i) => i.id === invoiceId);
    if (!target || target.voided) return false;
    if (target.forms.length + (target.otherItems?.length || 0) <= 1) {
      showToast('A finalized invoice must retain at least one product item (or Void the invoice instead).');
      return false;
    }
    const removedItem = (target.otherItems || []).find((item) => item.id === itemId);
    if (!removedItem || !UUID_RE.test(itemId)) return false;

    try {
      await runMutation(`remove-item:${itemId}`, () => removeFinalizedItemDb(itemId, cleanReason));
      const fresh = await loadWorkspaceDataset(role);
      setState((prev) => ({ ...prev, ...fresh }));
      setLastSyncedAt(fresh.syncedAt);
      const updatedTarget = fresh.invoices.find((i) => i.id === invoiceId);
      if (updatedTarget && editingInvoice?.id === invoiceId) {
        const clone: Invoice = JSON.parse(JSON.stringify(updatedTarget));
        setEditingInvoice(clone);
        setEditingBaselineSnapshot(JSON.stringify(clone));
      }
      showToast(`Authorized removal of ${removedItem.productName} logged to audit history.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not remove finalized item.'));
      return false;
    }
  };

  const addPaymentToInvoice = async (
    invoiceId: string,
    payment: Omit<PaymentRecord, 'id' | 'receiptNo'>
  ): Promise<boolean> => {
    const existingTarget = state.invoices.find((i) => i.id === invoiceId);
    if (!existingTarget) return false;
    if (!canAccessShowroomInvoice(role, activeShowroom.code, existingTarget.showroomCode)) {
      showToast(`Permission denied: You can only record payments for ${activeShowroom.code} showroom.`);
      return false;
    }
    if (existingTarget.voided) {
      showToast('Cannot record payments on a voided invoice.');
      return false;
    }
    if (existingTarget.status !== 'Finalized') {
      showToast('Finalize the invoice before recording official payments.');
      return false;
    }

    try {
      await runMutation(`pay-invoice:${invoiceId}`, () =>
        role === 'demo'
          ? recordDemoPaymentDb({
              invoiceId,
              amount: payment.amount,
              method: payment.method,
              stage: payment.stage || null,
              paymentDate: payment.date,
              note: payment.note,
            })
          : recordInvoicePaymentDb({
              invoiceId,
              amount: payment.amount,
              method: payment.method,
              stage: payment.stage || null,
              paymentDate: payment.date,
              note: payment.note,
            })
      );
      await refreshWorkspaceData({ silent: true });
      showToast('Payment recorded and 80mm receipt ready.');
      return true;
    } catch (err) {
      await refreshWorkspaceData({ silent: true });
      showToast(friendlySupabaseError(err, 'Payment could not be recorded.'));
      return false;
    }
  };

  const editInvoicePayment = async (
    invoiceId: string,
    paymentId: string,
    updates: {
      amount: number;
      method: string;
      stage?: PaymentRecord['stage'];
      note: string;
    },
    reason: string
  ): Promise<boolean> => {
    const existingTarget =
      (editingInvoice?.id === invoiceId ? editingInvoice : null) ||
      state.invoices.find((i) => i.id === invoiceId);
    if (!existingTarget) return false;
    if (!canAccessShowroomInvoice(role, activeShowroom.code, existingTarget.showroomCode)) {
      showToast(`Permission denied: You can only edit payments for ${activeShowroom.code} showroom.`);
      return false;
    }
    if (existingTarget.voided) {
      showToast('Cannot edit payments on a voided invoice.');
      return false;
    }
    if (existingTarget.status !== 'Finalized') {
      showToast('Draft advance is edited directly in the Advance Payment section.');
      return false;
    }

    try {
      const updatedPayment = await runMutation(`edit-pay:${invoiceId}:${paymentId}`, () =>
        role === 'demo'
          ? editDemoPaymentDb({
              paymentId,
              amount: updates.amount,
              method: updates.method,
              stage: updates.stage || null,
              note: updates.note,
            })
          : editInvoicePaymentDb({
              paymentId,
              amount: updates.amount,
              method: updates.method,
              stage: updates.stage || null,
              note: updates.note,
              reason,
            })
      );

      setEditingInvoice((prev) =>
        prev && prev.id === invoiceId
          ? {
              ...prev,
              payments: prev.payments.map((p) => (p.id === paymentId ? updatedPayment : p)),
            }
          : prev
      );
      setEditingBaselineSnapshot((prevSnap) => {
        if (!prevSnap) return prevSnap;
        try {
          const parsed = JSON.parse(prevSnap) as Invoice;
          if (parsed.id !== invoiceId) return prevSnap;
          return JSON.stringify({
            ...parsed,
            payments: parsed.payments.map((p) => (p.id === paymentId ? updatedPayment : p)),
          });
        } catch {
          return prevSnap;
        }
      });

      await refreshWorkspaceData({ silent: true });
      showToast(`Payment ${updatedPayment.receiptNo} updated to ${formatBDT(updatedPayment.amount)}.`);
      return true;
    } catch (err) {
      await refreshWorkspaceData({ silent: true });
      showToast(friendlySupabaseError(err, 'Payment could not be updated.'));
      return false;
    }
  };

  const updateInvoiceDelivery = async (
    invoiceId: string,
    deliveryDate: string,
    status: Invoice['deliveryStatus'],
    deliveryNotes?: string,
    expectedDeliveryDate?: string
  ): Promise<boolean> => {
    const existingTarget = state.invoices.find((i) => i.id === invoiceId);
    if (!existingTarget) return false;
    if (!canAccessShowroomInvoice(role, activeShowroom.code, existingTarget.showroomCode)) {
      showToast(`Permission denied: You can only update deliveries for ${activeShowroom.code} showroom.`);
      return false;
    }
    const deliveryGate = canDeliverInvoiceProducts(
      existingTarget,
      role,
      status,
      existingTarget.deliveryStatus
    );
    if (!deliveryGate.allowed) {
      showToast(deliveryGate.reason || 'Factory Manager must mark production Completed before delivery.');
      return false;
    }

    try {
      await runMutation(`del-inv:${invoiceId}`, () =>
        role === 'demo'
          ? updateDemoDeliveryDb({
              invoiceId,
              deliveryDate,
              status,
              deliveryNotes,
              expectedDeliveryDate,
            })
          : updateInvoiceDeliveryDb({
              invoiceId,
              deliveryDate,
              status,
              deliveryNotes,
              expectedDeliveryDate,
              isFinalized: existingTarget.status === 'Finalized',
            })
      );
      await refreshWorkspaceData({ silent: true });
      showToast(`Delivery status updated to ${status}.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update invoice delivery.'));
      return false;
    }
  };

  const updateFormDelivery = async (
    invoiceId: string,
    formId: string,
    deliveryDate: string,
    status: Invoice['deliveryStatus'],
    deliveryNote?: string
  ): Promise<boolean> => {
    const existingTarget = state.invoices.find((i) => i.id === invoiceId);
    if (!existingTarget) return false;
    if (!canAccessShowroomInvoice(role, activeShowroom.code, existingTarget.showroomCode)) {
      showToast(`Permission denied: You can only update deliveries for ${activeShowroom.code} showroom.`);
      return false;
    }
    const existingItemStatus =
      existingTarget.forms.find((f) => f.id === formId)?.deliveryStatus ||
      (existingTarget.otherItems || []).find((o) => o.id === formId)?.deliveryStatus ||
      existingTarget.deliveryStatus;
    const deliveryGate = canDeliverInvoiceProducts(
      existingTarget,
      role,
      status,
      existingItemStatus
    );
    if (!deliveryGate.allowed) {
      showToast(deliveryGate.reason || 'Factory Manager must mark production Completed before delivery.');
      return false;
    }

    try {
      await runMutation(`del-item:${formId}`, () =>
        role === 'demo'
          ? updateDemoItemDeliveryDb({
              itemId: formId,
              deliveryDate,
              status,
              deliveryNote,
            })
          : updateItemDeliveryDb({
              itemId: formId,
              deliveryDate,
              status,
              deliveryNote,
              isFinalized: existingTarget.status === 'Finalized',
            })
      );
      await refreshWorkspaceData({ silent: true });
      showToast(`Product delivery status updated to ${status}.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update product delivery status.'));
      return false;
    }
  };

  const updateOtherItemDelivery = async (
    invoiceId: string,
    itemId: string,
    deliveryDate: string,
    status: Invoice['deliveryStatus'],
    deliveryNote?: string
  ): Promise<boolean> => {
    return updateFormDelivery(invoiceId, itemId, deliveryDate, status, deliveryNote);
  };

  const updateInvoiceRevision = async (
    invoiceId: string,
    updates: InvoiceRevisionUpdates,
    revisionReason: string
  ): Promise<boolean> => {
    const existingTarget = state.invoices.find((i) => i.id === invoiceId);
    if (!existingTarget) return false;
    if (!canAccessShowroomInvoice(role, activeShowroom.code, existingTarget.showroomCode)) {
      showToast(`Permission denied: You can only revise invoices from ${activeShowroom.code} showroom.`);
      return false;
    }

    try {
      await runMutation(`rev-inv:${invoiceId}`, () =>
        updateInvoiceRevisionDb({
          invoice: existingTarget,
          updates: updates as Record<string, unknown>,
          reason: revisionReason,
        })
      );
      await refreshWorkspaceData({ silent: true });
      showToast('Invoice revision saved to history.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not save invoice revision.'));
      return false;
    }
  };

  const voidInvoice = async (invoiceId: string, reason: string): Promise<boolean> => {
    if (!canPerformPermission(role, 'void_or_delete_invoice')) {
      showToast('Permission denied: only Central Admin can void invoices.');
      return false;
    }

    try {
      await runMutation(`void-inv:${invoiceId}`, () => voidInvoiceDb(invoiceId, reason));
      await refreshWorkspaceData({ silent: true });
      showToast('Invoice marked as Voided by Admin.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not void invoice.'));
      return false;
    }
  };

  const deleteDraftInvoice = async (invoiceId: string): Promise<boolean> => {
    if (!canPerformPermission(role, 'delete_draft_invoice')) {
      showToast('Permission denied: you cannot delete draft invoices.');
      return false;
    }
    const target = state.invoices.find((i) => i.id === invoiceId);
    if (!target || target.status !== 'Draft') {
      showToast('Only Draft invoices can be deleted. Finalized invoices must be Voided.');
      return false;
    }

    try {
      await runMutation(`del-draft:${invoiceId}`, () =>
        role === 'demo' ? deleteDemoDraftDb(invoiceId) : deleteDraftInvoiceDb(invoiceId)
      );
      if (role !== 'demo') {
        await logActivityDb({
          eventType: 'admin',
          message: `deleted draft invoice ${target.invoiceNo}`,
          showroomId: state.showrooms.find((s) => s.code === target.showroomCode)?.id || null,
        });
      }
      await refreshWorkspaceData({ silent: true });
      setActiveSection('invoices');
      showToast(`Draft invoice ${target.invoiceNo} deleted.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not delete draft invoice.'));
      return false;
    }
  };

  const saveShowroom = async (showroom: Omit<Showroom, 'id'> & { id?: string }): Promise<boolean> => {
    const existing = showroom.id ? state.showrooms.find((s) => s.id === showroom.id) : undefined;
    try {
      await runMutation(`save-sr:${showroom.id || showroom.code}`, () =>
        saveShowroomDb(showroom, existing?.updatedAtIso)
      );
      await refreshWorkspaceData({ silent: true });
      showToast(`Showroom ${showroom.name} (${showroom.code}) saved.`);
      return true;
    } catch (err) {
      if (err instanceof ConcurrencyConflictError) {
        await refreshWorkspaceData({ silent: true });
      }
      showToast(friendlySupabaseError(err, 'Could not save showroom.'));
      return false;
    }
  };

  const staffOpsInFlightRef = useRef<Set<string>>(new Set());
  const NOT_PROVISIONED_MSG =
    'This record is not provisioned in Supabase, so it cannot be changed here.';

  const createStaff = async (input: CreateStaffInput): Promise<StaffMember | null> => {
    if (!canPerformPermission(role, 'create_staff_account')) {
      showToast('Permission denied: only Central Admin can create staff accounts.');
      return null;
    }
    const result = await invokeAdminFunction<{ ok: true; profile: StaffProfileRow }>(
      'admin-create-staff',
      {
        name: input.name.trim(),
        username: input.username.trim().toLowerCase(),
        email: input.email.trim().toLowerCase(),
        appRole: input.appRole,
        roleTitle: input.roleTitle.trim(),
        showroomCode: input.showroomCode,
        status: input.status,
        initialPassword: input.initialPassword,
      }
    );
    if (!result.ok) {
      showToast(`Account not created: ${result.error}`);
      return null;
    }

    const profile = result.data.profile;
    const created = staffFromProfileRow(profile, profile.showroom_code ?? '');
    await logActivityDb({
      eventType: 'admin',
      message: `created ${created.appRole} account for ${created.name} (${created.email})${
        created.appRole === 'staff' ? ` assigned to ${created.showroomCode}` : ''
      }`,
      showroomId: state.showrooms.find((s) => s.code === created.showroomCode)?.id || null,
    });
    await refreshWorkspaceData({ silent: true });
    showToast(`Account created for ${created.name}. Share credentials securely.`);
    return created;
  };

  const adminResetStaffPassword = async (staffId: string, newPassword: string): Promise<boolean> => {
    if (!canPerformPermission(role, 'reset_staff_password')) {
      showToast('Permission denied: only Central Admin can reset staff passwords.');
      return false;
    }
    const target = state.staff.find((s) => s.id === staffId);
    if (!target) return false;
    if (!UUID_RE.test(staffId)) {
      showToast(NOT_PROVISIONED_MSG);
      return false;
    }

    const result = await invokeAdminFunction<{ ok: true; passwordUpdatedAt: string | null; warning?: string }>(
      'admin-reset-password',
      { staffId, newPassword }
    );
    if (!result.ok) {
      showToast(`Password not changed: ${result.error}`);
      return false;
    }

    await logActivityDb({
      eventType: 'admin',
      message: `reset login password for ${target.name} (${target.email})`,
      showroomId: state.showrooms.find((s) => s.code === target.showroomCode)?.id || null,
    });
    await refreshWorkspaceData({ silent: true });
    showToast(
      result.data.warning
        ? result.data.warning
        : `Password updated for ${target.name}. Logged in audit history.`
    );
    return true;
  };

  const assignStaffShowroom = async (staffId: string, showroomCode: string): Promise<boolean> => {
    if (!canPerformPermission(role, 'assign_staff_showroom')) {
      showToast('Permission denied: Staff cannot change showroom assignments.');
      return false;
    }
    const target = state.staff.find((s) => s.id === staffId);
    if (!target) return false;
    if (!UUID_RE.test(staffId)) {
      showToast(NOT_PROVISIONED_MSG);
      return false;
    }
    if (target.appRole !== 'staff') {
      showToast('Only Staff accounts have a showroom assignment.');
      return false;
    }
    const opKey = `assign:${staffId}`;
    if (staffOpsInFlightRef.current.has(opKey)) return false;
    staffOpsInFlightRef.current.add(opKey);
    try {
      const { data: showroom, error: showroomError } = await supabase
        .from('showrooms')
        .select('id, code, status')
        .eq('code', showroomCode)
        .maybeSingle();
      if (showroomError || !showroom) {
        showToast('Showroom not changed: the selected showroom was not found in the database.');
        return false;
      }
      if (showroom.status !== 'Active') {
        showToast('Showroom not changed: the selected showroom is inactive.');
        return false;
      }

      const { data: updated, error: updateError } = await supabase
        .from('staff_profiles')
        .update({ showroom_id: showroom.id })
        .eq('id', staffId)
        .eq('role', 'staff')
        .select('id')
        .maybeSingle();
      if (updateError || !updated) {
        showToast('Showroom not changed: the update was rejected by the database.');
        return false;
      }

      await refreshWorkspaceData({ silent: true });
      showToast(`Assigned showroom updated to ${showroom.code}.`);
      return true;
    } finally {
      staffOpsInFlightRef.current.delete(opKey);
    }
  };

  const refreshPhase2 = async (): Promise<void> => {
    const targetRole = authUser?.appRole;
    if (!targetRole) return;
    try {
      const p2 = await loadPhase2Dataset(targetRole);
      setPhase2({ ready: p2.ready, attendance: p2.attendance, documents: p2.documents, deletedKeys: p2.deletedKeys, notifications: p2.notifications });
    } catch {
      // keep previous data
    }
  };

  const deleteStaffAccount = async (staffId: string): Promise<boolean> => {
    if (role !== 'admin') {
      showToast('Permission denied: only Central Admin can delete accounts.');
      return false;
    }
    const target = state.staff.find((s) => s.id === staffId);
    if (!target || !UUID_RE.test(staffId)) {
      showToast(NOT_PROVISIONED_MSG);
      return false;
    }
    if (authUser && staffId === authUser.id) {
      showToast('You cannot delete your own account.');
      return false;
    }
    const opKey = `delete:${staffId}`;
    if (staffOpsInFlightRef.current.has(opKey)) return false;
    staffOpsInFlightRef.current.add(opKey);
    try {
      const result = await invokeAdminFunction<{ ok: true; name: string | null }>('admin-delete-staff', { staffId });
      if (!result.ok) {
        showToast(`Account not deleted: ${result.error}`);
        return false;
      }
      await refreshWorkspaceData({ silent: true });
      showToast(`${target.name}'s account was permanently deleted. Their past records are kept.`);
      return true;
    } finally {
      staffOpsInFlightRef.current.delete(opKey);
    }
  };

  const deleteShowroom = async (showroomId: string): Promise<boolean> => {
    if (role !== 'admin') {
      showToast('Permission denied: only Central Admin can delete a showroom.');
      return false;
    }
    const target = state.showrooms.find((s) => s.id === showroomId);
    if (!target || !UUID_RE.test(showroomId)) {
      showToast(NOT_PROVISIONED_MSG);
      return false;
    }
    try {
      await runMutation(`delete-sr:${showroomId}`, () => deleteShowroomDb(showroomId));
      await refreshWorkspaceData({ silent: true });
      showToast(`Showroom ${target.name} (${target.code}) was deleted.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not delete the showroom.'));
      return false;
    }
  };

  const resetShowroomLocation = async (showroomId: string): Promise<boolean> => {
    try {
      await resetShowroomLocationDb(showroomId);
      await refreshWorkspaceData({ silent: true });
      showToast('Attendance location cleared. Staff can confirm it again.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not reset the showroom location.'));
      return false;
    }
  };

  const saveShowroomLocation = async (input: {
    showroomId: string;
    latitude: number;
    longitude: number;
    radiusM: number;
    codeRequired: boolean;
  }): Promise<boolean> => {
    try {
      await setShowroomLocationDb(input);
      await refreshWorkspaceData({ silent: true });
      showToast('Showroom attendance location saved.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not save the showroom location.'));
      return false;
    }
  };

  const markMyAttendance = async (code: string): Promise<boolean> => {
    try {
      const fix = await getCurrentPosition();
      await markMyAttendanceDb({ fix, code });
      await refreshPhase2();
      showToast('Attendance recorded. Have a good day!');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not record attendance.');
      return false;
    }
  };

  const setAttendanceForStaff = async (staffId: string, date: string, status: AttendanceStatus, note: string): Promise<boolean> => {
    try {
      await adminSetAttendanceDb({ staffId, date, status, note });
      await refreshPhase2();
      showToast('Attendance updated.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update attendance.'));
      return false;
    }
  };

  const setWeeklyOff = async (staffId: string, from: string, days: number[]): Promise<boolean> => {
    try {
      await adminSetWeeklyOffDb(staffId, from, days);
      await refreshWorkspaceData({ silent: true });
      showToast('Weekly off days saved.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not save weekly off days.'));
      return false;
    }
  };

  const reviewAttendance = async (id: string, decision: 'approved' | 'rejected', note: string): Promise<boolean> => {
    try {
      await adminReviewAttendanceDb(id, decision, note);
      await refreshPhase2();
      showToast(decision === 'approved' ? 'Attendance approved.' : 'Attendance rejected (counted as absent).');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not review attendance.'));
      return false;
    }
  };

  const rememberStoredDocument = (doc: StoredDocument) => {
    setPhase2((prev) => ({
      ...prev,
      documents: [doc, ...prev.documents.filter((d) => d.docKey !== doc.docKey)],
      deletedKeys: doc.deletedAt
        ? Array.from(new Set([...prev.deletedKeys, doc.docKey]))
        : prev.deletedKeys.filter((k) => k !== doc.docKey),
    }));
  };

  const deleteStoredDocument = async (docKey: string, reason: string): Promise<boolean> => {
    try {
      const doc = await deleteStoredDocumentDb(docKey, reason);
      rememberStoredDocument(doc);
      await refreshPhase2();
      showToast(`${doc.number} deleted. The Admin has been notified.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not delete the document.'));
      return false;
    }
  };

  const restoreStoredDocument = async (docKey: string): Promise<boolean> => {
    try {
      const doc = await restoreStoredDocumentDb(docKey);
      rememberStoredDocument(doc);
      showToast(`${doc.number} restored.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not restore the document.'));
      return false;
    }
  };

  const markAlertsRead = async (ids?: string[]): Promise<void> => {
    if (!authUser || (role !== 'admin' && role !== 'staff')) return;
    const targets = ids ?? phase2.notifications.filter((n) => !n.isRead).map((n) => n.id);
    if (targets.length === 0) return;
    try {
      await markNotificationsReadDb(targets, authUser.id);
      setPhase2((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (targets.includes(n.id) ? { ...n, isRead: true } : n)),
      }));
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update alerts.'));
    }
  };

  const toggleStaffStatus = async (staffId: string): Promise<void> => {
    if (!canPerformPermission(role, 'toggle_staff_status')) {
      showToast('Permission denied: only Central Admin can activate or deactivate accounts.');
      return;
    }
    const target = state.staff.find((s) => s.id === staffId);
    if (!target) return;
    if (!UUID_RE.test(staffId)) {
      showToast(NOT_PROVISIONED_MSG);
      return;
    }
    if (authUser && staffId === authUser.id) {
      showToast('You cannot deactivate your own account.');
      return;
    }
    const opKey = `status:${staffId}`;
    if (staffOpsInFlightRef.current.has(opKey)) return;
    staffOpsInFlightRef.current.add(opKey);
    try {
      const nextStatus: 'Active' | 'Inactive' = target.status === 'Active' ? 'Inactive' : 'Active';
      const { data: updated, error: updateError } = await supabase
        .from('staff_profiles')
        .update({ status: nextStatus })
        .eq('id', staffId)
        .select('status')
        .maybeSingle();
      if (updateError || !updated) {
        showToast('Status not changed: the update was rejected by the database.');
        return;
      }

      const confirmedStatus: 'Active' | 'Inactive' = updated.status === 'Inactive' ? 'Inactive' : 'Active';
      await logActivityDb({
        eventType: 'admin',
        message: `${confirmedStatus === 'Inactive' ? 'deactivated' : 'activated'} account for ${target.name}`,
        showroomId: state.showrooms.find((s) => s.code === target.showroomCode)?.id || null,
      });
      await refreshWorkspaceData({ silent: true });
      showToast(`Account ${confirmedStatus === 'Inactive' ? 'deactivated' : 'activated'} for ${target.name}.`);
    } finally {
      staffOpsInFlightRef.current.delete(opKey);
    }
  };

  const applyVerifiedStaff = (verified: StaffMember) => {
    authUserIdRef.current = verified.id;
    setAuthUser(verified);
    setAuthError(null);
    setAuthStatus('authenticated');
    void refreshWorkspaceData({ verifiedRole: verified.appRole, verifiedName: verified.name });
  };

  const clearAuthState = (message?: string | null) => {
    authUserIdRef.current = null;
    refreshSeqRef.current += 1;
    clearSignedUrlCache();
    inMemoryCredentialsRef.current = {};
    setSessionCredentialIds([]);
    setAuthUser(null);
    if (message !== undefined) setAuthError(message);
    setAuthStatus('unauthenticated');
    setDataLoading(false);
    setIsRefreshing(false);
    setDataError(null);
    lastSyncedAtRef.current = null;
    setLastSyncedAt(null);
    setState(EMPTY_WORKSPACE_STATE);
    setFactoryOrders([]);
    setDailyNotices(null);
    setPhase2({ ready: false, attendance: [], documents: [], deletedKeys: [], notifications: [] });
    setEditingInvoice(null);
    setEditingBaselineSnapshot(null);
    setEditingFormId(null);
    setPendingLeaveConfirm(null);
    setPrintModal(null);
    setSelectedInvoiceId('');
    setSelectedCustomerId(null);
    setSelectedWarrantyId(null);
    setActiveSection('dashboard');
    setToastMessage(null);
  };

  const restoreSession = async (session: Session | null) => {
    const seq = ++authRequestSeqRef.current;
    if (!session?.user) {
      clearAuthState(null);
      return;
    }
    const result = await fetchVerifiedStaffProfile(session.user.id);
    if (seq !== authRequestSeqRef.current) return;
    if (!result.ok) {
      await supabase.auth.signOut({ scope: 'local' });
      if (seq !== authRequestSeqRef.current) return;
      clearAuthState(result.error);
      return;
    }
    applyVerifiedStaff(result.staff);
    restoreLastScreen(result.staff.id);
  };

  /** After a page refresh, return to the screen this user was on. */
  const restoreLastScreen = (userId: string) => {
    let saved: { uid?: string; section?: NavSection; inv?: string; cust?: string | null; war?: string | null } | null = null;
    try {
      saved = JSON.parse(window.sessionStorage.getItem(LAST_SCREEN_KEY) || 'null');
    } catch {
      saved = null;
    }
    if (!saved?.section || saved.uid !== userId) {
      setActiveSection('dashboard');
      return;
    }
    // The invoice editor's unsaved contents do not survive a refresh, so show the invoice list instead.
    const section: NavSection = ['create-invoice', 'bed-form', 'sofa-form'].includes(saved.section) ? 'invoices' : saved.section;
    const snap = { section, inv: saved.inv ?? '', cust: saved.cust ?? null, war: saved.war ?? null };
    window.history.replaceState({ cfs: true, ...snap }, '');
    setSelectedInvoiceId(snap.inv);
    setSelectedCustomerId(snap.cust);
    setSelectedWarrantyId(snap.war);
    setActiveSection(section);
  };
  const restoreSessionRef = useRef(restoreSession);
  restoreSessionRef.current = restoreSession;
  const clearAuthStateRef = useRef(clearAuthState);
  clearAuthStateRef.current = clearAuthState;

  useEffect(() => {
    let cancelled = false;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!cancelled) void restoreSessionRef.current(data.session);
      })
      .catch(() => {
        if (!cancelled) clearAuthStateRef.current();
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN') {
        if (loginInFlightRef.current) return;
        if (session?.user && session.user.id === authUserIdRef.current) return;
        setTimeout(() => {
          if (!cancelled) void restoreSessionRef.current(session);
        }, 0);
      } else if (event === 'SIGNED_OUT') {
        if (loginInFlightRef.current) return;
        setTimeout(() => {
          if (cancelled) return;
          authRequestSeqRef.current += 1;
          clearAuthStateRef.current();
        }, 0);
      }
    });

    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      supabase.auth.getSession().then(({ data }) => {
        if (cancelled) return;
        if (!data.session) {
          authRequestSeqRef.current += 1;
          clearAuthStateRef.current();
        } else if (data.session.user.id !== authUserIdRef.current) {
          void restoreSessionRef.current(data.session);
        }
      });
    };
    window.addEventListener('pageshow', onPageShow);

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !authUser) return;
    const userId = authUser.id;
    let running = false;
    const recheck = async () => {
      if (running || loginInFlightRef.current || authUserIdRef.current !== userId) return;
      running = true;
      try {
        const result = await fetchVerifiedStaffProfile(userId);
        if (authUserIdRef.current !== userId) return;
        if (result.ok) {
          if (
            result.staff.appRole !== authUser.appRole ||
            result.staff.showroomCode !== authUser.showroomCode ||
            result.staff.name !== authUser.name
          ) {
            applyVerifiedStaff(result.staff);
          }
        } else if (!result.transient) {
          authRequestSeqRef.current += 1;
          await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          clearAuthStateRef.current(result.error);
        }
      } finally {
        running = false;
      }
    };
    recheckProfileRef.current = recheck;
    const timer = window.setInterval(() => void recheck(), 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void recheck();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      recheckProfileRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStatus, authUser]);

  const authenticateLogin = async (
    email: string,
    password: string,
    expectedRole: UserRole
  ): Promise<LoginAttemptResult> => {
    loginInFlightRef.current = true;
    const seq = ++authRequestSeqRef.current;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error || !data.user) {
        // Distinguish connectivity/server problems from genuinely wrong credentials.
        const status = (error as { status?: number } | null)?.status;
        const name = (error as { name?: string } | null)?.name || '';
        const msg = (error?.message || '').toLowerCase();
        const isNetwork =
          name === 'AuthRetryableFetchError' ||
          !status ||
          status >= 500 ||
          status === 429 ||
          msg.includes('failed to fetch') ||
          msg.includes('network');
        if (error && isNetwork) {
          return {
            ok: false,
            error:
              status === 429
                ? 'Too many sign-in attempts. Please wait a minute and try again.'
                : "Can't reach the server. Check your internet connection and try again.",
          };
        }
        return { ok: false, error: 'Invalid login email or password.' };
      }

      const result = await fetchVerifiedStaffProfile(data.user.id);
      if (!result.ok) {
        await supabase.auth.signOut({ scope: 'local' });
        return { ok: false, error: result.error };
      }

      const roleMatches =
        result.staff.appRole === expectedRole ||
        (expectedRole === 'staff' && result.staff.appRole === 'demo');

      if (!roleMatches) {
        await supabase.auth.signOut({ scope: 'local' });
        return {
          ok: false,
          error:
            expectedRole === 'admin'
              ? 'This account is not authorized for Admin Login.'
              : expectedRole === 'factory_manager'
              ? 'This account is not authorized for Factory Manager Login.'
              : 'This account is not authorized for Staff Login. Choose Admin or Factory Manager Login.',
        };
      }

      if (seq !== authRequestSeqRef.current) {
        return { ok: false, error: 'Sign-in was interrupted. Please try again.' };
      }

      applyVerifiedStaff(result.staff);
      setActiveSection('dashboard');

      showToast(
        result.staff.appRole === 'admin'
          ? 'Signed in to Central Admin Console'
          : result.staff.appRole === 'factory_manager'
          ? 'Signed in to Factory Production Console'
          : result.staff.appRole === 'demo'
          ? 'Signed in to Isolated Demo / Training Mode'
          : `Signed in to ${result.staff.showroomCode} Showroom`
      );

      return { ok: true, user: result.staff };
    } catch {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      return { ok: false, error: 'Unable to sign in right now. Please try again.' };
    } finally {
      loginInFlightRef.current = false;
    }
  };

  const signOut = async (): Promise<{ ok: boolean; error?: string }> => {
    authRequestSeqRef.current += 1;
    let errorMessage: string | undefined;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        const local = await supabase.auth.signOut({ scope: 'local' });
        errorMessage = local.error
          ? 'Sign-out failed. Please try again.'
          : 'Signed out on this device, but the server could not be reached to revoke the session.';
      }
    } catch {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      errorMessage = 'Signed out on this device, but the server could not be reached to revoke the session.';
    }
    clearAuthState(null);
    return errorMessage ? { ok: false, error: errorMessage } : { ok: true };
  };

  const addCustomer = async (customer: Omit<Customer, 'id'>): Promise<Customer | null> => {
    try {
      const staffNameMap = new Map(state.staff.map((m) => [m.id, m.name]));
      const custInput = {
        ...customer,
        phone: customer.phone.trim(),
        normalizedPhone:
          customer.normalizedPhone || normalizeBangladeshiPhone(customer.phone.trim()) || undefined,
      };
      const created = await runMutation('create-customer', () =>
        role === 'demo' && authUser
          ? createDemoCustomerDb(authUser.id, custInput, staffNameMap)
          : createCustomerDb(custInput, staffNameMap)
      );
      await refreshWorkspaceData({ silent: true });
      showToast(
        role === 'demo'
          ? `Demo customer ${created.name} saved to practice sandbox.`
          : `Customer ${created.name} saved to shared database.`
      );
      return created;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not save customer profile.'));
      return null;
    }
  };

  const updateCustomer = async (
    customerId: string,
    updates: CustomerUpdates,
    options: { confirmSharedPhone?: boolean } = {}
  ): Promise<{ ok: boolean; error?: string }> => {
    const current = state.customers.find((c) => c.id === customerId);
    if (!current) return { ok: false, error: 'This customer no longer exists.' };

    const next = {
      name: updates.name !== undefined ? updates.name.trim() : current.name,
      phone: updates.phone !== undefined ? updates.phone.trim() : current.phone,
      address: updates.address !== undefined ? updates.address.trim() : current.address,
      email: updates.email !== undefined ? updates.email.trim() : current.email || '',
      notes: updates.notes !== undefined ? updates.notes.trim() : current.notes || '',
    };
    const nameChanged = next.name !== current.name;
    const phoneChanged = next.phone !== current.phone;
    if ((nameChanged || phoneChanged) && role !== 'admin') {
      return { ok: false, error: "Only Central Admin can change a customer's name or mobile number." };
    }
    if (!next.name) return { ok: false, error: 'Customer full name is required.' };
    if (phoneChanged) {
      const validation = validateBangladeshiPhone(next.phone);
      if (!validation.valid) {
        return { ok: false, error: validation.error || 'Please enter a valid Bangladeshi mobile number.' };
      }
      if (
        findDuplicateCustomersByPhone(state.customers, next.phone, customerId).length > 0 &&
        !options.confirmSharedPhone
      ) {
        return {
          ok: false,
          error: 'Another customer already uses this mobile number. Confirm to keep both profiles.',
        };
      }
    }
    if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) {
      return { ok: false, error: 'Please enter a valid email address or leave it empty.' };
    }

    const changed = (['name', 'phone', 'address', 'email', 'notes'] as const).filter(
      (f) => (next[f] || '') !== ((current[f] as string | undefined) || '')
    );
    if (changed.length === 0) return { ok: true };

    const timestamp = formatAuditTimestamp();
    const actor = getCurrentActorName();
    const staffNameMap = new Map(state.staff.map((m) => [m.id, m.name]));

    try {
      await runMutation(`upd-cust:${customerId}`, () =>
        role === 'demo'
          ? updateDemoCustomerDb({
              customerId,
              updates: {
                ...(nameChanged ? { name: next.name } : {}),
                ...(phoneChanged
                  ? {
                      phone: next.phone,
                      normalizedPhone: normalizeBangladeshiPhone(next.phone) || undefined,
                    }
                  : {}),
                address: next.address,
                email: next.email,
                notes: next.notes,
              },
              nextChangeLogEntry: { at: timestamp, by: actor, summary: `Updated ${changed.join(', ')}` },
              existingChangeLog: current.changeLog || [],
              staffNameById: staffNameMap,
            })
          : updateCustomerDb({
              customerId,
              updates: {
                ...(nameChanged ? { name: next.name } : {}),
                ...(phoneChanged
                  ? {
                      phone: next.phone,
                      normalizedPhone: normalizeBangladeshiPhone(next.phone) || undefined,
                    }
                  : {}),
                address: next.address,
                email: next.email,
                notes: next.notes,
              },
              nextChangeLogEntry: { at: timestamp, by: actor, summary: `Updated ${changed.join(', ')}` },
              existingChangeLog: current.changeLog || [],
              expectedUpdatedAt: current.updatedAtIso,
              staffNameById: staffNameMap,
            })
      );

      if (role !== 'demo') {
        await logActivityDb({
          eventType: 'admin',
          message: `updated customer ${next.name} (${changed.join(', ')})`,
          showroomId: activeShowroom.id || null,
        });
      }
      await refreshWorkspaceData({ silent: true });
      showToast(`Customer ${next.name} updated.`);
      return { ok: true };
    } catch (err) {
      if (err instanceof ConcurrencyConflictError) {
        await refreshWorkspaceData({ silent: true });
      }
      const msg = friendlySupabaseError(err, 'Could not update customer profile.');
      return { ok: false, error: msg };
    }
  };

  const registerWarrantyComplaint = async (input: {
    warrantyId?: string;
    itemId?: string;
    invoiceId: string;
    complaintDate: string;
    problemDesc: string;
    photoFiles: File[];
  }): Promise<WarrantyRecord | null> => {
    const inv = state.invoices.find((i) => i.id === input.invoiceId);
    if (!inv) {
      showToast('Invoice record not found.');
      return null;
    }
    if (role !== 'admin' && inv.showroomCode !== activeShowroom.code) {
      showToast(`Permission denied: You can only register complaints for ${activeShowroom.code} showroom.`);
      return null;
    }
    if (!input.problemDesc.trim()) {
      showToast('Enter a complaint description.');
      return null;
    }

    try {
      const createdRow = await runMutation(`reg-complaint:${input.itemId || input.invoiceId}`, async () => {
        const dbWarrantyId =
          input.warrantyId && UUID_RE.test(input.warrantyId)
            ? input.warrantyId
            : input.itemId
            ? await ensureWarrantyRecordForItemDb({
                invoiceId: inv.id,
                itemId: input.itemId,
                warranties: state.warranties,
              })
            : '';

        if (!dbWarrantyId) {
          throw new Error('Select a valid invoice product with an active warranty record.');
        }

        return registerWarrantyComplaintDb({
          warrantyId: dbWarrantyId,
          showroomCode: inv.showroomCode,
          complaintDate: input.complaintDate,
          problemDesc: input.problemDesc,
          photoFiles: input.photoFiles,
        });
      });

      const fresh = await loadWorkspaceDataset(role);
      setState((prev) => ({ ...prev, ...fresh }));
      setLastSyncedAt(fresh.syncedAt);
      const mapped = fresh.warranties.find((w) => w.id === createdRow.complaint_code) || null;
      showToast(`Complaint ${createdRow.complaint_code} registered.`);
      return mapped;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not register warranty complaint.'));
      return null;
    }
  };

  const performWarrantyAction = async (
    complaintId: string,
    input: {
      action: 'accept' | 'note' | 'complete' | 'reject' | 'attach_photos';
      inspectionNotes?: string;
      rejectionReason?: string;
      photoFiles?: File[];
    }
  ): Promise<WarrantyRecord | null> => {
    const record = state.warranties.find(
      (w) => w.id === complaintId || w.dbComplaintId === complaintId
    );
    if (!record || !record.dbComplaintId) {
      showToast('Warranty complaint record not found.');
      return null;
    }
    if (role !== 'admin' && record.showroom !== activeShowroom.code) {
      showToast(`Permission denied: You can only manage complaints for ${activeShowroom.code} showroom.`);
      return null;
    }

    try {
      await runMutation(`war-act:${record.dbComplaintId}`, () =>
        updateWarrantyComplaintDb({
          complaintId: record.dbComplaintId!,
          showroomCode: record.showroom,
          action: input.action,
          inspectionNotes: input.inspectionNotes,
          rejectionReason: input.rejectionReason,
          photoFiles: input.photoFiles,
        })
      );
      const fresh = await loadWorkspaceDataset(role);
      setState((prev) => ({ ...prev, ...fresh }));
      setLastSyncedAt(fresh.syncedAt);
      return fresh.warranties.find((w) => w.id === record.id) || null;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update warranty complaint.'));
      return null;
    }
  };

  // Legacy wrappers preserved for compatibility (complaints should go via registerWarrantyComplaint / performWarrantyAction)
  const updateWarranty = (record: WarrantyRecord) => {
    void performWarrantyAction(record.id, {
      action:
        record.status === 'Accepted / In Progress'
          ? 'accept'
          : record.status === 'Completed'
          ? 'complete'
          : record.status === 'Rejected'
          ? 'reject'
          : 'note',
      inspectionNotes: record.inspectionNotes,
      rejectionReason: record.rejectionReason,
    });
  };

  const addWarranty = (record: WarrantyRecord) => {
    const inv = state.invoices.find((i) => i.invoiceNo === record.invoiceNo);
    if (!inv) return;
    void registerWarrantyComplaint({
      warrantyId: record.dbWarrantyId,
      itemId: record.formId,
      invoiceId: inv.id,
      complaintDate: record.complaintDate,
      problemDesc: record.problemDesc,
      photoFiles: [],
    });
  };

  const saveWarrantyServiceCharge = async (
    warrantyId: string,
    description: string,
    chargeAmount: number
  ): Promise<{ ok: true; record?: ServiceChargeRecord } | { ok: false; error: string }> => {
    const complaint = state.warranties.find(
      (w) => w.id === warrantyId || w.dbComplaintId === warrantyId
    );
    if (!complaint || !complaint.dbComplaintId) {
      return { ok: false, error: 'Warranty complaint record not found.' };
    }
    if (role !== 'admin' && complaint.showroom !== activeShowroom.code) {
      return {
        ok: false,
        error: `Permission denied: You can only manage service charges for ${activeShowroom.code} showroom.`,
      };
    }

    const parsedAmount = Number(chargeAmount || 0);
    if (!Number.isInteger(parsedAmount) || parsedAmount < 0) {
      return { ok: false, error: 'Enter a valid service charge amount in whole taka.' };
    }

    try {
      const dbCharge = await runMutation(`svc-upsert:${complaint.dbComplaintId}`, () =>
        upsertServiceChargeDb({
          complaintDbId: complaint.dbComplaintId!,
          description,
          chargeAmount: parsedAmount,
        })
      );
      const fresh = await loadWorkspaceDataset(role);
      setState((prev) => ({ ...prev, ...fresh }));
      setLastSyncedAt(fresh.syncedAt);
      if (!dbCharge) {
        return { ok: true };
      }
      const mapped = fresh.serviceCharges.find((s) => s.dbId === dbCharge.id);
      return { ok: true, record: mapped };
    } catch (err) {
      return { ok: false, error: friendlySupabaseError(err, 'Could not save service charge.') };
    }
  };

  const editServiceChargeDetails = async (
    serviceChargeId: string,
    description: string,
    chargeAmount: number
  ): Promise<{ ok: true; record: ServiceChargeRecord } | { ok: false; error: string }> => {
    const existing = state.serviceCharges.find(
      (r) => r.id === serviceChargeId || r.dbId === serviceChargeId
    );
    if (!existing || !existing.dbComplaintId) {
      return { ok: false, error: 'Service charge record not found.' };
    }
    if (role !== 'admin' && existing.showroomCode !== activeShowroom.code) {
      return {
        ok: false,
        error: `Permission denied: You can only edit service charges for ${activeShowroom.code} showroom.`,
      };
    }
    if (!Number.isInteger(Number(chargeAmount)) || Number(chargeAmount) <= 0) {
      return { ok: false, error: 'Service charge amount must be a whole taka amount above 0.' };
    }

    try {
      const dbCharge = await runMutation(`svc-edit:${existing.dbComplaintId}`, () =>
        upsertServiceChargeDb({
          complaintDbId: existing.dbComplaintId!,
          description,
          chargeAmount: Number(chargeAmount),
        })
      );
      const fresh = await loadWorkspaceDataset(role);
      setState((prev) => ({ ...prev, ...fresh }));
      setLastSyncedAt(fresh.syncedAt);
      const mapped = fresh.serviceCharges.find((s) => s.dbId === dbCharge?.id || s.id === existing.id);
      if (!mapped) {
        return { ok: false, error: 'Updated service charge could not be reloaded.' };
      }
      return { ok: true, record: mapped };
    } catch (err) {
      return { ok: false, error: friendlySupabaseError(err, 'Could not update service charge details.') };
    }
  };

  const addServiceChargePayment = async (
    serviceChargeIdOrComplaintId: string,
    input: { amount: number; method: string; date: string; note?: string }
  ): Promise<{ ok: true; record: ServiceChargeRecord } | { ok: false; error: string }> => {
    if (!Number.isInteger(Number(input.amount))) {
      return { ok: false, error: 'Enter a whole taka amount, without paisa.' };
    }
    const existing = state.serviceCharges.find(
      (r) =>
        r.id === serviceChargeIdOrComplaintId ||
        r.dbId === serviceChargeIdOrComplaintId ||
        r.complaintId === serviceChargeIdOrComplaintId ||
        r.dbComplaintId === serviceChargeIdOrComplaintId
    );
    if (!existing || !existing.dbId) {
      return { ok: false, error: 'Save a service charge amount before recording a payment.' };
    }
    if (role !== 'admin' && existing.showroomCode !== activeShowroom.code) {
      return {
        ok: false,
        error: `Permission denied: You can only collect payments for ${activeShowroom.code} showroom.`,
      };
    }

    try {
      await runMutation(`svc-pay:${existing.dbId}`, () =>
        recordServiceChargePaymentDb({
          serviceChargeDbId: existing.dbId!,
          amount: input.amount,
          method: input.method,
          date: input.date,
          note: input.note,
        })
      );
      const fresh = await loadWorkspaceDataset(role);
      setState((prev) => ({ ...prev, ...fresh }));
      setLastSyncedAt(fresh.syncedAt);
      const mapped = fresh.serviceCharges.find((s) => s.dbId === existing.dbId || s.id === existing.id);
      if (!mapped) {
        return { ok: false, error: 'Updated service charge could not be reloaded.' };
      }
      return { ok: true, record: mapped };
    } catch (err) {
      return { ok: false, error: friendlySupabaseError(err, 'Could not record service charge payment.') };
    }
  };

  const updateSettings = async (settings: CompanySettings): Promise<boolean> => {
    if (role !== 'admin' || !authUser) {
      showToast('Permission denied: Only Central Admin can update company settings.');
      return false;
    }
    try {
      await runMutation('upd-settings', () => updateSettingsDb(settings, authUser.id));
      await logActivityDb({
        eventType: 'admin',
        message: 'updated company settings & tax defaults',
      });
      await refreshWorkspaceData({ silent: true });
      showToast('Company settings updated.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update company settings.'));
      return false;
    }
  };

  const updateProductionStatus = async (
    invoiceId: string,
    status: ProductionStatus,
    note: string
  ): Promise<boolean> => {
    if (role !== 'factory_manager' && role !== 'admin') {
      showToast('Permission denied: only Factory Manager or Central Admin can update production status.');
      return false;
    }
    const target =
      factoryOrders.find((o) => o.id === invoiceId) ?? state.invoices.find((i) => i.id === invoiceId);
    const ruleError = validateProductionChange({
      current: target?.productionStatus ?? 'Not Started',
      next: status,
      deliveryStatus: target?.deliveryStatus,
      note,
      role,
    });
    if (ruleError) {
      showToast(ruleError);
      return false;
    }
    try {
      await runMutation(`prod-status:${invoiceId}`, () =>
        updateProductionStatusDb({ invoiceId, status, note })
      );
      await refreshWorkspaceData({ silent: true });
      showToast(`Production status updated to ${status}.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update production status.'));
      return false;
    }
  };

  const loadDailyNotices = async (dateIso?: string): Promise<void> => {
    const nextDate = dateIso || dailyNoticesDate;
    setDailyNoticesDate(nextDate);
    if (role === 'factory_manager') return;
    setDailyNoticesLoading(true);
    try {
      if (role === 'demo') {
        setDailyNotices(
          buildDailyNoticesFromState({
            dateIso: nextDate,
            todayIso: localIsoDay(),
            role: 'staff',
            activeShowroomCode: activeShowroom.code,
            showrooms: state.showrooms,
            invoices: state.invoices,
            warranties: [],
            measurementRequests: [],
          })
        );
      } else {
        const notices = await getDailyOperationsNoticesDb(nextDate);
        setDailyNotices(notices);
      }
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not load daily operations notices.'));
    } finally {
      setDailyNoticesLoading(false);
    }
  };

  const createMeasurementRequest = async (input: {
    showroomId?: string;
    customerId?: string;
    customerName: string;
    customerPhone: string;
    address: string;
    preferredDate: string;
    preferredTime: string;
    productSummary: string;
    notes: string;
  }): Promise<boolean> => {
    if (role !== 'admin' && role !== 'staff') {
      showToast('Measurement requests are available for active Staff and Admin accounts.');
      return false;
    }
    if (!input.customerName.trim()) {
      showToast('Customer name is required.');
      return false;
    }
    try {
      await runMutation('create-msr', () => createMeasurementRequestDb(input));
      await loadDailyNotices(input.preferredDate || dailyNoticesDate);
      showToast('Measurement request logged and added to daily notices.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not create measurement request.'));
      return false;
    }
  };

  const updateMeasurementStatus = async (
    id: string,
    status: MeasurementRequest['status']
  ): Promise<boolean> => {
    if (role !== 'admin' && role !== 'staff') return false;
    try {
      await runMutation(`upd-msr:${id}`, () => updateMeasurementStatusDb(id, status));
      await loadDailyNotices(dailyNoticesDate);
      showToast(`Measurement request marked ${status}.`);
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not update measurement request.'));
      return false;
    }
  };

  const resetDemoSandbox = async (): Promise<boolean> => {
    if (role !== 'demo') return false;
    try {
      await runMutation('reset-demo', () => resetDemoSandboxDb());
      await refreshWorkspaceData({ silent: true });
      showToast('Practice sandbox reset to starter sample data.');
      return true;
    } catch (err) {
      showToast(friendlySupabaseError(err, 'Could not reset demo sandbox.'));
      return false;
    }
  };

  // Silence unused import warning for computeInvoiceTotals (used elsewhere; kept clean)
  void computeInvoiceTotals;

  return (
    <AppContext.Provider
      value={{
        ...state,
        activeSection,
        setActiveSection,
        selectedInvoiceId,
        setSelectedInvoiceId,
        selectedCustomerId,
        setSelectedCustomerId,
        selectedWarrantyId,
        setSelectedWarrantyId,
        authStatus: staffShowroomMissing ? 'unauthenticated' : authStatus,
        authUser,
        authError,
        role,
        activeStaffId,
        dataLoading,
        dataError,
        isRefreshing,
        lastSyncedAt,
        refreshWorkspaceData,
        signOut,
        editingInvoice,
        setEditingInvoice,
        editingFormId,
        setEditingFormId,
        hasUnsavedInvoiceChanges,
        pendingLeaveConfirm,
        setPendingLeaveConfirm,
        requestSafeNavigation,
        discardUnsavedAndProceed,
        printModal,
        setPrintModal,
        toastMessage,
        toasts,
        dismissToast,
        showToast,
        sessionCredentialIds,
        activeStaff,
        activeShowroom,
        formatInvoiceNo,
        startNewInvoice,
        openInvoiceDraft,
        openInvoiceDetail,
        openCustomerProfile,
        openWarrantyClaim,
        saveInvoice,
        authorizedRemoveFormFromInvoice,
        authorizedRemoveOtherItemFromInvoice,
        addPaymentToInvoice,
        editInvoicePayment,
        updateInvoiceDelivery,
        updateFormDelivery,
        updateOtherItemDelivery,
        updateInvoiceRevision,
        voidInvoice,
        deleteDraftInvoice,
        saveShowroom,
        createStaff,
        adminResetStaffPassword,
        assignStaffShowroom,
        toggleStaffStatus,
        deleteStaffAccount,
        deleteShowroom,
        saveShowroomLocation,
        resetShowroomLocation,
        phase2Ready: phase2.ready,
        attendance: phase2.attendance,
        storedDocuments: phase2.documents,
        deletedDocumentKeys: phase2.deletedKeys,
        notifications: phase2.notifications,
        unreadAlertCount: phase2.notifications.filter((n) => !n.isRead).length,
        markMyAttendance,
        setAttendanceForStaff,
        setWeeklyOff,
        reviewAttendance,
        rememberStoredDocument,
        deleteStoredDocument,
        restoreStoredDocument,
        markAlertsRead,
        refreshPhase2,
        authenticateLogin,
        addCustomer,
        updateCustomer,
        registerWarrantyComplaint,
        performWarrantyAction,
        updateWarranty,
        addWarranty,
        saveWarrantyServiceCharge,
        editServiceChargeDetails,
        addServiceChargePayment,
        updateSettings,
        addActivity,
        factoryOrders,
        updateProductionStatus,
        dailyNoticesDate,
        dailyNotices,
        dailyNoticesLoading,
        loadDailyNotices,
        createMeasurementRequest,
        updateMeasurementStatus,
        isDemoMode: role === 'demo',
        resetDemoSandbox,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
