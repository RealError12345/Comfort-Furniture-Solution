import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

// Preserves sidebar scroll across view switches because each page mounts <AppShell>.
let persistedNavScrollTop = 0;
import {
  Activity,
  AlertTriangle,
  Armchair,
  BarChart3,
  Bell,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Factory,
  FilePlus2,
  FileText,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Store,
  Truck,
  Users,
  UsersRound,
  Wallet,
  X,
  CalendarCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatBDT } from '../data/seedData';
import { useOutsideClick } from '../hooks/useOutsideClick';
import { NavSection } from '../types';
import { ThemeToggle } from '../theme/ThemeProvider';
import { BrandMark } from './BrandMark';

interface AppShellProps {
  headerContent: React.ReactNode;
  children: React.ReactNode;
}

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
  adminOnly?: boolean;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'daily-notices', label: 'Daily Notices', icon: ClipboardList },
      { id: 'production-overview', label: 'Production Overview', icon: Factory, adminOnly: true },
    ],
  },
  {
    label: 'Sales',
    items: [
      { id: 'create-invoice', label: 'Create Invoice', icon: FilePlus2 },
      { id: 'invoices', label: 'All Invoices', icon: FileText },
      { id: 'customers', label: 'Customers', icon: Users },
      { id: 'catalogue', label: 'Product Catalogue', icon: Armchair },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'deliveries', label: 'Deliveries', icon: Truck },
      { id: 'payments', label: 'Payments', icon: CreditCard },
      { id: 'documents', label: 'Documents', icon: FolderOpen },
      { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    ],
  },
  {
    label: 'Management',
    adminOnly: true,
    items: [
      { id: 'showrooms', label: 'Showrooms', icon: Store, adminOnly: true },
      { id: 'staff', label: 'Staff', icon: UsersRound, adminOnly: true },
      { id: 'reports', label: 'Analytics', icon: BarChart3, adminOnly: true },
      { id: 'activity', label: 'Activity History', icon: Activity, adminOnly: true },
      { id: 'settings', label: 'Settings', icon: Settings, adminOnly: true },
    ],
  },
  {
    label: 'Warranty',
    items: [
      { id: 'warranty-dashboard', label: 'Warranty Dashboard', icon: ShieldCheck },
      { id: 'warranty', label: 'Warranty Claims', icon: ShieldAlert },
      { id: 'service-charges', label: 'Service Charges', icon: Wallet },
    ],
  },
];

interface AppNotification {
  id: string;
  title: string;
  detail: string;
  tone: 'warning' | 'error' | 'info';
  action: () => void;
}

// Messages that report a problem get a warning icon instead of the green tick.
import { NavGlide, Celebration, FlyToInvoice, CardGrow } from './Motion';
const TOAST_ERROR_RE =
  /^(please|permission denied|could not|couldn't|cannot|can't|unable|failed|error|invalid|no |not |you can only|only |enter |select |choose |.*\b(is required|are required|required before|must be|not allowed|denied|failed|wrong|incorrect|already exists|too many)\b)/i;

export const AppShell: React.FC<AppShellProps> = ({ headerContent, children }) => {
  const {
    role,
    authUser,
    activeStaff,
    activeShowroom,
    activeSection,
    setActiveSection,
    startNewInvoice,
    openInvoiceDetail,
    openWarrantyClaim,
    signOut,
    showToast,
    requestSafeNavigation,
    invoices,
    warranties,
    settings,
    toastMessage,
    isRefreshing,
    dataError,
    refreshWorkspaceData,
    notifications: adminAlerts,
    unreadAlertCount,
    markAlertsRead,
    isDemoMode,
    resetDemoSandbox,
  } = useApp();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('cfs-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null);
  useEffect(() => {
    try {
      window.localStorage.setItem('cfs-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
    setTip(null);
  }, [sidebarCollapsed]);
  const showTip = (label: string) => (e: React.SyntheticEvent<HTMLElement>) => {
    if (!sidebarCollapsed) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 12 });
  };
  const hideTip = () => setTip(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (navRef.current) {
      navRef.current.scrollTop = persistedNavScrollTop;
    }
  }, [activeSection, sidebarCollapsed, role]);

  const closeNotif = useCallback(() => setNotifOpen(false), []);
  useOutsideClick(notifContainerRef, notifOpen, closeNotif);

  useEffect(() => {
    if (!mobileOpen && !notifOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, notifOpen]);

  const visibleGroups = useMemo(() => {
    if (role === 'factory_manager') {
      return [
        {
          label: 'Factory Production',
          items: [
            { id: 'dashboard' as NavSection, label: 'Production Board', icon: Factory },
            { id: 'factory-notices' as NavSection, label: 'Notices', icon: Bell },
          ],
        },
      ];
    }
    return NAV_GROUPS.filter((g) => !g.adminOnly || role === 'admin').map((g) => ({
      ...g,
      items: g.items
        .filter((i) => !i.adminOnly || role === 'admin')
        .filter((i) => !(role === 'demo' && (i.id === 'documents' || i.id === 'attendance')))
        .map((i) =>
          i.id === 'invoices' && (role === 'staff' || role === 'demo')
            ? { ...i, label: role === 'demo' ? 'Practice Invoices' : 'Showroom Invoices' }
            : i
        ),
    }));
  }, [role]);

  const notifications = useMemo<AppNotification[]>(() => {
    if (role === 'factory_manager' || role === 'demo') {
      return [];
    }

    const scopedInvoices =
      role === 'admin'
        ? invoices
        : invoices.filter((inv) => inv.showroomCode === activeShowroom.code);
    const scopedWarranties =
      role === 'admin'
        ? warranties
        : warranties.filter((w) => w.showroom === activeShowroom.code);

    const list: AppNotification[] = [];

    scopedInvoices
      .filter((inv) => inv.status === 'Finalized' && !inv.voided && inv.deliveryStatus === 'Overdue')
      .forEach((inv) => {
        list.push({
          id: `overdue-${inv.id}`,
          title: `Overdue Delivery · ${inv.invoiceNo}`,
          detail: `${inv.customerName} (${inv.showroomCode})`,
          tone: 'error',
          action: () => {
            setNotifOpen(false);
            openInvoiceDetail(inv.id);
          },
        });
      });

    scopedWarranties
      .filter(
        (w) =>
          w.hasComplaint &&
          (w.status === 'New Complaint' || w.status === 'Accepted / In Progress')
      )
      .forEach((w) => {
        list.push({
          id: `war-${w.id}`,
          title: `${w.status} · ${w.id}`,
          detail: `${w.customerName} — ${w.productName}`,
          tone: 'warning',
          action: () => {
            setNotifOpen(false);
            openWarrantyClaim(w.id);
          },
        });
      });

    scopedInvoices
      .filter((inv) => inv.status === 'Finalized' && computeInvoiceTotals(inv).dueAmount > 0)
      .slice(0, 4)
      .forEach((inv) => {
        const due = computeInvoiceTotals(inv).dueAmount;
        list.push({
          id: `due-${inv.id}`,
          title: `Outstanding Balance · ${inv.invoiceNo}`,
          detail: `${inv.customerName} · ${formatBDT(due, 0)} due`,
          tone: 'info',
          action: () => {
            setNotifOpen(false);
            openInvoiceDetail(inv.id);
          },
        });
      });

    if (role === 'admin' || role === 'staff') {
      adminAlerts
        .filter((a) => !a.isRead)
        .slice(0, 10)
        .forEach((a) => {
          list.unshift({
            id: `alert-${a.id}`,
            title: a.title,
            detail: a.message,
            tone: a.eventType === 'production_updated' ? 'info' : 'error',
            action: () => {
              void markAlertsRead([a.id]);
              setNotifOpen(false);
              if (a.entityType === 'invoice' && a.entityId) {
                openInvoiceDetail(a.entityId);
              } else if (role === 'admin') {
                setActiveSection(a.eventType === 'daily_summary' ? 'production-overview' : 'activity');
              }
            },
          });
        });
    }

    return list;
  }, [role, invoices, warranties, adminAlerts, activeShowroom.code, openInvoiceDetail, openWarrantyClaim, setActiveSection, markAlertsRead]);

  const isItemActive = (itemId: NavSection) => {
    if (activeSection === itemId) return true;
    if ((activeSection === 'bed-form' || activeSection === 'sofa-form') && itemId === 'create-invoice') {
      return true;
    }
    if (activeSection === 'invoice-detail' && itemId === 'invoices') {
      return true;
    }
    return false;
  };

  const handleNavClick = (itemId: NavSection) => {
    setMobileOpen(false);
    if (itemId === 'create-invoice') {
      if (activeSection === 'create-invoice' || activeSection === 'bed-form' || activeSection === 'sofa-form') {
        setActiveSection('create-invoice');
        return;
      }
      startNewInvoice();
    } else {
      requestSafeNavigation(itemId, () => setActiveSection(itemId));
    }
  };

  const handleSignOut = () => {
    if (signingOut) return;
    requestSafeNavigation('Sign Out', () => {
      persistedNavScrollTop = 0;
      setSigningOut(true);
      void signOut()
        .then((result) => {
          if (!result.ok && result.error) showToast(result.error);
        })
        .finally(() => setSigningOut(false));
    });
  };

  // Verified identity shown in the sidebar (never selectable by the user)
  const displayName =
    role === 'admin' || role === 'factory_manager'
      ? authUser?.name || (role === 'factory_manager' ? 'Factory Manager' : 'Central Admin')
      : activeStaff.name;
  const displayInitials =
    role === 'admin' || role === 'factory_manager'
      ? authUser?.initials || (role === 'factory_manager' ? 'FM' : 'CA')
      : activeStaff.initials;

  const roleLine =
    role === 'admin'
      ? 'Central Admin'
      : role === 'factory_manager'
      ? 'Factory Manager · All Branches'
      : role === 'demo'
      ? 'Practice Sandbox · Demo'
      : `${activeStaff.roleTitle} · ${activeShowroom.code}`;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background text-on-surface">
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 bg-scrim/50 backdrop-blur-[2px] z-30 lg:hidden no-print"
        />
      )}

      {/* Collapsed-rail tooltip (fixed so the scrolling nav never clips it) */}
      {tip && sidebarCollapsed && (
        <div
          role="tooltip"
          style={{ top: tip.top, left: tip.left }}
          className="hidden lg:block fixed z-[70] -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-inverse-surface text-on-solid text-[12px] font-semibold shadow-[var(--shadow-lg)] pointer-events-none no-print"
        >
          {tip.label}
        </div>
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen bg-sidebar border-r border-outline-variant flex flex-col shrink-0 transition-[width,transform] duration-200 ease-out no-print ${
          sidebarCollapsed ? 'w-[272px] lg:w-[76px]' : 'w-[272px]'
        } ${mobileOpen ? 'translate-x-0 shadow-[var(--shadow-lg)]' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className={`h-[68px] flex items-center shrink-0 gap-2 ${sidebarCollapsed ? 'lg:justify-center px-4 lg:px-0' : 'px-4'}`}>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              requestSafeNavigation('dashboard', () => setActiveSection('dashboard'));
            }}
            className="flex items-center gap-3 min-w-0 text-left flex-1 rounded-xl"
            aria-label={`${settings.companyName} — go to dashboard`}
            onMouseEnter={showTip(settings.companyName)}
            onMouseLeave={hideTip}
          >
            <BrandMark size="md" />
            {!sidebarCollapsed && (
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold leading-[1.2] tracking-[-0.01em] text-on-surface">
                  {settings.companyName}
                </span>
                <span className="block text-[11px] text-on-surface-variant truncate mt-0.5">{settings.tagline}</span>
              </span>
            )}
            {sidebarCollapsed && <span className="lg:hidden min-w-0 flex-1 text-[13px] font-semibold">{settings.companyName}</span>}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Showroom scope */}
        <div className={`shrink-0 ${sidebarCollapsed ? 'px-3 lg:px-3' : 'px-3'} pb-3`}>
          {!sidebarCollapsed ? (
            <div className="flex items-center gap-3 rounded-xl border border-outline-variant bg-surface px-3 py-2.5 shadow-[var(--shadow-sm)]">
              <span className="w-8 h-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-on-surface-variant leading-tight">
                  {role === 'admin' || role === 'factory_manager'
                    ? 'Scope'
                    : role === 'demo'
                    ? 'Practice Sandbox'
                    : 'Active showroom'}
                </span>
                <span className="block text-[13px] font-semibold text-on-surface truncate leading-snug">
                  {role === 'admin' || role === 'factory_manager'
                    ? 'All showrooms'
                    : activeShowroom.name}
                </span>
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-primary-container text-primary font-mono text-[10.5px] font-semibold">
                {role === 'admin' || role === 'factory_manager'
                  ? 'ALL'
                  : role === 'demo'
                  ? 'DEMO'
                  : activeShowroom.code}
              </span>
            </div>
          ) : (
            <div
              onMouseEnter={showTip(role === 'admin' || role === 'factory_manager' ? 'All showrooms' : activeShowroom.name)}
              onMouseLeave={hideTip}
              className="mx-auto w-11 py-2 rounded-xl border border-outline-variant bg-surface text-center text-[10.5px] font-mono font-semibold text-primary shadow-[var(--shadow-sm)]"
            >
              {role === 'admin' || role === 'factory_manager'
                ? 'ALL'
                : role === 'demo'
                ? 'DEMO'
                : activeShowroom.code}
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav
          ref={navRef}
          onScroll={(e) => {
            persistedNavScrollTop = e.currentTarget.scrollTop;
          }}
          aria-label={role === 'admin' ? 'Admin Navigation' : 'Staff Navigation'}
          className="relative flex-1 min-h-0 overflow-y-auto px-3 pb-3 space-y-5"
        >
          <NavGlide />
          {visibleGroups.map((group) => (
            <div key={group.label}>
              {!sidebarCollapsed ? (
                <p className="px-3 mb-1.5 text-[11.5px] font-medium text-subtle">{group.label}</p>
              ) : (
                <div aria-hidden="true" className="hidden lg:block mx-auto mb-2 w-5 h-px bg-outline-variant" />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isItemActive(item.id);
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      onMouseEnter={showTip(item.label)}
                      onMouseLeave={hideTip}
                      onFocus={showTip(item.label)}
                      onBlur={hideTip}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={`group relative w-full flex items-center gap-3 rounded-xl transition-colors duration-150 ${
                        sidebarCollapsed ? 'lg:justify-center lg:h-10 px-3 h-9' : 'px-3 h-9'
                      } ${
                        active
                          ? 'bg-primary-container text-on-primary-container font-semibold'
                          : 'text-tertiary hover:text-on-surface hover:bg-surface-container font-medium'
                      }`}
                    >
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                          active ? 'text-primary' : 'text-subtle group-hover:text-on-surface-variant'
                        }`}
                      />
                      <span className={`text-[13px] truncate flex-1 text-left ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                        {item.label}
                      </span>
                      {item.id === 'activity' && role === 'admin' && unreadAlertCount > 0 && (
                        <span className={`min-w-[18px] h-[18px] px-1 rounded-full bg-error text-on-error text-[10.5px] font-semibold flex items-center justify-center ${sidebarCollapsed ? 'lg:absolute lg:top-0.5 lg:right-0.5' : ''}`}>
                          {unreadAlertCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Profile */}
        <div className="shrink-0 border-t border-outline-variant p-3">
          {!sidebarCollapsed ? (
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-full saas-gradient-accent text-on-solid flex items-center justify-center text-[12px] font-semibold shrink-0">
                {displayInitials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-on-surface truncate leading-tight">{displayName}</p>
                <p className="text-[11.5px] text-on-surface-variant truncate mt-0.5">{roleLine}</p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                aria-label="Sign out"
                title="Sign out"
                className="p-2 rounded-lg text-on-surface-variant hover:text-error hover:bg-error-container transition-colors disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="hidden lg:inline-flex p-2 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5">
              <span
                onMouseEnter={showTip(`${displayName} · ${roleLine}`)}
                onMouseLeave={hideTip}
                className="w-9 h-9 rounded-full saas-gradient-accent text-on-solid flex items-center justify-center text-[11px] font-semibold"
              >
                {displayInitials}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                aria-label="Sign out"
                onMouseEnter={showTip('Sign out')}
                onMouseLeave={hideTip}
                className="w-10 h-9 rounded-lg text-on-surface-variant hover:text-error hover:bg-error-container flex items-center justify-center transition-colors disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand sidebar"
                onMouseEnter={showTip('Expand sidebar')}
                onMouseLeave={hideTip}
                className="hidden lg:flex w-10 h-9 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container items-center justify-center transition-colors"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {isDemoMode && (
          <div className="bg-amber-500/15 border-b border-amber-500/35 px-4 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-amber-900 dark:text-amber-200 no-print">
            <span className="inline-flex items-center gap-2 font-semibold">
              <GraduationCap className="w-4 h-4 shrink-0" />
              PRACTICE / TRAINING SANDBOX — Demo records are completely isolated and never affect live showroom sales or balances.
            </span>
            <button
              type="button"
              onClick={() => void resetDemoSandbox()}
              className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11.5px] font-semibold hover:bg-amber-700 transition-colors"
            >
              Reset Practice Data
            </button>
          </div>
        )}
        <header className="sticky top-0 z-20 bg-[var(--header-bg)] backdrop-blur-xl border-b border-outline-variant px-4 lg:px-8 py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-2 no-print">
          <div className="flex items-center gap-3 flex-1 basis-[16rem] min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden w-9 h-9 inline-flex items-center justify-center rounded-xl border border-outline bg-surface text-on-surface hover:bg-surface-container-low shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2.5">{headerContent}</div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={() => void refreshWorkspaceData()}
              disabled={isRefreshing}
              aria-label="Sync latest database records"
              title="Sync latest database records"
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl border border-outline bg-surface text-tertiary hover:text-primary hover:border-primary-border hover:bg-primary-container transition-colors shadow-[var(--shadow-sm)] disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`} />
            </button>
            <ThemeToggle />
            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                className="relative w-9 h-9 inline-flex items-center justify-center rounded-xl border border-outline bg-surface text-tertiary hover:text-primary hover:border-primary-border hover:bg-primary-container transition-colors shadow-[var(--shadow-sm)]"
              >
                <Bell className="w-4 h-4" />
                {notifications.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-on-primary text-[10px] font-semibold flex items-center justify-center tabular-nums ring-2 ring-background">
                    {notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="cf-pop absolute right-0 mt-2.5 w-[340px] sm:w-[380px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-surface border border-outline-variant shadow-[var(--shadow-lg)] z-40 overflow-hidden">
                  <div className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[14px] font-semibold text-on-surface">Alerts</p>
                      <p className="text-[12px] text-on-surface-variant">
                        {role === 'admin' ? 'Across all showrooms' : `Scoped to ${activeShowroom.name}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {adminAlerts.some((a) => !a.isRead) && (
                        <button
                          type="button"
                          onClick={() => void markAlertsRead()}
                          className="text-[11.5px] font-semibold text-primary hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                      <span className="text-[11.5px] font-semibold text-primary bg-primary-container px-2 py-0.5 rounded-full tabular-nums">
                        {notifications.length} active
                      </span>
                    </div>
                  </div>
                  <div className="max-h-[360px] overflow-y-auto divide-y divide-outline-variant">
                    {notifications.length === 0 ? (
                      <div className="px-6 py-10 text-center">
                        <CheckCircle2 className="w-6 h-6 text-success mx-auto mb-2" />
                        <p className="text-[13px] font-medium text-on-surface">You're all caught up</p>
                        <p className="text-[12px] text-on-surface-variant mt-0.5">No pending alerts right now.</p>
                      </div>
                    ) : (
                      notifications.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={item.action}
                          className="w-full px-4 py-3 text-left hover:bg-surface-container-low flex items-start gap-3 transition-colors"
                        >
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              item.tone === 'error'
                                ? 'bg-error-container text-error'
                                : item.tone === 'warning'
                                ? 'bg-warning-container text-warning'
                                : 'bg-primary-container text-primary'
                            }`}
                          >
                            <AlertTriangle className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13px] font-semibold text-on-surface truncate">{item.title}</span>
                            <span className="block text-[12px] text-on-surface-variant truncate mt-0.5">{item.detail}</span>
                          </span>
                          <ChevronRight className="w-4 h-4 text-subtle shrink-0 mt-2" />
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <Celebration message={toastMessage} />
        <FlyToInvoice />
        <CardGrow />
        {toastMessage && (
          <div
            role="status"
            className="cf-pop fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl bg-inverse-surface text-on-solid text-[13px] font-medium shadow-[var(--shadow-lg)] border border-inverse-border flex items-center gap-2.5 no-print max-w-[calc(100vw-2rem)]"
          >
            {TOAST_ERROR_RE.test(toastMessage) ? (
              <AlertTriangle className="w-4 h-4 text-error shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            )}
            <span>{toastMessage}</span>
          </div>
        )}

        <main className="flex-1">
          {dataError && (
            <div className="mx-4 lg:mx-8 mt-4 rounded-xl border border-error-border bg-error-container px-4 py-2.5 flex items-center justify-between gap-3 text-[12.5px] text-on-error-container no-print">
              <span>{dataError}</span>
              <button
                type="button"
                onClick={() => void refreshWorkspaceData()}
                className="font-semibold underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
